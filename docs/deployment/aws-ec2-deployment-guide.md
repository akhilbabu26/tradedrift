# TradeDrift — AWS EC2 (`ap-southeast-2` / `ap-south-1`) Deployment Guide

This guide provides comprehensive, production-ready instructions for deploying the TradeDrift backend to an Amazon EC2 instance in **Sydney (`ap-southeast-2`)** or **Mumbai (`ap-south-1`)** with HTTPS and WSS (secure WebSockets) connected to the Vercel frontend.

> [!IMPORTANT]
> **No purchased domain is required.** This deployment uses an **AWS Elastic IP** as the public backend address, with HTTPS provided by a Let's Encrypt IP-address certificate (Certbot ≥ 5.4). The certificate is valid for approximately **6 days** and **must be renewed automatically every 12 hours** (Certbot skips renewal when sufficient time remains — this frequency is safe and necessary).

---

## 1. Capacity & Instance Sizing

### Memory & CPU Budget Breakdown: `t3.small` (2 vCPU, 2 GiB RAM)

With container-level resource limits, tuned Kafka JVM heap (`-Xmx256m`), bounded PostgreSQL connection pools and buffers, and Go runtime memory limits (`GOMEMLIMIT`), TradeDrift is optimized to operate on a cost-conscious **`t3.small`** instance with a **4 GiB swapfile**:

| Component | Idle Memory | Peak Memory (Demo Load) | Container Memory Limit | Criticality |
| :--- | :---: | :---: | :---: | :--- |
| **Apache Kafka 3.7.0** (KRaft, `-Xmx256m`) | ~220 MiB | ~320 MiB | 384 MiB | **Essential** |
| **PostgreSQL 16** (11 isolated databases) | ~75 MiB | ~130 MiB | 192 MiB | **Essential** |
| **Redis 7** (Orderbook depth & cache) | ~12 MiB | ~40 MiB | 64 MiB | **Essential** |
| **14 Go Microservices** (`GOMEMLIMIT` enabled) | ~264 MiB | ~448 MiB | 692 MiB total | **Essential** |
| **Host OS + Docker Daemon + Nginx** | ~350 MiB | ~410 MiB | Host RAM | **Essential** |
| **Core Stack Subtotal** | **~921 MiB** | **~1,348 MiB** | **~1,332 MiB (Containers)** | Physical RAM utilization: **~66%** |
| **Prometheus v2.53** (Optional Profile) | ~60 MiB | ~110 MiB | 150 MiB | *Optional (`monitoring` profile)* |
| **Grafana 11.0** (Optional Profile) | ~70 MiB | ~120 MiB | 160 MiB | *Optional (`monitoring` profile)* |
| **Full Stack with Monitoring** | **~1,051 MiB** | **~1,578 MiB** | **~1,642 MiB (Containers)** | Physical RAM utilization: **~77%** |

### Instance Recommendation & Cost Comparison

* **Target Instance:** **`t3.small`** (2 vCPUs, **2 GiB RAM**)
  * Hourly rate: ~$0.024/hour (~$17.52/month in `ap-southeast-2` / Sydney).
  * Storage: 40 GB gp3 SSD (~$3.84/month).
  * Elastic IP: Free while attached to a running EC2 instance.
  * **Total Estimated Cost:** **~$21.36/month** (Lowest reasonable cost for full stack).
* **Comfort / High-Concurrency Alternative:** **`t3.medium`** (2 vCPUs, **4 GiB RAM**)
  * Hourly rate: ~$0.048/hour (~$35.04/month in `ap-southeast-2`).
  * Total Estimated Cost: **~$38.88/month**.
  * Provides zero swap pressure, extra headroom for heavier concurrent simulation, and unconstrained monitoring.
* **Cost Comparison vs Managed Cloud Services:**
  * AWS RDS PostgreSQL (db.t4g.small) + MSK (Kafka) + ElastiCache + ECS Fargate: **~$250–$400/month**.
  * *Verdict:* Single EC2 `t3.small` deployment saves >90% of cloud costs while running the full authentic microservices architecture.




---

## 2. AWS Security Group Configuration

In the AWS EC2 Management Console, create a Security Group for the instance with the following inbound rules:

| Type | Port Range | Protocol | Source | Description |
| :--- | :---: | :---: | :--- | :--- |
| **SSH** | `22` | TCP | `Your_Public_IP/32` | Restrict SSH access strictly to your current admin IP |
| **HTTP** | `80` | TCP | `0.0.0.0/0` | Let's Encrypt ACME challenge & HTTP→HTTPS redirect |
| **HTTPS** | `443` | TCP | `0.0.0.0/0` | Public REST APIs and Secure WebSockets (`wss://`) |

> [!CAUTION]
> **Do NOT expose internal ports:** Keep ports `5432` (Postgres), `6379` (Redis), `29092` (Kafka), `50051–50059` (gRPC), `8080` (Gateway), `8082` (Matching), `8085` (Admin), and `9090` (Prometheus) closed to the internet. They operate exclusively inside Docker's internal private network (`tradedrift-prod-net`).

---

## 3. Provisioning the Linux EC2 Host

### Step 3.1: Connect to your EC2 Instance
```bash
ssh -i /path/to/your-key.pem ubuntu@<ELASTIC_IP>
```

### Step 3.2: System Update, Docker & Certbot Installation
Run these commands on the Ubuntu EC2 instance:
```bash
# 1. Update OS packages
sudo apt-get update && sudo apt-get upgrade -y

# 2. Install prerequisites (nginx, git, snap core — do NOT install certbot via apt)
sudo apt-get install -y ca-certificates curl gnupg lsb-release nginx git snapd

# 3. Install Docker Engine
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# 4. Enable non-root docker management
sudo usermod -aG docker ubuntu

# 5. Configure Docker log rotation (critical for 40GB disk protection)
sudo tee /etc/docker/daemon.json << 'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "50m",
    "max-file": "3"
  }
}
EOF
sudo systemctl restart docker

# 6. Configure 4GB Swap Space (safety net against burst OOM kills)
if [ ! -f /swapfile ]; then
    sudo fallocate -l 4G /swapfile
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
fi

# 7. Install Certbot >= 5.4 via snap (REQUIRED for IP-address certificate support)
#    Ubuntu 24.04 apt ships Certbot ~2.x which does NOT support --ip-address.
#    The snap version stays current and supports IP certificates.
sudo snap install core && sudo snap refresh core
sudo snap install --classic certbot
sudo ln -sf /snap/bin/certbot /usr/bin/certbot

# Verify version — must be 5.4 or higher:
certbot --version

# Apply docker group changes to current subshell
newgrp docker
```

> [!WARNING]
> **Do not install `certbot` or `python3-certbot-nginx` via `apt`.** The apt version on Ubuntu 24.04 is typically 2.x and does **not** support the `--ip-address` flag required for Let's Encrypt IP certificates. Always install via `snap`.

---

## 4. Deploying TradeDrift Application

### Step 4.1: Clone the Repository
> [!IMPORTANT]
> Ensure all local changes, scripts, and Docker Compose configurations on `deployment/production-readiness` have been committed and pushed to GitHub prior to cloning on EC2.

```bash
git clone https://github.com/akhilbabu26/tradedrift.git
cd tradedrift
git checkout deployment/production-readiness
```

### Step 4.2: Configure Production Environment Variables
TradeDrift standardizes on `.env.production` for all production Compose and migration commands:

```bash
# Copy template to .env.production (never overwrite existing production config)
cp -n .env.production.template .env.production

# Generate cryptographically strong random secrets:
JWT_KEY=$(openssl rand -hex 32)
RECON_KEY=$(openssl rand -hex 32)
TOPUP_KEY=$(openssl rand -hex 32)
PG_PASS=$(openssl rand -hex 24)
GRAFANA_PASS=$(openssl rand -hex 20)

# Replace placeholders in .env.production:
sed -i "s/REPLACE_WITH_SECURE_32_BYTE_HEX_JWT_SECRET/$JWT_KEY/" .env.production
sed -i "s/REPLACE_WITH_SECURE_32_BYTE_HEX_RECONCILIATION_SECRET/$RECON_KEY/" .env.production
sed -i "s/REPLACE_WITH_SECURE_32_BYTE_HEX_WEBHOOK_SECRET/$TOPUP_KEY/" .env.production
sed -i "s/REPLACE_WITH_STRONG_POSTGRES_PASSWORD/$PG_PASS/" .env.production
sed -i "s/REPLACE_WITH_SECURE_GRAFANA_ADMIN_PASSWORD/$GRAFANA_PASS/" .env.production

# Restrict file permissions strictly to owner (read/write only)
chmod 600 .env.production

# Verification: Ensure zero unresolved placeholders remain before proceeding
if grep -Eqi "(REPLACE_WITH|CHANGE_ME|<.*>)" .env.production; then
    echo "[ERROR] Unresolved placeholders detected in .env.production:"
    grep -Eoi "(REPLACE_WITH[A-Z0-9_]*|CHANGE_ME|<.*>)" .env.production
    exit 1
fi
echo "[OK] Environment file .env.production configured safely."
```

### Step 4.3: Safe Phased Deployment Workflow

#### Phase 1: Launch Core Infrastructure
Start the data stores and message broker first:
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis kafka kafka-init

# Wait 15-20 seconds and verify healthchecks:
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```
Ensure `postgres`, `redis`, and `kafka` report `healthy`, and `kafka-init` reports `exited (0)`.

#### Phase 2: Run Database Migration Preflight & Verification
Verify connectivity, DSN validity, and schema state across all 11 databases:
```bash
# 1. Run read-only preflight verification across all 11 databases:
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migration -service=all -action=verify -strict

# 2. Inspect migration versions (should show pending on initial deploy):
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migration -service=all -action=status -strict
```

#### Phase 3: Create Pre-Migration Database Snapshot (Crucial for Updates)
Execute the hardened cluster backup script. This streams `pg_dumpall` through gzip with `pipefail` enabled, validates `gzip -t` block integrity, and verifies all 11 TradeDrift databases are present in the dump:
```bash
bash scripts/deploy/backup-databases.sh
```

#### Phase 4: Apply Database Migrations
Execute schema creation across all 11 services:
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml run --rm migration -service=all -action=up -strict
```

#### Phase 5: Launch Microservices, Gateway & Monitoring
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build

# Confirm all 17 containers are healthy and running:
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```

---

## 5. Nginx Reverse Proxy with TLS & WebSockets

This deployment uses a **bare Elastic IP** (no domain name). Nginx is configured with the IP address directly as `server_name`. TLS certificates are issued for the IP address by Let's Encrypt.

> [!NOTE]
> The Nginx configuration is applied in **two phases**. Phase A (HTTP only) must be active before the certificate is issued — it serves the ACME challenge. Phase B (HTTPS) replaces it after the certificate is in place.
>
> **Automated Option:** You can run the all-in-one automation script [`scripts/deploy/issue-ip-cert.sh`](file:///c:/Users/AKHIL%20BABU/OneDrive/Desktop/tradedrift/scripts/deploy/issue-ip-cert.sh):
> ```bash
> sudo bash scripts/deploy/issue-ip-cert.sh <ELASTIC_IP> [ADMIN_EMAIL]
> ```
> Or execute the manual steps 5.1 through 5.5 below.

### Step 5.1: Create the ACME Challenge Directory
```bash
sudo mkdir -p /var/www/certbot
```

### Step 5.2: Configure Nginx — Phase A (HTTP Only, Pre-Certificate)
This phase serves the Let's Encrypt ACME challenge on port 80. Apply this config first, before running Certbot.

Replace `<ELASTIC_IP>` with your actual Elastic IP address (e.g., `13.235.1.100`):

```bash
# Replace <ELASTIC_IP> with your actual Elastic IP before running:
ELASTIC_IP="<ELASTIC_IP>"

sudo tee /etc/nginx/sites-available/tradedrift << EOF
map \$http_upgrade \$connection_upgrade {
    default upgrade;
    ''      close;
}

# Phase A: HTTP only — required for Let's Encrypt ACME challenge
server {
    listen 80;
    listen [::]:80;
    server_name ${ELASTIC_IP};

    # Serve ACME challenge files for Certbot webroot verification
    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    # Redirect all other HTTP traffic to HTTPS (will activate after cert is issued)
    location / {
        return 301 https://\$host\$request_uri;
    }
}
EOF

sudo ln -sf /etc/nginx/sites-available/tradedrift /etc/nginx/sites-enabled/
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl restart nginx
```

### Step 5.3: Issue the Let's Encrypt IP-Address Certificate
> [!IMPORTANT]
> **Issue a staging certificate first** to verify the ACME challenge is working without consuming your production rate limit quota.

```bash
# Replace <ELASTIC_IP> with your actual Elastic IP:
ELASTIC_IP="<ELASTIC_IP>"

# Step A: Staging test (verify ACME challenge works — does not issue a trusted cert)
sudo certbot certonly \
  --staging \
  --preferred-profile shortlived \
  --webroot \
  --webroot-path /var/www/certbot \
  --ip-address "${ELASTIC_IP}" \
  --non-interactive \
  --agree-tos \
  -m admin@example.com

# If staging succeeds, issue the real (trusted) certificate:
sudo certbot certonly \
  --preferred-profile shortlived \
  --webroot \
  --webroot-path /var/www/certbot \
  --ip-address "${ELASTIC_IP}" \
  --non-interactive \
  --agree-tos \
  -m admin@example.com

# Confirm the certificate was issued:
sudo certbot certificates
```

> [!NOTE]
> The Let's Encrypt IP certificate is valid for approximately **6 days (160 hours)**. This is a fixed property of `--preferred-profile shortlived` certificates — it cannot be extended. Automatic renewal (Step 5.5) is mandatory.

### Step 5.4: Configure Nginx — Phase B (Full HTTPS + WebSocket)
Replace the Phase A config with the full HTTPS configuration after the certificate is issued.

Replace `<ELASTIC_IP>` with your actual Elastic IP:

```bash
ELASTIC_IP="<ELASTIC_IP>"

sudo tee /etc/nginx/sites-available/tradedrift << EOF
map \$http_upgrade \$connection_upgrade {
    default upgrade;
    ''      close;
}

# HTTP: serve ACME renewal challenges; redirect everything else to HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name ${ELASTIC_IP};

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://\$host\$request_uri;
    }
}

# HTTPS: TLS termination, reverse proxy to gateway, WebSocket upgrade
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ${ELASTIC_IP};

    ssl_certificate     /etc/letsencrypt/live/${ELASTIC_IP}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/${ELASTIC_IP}/privkey.pem;
    ssl_protocols       TLSv1.2 TLSv1.3;
    ssl_ciphers         HIGH:!aNULL:!MD5;

    client_max_body_size 10M;

    # Gateway REST API Proxy
    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }

    # Gateway Real-Time WebSocket Proxy (/ws)
    location /ws {
        proxy_pass http://127.0.0.1:8080/ws;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$connection_upgrade;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;

        # Keep alive long-lived ticker & orderbook streams
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF

sudo nginx -t && sudo systemctl reload nginx
```

Verify HTTPS is working:
```bash
# Test from EC2 (self-signed staging cert: use -k; production cert: omit -k)
curl -i https://<ELASTIC_IP>/health
```
Expected: `{"status":"alive"}` with HTTP 200.

### Step 5.5: Configure Automatic Certificate Renewal
Because the certificate expires in ~6 days, renewal must run automatically. Certbot skips renewal when enough time remains, so running it every 12 hours is safe and ensures the certificate never expires:

```bash
# Create Nginx reload deploy hook (validates syntax with nginx -t before reloading)
sudo tee /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh << 'EOF'
#!/bin/bash
set -euo pipefail
if nginx -t >/dev/null 2>&1; then
    systemctl reload nginx
    logger -t certbot-renewal "[OK] Nginx reloaded successfully after certificate renewal."
else
    logger -t certbot-renewal "[CRITICAL] Nginx config test failed during renewal deploy hook! Skipping reload."
    exit 1
fi
EOF
sudo chmod +x /etc/letsencrypt/renewal-hooks/deploy/reload-nginx.sh

# Install a cron job to attempt renewal every 12 hours with explicit environment
sudo tee /etc/cron.d/certbot-renew << 'EOF'
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
0 */12 * * * root certbot renew --quiet
EOF
sudo chmod 644 /etc/cron.d/certbot-renew

# Test the renewal configuration (dry run — no certificate is modified):
sudo certbot renew --dry-run
```

> [!NOTE]
> **WebSocket Behavior During Certificate Renewal Reload:**
> When Certbot executes `systemctl reload nginx`, Nginx re-reads the active certificate files and gracefully cycles worker processes. Active WebSocket connections (`wss://<ELASTIC_IP>/ws`) will experience a TCP disconnection as worker processes drain.
> The TradeDrift frontend recovers from this seamlessly: `WebSocketService` detects the unexpected closure, activates exponential backoff, automatically re-authenticates using the current valid JWT, and re-subscribes to all active orderbook, ticker, and notification streams.

> [!CAUTION]
> If the cron job is not configured, the certificate will expire in ~6 days and **all HTTPS and WSS traffic will fail**. Verify the cron entry is active: `sudo cat /etc/cron.d/certbot-renew`.

---

## 6. Frontend Vercel Integration

The TradeDrift frontend reads backend URLs from Vite environment variables at build time. These must be set in the **Vercel Dashboard** (not in `frontend/.env` — that file is for local development only).

### Step 6.1: Set Vercel Environment Variables

In your Vercel Dashboard for `tradedrift-frontend`:
1. Navigate to **Project Settings → Environment Variables**.
2. Set the following variables for the **Production** environment:

| Variable | Value | Description |
| :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `https://<ELASTIC_IP>` | Axios base URL for all REST API calls |
| `VITE_TOPUP_API_BASE_URL` | `https://<ELASTIC_IP>` | Top-up service API (must be set explicitly) |
| `VITE_WS_URL` | `wss://<ELASTIC_IP>/ws` | Secure WebSocket endpoint |
| `VITE_GOOGLE_CLIENT_ID` | `<your-google-client-id>` | Google OAuth client ID (already set) |
| `VITE_RAZORPAY_KEY_ID` | `<your-razorpay-test-key>` | Razorpay test key (mock mode — already set) |

> [!NOTE]
> `VITE_TOPUP_API_BASE_URL` has a code-level fallback to `VITE_API_BASE_URL`, but it **must be set explicitly** in Vercel to avoid any ambiguity with partial deployments or fallback chaining.

### Step 6.2: Trigger a Vercel Redeploy
After setting environment variables, trigger a fresh deployment:
- Vercel Dashboard → **Deployments → Redeploy** (select "Use existing build cache: No"), or
- Push a trivial commit to the frontend branch to trigger auto-deploy.

### Step 6.3: CORS Note
The gateway reads `CORS_ORIGIN` from the Docker Compose environment, which is mapped from `CORS_ALLOWED_ORIGINS` in `.env.production`. The template sets:
```
CORS_ALLOWED_ORIGINS=https://tradedrift-frontend.vercel.app
```
This is correct and requires no change. The Vercel frontend origin is already allow-listed.

---

## 7. Certificate Expiry Monitoring

Because IP certificates expire in ~6 days, monitor expiry proactively:

```bash
# Check certificate expiry dates (run on EC2):
sudo certbot certificates

# Or check via OpenSSL from any machine:
echo | openssl s_client -connect <ELASTIC_IP>:443 2>/dev/null | openssl x509 -noout -dates
```

### Optional: Expiry Alert Cron
Add an alert script that emails or logs a warning if fewer than 2 days remain:
```bash
sudo tee /usr/local/bin/check-cert-expiry.sh << 'EOF'
#!/bin/bash
ELASTIC_IP="<ELASTIC_IP>"
EXPIRY=$(echo | openssl s_client -connect "${ELASTIC_IP}:443" 2>/dev/null \
  | openssl x509 -noout -enddate 2>/dev/null | cut -d= -f2)
EXPIRY_EPOCH=$(date -d "${EXPIRY}" +%s 2>/dev/null || gdate -d "${EXPIRY}" +%s)
NOW_EPOCH=$(date +%s)
DAYS_LEFT=$(( (EXPIRY_EPOCH - NOW_EPOCH) / 86400 ))
if [ "${DAYS_LEFT}" -lt 2 ]; then
  echo "[CERT ALERT] TradeDrift TLS certificate expires in ${DAYS_LEFT} day(s)! Renewal may have failed." \
    | logger -t certbot-alert
fi
EOF
sudo chmod +x /usr/local/bin/check-cert-expiry.sh

# Run daily at 06:00 AM:
echo "0 6 * * * root /usr/local/bin/check-cert-expiry.sh" | sudo tee /etc/cron.d/cert-expiry-check
```

---

## 8. Operations, Backups & Maintenance Runbook

### Private Grafana Dashboard Access
Grafana binds strictly to `127.0.0.1:3000` to prevent public access. Access it securely via SSH port forwarding:

**From your local machine:**
```powershell
# PowerShell on Windows:
ssh -i C:\path\to\your-key.pem -L 3000:localhost:3000 ubuntu@<ELASTIC_IP>
```
Open **`http://localhost:3000`** in your browser. Log in as `admin` with `GF_SECURITY_ADMIN_PASSWORD` from `.env.production`.

### Health & Readiness Checks
```bash
# Internal Gateway healthcheck:
curl -i http://127.0.0.1:8080/health

# Public TLS healthcheck (replace with your Elastic IP):
curl -i https://<ELASTIC_IP>/health
```

### Container Logs
```bash
# Stream logs for a specific service:
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f gateway

# Stream logs for matching engine:
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f matching-engine
```

### Automated Database Backup
TradeDrift provides a hardened backup script at [`scripts/deploy/backup-databases.sh`](file:///c:/Users/AKHIL%20BABU/OneDrive/Desktop/tradedrift/scripts/deploy/backup-databases.sh) that:
- Dumps the entire PostgreSQL cluster (all 11 databases and global roles).
- Enables `set -euo pipefail` to catch upstream `pg_dumpall` or compression failures.
- Writes to a staging temporary file and verifies non-empty size and `gzip -t` archive integrity.
- Asserts that all 11 TradeDrift databases are present in the dump stream before promoting to final filename.
- Restricts permissions (`chmod 600`) and enforces a 7-day retention cleanup.

Schedule daily execution via `sudo crontab -e`:
```cron
# Run daily database backup at 02:00 AM UTC
0 2 * * * /home/ubuntu/tradedrift/scripts/deploy/backup-databases.sh >> /home/ubuntu/backups/backup.log 2>&1
```

### Verified Database Restore Procedure
To restore from a backup snapshot, use [`scripts/deploy/restore-databases.sh`](file:///c:/Users/AKHIL%20BABU/OneDrive/Desktop/tradedrift/scripts/deploy/restore-databases.sh):
```bash
# Syntax: bash scripts/deploy/restore-databases.sh <BACKUP_FILE> --confirm-restore
bash scripts/deploy/restore-databases.sh /home/ubuntu/backups/tradedrift_<TIMESTAMP>.sql.gz --confirm-restore
```

The restore runner:
1. Validates `gzip -t` archive integrity prior to decompression.
2. Checks that the PostgreSQL container is running and healthy (`pg_isready`).
3. Executes the restore with `ON_ERROR_STOP=1`.
4. Performs post-restore verification: queries `pg_database` and asserts all 11 isolated TradeDrift databases exist.

---

## 9. Deployment Checklist

Use this checklist for the first deployment or any re-deployment from scratch.

```
[ ]  1. Launch t3.small EC2 (or t3.medium), Ubuntu 24.04 LTS, 40 GB gp3, ap-southeast-2 (or ap-south-1)
[ ]  2. Allocate an AWS Elastic IP → Associate with the EC2 instance
[ ]  3. Security Group: 22/TCP (your IP only), 80/TCP (all), 443/TCP (all)
[ ]  4. SSH in; complete Step 3.2 (OS update, Docker, snap Certbot ≥ 5.4, 4GB swap + kernel memory tuning via scripts/deploy/setup-swap.sh)
[ ]  5. Verify: certbot --version  (must show 5.4+)
[ ]  6. git clone https://github.com/akhilbabu26/tradedrift.git && git checkout deployment/production-readiness
[ ]  7. cp -n .env.production.template .env.production  → fill all secrets (Step 4.2)
[ ]  8. Validate: grep -Eqi "(REPLACE_WITH|CHANGE_ME|<.*>)" .env.production && echo FAIL || echo OK
[ ]  9. Run automated IP certificate provisioning:
        sudo bash scripts/deploy/issue-ip-cert.sh <ELASTIC_IP> <YOUR_EMAIL>
        (Handles Stage A Nginx, staging check, production cert without --force-renewal, Stage B Nginx, renewal deploy hook with nginx -t, and 12-hour cron)
[ ] 10. Verify TLS active: sudo nginx -t && sudo certbot certificates
[ ] 11. Start infrastructure: docker compose --env-file .env.production -f docker-compose.prod.yml up -d postgres redis kafka kafka-init
[ ] 12. Wait 20s; verify healthchecks: docker compose ... ps  (postgres/redis/kafka = healthy)
[ ] 13. Run migration preflight: docker compose ... run --rm migration -service=all -action=verify -strict
[ ] 14. Run migration status: docker compose ... run --rm migration -service=all -action=status -strict
[ ] 15. Create pre-migration backup: bash scripts/deploy/backup-databases.sh
[ ] *** APPROVAL GATE *** — review status output and confirm backup file before proceeding
[ ] 16. Apply migrations: docker compose ... run --rm migration -service=all -action=up -strict
[ ] 17. Verify migrations: docker compose ... run --rm migration -service=all -action=status -strict
[ ] 18. Launch core exchange stack: docker compose --env-file .env.production -f docker-compose.prod.yml up -d --build
        (Optional: add '--profile monitoring' if Prometheus & Grafana are desired)
[ ] 19. Confirm all core containers healthy: docker compose ... ps
[ ] 20. Test public HTTPS: curl -i https://<ELASTIC_IP>/health  → {"status":"alive"}
[ ] 21. Vercel Dashboard: set VITE_API_BASE_URL, VITE_TOPUP_API_BASE_URL, VITE_WS_URL → Redeploy
[ ] 22. Test WebSocket end-to-end via browser console: wss://<ELASTIC_IP>/ws
[ ] 23. Monitor certificate: sudo /usr/local/bin/check-cert-expiry.sh <ELASTIC_IP>
[ ] 24. (If monitoring enabled) SSH port-forward to Grafana and confirm dashboards load (Step 8)
```
