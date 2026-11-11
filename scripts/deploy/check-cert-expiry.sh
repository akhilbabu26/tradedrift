#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — IP Certificate Expiry Monitor
# File: scripts/deploy/check-cert-expiry.sh
#
# Inspects the expiration date of the Let's Encrypt IP certificate.
# Because shortlived certificates are valid for ~6 days, an alert is triggered
# if fewer than 2 days (48 hours) remain.
# ==============================================================================
set -euo pipefail

ELASTIC_IP="${1:-}"

if [ -z "${ELASTIC_IP}" ]; then
    # Try reading from Nginx config if not supplied
    if [ -f /etc/nginx/sites-available/tradedrift ]; then
        ELASTIC_IP=$(grep -m1 "server_name" /etc/nginx/sites-available/tradedrift | awk '{print $2}' | tr -d ';')
    fi
fi

if [ -z "${ELASTIC_IP}" ] || [ "${ELASTIC_IP}" = "__ELASTIC_IP__" ]; then
    echo "[ERROR] Usage: $0 <ELASTIC_IP>" >&2
    exit 1
fi

CERT_FILE="/etc/letsencrypt/live/${ELASTIC_IP}/fullchain.pem"

if [ ! -f "${CERT_FILE}" ]; then
    echo "[ALERT] Certificate file not found at ${CERT_FILE}" >&2
    logger -t tradedrift-cert-alert "[ALERT] Certificate file not found at ${CERT_FILE}"
    exit 2
fi

# Extract expiration timestamp via OpenSSL
END_DATE=$(openssl x509 -enddate -noout -in "${CERT_FILE}" | cut -d= -f2)
EXPIRY_EPOCH=$(date -d "${END_DATE}" +%s 2>/dev/null || date -j -f "%b %d %T %Y %Z" "${END_DATE}" +%s)
NOW_EPOCH=$(date +%s)
DIFF_SECONDS=$((EXPIRY_EPOCH - NOW_EPOCH))
HOURS_LEFT=$((DIFF_SECONDS / 3600))
DAYS_LEFT=$((HOURS_LEFT / 24))

echo "--------------------------------------------------------------------"
echo " TradeDrift Certificate Expiry Status"
echo " IP:              ${ELASTIC_IP}"
echo " Certificate:     ${CERT_FILE}"
echo " Expires On:      ${END_DATE}"
echo " Time Remaining:  ${HOURS_LEFT} hours (~${DAYS_LEFT} days)"
echo "--------------------------------------------------------------------"

if [ "${DIFF_SECONDS}" -le 0 ]; then
    MSG="[CRITICAL] TLS certificate for ${ELASTIC_IP} has EXPIRED! Immediate manual renewal required."
    echo "${MSG}" >&2
    logger -t tradedrift-cert-alert "${MSG}"
    exit 3
elif [ "${HOURS_LEFT}" -lt 48 ]; then
    MSG="[WARNING] TLS certificate for ${ELASTIC_IP} has only ${HOURS_LEFT}h left (< 48h). Check automated renewal cron!"
    echo "${MSG}" >&2
    logger -t tradedrift-cert-alert "${MSG}"
    exit 1
else
    echo "[OK] Certificate is valid. Automated renewal is healthy."
    exit 0
fi

