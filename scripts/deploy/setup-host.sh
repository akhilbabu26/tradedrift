#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — Ubuntu 24.04 EC2 Host Provisioning Script
# File: scripts/deploy/setup-host.sh
#
# Automates:
#   1. System packages update & prerequisites.
#   2. Docker Engine & Compose plugin installation.
#   3. Docker log rotation (50MB x 3 max files).
#   4. 4GB swapfile creation.
#   5. Nginx installation & firewall verification.
#   6. Certbot installation via Snap (>= 5.4).
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$(id -u)" -ne 0 ]; then
    echo "[FATAL] This script must be run as root or with sudo." >&2
    exit 1
fi

echo "===================================================================="
echo " TradeDrift: Ubuntu 24.04 EC2 Host Provisioning"
echo "===================================================================="

# 1. Update OS packages
echo "--> Updating base packages..."
apt-get update && apt-get upgrade -y

# 2. Install host prerequisites
echo "--> Installing host utilities..."
apt-get install -y ca-certificates curl gnupg lsb-release nginx git snapd ufw

# 3. Install Docker Engine & Compose Plugin
echo "--> Configuring Docker official repository..."
install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | gpg --dearmor --yes -o /etc/apt/keyrings/docker.gpg
chmod a+r /etc/apt/keyrings/docker.gpg

echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(lsb_release -cs) stable" | tee /etc/apt/sources.list.d/docker.list > /dev/null

apt-get update
apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin

# 4. Enable docker for ubuntu user
if id -u ubuntu &>/dev/null; then
    usermod -aG docker ubuntu
fi

# 5. Configure Docker log rotation (critical for 40GB disk protection)
echo "--> Configuring Docker daemon log rotation..."
tee /etc/docker/daemon.json << 'EOF'
{
  "log-driver": "json-file",
  "log-opts": {
    "max-size": "50m",
    "max-file": "3"
  }
}
EOF
systemctl restart docker

# 6. Configure 4GB Swap Space & Kernel Memory Optimizations (t3.small safety net)
echo "--> Configuring swap and kernel memory parameters..."
bash "${SCRIPT_DIR}/setup-swap.sh"

# 7. Install and verify Certbot >= 5.4 via Snap
echo "--> Setting up Certbot via Snap..."
bash "${SCRIPT_DIR}/setup-certbot.sh"

echo "===================================================================="
echo "[SUCCESS] Host provisioning complete!"
echo "Next step: Run 'scripts/deploy/issue-ip-cert.sh <ELASTIC_IP> <EMAIL>'"
echo "===================================================================="

