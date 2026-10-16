'use strict';

// Structured table access for the UI: metadata, paged rows, insert, update, delete.
// Identifiers are taken only from SQL Server metadata and quoted; all values are
// sent as typed parameters, so no user input is ever concatenated into SQL.

const sql = require('mssql');

const PAGE_SIZES = [25, 50, 100, 200];
const STRING_TYPES = new Set(['char', 'varchar', 'nchar', 'nvarchar', 'text', 'ntext']);
const UNSORTABLE = new Set(['text', 'ntext', 'image', 'xml', 'geography', 'geometry', 'hierarchyid', 'sql_variant']);
const NO_SEARCH = new Set(['image', 'binary', 'varbinary', 'timestamp', 'rowversion', 'geography', 'geometry', 'hierarchyid', 'sql_variant', 'xml']);

const q = (name) => '[' + String(name).replace(/\]/g, ']]') + ']';

const SECRET_COLUMN = /^(passwort|password|kennwort)(_?hash)?$/i;
const maskSecret = (v) => (v === null || v === undefined || v === '' ? null : '•••••• (verschlüsselt)');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

function charLength(c) {
  if (c.maxLength === -1) return null; // MAX
  return c.type === 'nchar' || c.type === 'nvarchar' ? c.maxLength / 2 : c.maxLength;
}

function sqlType(c) {
  const len = charLength(c);
  switch (c.type) {
    case 'int': return sql.Int;
    case 'bigint': return sql.BigInt;
    case 'smallint': return sql.SmallInt;
    case 'tinyint': return sql.TinyInt;
    case 'bit': return sql.Bit;
    case 'decimal':
    case 'numeric': return sql.Decimal(c.precision, c.scale);
    case 'money': return sql.Money;
    case 'smallmoney': return sql.SmallMoney;
    case 'float': return sql.Float;
    case 'real': return sql.Real;
    case 'date': return sql.Date;
    case 'datetime': return sql.DateTime;
    case 'datetime2': return sql.DateTime2(c.scale);
    case 'smalldatetime': return sql.SmallDateTime;
    case 'datetimeoffset': return sql.DateTimeOffset(c.scale);
    case 'time': return sql.Time(c.scale);
    case 'char': return sql.Char(len);
    case 'nchar': return sql.NChar(len);
    case 'varchar': return sql.VarChar(len === null ? sql.MAX : len);
    case 'nvarchar': return sql.NVarChar(len === null ? sql.MAX : len);
    case 'text': return sql.Text;
    case 'ntext': return sql.NText;
    case 'uniqueidentifier': return sql.UniqueIdentifier;
    default: return null; // not editable in the UI
  }
}

// What kind of input the UI should show for a column
function inputKind(c) {
  if (['int', 'bigint', 'smallint', 'tinyint'].includes(c.type)) return 'integer';
  if (['decimal', 'numeric', 'money', 'smallmoney', 'float', 'real'].includes(c.type)) return 'decimal';
  if (c.type === 'bit') return 'boolean';
  if (c.type === 'date') return 'date';
  if (['datetime', 'datetime2', 'smalldatetime', 'datetimeoffset'].includes(c.type)) return 'datetime';
  if (c.type === 'time') return 'time';
  if (STRING_TYPES.has(c.type)) return charLength(c) === null || charLength(c) > 200 || c.type === 'text' || c.type === 'ntext' ? 'longtext' : 'text';
  if (c.type === 'uniqueidentifier') return 'text';
  return 'unsupported';
}

function typeLabel(c) {
  if (STRING_TYPES.has(c.type) && c.type !== 'text' && c.type !== 'ntext') {
    const len = charLength(c);
    return `${c.type}(${len === null ? 'max' : len})`;
  }
  if (c.type === 'decimal' || c.type === 'numeric') return `${c.type}(${c.precision},${c.scale})`;
  return c.type;
}

const pad = (n, w = 2) => String(n).padStart(w, '0');

// Value from SQL Server -> JSON for the UI
function toJson(value, c) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) {
    const d = `${value.getUTCFullYear()}-${pad(value.getUTCMonth() + 1)}-${pad(value.getUTCDate())}`;
    const ms = value.getUTCMilliseconds();
    const t = `${pad(value.getUTCHours())}:${pad(value.getUTCMinutes())}:${pad(value.getUTCSeconds())}${ms ? '.' + pad(ms, 3) : ''}`;
    if (c && c.type === 'date') return d;
    if (c && c.type === 'time') return t;
    return `${d} ${t}`;
  }
  if (Buffer.isBuffer(value)) return '0x' + value.toString('hex').toUpperCase().slice(0, 200);
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'object') return JSON.stringify(value);
  return value;
}

// Value from the UI -> typed parameter value
function fromJson(raw, c) {
  if (raw === null || raw === undefined) return null;
  const kind = inputKind(c);
  const s = typeof raw === 'string' ? raw.trim() : raw;
  const bad = (what) => httpError(400, `Spalte „${c.name}“: ${what}.`);

  if (s === '' && kind !== 'text' && kind !== 'longtext') return null;

  switch (kind) {
    case 'integer': {
      if (!/^-?\d+$/.test(String(s))) throw bad('keine gültige ganze Zahl');
      return c.type === 'bigint' ? String(s) : Number(s);
    }
    case 'decimal': {
      const n = Number(String(s).replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(n)) throw bad('keine gültige Zahl');
      return n;
    }
    case 'boolean':
      if (s === true || s === 1 || s === '1' || s === 'true') return true;
      if (s === false || s === 0 || s === '0' || s === 'false') return false;
      throw bad('ungültiger Ja/Nein-Wert');
    case 'date': {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) throw bad('ungültiges Datum');
      const d = new Date(s + 'T00:00:00Z');
      if (isNaN(d)) throw bad('ungültiges Datum');
      return d;
    }
    case 'datetime': {
      const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(:\d{2}(\.\d{1,7})?)?$/.exec(s);
      if (!m) throw bad('ungültiges Datum/Uhrzeit');
      const d = new Date(`${m[1]}T${m[2]}${m[3] || ':00'}Z`);
      if (isNaN(d)) throw bad('ungültiges Datum/Uhrzeit');
      return d;
    }
    case 'time': {
      const m = /^(\d{2}:\d{2})(:\d{2}(\.\d{1,7})?)?$/.exec(s);
      if (!m) throw bad('ungültige Uhrzeit');
      return new Date(`1970-01-01T${m[1]}${m[2] || ':00'}Z`);
    }
    case 'text':
    case 'longtext': {
      const str = String(raw);
      const len = charLength(c);
      if (len !== null && STRING_TYPES.has(c.type) && str.length > len) throw bad(`höchstens ${len} Zeichen erlaubt`);
      if (c.type === 'uniqueidentifier' && str && !/^[0-9a-f-]{36}$/i.test(str.trim())) throw bad('keine gültige GUID');
      return c.type === 'uniqueidentifier' ? str.trim() : str;
    }
    default:
      throw bad('dieser Datentyp kann nicht bearbeitet werden');
  }
}

// ---------------------------------------------------------------------------
// Metadata
// ---------------------------------------------------------------------------

async function loadMeta(pool, schema, table) {
  const found = await pool
    .request()
    .input('schema', sql.NVarChar(128), String(schema || ''))
    .input('table', sql.NVarChar(128), String(table || ''))
    .query(`SELECT TABLE_SCHEMA AS s, TABLE_NAME AS t, TABLE_TYPE AS type
            FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_SCHEMA = @schema AND TABLE_NAME = @table`);
  if (!found.recordset.length) throw httpError(404, 'Tabelle nicht gefunden.');
  const { s, t, type } = found.recordset[0];
  const full = `${q(s)}.${q(t)}`;

  const cols = await pool
    .request()
    .input('full', sql.NVarChar(300), full)
    .query(`
      SELECT c.column_id AS id, c.name, ty.name AS type, c.max_length AS maxLength,
             c.precision, c.scale, c.is_nullable AS nullable, c.is_identity AS isIdentity,
             c.is_computed AS isComputed, CASE WHEN c.default_object_id <> 0 THEN 1 ELSE 0 END AS hasDefault,
             CASE WHEN pk.column_id IS NULL THEN 0 ELSE 1 END AS isKey, pk.key_ordinal AS keyOrder
      FROM sys.columns c
      JOIN sys.types ty ON ty.user_type_id = c.user_type_id
      LEFT JOIN (
        SELECT ic.column_id, ic.key_ordinal FROM sys.indexes i
        JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
        WHERE i.object_id = OBJECT_ID(@full) AND i.is_primary_key = 1
      ) pk ON pk.column_id = c.column_id
      WHERE c.object_id = OBJECT_ID(@full)
      ORDER BY c.column_id`);

  const columns = cols.recordset.map((r) => {
    const c = {
      name: r.name,
      type: r.type,
      maxLength: r.maxLength,
      precision: r.precision,
      scale: r.scale,
      nullable: !!r.nullable,
      identity: !!r.isIdentity,
      computed: !!r.isComputed,
      hasDefault: !!r.hasDefault,
      key: !!r.isKey,
      keyOrder: r.keyOrder || 0,
    };
    c.kind = inputKind(c);
    c.label = typeLabel(c);
    c.length = STRING_TYPES.has(c.type) ? charLength(c) : null;
    c.secret = SECRET_COLUMN.test(c.name); // Passwort-Hash: nie anzeigen, nie im Formular ändern
    c.readOnly = c.secret || c.identity || c.computed || c.kind === 'unsupported' || ['timestamp', 'rowversion'].includes(c.type);
    c.required = !c.nullable && !c.hasDefault && !c.readOnly;
    c.sortable = !UNSORTABLE.has(c.type);
    c.searchable = !NO_SEARCH.has(c.type) && !c.secret;
    return c;
  });

  const keys = columns.filter((c) => c.key).sort((a, b) => a.keyOrder - b.keyOrder);
  return { schema: s, name: t, full, isView: type !== 'BASE TABLE', columns, keys };
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

function registerCrud(api, { getPool, resolveDatabase, audit, config, wrap }) {
  const can = (stmt) => config.allowedStatements.includes(stmt);

  async function context(req, source) {
    const database = await resolveDatabase(source.db);
    const pool = await getPool(database);
    const meta = await loadMeta(pool, source.schema, source.table);
    return { database, pool, meta };
  }

  function permissions(meta) {
    const editable = !meta.isView;
    return {
      insert: editable && can('INSERT'),
      update: editable && can('UPDATE') && meta.keys.length > 0,
      delete: editable && can('DELETE') && meta.keys.length > 0,
    };
  }

  function publicMeta(meta) {
    return {
      schema: meta.schema,
      name: meta.name,
      isView: meta.isView,
      keys: meta.keys.map((k) => k.name),
      columns: meta.columns.map(({ keyOrder, maxLength, ...c }) => c),
      permissions: permissions(meta),
    };
  }

  function keyWhere(request, meta, key) {
    if (!meta.keys.length) throw httpError(400, 'Die Tabelle hat keinen Primärschlüssel.');
    if (!key || typeof key !== 'object') throw httpError(400, 'Schlüssel fehlt.');
    return meta.keys
      .map((k, i) => {
        if (!(k.name in key)) throw httpError(400, `Schlüsselwert „${k.name}“ fehlt.`);
        request.input(`k${i}`, sqlType(k) || sql.NVarChar(sql.MAX), fromJson(key[k.name], k));
        return `${q(k.name)} = @k${i}`;
      })
      .join(' AND ');
  }

  // Overview: tables and views with row counts (for the launchpad)
  api.get(
    '/overview',
    wrap(async (req, res) => {
      const database = await resolveDatabase(req.query.db);
      const pool = await getPool(database);
      const r = await pool.request().query(`
        SELECT t.TABLE_SCHEMA AS [schema], t.TABLE_NAME AS [name], t.TABLE_TYPE AS [type],
               (SELECT SUM(p.rows) FROM sys.partitions p
                 WHERE p.object_id = OBJECT_ID(QUOTENAME(t.TABLE_SCHEMA) + '.' + QUOTENAME(t.TABLE_NAME))
                   AND p.index_id IN (0, 1)) AS [rows]
        FROM INFORMATION_SCHEMA.TABLES t
        ORDER BY CASE WHEN t.TABLE_TYPE = 'BASE TABLE' THEN 0 ELSE 1 END, t.TABLE_SCHEMA, t.TABLE_NAME`);
      res.json({
        database,
        tables: r.recordset.map((t) => ({
          schema: t.schema,
          name: t.name,
          view: t.type !== 'BASE TABLE',
          rows: t.rows === null || t.rows === undefined ? null : Number(t.rows),
        })),
      });
    })
  );

  api.get(
    '/meta',
    wrap(async (req, res) => {
      const { meta } = await context(req, req.query);
      res.json(publicMeta(meta));
    })
  );

  // Paged, sorted, searchable rows
  api.get(
    '/rows',
    wrap(async (req, res) => {
      const { database, pool, meta } = await context(req, req.query);
      const size = PAGE_SIZES.includes(Number(req.query.size)) ? Number(req.query.size) : 50;
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const search = String(req.query.q || '').trim().slice(0, 200);

      const sortCol =
        meta.columns.find((c) => c.name === req.query.sort && c.sortable) ||
        meta.keys[0] ||
        meta.columns.find((c) => c.sortable);
      const dir = req.query.dir === 'desc' ? 'DESC' : 'ASC';

      const buildWhere = (request) => {
        if (!search) return '';
        request.input('q', sql.NVarChar(400), '%' + search.replace(/[[\]%_]/g, (ch) => `[${ch}]`) + '%');
        const parts = meta.columns.filter((c) => c.searchable).map((c) => `CAST(${q(c.name)} AS NVARCHAR(4000)) LIKE @q`);
        return parts.length ? `WHERE ${parts.join(' OR ')}` : 'WHERE 1 = 0';
      };

      const countReq = pool.request();
      const countWhere = buildWhere(countReq);
      const total = Number((await countReq.query(`SELECT COUNT_BIG(*) AS n FROM ${meta.full} ${countWhere}`)).recordset[0].n);

      const rowsReq = pool.request();
      const where = buildWhere(rowsReq);
      rowsReq.input('offset', sql.Int, (page - 1) * size);
      rowsReq.input('size', sql.Int, size);
      const order = sortCol ? `${q(sortCol.name)} ${dir}` : '(SELECT NULL)';
      const r = await rowsReq.query(`
        SELECT ${meta.columns.map((c) => q(c.name)).join(', ')}
        FROM ${meta.full} ${where}
        ORDER BY ${order}
        OFFSET @offset ROWS FETCH NEXT @size ROWS ONLY`);

      res.json({
        database,
        page,
        size,
        total,
        sort: sortCol ? sortCol.name : null,
        dir: dir.toLowerCase(),
        rows: r.recordset.map((row) => meta.columns.map((c) => (c.secret ? maskSecret(row[c.name]) : toJson(row[c.name], c)))),
      });
    })
  );

  // Insert
  api.post(
    '/rows',
    wrap(async (req, res) => {
      const { database, pool, meta } = await context(req, req.body);
      if (!permissions(meta).insert) throw httpError(403, 'Anlegen ist nicht freigegeben.');
      const values = req.body.values && typeof req.body.values === 'object' ? req.body.values : {};

      const request = pool.request();
      const names = [];
      const params = [];
      meta.columns.forEach((c, i) => {
        if (c.readOnly) return;
        const has = Object.prototype.hasOwnProperty.call(values, c.name);
        let v = has ? fromJson(values[c.name], c) : null;
        if (v === '' && c.nullable) v = null;
        if (v === '' && c.required) throw httpError(400, `Pflichtfeld „${c.name}“ fehlt.`);
        if (v === null && (c.hasDefault || !has)) {
          if (c.required) throw httpError(400, `Pflichtfeld „${c.name}“ fehlt.`);
          return; // let SQL Server use the default / NULL
        }
        if (v === null && !c.nullable) throw httpError(400, `Pflichtfeld „${c.name}“ fehlt.`);
        request.input(`v${i}`, sqlType(c), v);
        names.push(q(c.name));
        params.push(`@v${i}`);
      });

      const out = meta.columns.filter((c) => c.kind !== 'unsupported').map((c) => `INSERTED.${q(c.name)}`).join(', ');
      const text = names.length
        ? `INSERT INTO ${meta.full} (${names.join(', ')}) OUTPUT ${out} VALUES (${params.join(', ')})`
        : `INSERT INTO ${meta.full} OUTPUT ${out} DEFAULT VALUES`;

      let r;
      try {
        r = await request.query(text);
      } catch (err) {
        audit.write('row_insert_error', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, error: err.message });
        throw httpError(400, err.message);
      }
      const row = r.recordset[0] || {};
      const key = Object.fromEntries(meta.keys.map((k) => [k.name, toJson(row[k.name], k)]));
      audit.write('row_insert', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, key, columns: Object.keys(values) });
      res.json({ ok: true, key, row: meta.columns.map((c) => toJson(row[c.name], c)) });
    })
  );

  // Update by primary key
  api.put(
    '/rows',
    wrap(async (req, res) => {
      const { database, pool, meta } = await context(req, req.body);
      if (!permissions(meta).update) throw httpError(403, 'Bearbeiten ist nicht freigegeben.');
      const values = req.body.values && typeof req.body.values === 'object' ? req.body.values : {};

      const request = pool.request();
      const sets = [];
      meta.columns.forEach((c, i) => {
        if (!Object.prototype.hasOwnProperty.call(values, c.name)) return;
        if (c.readOnly) throw httpError(400, `Spalte „${c.name}“ kann nicht geändert werden.`);
        let v = fromJson(values[c.name], c);
        if (v === '' && c.nullable) v = null;
        if (v === '' && !c.nullable && !c.hasDefault) throw httpError(400, `Pflichtfeld „${c.name}“ darf nicht leer sein.`);
        if (v === null && !c.nullable) throw httpError(400, `Pflichtfeld „${c.name}“ darf nicht leer sein.`);
        request.input(`v${i}`, sqlType(c), v);
        sets.push(`${q(c.name)} = @v${i}`);
      });
      if (!sets.length) throw httpError(400, 'Keine Änderungen.');

      const where = keyWhere(request, meta, req.body.key);
      let r;
      try {
        r = await request.query(`UPDATE ${meta.full} SET ${sets.join(', ')} WHERE ${where}`);
      } catch (err) {
        audit.write('row_update_error', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, key: req.body.key, error: err.message });
        throw httpError(400, err.message);
      }
      const affected = r.rowsAffected[0] || 0;
      if (affected !== 1) throw httpError(409, affected ? 'Mehrere Datensätze betroffen – abgebrochen.' : 'Datensatz nicht gefunden (evtl. gelöscht).');
      audit.write('row_update', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, key: req.body.key, columns: Object.keys(values) });
      res.json({ ok: true });
    })
  );

  // Delete by primary key
  api.delete(
    '/rows',
    wrap(async (req, res) => {
      const { database, pool, meta } = await context(req, req.body);
      if (!permissions(meta).delete) throw httpError(403, 'Löschen ist nicht freigegeben.');
      const request = pool.request();
      const where = keyWhere(request, meta, req.body.key);
      let r;
      try {
        r = await request.query(`DELETE FROM ${meta.full} WHERE ${where}`);
      } catch (err) {
        audit.write('row_delete_error', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, key: req.body.key, error: err.message });
        throw httpError(400, err.message);
      }
      if ((r.rowsAffected[0] || 0) !== 1) throw httpError(409, 'Datensatz nicht gefunden (evtl. schon gelöscht).');
      audit.write('row_delete', { user: req.session.user, ip: req.ip, db: database, table: `${meta.schema}.${meta.name}`, key: req.body.key });
      res.json({ ok: true });
    })
  );
}

module.exports = { registerCrud };
