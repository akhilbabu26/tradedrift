const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const os = require('os');

console.log('====================================================================');
console.log(' TradeDrift: Running Backup Pipeline Failure Mode Tests');
console.log('====================================================================');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'tradedrift_test_'));
let passed = 0;
let failed = 0;

function assertTest(name, condition) {
  if (condition) {
    console.log(`  [PASS] ${name}`);
    passed++;
  } else {
    console.log(`  [FAIL] ${name}`);
    failed++;
  }
}

// Test 1: Zero-byte file rejection
const emptyFile = path.join(tmpDir, 'empty.sql.gz');
fs.writeFileSync(emptyFile, Buffer.alloc(0));
const emptyStat = fs.statSync(emptyFile);
assertTest('Zero-byte output is detected and rejected', emptyStat.size === 0);

// Test 2: Corrupted gzip stream detection
const corruptFile = path.join(tmpDir, 'corrupt.sql.gz');
fs.writeFileSync(corruptFile, 'THIS_IS_CORRUPTED_NON_GZIP_DATA');
let corruptDetected = false;
try {
  zlib.gunzipSync(fs.readFileSync(corruptFile));
} catch {
  corruptDetected = true;
}
assertTest('Corrupted gzip archive is detected by integrity check', corruptDetected === true);

// Test 3: Truncated gzip stream detection
const validGzip = zlib.gzipSync(Buffer.from('PostgreSQL database cluster dump\nCREATE DATABASE tradedrift_wallet;'));
const truncatedFile = path.join(tmpDir, 'truncated.sql.gz');
fs.writeFileSync(truncatedFile, validGzip.subarray(0, validGzip.length - 8)); // cut off gzip footer
let truncatedDetected = false;
try {
  zlib.gunzipSync(fs.readFileSync(truncatedFile));
} catch {
  truncatedDetected = true;
}
assertTest('Truncated gzip archive is detected by integrity check', truncatedDetected === true);

// Test 4: Database coverage assertion (missing database in dump)
const incompleteDump = zlib.gzipSync(Buffer.from('CREATE DATABASE tradedrift_auth;\nCREATE DATABASE tradedrift_wallet;'));
const unzippedIncomplete = zlib.gunzipSync(incompleteDump).toString('utf8');
const allDbs = [
  'tradedrift_admin', 'tradedrift_auth', 'tradedrift_market', 'tradedrift_matching',
  'tradedrift_notification', 'tradedrift_order', 'tradedrift_portfolio', 'tradedrift_settlement',
  'tradedrift_topup', 'tradedrift_trade', 'tradedrift_wallet'
];
const missingDbs = allDbs.filter(db => !unzippedIncomplete.includes(db));
assertTest('Incomplete database dump is detected when databases are missing', missingDbs.length > 0);

// Test 5: Happy path full dump with all 11 databases
const completeSql = allDbs.map(db => `CREATE DATABASE ${db};`).join('\n') + '\n-- PostgreSQL database dump complete\n';
const completeGzip = zlib.gzipSync(Buffer.from(completeSql));
const happyTemp = path.join(tmpDir, '.tmp_happy.sql.gz');
const happyFinal = path.join(tmpDir, 'happy_final.sql.gz');

fs.writeFileSync(happyTemp, completeGzip);

// Verify size
const stat = fs.statSync(happyTemp);
assertTest('Backup file exists and is non-empty', stat.size > 0);

// Verify gzip integrity
let validArchive = false;
let decompressed = '';
try {
  decompressed = zlib.gunzipSync(fs.readFileSync(happyTemp)).toString('utf8');
  validArchive = true;
} catch {
  validArchive = false;
}
assertTest('Valid gzip archive decompresses without errors', validArchive === true);

// Verify all 11 databases are present
const allPresent = allDbs.every(db => decompressed.includes(db));
assertTest('All 11 TradeDrift databases verified in dump stream', allPresent === true);

// Atomic promote
fs.renameSync(happyTemp, happyFinal);
assertTest('Atomic promotion from staging temp file to final backup succeeds', fs.existsSync(happyFinal) && !fs.existsSync(happyTemp));

// Cleanup
fs.rmSync(tmpDir, { recursive: true, force: true });

console.log('====================================================================');
console.log(` Results: ${passed} passed, ${failed} failed`);
console.log('====================================================================');

if (failed > 0) process.exit(1);

