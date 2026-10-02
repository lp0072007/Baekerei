'use strict';

// Creates a self-signed HTTPS certificate in ./certs
// Usage: npm run make-cert [-- additional-hostname-or-ip ...]

const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const selfsigned = require('selfsigned');

(async () => {
  const names = new Set(['localhost', os.hostname(), ...process.argv.slice(2)]);
  const ips = new Set(['127.0.0.1', '::1']);
  for (const iface of Object.values(os.networkInterfaces())) {
    for (const addr of iface || []) if (!addr.internal) ips.add(addr.address);
  }
  for (const n of [...names]) if (net.isIP(n)) { ips.add(n); names.delete(n); }

  const altNames = [
    ...[...names].map((value) => ({ type: 2, value })),
    ...[...ips].map((ip) => ({ type: 7, ip })),
  ];

  const notAfter = new Date();
  notAfter.setFullYear(notAfter.getFullYear() + 1);

  const pems = await selfsigned.generate([{ name: 'commonName', value: 'Datenbankbrowser' }], {
    keySize: 2048,
    algorithm: 'sha256',
    notAfterDate: notAfter,
    extensions: [
      { name: 'basicConstraints', cA: false },
      { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
      { name: 'extKeyUsage', serverAuth: true },
      { name: 'subjectAltName', altNames },
    ],
  });

  const dir = path.join(__dirname, 'certs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'key.pem'), pems.private, { mode: 0o600 });
  fs.writeFileSync(path.join(dir, 'cert.pem'), pems.cert);

  console.log('Zertifikat erstellt:');
  console.log('  certs/cert.pem');
  console.log('  certs/key.pem');
  console.log(`Gültig für: ${[...names, ...ips].join(', ')}`);
  console.log(`Gültig bis: ${notAfter.toLocaleDateString('de-AT')}`);
  console.log('\nIn .env eintragen:');
  console.log('  HTTPS=true');
  console.log('  TLS_CERT=certs/cert.pem');
  console.log('  TLS_KEY=certs/key.pem');
})();
