(function () {
  'use strict';

  // =========================================================================
  // Helpers
  // =========================================================================

  var $ = function (id) { return document.getElementById(id); };
  var content = $('content');
  var SVGNS = 'http://www.w3.org/2000/svg';

  function h(tag, props) {
    var node = document.createElement(tag);
    props = props || {};
    Object.keys(props).forEach(function (k) {
      var v = props[k];
      if (v === undefined || v === null || v === false) return;
      if (k === 'class') node.className = v;
      else if (k === 'style') node.style.cssText = v; // CSSOM, allowed by the CSP
      else if (k === 'text') node.textContent = v;
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.keys(v).forEach(function (d) { node.dataset[d] = v[d]; });
      else if (k in node && typeof v !== 'string') node[k] = v;
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(node, arguments[i]);
    return node;
  }

  function append(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) return child.forEach(function (c) { append(node, c); });
    node.appendChild(typeof child === 'string' || typeof child === 'number' ? document.createTextNode(String(child)) : child);
  }

  function icon(name, cls) {
    var svg = document.createElementNS(SVGNS, 'svg');
    svg.setAttribute('class', cls || 'icon-sm');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVGNS, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); return node; }

  function api(path, options) {
    options = options || {};
    var init = { method: options.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (options.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch('/api' + path, init).then(function (res) {
      if (res.status === 401) {
        location.href = '/admin';
        throw new Error('Nicht angemeldet.');
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
        return data;
      });
    });
  }

  function qs(params) {
    return Object.keys(params)
      .filter(function (k) { return params[k] !== undefined && params[k] !== null && params[k] !== ''; })
      .map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); })
      .join('&');
  }

  var nf = new Intl.NumberFormat('de-AT');
  var nfDec = new Intl.NumberFormat('de-AT', { maximumFractionDigits: 6 });
  var nfInt = new Intl.NumberFormat('de-AT', { useGrouping: false });
  var decFormats = {};
  function decFormat(scale) {
    return decFormats[scale] || (decFormats[scale] = new Intl.NumberFormat('de-AT', { minimumFractionDigits: scale, maximumFractionDigits: scale }));
  }

  function store(key, value) { try { localStorage.setItem('dbbrowser.' + key, value); } catch (e) { /* ignore */ } }
  function load(key) { try { return localStorage.getItem('dbbrowser.' + key); } catch (e) { return null; } }

  function debounce(fn, ms) {
    var t;
    return function () {
      var args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(function () { fn.apply(self, args); }, ms);
    };
  }

  // ---------- Toast & dialog ----------

  function toast(message, kind) {
    var t = h('div', { class: 'toast' + (kind === 'err' ? ' err' : ''), role: 'status' }, icon(kind === 'err' ? 'alert' : 'check'), h('span', { text: message }));
    $('toasts').appendChild(t);
    setTimeout(function () { t.style.transition = 'opacity .3s'; t.style.opacity = '0'; }, kind === 'err' ? 5000 : 2600);
    setTimeout(function () { t.remove(); }, kind === 'err' ? 5400 : 3000);
  }

  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var scrim = h('div', { class: 'scrim top' });
      var done = function (v) { scrim.remove(); dlg.remove(); document.removeEventListener('keydown', onKey, true); resolve(v); };
      var onKey = function (e) { if (e.key === 'Escape') { e.stopPropagation(); done(false); } };
      var okBtn = h('button', { class: 'btn ' + (opts.danger ? 'btn-danger-emph' : 'btn-emph'), type: 'button', text: opts.ok || 'OK', onclick: function () { done(true); } });
      var dlg = h('div', { class: 'dialog', role: 'alertdialog', 'aria-modal': 'true' },
        h('div', { class: 'dialog-head' }, opts.danger ? icon('alert', 'icon') : null, h('span', { text: opts.title })),
        h('div', { class: 'dialog-body', text: opts.text }),
        h('div', { class: 'dialog-foot' },
          h('button', { class: 'btn', type: 'button', text: opts.cancel || 'Abbrechen', onclick: function () { done(false); } }),
          okBtn));
      scrim.addEventListener('click', function () { done(false); });
      document.addEventListener('keydown', onKey, true);
      document.body.appendChild(scrim);
      document.body.appendChild(dlg);
      okBtn.focus();
    });
  }

  // ---------- Value formatting ----------

  function fmtDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}:\d{2}(?::\d{2})?)(\.\d+)?)?$/.exec(s);
    if (!m) return s;
    return m[3] + '.' + m[2] + '.' + m[1] + (m[4] ? ' ' + m[4] : '');
  }

  function cell(value, col) {
    var kind = col ? col.kind : typeof value === 'number' ? (Number.isInteger(value) ? 'integer' : 'decimal') : 'text';
    if (value === null || value === undefined) return h('td', { class: 'null', text: 'NULL' });
    var td;
    if (kind === 'boolean') {
      var yes = value === true || value === 1;
      td = h('td', {}, h('span', { class: 'bool ' + (yes ? 'yes' : 'no'), text: yes ? 'Ja' : 'Nein' }));
    } else if (kind === 'integer' || kind === 'decimal') {
      var n = typeof value === 'number' ? value : Number(value);
      var fmt = kind === 'integer' ? nfInt : col && col.scale && ['decimal', 'numeric', 'money', 'smallmoney'].indexOf(col.type) !== -1 ? decFormat(col.scale) : nfDec;
      var shown = Number.isFinite(n) && String(value).length < 16 ? fmt.format(n) : String(value);
      td = h('td', { class: 'num', text: shown });
    } else if (kind === 'date' || kind === 'datetime') {
      td = h('td', { text: fmtDate(String(value)) });
    } else {
      td = h('td', { text: String(value) });
    }
    td.title = String(value);
    return td;
  }

  function downloadCsv(name, columns, rows) {
    var esc = function (v) {
      if (v === null || v === undefined) return '';
      var s = String(v);
      return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [columns.map(esc).join(';')].concat(rows.map(function (r) { return r.map(esc).join(';'); }));
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = h('a', { href: URL.createObjectURL(blob), download: name.replace(/[^\w.-]+/g, '_') + '.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  }

  // =========================================================================
  // State
  // =========================================================================

  var state = {
    me: null,
    db: '',
    tables: [],
    loaded: false,
    metaCache: {},
    list: null,
    consoleSql: 'SELECT TOP (100) *\nFROM INFORMATION_SCHEMA.TABLES;',
    drawerOpen: false,
  };

  var tableKey = function (t) { return t.schema + '.' + t.name; };
  var tableHash = function (t) { return '#/t/' + encodeURIComponent(t.schema) + '/' + encodeURIComponent(t.name); };

  // =========================================================================
  // Shell: databases, navigation, search, user menu
  // =========================================================================

  var dbSelect = $('dbSelect');

  function setConnected(ok) { $('connDot').classList.toggle('off', !ok); $('connDot').title = ok ? 'Verbunden' : 'Nicht verbunden'; }

  function loadDatabases() {
    return api('/databases').then(function (data) {
      clear(dbSelect);
      data.databases.forEach(function (n) { dbSelect.appendChild(h('option', { value: n, text: n })); });
      var pick = [load('db'), state.me.defaultDatabase, data.databases[0]].find(function (n) { return n && data.databases.indexOf(n) !== -1; });
      setConnected(true);
      if (!pick) return;
      dbSelect.value = pick;
      state.db = pick;
      return loadOverview();
    }).catch(function (err) {
      setConnected(false);
      clear($('navTables')).appendChild(h('div', { class: 'nav-msg', text: err.message }));
      state.loaded = true;
      route();
      toast(err.message, 'err');
    });
  }

  function loadOverview() {
    var refresh = $('navRefresh');
    refresh.classList.add('spinning');
    return api('/overview?' + qs({ db: state.db })).then(function (data) {
      state.tables = data.tables;
      state.loaded = true;
      renderNav();
      route();
    }).catch(function (err) {
      state.tables = [];
      state.loaded = true;
      clear($('navTables')).appendChild(h('div', { class: 'nav-msg', text: err.message }));
      route();
    }).then(function () { refresh.classList.remove('spinning'); });
  }

  dbSelect.addEventListener('change', function () {
    state.db = dbSelect.value;
    state.metaCache = {};
    store('db', state.db);
    if (location.hash.indexOf('#/t/') === 0) location.hash = '#/';
    loadOverview();
  });

  function renderNav() {
    var tables = state.tables.filter(function (t) { return !t.view; });
    var views = state.tables.filter(function (t) { return t.view; });
    var make = function (t) {
      return h('a', { class: 'nav-item', href: tableHash(t), dataset: { key: tableKey(t) }, title: tableKey(t) },
        icon(t.view ? 'view' : 'table'),
        h('span', { class: 'label' }, h('span', { class: 'schema', text: t.schema + '.' }), t.name),
        t.rows !== null ? h('span', { class: 'badge', text: nf.format(t.rows) }) : null);
    };
    var navTables = clear($('navTables'));
    if (!tables.length) navTables.appendChild(h('div', { class: 'nav-msg', text: 'Keine Tabellen.' }));
    tables.forEach(function (t) { navTables.appendChild(make(t)); });
    $('navViewsHead').hidden = !views.length;
    var navViews = clear($('navViews'));
    views.forEach(function (t) { navViews.appendChild(make(t)); });
    markNav();
  }

  function markNav() {
    var hash = location.hash || '#/';
    Array.prototype.forEach.call(document.querySelectorAll('.sidenav .nav-item[href]'), function (a) {
      var target = a.getAttribute('href');
      a.classList.toggle('active', target === hash || (target === '#/' && (hash === '#' || hash === '')));
    });
  }

  $('navRefresh').addEventListener('click', function () { state.metaCache = {}; loadOverview(); });

  // Collapse / open navigation
  var mobile = function () { return window.matchMedia('(max-width: 860px)').matches; };
  function toggleNav() {
    if (mobile()) document.body.classList.toggle('nav-open');
    else {
      document.body.classList.toggle('nav-collapsed');
      store('nav', document.body.classList.contains('nav-collapsed') ? 'collapsed' : 'open');
    }
  }
  $('navToggle').addEventListener('click', toggleNav);
  $('navCollapse').addEventListener('click', toggleNav);
  if (load('nav') === 'collapsed') document.body.classList.add('nav-collapsed');
  $('sidenav').addEventListener('click', function (e) { if (mobile() && e.target.closest('a')) document.body.classList.remove('nav-open'); });
  content.addEventListener('click', function (e) {
    if (document.body.classList.contains('nav-open')) { e.preventDefault(); e.stopPropagation(); document.body.classList.remove('nav-open'); }
  }, true);

  // Global search
  var searchInput = $('globalSearch');
  var searchPop = $('searchPop');
  var searchHits = [];
  var searchIndex = 0;

  function apps() {
    return [
      { label: 'Startseite', hint: 'App', icon: 'home', hash: '#/' },
      { label: 'Dashboard', hint: 'App', icon: 'chart', hash: '#/dashboard' },
      { label: 'Aufträge', hint: 'App', icon: 'orders', hash: '#/auftraege' },
      { label: 'SQL-Konsole', hint: 'App', icon: 'code', hash: '#/sql' },
    ].concat(state.tables.map(function (t) {
      return { label: tableKey(t), hint: t.view ? 'Ansicht' : (t.rows !== null ? nf.format(t.rows) + ' Datensätze' : 'Tabelle'), icon: t.view ? 'view' : 'table', hash: tableHash(t) };
    }));
  }

  function renderSearch() {
    var term = searchInput.value.trim().toLowerCase();
    searchHits = apps().filter(function (a) { return !term || a.label.toLowerCase().indexOf(term) !== -1; }).slice(0, 12);
    searchIndex = Math.min(searchIndex, Math.max(0, searchHits.length - 1));
    clear(searchPop);
    if (!searchHits.length) searchPop.appendChild(h('div', { class: 'empty-hint', text: 'Keine Treffer.' }));
    searchHits.forEach(function (a, i) {
      searchPop.appendChild(h('button', {
        type: 'button', class: i === searchIndex ? 'hl' : '',
        onmousedown: function (e) { e.preventDefault(); go(a.hash); },
      }, icon(a.icon), h('span', { text: a.label }), h('small', { text: a.hint })));
    });
    searchPop.hidden = false;
  }

  function go(hash) {
    searchInput.value = '';
    searchPop.hidden = true;
    searchInput.blur();
    location.hash = hash;
  }

  searchInput.addEventListener('focus', renderSearch);
  searchInput.addEventListener('input', function () { searchIndex = 0; renderSearch(); });
  searchInput.addEventListener('blur', function () { setTimeout(function () { searchPop.hidden = true; }, 100); });
  searchInput.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); searchIndex = Math.min(searchIndex + 1, searchHits.length - 1); renderSearch(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); searchIndex = Math.max(searchIndex - 1, 0); renderSearch(); }
    else if (e.key === 'Enter' && searchHits[searchIndex]) { e.preventDefault(); go(searchHits[searchIndex].hash); }
    else if (e.key === 'Escape') { searchInput.blur(); }
  });

  // User menu
  var userMenu = $('userMenu');
  function toggleUserMenu(show) {
    var open = show !== undefined ? show : userMenu.hidden;
    userMenu.hidden = !open;
    $('userBtn').setAttribute('aria-expanded', String(open));
    if (!open) return;
    var list = clear($('statusList'));
    list.appendChild(h('dt', { text: 'Status' }));
    list.appendChild(h('dd', { text: 'Prüfe …' }));
    api('/status').then(function (s) {
      clear(list);
      [
        ['Status', 'Verbunden · ' + s.latencyMs + ' ms'],
        ['Server', s.serverName],
        ['Version', s.version],
        ['SQL-Login', s.login],
        ['Datenbank', state.db || '–'],
        ['Rechte', state.me.allowedStatements.join(', ')],
      ].forEach(function (p) { list.appendChild(h('dt', { text: p[0] })); list.appendChild(h('dd', { text: p[1] || '–' })); });
      setConnected(true);
    }).catch(function (err) {
      clear(list);
      list.appendChild(h('dt', { text: 'Status' }));
      list.appendChild(h('dd', { text: 'Nicht verbunden: ' + err.message }));
      setConnected(false);
    });
  }
  $('userBtn').addEventListener('click', function (e) { e.stopPropagation(); toggleUserMenu(); });
  userMenu.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!userMenu.hidden) toggleUserMenu(false); });

  // Global shortcuts
  document.addEventListener('keydown', function (e) {
    var mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'k') { e.preventDefault(); searchInput.focus(); searchInput.select(); }
    else if (e.key === 'Escape' && !userMenu.hidden) toggleUserMenu(false);
  });

  // =========================================================================
  // Router
  // =========================================================================

  function route() {
    markNav();
    if (state.drawerOpen) closeDrawer(true);
    var hash = location.hash || '#/';
    var m;
    if (!state.loaded) return renderLoading();
    if (hash === '#/sql') return renderConsole();
    if (hash === '#/auftraege') return renderOrders();
    if (hash === '#/dashboard') return renderDashboard();
    if ((m = /^#\/t\/([^/]+)\/([^/]+)$/.exec(hash))) return renderTable(decodeURIComponent(m[1]), decodeURIComponent(m[2]));
    return renderHome();
  }
  window.addEventListener('hashchange', route);

  function page() {
    clear(content);
    var p = h('div', { class: 'page' });
    content.appendChild(p);
    window.scrollTo(0, 0);
    return p;
  }

  function renderLoading() {
    var p = page();
    p.appendChild(h('div', { class: 'tiles' }, [1, 2, 3, 4, 5].map(function () {
      return h('div', { class: 'tile' }, h('span', { class: 'skel', style: 'width:70%' }), h('span', { class: 'skel', style: 'width:40%;height:28px' }));
    })));
  }

  function crumbs(items) {
    var c = h('div', { class: 'crumbs' });
    items.forEach(function (it, i) {
      if (i) c.appendChild(icon('right', 'icon-sm'));
      c.appendChild(it.hash ? h('a', { href: it.hash, text: it.label }) : h('span', { text: it.label }));
    });
    return c;
  }

  // =========================================================================
  // Launchpad
  // =========================================================================

  function greeting() {
    var hour = new Date().getHours();
    return hour < 11 ? 'Guten Morgen' : hour < 18 ? 'Guten Tag' : 'Guten Abend';
  }

  function renderHome() {
    var p = page();
    var tables = state.tables.filter(function (t) { return !t.view; });
    var views = state.tables.filter(function (t) { return t.view; });
    var totalRows = tables.reduce(function (n, t) { return n + (t.rows || 0); }, 0);

    p.appendChild(h('div', { class: 'hero' },
      h('h1', { text: greeting() + ', ' + state.me.user }),
      h('p', { text: state.db ? 'Datenbank ' + state.db + ' · ' + tables.length + ' Tabellen · ' + nf.format(totalRows) + ' Datensätze' : 'Keine Datenbank verbunden.' })));

    var tile = function (t) {
      return h('a', { class: 'tile', href: tableHash(t), title: tableKey(t) },
        h('div', {}, h('div', { class: 'tile-title', text: t.name }), h('div', { class: 'tile-sub', text: t.schema + (t.view ? ' · Ansicht' : ' · Tabelle') })),
        h('div', { class: 'tile-foot' },
          h('div', { class: 'tile-kpi' }, t.view ? '–' : nf.format(t.rows || 0), h('small', { text: t.view ? 'nur lesen' : 'Datensätze' })),
          icon(t.view ? 'view' : 'table', 'icon-lg')));
    };

    var section = function (title, items, extra) {
      var grid = h('div', { class: 'tiles' }, items.map(tile), extra || null);
      return h('section', { class: 'tile-section' }, h('h2', {}, title, h('span', { class: 'count', text: String(items.length) })), grid);
    };

    if (tables.length) p.appendChild(section('Tabellen', tables));
    if (views.length) p.appendChild(section('Ansichten', views));

    p.appendChild(h('section', { class: 'tile-section' },
      h('h2', { text: 'Werkzeuge' }),
      h('div', { class: 'tiles' },
        h('a', { class: 'tile action', href: '#/dashboard' },
          h('div', {}, h('div', { class: 'tile-title', text: 'Dashboard' }), h('div', { class: 'tile-sub', text: 'Umsatz und Kennzahlen' })),
          h('div', { class: 'tile-foot' }, h('div', { class: 'tile-kpi' }, h('small', { text: 'Einnahmen · Top-Produkte' })), icon('chart', 'icon-lg'))),
        h('a', { class: 'tile action', href: '#/auftraege' },
          h('div', {}, h('div', { class: 'tile-title', text: 'Aufträge' }), h('div', { class: 'tile-sub', text: 'Shop-Bestellungen abschließen' })),
          h('div', { class: 'tile-foot' }, h('div', { class: 'tile-kpi' }, h('small', { text: 'offen · abgeschlossen' })), icon('orders', 'icon-lg'))),
        h('a', { class: 'tile action', href: '#/sql' },
          h('div', {}, h('div', { class: 'tile-title', text: 'SQL-Konsole' }), h('div', { class: 'tile-sub', text: 'Eigene Abfragen ausführen' })),
          h('div', { class: 'tile-foot' }, h('div', { class: 'tile-kpi' }, h('small', { text: state.me.allowedStatements.join(' · ') })), icon('code', 'icon-lg'))))));

    if (!state.tables.length && state.db) {
      p.appendChild(h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon('table', 'icon')), h('strong', { text: 'Keine Tabellen gefunden' }), h('span', { text: 'Diese Datenbank enthält keine Tabellen, auf die du Zugriff hast.' })));
    }
  }

  // =========================================================================
  // Table app (list report)
  // =========================================================================

  function getMeta(schema, name) {
    var key = state.db + '|' + schema + '.' + name;
    if (state.metaCache[key]) return Promise.resolve(state.metaCache[key]);
    return api('/meta?' + qs({ db: state.db, schema: schema, table: name })).then(function (m) {
      state.metaCache[key] = m;
      return m;
    });
  }

  function renderTable(schema, name) {
    var p = page();
    var info = state.tables.find(function (t) { return t.schema === schema && t.name === name; });
    var L = state.list = {
      schema: schema, name: name, meta: null, data: null,
      page: 1, size: Number(load('size')) || 50, sort: '', dir: 'asc', q: '',
      el: {},
    };

    p.appendChild(crumbs([{ label: 'Startseite', hash: '#/' }, { label: info && info.view ? 'Ansichten' : 'Tabellen' }, { label: schema + '.' + name }]));

    var head = h('div', { class: 'page-head' });
    var titleTags = h('div', { class: 'page-sub' }, h('span', { class: 'skel', style: 'width:180px' }));
    var actions = h('div', { class: 'page-actions' });
    head.appendChild(h('div', { class: 'page-title' },
      h('div', { class: 'title-icon' }, icon(info && info.view ? 'view' : 'table', 'icon')),
      h('div', {}, h('h1', { text: name }), titleTags)));
    head.appendChild(actions);
    p.appendChild(head);

    var searchBox = h('input', { type: 'search', placeholder: 'In ' + name + ' suchen …', 'aria-label': 'Suchen' });
    var sizeSel = h('select', { class: 'select', 'aria-label': 'Zeilen pro Seite' }, [25, 50, 100, 200].map(function (n) { return h('option', { value: String(n), text: n + ' / Seite' }); }));
    sizeSel.value = String(L.size);
    var refreshBtn = h('button', { class: 'btn btn-ghost btn-icon', type: 'button', title: 'Aktualisieren', 'aria-label': 'Aktualisieren' }, icon('refresh'));
    var csvBtn = h('button', { class: 'btn btn-ghost', type: 'button', title: 'Aktuelle Seite als CSV' }, icon('download'), 'CSV');

    var body = h('div', { class: 'table-wrap' });
    var pager = h('div', { class: 'pager' });
    p.appendChild(h('div', { class: 'card' },
      h('div', { class: 'toolbar' },
        h('div', { class: 'search-field' }, icon('search'), searchBox),
        h('div', { class: 'spacer' }), sizeSel, csvBtn, refreshBtn),
      body, pager));
    L.el = { body: body, pager: pager, tags: titleTags, actions: actions, refresh: refreshBtn };

    searchBox.addEventListener('input', debounce(function () { L.q = searchBox.value.trim(); L.page = 1; loadRows(); }, 280));
    sizeSel.addEventListener('change', function () { L.size = Number(sizeSel.value); store('size', L.size); L.page = 1; loadRows(); });
    refreshBtn.addEventListener('click', function () { loadRows(); });
    csvBtn.addEventListener('click', function () {
      if (L.meta && L.data) downloadCsv(schema + '.' + name, L.meta.columns.map(function (c) { return c.name; }), L.data.rows);
    });

    body.appendChild(skeletonTable());

    getMeta(schema, name).then(function (meta) {
      if (state.list !== L) return;
      L.meta = meta;
      renderTableHead(L);
      return loadRows();
    }).catch(function (err) {
      clear(body).appendChild(h('div', { class: 'strip err', style: 'margin:16px' }, icon('alert'), h('pre', { text: err.message })));
      clear(titleTags);
    });
  }

  function skeletonTable() {
    var rows = [];
    for (var i = 0; i < 6; i++) rows.push(h('tr', {}, [1, 2, 3, 4].map(function () { return h('td', {}, h('span', { class: 'skel', style: 'width:' + (40 + Math.random() * 50) + '%' })); })));
    return h('table', { class: 'grid' }, h('tbody', {}, rows));
  }

  function renderTableHead(L) {
    var meta = L.meta;
    var perms = meta.permissions;
    var tags = clear(L.el.tags);
    tags.appendChild(h('span', { class: 'tag', text: meta.schema }));
    tags.appendChild(h('span', { class: 'tag info', id: 'countTag', text: '…' }));
    if (meta.keys.length) tags.appendChild(h('span', { class: 'tag' }, icon('key'), meta.keys.join(', ')));
    if (meta.isView) tags.appendChild(h('span', { class: 'tag warn', text: 'Ansicht · nur lesen' }));
    else if (!meta.keys.length) tags.appendChild(h('span', { class: 'tag warn', text: 'Kein Primärschlüssel · nur lesen' }));
    else if (!perms.update && !perms.insert) tags.appendChild(h('span', { class: 'tag warn', text: 'Nur lesen' }));

    var actions = clear(L.el.actions);
    actions.appendChild(h('button', {
      class: 'btn', type: 'button', title: 'In der SQL-Konsole öffnen',
      onclick: function () {
        state.consoleSql = 'SELECT TOP (100) *\nFROM [' + meta.schema.replace(/]/g, ']]') + '].[' + meta.name.replace(/]/g, ']]') + '];';
        location.hash = '#/sql';
      },
    }, icon('code'), 'SQL'));
    if (perms.insert) actions.appendChild(h('button', { class: 'btn btn-emph', type: 'button', onclick: function () { openRecord('create'); } }, icon('plus'), 'Anlegen'));
  }

  function loadRows(flashKey) {
    var L = state.list;
    if (!L || !L.meta) return;
    L.el.refresh.firstChild.classList.add('spin');
    return api('/rows?' + qs({ db: state.db, schema: L.schema, table: L.name, page: L.page, size: L.size, sort: L.sort, dir: L.dir, q: L.q }))
      .then(function (data) {
        if (state.list !== L) return;
        L.data = data;
        L.sort = data.sort || '';
        L.dir = data.dir;
        renderRows(L, flashKey);
      })
      .catch(function (err) {
        clear(L.el.body).appendChild(h('div', { class: 'strip err', style: 'margin:16px' }, icon('alert'), h('pre', { text: err.message })));
      })
      .then(function () { L.el.refresh.firstChild.classList.remove('spin'); });
  }

  function keyOf(meta, row) {
    var key = {};
    meta.keys.forEach(function (k) { key[k] = row[meta.columns.findIndex(function (c) { return c.name === k; })]; });
    return key;
  }

  function renderRows(L, flashKey) {
    var meta = L.meta, data = L.data, perms = meta.permissions;
    var countTag = document.getElementById('countTag');
    if (countTag) countTag.textContent = nf.format(data.total) + (L.q ? ' Treffer' : ' Datensätze');

    var body = clear(L.el.body);
    var hasActions = perms.update || perms.delete;
    var table = h('table', { class: 'grid' });
    var tr = h('tr', {}, h('th', { class: 'rownum', text: '#' }));
    meta.columns.forEach(function (c) {
      var numeric = c.kind === 'integer' || c.kind === 'decimal';
      var th = h('th', {
        class: [c.sortable ? 'sortable' : '', L.sort === c.name ? 'sorted' : '', numeric ? 'num' : ''].join(' ').trim(),
        title: c.label + (c.nullable ? '' : ' · NOT NULL'),
      }, h('span', { class: 'th' }, c.key ? icon('key', 'icon-sm key') : null, c.name, icon(L.sort === c.name && L.dir === 'desc' ? 'down' : 'up', 'sort-ind')));
      if (c.sortable) th.addEventListener('click', function () {
        if (L.sort === c.name) L.dir = L.dir === 'asc' ? 'desc' : 'asc';
        else { L.sort = c.name; L.dir = 'asc'; }
        L.page = 1;
        loadRows();
      });
      tr.appendChild(th);
    });
    if (hasActions) tr.appendChild(h('th', { class: 'actions' }));
    table.appendChild(h('thead', {}, tr));

    var tbody = h('tbody');
    var offset = (data.page - 1) * data.size;
    data.rows.forEach(function (row, i) {
      var r = h('tr', { class: 'clickable', tabindex: '0' }, h('td', { class: 'rownum', text: String(offset + i + 1) }));
      row.forEach(function (v, ci) { r.appendChild(cell(v, meta.columns[ci])); });
      if (hasActions) {
        var act = h('div', { class: 'row-actions' });
        if (perms.update) act.appendChild(h('button', { type: 'button', title: 'Bearbeiten', 'aria-label': 'Bearbeiten', onclick: function (e) { e.stopPropagation(); openRecord('edit', row); } }, icon('edit')));
        if (perms.delete) act.appendChild(h('button', { type: 'button', class: 'del', title: 'Löschen', 'aria-label': 'Löschen', onclick: function (e) { e.stopPropagation(); deleteRecord(row); } }, icon('trash')));
        r.appendChild(h('td', { class: 'actions' }, act));
      }
      var open = function () { openRecord(perms.update ? 'edit' : 'view', row); };
      r.addEventListener('click', open);
      r.addEventListener('keydown', function (e) { if (e.key === 'Enter') open(); });
      if (flashKey && JSON.stringify(keyOf(meta, row)) === JSON.stringify(flashKey)) r.classList.add('flash');
      tbody.appendChild(r);
    });
    table.appendChild(tbody);
    body.appendChild(table);

    if (!data.rows.length) {
      body.appendChild(h('div', { class: 'empty' },
        h('div', { class: 'empty-icon' }, icon(L.q ? 'search' : 'table', 'icon')),
        h('strong', { text: L.q ? 'Keine Treffer' : 'Noch keine Datensätze' }),
        h('span', { text: L.q ? 'Für „' + L.q + '“ wurde nichts gefunden.' : perms.insert ? 'Lege mit „Anlegen“ den ersten Datensatz an.' : 'Diese Tabelle ist leer.' })));
    }

    // Pager
    var pages = Math.max(1, Math.ceil(data.total / data.size));
    var from = data.total ? offset + 1 : 0;
    var to = Math.min(offset + data.rows.length, data.total);
    var pager = clear(L.el.pager);
    pager.appendChild(h('span', { text: nf.format(from) + '–' + nf.format(to) + ' von ' + nf.format(data.total) }));
    pager.appendChild(h('div', { class: 'nav' },
      h('button', { class: 'btn btn-ghost btn-icon', type: 'button', title: 'Vorherige Seite', 'aria-label': 'Vorherige Seite', disabled: data.page <= 1, onclick: function () { L.page--; loadRows(); } }, icon('left')),
      h('span', { text: 'Seite ' + data.page + ' / ' + pages }),
      h('button', { class: 'btn btn-ghost btn-icon', type: 'button', title: 'Nächste Seite', 'aria-label': 'Nächste Seite', disabled: data.page >= pages, onclick: function () { L.page++; loadRows(); } }, icon('right'))));
  }

  // =========================================================================
  // Record drawer (object page): create / edit / view
  // =========================================================================

  var drawer = null;

  function toInputValue(v, c) {
    if (v === null || v === undefined) return '';
    if (c.kind === 'datetime') return String(v).replace(' ', 'T').replace(/\.\d+$/, '');
    if (c.kind === 'time') return String(v).replace(/\.\d+$/, '');
    if (c.kind === 'boolean') return v === true || v === 1 ? 'true' : 'false';
    if (c.kind === 'decimal') return String(v).replace('.', ',');
    return String(v);
  }

  function openRecord(mode, row) {
    var L = state.list;
    if (!L || !L.meta) return;
    var meta = L.meta;
    var key = row ? keyOf(meta, row) : null;
    var editing = mode === 'edit';
    var creating = mode === 'create';

    var fields = [];
    var form = h('form', { class: 'form', novalidate: true });

    meta.columns.forEach(function (c, idx) {
      var original = row ? toInputValue(row[idx], c) : '';
      var isNull = row ? row[idx] === null : true;
      var locked = c.readOnly || mode === 'view' || (editing && c.key);
      var wide = c.kind === 'longtext';
      var id = 'f_' + idx;
      var input;

      if (c.kind === 'boolean' && !c.nullable && !locked) {
        input = h('input', { type: 'checkbox', id: id, checked: original === 'true' });
      } else if (c.kind === 'boolean') {
        input = h('select', { id: id, disabled: locked },
          c.nullable ? h('option', { value: '', text: '– leer (NULL) –' }) : null,
          h('option', { value: 'true', text: 'Ja' }), h('option', { value: 'false', text: 'Nein' }));
        input.value = original;
      } else if (c.kind === 'longtext') {
        input = h('textarea', { id: id, rows: '3', readOnly: locked, maxLength: c.length || undefined });
        input.value = original;
      } else {
        var type = { date: 'date', datetime: 'datetime-local', time: 'time' }[c.kind] || 'text';
        input = h('input', {
          id: id, type: type, readOnly: locked,
          inputmode: c.kind === 'integer' ? 'numeric' : c.kind === 'decimal' ? 'decimal' : undefined,
          step: type === 'datetime-local' || type === 'time' ? '1' : undefined,
          maxLength: c.length && c.kind === 'text' ? c.length : undefined,
          autocomplete: 'off',
        });
        input.value = original;
      }
      if (creating && c.identity) input.placeholder = 'wird automatisch vergeben';
      else if (creating && c.computed) input.placeholder = 'wird berechnet';
      else if (creating && c.hasDefault) input.placeholder = 'Standardwert';
      else if (!locked && c.nullable) input.placeholder = 'leer = NULL';
      if (mode === 'view' && isNull && c.kind !== 'boolean') input.placeholder = 'NULL';

      var hintText = c.readOnly
        ? (c.identity ? 'Automatisch vergeben' : c.computed ? 'Berechnete Spalte' : 'Nicht bearbeitbar')
        : editing && c.key ? 'Schlüssel · nicht änderbar'
        : creating && c.hasDefault ? 'Leer lassen = Standardwert'
        : c.required ? 'Pflichtfeld' + (c.length ? ' · max. ' + c.length + ' Zeichen' : '')
        : c.length ? 'max. ' + c.length + ' Zeichen' : c.kind === 'decimal' ? 'Komma oder Punkt' : '';
      var hint = h('span', { class: 'hint', text: hintText });

      var control = input.type === 'checkbox'
        ? h('label', { class: 'switch' }, input, h('span', { class: 'track' }), h('span', { text: input.checked ? 'Ja' : 'Nein' }))
        : input;
      if (input.type === 'checkbox') input.addEventListener('change', function () { control.lastChild.textContent = input.checked ? 'Ja' : 'Nein'; });

      var field = h('div', { class: 'field' + (wide ? ' wide' : '') },
        h('label', { for: id }, c.key ? icon('key', 'icon-sm') : null, c.name, c.required && !locked ? h('span', { class: 'req', text: '*' }) : null, h('span', { class: 'type', text: c.label })),
        control, hint);
      form.appendChild(field);

      var f = { col: c, input: input, field: field, hint: hint, hintText: hintText, original: original, locked: locked };
      f.value = function () { return input.type === 'checkbox' ? (input.checked ? 'true' : 'false') : input.value; };
      var onChange = function () {
        field.classList.toggle('changed', editing && f.value() !== f.original);
        if (field.classList.contains('invalid')) validateField(f);
      };
      input.addEventListener('input', onChange);
      input.addEventListener('change', onChange);
      fields.push(f);
    });

    var title = creating ? 'Neuer Datensatz' : editing ? 'Datensatz bearbeiten' : 'Datensatz anzeigen';
    var subtitle = meta.schema + '.' + meta.name + (key ? ' · ' + Object.keys(key).map(function (k) { return k + ' = ' + key[k]; }).join(', ') : '');

    var notice = null;
    if (mode === 'view') {
      var why = meta.isView ? 'Ansichten können nicht bearbeitet werden.'
        : !meta.keys.length ? 'Die Tabelle hat keinen Primärschlüssel, darum kann ein Datensatz nicht eindeutig geändert werden.'
        : 'Bearbeiten ist nicht freigegeben. Dafür muss UPDATE in ALLOWED_STATEMENTS stehen.';
      notice = h('div', { class: 'strip info', style: 'margin-bottom:18px' }, icon('info'), h('span', { text: why }));
    }
    var errorBox = h('div', { class: 'strip err', style: 'margin-bottom:18px', hidden: true }, icon('alert'), h('pre'));

    var saveBtn = h('button', { class: 'btn btn-emph', type: 'button', onclick: function () { save(); } }, icon('check'), creating ? 'Anlegen' : 'Speichern', h('kbd', { text: 'Strg S' }));
    var foot = h('div', { class: 'drawer-foot' });
    if (editing && meta.permissions.delete) foot.appendChild(h('button', { class: 'btn btn-danger', type: 'button', title: 'Löschen', onclick: function () { deleteRecord(row, true); } }, icon('trash'), h('span', { class: 'btn-text', text: 'Löschen' })));
    foot.appendChild(h('div', { class: 'spacer' }));
    foot.appendChild(h('button', { class: 'btn', type: 'button', text: mode === 'view' ? 'Schließen' : 'Abbrechen', onclick: function () { closeDrawer(); } }));
    if (mode !== 'view') foot.appendChild(saveBtn);

    var scrim = h('div', { class: 'scrim', onclick: function () { closeDrawer(); } });
    var panel = h('aside', { class: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'drawer-head' },
        h('div', { class: 'title-icon' }, icon(creating ? 'plus' : editing ? 'edit' : 'view', 'icon')),
        h('div', {}, h('h2', { text: title }), h('p', { text: subtitle })),
        h('button', { class: 'btn btn-ghost btn-icon', type: 'button', title: 'Schließen (Esc)', 'aria-label': 'Schließen', onclick: function () { closeDrawer(); } }, icon('close'))),
      h('div', { class: 'drawer-body' }, notice, errorBox, form),
      foot);

    document.body.appendChild(scrim);
    document.body.appendChild(panel);
    state.drawerOpen = true;

    var onKey = function (e) {
      if (e.key === 'Escape') { e.preventDefault(); closeDrawer(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); if (mode !== 'view') save(); }
    };
    document.addEventListener('keydown', onKey);

    drawer = {
      scrim: scrim, panel: panel, onKey: onKey,
      dirty: function () { return mode !== 'view' && fields.some(function (f) { return !f.locked && f.value() !== f.original; }); },
    };

    var first = fields.find(function (f) { return !f.locked; });
    setTimeout(function () { (first ? first.input : panel.querySelector('button')).focus(); }, 30);

    function validateField(f) {
      var c = f.col, v = f.value().trim(), msg = '';
      if (f.locked) return true;
      if (!v && c.required && c.kind !== 'boolean') msg = 'Pflichtfeld – bitte ausfüllen';
      else if (v && c.kind === 'integer' && !/^-?\d+$/.test(v)) msg = 'Bitte eine ganze Zahl eingeben';
      else if (v && c.kind === 'decimal' && !/^-?\d+([.,]\d+)?$/.test(v.replace(/\s/g, ''))) msg = 'Bitte eine Zahl eingeben (z. B. 12,50)';
      else if (c.length && f.value().length > c.length) msg = 'Höchstens ' + c.length + ' Zeichen';
      f.field.classList.toggle('invalid', !!msg);
      f.hint.textContent = msg || f.hintText;
      return !msg;
    }

    function save() {
      var ok = fields.map(validateField).every(Boolean);
      if (!ok) {
        var bad = fields.find(function (f) { return f.field.classList.contains('invalid'); });
        if (bad) bad.input.focus();
        return;
      }
      var values = {};
      fields.forEach(function (f) {
        if (f.locked) return;
        var v = f.value();
        if (editing && v === f.original) return;
        if (creating && v === '' && (f.col.hasDefault || f.col.nullable)) return;
        values[f.col.name] = v === '' && f.col.nullable ? null : v;
      });
      if (editing && !Object.keys(values).length) { closeDrawer(true); toast('Keine Änderungen.'); return; }
      if (creating && !Object.keys(values).length && fields.some(function (f) { return !f.locked; })) {
        errorBox.hidden = false;
        errorBox.lastChild.textContent = 'Bitte mindestens ein Feld ausfüllen.';
        return;
      }

      saveBtn.disabled = true;
      errorBox.hidden = true;
      var req = creating
        ? api('/rows', { method: 'POST', body: { db: state.db, schema: meta.schema, table: meta.name, values: values } })
        : api('/rows', { method: 'PUT', body: { db: state.db, schema: meta.schema, table: meta.name, key: key, values: values } });
      req.then(function (res) {
        closeDrawer(true);
        toast(creating ? 'Datensatz angelegt.' : 'Änderungen gespeichert.');
        if (creating) bumpCount(meta, 1);
        loadRows(creating ? res.key : key);
      }).catch(function (err) {
        errorBox.hidden = false;
        errorBox.lastChild.textContent = err.message;
        saveBtn.disabled = false;
        panel.querySelector('.drawer-body').scrollTop = 0;
      });
    }
  }

  function closeDrawer(force) {
    if (!drawer) return;
    if (!force && drawer.dirty()) {
      confirmDialog({ title: 'Änderungen verwerfen?', text: 'Du hast ungespeicherte Änderungen. Wirklich schließen?', ok: 'Verwerfen', danger: true })
        .then(function (yes) { if (yes) closeDrawer(true); });
      return;
    }
    document.removeEventListener('keydown', drawer.onKey);
    drawer.scrim.remove();
    drawer.panel.remove();
    drawer = null;
    state.drawerOpen = false;
  }

  function deleteRecord(row, fromDrawer) {
    var L = state.list, meta = L.meta;
    var key = keyOf(meta, row);
    var keyText = Object.keys(key).map(function (k) { return k + ' = ' + key[k]; }).join(', ');
    confirmDialog({
      title: 'Datensatz löschen?',
      text: meta.schema + '.' + meta.name + ' · ' + keyText + ' wird endgültig gelöscht. Das kann nicht rückgängig gemacht werden.',
      ok: 'Löschen', danger: true,
    }).then(function (yes) {
      if (!yes) return;
      return api('/rows', { method: 'DELETE', body: { db: state.db, schema: meta.schema, table: meta.name, key: key } }).then(function () {
        if (fromDrawer) closeDrawer(true);
        toast('Datensatz gelöscht.');
        bumpCount(meta, -1);
        loadRows();
      });
    }).catch(function (err) { toast(err.message, 'err'); });
  }

  function bumpCount(meta, delta) {
    var t = state.tables.find(function (x) { return x.schema === meta.schema && x.name === meta.name; });
    if (t && t.rows !== null) { t.rows = Math.max(0, t.rows + delta); renderNav(); }
  }

  // =========================================================================
  // SQL console
  // =========================================================================

  // =========================================================================
  // Dashboard: Einnahmen und Kennzahlen
  // =========================================================================

  var SVGNS_D = 'http://www.w3.org/2000/svg';
  function svg(tag, attrs) {
    var n = document.createElementNS(SVGNS_D, tag);
    Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
    return n;
  }
  var eurFmt = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
  var eurShort = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
  function niceMax(v) {
    if (v <= 0) return 10;
    var p = Math.pow(10, Math.floor(Math.log10(v))), f = v / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  }
  function dayLabel(iso) { var d = iso.split('-'); return Number(d[2]) + '.' + Number(d[1]) + '.'; }

  // Säulendiagramm Umsatz pro Tag, mit Tooltip beim Darüberfahren
  function dayChart(holder, data) {
    var W = Math.max(320, holder.clientWidth), H = 240, m = { t: 16, r: 8, b: 28, l: 56 };
    var iw = W - m.l - m.r, ih = H - m.t - m.b;
    var max = niceMax(Math.max.apply(null, data.map(function (d) { return d.umsatz; })));
    var chart = svg('svg', { width: W, height: H, class: 'chart', role: 'img', 'aria-label': 'Umsatz pro Tag' });
    for (var i = 0; i <= 4; i++) {
      var v = max * i / 4, y = m.t + ih - ih * i / 4;
      chart.appendChild(svg('line', { x1: m.l, x2: W - m.r, y1: y, y2: y, class: i ? 'grid' : 'axis' }));
      var t = svg('text', { x: m.l - 8, y: y + 4, class: 'tick', 'text-anchor': 'end' }); t.textContent = eurShort.format(v); chart.appendChild(t);
    }
    var step = iw / data.length, bw = Math.max(4, Math.min(36, step - 2));
    var every = Math.ceil(data.length / Math.floor(iw / 44));
    var tip = h('div', { class: 'chart-tip', hidden: true });
    data.forEach(function (d, i) {
      var x = m.l + i * step + (step - bw) / 2, bh = max ? ih * d.umsatz / max : 0;
      if (bh > 0) {
        var r = Math.min(4, bw / 2, bh);
        var top = m.t + ih - bh;
        chart.appendChild(svg('path', { class: 'bar', d: 'M' + x + ',' + (m.t + ih) + 'V' + (top + r) + 'Q' + x + ',' + top + ' ' + (x + r) + ',' + top + 'H' + (x + bw - r) + 'Q' + (x + bw) + ',' + top + ' ' + (x + bw) + ',' + (top + r) + 'V' + (m.t + ih) + 'Z' }));
      }
      if (i % every === 0 || i === data.length - 1) {
        var lt = svg('text', { x: x + bw / 2, y: H - 8, class: 'tick', 'text-anchor': 'middle' }); lt.textContent = dayLabel(d.tag); chart.appendChild(lt);
      }
      var hit = svg('rect', { x: m.l + i * step, y: m.t, width: step, height: ih, class: 'hit' });
      hit.addEventListener('mouseenter', function () {
        tip.hidden = false;
        clear(tip).appendChild(h('strong', { text: dayLabel(d.tag) }));
        tip.appendChild(h('span', { text: eurFmt.format(d.umsatz) + ' · ' + d.bestellungen + (d.bestellungen === 1 ? ' Bestellung' : ' Bestellungen') }));
        var left = Math.min(W - 170, Math.max(0, x + bw / 2 - 80));
        tip.style.left = left + 'px';
        tip.style.top = Math.max(0, m.t + ih - bh - 54) + 'px';
        hit.classList.add('on');
      });
      hit.addEventListener('mouseleave', function () { tip.hidden = true; hit.classList.remove('on'); });
      chart.appendChild(hit);
    });
    clear(holder).appendChild(chart);
    holder.appendChild(tip);
  }

  // Waagrechte Balken mit Beschriftung links und Wert rechts
  function hbars(rows, label, value, fmt) {
    var max = Math.max.apply(null, rows.map(value).concat([0])) || 1;
    if (!rows.length) return h('div', { class: 'empty small' }, h('span', { text: 'Noch keine Daten.' }));
    return h('div', { class: 'hbars' }, rows.map(function (r) {
      var fill = h('span', { class: 'hbar-fill' });
      fill.style.width = Math.max(2, 100 * value(r) / max) + '%';
      return h('div', { class: 'hbar', title: label(r) + ': ' + fmt(r) },
        h('span', { class: 'hbar-label', text: label(r) }),
        h('span', { class: 'hbar-track' }, fill),
        h('span', { class: 'hbar-value', text: fmt(r) }));
    }));
  }

  function renderDashboard() {
    var p = page();
    state.list = null;
    var days = Number(load('dashDays')) || 14;
    p.appendChild(crumbs([{ label: 'Startseite', hash: '#/' }, { label: 'Dashboard' }]));
    var sub = h('div', { class: 'page-sub' });
    var range = h('div', { class: 'seg', role: 'group', 'aria-label': 'Zeitraum' });
    [7, 14, 30, 90].forEach(function (d) {
      var b = h('button', { type: 'button', class: d === days ? 'on' : '', text: d + ' Tage' });
      b.addEventListener('click', function () { days = d; store('dashDays', String(d)); Array.prototype.forEach.call(range.children, function (x) { x.classList.toggle('on', x === b); }); loadDash(); });
      range.appendChild(b);
    });
    var reload = h('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { loadDash(); } }, icon('refresh'), 'Aktualisieren');
    p.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'page-title' }, h('div', { class: 'title-icon' }, icon('chart', 'icon')), h('div', {}, h('h1', { text: 'Dashboard' }), sub)),
      h('div', { class: 'page-actions' }, range, reload)));
    var body = h('div', { class: 'dash' }, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { text: 'Lade Kennzahlen …' }))));
    p.appendChild(body);

    function kpi(label, value, note, href) {
      var el = h(href ? 'a' : 'div', { class: 'kpi', href: href || null },
        h('span', { class: 'kpi-label', text: label }), h('span', { class: 'kpi-value', text: value }), note ? h('span', { class: 'kpi-note', text: note }) : null);
      return el;
    }

    function loadDash() {
      reload.disabled = true;
      api('/dashboard?days=' + days).then(function (d) {
        var k = d.kennzahlen;
        clear(sub).appendChild(h('span', { class: 'tag', text: d.db }));
        sub.appendChild(h('span', { class: 'tag info', text: 'letzte ' + d.days + ' Tage' }));
        clear(body);
        body.appendChild(h('div', { class: 'kpis' },
          kpi('Umsatz', eurFmt.format(k.umsatzZeitraum), 'gesamt ' + eurFmt.format(k.umsatz)),
          kpi('Bestellungen', nf.format(k.bestellungenZeitraum), 'gesamt ' + nf.format(k.bestellungen)),
          kpi('Ø Bestellwert', eurFmt.format(k.durchschnitt), 'davon Zeitfenster-Aufpreise ' + eurFmt.format(k.aufpreise)),
          kpi('Offene Aufträge', nf.format(k.offen), nf.format(k.abgeschlossen) + ' abgeschlossen', '#/auftraege'),
          kpi('Kunden', nf.format(k.kunden), nf.format(k.konten) + ' mit Kundenkonto')));

        var dayHolder = h('div', { class: 'chart-box' });
        var table = h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, h('th', { text: 'Tag' }), h('th', { class: 'num', text: 'Bestellungen' }), h('th', { class: 'num', text: 'Umsatz' }))),
          h('tbody', {}, d.proTag.slice().reverse().filter(function (x) { return x.bestellungen; }).map(function (x) {
            return h('tr', {}, h('td', { text: fmtDate(x.tag) }), h('td', { class: 'num', text: String(x.bestellungen) }), h('td', { class: 'num', text: eurFmt.format(x.umsatz) }));
          })));
        body.appendChild(h('div', { class: 'card span-2' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Umsatz pro Tag' }), h('span', { class: 'count', text: eurFmt.format(k.umsatzZeitraum) })),
          dayHolder,
          h('details', { class: 'as-table' }, h('summary', { text: 'Als Tabelle anzeigen' }), h('div', { class: 'table-wrap' }, table))));

        body.appendChild(h('div', { class: 'card' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Top-Produkte' }), h('span', { class: 'count', text: 'nach Stück' })),
          hbars(d.topProdukte, function (r) { return r.name; }, function (r) { return r.menge; }, function (r) { return r.menge + ' Stk · ' + eurFmt.format(r.umsatz); })));

        body.appendChild(h('div', { class: 'card' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Umsatz nach Lieferort' })),
          hbars(d.orte, function (r) { return r.ort; }, function (r) { return r.umsatz; }, function (r) { return eurFmt.format(r.umsatz); })));

        var total = d.zahlung.reduce(function (n, z) { return n + z.umsatz; }, 0) || 1;
        var stack = h('div', { class: 'stack' });
        var legend = h('div', { class: 'legend' });
        d.zahlung.forEach(function (z, i) {
          var seg = h('span', { class: 'stack-seg c' + (i % 2 + 1), title: z.art + ': ' + eurFmt.format(z.umsatz) });
          seg.style.flexGrow = String(z.umsatz || 0.0001);
          stack.appendChild(seg);
          legend.appendChild(h('span', { class: 'legend-item' }, h('span', { class: 'swatch c' + (i % 2 + 1) }),
            h('span', { text: z.art + ': ' + eurFmt.format(z.umsatz) + ' (' + Math.round(100 * z.umsatz / total) + ' %, ' + z.bestellungen + ' Best.)' })));
        });
        body.appendChild(h('div', { class: 'card' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Zahlungsart' })),
          d.zahlung.length ? h('div', { class: 'stack-box' }, stack, legend) : h('div', { class: 'empty small' }, h('span', { text: 'Noch keine Daten.' }))));

        dayChart(dayHolder, d.proTag);
        var redraw = debounce(function () { if (document.body.contains(dayHolder)) dayChart(dayHolder, d.proTag); else window.removeEventListener('resize', redraw); }, 150);
        window.addEventListener('resize', redraw);
      }).catch(function (e) {
        clear(body).appendChild(h('div', { class: 'card' }, h('div', { class: 'empty' }, icon('alert', 'icon'), h('strong', { text: 'Dashboard konnte nicht geladen werden' }), h('span', { text: e.message }))));
      }).then(function () { reload.disabled = false; });
    }
    loadDash();
  }

  // =========================================================================
  // Aufträge: Shop-Bestellungen abschließen
  // =========================================================================

  function renderOrders() {
    var p = page();
    state.list = null;
    p.appendChild(crumbs([{ label: 'Startseite', hash: '#/' }, { label: 'Aufträge' }]));
    var sub = h('div', { class: 'page-sub' });
    var reload = h('button', { class: 'btn btn-ghost', type: 'button', onclick: function () { loadOrders(); } }, icon('refresh'), 'Aktualisieren');
    p.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'page-title' },
        h('div', { class: 'title-icon' }, icon('orders', 'icon')),
        h('div', {}, h('h1', { text: 'Aufträge' }), sub)),
      h('div', { class: 'page-actions' }, reload)));
    var body = h('div', { class: 'orders' }, h('div', { class: 'card' }, h('div', { class: 'empty' }, h('span', { text: 'Lade Aufträge …' }))));
    p.appendChild(body);

    var money = new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' });
    var day = function (v) { return v ? fmtDate(String(v).slice(0, 10)) : '–'; };

    function table(rows, done) {
      if (!rows.length) return h('div', { class: 'empty' }, h('span', { text: done ? 'Noch nichts abgeschlossen.' : 'Keine offenen Aufträge.' }));
      var cols = ['Nr', 'Termin', 'Ort', 'Kunde', 'Positionen', 'Betrag', 'Zahlung', ''];
      var t = h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, cols.map(function (c) { return h('th', { class: c === 'Betrag' ? 'num' : '', text: c }); }))));
      var tb = h('tbody');
      rows.forEach(function (r) {
        var btn = h('button', { class: 'btn ' + (done ? 'btn-ghost' : 'btn-emph'), type: 'button' },
          icon(done ? 'refresh' : 'check', 'icon-sm'), done ? 'Wieder öffnen' : 'Abschließen');
        btn.addEventListener('click', function () {
          btn.disabled = true;
          api('/auftraege/' + encodeURIComponent(r.Nr) + '/status', { method: 'POST', body: { status: done ? 'offen' : 'abgeschlossen' } })
            .then(function () { toast('Auftrag ' + r.Nr + (done ? ' wieder offen' : ' abgeschlossen')); loadOrders(); })
            .catch(function (e) { btn.disabled = false; toast(e.message, 'err'); });
        });
        tb.appendChild(h('tr', { class: done ? 'done' : '' },
          h('td', { text: '#' + r.Nr }),
          h('td', { text: day(r.Lieferdatum) + ', ' + (r.Uhrzeit || '–') }),
          h('td', {}, h('div', { text: r.Ort || '–' }), h('small', { class: 'muted', text: r.Zeitfenster || '' })),
          h('td', { text: r.Kunde || '–' }),
          h('td', { text: r.Positionen || '–' }),
          h('td', { class: 'num', text: r.Gesamtbetrag !== null && r.Gesamtbetrag !== undefined ? money.format(r.Gesamtbetrag) : '–' }),
          h('td', { text: r.Zahlungsart || 'Bar' }),
          h('td', { class: 'actions' }, btn)));
      });
      t.appendChild(tb);
      return h('div', { class: 'table-wrap' }, t);
    }

    function loadOrders() {
      reload.disabled = true;
      api('/auftraege').then(function (d) {
        var open = d.rows.filter(function (r) { return r.Status !== 'abgeschlossen'; });
        var done = d.rows.filter(function (r) { return r.Status === 'abgeschlossen'; });
        clear(sub).appendChild(h('span', { class: 'tag', text: d.db }));
        sub.appendChild(h('span', { class: 'tag warn', text: open.length + ' offen' }));
        sub.appendChild(h('span', { class: 'tag ok', text: done.length + ' abgeschlossen' }));
        clear(body).appendChild(h('div', { class: 'card' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Offen' }), h('span', { class: 'count', text: String(open.length) })), table(open, false)));
        body.appendChild(h('div', { class: 'card done-card' },
          h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Abgeschlossen' }), h('span', { class: 'count', text: String(done.length) })), table(done, true)));
      }).catch(function (e) {
        clear(body).appendChild(h('div', { class: 'card' }, h('div', { class: 'empty' }, icon('alert', 'icon'), h('strong', { text: 'Aufträge konnten nicht geladen werden' }), h('span', { text: e.message }))));
      }).then(function () { reload.disabled = false; });
    }
    loadOrders();
  }

  function renderConsole() {
    var p = page();
    state.list = null;
    p.appendChild(crumbs([{ label: 'Startseite', hash: '#/' }, { label: 'SQL-Konsole' }]));
    p.appendChild(h('div', { class: 'page-head' },
      h('div', { class: 'page-title' },
        h('div', { class: 'title-icon' }, icon('code', 'icon')),
        h('div', {}, h('h1', { text: 'SQL-Konsole' }),
          h('div', { class: 'page-sub' }, h('span', { class: 'tag', text: state.db || '–' }), state.me.allowedStatements.map(function (s) { return h('span', { class: 'tag ok', text: s }); }))))));

    var editor = h('textarea', { spellcheck: false, 'aria-label': 'SQL-Editor', placeholder: 'SQL-Anweisung eingeben …' });
    editor.value = state.consoleSql;
    var gutter = h('div', { class: 'gutter', 'aria-hidden': 'true' });
    var runLabel = h('span', { text: 'Ausführen' });
    var runBtn = h('button', { class: 'btn btn-emph', type: 'button' }, icon('play'), runLabel, h('kbd', { text: 'Strg ↵' }));
    var clearBtn = h('button', { class: 'btn btn-ghost', type: 'button' }, icon('close'), 'Leeren');

    var tabs = h('div', { class: 'tabs', role: 'tablist' });
    var meta = h('div', { class: 'meta' });
    var csvBtn = h('button', { class: 'btn btn-ghost', type: 'button', hidden: true }, icon('download'), 'CSV');
    var result = h('div', { class: 'table-wrap' },
      h('div', { class: 'empty' }, h('div', { class: 'empty-icon' }, icon('code', 'icon')), h('strong', { text: 'Noch keine Ergebnisse' }), h('span', { text: 'Schreibe eine Abfrage und drücke Strg + Enter.' })));

    p.appendChild(h('div', { class: 'console-grid' },
      h('div', { class: 'card' },
        h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Abfrage' }), h('div', { class: 'spacer' }), clearBtn, runBtn),
        h('div', { class: 'code' }, gutter, editor)),
      h('div', { class: 'card' },
        h('div', { class: 'toolbar' }, h('span', { class: 'title', text: 'Ergebnis' }), tabs, h('div', { class: 'spacer' }), meta, csvBtn),
        result)));

    var last = null, active = 0;

    function updateGutter() {
      var n = editor.value.split('\n').length, out = '';
      for (var i = 1; i <= n; i++) out += i + '\n';
      gutter.textContent = out;
      gutter.scrollTop = editor.scrollTop;
    }
    updateGutter();
    editor.addEventListener('input', function () { state.consoleSql = editor.value; updateGutter(); });
    editor.addEventListener('scroll', function () { gutter.scrollTop = editor.scrollTop; });
    editor.addEventListener('keydown', function (e) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); }
      else if (e.key === 'Tab' && !e.shiftKey) { e.preventDefault(); editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end'); updateGutter(); }
    });
    clearBtn.addEventListener('click', function () { editor.value = ''; state.consoleSql = ''; updateGutter(); editor.focus(); });
    runBtn.addEventListener('click', run);
    csvBtn.addEventListener('click', function () {
      if (last) downloadCsv('ergebnis', last.resultSets[active].columns, last.resultSets[active].rows);
    });
    setTimeout(function () { editor.focus(); }, 30);

    function addMeta(label, value) { meta.appendChild(h('span', {}, h('b', { text: value }), ' ' + label)); }

    function showSet(i) {
      active = i;
      var rs = last.resultSets[i];
      Array.prototype.forEach.call(tabs.children, function (t, j) { t.classList.toggle('active', i === j); });
      clear(meta);
      addMeta('Zeilen', nf.format(rs.totalRows));
      addMeta('Spalten', String(rs.columns.length));
      addMeta('ms', String(last.durationMs));
      csvBtn.hidden = !rs.rows.length;
      clear(result);
      var table = h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', { class: 'rownum', text: '#' }), rs.columns.map(function (c) { return h('th', { text: c || '(ohne Name)' }); }))),
        h('tbody', {}, rs.rows.map(function (row, r) { return h('tr', {}, h('td', { class: 'rownum', text: String(r + 1) }), row.map(function (v) { return cell(v); })); })));
      result.appendChild(table);
      if (!rs.rows.length) result.appendChild(h('div', { class: 'empty' }, h('strong', { text: 'Keine Zeilen' })));
      if (rs.truncated) result.appendChild(h('div', { class: 'strip warn', style: 'margin:12px' }, icon('info'), h('span', { text: 'Es werden die ersten ' + nf.format(rs.rows.length) + ' von ' + nf.format(rs.totalRows) + ' Zeilen angezeigt.' })));
    }

    function run() {
      var text = editor.value;
      if (!text.trim() || runBtn.disabled) return;
      runBtn.disabled = true;
      runLabel.textContent = 'Läuft …';
      api('/query', { method: 'POST', body: { sql: text, db: state.db } }).then(function (data) {
        last = data;
        clear(tabs);
        clear(meta);
        csvBtn.hidden = true;
        if (!data.resultSets.length) {
          var affected = (data.rowsAffected || []).reduce(function (a, b) { return a + b; }, 0);
          clear(result).appendChild(h('div', { class: 'strip info', style: 'margin:16px' }, icon('check'), h('span', { text: 'Anweisung ausgeführt · ' + affected + ' Zeile(n) betroffen' })));
          addMeta('ms', String(data.durationMs));
          if (affected) loadOverview();
          return;
        }
        if (data.resultSets.length > 1) data.resultSets.forEach(function (rs, i) {
          tabs.appendChild(h('button', { class: 'tab', type: 'button', text: 'Ergebnis ' + (i + 1), onclick: function () { showSet(i); } }));
        });
        showSet(0);
      }).catch(function (err) {
        last = null;
        clear(tabs); clear(meta); csvBtn.hidden = true;
        clear(result).appendChild(h('div', { class: 'strip err', style: 'margin:16px' }, icon('alert'), h('pre', { text: err.message })));
      }).then(function () {
        runBtn.disabled = false;
        runLabel.textContent = 'Ausführen';
      });
    }
  }

  // =========================================================================
  // Start
  // =========================================================================

  renderLoading();
  api('/me').then(function (me) {
    state.me = me;
    var initial = (me.user || '?').charAt(0).toUpperCase();
    $('avatar').textContent = initial;
    $('menuAvatar').textContent = initial;
    $('menuUser').textContent = me.user;
    return loadDatabases();
  }).catch(function (err) { toast(err.message, 'err'); });
})();
