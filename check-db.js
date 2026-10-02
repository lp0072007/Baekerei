'use strict';

// Connection check: run with "npm run check-db"
// Tests the SQL Server connection from .env step by step and explains errors.

require('dotenv').config();
const sql = require('mssql');

const rawInstance = (process.env.DB_INSTANCE || '').trim();
const instanceName = /^mssqlserver$/i.test(rawInstance) ? '' : rawInstance;
const database = process.env.DB_DEFAULT_DATABASE || '';
const password = process.env.DB_PASSWORD || '';

const base = {
  server: process.env.DB_SERVER || 'localhost',
  port: instanceName ? undefined : parseInt(process.env.DB_PORT, 10) || 1433,
  user: process.env.DB_USER,
  password,
  connectionTimeout: 15000,
  options: {
    instanceName: instanceName || undefined,
    encrypt: process.env.DB_ENCRYPT === 'true',
    trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
  },
};

const target = `${base.server}${instanceName ? '\\' + instanceName : ':' + base.port}`;

async function tryConnect(label, cfg) {
  process.stdout.write(`${label} ... `);
  const pool = new sql.ConnectionPool(cfg);
  try {
    await pool.connect();
    console.log('OK');
    return pool;
  } catch (err) {
    console.log('FEHLER');
    console.log(`   ${err.message}`);
    if (err.originalError && err.originalError.message && err.originalError.message !== err.message) {
      console.log(`   ${err.originalError.message}`);
    }
    return null;
  }
}

(async () => {
  console.log('Datenbankbrowser - Verbindungstest');
  console.log(`  Server:    ${target}`);
  console.log(`  Benutzer:  ${base.user}`);
  console.log(`  Passwort:  ${password.length} Zeichen` + (/^\s|\s$/.test(password) ? ' (ACHTUNG: Leerzeichen am Anfang/Ende!)' : ''));
  console.log(`  Datenbank: ${database || '(keine)'}`);
  console.log('');

  const pool = await tryConnect('1) Anmeldung am Server (ohne Datenbank)', { ...base });
  if (!pool) {
    console.log('');
    console.log('-> Der Server lehnt Benutzer/Passwort ab, oder ist nicht erreichbar.');
    console.log('   Bei "Login failed": Passwort falsch, Login deaktiviert oder nur Windows-Authentifizierung erlaubt.');
    process.exit(1);
  }

  const info = await pool.request().query(`
    SELECT @@SERVERNAME AS serverName,
           CAST(SERVERPROPERTY('IsIntegratedSecurityOnly') AS int) AS windowsOnly,
           SUSER_SNAME() AS login`);
  const dbs = await pool.request().query('SELECT name FROM sys.databases WHERE database_id > 4 ORDER BY name');
  const names = dbs.recordset.map((r) => r.name);
  console.log(`   Verbunden mit ${info.recordset[0].serverName} als ${info.recordset[0].login}`);
  console.log(`   Datenbanken: ${names.join(', ') || '(keine)'}`);
  await pool.close();

  if (!database) process.exit(0);

  if (!names.some((n) => n.toLowerCase() === database.toLowerCase())) {
    console.log('');
    console.log(`-> Die Datenbank "${database}" gibt es auf diesem Server nicht.`);
    console.log('   Bitte DB_DEFAULT_DATABASE in .env auf einen der Namen oben setzen.');
    process.exit(1);
  }

  const dbPool = await tryConnect(`2) Anmeldung an Datenbank "${database}"`, { ...base, database });
  if (!dbPool) {
    console.log('');
    console.log(`-> Anmeldung am Server klappt, aber "${database}" kann nicht geöffnet werden (Rechte?).`);
    process.exit(1);
  }
  await dbPool.close();
  console.log('');
  console.log('Alles OK - "npm start" sollte funktionieren.');
  process.exit(0);
})();
