'use strict';

// Demo-Bestellungen für das Dashboard (letzte 14 Tage), klar markiert und wieder löschbar.
// Start:   npm run demo-daten
// Löschen: npm run demo-daten -- --weg

require('dotenv').config();
const sql = require('mssql');
const { loadSchema, loadLocations, insertRow, q } = require('./lib/shop');

const MARK = 'DEMO';                 // steht in Bestellung.Bemerkung
const MAIL = '@demo.baeckerei.at';   // Demo-Kunden erkennt man an dieser E-Mail
const DAYS = 14;
const remove = process.argv.includes('--weg');

const rawInstance = (process.env.DB_INSTANCE || '').trim();
const instanceName = /^mssqlserver$/i.test(rawInstance) ? '' : rawInstance;
const NAMES = [['Lena', 'Huber'], ['Jonas', 'Gruber'], ['Mia', 'Wagner'], ['Paul', 'Bauer'], ['Anna', 'Müller'],
  ['Felix', 'Steiner'], ['Laura', 'Moser'], ['David', 'Hofer'], ['Sophie', 'Berger'], ['Lukas', 'Fuchs']];

let seed = 42; // fester Startwert: jedes Mal dieselben Demo-Daten
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const pick = (a) => a[Math.floor(rnd() * a.length)];

(async () => {
  const pool = await new sql.ConnectionPool({
    server: process.env.DB_SERVER || 'localhost',
    port: instanceName ? undefined : parseInt(process.env.DB_PORT, 10) || 1433,
    user: process.env.DB_USER, password: process.env.DB_PASSWORD, database: process.env.DB_DEFAULT_DATABASE,
    options: { instanceName: instanceName || undefined, encrypt: process.env.DB_ENCRYPT === 'true', trustServerCertificate: process.env.DB_TRUST_SERVER_CERTIFICATE !== 'false' },
  }).connect();
  const s = await loadSchema(pool);
  if (!s.tables.Bestellung.find((c) => c.col === 'Bemerkung')) throw new Error('Spalte Bestellung.Bemerkung fehlt. Bitte zuerst npm run setup-shop.');

  // alte Demo-Daten immer zuerst entfernen
  const tx = new sql.Transaction(pool);
  await tx.begin();
  try {
    const del = await new sql.Request(tx).input('m', sql.NVarChar(20), MARK).input('mail', sql.NVarChar(60), '%' + MAIL).query(`
      DELETE bp FROM dbo.Bestellposition bp JOIN dbo.Bestellung b ON b.${q(s.orderId)} = bp.${q(s.posOrder)} WHERE b.Bemerkung = @m;
      DELETE FROM dbo.Bestellung WHERE Bemerkung = @m;
      DELETE k FROM dbo.Kunde k WHERE k.${q(s.email)} LIKE @mail
        AND NOT EXISTS (SELECT 1 FROM dbo.Bestellung b WHERE b.${q(s.orderCustomer)} = k.${q(s.customerId)});
      SELECT @@ROWCOUNT AS n;`);
    if (remove) {
      await tx.commit();
      console.log('Demo-Bestellungen und Demo-Kunden gelöscht.');
      return pool.close();
    }

    const products = (await new sql.Request(tx).query(`SELECT ${q(s.productId)} AS id, ${q(s.productName)} AS name, CAST(${q(s.productPrice)} AS decimal(8,2)) AS price
      FROM dbo.Produkt WHERE ${q(s.productPrice)} IS NOT NULL`)).recordset;
    const locations = await loadLocations(pool);
    const delivery = locations.filter((l) => l.fixed);
    const pickup = locations.filter((l) => l.art === 'Abholung');
    if (!products.length || !delivery.length) throw new Error('Keine Produkte oder Lieferorte. Bitte zuerst npm run setup-shop.');
    const byName = (re) => products.filter((p) => re.test(p.name));
    const snacks = byName(/semmel|spitz|flesserl|stangerl|käsestange|weckerl/i);
    const drinks = byName(/cola|fanta|sprite|wasser/i);
    const breads = byName(/brot/i);

    const customers = [];
    for (const [vn, nn] of NAMES) {
      const values = [
        { col: 'Vorname', value: vn, type: sql.NVarChar(50) },
        { col: 'Nachname', value: nn, type: sql.NVarChar(50) },
        { col: s.email, value: `${vn}.${nn}`.toLowerCase().replace('ü', 'ue') + MAIL, type: sql.NVarChar(120) },
      ];
      customers.push(await insertRow(tx, s, 'Kunde', s.customerId, values));
    }

    let orders = 0, total = 0;
    const today = new Date();
    for (let back = DAYS - 1; back >= 0; back--) {
      const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
      const wd = day.getDay();
      if (wd === 0) continue; // Sonntag zu
      const count = wd === 6 ? 2 + Math.floor(rnd() * 3) : 5 + Math.floor(rnd() * 8);
      for (let i = 0; i < count; i++) {
        const isPickup = wd === 6 || (pickup.length && rnd() < 0.15);
        const loc = isPickup ? pickup[0] : pick(delivery);
        const lines = new Map();
        const add = (list, max) => { if (!list.length) return; const p = pick(list); lines.set(p.id, Math.min(max, (lines.get(p.id) || 0) + 1)); };
        add(snacks.length ? snacks : products, 3);
        if (rnd() < 0.7) add(drinks, 2);
        if (rnd() < 0.3) add(snacks, 3);
        if (isPickup && breads.length) add(breads, 1);
        let sum = 0;
        lines.forEach((qty, id) => { sum += qty * Number(products.find((p) => p.id === id).price); });
        sum = Math.round(sum * 100) / 100;
        const at = new Date(day.getTime() - 86400000 + (8 + Math.floor(rnd() * 12)) * 3600000); // am Vortag bestellt
        const done = back > 0;
        const values = [
          { col: s.orderCustomer, value: pick(customers), type: sql.Int },
          { col: 'Status', value: done ? 'abgeschlossen' : 'offen', type: sql.NVarChar(20) },
          { col: 'LieferortID', value: loc.id, type: sql.Int },
          { col: 'Lieferdatum', value: new Date(Date.UTC(day.getFullYear(), day.getMonth(), day.getDate())), type: sql.Date },
          { col: 'Zeitfensteraufpreis', value: 0, type: sql.Decimal(8, 2) },
          { col: 'Gesamtbetrag', value: sum, type: sql.Decimal(10, 2) },
          { col: 'Bemerkung', value: MARK, type: sql.NVarChar(200) },
        ];
        if (!isPickup && loc.fixed) values.push({ col: 'ZeitfensterID', value: loc.fixed.id, type: sql.Int });
        if (isPickup) values.push({ col: 'Abholzeit', value: new Date(Date.UTC(1970, 0, 1, 7 + Math.floor(rnd() * 10), 0)), type: sql.Time(0) });
        if (s.payment) values.push({ col: 'Zahlungsart', value: rnd() < 0.55 ? 'Bar' : 'Karte (Demo)', type: sql.NVarChar(20) });
        if (s.orderDate) values.push({ col: s.orderDate, value: at, type: sql.DateTime2 });
        const orderId = await insertRow(tx, s, 'Bestellung', s.orderId, values);
        for (const [id, qty] of lines) {
          const r = new sql.Request(tx)
            .input('o', sql.Int, orderId).input('p', sql.Int, id).input('m', sql.Int, qty);
          const cols = [q(s.posOrder), q(s.posProduct), q(s.quantity)], vals = ['@o', '@p', '@m'];
          if (s.unitPrice) { r.input('e', sql.Decimal(8, 2), products.find((p) => p.id === id).price); cols.push('Einzelpreis'); vals.push('@e'); }
          await r.query(`INSERT INTO dbo.Bestellposition (${cols.join(', ')}) VALUES (${vals.join(', ')})`);
        }
        orders++; total += sum;
      }
    }
    await tx.commit();
    console.log(`${orders} Demo-Bestellungen (${total.toFixed(2).replace('.', ',')} €) von ${customers.length} Demo-Kunden angelegt.`);
    console.log('Markiert mit Bemerkung "DEMO". Löschen: npm run demo-daten -- --weg');
  } catch (err) {
    try { await tx.rollback(); } catch (e) { /* schon zurückgerollt */ }
    throw err;
  }
  await pool.close();
})().catch((err) => {
  console.error('FEHLER:', err.message);
  process.exit(1);
});
