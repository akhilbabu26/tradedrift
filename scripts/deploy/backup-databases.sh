#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — Hardened PostgreSQL Multi-Database Backup Pipeline
# File: scripts/deploy/backup-databases.sh
#
# Covers:
#   - All 11 TradeDrift databases (admin, auth, market, matching, notification,
#     order, portfolio, settlement, topup, trade, wallet)
#   - Global cluster objects (roles, permissions, database definitions)
#
# Safety Guarantees:
#   - set -euo pipefail (stops on dump or compression failure)
#   - Atomic write via temporary staging file (no corrupt partial backups)
#   - Cleanup trap removes temporary files on failure
#   - Verification: non-empty check + gzip -t integrity check + database coverage
#   - Strict file permissions (0600)
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"

BACKUP_DIR="${BACKUP_DIR:-/home/ubuntu/backups}"
ENV_FILE="${ENV_FILE:-${ROOT_DIR}/.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/docker-compose.prod.yml}"
PG_USER="${POSTGRES_USER:-tradedrift_admin}"

mkdir -p "${BACKUP_DIR}"

TIMESTAMP=$(date +%Y%m%d_%H%M%S)
TEMP_BACKUP="${BACKUP_DIR}/.tmp_tradedrift_${TIMESTAMP}.sql.gz"
FINAL_BACKUP="${BACKUP_DIR}/tradedrift_${TIMESTAMP}.sql.gz"

# Cleanup trap: if script exits before final rename, delete temporary file
cleanup() {
    local exit_code=$?
    if [ -f "${TEMP_BACKUP}" ]; then
        echo "[WARNING] Cleaning up incomplete temporary backup file..." >&2
        rm -f "${TEMP_BACKUP}"
    fi
    exit "${exit_code}"
}
trap cleanup EXIT

echo "===================================================================="
echo " TradeDrift: Hardened Database Backup Pipeline"
echo " Timestamp:   ${TIMESTAMP}"
echo " Destination: ${FINAL_BACKUP}"
echo "===================================================================="

# Step 1: Pre-check PostgreSQL container health
if ! docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T postgres pg_isready -U "${PG_USER}" -d postgres >/dev/null 2>&1; then
    echo "[FATAL] PostgreSQL is not ready or container is not running." >&2
    exit 1
fi

# Step 2: Stream pg_dumpall through gzip to temporary file
echo "--> Dumping cluster and compressing with gzip (pipefail enabled)..."
docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" \
    exec -T postgres pg_dumpall -U "${PG_USER}" | gzip -9 > "${TEMP_BACKUP}"

# Step 3: Validate output file exists and is non-empty
if [ ! -s "${TEMP_BACKUP}" ]; then
    echo "[FATAL] Backup file was not created or is 0 bytes in size." >&2
    exit 2
fi

# Step 4: Validate gzip compression integrity
echo "--> Validating gzip archive integrity (gzip -t)..."
if ! gzip -t "${TEMP_BACKUP}" 2>/dev/null; then
    echo "[FATAL] gzip integrity check failed! Archive is corrupted." >&2
    exit 3
fi

# Step 5: Verify multi-database coverage
echo "--> Verifying database coverage in dump..."
DATABASES=(
    "tradedrift_admin"
    "tradedrift_auth"
    "tradedrift_market"
    "tradedrift_matching"
    "tradedrift_notification"
    "tradedrift_order"
    "tradedrift_portfolio"
    "tradedrift_settlement"
    "tradedrift_topup"
    "tradedrift_trade"
    "tradedrift_wallet"
)

# Uncompress header/content stream to inspect database definitions
DUMP_HEADER=$(gunzip -c "${TEMP_BACKUP}" | head -n 500)
for db in "${DATABASES[@]}"; do
    if ! echo "${DUMP_HEADER}" | grep -Eq "(CREATE DATABASE.*${db}|connect.*${db})"; then
        # Deep check if not in first 500 lines
        if ! gunzip -c "${TEMP_BACKUP}" | grep -m1 -q "${db}"; then
            echo "[FATAL] Dump integrity verification failed: '${db}' not found in backup stream!" >&2
            exit 4
        fi
    fi
done
echo "[OK] All 11 TradeDrift databases verified in dump."

# Step 6: Atomic promotion of temp file to final backup
mv "${TEMP_BACKUP}" "${FINAL_BACKUP}"
chmod 600 "${FINAL_BACKUP}"

BACKUP_SIZE=$(ls -lh "${FINAL_BACKUP}" | awk '{print $5}')
echo "===================================================================="
echo "[SUCCESS] Backup completed and verified successfully!"
echo "File: ${FINAL_BACKUP} (${BACKUP_SIZE})"
echo "===================================================================="

# Step 7: Rotate backups older than 7 days
echo "--> Cleaning up backups older than 7 days..."
find "${BACKUP_DIR}" -type f -name "tradedrift_*.sql.gz" -mtime +7 -delete || true
echo "[OK] Retention cleanup complete."

