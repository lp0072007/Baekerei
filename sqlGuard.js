'use strict';

// Guardrail that only lets allowed statement types through.
// It strips comments, string literals and quoted identifiers, then looks for
// statement keywords anywhere in the batch. This is a safety net only - the
// real protection is a SQL login that has just the permissions it needs.

const STATEMENT_KEYWORDS = [
  'SELECT', 'INSERT', 'UPDATE', 'DELETE', 'MERGE', 'TRUNCATE',
  'CREATE', 'ALTER', 'DROP', 'RENAME',
  'EXEC', 'EXECUTE', 'GRANT', 'REVOKE', 'DENY',
  'BACKUP', 'RESTORE', 'SHUTDOWN', 'KILL', 'DBCC', 'USE', 'BULK', 'RECONFIGURE',
  'OPENROWSET', 'OPENQUERY', 'OPENDATASOURCE', 'WAITFOR',
];

function stripLiterals(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, ' ') // block comments
    .replace(/--[^\n]*/g, ' ') // line comments
    .replace(/N?'(?:[^']|'')*'/g, "''") // string literals
    .replace(/"(?:[^"]|"")*"/g, ' x ') // quoted identifiers
    .replace(/\[(?:[^\]]|\]\])*\]/g, ' x '); // bracketed identifiers
}

function checkStatement(text, allowed) {
  const allowedSet = new Set(allowed.map((s) => s.toUpperCase()));
  const cleaned = stripLiterals(text).toUpperCase();

  if (/\/\*|'|"/.test(cleaned.replace(/''/g, ''))) {
    return { ok: false, error: 'Nicht geschlossener Kommentar oder Text in der SQL-Anweisung.' };
  }

  const found = new Set();
  const words = cleaned.match(/[A-Z_][A-Z0-9_@#$]*/g) || [];
  words.forEach((word, i) => {
    if (STATEMENT_KEYWORDS.includes(word)) found.add(word === 'EXECUTE' ? 'EXEC' : word);
    if (word.startsWith('SP_') || word.startsWith('XP_')) found.add('EXEC');
    // INTO outside of INSERT/MERGE (e.g. SELECT ... INTO NewTable) creates a table
    if (word === 'INTO' && words[i - 1] !== 'INSERT' && words[i - 1] !== 'MERGE') found.add('SELECT INTO');
  });

  if (found.size === 0) {
    return { ok: false, error: `Keine erlaubte Anweisung gefunden. Freigegeben: ${allowed.join(', ')}` };
  }

  const blocked = [...found].filter((k) => !allowedSet.has(k) && !(k === 'EXEC' && allowedSet.has('EXECUTE')));
  if (blocked.length) {
    return {
      ok: false,
      error: `Nicht erlaubt: ${blocked.join(', ')}. Freigegeben: ${allowed.join(', ')}`,
    };
  }
  return { ok: true, statements: [...found], readOnly: [...found].every((k) => k === 'SELECT') };
}

module.exports = { checkStatement };
