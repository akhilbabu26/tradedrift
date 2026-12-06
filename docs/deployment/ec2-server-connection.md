# EC2 Server Connection Guidelines & Docker Logs

This guide explains how to connect to the TradeDrift production AWS EC2 server, verify system health, and inspect logs across every service flow.

---

## 1. Server Overview

| Property | Value |
| :--- | :--- |
| **Instance Name** | `tradedrift-prod` |
| **Instance ID** | `i-0d872bb1533bd7437` |
| **Region** | `ap-southeast-2` (Sydney) |
| **Instance Type** | `t3.small` (2 vCPU, 2 GiB RAM + 4 GiB Swap) |
| **OS** | Ubuntu 24.04 LTS (username: `ubuntu`) |
| **Elastic IP (Public IPv4)** | `16.178.209.157` |
| **Security Group** | `tradedrift_sg` (Ports `22` admin IPv4, `80` HTTP, `443` HTTPS/WSS) |
| **Project Directory on EC2** | `~/tradedrift` |
| **Compose File & Env** | `docker-compose.prod.yml` + `.env.production` |

---

## 2. Connecting to the EC2 Server (Windows PowerShell)

### 2.1 Standard SSH Connection
Open **Windows PowerShell** and run:

```powershell
ssh -i "C:\Users\AKHIL BABU\Downloads\tradedrift-ec2.pem.pem" ubuntu@16.178.209.157
```

When prompted about host authenticity on a new machine, type `yes` and press Enter.

### 2.2 Troubleshooting `Connection timed out` on Port 22
Because SSH (`22`) in `tradedrift_sg` is restricted to your personal IPv4 (`/32`), if your home router/ISP assigns a new IP address, SSH will time out.

1. Check your current public IPv4 in PowerShell:
   ```powershell
   Invoke-RestMethod https://api.ipify.org
   ```
2. Open **AWS Console → EC2 → Security Groups → `tradedrift_sg` → Inbound rules → Edit inbound rules**.
3. Update the **SSH (Port 22)** rule source to `<YOUR_NEW_IPV4>/32` and click **Save rules**.
4. Retry the `ssh` command.

### 2.3 Troubleshooting `UNPROTECTED PRIVATE KEY FILE` on Windows
If Windows SSH rejects the `.pem` file permissions, run these two commands in PowerShell, then retry `ssh`:

```powershell
icacls "C:\Users\AKHIL BABU\Downloads\tradedrift-ec2.pem.pem" /inheritance:r
icacls "C:\Users\AKHIL BABU\Downloads\tradedrift-ec2.pem.pem" /grant:r "$($env:USERNAME):(R)"
```

---

## 3. Initial Checks After Logging In

Once you see the `ubuntu@ip-172-31-33-91:~$` prompt, enter the project folder:

```bash
cd ~/tradedrift
```

### 3.1 Check All Container Statuses
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml ps
```
All 17 long-running containers should show `Up` (with `postgres`, `redis`, and `kafka` showing `(healthy)`).

### 3.2 Check CPU, Memory, and Swap Usage
```bash
# Per-container CPU & memory usage
docker stats --no-stream --format "table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}"

# Overall system CPU (100 - id = total CPU %)
top -bn1 | head -n 5

# Overall RAM & swap
free -h
```
> **Tip (`t3.small` CPU baseline):** Keep total CPU (`100 - id` in `top`) at or below **20%** on average so you stay within the free `t3.small` baseline and incur **$0** surplus CPU charges.

---

## 4. Docker Logs — Every Flow & Container

### 4.1 Useful Log Flags
- `-f` — Follow/stream logs live in real time (press `Ctrl + C` to stop).
- `--tail 100` — Show only the last 100 lines before streaming.
- `--since 15m` — Show logs from the last 15 minutes (e.g., `10m`, `1h`, `2026-12-05T17:00:00`).
- `| grep -i error` — Filter logs for errors only.

### 4.2 Stream All Services Together
```bash
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f --tail 50
```

---

### 4.3 Flow 1: Public API, WebSockets & Authentication
Use these when debugging login, Google OAuth, JWTs, CORS, rate limiting, or WebSocket connections:

```bash
# Public REST + WebSocket API Gateway (HTTP status codes, CORS, WS upgrades)
docker logs -f --tail 100 tradedrift-gateway-prod

# Authentication Service (Google OAuth validation, signup, login, JWT refresh)
docker logs -f --tail 100 tradedrift-auth-prod
```

---

### 4.4 Flow 2: Order Placement, Matching & Settlement
Use these to trace the full trading lifecycle from order creation to trade execution and settlement:

```bash
# Order Service (order validation, fund reservation, outbox events)
docker logs -f --tail 100 tradedrift-order-prod

# Matching Engine (in-memory orderbook matching, snapshots, HWM recovery)
docker logs -f --tail 100 tradedrift-matching-engine-prod

# Settlement Service (atomic trade settlement Kafka consumer)
docker logs -f --tail 100 tradedrift-settlement-prod

# Trade Service (trade history & DLQ)
docker logs -f --tail 100 tradedrift-trade-prod

# Market Service (market pairs, tickers, OHLC candles)
docker logs -f --tail 100 tradedrift-market-prod
```

---

### 4.5 Flow 3: Background Market Making & Simulation
Use these to inspect automated orderbook liquidity and simulated taker orders:

```bash
# Liquidity Engine (automated market maker quotes & inventory)
docker logs -f --tail 100 tradedrift-liquidity-engine-prod

# Controlled Taker (automated retail order simulation)
docker logs -f --tail 100 tradedrift-controlled-taker-prod
```

---

### 4.6 Flow 4: Wallets, Top-Up, Portfolio, Notifications & Admin
Use these to trace balances, deposits/top-ups, user holdings, push notifications, and admin actions:

```bash
# Wallet Service (double-entry ledger, reservations, outbox)
docker logs -f --tail 100 tradedrift-wallet-prod

# Wallet Top-Up Service (mock/Razorpay deposits & daily quotas)
docker logs -f --tail 100 tradedrift-wallet-topup-prod

# Portfolio Service (positions, PnL & snapshots)
docker logs -f --tail 100 tradedrift-portfolio-prod

# Notification Service (user notifications & alerts)
docker logs -f --tail 100 tradedrift-notification-prod

# Admin Service (reconciliation, operations, audit logs)
docker logs -f --tail 100 tradedrift-admin-prod
```

---

### 4.7 Flow 5: Core Infrastructure (PostgreSQL, Redis, Kafka)
Use these when checking database health, cache/orderbook state, or Kafka broker/topic issues:

```bash
# PostgreSQL 16 (11 isolated service databases)
docker logs -f --tail 100 tradedrift-postgres-prod

# Redis 7 (orderbook cache, sessions, rate-limit state)
docker logs -f --tail 100 tradedrift-redis-prod

# Apache Kafka 3.7.0 (KRaft event broker)
docker logs -f --tail 100 tradedrift-kafka-prod
```

---

## 5. Nginx & SSL Certificate Logs (Host-Level)

Nginx runs directly on the Ubuntu host (outside Docker) to terminate HTTPS/WSS on port `443` and proxy traffic to `127.0.0.1:8080`.

```bash
# View live Nginx HTTP/HTTPS access and error logs
sudo tail -f /var/log/nginx/access.log /var/log/nginx/error.log

# Check SSL certificate status and expiry (~6-day shortlived auto-renewing cert)
sudo certbot certificates

# Check automated cert expiry monitor log
cat /var/log/cert-expiry.log
```

---

## 6. Common Maintenance Commands

### Restart a Single Service
```bash
cd ~/tradedrift
docker compose --env-file .env.production -f docker-compose.prod.yml restart <service-name>
# Example:
docker compose --env-file .env.production -f docker-compose.prod.yml restart gateway
```

### Pull Code Updates & Rebuild Safely (One Service at a Time)
> **Important:** On a 2 GiB RAM `t3.small`, avoid rebuilding all 14 Go services in parallel with `up -d --build` (which can cause swap thrashing). Rebuild only changed services one at a time:

```bash
cd ~/tradedrift
git pull origin deployment/production-readiness

# Rebuild and restart a specific service (e.g., auth or gateway)
docker compose --env-file .env.production -f docker-compose.prod.yml build --progress=plain gateway
docker compose --env-file .env.production -f docker-compose.prod.yml up -d gateway
```

### Back Up All 11 PostgreSQL Databases
```bash
cd ~/tradedrift
bash scripts/deploy/backup-databases.sh
```
