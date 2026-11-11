#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — Host Certbot Setup & Version Verification
# File: scripts/deploy/setup-certbot.sh
#
# Installs Certbot >= 5.4 via Snap (required for Let's Encrypt IP certificates)
# and verifies CLI support for --ip-address and --preferred-profile.
# ==============================================================================
set -euo pipefail

echo "===================================================================="
echo " TradeDrift: Certbot Setup & Verification"
echo "===================================================================="

# Ensure script is run with root privileges
if [ "$(id -u)" -ne 0 ]; then
    echo "[FATAL] This script must be run as root or with sudo." >&2
    exit 1
fi

# Ensure snapd is installed
if ! command -v snap &> /dev/null; then
    echo "--> Installing snapd..."
    apt-get update
    apt-get install -y snapd
fi

# Ensure snap core is up-to-date
echo "--> Refreshing snap core..."
snap install core || true
snap refresh core

# Remove any legacy apt certbot to avoid command collision
if dpkg -l | grep -q certbot; then
    echo "--> Removing legacy apt certbot package..."
    apt-get remove -y certbot python3-certbot-nginx || true
fi

# Install latest stable Certbot via Snap
echo "--> Installing classic Certbot via Snap..."
snap install --classic certbot
ln -sf /snap/bin/certbot /usr/bin/certbot

# Verify installed Certbot version
CERTBOT_VER=$(certbot --version 2>&1 | awk '{print $2}')
echo "--> Installed Certbot version: ${CERTBOT_VER}"

# Validate version >= 5.4
MAJOR=$(echo "${CERTBOT_VER}" | cut -d. -f1)
MINOR=$(echo "${CERTBOT_VER}" | cut -d. -f2)

if [ "${MAJOR}" -lt 5 ] || { [ "${MAJOR}" -eq 5 ] && [ "${MINOR}" -lt 4 ]; }; then
    echo "[FATAL] Certbot version ${CERTBOT_VER} is below the required 5.4 for IP certificates." >&2
    echo "        Please ensure snap channels are delivering latest upstream." >&2
    exit 1
fi

# Verify CLI flags support
echo "--> Validating CLI support for IP certificates..."
if ! certbot certonly --help | grep -q -- "--ip-address"; then
    echo "[FATAL] Installed Certbot binary does not support the '--ip-address' flag." >&2
    exit 1
fi

if ! certbot certonly --help | grep -q -- "--preferred-profile"; then
    echo "[FATAL] Installed Certbot binary does not support the '--preferred-profile' flag." >&2
    exit 1
fi

echo "===================================================================="
echo "[OK] Certbot ${CERTBOT_VER} is installed and verified for IP certificates."
echo "===================================================================="

