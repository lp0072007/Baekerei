'use strict';

// Öffentlicher Bäckerei-Shop: Sortiment, freie Zeitfenster, verbindliche Bestellung.
// Alle Werte gehen als Parameter an SQL Server; Spaltennamen kommen nur aus den Metadaten.

const sql = require('mssql');
const { hashPassword, verifyPassword, isHashed, DUMMY_HASH } = require('./passwords');

const RULES = {
  customFrom: '08:00',      // eigenes Zeitfenster frühestens ab
  customTo: '17:00',        // und spätestens bis
  pricePer10Min: 2,         // 2 € pro angefangene 10 Minuten
  customMinMinutes: 10,
  customMaxMinutes: 60,
  pickupFrom: '06:00',      // Abholung in der Bäckerei
  pickupTo: '18:00',
  leadMinutes: 60,          // Bestellschluss: so viele Minuten vor Lieferung/Abholung
  daysAhead: 7,             // so viele Tage im Voraus bestellbar
  deliveryWeekdays: [1, 2, 3, 4, 5],   // Mo-Fr (Schultage)
  pickupWeekdays: [1, 2, 3, 4, 5, 6],  // Mo-Sa
  maxQuantity: 50,
  maxPositions: 30,
  ordersPerCustomerPerHour: 5,  // eine Person bestellt kaum öfter als 1-2x pro Pause
  ordersPerIpPerHour: 60,       // im Schulnetz teilen sich viele eine IP-Adresse; bremst trotzdem Bots
};

const CANDIDATES = {
  productName: ['Name', 'Bezeichnung', 'Produktname', 'ProduktName', 'Titel'],
  productPrice: ['Preis', 'Verkaufspreis', 'Stueckpreis', 'Stückpreis'],
  email: ['Email', 'EMail', 'E_Mail', 'Mail'],
  phone: ['Telefon', 'Telefonnummer', 'Tel'],
  orderDate: ['Datum', 'Bestelldatum', 'Bestellzeit'],
  quantity: ['Anzahl', 'Menge', 'Stueck', 'Stück', 'Stueckzahl', 'Stückzahl'],
  orderCustomer: ['KundeID', 'Kunden_ID', 'Kunde_ID', 'KundenID'],
  posOrder: ['BestellungID', 'Bestell_ID', 'Bestellung_ID', 'BestellID'],
  posProduct: ['ProduktID', 'Produkt_ID', 'ProduktNr'],
};

const q = (name) => '[' + String(name).replace(/\]/g, ']]') + ']';
const pad = (n) => String(n).padStart(2, '0');

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

// ---------------------------------------------------------------- time helpers

const toMinutes = (hhmm) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '').trim());
  if (!m) return NaN;
  const h = Number(m[1]), min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : NaN;
};
const fromMinutes = (n) => `${pad(Math.floor(n / 60))}:${pad(n % 60)}`;
const timeToHHMM = (d) => (d instanceof Date ? `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}` : String(d).slice(0, 5));
const timeParam = (minutes) => new Date(Date.UTC(1970, 0, 1, Math.floor(minutes / 60), minutes % 60));
const localDateString = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const overlaps = (a1, a2, b1, b2) => a1 < b2 && a2 > b1;

function parseDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

function customPrice(minutes) {
  return Math.ceil(minutes / 10) * RULES.pricePer10Min;
}

// ---------------------------------------------------------------- schema discovery

async function loadSchema(pool) {
  const r = await pool.request().query(`
    SELECT t.name AS tbl, c.name AS col, TYPE_NAME(c.user_type_id) AS type, c.max_length AS maxLength,
           c.is_nullable AS nullable, c.is_identity AS isIdentity, c.is_computed AS isComputed,
           CASE WHEN c.default_object_id <> 0 THEN 1 ELSE 0 END AS hasDefault
    FROM sys.columns c JOIN sys.tables t ON t.object_id = c.object_id
    WHERE SCHEMA_NAME(t.schema_id) = 'dbo'
      AND t.name IN ('Produkt', 'Kunde', 'Bestellung', 'Bestellposition', 'Lieferort', 'Zeitfenster')`);

  const tables = {};
  for (const row of r.recordset) (tables[row.tbl] = tables[row.tbl] || []).push(row);

  // Primärschlüssel lesen (z. B. ProduktID oder Produkt_ID)
  const pkRows = await pool.request().query(`
    SELECT t.name AS tbl, c.name AS col
    FROM sys.indexes i
    JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
    JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
    JOIN sys.tables t ON t.object_id = i.object_id
    WHERE i.is_primary_key = 1 AND SCHEMA_NAME(t.schema_id) = 'dbo'
      AND t.name IN ('Produkt', 'Kunde', 'Bestellung', 'Zeitfenster')
    ORDER BY t.name, ic.key_ordinal`);
  const pk = {};
  for (const row of pkRows.recordset) if (!pk[row.tbl]) pk[row.tbl] = row.col;

  const missing = ['Produkt', 'Kunde', 'Bestellung', 'Bestellposition', 'Lieferort', 'Zeitfenster'].filter((t) => !tables[t]);
  if (missing.length) throw httpError(503, `Shop ist noch nicht eingerichtet (fehlt: ${missing.join(', ')}). Bitte "npm run setup-shop" ausführen.`);

  const find = (tbl, names) => {
    const cols = tables[tbl];
    for (const n of names) {
      const hit = cols.find((c) => c.col.toLowerCase() === n.toLowerCase());
      if (hit) return hit.col;
    }
    return null;
  };
  const has = (tbl, name) => !!find(tbl, [name]);
  const identity = (tbl, name) => !!tables[tbl].find((c) => c.col === name && c.isIdentity);
  const productId = pk.Produkt, customerId = pk.Kunde, orderId = pk.Bestellung;

  const schema = {
    tables,
    productName: find('Produkt', CANDIDATES.productName),
    productPrice: find('Produkt', CANDIDATES.productPrice),
    productCategory: has('Produkt', 'Kategorie'),
    productDescription: has('Produkt', 'Beschreibung'),
    productActive: has('Produkt', 'Aktiv'),
    email: find('Kunde', CANDIDATES.email),
    phone: find('Kunde', CANDIDATES.phone),
    orderDate: find('Bestellung', CANDIDATES.orderDate),
    quantity: find('Bestellposition', CANDIDATES.quantity),
    unitPrice: has('Bestellposition', 'Einzelpreis'),
    payment: has('Bestellung', 'Zahlungsart'),
    accounts: has('Kunde', 'Benutzername') && has('Kunde', 'PasswortHash'),
    productId,
    customerId,
    orderId,
    orderCustomer: find('Bestellung', [customerId].concat(CANDIDATES.orderCustomer).filter(Boolean)),
    posOrder: find('Bestellposition', [orderId].concat(CANDIDATES.posOrder).filter(Boolean)),
    posProduct: find('Bestellposition', [productId].concat(CANDIDATES.posProduct).filter(Boolean)),
    identity: {
      Kunde: identity('Kunde', customerId),
      Bestellung: identity('Bestellung', orderId),
      Zeitfenster: identity('Zeitfenster', pk.Zeitfenster || 'ZeitfensterID'),
    },
  };
  const required = ['productName', 'productPrice', 'email', 'quantity', 'productId', 'customerId', 'orderId', 'orderCustomer', 'posOrder', 'posProduct'];
  const gaps = required.filter((k) => !schema[k]);
  if (gaps.length || !has('Bestellung', 'LieferortID')) {
    throw httpError(503, 'Shop-Spalten fehlen in der Datenbank. Bitte "npm run setup-shop" ausführen.');
  }
  return schema;
}

// NOT NULL columns the shop does not know get a neutral placeholder value
function placeholders(schema, table, known) {
  const out = [];
  for (const c of schema.tables[table]) {
    if (c.nullable || c.isIdentity || c.isComputed || c.hasDefault) continue;
    if (known.some((k) => k.toLowerCase() === c.col.toLowerCase())) continue;
    let value, type;
    if (/char|text/.test(c.type)) { value = '-'; type = sql.NVarChar(sql.MAX); }
    else if (c.type === 'bit') { value = false; type = sql.Bit; }
    else if (/date|time/.test(c.type)) { value = new Date(); type = sql.DateTime2; }
    else if (/int|decimal|numeric|money|float|real/.test(c.type)) { value = 0; type = sql.Decimal(18, 4); }
    else continue;
    out.push({ col: c.col, value, type });
  }
  return out;
}

async function insertRow(tx, schema, table, idCol, values) {
  const req = new sql.Request(tx);
  const cols = [], params = [];
  const all = values.concat(placeholders(schema, table, values.map((v) => v.col).concat(idCol)));
  if (!schema.identity[table]) {
    const r = await new sql.Request(tx).query(`SELECT ISNULL(MAX(${q(idCol)}), 0) + 1 AS id FROM dbo.${q(table)} WITH (UPDLOCK, HOLDLOCK)`);
    all.unshift({ col: idCol, value: r.recordset[0].id, type: sql.Int });
  }
  all.forEach((v, i) => {
    req.input(`p${i}`, v.type, v.value);
    cols.push(q(v.col));
    params.push(`@p${i}`);
  });
  const r = await req.query(`INSERT INTO dbo.${q(table)} (${cols.join(', ')}) OUTPUT INSERTED.${q(idCol)} AS id VALUES (${params.join(', ')})`);
  return r.recordset[0].id;
}

// ---------------------------------------------------------------- data access

async function loadLocations(pool) {
  const r = await pool.request().query(`
    SELECT l.LieferortID, l.Name, l.Art, l.Sortierung, z.ZeitfensterID, z.Beginn, z.Ende
    FROM dbo.Lieferort l
    LEFT JOIN dbo.Zeitfenster z ON z.LieferortID = l.LieferortID AND z.Typ = N'fix'
    ORDER BY l.Sortierung, l.Name`);
  return r.recordset.map((row) => ({
    id: row.LieferortID,
    name: row.Name,
    art: row.Art,
    fixed: row.ZeitfensterID ? { id: row.ZeitfensterID, beginn: timeToHHMM(row.Beginn), ende: timeToHHMM(row.Ende) } : null,
  }));
}

async function takenCustomWindows(requestFactory, dateString, lock) {
  const r = await requestFactory()
    .input('d', sql.Date, new Date(dateString + 'T00:00:00Z'))
    .query(`SELECT Beginn, Ende FROM dbo.Zeitfenster ${lock ? 'WITH (UPDLOCK, HOLDLOCK)' : ''}
            WHERE Typ = N'eigen' AND Datum = @d ORDER BY Beginn`);
  return r.recordset.map((z) => ({ beginn: timeToHHMM(z.Beginn), ende: timeToHHMM(z.Ende) }));
}

// ---------------------------------------------------------------- routes

function registerShop(app, { getPool, config, audit, sameOrigin, api }) {
  let cachedSchema = null;
  const pool = () => getPool(config.defaultDatabase);
  const schema = async () => (cachedSchema = cachedSchema || (await loadSchema(await pool())));

  const wrap = (fn) => (req, res) =>
    Promise.resolve(fn(req, res)).catch((err) => {
      if (err.status === 503 || /Invalid column|Invalid object/i.test(err.message)) cachedSchema = null;
      const status = err.status || 500;
      if (status >= 500) console.error('[shop]', err.message);
      res.status(status).json({ error: status >= 500 && !err.status ? 'Interner Fehler. Bitte später erneut versuchen.' : err.message });
    });

  const orderLog = new Map();
  function rateLimited(key, max) {
    const now = Date.now();
    const list = (orderLog.get(key) || []).filter((t) => now - t < 3600 * 1000);
    orderLog.set(key, list);
    return list.length >= max;
  }

  app.get('/shop/api/catalog', wrap(async (req, res) => {
    const s = await schema();
    const p = await pool();
    const r = await p.request().query(`
      SELECT ${q(s.productId)} AS id, ${q(s.productName)} AS name, CAST(${q(s.productPrice)} AS decimal(10,2)) AS price,
             ${s.productCategory ? 'Kategorie' : 'NULL'} AS category,
             ${s.productDescription ? 'Beschreibung' : 'NULL'} AS description
      FROM dbo.Produkt
      WHERE ${q(s.productName)} IS NOT NULL AND ${q(s.productPrice)} IS NOT NULL
        ${s.productActive ? 'AND ISNULL(Aktiv, 1) = 1' : ''}
      ORDER BY ${q(s.productName)}`);
    // die 3 meistbestellten Produkte der letzten 30 Tage bekommen im Shop das Abzeichen "Beliebt"
    const top = await p.request().query(`
      SELECT TOP 3 bp.${q(s.posProduct)} AS id
      FROM dbo.Bestellposition bp JOIN dbo.Bestellung b ON b.${q(s.orderId)} = bp.${q(s.posOrder)}
      WHERE b.LieferortID IS NOT NULL AND b.Lieferdatum >= DATEADD(day, -30, CAST(SYSDATETIME() AS date))
      GROUP BY bp.${q(s.posProduct)} ORDER BY SUM(bp.${q(s.quantity)}) DESC`);
    res.set('Cache-Control', 'no-store');
    res.json({
      products: r.recordset.map((x) => ({ ...x, price: Number(x.price) })),
      beliebt: top.recordset.map((x) => x.id),
      locations: await loadLocations(p),
      rules: RULES,
      today: localDateString(new Date()),
      now: fromMinutes(new Date().getHours() * 60 + new Date().getMinutes()),
      accounts: s.accounts,
    });
  }));

  app.get('/shop/api/availability', wrap(async (req, res) => {
    await schema();
    const date = parseDate(req.query.date);
    if (!date) throw httpError(400, 'Ungültiges Datum.');
    const p = await pool();
    res.set('Cache-Control', 'no-store');
    res.json({
      date: localDateString(date),
      taken: await takenCustomWindows(() => p.request(), localDateString(date), false),
    });
  }));

  app.post('/shop/api/order', sameOrigin, wrap(async (req, res) => {
    const s = await schema();
    const p = await pool();
    const body = req.body || {};
    const ipKey = 'ip:' + req.ip;
    if (rateLimited(ipKey, RULES.ordersPerIpPerHour)) throw httpError(429, 'Zu viele Bestellungen in kurzer Zeit. Bitte später erneut versuchen.');

    // --- customer
    const c = body.customer || {};
    const vorname = String(c.vorname || '').trim();
    const nachname = String(c.nachname || '').trim();
    const email = String(c.email || '').trim().toLowerCase();
    const telefon = String(c.telefon || '').trim();
    const bemerkung = String(body.bemerkung || '').trim();
    // Übungsprojekt: "Karte" wird nur vermerkt, es werden keine Kartendaten angenommen oder belastet
    const zahlung = body.zahlung === 'karte' ? 'Karte (Demo)' : 'Bar';
    if (!vorname || !nachname) throw httpError(400, 'Bitte Vor- und Nachnamen angeben.');
    if (vorname.length > 50 || nachname.length > 50) throw httpError(400, 'Name ist zu lang (max. 50 Zeichen).');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw httpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');
    if (telefon && !/^[+0-9 ()/-]{5,30}$/.test(telefon)) throw httpError(400, 'Telefonnummer ist ungültig.');
    const accountId = s.accounts && req.session.kunde ? req.session.kunde : null;
    const customerKey = accountId ? 'konto:' + accountId : 'mail:' + email;
    if (rateLimited(customerKey, RULES.ordersPerCustomerPerHour)) throw httpError(429, `Maximal ${RULES.ordersPerCustomerPerHour} Bestellungen pro Stunde und Kunde. Bitte später erneut versuchen.`);
    if (s.accounts && !accountId && zahlung === 'Bar') throw httpError(400, 'Als Gast ist nur Kartenzahlung möglich. Für Barzahlung bitte mit Kundenkonto anmelden.');
    if (bemerkung.length > 200) throw httpError(400, 'Bemerkung ist zu lang (max. 200 Zeichen).');
    if (body.verbindlich !== true) throw httpError(400, 'Bitte die verbindliche Bestellung bestätigen.');

    // --- items
    const items = Array.isArray(body.items) ? body.items : [];
    if (!items.length) throw httpError(400, 'Der Warenkorb ist leer.');
    if (items.length > RULES.maxPositions) throw httpError(400, 'Zu viele verschiedene Produkte.');
    const qty = new Map();
    for (const it of items) {
      const id = Number(it.id), n = Number(it.qty);
      if (!Number.isInteger(id) || !Number.isInteger(n) || n < 1 || n > RULES.maxQuantity) throw httpError(400, 'Ungültige Menge im Warenkorb.');
      qty.set(id, (qty.get(id) || 0) + n);
    }
    const ids = [...qty.keys()];
    const prodReq = p.request();
    ids.forEach((id, i) => prodReq.input(`i${i}`, sql.Int, id));
    const prodRows = (await prodReq.query(`
      SELECT ${q(s.productId)} AS id, ${q(s.productName)} AS name, CAST(${q(s.productPrice)} AS decimal(10,2)) AS price
      FROM dbo.Produkt
      WHERE ${q(s.productId)} IN (${ids.map((_, i) => '@i' + i).join(', ')})
        ${s.productActive ? 'AND ISNULL(Aktiv, 1) = 1' : ''} AND ${q(s.productPrice)} IS NOT NULL`)).recordset;
    if (prodRows.length !== ids.length) throw httpError(400, 'Ein Produkt im Warenkorb ist nicht mehr verfügbar.');
    const lines = prodRows.map((x) => ({ id: x.id, name: x.name, price: Number(x.price), qty: qty.get(x.id) }));
    const itemsTotal = lines.reduce((sum, l) => sum + l.price * l.qty, 0);

    // --- delivery / pickup
    const locations = await loadLocations(p);
    const loc = locations.find((l) => l.id === Number(body.lieferortId));
    if (!loc) throw httpError(400, 'Bitte einen Lieferort oder die Abholung wählen.');
    const date = parseDate(body.datum);
    if (!date) throw httpError(400, 'Bitte ein gültiges Datum wählen.');
    const dateString = localDateString(date);
    const now = new Date();
    const todayString = localDateString(now);
    const dayDiff = Math.round((date - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
    if (dayDiff < 0 || dayDiff > RULES.daysAhead) throw httpError(400, `Bestellungen sind für heute und die nächsten ${RULES.daysAhead} Tage möglich.`);
    const nowMinutes = now.getHours() * 60 + now.getMinutes();
    const tooLate = (startMinutes) => dateString === todayString && startMinutes - nowMinutes < RULES.leadMinutes;

    let start, end, windowType = null, surcharge = 0, fixedWindowId = null, pickupMinutes = null;
    if (loc.art === 'Abholung') {
      if (!RULES.pickupWeekdays.includes(date.getDay())) throw httpError(400, 'Abholung ist Montag bis Samstag möglich.');
      pickupMinutes = toMinutes(body.abholzeit);
      if (!(pickupMinutes >= toMinutes(RULES.pickupFrom) && pickupMinutes <= toMinutes(RULES.pickupTo))) {
        throw httpError(400, `Abholung zwischen ${RULES.pickupFrom} und ${RULES.pickupTo} Uhr.`);
      }
      if (tooLate(pickupMinutes)) throw httpError(400, `Abholung frühestens ${RULES.leadMinutes} Minuten nach der Bestellung.`);
    } else {
      if (!RULES.deliveryWeekdays.includes(date.getDay())) throw httpError(400, 'Lieferung an Schulen ist Montag bis Freitag möglich.');
      if (body.fenster === 'fix') {
        if (!loc.fixed) throw httpError(400, 'Für diesen Ort gibt es kein fixes Zeitfenster.');
        start = toMinutes(loc.fixed.beginn);
        end = toMinutes(loc.fixed.ende);
        windowType = 'fix';
        fixedWindowId = loc.fixed.id;
      } else if (body.fenster === 'eigen') {
        start = toMinutes(body.beginn);
        end = toMinutes(body.ende);
        if (Number.isNaN(start) || Number.isNaN(end) || end <= start) throw httpError(400, 'Bitte Beginn und Ende des Zeitfensters angeben.');
        const minutes = end - start;
        if (minutes < RULES.customMinMinutes || minutes > RULES.customMaxMinutes) {
          throw httpError(400, `Ein eigenes Zeitfenster dauert ${RULES.customMinMinutes} bis ${RULES.customMaxMinutes} Minuten.`);
        }
        if (start < toMinutes(RULES.customFrom) || end > toMinutes(RULES.customTo)) {
          throw httpError(400, `Eigene Zeitfenster zwischen ${RULES.customFrom} und ${RULES.customTo} Uhr.`);
        }
        const clash = locations.find((l) => l.fixed && overlaps(start, end, toMinutes(l.fixed.beginn), toMinutes(l.fixed.ende)));
        if (clash) throw httpError(409, `Überschneidet sich mit dem fixen Zeitfenster ${clash.name} (${clash.fixed.beginn}–${clash.fixed.ende}).`);
        windowType = 'eigen';
        surcharge = customPrice(minutes);
      } else {
        throw httpError(400, 'Bitte ein Zeitfenster wählen.');
      }
      if (tooLate(start)) throw httpError(400, `Bestellschluss ist ${RULES.leadMinutes} Minuten vor Lieferbeginn.`);
    }
    const total = Math.round((itemsTotal + surcharge) * 100) / 100;

    // --- write everything in one serializable transaction
    const tx = new sql.Transaction(p);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    let orderId;
    try {
      // custom window: re-check collisions under lock, then reserve
      let windowId = fixedWindowId;
      if (windowType === 'eigen') {
        const taken = await takenCustomWindows(() => new sql.Request(tx), dateString, true);
        const hit = taken.find((t) => overlaps(start, end, toMinutes(t.beginn), toMinutes(t.ende)));
        if (hit) throw httpError(409, `Das Zeitfenster ${hit.beginn}–${hit.ende} ist an diesem Tag schon vergeben. Bitte eine andere Zeit wählen.`);
        windowId = await insertRow(tx, s, 'Zeitfenster', 'ZeitfensterID', [
          { col: 'LieferortID', value: loc.id, type: sql.Int },
          { col: 'Typ', value: 'eigen', type: sql.NVarChar(10) },
          { col: 'Datum', value: new Date(dateString + 'T00:00:00Z'), type: sql.Date },
          { col: 'Beginn', value: timeParam(start), type: sql.Time(0) },
          { col: 'Ende', value: timeParam(end), type: sql.Time(0) },
          { col: 'Aufpreis', value: surcharge, type: sql.Decimal(8, 2) },
        ]);
      }

      // customer: logged-in account (details are saved back), else reuse by e-mail, else create
      let customerId = null;
      if (accountId) {
        customerId = accountId;
        await saveCustomer(new sql.Request(tx), s, accountId, { vorname, nachname, email, telefon });
      } else {
        const found = await new sql.Request(tx)
          .input('email', sql.NVarChar(120), email)
          .query(`SELECT TOP 1 ${q(s.customerId)} AS id FROM dbo.Kunde WHERE LOWER(${q(s.email)}) = @email ORDER BY ${q(s.customerId)}`);
        customerId = found.recordset[0] && found.recordset[0].id;
      }
      if (!customerId) {
        const values = [
          { col: 'Vorname', value: vorname, type: sql.NVarChar(50) },
          { col: 'Nachname', value: nachname, type: sql.NVarChar(50) },
          { col: s.email, value: email, type: sql.NVarChar(120) },
        ];
        if (s.phone && telefon) values.push({ col: s.phone, value: telefon, type: sql.NVarChar(30) });
        customerId = await insertRow(tx, s, 'Kunde', s.customerId, values);
      }

      const orderValues = [
        { col: s.orderCustomer, value: customerId, type: sql.Int },
        { col: 'Status', value: 'offen', type: sql.NVarChar(20) },
        { col: 'LieferortID', value: loc.id, type: sql.Int },
        { col: 'Lieferdatum', value: new Date(dateString + 'T00:00:00Z'), type: sql.Date },
        { col: 'Zeitfensteraufpreis', value: surcharge, type: sql.Decimal(8, 2) },
        { col: 'Gesamtbetrag', value: total, type: sql.Decimal(10, 2) },
      ];
      if (windowId) orderValues.push({ col: 'ZeitfensterID', value: windowId, type: sql.Int });
      if (pickupMinutes !== null) orderValues.push({ col: 'Abholzeit', value: timeParam(pickupMinutes), type: sql.Time(0) });
      if (s.payment) orderValues.push({ col: 'Zahlungsart', value: zahlung, type: sql.NVarChar(20) });
      if (bemerkung) orderValues.push({ col: 'Bemerkung', value: bemerkung, type: sql.NVarChar(200) });
      if (s.orderDate) orderValues.push({ col: s.orderDate, value: new Date(), type: sql.DateTime2 });
      orderId = await insertRow(tx, s, 'Bestellung', s.orderId, orderValues);

      for (const l of lines) {
        const values = [
          { col: s.posOrder, value: orderId, type: sql.Int },
          { col: s.posProduct, value: l.id, type: sql.Int },
          { col: s.quantity, value: l.qty, type: sql.Int },
        ];
        if (s.unitPrice) values.push({ col: 'Einzelpreis', value: l.price, type: sql.Decimal(8, 2) });
        const req2 = new sql.Request(tx);
        const all = values.concat(placeholders(s, 'Bestellposition', values.map((v) => v.col)));
        all.forEach((v, i) => req2.input(`p${i}`, v.type, v.value));
        await req2.query(`INSERT INTO dbo.Bestellposition (${all.map((v) => q(v.col)).join(', ')}) VALUES (${all.map((_, i) => '@p' + i).join(', ')})`);
      }
      await tx.commit();
    } catch (err) {
      try { await tx.rollback(); } catch (e) { /* already rolled back */ }
      throw err;
    }

    orderLog.get(ipKey).push(Date.now());
    orderLog.get(customerKey).push(Date.now());
    audit.write('shop_order', { ip: req.ip, order: orderId, total, ort: loc.name, datum: dateString, fenster: windowType || 'abholung', zahlung });

    res.json({
      ok: true,
      orderId,
      total,
      itemsTotal: Math.round(itemsTotal * 100) / 100,
      surcharge,
      lines,
      location: loc.name,
      art: loc.art,
      datum: dateString,
      uhrzeit: pickupMinutes !== null ? fromMinutes(pickupMinutes) : `${fromMinutes(start)}–${fromMinutes(end)}`,
      fenster: windowType,
      zahlung,
    });
  }));

  registerAccounts(app, { pool, schema, wrap, audit, sameOrigin });
  if (api) registerOrderAdmin(api, { pool, schema, wrap, audit, config });
}

// ---------------------------------------------------------------- customer accounts
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 8;

function readContact(c) {
  const vorname = String((c || {}).vorname || '').trim();
  const nachname = String((c || {}).nachname || '').trim();
  const email = String((c || {}).email || '').trim().toLowerCase();
  const telefon = String((c || {}).telefon || '').trim();
  if (!vorname || !nachname) throw httpError(400, 'Bitte Vor- und Nachnamen angeben.');
  if (vorname.length > 50 || nachname.length > 50) throw httpError(400, 'Name ist zu lang (max. 50 Zeichen).');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 120) throw httpError(400, 'Bitte eine gültige E-Mail-Adresse angeben.');
  if (telefon && !/^[+0-9 ()/-]{5,30}$/.test(telefon)) throw httpError(400, 'Telefonnummer ist ungültig.');
  return { vorname, nachname, email, telefon };
}

async function saveCustomer(req, s, id, c) {
  req.input('id', sql.Int, id)
    .input('vn', sql.NVarChar(50), c.vorname)
    .input('nn', sql.NVarChar(50), c.nachname)
    .input('em', sql.NVarChar(120), c.email);
  let set = `Vorname = @vn, Nachname = @nn, ${q(s.email)} = @em`;
  if (s.phone) { req.input('tel', sql.NVarChar(30), c.telefon || null); set += `, ${q(s.phone)} = @tel`; }
  await req.query(`UPDATE dbo.Kunde SET ${set} WHERE ${q(s.customerId)} = @id`);
}

async function loadAccount(p, s, id) {
  const r = await p.request().input('id', sql.Int, id).query(`
    SELECT Benutzername AS benutzername, Vorname AS vorname, Nachname AS nachname, ${q(s.email)} AS email,
           ${s.phone ? q(s.phone) : 'NULL'} AS telefon
    FROM dbo.Kunde WHERE ${q(s.customerId)} = @id AND Benutzername IS NOT NULL`);
  return r.recordset[0] || null;
}

function registerAccounts(app, { pool, schema, wrap, audit, sameOrigin }) {
  const fails = new Map();
  const failed = (key) => {
    const now = Date.now();
    const list = (fails.get(key) || []).filter((t) => now - t < LOGIN_WINDOW_MS);
    fails.set(key, list);
    return list;
  };
  const ready = async () => {
    const s = await schema();
    if (!s.accounts) throw httpError(503, 'Kundenkonten sind noch nicht eingerichtet. Bitte "npm run setup-shop" ausführen.');
    return s;
  };
  // new session id on login (no session fixation, admin login in the same browser ends)
  const signIn = (req, id, remember) => new Promise((resolve, reject) => {
    req.session.regenerate((err) => {
      if (err) return reject(err);
      req.session.kunde = id;
      if (remember) req.session.cookie.maxAge = REMEMBER_MS;
      resolve();
    });
  });
  const checkUsername = (u) => {
    if (!/^[A-Za-z0-9._-]{3,30}$/.test(u)) throw httpError(400, 'Benutzername: 3 bis 30 Zeichen, nur Buchstaben, Zahlen, Punkt, Minus, Unterstrich.');
  };

  app.get('/shop/api/me', wrap(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const s = await schema();
    if (!s.accounts || !req.session.kunde) return res.json({ kunde: null });
    const k = await loadAccount(await pool(), s, req.session.kunde);
    if (!k) delete req.session.kunde;
    res.json({ kunde: k });
  }));

  app.post('/shop/api/register', sameOrigin, wrap(async (req, res) => {
    const s = await ready();
    const body = req.body || {};
    const benutzername = String(body.benutzername || '').trim();
    const passwort = String(body.passwort || '');
    checkUsername(benutzername);
    if (passwort.length < 8 || passwort.length > 200) throw httpError(400, 'Passwort: mindestens 8 Zeichen.');
    const c = readContact(body);
    if (failed('reg:' + req.ip).length >= 10) throw httpError(429, 'Zu viele Versuche. Bitte später erneut versuchen.');
    fails.get('reg:' + req.ip).push(Date.now());

    const p = await pool();
    const tx = new sql.Transaction(p);
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    let id;
    try {
      const dupUser = await new sql.Request(tx).input('u', sql.NVarChar(40), benutzername)
        .query('SELECT 1 AS x FROM dbo.Kunde WITH (UPDLOCK, HOLDLOCK) WHERE LOWER(Benutzername) = LOWER(@u)');
      if (dupUser.recordset.length) throw httpError(409, 'Dieser Benutzername ist schon vergeben.');
      const byMail = await new sql.Request(tx).input('em', sql.NVarChar(120), c.email)
        .query(`SELECT TOP 1 ${q(s.customerId)} AS id, Benutzername FROM dbo.Kunde WITH (UPDLOCK, HOLDLOCK)
                WHERE LOWER(${q(s.email)}) = @em ORDER BY CASE WHEN Benutzername IS NULL THEN 1 ELSE 0 END, ${q(s.customerId)}`);
      const hit = byMail.recordset[0];
      if (hit && hit.Benutzername) throw httpError(409, 'Für diese E-Mail gibt es schon ein Konto. Bitte anmelden.');
      if (hit) {
        id = hit.id; // bisheriger Gast-Kunde: Daten überschreiben, Konto anhängen
        await saveCustomer(new sql.Request(tx), s, id, c);
      } else {
        const values = [
          { col: 'Vorname', value: c.vorname, type: sql.NVarChar(50) },
          { col: 'Nachname', value: c.nachname, type: sql.NVarChar(50) },
          { col: s.email, value: c.email, type: sql.NVarChar(120) },
        ];
        if (s.phone && c.telefon) values.push({ col: s.phone, value: c.telefon, type: sql.NVarChar(30) });
        id = await insertRow(tx, s, 'Kunde', s.customerId, values);
      }
      await new sql.Request(tx).input('id', sql.Int, id).input('u', sql.NVarChar(40), benutzername)
        .input('h', sql.NVarChar(200), hashPassword(passwort))
        .query(`UPDATE dbo.Kunde SET Benutzername = @u, PasswortHash = @h WHERE ${q(s.customerId)} = @id`);
      await tx.commit();
    } catch (err) {
      try { await tx.rollback(); } catch (e) { /* already rolled back */ }
      throw err;
    }
    await signIn(req, id, true);
    audit.write('shop_register', { ip: req.ip, kunde: id, user: benutzername });
    res.json({ kunde: await loadAccount(p, s, id) });
  }));

  app.post('/shop/api/login', sameOrigin, wrap(async (req, res) => {
    const s = await ready();
    const body = req.body || {};
    const benutzername = String(body.benutzername || '').trim().slice(0, 40);
    const passwort = String(body.passwort || '');
    const keys = ['ip:' + req.ip, 'user:' + benutzername.toLowerCase()];
    if (keys.some((k) => failed(k).length >= LOGIN_MAX_FAILS)) {
      audit.write('shop_login_locked', { ip: req.ip, user: benutzername });
      throw httpError(429, 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.');
    }
    const p = await pool();
    const r = await p.request().input('u', sql.NVarChar(40), benutzername)
      .query(`SELECT ${q(s.customerId)} AS id, PasswortHash FROM dbo.Kunde WHERE LOWER(Benutzername) = LOWER(@u)`);
    const row = r.recordset[0];
    const ok = verifyPassword(passwort, row && isHashed(row.PasswortHash) ? row.PasswortHash : DUMMY_HASH) && !!row;
    if (!ok) {
      keys.forEach((k) => fails.get(k).push(Date.now()));
      audit.write('shop_login_failed', { ip: req.ip, user: benutzername });
      throw httpError(401, 'Benutzername oder Passwort falsch.');
    }
    keys.forEach((k) => fails.delete(k));
    await signIn(req, row.id, body.merken !== false);
    audit.write('shop_login', { ip: req.ip, kunde: row.id, user: benutzername });
    res.json({ kunde: await loadAccount(p, s, row.id) });
  }));

  app.post('/shop/api/logout', sameOrigin, wrap(async (req, res) => {
    if (req.session.user) { delete req.session.kunde; return res.json({ ok: true }); } // Admin bleibt angemeldet
    req.session.regenerate(() => res.json({ ok: true }));
  }));

  app.post('/shop/api/me', sameOrigin, wrap(async (req, res) => {
    const s = await ready();
    if (!req.session.kunde) throw httpError(401, 'Bitte zuerst anmelden.');
    const c = readContact(req.body);
    const p = await pool();
    await saveCustomer(p.request(), s, req.session.kunde, c);
    res.json({ kunde: await loadAccount(p, s, req.session.kunde) });
  }));
}

// ---------------------------------------------------------------- admin: Aufträge
const ORDER_STATES = ['offen', 'abgeschlossen'];

function registerOrderAdmin(api, { pool, schema, wrap, audit, config }) {
  // Dashboard: Umsatz und Kennzahlen der Shop-Bestellungen
  api.get('/dashboard', wrap(async (req, res) => {
    const s = await schema();
    const days = [7, 14, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 14;
    const p = await pool();
    const dateCol = s.orderDate ? `b.${q(s.orderDate)}` : 'CAST(b.Lieferdatum AS datetime2)';
    const shop = 'b.LieferortID IS NOT NULL';
    const r = await p.request().input('days', sql.Int, days).query(`
      DECLARE @heute date = CAST(SYSDATETIME() AS date);
      DECLARE @von date = DATEADD(day, 1 - @days, @heute);
      -- 1 Kennzahlen
      SELECT COUNT(*) AS bestellungen,
             ISNULL(SUM(b.Gesamtbetrag), 0) AS umsatz,
             ISNULL(SUM(CASE WHEN CAST(${dateCol} AS date) = @heute THEN b.Gesamtbetrag END), 0) AS umsatzHeute,
             ISNULL(SUM(CASE WHEN CAST(${dateCol} AS date) >= @von THEN b.Gesamtbetrag END), 0) AS umsatzZeitraum,
             SUM(CASE WHEN CAST(${dateCol} AS date) >= @von THEN 1 ELSE 0 END) AS bestellungenZeitraum,
             SUM(CASE WHEN ISNULL(b.Status, N'offen') <> N'abgeschlossen' THEN 1 ELSE 0 END) AS offen,
             SUM(CASE WHEN b.Status = N'abgeschlossen' THEN 1 ELSE 0 END) AS abgeschlossen,
             ISNULL(SUM(b.Zeitfensteraufpreis), 0) AS aufpreise,
             COUNT(DISTINCT b.${q(s.orderCustomer)}) AS kunden
      FROM dbo.Bestellung b WHERE ${shop};
      -- 2 Umsatz pro Tag
      SELECT CAST(${dateCol} AS date) AS tag, SUM(b.Gesamtbetrag) AS umsatz, COUNT(*) AS n
      FROM dbo.Bestellung b WHERE ${shop} AND CAST(${dateCol} AS date) >= @von
      GROUP BY CAST(${dateCol} AS date);
      -- 3 Top-Produkte
      SELECT TOP 6 pr.${q(s.productName)} AS name, SUM(bp.${q(s.quantity)}) AS menge,
             SUM(bp.${q(s.quantity)} * ${s.unitPrice ? 'ISNULL(bp.Einzelpreis, pr.' + q(s.productPrice) + ')' : 'pr.' + q(s.productPrice)}) AS umsatz
      FROM dbo.Bestellposition bp
      JOIN dbo.Bestellung b ON b.${q(s.orderId)} = bp.${q(s.posOrder)}
      JOIN dbo.Produkt pr ON pr.${q(s.productId)} = bp.${q(s.posProduct)}
      WHERE ${shop}
      GROUP BY pr.${q(s.productName)} ORDER BY menge DESC, umsatz DESC;
      -- 4 Umsatz nach Lieferort
      SELECT l.Name AS ort, SUM(b.Gesamtbetrag) AS umsatz, COUNT(*) AS n
      FROM dbo.Bestellung b JOIN dbo.Lieferort l ON l.LieferortID = b.LieferortID
      GROUP BY l.Name, l.Sortierung ORDER BY umsatz DESC;
      -- 5 Zahlungsart
      ${s.payment ? `SELECT ISNULL(b.Zahlungsart, N'Bar') AS art, SUM(b.Gesamtbetrag) AS umsatz, COUNT(*) AS n
      FROM dbo.Bestellung b WHERE ${shop} GROUP BY ISNULL(b.Zahlungsart, N'Bar');` : `SELECT N'Bar' AS art, SUM(b.Gesamtbetrag) AS umsatz, COUNT(*) AS n FROM dbo.Bestellung b WHERE ${shop};`}
      -- 6 Kundenkonten
      ${s.accounts ? 'SELECT COUNT(*) AS konten FROM dbo.Kunde WHERE Benutzername IS NOT NULL;' : 'SELECT 0 AS konten;'}`);
    const [k, perDay, top, orte, zahlung, konten] = r.recordsets;
    const num = (v) => Math.round(Number(v || 0) * 100) / 100;
    const byDay = new Map(perDay.map((x) => [localDateString(new Date(x.tag.getUTCFullYear(), x.tag.getUTCMonth(), x.tag.getUTCDate())), x]));
    const today = new Date();
    const series = [];
    for (let i = days - 1; i >= 0; i--) {
      const d = localDateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() - i));
      const x = byDay.get(d);
      series.push({ tag: d, umsatz: x ? num(x.umsatz) : 0, bestellungen: x ? x.n : 0 });
    }
    const kz = k[0];
    res.set('Cache-Control', 'no-store');
    res.json({
      db: config.defaultDatabase,
      days,
      kennzahlen: {
        umsatz: num(kz.umsatz), umsatzHeute: num(kz.umsatzHeute), umsatzZeitraum: num(kz.umsatzZeitraum),
        bestellungen: kz.bestellungen, bestellungenZeitraum: kz.bestellungenZeitraum, offen: kz.offen, abgeschlossen: kz.abgeschlossen,
        durchschnitt: kz.bestellungen ? num(kz.umsatz / kz.bestellungen) : 0, aufpreise: num(kz.aufpreise),
        kunden: kz.kunden, konten: konten[0].konten,
      },
      proTag: series,
      topProdukte: top.map((x) => ({ name: x.name, menge: x.menge, umsatz: num(x.umsatz) })),
      orte: orte.map((x) => ({ ort: x.ort, umsatz: num(x.umsatz), bestellungen: x.n })),
      zahlung: zahlung.filter((x) => x.n).map((x) => ({ art: x.art, umsatz: num(x.umsatz), bestellungen: x.n })),
    });
  }));

  // Offene Aufträge zuerst (nach Liefertermin), abgeschlossene darunter (neueste zuerst)
  api.get('/auftraege', wrap(async (req, res) => {
    await schema();
    const r = await (await pool()).request().query(`
      SELECT * FROM dbo.vShopBestellungen
      ORDER BY CASE WHEN Status = N'abgeschlossen' THEN 1 ELSE 0 END,
               CASE WHEN Status = N'abgeschlossen' THEN NULL ELSE Lieferdatum END,
               CASE WHEN Status = N'abgeschlossen' THEN NULL ELSE Uhrzeit END,
               CASE WHEN Status = N'abgeschlossen' THEN Lieferdatum END DESC,
               Nr DESC`);
    res.set('Cache-Control', 'no-store');
    res.json({ db: config.defaultDatabase, rows: r.recordset });
  }));

  api.post('/auftraege/:nr/status', wrap(async (req, res) => {
    const s = await schema();
    const nr = Number(req.params.nr);
    const status = String((req.body || {}).status || '');
    if (!Number.isInteger(nr) || nr < 1) throw httpError(400, 'Ungültige Bestellnummer.');
    if (!ORDER_STATES.includes(status)) throw httpError(400, 'Status muss "offen" oder "abgeschlossen" sein.');
    const r = await (await pool()).request()
      .input('s', sql.NVarChar(20), status)
      .input('nr', sql.Int, nr)
      .query(`UPDATE dbo.Bestellung SET Status = @s WHERE ${q(s.orderId)} = @nr`);
    if (!r.rowsAffected[0]) throw httpError(404, `Bestellung ${nr} nicht gefunden.`);
    audit.write('order_status', { user: req.session.user, ip: req.ip, order: nr, status });
    res.json({ ok: true, nr, status });
  }));
}

module.exports = { registerShop, RULES, customPrice, loadSchema, loadLocations, insertRow, q };
