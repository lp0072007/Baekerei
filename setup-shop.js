'use strict';

// Führt sql/setup-shop.sql gegen die Datenbank aus der .env aus.
// Start: npm run setup-shop

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const rawInstance = (process.env.DB_INSTANCE || '').trim();
const instanceName = /^mssqlserver$/i.test(rawInstance) ? '' : rawInstance;
const database = process.env.DB_DEFAULT_DATABASE || '';

(async () => {
  if (!database) {
    console.error('DB_DEFAULT_DATABASE ist in der .env nicht gesetzt.');
    process.exit(1);
  }
  const pool = new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'localhost',
    port: instanceName ? undefined : parseInt(process.env.DB_PORT, 10) || 1433,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database,
    requestTimeout: 60000,
    pool: { max: 1, min: 1 }, // eine Verbindung, damit temporäre Objekte zwischen den Batches erhalten bleiben
    options: {
      instanceName: instanceName || undefined,
      encrypt: process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
    },
  });

  try {
    await pool.connect();
  } catch (err) {
    console.error('Verbindung fehlgeschlagen:', err.message);
    console.error('Tipp: npm run check-db');
    process.exit(1);
  }

  console.log(`Richte den Shop in der Datenbank "${database}" ein ...\n`);
  const script = fs.readFileSync(path.join(__dirname, 'sql', 'setup-shop.sql'), 'utf8');
  const batches = script.split(/^\s*GO\s*$/im).map((b) => b.trim()).filter(Boolean);

  for (const [i, batch] of batches.entries()) {
    const request = pool.request();
    request.on('info', (info) => console.log('  ' + info.message));
    try {
      await request.batch(batch);
    } catch (err) {
      console.error(`\nFEHLER in Schritt ${i + 1}: ${err.message}`);
      console.error('Bitte diese Meldung an den Entwickler schicken.');
      await pool.close();
      process.exit(1);
    }
  }
  await pool.close();
  console.log('\nFertig. App neu starten: npm start');
})();
