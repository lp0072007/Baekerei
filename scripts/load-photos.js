'use strict';

// Lädt die Produktfotos (Pexels, freie Lizenz) nach public/img/shop.
// Zuschnitt einheitlich 4:3 direkt über den Pexels-Bildserver, Farbton gleicht der Shop per CSS an.
// Start: npm run fotos            (nur fehlende Fotos)
//        npm run fotos -- --neu   (alle neu laden)

const fs = require('fs');
const path = require('path');

const LIST = path.join(__dirname, 'fotos.json');
const OUT = path.join(__dirname, '..', 'public', 'img', 'shop');
const force = process.argv.includes('--neu');

const sizeFor = (key) => (key === 'hero' ? { w: 1400, h: 1050 } : { w: 800, h: 600 });

async function get(url) {
  const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Schulprojekt Baeckerei)' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res;
}

// 1. Standard-Adresse; 2. Bildadresse aus der Fotoseite (og:image)
async function download(id, { w, h }) {
  const params = `auto=compress&cs=tinysrgb&w=${w}&h=${h}&fit=crop`;
  try {
    const res = await get(`https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?${params}`);
    return Buffer.from(await res.arrayBuffer());
  } catch (first) {
    const page = await (await get(`https://www.pexels.com/photo/${id}/`)).text();
    const m = /<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i.exec(page);
    if (!m) throw first;
    const base = m[1].split('?')[0];
    const res = await get(`${base}?${params}`);
    return Buffer.from(await res.arrayBuffer());
  }
}

(async () => {
  const list = JSON.parse(fs.readFileSync(LIST, 'utf8'));
  fs.mkdirSync(OUT, { recursive: true });
  const credits = ['Fotos von Pexels (https://www.pexels.com/license/), frei nutzbar.', ''];
  let ok = 0, skipped = 0;
  const failed = [];

  for (const [key, entry] of Object.entries(list)) {
    if (key.startsWith('_') || !entry || !entry.pexels) continue;
    const file = path.join(OUT, `${key}.jpg`);
    credits.push(`${key}.jpg  ←  https://www.pexels.com/photo/${entry.pexels}/  (${entry.titel || ''})`);
    if (!force && fs.existsSync(file)) { skipped++; continue; }
    process.stdout.write(`  ${key.padEnd(15)} `);
    try {
      const buf = await download(entry.pexels, sizeFor(key));
      if (buf.length < 5000 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new Error('keine JPG-Datei erhalten');
      fs.writeFileSync(file, buf);
      ok++;
      console.log(`ok (${Math.round(buf.length / 1024)} KB)`);
    } catch (err) {
      failed.push(key);
      console.log(`FEHLER: ${err.message}`);
    }
  }

  fs.writeFileSync(path.join(OUT, 'QUELLEN.txt'), credits.join('\n') + '\n');
  console.log(`\n${ok} geladen, ${skipped} schon vorhanden, ${failed.length} Fehler.`);
  if (failed.length) {
    console.log(`Nicht geladen: ${failed.join(', ')}. Dort zeigt der Shop weiter die Zeichnung.`);
    console.log('Tipp: andere Pexels-Nummer in scripts/fotos.json eintragen und erneut starten.');
  }
  console.log('Shop neu laden (Strg+F5), die Fotos erscheinen sofort.');
})().catch((err) => {
  console.error('FEHLER:', err.message);
  process.exit(1);
});
