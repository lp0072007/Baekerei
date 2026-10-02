'use strict';

// Audit log: one JSON object per line (JSON Lines), appended to a file.

const fs = require('fs');
const path = require('path');

const MAX_SQL_LENGTH = 4000;

function createAuditLog(filePath) {
  if (!filePath) return { write() {} };

  const absolute = path.resolve(filePath);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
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
