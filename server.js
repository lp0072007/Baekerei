'use strict';

require('dotenv').config();

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const https = require('https');
const express = require('express');
const session = require('express-session');
const sql = require('mssql');

const { checkStatement } = require('./sqlGuard');
const { hashPassword, verifyPassword, isHashed, DUMMY_HASH } = require('./lib/passwords');
const { createAuditLog } = require('./lib/audit');
const { registerCrud } = require('./lib/crud');
const { registerShop } = require('./lib/shop');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const list = (value) =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

const int = (value, fallback) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

// The default instance (MSSQLSERVER) is reached by port, never by instance name
const instanceName = /^mssqlserver$/i.test((process.env.DB_INSTANCE || '').trim())
  ? ''
  : (process.env.DB_INSTANCE || '').trim();

const useHttps = process.env.HTTPS === 'true';

const config = {
  host: process.env.HOST || '127.0.0.1',
  port: int(process.env.PORT, 3000),
  https: useHttps,
  tlsCert: process.env.TLS_CERT || 'certs/cert.pem',
  tlsKey: process.env.TLS_KEY || 'certs/key.pem',
  trustProxy: process.env.TRUST_PROXY || '',
  sessionSecret: process.env.SESSION_SECRET || '',
  cookieSecure: useHttps || process.env.COOKIE_SECURE === 'true',
  sessionIdleMs: int(process.env.SESSION_IDLE_MINUTES, 30) * 60 * 1000,
  sessionMaxMs: int(process.env.SESSION_MAX_HOURS, 8) * 60 * 60 * 1000,
  auditLog: process.env.AUDIT_LOG === undefined ? 'logs/audit.log' : process.env.AUDIT_LOG,
  users: list(process.env.APP_USERS).map((entry) => {
    const idx = entry.indexOf(':');
    return { name: entry.slice(0, idx), password: entry.slice(idx + 1) };
  }),
  allowedStatements: list(process.env.ALLOWED_STATEMENTS || 'SELECT,INSERT').map((s) => s.toUpperCase()),
  maxRows: int(process.env.MAX_ROWS, 5000),
  defaultDatabase: process.env.DB_DEFAULT_DATABASE || '',
  allowedDatabases: list(process.env.DB_ALLOWED_DATABASES),
  // Admin-Bereich nur aus diesen Netzen (z. B. Schulnetz oder VPN), leer = überall
  adminAllowedIps: list(process.env.ADMIN_ALLOWED_IPS),
  db: {
    server: process.env.DB_SERVER || 'localhost',
    port: instanceName ? undefined : int(process.env.DB_PORT, 1433),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    requestTimeout: int(process.env.QUERY_TIMEOUT_MS, 30000),
    connectionTimeout: 15000,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    options: {
      instanceName: instanceName || undefined,
      encrypt: process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
    },
  },
};

// ---------------------------------------------------------------------------
// Startup checks - refuse to run with an insecure configuration
// ---------------------------------------------------------------------------

const KNOWN_PLACEHOLDERS = [
  'change-me-to-a-long-random-string',
  'pick-any-long-random-text-here',
  'test-secret',
];

function fail(lines) {
  console.error('\nFEHLER: Unsichere oder unvollständige Konfiguration in .env\n');
  for (const line of lines) console.error('  ' + line);
  console.error('');
  process.exit(1);
}

if (!config.sessionSecret || config.sessionSecret.length < 32 || KNOWN_PLACEHOLDERS.includes(config.sessionSecret)) {
  fail([
    'SESSION_SECRET fehlt, ist zu kurz (min. 32 Zeichen) oder ist noch der Beispielwert.',
    'Neuen Wert erzeugen mit:  npm run secret',
    'und in .env eintragen: SESSION_SECRET=<ausgegebener Wert>',
  ]);
}

if (!config.users.length || config.users.some((u) => !u.name || !u.password)) {
  fail(['APP_USERS fehlt oder ist ungültig. Format: Benutzer:Passwort,Benutzer:Passwort', 'Tipp: npm run hash-password']);
}

// Never keep passwords in plain text: hash them (scrypt + salt) and write them back to .env
const plainUsers = config.users.filter((u) => !isHashed(u.password));
if (plainUsers.length) {
  plainUsers.forEach((u) => { u.password = hashPassword(u.password); });
  const line = 'APP_USERS=' + config.users.map((u) => `${u.name}:${u.password}`).join(',');
  const envFile = path.join(__dirname, '.env');
  let saved = false;
  try {
    const text = fs.readFileSync(envFile, 'utf8');
    // only when the value really comes from this file (not from a system variable)
    if (require('dotenv').parse(text).APP_USERS === process.env.APP_USERS && /^[ \t]*APP_USERS[ \t]*=.*$/m.test(text)) {
      fs.writeFileSync(envFile, text.replace(/^[ \t]*APP_USERS[ \t]*=.*$/m, () => line));
      saved = true;
    }
  } catch (e) { /* no .env file (variables from the system) */ }
  console.log(`Passwörter verschlüsselt (scrypt + Salt) für: ${plainUsers.map((u) => u.name).join(', ')}`);
  console.log(saved ? '  In .env gespeichert, dort steht kein Klartext mehr.\n' : '  Nur im Speicher. Für .env: npm run hash-password\n');
}

if (/^sa$/i.test(config.db.user || '')) {
  console.warn('WARNUNG: Die App verbindet sich als "sa" (volle Server-Rechte).');
  console.warn('         Eingeschränkte Logins anlegen und sa abschalten: npm run sql-logins\n');
}
if (config.adminAllowedIps.length && !config.trustProxy) {
  console.log(`Admin-Bereich nur aus: ${config.adminAllowedIps.join(', ')}`);
  console.log('  Hinter Tunnel oder Reverse Proxy unbedingt TRUST_PROXY=loopback setzen, sonst wirkt jeder Besucher wie localhost.\n');
}
if (!instanceName && config.db.port === 1433) {
  console.warn('HINWEIS: SQL Server läuft auf dem Standardport 1433 (wird oft gescannt).');
  console.warn('         Besser eigener Port nur auf 127.0.0.1, siehe ANLEITUNG "SQL Server absichern".\n');
}

let tlsOptions = null;
if (config.https) {
  try {
    tlsOptions = { cert: fs.readFileSync(config.tlsCert), key: fs.readFileSync(config.tlsKey) };
  } catch (err) {
    fail([`HTTPS=true, aber Zertifikat nicht lesbar: ${err.message}`, 'Zertifikat erstellen mit: npm run make-cert']);
  }
}

const audit = createAuditLog(config.auditLog);

// ---------------------------------------------------------------------------
// SQL Server connection pools (one per database)
// ---------------------------------------------------------------------------

const pools = new Map();

// Optional second SQL login with read rights only (DB_READ_USER): used for SELECT in the SQL console
config.dbRead = process.env.DB_READ_USER
  ? { ...config.db, user: process.env.DB_READ_USER, password: process.env.DB_READ_PASSWORD }
  : null;

function getPool(database, kind = 'app') {
  const base = kind === 'read' && config.dbRead ? config.dbRead : config.db;
  const key = (base === config.dbRead ? 'read:' : 'app:') + (database || '');
  if (!pools.has(key)) {
    const pool = new sql.ConnectionPool({ ...base, database: database || undefined });
    const connecting = pool.connect().catch((err) => {
      pools.delete(key);
      throw err;
    });
    pools.set(key, connecting);
  }
  return pools.get(key);
}

async function listDatabases() {
  const pool = await getPool('');
  const result = await pool
    .request()
    .query("SELECT name FROM sys.databases WHERE database_id > 4 AND state_desc = 'ONLINE' ORDER BY name");
  let names = result.recordset.map((r) => r.name);
  if (config.allowedDatabases.length) {
    const allowed = new Set(config.allowedDatabases.map((d) => d.toLowerCase()));
    names = names.filter((n) => allowed.has(n.toLowerCase()));
  }
  return names;
}

async function resolveDatabase(requested) {
  const names = await listDatabases();
  const match = names.find((n) => n.toLowerCase() === String(requested || '').toLowerCase());
  if (!match) {
    const err = new Error('Unbekannte oder nicht freigegebene Datenbank.');
    err.status = 400;
    throw err;
  }
  return match;
}

// ---------------------------------------------------------------------------
// Authentication helpers
// ---------------------------------------------------------------------------

function findUser(name, password) {
  const wanted = String(name || '').trim().toLowerCase();
  const user = config.users.find((u) => u.name.toLowerCase() === wanted);
  if (!user) {
    verifyPassword(String(password || ''), DUMMY_HASH); // keep timing similar
    return null;
  }
  return verifyPassword(String(password || ''), user.password) ? user : null;
}

// Brute-force protection: max 5 failed logins per IP and per username in 15 minutes
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;
const failures = new Map();

function isLocked(key) {
  const entry = failures.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > LOCK_WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(key) {
  const entry = failures.get(key);
  if (!entry || Date.now() - entry.first > LOCK_WINDOW_MS) failures.set(key, { count: 1, first: Date.now() });
  else entry.count += 1;
}

setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of failures) if (now - entry.first > LOCK_WINDOW_MS) failures.delete(key);
}, LOCK_WINDOW_MS).unref();

function requireAuth(req, res, next) {
  const s = req.session;
  if (s && s.user) {
    if (Date.now() - (s.loginAt || 0) <= config.sessionMaxMs) return next();
    audit.write('session_expired', { user: s.user, ip: req.ip });
    return s.destroy(() => deny(req, res));
  }
  return deny(req, res);
}

function deny(req, res) {
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Nicht angemeldet.' });
  return res.redirect('/admin');
}

// Reject cross-site form/API posts (in addition to SameSite cookies)
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (!origin) return next();
  try {
    if (new URL(origin).host === req.get('host')) return next();
  } catch (e) {
    /* invalid origin */
  }
  audit.write('blocked_origin', { ip: req.ip, origin, path: req.path });
  return res.status(403).json({ error: 'Ungültige Herkunft der Anfrage.' });
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------

const app = express();
app.disable('x-powered-by');
// Only trust X-Forwarded-For when a reverse proxy is really in front of the app
if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' https://fonts.googleapis.com",
      'font-src https://fonts.gstatic.com',
      "img-src 'self' data:",
      "connect-src 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
      "base-uri 'none'",
      "object-src 'none'",
    ].join('; '),
  });
  if (config.https) res.set('Strict-Transport-Security', 'max-age=86400');
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '10kb' }));
app.use(
  session({
    name: 'dbbrowser.sid',
    secret: config.sessionSecret,
    resave: false,
    rolling: true, // idle timeout: every request extends the session
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, maxAge: config.sessionIdleMs },
  })
);

app.use('/static', express.static(path.join(__dirname, 'public'), { index: false }));

// Public bakery shop
// Impressum und Datenschutz: Angaben aus der .env (IMPRESSUM_NAMEN, IMPRESSUM_EMAIL, ...)
const escapeHtml = (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const legalValues = {
  NAMEN: process.env.IMPRESSUM_NAMEN || 'Projektteam „Fabs & Olsch“',
  SCHULE: process.env.IMPRESSUM_SCHULE || 'HTL Hollabrunn',
  ADRESSE: process.env.IMPRESSUM_ADRESSE || '2020 Hollabrunn, Österreich',
  EMAIL: process.env.IMPRESSUM_EMAIL || 'über die Schule',
};
for (const page of ['impressum', 'datenschutz']) {
  const file = path.join(__dirname, 'views', `${page}.html`);
  app.get(`/${page}`, (req, res) => {
    const html = fs.readFileSync(file, 'utf8').replace(/\{\{(\w+)\}\}/g, (m, k) => escapeHtml(legalValues[k] ?? m));
    res.set('Cache-Control', 'no-store').type('html').send(html);
  });
}

app.get('/', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'views', 'shop.html'));
});

// Admin area: login form, or the database browser when already logged in
// Admin-Bereich nur aus erlaubten Netzen (Schulnetz, VPN). Kunden-Shop bleibt öffentlich.
function ipv4ToInt(ip) {
  const p = ip.split('.').map(Number);
  return p.length === 4 && p.every((n) => n >= 0 && n <= 255) ? ((p[0] << 24) >>> 0) + (p[1] << 16) + (p[2] << 8) + p[3] : null;
}
function ipAllowed(ip, rules) {
  const addr = String(ip || '').replace(/^::ffff:/, '');
  return rules.some((rule) => {
    if (rule === 'localhost') return addr === '127.0.0.1' || addr === '::1';
    const [net, bits] = rule.split('/');
    const a = ipv4ToInt(addr), n = ipv4ToInt(net);
    if (a === null || n === null) return addr === rule;
    const len = bits === undefined ? 32 : Number(bits);
    const mask = len === 0 ? 0 : (~0 << (32 - len)) >>> 0;
    return (a & mask) === (n & mask);
  });
}
function adminNetwork(req, res, next) {
  if (!config.adminAllowedIps.length || ipAllowed(req.ip, config.adminAllowedIps)) return next();
  audit.write('admin_network_blocked', { ip: req.ip, path: req.originalUrl });
  if (req.originalUrl.startsWith('/api/')) return res.status(403).json({ error: 'Admin-Bereich nur im Schulnetz oder per VPN erreichbar.' });
  return res.status(403).type('text/plain; charset=utf-8').send('Der Admin-Bereich ist nur im Schulnetz oder per VPN erreichbar.');
}
app.use(['/admin', '/login', '/logout', '/api'], adminNetwork);

app.get('/admin', (req, res) => {
  const s = req.session;
  const loggedIn = s.user && Date.now() - (s.loginAt || 0) <= config.sessionMaxMs;
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'views', loggedIn ? 'app.html' : 'login.html'));
});

app.post('/login', sameOrigin, (req, res) => {
  const ip = req.ip;
  const username = String(req.body.username || '').trim().slice(0, 100);
  const userKey = 'user:' + username.toLowerCase();

  if (isLocked('ip:' + ip) || isLocked(userKey)) {
    audit.write('login_locked', { user: username, ip });
    return res.redirect('/admin?error=locked');
  }

  const user = findUser(username, req.body.password);
  if (!user) {
    recordFailure('ip:' + ip);
    recordFailure(userKey);
    audit.write('login_failed', { user: username, ip });
    return res.redirect('/admin?error=invalid');
  }

  failures.delete('ip:' + ip);
  failures.delete(userKey);
  req.session.regenerate((err) => {
    if (err) return res.redirect('/admin?error=server');
    req.session.user = user.name;
    req.session.loginAt = Date.now();
    audit.write('login', { user: user.name, ip });
    res.redirect('/admin');
  });
});

app.post('/logout', sameOrigin, (req, res) => {
  if (req.session.user) audit.write('logout', { user: req.session.user, ip: req.ip });
  req.session.destroy(() => {
    res.clearCookie('dbbrowser.sid');
    res.redirect('/admin');
  });
});

// ---------------------------------------------------------------------------
// API (all routes require login)
// ---------------------------------------------------------------------------

const api = express.Router();
api.use(requireAuth);
api.use((req, res, next) => (req.method === 'GET' ? next() : sameOrigin(req, res, next)));

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

api.get(
  '/me',
  wrap(async (req, res) => {
    res.json({
      user: req.session.user,
      defaultDatabase: config.defaultDatabase,
      allowedStatements: config.allowedStatements,
      maxRows: config.maxRows,
    });
  })
);

api.get(
  '/status',
  wrap(async (req, res) => {
    const started = Date.now();
    const pool = await getPool('');
    const r = await pool
      .request()
      .query("SELECT @@SERVERNAME AS serverName, CAST(SERVERPROPERTY('ProductVersion') AS nvarchar(128)) AS version, CAST(SERVERPROPERTY('Edition') AS nvarchar(128)) AS edition, SUSER_SNAME() AS login");
    res.json({ connected: true, latencyMs: Date.now() - started, ...r.recordset[0], user: req.session.user });
  })
);

api.get(
  '/databases',
  wrap(async (req, res) => {
    res.json({ databases: await listDatabases() });
  })
);

api.get(
  '/tables',
  wrap(async (req, res) => {
    const database = await resolveDatabase(req.query.db);
    const pool = await getPool(database);
    const r = await pool.request().query(`
      SELECT TABLE_SCHEMA AS [schema], TABLE_NAME AS [name], TABLE_TYPE AS [type]
      FROM INFORMATION_SCHEMA.TABLES
      ORDER BY CASE WHEN TABLE_TYPE = 'BASE TABLE' THEN 0 ELSE 1 END, TABLE_SCHEMA, TABLE_NAME`);
    res.json({
      database,
      tables: r.recordset.map((t) => ({ schema: t.schema, name: t.name, view: t.type !== 'BASE TABLE' })),
    });
  })
);

api.post(
  '/query',
  wrap(async (req, res) => {
    const text = String(req.body.sql || '');
    const user = req.session.user;
    if (!text.trim()) return res.status(400).json({ error: 'Bitte eine SQL-Anweisung eingeben.' });

    const database = await resolveDatabase(req.body.db);

    const check = checkStatement(text, config.allowedStatements);
    if (!check.ok) {
      audit.write('query_blocked', { user, ip: req.ip, db: database, sql: text, reason: check.error });
      return res.status(403).json({ error: check.error });
    }

    // reine Leseabfragen laufen über den Lese-Login, falls eingerichtet
    const login = check.readOnly && config.dbRead ? 'read' : 'app';
    const pool = await getPool(database, login);
    const started = Date.now();
    let result;
    try {
      result = await pool.request().query(text);
    } catch (err) {
      audit.write('query_error', { user, ip: req.ip, db: database, sql: text, error: err.message, ms: Date.now() - started });
      err.status = 400;
      throw err;
    }
    const durationMs = Date.now() - started;

    const resultSets = (result.recordsets || []).map((rs) => {
      const columns = rs.columns
        ? Object.values(rs.columns)
            .sort((a, b) => a.index - b.index)
            .map((c) => c.name)
        : rs.length
          ? Object.keys(rs[0])
          : [];
      const rows = rs.slice(0, config.maxRows).map((row) => columns.map((c) => serialize(row[c])));
      return { columns, rows, totalRows: rs.length, truncated: rs.length > config.maxRows };
    });

    audit.write('query', {
      user,
      ip: req.ip,
      db: database,
      sql: text,
      ms: durationMs,
      rows: resultSets.reduce((n, rs) => n + rs.totalRows, 0),
      rowsAffected: (result.rowsAffected || []).reduce((a, b) => a + b, 0),
      login: login === 'read' ? config.dbRead.user : config.db.user,
    });
    res.json({ database, durationMs, rowsAffected: result.rowsAffected, resultSets });
  })
);

function serialize(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString().replace('T', ' ').replace('Z', '').replace(' 00:00:00.000', '');
  if (Buffer.isBuffer(value)) return '0x' + value.toString('hex').toUpperCase().slice(0, 200);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

registerCrud(api, { getPool, resolveDatabase, audit, config, wrap });
registerShop(app, { getPool, config, audit, sameOrigin, api });

app.use('/api', api);

// Errors -> JSON for the API
app.use((err, req, res, _next) => {
  const status = err.status || (err.type === 'entity.too.large' ? 413 : 500);
  if (status >= 500) console.error('[error]', err.message);
  res.status(status).json({ error: err.message || 'Unbekannter Fehler.' });
});

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

const server = config.https ? https.createServer(tlsOptions, app) : http.createServer(app);
const scheme = config.https ? 'https' : 'http';

server.listen(config.port, config.host, () => {
  console.log(`Datenbankbrowser läuft auf ${scheme}://localhost:${config.port}`);
  if (config.host === '0.0.0.0' || config.host === '::') {
    for (const iface of Object.values(os.networkInterfaces())) {
      for (const a of iface || []) {
        if (!a.internal && a.family === 'IPv4') console.log(`  im Netzwerk: ${scheme}://${a.address}:${config.port}`);
      }
    }
    if (!config.https) console.warn('WARNUNG: Im Netzwerk erreichbar, aber ohne HTTPS - Passwörter gehen unverschlüsselt über das Netz.');
  } else {
    console.log(`  nur von diesem Rechner erreichbar (HOST=${config.host})`);
  }
  console.log(`SQL Server: ${config.db.server}${config.db.options.instanceName ? '\\' + config.db.options.instanceName : ':' + config.db.port}`);
  if (config.auditLog) console.log(`Audit-Log: ${audit.path}`);
});
