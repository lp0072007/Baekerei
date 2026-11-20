'use strict';

// Audit log: one JSON object per line (JSON Lines), appended to a file.

const fs = require('fs');
const path = require('path');

const MAX_SQL_LENGTH = 4000;

const RETENTION_DAYS = parseInt(process.env.AUDIT_RETENTION_DAYS, 10) || 30;

// Datenschutz: Einträge (mit IP-Adressen) nur RETENTION_DAYS Tage aufheben, beim Start aufräumen
function pruneOldEntries(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); } catch (e) { return; }
  const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  const lines = text.split('\n').filter(Boolean);
  const kept = lines.filter((line) => {
    try { return Date.parse(JSON.parse(line).time) >= cutoff; } catch (e) { return false; }
  });
  if (kept.length !== lines.length) fs.writeFileSync(file, kept.length ? kept.join('\n') + '\n' : '', { mode: 0o600 });
}

function createAuditLog(filePath) {
  if (!filePath) return { write() {} };

  const absolute = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  pruneOldEntries(absolute);
  const stream = fs.createWriteStream(absolute, { flags: 'a', mode: 0o600 });
  stream.on('error', (err) => console.error('[audit] cannot write log:', err.message));

  return {
    path: absolute,
    write(event, details) {
      const entry = { time: new Date().toISOString(), event, ...details };
      if (typeof entry.sql === 'string' && entry.sql.length > MAX_SQL_LENGTH) {
        entry.sql = entry.sql.slice(0, MAX_SQL_LENGTH) + ' …';
      }
      stream.write(JSON.stringify(entry) + '\n');
    },
  };
}

module.exports = { createAuditLog };
