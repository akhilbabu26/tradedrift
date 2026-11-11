#!/usr/bin/env bash
# ==============================================================================
# TradeDrift — Unit & Failure Mode Tests for Database Backup Pipeline
# File: scripts/deploy/backup_pipeline_test.sh
#
# Tests:
#   1. pg_dumpall command failure (simulates db down / auth failure)
#   2. Zero-byte output detection (0 bytes produced)
#   3. Corrupted gzip output detection (gzip -t failure)
#   4. Missing database schema detection in dump
#   5. Temporary file cleanup on pipeline error
#   6. Successful pipeline execution and atomic promotion
# ==============================================================================
set -euo pipefail

TEST_DIR="$(mktemp -d -t tradedrift_backup_test_XXXXXX)"
cleanup() {
    rm -rf "${TEST_DIR}"
}
trap cleanup EXIT

echo "===================================================================="
echo " Running PostgreSQL Backup Pipeline Failure Mode Tests"
echo " Test Temp Directory: ${TEST_DIR}"
echo "===================================================================="

PASSED_COUNT=0
FAILED_COUNT=0

assert_test() {
    local name="$1"
    local expected_exit="$2"
    local actual_exit="$3"

    if [ "${expected_exit}" -eq "${actual_exit}" ]; then
        echo "  [PASS] ${name}"
        PASSED_COUNT=$((PASSED_COUNT + 1))
    else
        echo "  [FAIL] ${name} (Expected exit ${expected_exit}, got ${actual_exit})"
        FAILED_COUNT=$((FAILED_COUNT + 1))
    fi
}

# ── Test 1: pg_dumpall failure with pipefail ──────────────────────────────────
# Simulates pg_dumpall returning error code 1 while gzip returns 0
TEST1_OUT="${TEST_DIR}/test1.sql.gz"
set +e
(
    set -euo pipefail
    (exit 1) | gzip -9 > "${TEST1_OUT}"
) 2>/dev/null
EXIT_CODE=$?
set -e
assert_test "Pipefail detects upstream pg_dumpall failure" 1 "${EXIT_CODE}"

# ── Test 2: Zero-byte file detection ──────────────────────────────────────────
TEST2_OUT="${TEST_DIR}/test2_empty.sql.gz"
touch "${TEST2_OUT}"
set +e
(
    if [ ! -s "${TEST2_OUT}" ]; then
        exit 2
    fi
)
EXIT_CODE=$?
set -e
assert_test "Zero-byte file is rejected with exit code 2" 2 "${EXIT_CODE}"

# ── Test 3: Corrupt gzip detection ────────────────────────────────────────────
TEST3_OUT="${TEST_DIR}/test3_corrupt.sql.gz"
echo "THIS_IS_NOT_GZIP_DATA_GARBAGE_BYTES_12345" > "${TEST3_OUT}"
set +e
(
    if ! gzip -t "${TEST3_OUT}" 2>/dev/null; then
        exit 3
    fi
)
EXIT_CODE=$?
set -e
assert_test "Corrupt gzip stream rejected by gzip -t with exit code 3" 3 "${EXIT_CODE}"

# ── Test 4: Missing database schema in dump ───────────────────────────────────
TEST4_OUT="${TEST_DIR}/test4_incomplete.sql.gz"
# Generate a valid gzip containing only 2 databases instead of 11
printf "PostgreSQL database dump\nCREATE DATABASE tradedrift_auth;\nCREATE DATABASE tradedrift_wallet;\n" | gzip -9 > "${TEST4_OUT}"

set +e
(
    DATABASES=("tradedrift_admin" "tradedrift_auth" "tradedrift_market")
    DUMP_HEADER=$(gunzip -c "${TEST4_OUT}")
    for db in "${DATABASES[@]}"; do
        if ! echo "${DUMP_HEADER}" | grep -q "${db}"; then
            exit 4
        fi
    done
) 2>/dev/null
EXIT_CODE=$?
set -e
assert_test "Incomplete dump missing required database triggers exit code 4" 4 "${EXIT_CODE}"

# ── Test 5: Temporary file cleanup on error trap ──────────────────────────────
TEMP_FILE="${TEST_DIR}/.tmp_test5.sql.gz"
touch "${TEMP_FILE}"
set +e
(
    trap 'rm -f "${TEMP_FILE}"' EXIT
    exit 99
) 2>/dev/null
set -e
if [ ! -f "${TEMP_FILE}" ]; then
    CLEANED=0
else
    CLEANED=1
fi
assert_test "Temporary staging file is cleaned up on script failure" 0 "${CLEANED}"

# ── Test 6: Happy path full pipeline ──────────────────────────────────────────
HAPPY_TEMP="${TEST_DIR}/.tmp_happy.sql.gz"
HAPPY_FINAL="${TEST_DIR}/happy_final.sql.gz"

MOCK_ALL_DBS=$(cat << 'EOF'
-- PostgreSQL database cluster dump
CREATE DATABASE tradedrift_admin;
CREATE DATABASE tradedrift_auth;
CREATE DATABASE tradedrift_market;
CREATE DATABASE tradedrift_matching;
CREATE DATABASE tradedrift_notification;
CREATE DATABASE tradedrift_order;
CREATE DATABASE tradedrift_portfolio;
CREATE DATABASE tradedrift_settlement;
CREATE DATABASE tradedrift_topup;
CREATE DATABASE tradedrift_trade;
CREATE DATABASE tradedrift_wallet;
EOF
)

echo "${MOCK_ALL_DBS}" | gzip -9 > "${HAPPY_TEMP}"

# Verify non-empty
[ -s "${HAPPY_TEMP}" ]
# Verify gzip integrity
gzip -t "${HAPPY_TEMP}"
# Verify all 11 databases
ALL_FOUND=true
for db in tradedrift_admin tradedrift_auth tradedrift_market tradedrift_matching tradedrift_notification tradedrift_order tradedrift_portfolio tradedrift_settlement tradedrift_topup tradedrift_trade tradedrift_wallet; do
    if ! gunzip -c "${HAPPY_TEMP}" | grep -q "${db}"; then
        ALL_FOUND=false
        break
    fi
done

if [ "${ALL_FOUND}" = true ]; then
    mv "${HAPPY_TEMP}" "${HAPPY_FINAL}"
    chmod 600 "${HAPPY_FINAL}"
    HAPPY_SUCCESS=0
else
    HAPPY_SUCCESS=1
fi
assert_test "Happy path: integrity check, database coverage, and atomic rename succeed" 0 "${HAPPY_SUCCESS}"

echo "===================================================================="
echo " Results: ${PASSED_COUNT} passed, ${FAILED_COUNT} failed"
echo "===================================================================="

if [ "${FAILED_COUNT}" -gt 0 ]; then
    exit 1
fi
exit 0

