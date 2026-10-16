(function () {
  'use strict';

  // ======================================================================
  // Helpers
  // ======================================================================
  var $ = function (id) { return document.getElementById(id); };
  var SVGNS = 'http://www.w3.org/2000/svg';
  var eur = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
  var WEEKDAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
  var WEEKDAYS_LONG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
  var CAR_NOTE = 'Unser Lieferauto steht im Zeitfenster vor der Schule. Bitte zum Auto kommen und die Bestellung dort abholen.';
  function carNote(zahlung) {
    var text = CAR_NOTE + (zahlung === 'bar' ? ' Bezahlt wird bar beim Auto.' : zahlung === 'karte' ? ' Bezahlt ist schon per Karte.' : '');
    return h('div', { class: 'msg info' }, icon('truck', 'icon-sm'), h('span', { text: text }));
  }

  function h(tag, props) {
    var node = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'text') node.textContent = v;
      else if (k === 'style') node.style.cssText = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else if (k in node && typeof v !== 'string') node[k] = v;
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(node, arguments[i]);
    return node;
  }
  function add(node, c) {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) return c.forEach(function (x) { add(node, x); });
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  function icon(name, cls) {
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', cls || 'icon');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVGNS, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function api(path, body) {
    var init = { credentials: 'same-origin', headers: {} };
    if (body) { init.method = 'POST'; init.headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
    return fetch('/shop/api' + path, init).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (!r.ok) { var e = new Error(d.error || 'Fehler ' + r.status); e.status = r.status; throw e; }
        return d;
      });
    });
  }
  function toMin(s) { var p = String(s).split(':'); return Number(p[0]) * 60 + Number(p[1]); }
  function fromMin(n) { return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); }
  function parseDay(s) { var p = s.split('-').map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function dayString(d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function niceDate(s) { var d = parseDay(s); return WEEKDAYS_LONG[d.getDay()] + ', ' + d.getDate() + '.' + (d.getMonth() + 1) + '.'; }
  function overlaps(a1, a2, b1, b2) { return a1 < b2 && a2 > b1; }
  function store(k, v) { try { localStorage.setItem('baeckerei.' + k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function load(k) { try { return JSON.parse(localStorage.getItem('baeckerei.' + k)); } catch (e) { return null; } }
  function toast(text) {
    var t = $('toast'); t.textContent = text; t.hidden = false;
    clearTimeout(toast.timer); toast.timer = setTimeout(function () { t.hidden = true; }, 2200);
  }

  // ======================================================================
  // Product illustrations (drawn, no photos needed)
  // ======================================================================
  var ART = {
    roll: '<ellipse cx="60" cy="96" rx="44" ry="7" fill="#000" opacity=".08"/><circle cx="60" cy="58" r="38" fill="#d9883f"/><circle cx="60" cy="58" r="30" fill="#e8a65c"/><path d="M60 30v56M36 44l48 28M36 72l48-28" stroke="#b5642a" stroke-width="4" stroke-linecap="round"/>',
    long: '<ellipse cx="60" cy="96" rx="48" ry="7" fill="#000" opacity=".08"/><path d="M14 66c0-16 20-30 46-30s46 14 46 30-20 22-46 22-46-6-46-22z" fill="#c9773a"/><path d="M32 52l10 22M52 46l10 26M72 46l10 26M92 52l-4 16" stroke="#8a4520" stroke-width="4" stroke-linecap="round"/>',
    cheese: '<ellipse cx="60" cy="96" rx="48" ry="7" fill="#000" opacity=".08"/><rect x="12" y="44" width="96" height="34" rx="17" fill="#d9883f"/><path d="M20 50c10 6 18-4 28 2s16-6 26 0 16-4 26 2v8c-10 4-18-4-28 0s-18-4-26 0-18-4-26 0z" fill="#f4cf6b"/><circle cx="34" cy="64" r="3" fill="#f4cf6b"/><circle cx="74" cy="68" r="3" fill="#f4cf6b"/>',
    braid: '<ellipse cx="60" cy="96" rx="46" ry="7" fill="#000" opacity=".08"/><ellipse cx="38" cy="62" rx="22" ry="20" fill="#d9883f"/><ellipse cx="60" cy="56" rx="22" ry="22" fill="#e8a65c"/><ellipse cx="82" cy="62" rx="22" ry="20" fill="#d9883f"/><g fill="#3b2a20"><circle cx="54" cy="50" r="1.6"/><circle cx="62" cy="58" r="1.6"/><circle cx="66" cy="48" r="1.6"/><circle cx="40" cy="60" r="1.6"/><circle cx="84" cy="60" r="1.6"/><circle cx="58" cy="66" r="1.6"/></g>',
    bread: '<ellipse cx="60" cy="98" rx="50" ry="7" fill="#000" opacity=".08"/><path d="M10 78c0-30 22-50 50-50s50 20 50 50c0 8-6 14-14 14H24c-8 0-14-6-14-14z" fill="#a85d2c"/><path d="M18 76c0-24 18-40 42-40s42 16 42 40" fill="none" stroke="#c9773a" stroke-width="4" opacity=".8"/><path d="M34 50c6 10 6 26 0 38M56 42c6 14 6 34 0 48M78 46c-6 12-6 30 0 42" stroke="#6e3517" stroke-width="5" fill="none" stroke-linecap="round"/>',
    sandwich: '<ellipse cx="60" cy="98" rx="46" ry="7" fill="#000" opacity=".08"/><path d="M18 62c0-22 18-36 42-36s42 14 42 36z" fill="#e8a65c"/><path d="M14 64c8-6 14 4 22-2s14 4 22-2 14 4 22-2 14 4 26-2v6H14z" fill="#7cb342"/><rect x="16" y="66" width="88" height="8" rx="3" fill="#e57373"/><rect x="16" y="73" width="88" height="6" rx="3" fill="#f4cf6b"/><path d="M18 80h84c0 8-18 12-42 12s-42-4-42-12z" fill="#d9883f"/><g fill="#fff3d6"><circle cx="44" cy="40" r="2"/><circle cx="60" cy="36" r="2"/><circle cx="76" cy="42" r="2"/></g>',
    bottle: function (c1, c2) {
      return '<ellipse cx="60" cy="102" rx="22" ry="5" fill="#000" opacity=".1"/><path d="M52 10h16v12c0 4 10 8 10 18v54c0 4-4 8-8 8H50c-4 0-8-4-8-8V40c0-10 10-14 10-18z" fill="' + c1 + '"/><rect x="51" y="6" width="18" height="8" rx="2" fill="#333"/><rect x="42" y="50" width="36" height="26" fill="' + c2 + '"/><path d="M48 18v80" stroke="#fff" stroke-width="3" opacity=".25" stroke-linecap="round"/>';
    },
  };

  function art(p) {
    var n = (p.name || '').toLowerCase();
    var cat = (p.category || '').toLowerCase();
    var zero = /zero|light/.test(n);
    var bg = '#fbe8cf', body;
    if (/cola/.test(n)) { body = ART.bottle(zero ? '#2b2b2b' : '#b3121b', zero ? '#c8102e' : '#f5f5f5'); bg = zero ? '#ececec' : '#fde2e2'; }
    else if (/fanta/.test(n)) { body = ART.bottle(zero ? '#c45a00' : '#f77f00', zero ? '#222' : '#1f5fae'); bg = '#ffe8cc'; }
    else if (/sprite/.test(n)) { body = ART.bottle(zero ? '#1d6b3a' : '#2a9d4b', zero ? '#222' : '#f2d53c'); bg = '#e2f4e5'; }
    else if (/wasser|mineral/.test(n)) { body = ART.bottle('#7cc4ef', '#1d6fa5'); bg = '#e3f2fb'; }
    else if (/eistee|tee|saft|getränk/.test(n) || cat === 'getränke') { body = ART.bottle('#e0a33a', '#7a3e1d'); bg = '#fff1d6'; }
    else if (/belegt|semmel|weckerl|sandwich/.test(n) && (cat === 'belegtes' || /schinken|wurst|käse-|leberkäs|veggie|thunfisch/.test(n))) { body = ART.sandwich; bg = '#eef6e4'; }
    else if (/käsestange/.test(n)) { body = ART.cheese; bg = '#fff3cf'; }
    else if (/brot/.test(n) || cat === 'brot') { body = ART.bread; bg = '#f6e3cf'; }
    else if (/mohn|flesserl|zopf|striezel/.test(n)) { body = ART.braid; }
    else if (/spitz|stangerl|stange|baguette|brezel/.test(n)) { body = ART.long; }
    else { body = ART.roll; }
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('viewBox', '0 0 120 110');
    svg.setAttribute('aria-hidden', 'true');
    svg.innerHTML = body; // static, trusted markup only
    return { bg: bg, svg: svg };
  }

  // ======================================================================
  // State
  // ======================================================================
  var CATEGORY_ORDER = ['Gebäck', 'Brot', 'Belegtes', 'Getränke'];
  var state = {
    catalog: null,
    filter: 'Alle',
    cart: new Map(Object.entries(load('cart') || {}).map(function (e) { return [Number(e[0]), e[1]]; })),
    step: 'cart',
    order: load('order') || { lieferortId: null, datum: null, fenster: 'fix', beginn: null, dauer: 20, abholzeit: null, zahlung: 'bar', customer: {} },
    taken: {},
    done: null,
    kunde: null,          // angemeldetes Kundenkonto
    accountMode: 'login', // login | register
    returnStep: null,     // zurück zu diesem Schritt nach Anmeldung
  };
  state.order.verbindlich = false;

  // ---------- Produktfotos (npm run fotos legt sie in /static/img/shop ab)
  var PHOTO_RULES = [
    [/cola.*(zero|light)/, ['cola-zero', 'cola']],
    [/cola/, ['cola']],
    [/fanta.*zero/, ['fanta-zero', 'fanta']],
    [/fanta/, ['fanta']],
    [/sprite.*zero/, ['sprite-zero', 'sprite']],
    [/sprite/, ['sprite']],
    [/wasser|mineral/, ['wasser']],
    [/schinken/, ['schinken-kaese']],
    [/extrawurst|wurst/, ['extrawurst']],
    [/leberk/, ['leberkaese']],
    [/veggie|vegan|gemüse/, ['veggie']],
    [/käsestange|kaesestange/, ['kaesestange']],
    [/vollkorn/, ['vollkornbrot', 'bauernbrot']],
    [/brot/, ['bauernbrot']],
    [/mohn|flesserl/, ['mohnflesserl']],
    [/kornspitz|spitz/, ['kornspitz']],
    [/salz|stangerl|brezel/, ['salzstangerl']],
    [/semmel|weckerl|brötchen/, ['semmel']],
  ];
  var CATEGORY_PHOTO = { 'gebäck': 'semmel', 'brot': 'bauernbrot', 'belegtes': 'schinken-kaese' };
  function photoUrl(key) { return '/static/img/shop/' + key + '.jpg'; }
  function hasPhoto(key) { return !!(state.catalog && state.catalog.photos && state.catalog.photos.indexOf(key) !== -1); }
  function photoFor(p) {
    var n = (p.name || '').toLowerCase();
    for (var i = 0; i < PHOTO_RULES.length; i++) {
      if (PHOTO_RULES[i][0].test(n)) {
        var hit = PHOTO_RULES[i][1].find(hasPhoto);
        if (hit) return photoUrl(hit);
        break;
      }
    }
    var cat = CATEGORY_PHOTO[(p.category || '').toLowerCase()];
    return cat && hasPhoto(cat) ? photoUrl(cat) : null;
  }
  // Bildfläche: Foto, sonst (oder wenn das Foto fehlt) die Zeichnung
  function productVisual(p, cls) {
    var a = art(p);
    var url = photoFor(p);
    if (!url) return h('div', { class: cls, style: 'background:' + a.bg }, a.svg);
    var box = h('div', { class: cls + ' photo' });
    var img = h('img', { src: url, alt: p.name, loading: 'lazy', decoding: 'async' });
    img.addEventListener('error', function () { box.className = cls; box.style.background = a.bg; clear(box).appendChild(a.svg); });
    box.appendChild(img);
    return box;
  }
  function renderHeroPhoto() {
    if (!hasPhoto('hero')) return;
    var holder = document.querySelector('.hero-art');
    var img = h('img', { src: photoUrl('hero'), alt: 'Frisches Brot und Gebäck in der Bäckerei', decoding: 'async' });
    img.addEventListener('error', function () { fig.remove(); plate.hidden = false; });
    var plate = holder.querySelector('.bread-plate');
    var fig = h('figure', { class: 'hero-photo' }, img, h('figcaption', {}, icon('clock', 'icon-sm'), 'Frisch aus dem Ofen ab 6:00'));
    plate.hidden = true;
    holder.appendChild(fig);
  }

  function productById(id) { return state.catalog.products.find(function (p) { return p.id === id; }); }
  function saveCart() {
    var o = {}; state.cart.forEach(function (v, k) { o[k] = v; });
    store('cart', o);
  }
  function saveOrder() { var o = Object.assign({}, state.order); delete o.verbindlich; store('order', o); }
  function cartCount() { var n = 0; state.cart.forEach(function (v) { n += v; }); return n; }
  function itemsTotal() {
    var t = 0;
    state.cart.forEach(function (q, id) { var p = productById(id); if (p) t += p.price * q; });
    return Math.round(t * 100) / 100;
  }
  function location() { return state.catalog.locations.find(function (l) { return l.id === state.order.lieferortId; }); }
  function surcharge() {
    var l = location();
    if (!l || l.art !== 'Lieferung' || state.order.fenster !== 'eigen') return 0;
    return Math.ceil(state.order.dauer / 10) * state.catalog.rules.pricePer10Min;
  }

  function setQty(id, q) {
    var max = state.catalog.rules.maxQuantity;
    q = Math.max(0, Math.min(max, q));
    if (q === 0) state.cart.delete(id); else state.cart.set(id, q);
    saveCart();
    renderProducts();
    renderCartBadge();
    if (!$('panel').hidden) renderPanel();
  }

  // ======================================================================
  // Page: delivery info, categories, products
  // ======================================================================
  function renderDelivery() {
    var box = clear($('deliveryInfo'));
    state.catalog.locations.forEach(function (l) {
      var pickup = l.art === 'Abholung';
      box.appendChild(h('div', { class: 'dcard' },
        h('div', { class: 'ico' }, icon(pickup ? 'store' : 'school')),
        h('div', {}, h('strong', { text: l.name }),
          h('span', { text: pickup ? 'Mo–Sa ' + state.catalog.rules.pickupFrom + '–' + state.catalog.rules.pickupTo + ' Uhr' : l.fixed ? 'Lieferung ' + l.fixed.beginn + '–' + l.fixed.ende + ' Uhr' : 'Lieferung nach Absprache' }))));
    });
  }

  function categories() {
    var cats = [];
    state.catalog.products.forEach(function (p) { var c = p.category || 'Weitere'; if (cats.indexOf(c) === -1) cats.push(c); });
    cats.sort(function (a, b) {
      var ia = CATEGORY_ORDER.indexOf(a), ib = CATEGORY_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b, 'de');
    });
    return cats;
  }

  function renderChips() {
    var box = clear($('categoryChips'));
    ['Alle'].concat(categories()).forEach(function (c) {
      box.appendChild(h('button', {
        class: 'chip' + (state.filter === c ? ' active' : ''), type: 'button', role: 'tab', 'aria-selected': String(state.filter === c), text: c,
        onclick: function () { state.filter = c; renderChips(); renderProducts(); },
      }));
    });
  }

  function stepper(id, q) {
    return h('div', { class: 'stepper' },
      h('button', { type: 'button', 'aria-label': 'Weniger', onclick: function () { setQty(id, q - 1); } }, icon('minus')),
      h('output', { text: String(q), 'aria-live': 'polite' }),
      h('button', { type: 'button', 'aria-label': 'Mehr', onclick: function () { setQty(id, q + 1); bump(); } }, icon('plus')));
  }

  function bump() { var b = $('cartBtn'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump'); }

  function renderProducts() {
    var box = clear($('products'));
    var cats = state.filter === 'Alle' ? categories() : [state.filter];
    var any = false;
    cats.forEach(function (c) {
      var list = state.catalog.products.filter(function (p) { return (p.category || 'Weitere') === c; });
      if (!list.length) return;
      any = true;
      if (state.filter === 'Alle') box.appendChild(h('h3', { class: 'cat-title', text: c }));
      list.forEach(function (p) {
        var q = state.cart.get(p.id) || 0;
        box.appendChild(h('article', { class: 'pcard' },
          productVisual(p, 'pimg'),
          h('div', { class: 'pbody' },
            h('div', { class: 'pname', text: p.name }),
            h('div', { class: 'pdesc', text: p.description || '' }),
            h('div', { class: 'prow' },
              h('span', { class: 'price', text: eur.format(p.price) }),
              q ? stepper(p.id, q) : h('button', { class: 'add', type: 'button', onclick: function () { setQty(p.id, 1); bump(); toast(p.name + ' im Warenkorb'); } }, icon('plus', 'icon-sm'), 'Hinzufügen')))));
      });
    });
    if (!any) box.appendChild(h('div', { class: 'empty', text: 'Keine Produkte in dieser Kategorie.' }));
  }

  function renderCartBadge() {
    var n = cartCount();
    $('cartCount').textContent = String(n);
    $('cartCount').hidden = !n;
    $('cartBar').hidden = !n || !$('panel').hidden;
    $('cartBarText').textContent = n + (n === 1 ? ' Artikel · ' : ' Artikel · ') + eur.format(itemsTotal());
  }

  // ======================================================================
  // Panel: cart -> delivery -> contact -> review -> done
  // ======================================================================
  var STEPS = [['cart', 'Warenkorb'], ['delivery', 'Lieferung'], ['contact', 'Kontakt'], ['review', 'Bestellen']];

  function openPanel(step) {
    state.step = step || 'cart';
    $('panel').hidden = false;
    $('scrim').hidden = false;
    document.body.style.overflow = 'hidden';
    renderPanel();
    renderCartBadge();
    setTimeout(function () { $('panelClose').focus(); }, 30);
  }
  function closePanel() {
    $('panel').hidden = true;
    $('scrim').hidden = true;
    document.body.style.overflow = '';
    if (state.step === 'done' || state.step === 'account') { state.step = 'cart'; state.done = null; }
    renderCartBadge();
  }
  $('cartBtn').addEventListener('click', function () { openPanel('cart'); });
  $('accountBtn').addEventListener('click', function () { state.returnStep = null; openPanel('account'); });
  $('cartBarBtn').addEventListener('click', function () { openPanel(cartCount() ? 'delivery' : 'cart'); });
  $('panelClose').addEventListener('click', closePanel);
  $('scrim').addEventListener('click', closePanel);
  $('panelBack').addEventListener('click', function () {
    if (state.step === 'account') { state.step = state.returnStep || 'cart'; state.returnStep = null; return renderPanel(); }
    var i = STEPS.findIndex(function (s) { return s[0] === state.step; });
    if (i > 0) { state.step = STEPS[i - 1][0]; renderPanel(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('panel').hidden) closePanel(); });

  function renderSteps() {
    var ol = clear($('steps'));
    if (state.step === 'done' || state.step === 'account') return;
    var idx = STEPS.findIndex(function (s) { return s[0] === state.step; });
    STEPS.forEach(function (s, i) {
      ol.appendChild(h('li', { class: i < idx ? 'done' : i === idx ? 'current' : '' }, i < idx ? icon('check', 'icon-sm') : null, s[1]));
    });
  }

  function summary(foot, extra) {
    var it = itemsTotal(), sc = surcharge();
    foot.appendChild(h('div', { class: 'sum-row' }, h('span', { text: 'Artikel' }), h('span', { text: eur.format(it) })));
    if (sc) foot.appendChild(h('div', { class: 'sum-row' }, h('span', { text: 'Eigenes Zeitfenster (' + state.order.dauer + ' Min)' }), h('span', { text: eur.format(sc) })));
    foot.appendChild(h('div', { class: 'sum-row total' }, h('span', { text: 'Gesamt' }), h('span', { text: eur.format(it + sc) })));
    if (extra) foot.appendChild(extra);
  }

  function renderPanel() {
    var body = clear($('panelBody'));
    var foot = clear($('panelFoot'));
    var titles = { cart: 'Warenkorb', delivery: 'Lieferung oder Abholung', contact: 'Deine Daten', review: 'Bestellung prüfen', done: 'Danke!',
      account: state.kunde ? 'Mein Konto' : state.accountMode === 'register' ? 'Konto erstellen' : 'Anmelden' };
    $('panelTitle').textContent = titles[state.step];
    $('panelBack').hidden = state.step === 'cart' || state.step === 'done' || (state.step === 'account' && !state.returnStep);
    foot.hidden = false;
    renderSteps();
    ({ cart: stepCart, delivery: stepDelivery, contact: stepContact, review: stepReview, done: stepDone, account: stepAccount })[state.step](body, foot);
    body.scrollTop = 0;
  }

  // ---------- Step 1: cart
  function stepCart(body, foot) {
    if (!state.cart.size) {
      body.appendChild(h('div', { class: 'empty-cart' }, icon('cart'), h('p', { text: 'Dein Warenkorb ist noch leer.' })));
      foot.appendChild(h('button', { class: 'btn btn-ghost btn-block', type: 'button', text: 'Zum Sortiment', onclick: closePanel }));
      return;
    }
    state.cart.forEach(function (q, id) {
      var p = productById(id);
      if (!p) return;
      body.appendChild(h('div', { class: 'line' },
        productVisual(p, 'thumb'),
        h('div', {}, h('strong', { text: p.name }), h('small', { text: q + ' × ' + eur.format(p.price) + ' = ' + eur.format(q * p.price) })),
        stepper(id, q)));
    });
    summary(foot, h('button', { class: 'btn btn-primary btn-block', type: 'button', text: 'Weiter zur Lieferung', onclick: function () { state.step = 'delivery'; renderPanel(); } }));
  }

  // ---------- Step 2: delivery / pickup
  function availableDays(loc) {
    var r = state.catalog.rules, out = [];
    var start = parseDay(state.catalog.today);
    for (var i = 0; i <= r.daysAhead; i++) {
      var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
      var allowed = loc.art === 'Abholung' ? r.pickupWeekdays : r.deliveryWeekdays;
      if (allowed.indexOf(d.getDay()) === -1) continue;
      var ds = dayString(d);
      if (i === 0 && !todayPossible(loc)) continue;
      out.push(ds);
    }
    return out;
  }
  function nowMin() { return toMin(state.catalog.now) + Math.floor((Date.now() - state.loadedAt) / 60000); }
  function earliestToday() { return nowMin() + state.catalog.rules.leadMinutes; }
  function todayPossible(loc) {
    var r = state.catalog.rules, e = earliestToday();
    if (loc.art === 'Abholung') return e <= toMin(r.pickupTo);
    return (loc.fixed && toMin(loc.fixed.beginn) >= e) || e + r.customMinMinutes <= toMin(r.customTo);
  }
  function isToday() { return state.order.datum === state.catalog.today; }

  function blockedFor(date) {
    var list = [];
    state.catalog.locations.forEach(function (l) { if (l.fixed) list.push({ from: toMin(l.fixed.beginn), to: toMin(l.fixed.ende), label: l.name + ' (fix)' }); });
    (state.taken[date] || []).forEach(function (t) { list.push({ from: toMin(t.beginn), to: toMin(t.ende), label: 'vergeben' }); });
    return list.sort(function (a, b) { return a.from - b.from; });
  }

  function fetchTaken(date) {
    return api('/availability?date=' + encodeURIComponent(date)).then(function (d) { state.taken[date] = d.taken; });
  }

  function option(name, checked, onPick, iconName, title, sub, tag, tagCost, disabled) {
    var input = h('input', { type: 'radio', name: name, checked: checked, disabled: disabled });
    var lbl = h('label', { class: 'opt' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') },
      input, h('div', { class: 'ico' }, icon(iconName)), h('div', {}, h('strong', { text: title }), sub ? h('span', { text: sub }) : null),
      tag ? h('span', { class: 'tag' + (tagCost ? ' cost' : ''), text: tag }) : null);
    input.addEventListener('change', function () { if (!disabled) onPick(); });
    return lbl;
  }

  function deliveryError() {
    var o = state.order, l = location(), r = state.catalog.rules;
    if (!l) return 'Bitte Lieferort oder Abholung wählen.';
    if (!o.datum || availableDays(l).indexOf(o.datum) === -1) return 'Bitte einen Tag wählen.';
    if (l.art === 'Abholung') {
      if (!o.abholzeit) return 'Bitte eine Abholzeit wählen.';
      if (isToday() && toMin(o.abholzeit) < earliestToday()) return 'Diese Abholzeit ist heute nicht mehr möglich.';
      return '';
    }
    if (o.fenster === 'fix') {
      if (!l.fixed) return 'Für diesen Ort gibt es kein fixes Zeitfenster.';
      if (isToday() && toMin(l.fixed.beginn) < earliestToday()) return 'Bestellschluss für das fixe Zeitfenster heute ist vorbei. Bitte ein eigenes Zeitfenster oder einen anderen Tag wählen.';
      return '';
    }
    if (!o.beginn) return 'Bitte Beginn des eigenen Zeitfensters wählen.';
    var s = toMin(o.beginn), e = s + o.dauer;
    if (e > toMin(r.customTo)) return 'Das Zeitfenster endet nach ' + r.customTo + ' Uhr.';
    if (isToday() && s < earliestToday()) return 'Dieser Beginn ist heute nicht mehr möglich.';
    var clash = blockedFor(o.datum).find(function (b) { return overlaps(s, e, b.from, b.to); });
    if (clash) return 'Überschneidet sich mit ' + fromMin(clash.from) + '–' + fromMin(clash.to) + ' (' + clash.label + ').';
    return '';
  }

  function stepDelivery(body, foot) {
    var o = state.order, r = state.catalog.rules;
    var locs = state.catalog.locations;

    // where
    var where = h('div', { class: 'options' });
    locs.forEach(function (l) {
      var pickup = l.art === 'Abholung';
      where.appendChild(option('ort', o.lieferortId === l.id, function () {
        o.lieferortId = l.id;
        var days = availableDays(l);
        if (days.indexOf(o.datum) === -1) o.datum = days[0] || null;
        saveOrder(); renderPanel();
      }, pickup ? 'store' : 'school', l.name,
      pickup ? 'Selbst abholen, ' + r.pickupFrom + '–' + r.pickupTo + ' Uhr' : l.fixed ? 'Lieferauto vor der Schule, ' + l.fixed.beginn + '–' + l.fixed.ende : 'Lieferauto vor der Schule',
      pickup ? 'gratis' : 'Lieferung'));
    });
    body.appendChild(h('div', { class: 'group' }, h('h3', { text: 'Wohin?' }), where));

    var l = location();
    if (!l) { foot.appendChild(h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: true, text: 'Weiter' })); return; }

    // when (day)
    var days = availableDays(l);
    if (days.indexOf(o.datum) === -1) o.datum = days[0] || null;
    var dayBox = h('div', { class: 'days', role: 'radiogroup', 'aria-label': 'Tag' });
    days.forEach(function (ds) {
      var d = parseDay(ds);
      dayBox.appendChild(h('button', {
        type: 'button', class: 'day' + (o.datum === ds ? ' checked' : ''), role: 'radio', 'aria-checked': String(o.datum === ds),
        onclick: function () { o.datum = ds; saveOrder(); renderPanel(); },
      }, h('b', { text: ds === state.catalog.today ? 'Heute' : WEEKDAYS[d.getDay()] }), h('span', { text: d.getDate() + '.' + (d.getMonth() + 1) + '.' })));
    });
    body.appendChild(h('div', { class: 'group' }, h('h3', { text: 'Wann?' }), days.length ? dayBox : h('div', { class: 'msg info', text: 'In den nächsten Tagen ist hier keine Bestellung möglich.' })));

    // time
    var timeGroup = h('div', { class: 'group' });
    if (l.art === 'Abholung') {
      var sel = h('select', { id: 'pickupTime', 'aria-label': 'Abholzeit' }, h('option', { value: '', text: 'Uhrzeit wählen …' }));
      for (var m = toMin(r.pickupFrom); m <= toMin(r.pickupTo); m += 15) {
        if (isToday() && m < earliestToday()) continue;
        sel.appendChild(h('option', { value: fromMin(m), text: fromMin(m) + ' Uhr' }));
      }
      sel.value = o.abholzeit || '';
      sel.addEventListener('change', function () { o.abholzeit = sel.value || null; saveOrder(); renderPanel(); });
      timeGroup.appendChild(h('h3', { text: 'Abholzeit' }));
      timeGroup.appendChild(h('div', { class: 'field' }, sel));
    } else {
      timeGroup.appendChild(h('h3', { text: 'Zeitfenster' }));
      var fixedLate = l.fixed && isToday() && toMin(l.fixed.beginn) < earliestToday();
      var opts = h('div', { class: 'options' });
      if (l.fixed) {
        opts.appendChild(option('fenster', o.fenster === 'fix', function () { o.fenster = 'fix'; saveOrder(); renderPanel(); },
          'clock', 'Pausen-Fenster ' + l.fixed.beginn + '–' + l.fixed.ende, fixedLate ? 'Heute leider schon vorbei' : 'Passend zur großen Pause', 'gratis', false, fixedLate));
      }
      opts.appendChild(option('fenster', o.fenster === 'eigen' || !l.fixed, function () { o.fenster = 'eigen'; saveOrder(); renderPanel(); },
        'clock', 'Eigenes Zeitfenster', 'Andere Pause? ' + r.customFrom + '–' + r.customTo + ' Uhr', eur.format(r.pricePer10Min) + ' / 10 Min', true));
      timeGroup.appendChild(opts);
      if (!l.fixed) o.fenster = 'eigen';

      if (o.fenster === 'eigen') {
        var custom = h('div', { class: 'custom' });
        var startSel = h('select', { 'aria-label': 'Beginn' }, h('option', { value: '', text: 'Beginn …' }));
        var durSel = h('select', { 'aria-label': 'Dauer' });
        var blocked = blockedFor(o.datum);
        var minStart = isToday() ? Math.ceil(earliestToday() / 5) * 5 : toMin(r.customFrom);
        for (var s2 = Math.max(minStart, toMin(r.customFrom)); s2 + r.customMinMinutes <= toMin(r.customTo); s2 += 5) {
          var free = !blocked.some(function (b) { return overlaps(s2, s2 + r.customMinMinutes, b.from, b.to); });
          startSel.appendChild(h('option', { value: fromMin(s2), text: fromMin(s2) + (free ? '' : ' · belegt'), disabled: !free }));
        }
        startSel.value = o.beginn || '';
        for (var d2 = r.customMinMinutes; d2 <= r.customMaxMinutes; d2 += 5) {
          var ok = true;
          if (o.beginn) {
            var st = toMin(o.beginn);
            ok = st + d2 <= toMin(r.customTo) && !blocked.some(function (b) { return overlaps(st, st + d2, b.from, b.to); });
          }
          durSel.appendChild(h('option', { value: String(d2), text: d2 + ' Min · ' + eur.format(Math.ceil(d2 / 10) * r.pricePer10Min) + (ok ? '' : ' · nicht frei'), disabled: !ok }));
        }
        durSel.value = String(o.dauer);
        startSel.addEventListener('change', function () { o.beginn = startSel.value || null; saveOrder(); renderPanel(); });
        durSel.addEventListener('change', function () { o.dauer = Number(durSel.value); saveOrder(); renderPanel(); });
        custom.appendChild(h('div', { class: 'field' }, h('label', { text: 'Beginn' }), startSel));
        custom.appendChild(h('div', { class: 'field' }, h('label', { text: 'Dauer' }), durSel));
        if (o.beginn) custom.appendChild(h('div', { class: 'field wide hint', text: 'Lieferung ' + o.beginn + '–' + fromMin(toMin(o.beginn) + o.dauer) + ' Uhr · Aufpreis ' + eur.format(surcharge()) }));
        timeGroup.appendChild(custom);
        var taken = (state.taken[o.datum] || []);
        timeGroup.appendChild(h('div', { class: 'taken' }, h('b', { text: 'Belegt: ' }),
          blocked.map(function (b) { return fromMin(b.from) + '–' + fromMin(b.to); }).join(', ') + (taken.length ? '' : ' (nur fixe Fenster)')));
        if (o.datum && !state.taken[o.datum]) fetchTaken(o.datum).then(renderPanel).catch(function () { /* shown on submit */ });
      }
    }
    body.appendChild(timeGroup);
    if (l.art === 'Lieferung') body.appendChild(carNote());

    var err = deliveryError();
    if (err && (o.abholzeit || o.beginn || o.fenster === 'fix')) body.appendChild(h('div', { class: 'msg err' }, icon('alert', 'icon-sm'), h('span', { text: err })));
    summary(foot, h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: !!err, text: 'Weiter zu deinen Daten', onclick: function () { state.step = 'contact'; renderPanel(); } }));
  }

  // ---------- Step 3: contact
  var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  var CONTACT_FIELDS = [
    ['vorname', 'Vorname', 'text', 'given-name', true],
    ['nachname', 'Nachname', 'text', 'family-name', true],
    ['email', 'E-Mail', 'email', 'email', true],
    ['telefon', 'Telefon (optional)', 'tel', 'tel', false],
  ];
  function cashAllowed() { return !state.catalog.accounts || !!state.kunde; }
  function contactOk(c) { return (c.vorname || '').trim() && (c.nachname || '').trim() && EMAIL_RE.test((c.email || '').trim()); }
  function fromAccount(k) { return { vorname: k.vorname || '', nachname: k.nachname || '', email: k.email || '', telefon: k.telefon || '' }; }

  // Formularfelder für Kontaktdaten; onChange nach jeder Eingabe
  function contactGrid(c, onChange, prefix) {
    var grid = h('div', { class: 'form-grid' });
    var inputs = {};
    CONTACT_FIELDS.forEach(function (f) {
      var id = (prefix || 'f_') + f[0];
      var inp = h('input', { id: id, name: f[0], type: f[2], autocomplete: f[3], required: f[4], maxLength: f[0] === 'email' ? 120 : 50 });
      inp.value = c[f[0]] || '';
      inp.addEventListener('input', function () { c[f[0]] = inp.value; onChange(); });
      inputs[f[0]] = inp;
      grid.appendChild(h('div', { class: 'field' + (f[0] === 'email' ? ' wide' : '') }, h('label', { for: id, text: f[1] }), inp));
    });
    return { grid: grid, inputs: inputs };
  }

  function stepContact(body, foot) {
    var o = state.order;
    if (state.kunde && !o.customerFromAccount) { o.customer = fromAccount(state.kunde); o.customerFromAccount = true; saveOrder(); }
    var c = o.customer;
    var accounts = state.catalog.accounts;
    var acc = { create: false, benutzername: '', passwort: '' };

    if (state.kunde) {
      body.appendChild(h('div', { class: 'msg ok account-note' }, icon('user', 'icon-sm'),
        h('span', {}, 'Angemeldet als ', h('b', { text: state.kunde.benutzername }), '. Änderungen werden in deinem Konto gespeichert.')));
    } else if (accounts) {
      body.appendChild(h('div', { class: 'login-hint' }, h('span', { text: 'Schon ein Konto?' }),
        h('button', { class: 'link-btn', type: 'button', text: 'Anmelden', onclick: function () { state.accountMode = 'login'; state.returnStep = 'contact'; state.step = 'account'; renderPanel(); } })));
    }

    var cg = contactGrid(c, function () { saveOrder(); update(); });
    body.appendChild(cg.grid);

    var err = h('div', { class: 'msg err', hidden: true }, icon('alert', 'icon-sm'), h('span'));
    var accBox = null;
    if (!state.kunde && accounts) {
      var cb = h('input', { type: 'checkbox', id: 'mkAccount' });
      var user = h('input', { id: 'f_user', name: 'username', type: 'text', autocomplete: 'username', maxLength: 30, placeholder: 'z. B. fabian' });
      var pw = h('input', { id: 'f_pw', name: 'new-password', type: 'password', autocomplete: 'new-password', maxLength: 200, placeholder: 'mind. 8 Zeichen' });
      var fields = h('div', { class: 'form-grid', hidden: true },
        h('div', { class: 'field' }, h('label', { for: 'f_user', text: 'Benutzername' }), user),
        h('div', { class: 'field' }, h('label', { for: 'f_pw', text: 'Passwort' }), pw));
      cb.addEventListener('change', function () { acc.create = cb.checked; fields.hidden = !cb.checked; update(); if (cb.checked) user.focus(); });
      user.addEventListener('input', function () { acc.benutzername = user.value; update(); });
      pw.addEventListener('input', function () { acc.passwort = pw.value; update(); });
      accBox = h('div', { class: 'account-box' },
        h('label', { class: 'confirm', for: 'mkAccount' }, cb, h('span', {}, h('b', { text: 'Konto erstellen' }), ' – nächstes Mal nichts neu eingeben')),
        fields);
      body.appendChild(accBox);
    } else if (!state.kunde) {
      body.appendChild(h('p', { class: 'hint', text: 'Kein Konto nötig. Mit derselben E-Mail erkennen wir dich beim nächsten Mal wieder.' }));
    }
    body.appendChild(err);

    var next = h('button', { class: 'btn btn-primary btn-block', type: 'button', text: 'Weiter zur Übersicht' });
    next.addEventListener('click', function () {
      err.hidden = true;
      if (!acc.create) { state.step = 'review'; return renderPanel(); }
      next.disabled = true;
      api('/register', { benutzername: acc.benutzername.trim(), passwort: acc.passwort, vorname: c.vorname, nachname: c.nachname, email: c.email, telefon: c.telefon })
        .then(function (d) { setKunde(d.kunde); toast('Konto erstellt, du bist angemeldet'); state.step = 'review'; renderPanel(); })
        .catch(function (e) { err.hidden = false; err.lastChild.textContent = e.message; next.disabled = false; });
    });
    function update() {
      var ok = contactOk(c) && (!acc.create || (/^[A-Za-z0-9._-]{3,30}$/.test(acc.benutzername.trim()) && acc.passwort.length >= 8));
      next.disabled = !ok;
    }
    update();
    summary(foot, next);
    setTimeout(function () { (c.vorname ? cg.inputs.email : cg.inputs.vorname).focus(); }, 30);
  }

  // ---------- Kundenkonto: anmelden, registrieren, Daten ändern
  function setKunde(k) {
    state.kunde = k || null;
    var o = state.order;
    if (k) { o.customer = fromAccount(k); o.customerFromAccount = true; } else { o.customerFromAccount = false; }
    saveOrder();
    renderAccountBtn();
  }
  function renderAccountBtn() {
    var b = $('accountBtn');
    b.hidden = !(state.catalog && state.catalog.accounts);
    $('accountLabel').textContent = state.kunde ? (state.kunde.vorname || state.kunde.benutzername) : 'Anmelden';
    b.setAttribute('aria-label', state.kunde ? 'Mein Konto' : 'Anmelden');
  }
  function afterAccount() {
    if (state.returnStep) { state.step = state.returnStep; state.returnStep = null; renderPanel(); } else renderPanel();
  }

  function stepAccount(body, foot) {
    var err = h('div', { class: 'msg err', hidden: true }, icon('alert', 'icon-sm'), h('span'));
    var fail = function (btn) { return function (e) { err.hidden = false; err.lastChild.textContent = e.message; btn.disabled = false; }; };

    if (state.kunde) {   // Profil
      var c = fromAccount(state.kunde);
      body.appendChild(h('div', { class: 'profile-head' }, h('div', { class: 'avatar', text: (c.vorname || '?').charAt(0).toUpperCase() }),
        h('div', {}, h('strong', { text: c.vorname + ' ' + c.nachname }), h('span', { text: 'Benutzername: ' + state.kunde.benutzername }))));
      var save = h('button', { class: 'btn btn-primary btn-block', type: 'button', text: 'Daten speichern' });
      var cg = contactGrid(c, function () { save.disabled = !contactOk(c); }, 'p_');
      body.appendChild(cg.grid);
      body.appendChild(err);
      save.addEventListener('click', function () {
        save.disabled = true; err.hidden = true;
        api('/me', c).then(function (d) { setKunde(d.kunde); toast('Gespeichert'); renderPanel(); }).catch(fail(save));
      });
      var out = h('button', { class: 'btn btn-ghost btn-block', type: 'button', text: 'Abmelden' });
      out.addEventListener('click', function () {
        api('/logout', {}).then(function () { setKunde(null); state.order.customer = {}; saveOrder(); toast('Abgemeldet'); closePanel(); }).catch(fail(out));
      });
      foot.appendChild(h('div', { class: 'foot-stack' }, save, out));
      return;
    }

    if (state.accountMode === 'register') {
      var r = Object.assign({}, state.order.customer || {});
      var form = h('form', { id: 'regForm', class: 'account-form', autocomplete: 'on' });
      var ru = h('input', { id: 'r_user', name: 'username', type: 'text', autocomplete: 'username', required: true, maxLength: 30 });
      var rp = h('input', { id: 'r_pw', name: 'new-password', type: 'password', autocomplete: 'new-password', required: true, maxLength: 200 });
      var regBtn = h('button', { class: 'btn btn-primary btn-block', type: 'submit', form: 'regForm', text: 'Konto erstellen' });
      var check = function () { regBtn.disabled = !(contactOk(r) && /^[A-Za-z0-9._-]{3,30}$/.test(ru.value.trim()) && rp.value.length >= 8); };
      form.appendChild(h('div', { class: 'form-grid' },
        h('div', { class: 'field' }, h('label', { for: 'r_user', text: 'Benutzername' }), ru),
        h('div', { class: 'field' }, h('label', { for: 'r_pw', text: 'Passwort (mind. 8 Zeichen)' }), rp)));
      form.appendChild(h('div', { class: 'divider', text: 'Deine Daten' }));
      form.appendChild(contactGrid(r, check, 'r_').grid);
      ru.addEventListener('input', check); rp.addEventListener('input', check);
      form.addEventListener('submit', function (e) {
        e.preventDefault(); regBtn.disabled = true; err.hidden = true;
        api('/register', Object.assign({ benutzername: ru.value.trim(), passwort: rp.value }, r))
          .then(function (d) { setKunde(d.kunde); toast('Konto erstellt, du bist angemeldet'); afterAccount(); }).catch(fail(regBtn));
      });
      body.appendChild(form);
      body.appendChild(err);
      body.appendChild(h('p', { class: 'hint switch' }, 'Schon ein Konto? ', h('button', { class: 'link-btn', type: 'button', text: 'Anmelden', onclick: function () { state.accountMode = 'login'; renderPanel(); } })));
      check();
      foot.appendChild(regBtn);
      setTimeout(function () { ru.focus(); }, 30);
      return;
    }

    // Anmelden
    var lf = h('form', { id: 'loginForm', class: 'account-form', autocomplete: 'on' });
    var lu = h('input', { id: 'l_user', name: 'username', type: 'text', autocomplete: 'username', required: true, maxLength: 40 });
    var lp = h('input', { id: 'l_pw', name: 'password', type: 'password', autocomplete: 'current-password', required: true, maxLength: 200 });
    var keep = h('input', { type: 'checkbox', id: 'l_keep' }); keep.checked = true;
    lu.value = load('lastUser') || '';
    var loginBtn = h('button', { class: 'btn btn-primary btn-block', type: 'submit', form: 'loginForm', text: 'Anmelden' });
    lf.appendChild(h('div', { class: 'form-grid' },
      h('div', { class: 'field wide' }, h('label', { for: 'l_user', text: 'Benutzername' }), lu),
      h('div', { class: 'field wide' }, h('label', { for: 'l_pw', text: 'Passwort' }), lp)));
    lf.appendChild(h('label', { class: 'keep', for: 'l_keep' }, keep, h('span', { text: 'Angemeldet bleiben (30 Tage)' })));
    lf.addEventListener('submit', function (e) {
      e.preventDefault(); loginBtn.disabled = true; err.hidden = true;
      api('/login', { benutzername: lu.value.trim(), passwort: lp.value, merken: keep.checked })
        .then(function (d) { store('lastUser', lu.value.trim()); setKunde(d.kunde); toast('Hallo ' + (d.kunde.vorname || d.kunde.benutzername) + '!'); afterAccount(); })
        .catch(fail(loginBtn));
    });
    body.appendChild(h('p', { class: 'hint', text: 'Mit Konto sind Name, E-Mail und Telefon beim Bestellen schon ausgefüllt.' }));
    body.appendChild(lf);
    body.appendChild(err);
    body.appendChild(h('p', { class: 'hint switch' }, 'Noch kein Konto? ', h('button', { class: 'link-btn', type: 'button', text: 'Konto erstellen', onclick: function () { state.accountMode = 'register'; renderPanel(); } })));
    foot.appendChild(loginBtn);
    setTimeout(function () { (lu.value ? lp : lu).focus(); }, 30);
  }

  // ---------- Step 4: review + binding order
  function whenText() {
    var o = state.order, l = location();
    if (l.art === 'Abholung') return niceDate(o.datum) + ', ' + o.abholzeit + ' Uhr';
    if (o.fenster === 'fix') return niceDate(o.datum) + ', ' + l.fixed.beginn + '–' + l.fixed.ende + ' Uhr';
    return niceDate(o.datum) + ', ' + o.beginn + '–' + fromMin(toMin(o.beginn) + o.dauer) + ' Uhr (eigenes Fenster)';
  }

  function stepReview(body, foot) {
    var o = state.order, l = location(), c = o.customer;
    var canCash = cashAllowed();
    if (!canCash) o.zahlung = 'karte';
    else if (o.zahlung !== 'karte') o.zahlung = 'bar';
    var dl = h('dl');
    [['Wohin', l.name], ['Wann', whenText()], ['Name', (c.vorname || '') + ' ' + (c.nachname || '')], ['E-Mail', c.email]]
      .concat(c.telefon ? [['Telefon', c.telefon]] : [])
      .forEach(function (p) { dl.appendChild(h('dt', { text: p[0] })); dl.appendChild(h('dd', { text: p[1] })); });
    body.appendChild(h('div', { class: 'review' }, dl));
    if (l.art === 'Lieferung') body.appendChild(carNote(o.zahlung));
    state.cart.forEach(function (q, id) {
      var p = productById(id); if (!p) return;
      body.appendChild(h('div', { class: 'line' }, productVisual(p, 'thumb'),
        h('div', {}, h('strong', { text: q + ' × ' + p.name })), h('span', { text: eur.format(q * p.price) })));
    });

    // Zahlungsart: Gäste zahlen vorab per Karte, bar nur mit Kundenkonto.
    // Karte ist im Übungsprojekt nur angedeutet, die Felder sind gesperrt.
    var pickPay = function (z) { return function () { o.zahlung = z; saveOrder(); renderPanel(); }; };
    var pay = h('div', { class: 'options two', role: 'radiogroup', 'aria-label': 'Zahlungsart' },
      option('zahlung', o.zahlung === 'bar', pickPay('bar'), 'cash', 'Bar', canCash ? (l.art === 'Lieferung' ? 'Beim Lieferauto' : 'Bei der Abholung') : 'Nur mit Kundenkonto', null, false, !canCash),
      option('zahlung', o.zahlung === 'karte', pickPay('karte'), 'card', 'Karte', 'Online, nur Demo'));
    var payGroup = h('div', { class: 'group pay' }, h('h3', { text: 'Bezahlung' }), pay);
    if (!canCash) payGroup.appendChild(h('div', { class: 'login-hint pay-hint' },
      h('span', { text: 'Als Gast nur Kartenzahlung. Bar geht mit Kundenkonto.' }),
      h('button', { class: 'link-btn', type: 'button', text: 'Anmelden', onclick: function () { state.accountMode = 'login'; state.returnStep = 'review'; state.step = 'account'; renderPanel(); } })));
    if (o.zahlung === 'karte') payGroup.appendChild(cardDemo());
    body.appendChild(payGroup);

    var err = h('div', { class: 'msg err', hidden: true }, icon('alert', 'icon-sm'), h('span'));
    body.appendChild(err);

    var cb = h('input', { type: 'checkbox', id: 'binding' });
    cb.checked = !!o.verbindlich;
    var send = h('button', { class: 'btn btn-primary btn-block', type: 'button', disabled: !o.verbindlich }, icon('check', 'icon-sm'), 'Verbindlich bestellen · ' + eur.format(itemsTotal() + surcharge()));
    cb.addEventListener('change', function () { o.verbindlich = cb.checked; send.disabled = !cb.checked; });
    var confirmText = o.zahlung === 'karte'
      ? (l.art === 'Lieferung' ? 'Ich bestelle verbindlich, zahle per Karte und hole die Bestellung am Lieferauto vor der Schule ab.' : 'Ich bestelle verbindlich, zahle per Karte und hole die Bestellung in der Bäckerei ab.')
      : (l.art === 'Lieferung' ? 'Ich bestelle verbindlich, hole die Bestellung am Lieferauto vor der Schule ab und bezahle dort bar.' : 'Ich bestelle verbindlich und bezahle bei der Abholung bar.');
    var confirm = h('label', { class: 'confirm', for: 'binding' }, cb, h('span', { text: confirmText }));

    send.addEventListener('click', function () {
      send.disabled = true;
      send.lastChild.textContent = 'Wird gesendet …';
      var items = []; state.cart.forEach(function (q, id) { items.push({ id: id, qty: q }); });
      api('/order', {
        items: items,
        lieferortId: o.lieferortId,
        datum: o.datum,
        fenster: l.art === 'Abholung' ? null : o.fenster,
        beginn: o.fenster === 'eigen' ? o.beginn : null,
        ende: o.fenster === 'eigen' ? fromMin(toMin(o.beginn) + o.dauer) : null,
        abholzeit: l.art === 'Abholung' ? o.abholzeit : null,
        customer: { vorname: c.vorname, nachname: c.nachname, email: c.email, telefon: c.telefon },
        zahlung: o.zahlung,
        verbindlich: true,
      }).then(function (res) {
        state.done = res;
        if (state.kunde) Object.assign(state.kunde, fromAccount(c));
        state.cart.clear(); saveCart();
        o.verbindlich = false; o.beginn = null; o.abholzeit = null; o.zahlung = 'bar';
        state.taken = {};
        saveOrder();
        state.step = 'done';
        renderPanel(); renderProducts(); renderCartBadge();
      }).catch(function (e) {
        err.hidden = false;
        err.lastChild.textContent = e.message;
        send.disabled = false;
        send.lastChild.textContent = 'Verbindlich bestellen · ' + eur.format(itemsTotal() + surcharge());
        if (e.status === 409) { delete state.taken[o.datum]; fetchTaken(o.datum).catch(function () {}); }
      });
    });
    summary(foot, h('div', {}, confirm, h('div', { style: 'height:12px' }), send));
  }

  // Nur Ansicht: keine Eingabe möglich, nichts wird gespeichert oder gesendet
  function cardDemo() {
    var field = function (label, ph, wide) {
      return h('div', { class: 'field' + (wide ? ' wide' : '') }, h('label', { text: label }),
        h('input', { type: 'text', placeholder: ph, disabled: true, readOnly: true, tabIndex: -1, autocomplete: 'off', 'aria-disabled': 'true' }));
    };
    return h('div', { class: 'card-demo' },
      h('div', { class: 'card-demo-head' }, icon('card', 'icon-sm'), h('strong', { text: 'Kartendaten' }), h('span', { class: 'demo-tag', text: 'Demo' })),
      h('div', { class: 'form-grid' },
        field('Karteninhaber', 'Vorname Nachname', true),
        field('Kartennummer', '•••• •••• •••• ••••', true),
        field('Gültig bis', 'MM/JJ'),
        field('Prüfnummer', '•••')),
      h('div', { class: 'msg info' }, icon('lock', 'icon-sm'),
        h('span', { text: 'Übungsprojekt: Kartenzahlung nur angedeutet. Eingabe gesperrt, es wird nichts abgebucht.' })));
  }

  // ---------- Done
  function stepDone(body, foot) {
    var d = state.done;
    var dl = h('dl');
    [['Bestellnummer', '#' + d.orderId], ['Wohin', d.location], ['Wann', niceDate(d.datum) + ', ' + d.uhrzeit + ' Uhr'], ['Betrag', eur.format(d.total) + (d.zahlung === 'Bar' ? ' (bar bei Übergabe)' : ' (Karte, Demo)')]]
      .forEach(function (p) { dl.appendChild(h('dt', { text: p[0] })); dl.appendChild(h('dd', { text: p[1] })); });
    body.appendChild(h('div', { class: 'success' },
      h('div', { class: 'seal' }, icon('check')),
      h('h3', { text: 'Bestellung eingegangen' }),
      h('div', { class: 'order-no', text: 'Nr. ' + d.orderId }),
      h('div', { class: 'review' }, dl, h('ul', {}, d.lines.map(function (x) { return h('li', { text: x.qty + ' × ' + x.name }); }))),
      d.art === 'Lieferung' ? carNote(d.zahlung === 'Bar' ? 'bar' : 'karte') : null));
    foot.appendChild(h('button', { class: 'btn btn-ghost btn-block', type: 'button', text: 'Weiter einkaufen', onclick: closePanel }));
  }

  // ======================================================================
  // Start
  // ======================================================================
  api('/catalog').then(function (cat) {
    state.catalog = cat;
    state.loadedAt = Date.now();
    // drop unknown products from a stored cart
    state.cart.forEach(function (q, id) { if (!productById(id)) state.cart.delete(id); });
    if (state.order.lieferortId && !location()) state.order.lieferortId = null;
    renderDelivery(); renderChips(); renderProducts(); renderCartBadge();
    renderAccountBtn();
    renderHeroPhoto();
    if (cat.accounts) api('/me').then(function (d) { if (d.kunde) setKunde(d.kunde); else if (state.order.customerFromAccount) { state.order.customerFromAccount = false; saveOrder(); } }).catch(function () {});
  }).catch(function (e) {
    clear($('products')).appendChild(h('div', { class: 'empty', text: e.message }));
  });
})();
