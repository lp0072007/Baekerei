'use strict';

require('dotenv').config();

const crypto = require('crypto');
const path = require('path');
const express = require('express');
const session = require('express-session');
const sql = require('mssql');

const { checkStatement } = require('./sqlGuard');

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

const list = (value) =>
  (value || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

// The default instance (MSSQLSERVER) is reached by port, never by instance name
const instanceName = /^mssqlserver$/i.test((process.env.DB_INSTANCE || '').trim())
  ? ''
  : (process.env.DB_INSTANCE || '').trim();

const config = {
  port: parseInt(process.env.PORT, 10) || 3000,
  sessionSecret: process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex'),
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  users: list(process.env.APP_USERS || 'Fabian:WI01,Oli:WI01,Schuetti:WI01').map((entry) => {
    const idx = entry.indexOf(':');
    return { name: entry.slice(0, idx), password: entry.slice(idx + 1) };
  }),
  allowedStatements: list(process.env.ALLOWED_STATEMENTS || 'SELECT,INSERT').map((s) => s.toUpperCase()),
  maxRows: parseInt(process.env.MAX_ROWS, 10) || 5000,
  defaultDatabase: process.env.DB_DEFAULT_DATABASE || '',
  allowedDatabases: list(process.env.DB_ALLOWED_DATABASES),
  db: {
    server: process.env.DB_SERVER || 'localhost',
    port: instanceName ? undefined : parseInt(process.env.DB_PORT, 10) || 1433,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    requestTimeout: parseInt(process.env.QUERY_TIMEOUT_MS, 10) || 30000,
    connectionTimeout: 15000,
    pool: { max: 10, min: 0, idleTimeoutMillis: 30000 },
    options: {
      instanceName: instanceName || undefined,
      encrypt: process.env.DB_ENCRYPT === 'true',
      trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false',
    },
  },
};

if (!process.env.SESSION_SECRET) {
  console.warn('WARN: SESSION_SECRET not set - using a random secret (sessions reset on restart).');
}

// ---------------------------------------------------------------------------
// SQL Server connection pools (one per database)
// ---------------------------------------------------------------------------

const pools = new Map();

function getPool(database) {
  const key = database || '';
  if (!pools.has(key)) {
    const pool = new sql.ConnectionPool({ ...config.db, database: database || undefined });
    const connecting = pool.connect().catch((err) => {
      pools.delete(key);
      throw err;
    });
    pools.set(key, connecting);
  }
  return pools.get(key);
}

async function listDatabases() {
  const pool = await getPool(config.defaultDatabase);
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

function safeEqual(a, b) {
  const ha = crypto.createHash('sha256').update(String(a)).digest();
  const hb = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function findUser(name, password) {
  const user = config.users.find((u) => u.name.toLowerCase() === String(name || '').trim().toLowerCase());
  if (!user) {
    safeEqual(password, 'dummy'); // keep timing similar
    return null;
  }
  return safeEqual(password, user.password) ? user : null;
}

// Simple brute-force protection: max 5 failed logins per IP in 15 minutes
const failedLogins = new Map();
const LOCK_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 5;

function isLocked(ip) {
  const entry = failedLogins.get(ip);
  if (!entry) return false;
  if (Date.now() - entry.first > LOCK_WINDOW_MS) {
    failedLogins.delete(ip);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(ip) {
  const entry = failedLogins.get(ip);
  if (!entry || Date.now() - entry.first > LOCK_WINDOW_MS) {
    failedLogins.set(ip, { count: 1, first: Date.now() });
  } else {
    entry.count += 1;
  }
}

function requireAuth(req, res, next) {
  if (req.session && req.session.user) return next();
  if (req.originalUrl.startsWith('/api/')) return res.status(401).json({ error: 'Nicht angemeldet.' });
  return res.redirect('/');
}

// ---------------------------------------------------------------------------
// Express app
// ---------------------------------------------------------------------------

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy':
      "default-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:",
  });
  next();
});

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false }));
app.use(
  session({
    name: 'dbbrowser.sid',
    secret: config.sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: { httpOnly: true, sameSite: 'strict', secure: config.cookieSecure, maxAge: 8 * 60 * 60 * 1000 },
  })
);

app.use('/static', express.static(path.join(__dirname, 'public'), { index: false }));

// Landing page: login form, or the browser when already logged in
app.get('/', (req, res) => {
  const page = req.session.user ? 'app.html' : 'login.html';
  res.set('Cache-Control', 'no-store');
  res.sendFile(path.join(__dirname, 'views', page));
});

app.post('/login', (req, res) => {
  const ip = req.ip;
  if (isLocked(ip)) return res.redirect('/?error=locked');

  const user = findUser(req.body.username, req.body.password);
  if (!user) {
    recordFailure(ip);
    return res.redirect('/?error=invalid');
  }
  failedLogins.delete(ip);
  req.session.regenerate((err) => {
    if (err) return res.redirect('/?error=server');
    req.session.user = user.name;
    res.redirect('/');
  });
});

app.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('dbbrowser.sid');
    res.redirect('/');
  });
});

// ---------------------------------------------------------------------------
// API (all routes require login)
// ---------------------------------------------------------------------------

const api = express.Router();
api.use(requireAuth);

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
    const pool = await getPool(config.defaultDatabase);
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
    if (!text.trim()) return res.status(400).json({ error: 'Bitte eine SQL-Anweisung eingeben.' });

    const check = checkStatement(text, config.allowedStatements);
    if (!check.ok) return res.status(403).json({ error: check.error });

    const database = await resolveDatabase(req.body.db);
    const pool = await getPool(database);

    const started = Date.now();
    const result = await pool.request().query(text);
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

    console.log(`[query] ${req.session.user}@${database} (${durationMs} ms): ${text.replace(/\s+/g, ' ').slice(0, 200)}`);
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

app.use('/api', api);

// Errors -> JSON for the API
app.use((err, req, res, _next) => {
  const status = err.status || 500;
  if (status >= 500) console.error('[error]', err.message);
  res.status(status).json({ error: err.message || 'Unbekannter Fehler.' });
});

app.listen(config.port, () => {
  console.log(`Datenbankbrowser running on http://localhost:${config.port}`);
  console.log(`SQL Server: ${config.db.server}${config.db.options.instanceName ? '\\' + config.db.options.instanceName : ':' + config.db.port}`);
});
