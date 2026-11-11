const fs = require('fs');
const path = require('path');

console.log('====================================================================');
console.log(' TradeDrift: Running Certificate Logic & Idempotency Tests');
console.log('====================================================================');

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

// 1. IPv4 Regex Test
const ipv4Regex = /^([0-9]{1,3}\.){3}[0-9]{1,3}$/;
assertTest('Valid IPv4 address 13.235.1.100 is accepted', ipv4Regex.test('13.235.1.100'));
assertTest('Domain name api.example.com is rejected', !ipv4Regex.test('api.example.com'));
assertTest('Empty IP is rejected', !ipv4Regex.test(''));
assertTest('Partial IP 13.235.1 is rejected', !ipv4Regex.test('13.235.1'));

// 2. Certbot Version Check Logic
function isCertbotSupported(verStr) {
  const [major, minor] = verStr.split('.').map(Number);
  if (isNaN(major) || isNaN(minor)) return false;
  return major > 5 || (major === 5 && minor >= 4);
}
assertTest('Certbot 5.4.0 is supported', isCertbotSupported('5.4.0') === true);
assertTest('Certbot 5.5.1 is supported', isCertbotSupported('5.5.1') === true);
assertTest('Certbot 6.0.0 is supported', isCertbotSupported('6.0.0') === true);
assertTest('Certbot 5.3.0 is rejected (< 5.4)', isCertbotSupported('5.3.0') === false);
assertTest('Certbot 2.1.0 (apt default) is rejected (< 5.4)', isCertbotSupported('2.1.0') === false);

// 3. Idempotency Check Logic
function shouldIssueCertificate(certExists, remainingHours, forceFlag) {
  if (!certExists) return true;
  if (forceFlag === '--force') return true;
  if (remainingHours <= 24) return true;
  return false;
}
assertTest('Issuance runs when no certificate exists', shouldIssueCertificate(false, 0, '') === true);
assertTest('Issuance is skipped when valid certificate exists with 96h remaining', shouldIssueCertificate(true, 96, '') === false);
assertTest('Issuance runs when existing certificate has only 12h remaining', shouldIssueCertificate(true, 12, '') === true);
assertTest('Issuance runs when --force flag is passed even with 96h remaining', shouldIssueCertificate(true, 96, '--force') === true);

// 4. Alert Threshold Logic (< 48h)
function getAlertLevel(remainingHours) {
  if (remainingHours <= 0) return 'CRITICAL';
  if (remainingHours < 48) return 'WARNING';
  return 'OK';
}
assertTest('Expired certificate triggers CRITICAL alert', getAlertLevel(0) === 'CRITICAL');
assertTest('Certificate with 30h triggers WARNING alert', getAlertLevel(30) === 'WARNING');
assertTest('Certificate with 120h is healthy (OK)', getAlertLevel(120) === 'OK');

console.log('====================================================================');
console.log(` Results: ${passed} passed, ${failed} failed`);
console.log('====================================================================');

if (failed > 0) process.exit(1);

