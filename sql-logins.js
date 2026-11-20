'use strict';

// Ersetzt "sa" durch zwei eingeschränkte SQL-Logins und trägt sie in die .env ein.
//   baeckerei_app    lesen und schreiben (SELECT, INSERT, UPDATE, DELETE), keine Tabellen ändern
//   baeckerei_lesen  nur lesen (SELECT), für Abfragen in der SQL-Konsole
// Start (mit dem bisherigen Admin-Login in der .env, z. B. sa):
//   npm run sql-logins                    Logins anlegen, testen, .env umstellen
//   npm run sql-logins -- --sa-aus        danach zusätzlich sa deaktivieren
//   npm run sql-logins -- --nur-anzeigen  nichts ändern, nur zeigen was passieren würde

require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const sql = require('mssql');

const APP = 'baeckerei_app';
const READ = 'baeckerei_lesen';
const args = process.argv.slice(2);
const disableSa = args.includes('--sa-aus');
const dryRun = args.includes('--nur-anzeigen');
const database = process.env.DB_DEFAULT_DATABASE || '';
const rawInstance = (process.env.DB_INSTANCE || '').trim();
const instanceName = /^mssqlserver$/i.test(rawInstance) ? '' : rawInstance;

// Passwort, das die SQL-Server-Richtlinie erfüllt (Groß, klein, Ziffer, Sonderzeichen)
function newPassword() {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!%+-_.'];
  const all = sets.join('');
  const chars = sets.map((set) => set[crypto.randomInt(set.length)]);
  while (chars.length < 24) chars.push(all[crypto.randomInt(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
  return chars.join('');
}

const connect = (user, password, db) => new sql.ConnectionPool({
  server: process.env.DB_SERVER || 'localhost',
  port: instanceName ? undefined : parseInt(process.env.DB_PORT, 10) || 1433,
  user, password, database: db,
  options: { instanceName: instanceName || undefined, encrypt: process.env.DB_ENCRYPT === 'true', trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false' },
}).connect();

const q = (name) => '[' + name.replace(/]/g, ']]') + ']';

function setEnv(text, key, value) {
  const line = `${key}=${value}`;
  const re = new RegExp(`^[ \\t]*#?[ \\t]*${key}[ \\t]*=.*$`, 'm');
  return re.test(text) ? text.replace(re, () => line) : text.replace(/\s*$/, '\n') + line + '\n';
}

(async () => {
  if (!database) throw new Error('DB_DEFAULT_DATABASE fehlt in der .env.');
  if (/^(baeckerei_app|baeckerei_lesen)$/i.test(process.env.DB_USER || '')) {
    throw new Error(`Die .env nutzt schon ${process.env.DB_USER}. Für dieses Skript den Admin-Login (z. B. sa) eintragen oder in SSMS sql/sql-logins.sql ausführen.`);
  }
  console.log(`Verbinde als ${process.env.DB_USER} ...`);
  const admin = await connect(process.env.DB_USER, process.env.DB_PASSWORD, 'master');
  const isAdmin = (await admin.request().query("SELECT IS_SRVROLEMEMBER('sysadmin') AS a, IS_SRVROLEMEMBER('securityadmin') AS s")).recordset[0];
  if (!isAdmin.a && !isAdmin.s) throw new Error(`${process.env.DB_USER} darf keine Logins anlegen. Bitte mit einem Admin-Login starten.`);

  const pw = { [APP]: newPassword(), [READ]: newPassword() };
  if (dryRun) {
    console.log(`Würde anlegen: ${APP} (SELECT, INSERT, UPDATE, DELETE) und ${READ} (SELECT) in ${database}.`);
    if (disableSa) console.log('Würde danach sa deaktivieren.');
    return admin.close();
  }

  // 1. Logins auf Server-Ebene (neu oder Passwort erneuern)
  for (const login of [APP, READ]) {
    await admin.request().input('l', sql.NVarChar(128), login).input('p', sql.NVarChar(128), pw[login]).input('d', sql.NVarChar(128), database).query(`
      DECLARE @s nvarchar(max) = CASE WHEN SUSER_ID(@l) IS NULL
        THEN N'CREATE LOGIN ' + QUOTENAME(@l) + N' WITH PASSWORD = ' + QUOTENAME(@p, '''') + N', DEFAULT_DATABASE = ' + QUOTENAME(@d) + N', CHECK_POLICY = ON, CHECK_EXPIRATION = OFF'
        ELSE N'ALTER LOGIN ' + QUOTENAME(@l) + N' WITH PASSWORD = ' + QUOTENAME(@p, '''') + N'; ALTER LOGIN ' + QUOTENAME(@l) + N' ENABLE' END;
      EXEC (@s);`);
    console.log(`  Login ${login}: bereit`);
  }
  await admin.close();

  // 2. Benutzer in der Datenbank mit knappen Rechten (nur Schema dbo, keine DDL)
  const db = await connect(process.env.DB_USER, process.env.DB_PASSWORD, database);
  await db.request().query(`
    IF USER_ID('${APP}') IS NULL CREATE USER ${q(APP)} FOR LOGIN ${q(APP)} WITH DEFAULT_SCHEMA = dbo;
    IF USER_ID('${READ}') IS NULL CREATE USER ${q(READ)} FOR LOGIN ${q(READ)} WITH DEFAULT_SCHEMA = dbo;
    GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::dbo TO ${q(APP)};
    GRANT SELECT ON SCHEMA::dbo TO ${q(READ)};
    DENY INSERT, UPDATE, DELETE ON SCHEMA::dbo TO ${q(READ)};`);
  await db.close();
  console.log(`  Rechte in ${database}: ${APP} = SELECT, INSERT, UPDATE, DELETE · ${READ} = nur SELECT`);

  // 3. Testen, bevor die .env geändert wird
  for (const login of [APP, READ]) {
    const t = await connect(login, pw[login], database);
    await t.request().query('SELECT TOP 1 1 AS ok FROM sys.tables');
    let canDdl = true;
    try { await t.request().query('CREATE TABLE dbo.__rechte_test (x int); DROP TABLE dbo.__rechte_test;'); } catch (e) { canDdl = false; }
    await t.close();
    if (canDdl) throw new Error(`${login} darf Tabellen anlegen, das sollte nicht sein. .env wurde nicht geändert.`);
    console.log(`  Test ${login}: Verbindung ok, Tabellen anlegen blockiert`);
  }

  // 4. .env umstellen (alte Zugangsdaten werden ersetzt, nicht gesichert)
  const envFile = path.join(__dirname, '.env');
  let text = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  text = setEnv(text, 'DB_USER', APP);
  text = setEnv(text, 'DB_PASSWORD', pw[APP]);
  text = setEnv(text, 'DB_READ_USER', READ);
  text = setEnv(text, 'DB_READ_PASSWORD', pw[READ]);
  fs.writeFileSync(envFile, text);
  console.log('  .env: DB_USER, DB_PASSWORD, DB_READ_USER, DB_READ_PASSWORD gesetzt');

  // 5. optional: sa abschalten, aber nur wenn ein anderer Admin-Zugang bleibt
  if (disableSa) {
    const m = await connect(process.env.DB_USER, process.env.DB_PASSWORD, 'master');
    const others = (await m.request().query(`
      SELECT p.name FROM sys.server_principals p
      WHERE p.is_disabled = 0 AND p.name <> 'sa' AND p.type IN ('U', 'G', 'S') AND IS_SRVROLEMEMBER('sysadmin', p.name) = 1
        AND p.name NOT LIKE 'NT SERVICE\\%' AND p.name NOT LIKE 'NT AUTHORITY\\%' AND p.name NOT LIKE '##%'`)).recordset.map((r) => r.name);
    if (!others.length) {
      console.log('  sa NICHT deaktiviert: kein anderer Admin-Login gefunden (sonst kämst du nicht mehr in SSMS).');
    } else {
      await m.request().query('ALTER LOGIN [sa] DISABLE');
      console.log(`  sa deaktiviert. Admin in SSMS weiter mit: ${others.join(', ')}`);
    }
    await m.close();
  }

  console.log('\nFertig. App neu starten: npm start');
  console.log('Tabellen ändern (npm run setup-shop) braucht ab jetzt einen Admin-Login, z. B. sql/setup-shop.sql in SSMS ausführen.');
})().catch((err) => {
  console.error('FEHLER:', err.message);
  process.exit(1);
});
