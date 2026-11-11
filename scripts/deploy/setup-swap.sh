#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — AWS EC2 Memory & Swap Optimization Script
# File: scripts/deploy/setup-swap.sh
# Target: AWS EC2 t3.small (2 vCPU, 2 GiB RAM) — Ubuntu 24.04 LTS
#
# Purpose:
#   1. Configures 4 GiB swapfile (providing 6 GiB total virtual memory headroom).
#   2. Optimizes Linux VM subsystem (swappiness=10, vfs_cache_pressure=50).
#   3. Enables Redis memory overcommit (vm.overcommit_memory=1).
#   4. Increases TCP backlog (net.core.somaxconn=1024) for Nginx & Gateway.
# ==============================================================================
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
    echo "[FATAL] This script must be run as root or with sudo." >&2
    exit 1
fi

SWAP_SIZE_GB=4
SWAP_FILE="/swapfile"

echo "===================================================================="
echo " TradeDrift: Configuring Swap & Virtual Memory Subsystem"
echo " Target Instance: t3.small (2 GiB RAM + ${SWAP_SIZE_GB} GiB Swap)"
echo "===================================================================="

# 1. Create and activate swapfile if not already present
if [ ! -f "${SWAP_FILE}" ]; then
    echo "--> Creating ${SWAP_SIZE_GB}GB swapfile at ${SWAP_FILE}..."
    if ! fallocate -l "${SWAP_SIZE_GB}G" "${SWAP_FILE}" 2>/dev/null; then
        echo "    [WARN] fallocate failed, falling back to dd..."
        dd if=/dev/zero of="${SWAP_FILE}" bs=1M count=$((SWAP_SIZE_GB * 1024)) status=progress
    fi

    chmod 600 "${SWAP_FILE}"
    mkswap "${SWAP_FILE}"
    swapon "${SWAP_FILE}"

    # Persist in /etc/fstab
    if ! grep -E -q "^${SWAP_FILE}[[:space:]]" /etc/fstab; then
        echo "${SWAP_FILE} none swap sw 0 0" >> /etc/fstab
        echo "    [OK] Added swap entry to /etc/fstab"
    fi
    echo "[OK] Swapfile created and activated successfully."
else
    echo "--> ${SWAP_FILE} already exists."
    if ! swapon --show | grep -q "${SWAP_FILE}"; then
        echo "    Activating existing ${SWAP_FILE}..."
        swapon "${SWAP_FILE}"
    fi
    echo "[OK] Swap is active."
fi

# 2. Kernel Memory Subsystem Tuning for t3.small (2 GiB RAM)
echo "--> Applying kernel sysctl memory parameters..."
cat > /etc/sysctl.d/99-tradedrift.conf << 'EOF'
# TradeDrift t3.small Production Kernel Optimizations

# vm.swappiness = 10: Prevents kernel from eagerly paging anonymous memory to disk.
# Swaps only when physical RAM pressure is genuinely high (>90%).
vm.swappiness=10

# vm.vfs_cache_pressure = 50: Retains dentries and inode cache in RAM to prevent disk churn.
vm.vfs_cache_pressure=50

# vm.overcommit_memory = 1: Crucial for Redis BGSAVE (background snapshot) to avoid fork errors.
vm.overcommit_memory=1

# net.core.somaxconn = 1024: Increases TCP socket backlog for high connection bursts.
net.core.somaxconn=1024
EOF

sysctl --system > /dev/null
echo "[OK] Sysctl parameters applied."

# 3. Verification output
echo "===================================================================="
echo " Verification:"
echo "===================================================================="
free -h
echo "--- Active Sysctl Settings ---"
sysctl vm.swappiness vm.vfs_cache_pressure vm.overcommit_memory net.core.somaxconn
echo "===================================================================="
echo "[SUCCESS] Swap and kernel memory optimization complete!"
echo "===================================================================="

