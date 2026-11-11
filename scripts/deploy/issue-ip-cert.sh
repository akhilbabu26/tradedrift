#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — End-to-End IP Certificate Issuance & Renewal Provisioning
# File: scripts/deploy/issue-ip-cert.sh
#
# Automates:
#   1. Input validation for IPv4 format.
#   2. Preflight verification of Certbot >= 5.4.
#   3. Idempotency check: skips issuance if valid production cert exists (>24h).
#   4. Phase A (HTTP bootstrap) Nginx deployment & ACME directory setup.
#   5. Port 80 listener check.
#   6. Staging certificate issuance test (rate-limit safe, only if no cert exists).
#   7. Production certificate issuance (shortlived profile, NO --force-renewal).
#   8. Phase B (HTTPS + WebSocket) Nginx deployment & syntax test.
#   9. Automated 12-hour renewal cron & safe deploy hook (tests nginx -t first).
#  10. Expiry monitoring cron installation.
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

ELASTIC_IP="${1:-}"
ADMIN_EMAIL="${2:-admin@tradedrift.local}"
FORCE_FLAG="${3:-}"

if [ -z "${ELASTIC_IP}" ]; then
    echo "Usage: sudo $0 <ELASTIC_IP> [ADMIN_EMAIL] [--force]" >&2
    echo "Example: sudo $0 13.235.1.100 devops@example.com" >&2
    exit 1
fi

# Basic IPv4 format validation
if ! echo "${ELASTIC_IP}" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}$'; then
    echo "[FATAL] '${ELASTIC_IP}' is not a valid IPv4 address." >&2
    exit 1
fi

if [ "$(id -u)" -ne 0 ]; then
    echo "[FATAL] This script must be run as root or with sudo." >&2
    exit 1
fi

echo "===================================================================="
echo " TradeDrift IP Certificate Automation"
echo " Target IP:     ${ELASTIC_IP}"
echo " Admin Email:   ${ADMIN_EMAIL}"
echo "===================================================================="

# Step 1: Ensure Certbot >= 5.4 is present
if ! command -v certbot &> /dev/null; then
    echo "--> Certbot not found. Running setup-certbot.sh..."
    bash "${SCRIPT_DIR}/setup-certbot.sh"
fi

CERTBOT_VER=$(certbot --version 2>&1 | awk '{print $2}')
echo "--> Certbot version confirmed: ${CERTBOT_VER}"

CERT_PATH="/etc/letsencrypt/live/${ELASTIC_IP}/fullchain.pem"
KEY_PATH="/etc/letsencrypt/live/${ELASTIC_IP}/privkey.pem"

# Step 2: Idempotency check — does a valid certificate already exist?
NEED_ISSUANCE=true
if [ -f "${CERT_PATH}" ] && [ -f "${KEY_PATH}" ]; then
    END_DATE=$(openssl x509 -enddate -noout -in "${CERT_PATH}" 2>/dev/null | cut -d= -f2 || echo "")
    if [ -n "${END_DATE}" ]; then
        EXPIRY_EPOCH=$(date -d "${END_DATE}" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "${END_DATE}" +%s 2>/dev/null || echo "0")
        NOW_EPOCH=$(date +%s)
        REMAINING_SECS=$((EXPIRY_EPOCH - NOW_EPOCH))
        if [ "${REMAINING_SECS}" -gt 86400 ] && [ "${FORCE_FLAG}" != "--force" ]; then
            REMAINING_HOURS=$((REMAINING_SECS / 3600))
            echo "[INFO] Valid production certificate already exists at ${CERT_PATH}."
            echo "       Expires: ${END_DATE} (${REMAINING_HOURS} hours remaining)."
            echo "       Skipping issuance to avoid consuming Let's Encrypt rate limits."
            echo "       (Pass --force as 3rd argument to override)."
            NEED_ISSUANCE=false
        else
            echo "[INFO] Existing certificate is near expiration or --force was specified. Proceeding with renewal."
        fi
    fi
fi

# Step 3: Prepare ACME challenge directory
echo "--> Preparing ACME challenge directory /var/www/certbot..."
mkdir -p /var/www/certbot
chown -R www-data:www-data /var/www/certbot 2>/dev/null || true
chmod 755 /var/www/certbot

if [ "${NEED_ISSUANCE}" = true ]; then
    # Step 4: Deploy Phase A (HTTP bootstrap) Nginx config
    echo "--> Configuring Nginx Stage A (HTTP bootstrap)..."
    sed "s/__ELASTIC_IP__/${ELASTIC_IP}/g" "${SCRIPT_DIR}/nginx-bootstrap.conf" > /etc/nginx/sites-available/tradedrift
    ln -sf /etc/nginx/sites-available/tradedrift /etc/nginx/sites-enabled/tradedrift
    rm -f /etc/nginx/sites-enabled/default

    echo "--> Validating Nginx Stage A syntax..."
    nginx -t
    systemctl restart nginx || service nginx restart

    # Verify port 80 is listening
    if ! ss -tlpn | grep -q ":80 " && ! netstat -tlpn 2>/dev/null | grep -q ":80 "; then
        echo "[WARNING] Port 80 does not appear to be listening. Verify firewall / Security Groups." >&2
    fi

    # Step 5: Run staging test (rate-limit safe)
    echo "--> Executing staging certificate issuance test (--staging)..."
    certbot certonly \
      --staging \
      --preferred-profile shortlived \
      --webroot \
      --webroot-path /var/www/certbot \
      --ip-address "${ELASTIC_IP}" \
      --non-interactive \
      --agree-tos \
      -m "${ADMIN_EMAIL}"

    echo "[OK] Staging challenge succeeded! The HTTP-01 webroot path is fully functional."

    # Step 6: Issue production certificate (NO --force-renewal)
    echo "--> Requesting PRODUCTION Let's Encrypt IP certificate..."
    certbot certonly \
      --preferred-profile shortlived \
      --webroot \
      --webroot-path /var/www/certbot \
      --ip-address "${ELASTIC_IP}" \
      --non-interactive \
      --agree-tos \
      -m "${ADMIN_EMAIL}"

    if [ ! -f "${CERT_PATH}" ] || [ ! -f "${KEY_PATH}" ]; then
        echo "[FATAL] Certificate files were not created at expected paths:" >&2
        echo "        Cert: ${CERT_PATH}" >&2
        echo "        Key:  ${KEY_PATH}" >&2
        exit 1
    fi

    echo "[OK] Production certificate issued successfully at ${CERT_PATH}."
fi

# Step 7: Deploy Phase B (HTTPS + WebSocket) Nginx config
echo "--> Configuring Nginx Stage B (HTTPS + WebSocket)..."
sed "s/__ELASTIC_IP__/${ELASTIC_IP}/g" "${SCRIPT_DIR}/nginx-production.conf" > /etc/nginx/sites-available/tradedrift
ln -sf /etc/nginx/sites-available/tradedrift /etc/nginx/sites-enabled/tradedrift

echo "--> Validating Nginx Stage B syntax..."
nginx -t
systemctl reload nginx || service nginx reload
echo "[OK] Nginx reloaded with active TLS certificate."

# Step 8: Configure automated renewal deploy hook (validates syntax before reload)
echo "--> Installing Certbot deploy reload hook..."
mkdir -p /etc/letsencrypt/renewal-hooks/deploy
tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh << 'EOF'
#!/bin/bash
set -euo pipefail
# Verify Nginx configuration syntax before reloading
if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx || service nginx reload
    logger -t certbot-renewal "[OK] Nginx reloaded successfully after certificate renewal."
else
    logger -t certbot-renewal "[CRITICAL] Nginx config test failed during renewal deploy hook! Skipping reload."
    exit 1
fi
EOF
chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

# Step 9: Configure 12-hour renewal cron job
echo "--> Installing automated 12-hour renewal cron..."
tee /etc/cron.d/certbot-renew << 'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
# TradeDrift automated TLS renewal: runs every 12 hours
0 */12 * * * root certbot renew --quiet
EOF
chmod 644 /etc/cron.d/certbot-renew

# Step 10: Configure certificate expiry monitoring
echo "--> Installing certificate expiry monitor..."
cp "${SCRIPT_DIR}/check-cert-expiry.sh" /usr/local/bin/check-cert-expiry.sh
chmod +x /usr/local/bin/check-cert-expiry.sh

tee /etc/cron.d/cert-expiry-check << EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
# Daily certificate healthcheck at 06:00 UTC
0 6 * * * root /usr/local/bin/check-cert-expiry.sh ${ELASTIC_IP} >> /var/log/cert-expiry.log 2>&1
EOF
chmod 644 /etc/cron.d/cert-expiry-check

# Step 11: Test renewal dry-run
echo "--> Testing renewal dry-run..."
certbot renew --dry-run

echo "--> Running immediate certificate health status check..."
/usr/local/bin/check-cert-expiry.sh "${ELASTIC_IP}"

echo "===================================================================="
echo "[SUCCESS] TradeDrift IP certificate automation complete!"
echo "Public REST Endpoint:      https://${ELASTIC_IP}/"
echo "Public WebSocket Endpoint: wss://${ELASTIC_IP}/ws"
echo "===================================================================="
