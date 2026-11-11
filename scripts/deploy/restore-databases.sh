#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — Verified Multi-Database Restore Runner
# File: scripts/deploy/restore-databases.sh
#
# Safety Requirements:
#   - Requires explicit path to a verified .sql.gz backup file
#   - Requires explicit --confirm-restore flag
#   - Validates gzip archive integrity (gzip -t) before restoring
#   - Validates that target PostgreSQL container is online and healthy
#   - Restores cluster globals and all 11 TradeDrift databases
#   - Post-restore verification: asserts all 11 databases exist
# ==============================================================================
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/../.." && pwd)"

BACKUP_FILE="${1:-}"
CONFIRM_FLAG="${2:-}"

ENV_FILE="${ENV_FILE:-${ROOT_DIR}/.env.production}"
COMPOSE_FILE="${COMPOSE_FILE:-${ROOT_DIR}/docker-compose.prod.yml}"
PG_USER="${POSTGRES_USER:-tradedrift_admin}"

if [ -z "${BACKUP_FILE}" ]; then
    echo "Usage: $0 <BACKUP_FILE.sql.gz> --confirm-restore" >&2
    echo "Example: $0 /home/ubuntu/backups/tradedrift_20261104_120000.sql.gz --confirm-restore" >&2
    exit 1
fi

if [ "${CONFIRM_FLAG}" != "--confirm-restore" ]; then
    echo "[FATAL] You must pass --confirm-restore to execute a database restore." >&2
    echo "        Restoring overwrites or re-applies data to the running database." >&2
    exit 1
fi

if [ ! -f "${BACKUP_FILE}" ]; then
    echo "[FATAL] Specified backup file '${BACKUP_FILE}' does not exist." >&2
    exit 1
fi

echo "===================================================================="
echo " TradeDrift: Database Restore Procedure"
echo " Backup File: ${BACKUP_FILE}"
echo " Target User: ${PG_USER}"
echo "===================================================================="

# Step 1: Pre-validation of gzip integrity
echo "--> Validating gzip integrity (gzip -t)..."
if ! gzip -t "${BACKUP_FILE}" 2>/dev/null; then
    echo "[FATAL] Backup file is corrupt or not a valid gzip file!" >&2
    exit 2
fi

# Step 2: Validate archive content
echo "--> Validating dump content..."
if ! gunzip -c "${BACKUP_FILE}" | head -n 100 | grep -Eq "(PostgreSQL database dump|PostgreSQL database cluster dump)"; then
    echo "[FATAL] Backup does not appear to be a PostgreSQL dump file!" >&2
    exit 3
fi

# Step 3: Check PostgreSQL readiness
echo "--> Checking PostgreSQL container status..."
if ! docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" exec -T postgres pg_isready -U "${PG_USER}" -d postgres >/dev/null 2>&1; then
    echo "[FATAL] PostgreSQL container is not responding or not healthy." >&2
    exit 4
fi

# Step 4: Execute restore stream
echo "--> Applying database cluster restore via psql..."
gunzip -c "${BACKUP_FILE}" | docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" \
    exec -T postgres psql -v ON_ERROR_STOP=1 -U "${PG_USER}" -d postgres

# Step 5: Post-restore database verification
echo "--> Verifying all 11 TradeDrift databases after restore..."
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

MISSING_COUNT=0
for db in "${DATABASES[@]}"; do
    EXISTS=$(docker compose --env-file "${ENV_FILE}" -f "${COMPOSE_FILE}" \
        exec -T postgres psql -U "${PG_USER}" -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='${db}'")
    if [ "${EXISTS}" != "1" ]; then
        echo "[ERROR] Database '${db}' was not found after restore!" >&2
        MISSING_COUNT=$((MISSING_COUNT + 1))
    fi
done

if [ "${MISSING_COUNT}" -gt 0 ]; then
    echo "[FATAL] Restore verification failed! ${MISSING_COUNT} database(s) missing." >&2
    exit 5
fi

echo "===================================================================="
echo "[SUCCESS] Multi-database restore completed and verified successfully!"
echo "All 11 TradeDrift databases are present and verified."
echo "===================================================================="

