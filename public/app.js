(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var dbSelect = $('dbSelect');
  var tableList = $('tableList');
  var tableFilter = $('tableFilter');
  var tableCount = $('tableCount');
  var editor = $('editor');
  var gutter = $('gutter');
  var runBtn = $('runBtn');
  var runLabel = $('runLabel');
  var result = $('result');
  var tabs = $('tabs');
  var meta = $('meta');
  var csvBtn = $('csvBtn');
  var conn = $('conn');
  var connLabel = $('connLabel');
  var statusBtn = $('statusBtn');
  var statusPopover = $('statusPopover');

  var STORAGE_KEY = 'dbbrowser.db';
  var currentDb = '';
  var tables = [];
  var activeTable = '';
  var lastResult = null;
  var activeSet = 0;

  // ---------------- Helpers ----------------

  function api(path, options) {
    options = options || {};
    var init = { method: options.method || 'GET', headers: {}, credentials: 'same-origin' };
    if (options.body) {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    return fetch('/api' + path, init).then(function (res) {
      if (res.status === 401) {
        location.href = '/';
        throw new Error('Nicht angemeldet.');
      }
      return res.json().catch(function () { return {}; }).then(function (data) {
        if (!res.ok) throw new Error(data.error || 'Fehler ' + res.status);
        return data;
      });
    });
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name, cls) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('class', cls || 'icon-sm');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(ns, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  function quoteIdent(name) {
    return '[' + String(name).replace(/\]/g, ']]') + ']';
  }

  function setConnected(ok, text) {
    connLabel.textContent = text;
    conn.classList.toggle('off', !ok);
  }

  function savePref(db) { try { localStorage.setItem(STORAGE_KEY, db); } catch (e) { /* ignore */ } }
  function loadPref() { try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } }

  // ---------------- Editor ----------------

  function updateGutter() {
    var lines = editor.value.split('\n').length;
    var out = '';
    for (var i = 1; i <= lines; i++) out += i + '\n';
    gutter.textContent = out;
    gutter.scrollTop = editor.scrollTop;
  }

  editor.addEventListener('input', updateGutter);
  editor.addEventListener('scroll', function () { gutter.scrollTop = editor.scrollTop; });
  editor.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      editor.setRangeText('    ', editor.selectionStart, editor.selectionEnd, 'end');
      updateGutter();
    } else if (e.key === 'Escape') {
      editor.blur();
    }
  });

  $('clearBtn').addEventListener('click', function () {
    editor.value = '';
    updateGutter();
    editor.focus();
  });

  // ---------------- Databases & tables ----------------

  function loadDatabases(defaultDb) {
    return api('/databases').then(function (data) {
      dbSelect.innerHTML = '';
      data.databases.forEach(function (name) {
        var opt = el('option', '', name);
        opt.value = name;
        dbSelect.appendChild(opt);
      });
      var preferred = loadPref();
      var pick = [preferred, defaultDb, data.databases[0]].find(function (n) {
        return n && data.databases.indexOf(n) !== -1;
      });
      if (!pick) {
        setConnected(true, 'Verbunden');
        showTreeMessage('Keine Datenbanken gefunden.');
        return;
      }
      dbSelect.value = pick;
      return selectDatabase(pick);
    }).catch(function (err) {
      setConnected(false, 'Nicht verbunden');
      showTreeMessage(err.message);
      showError(err.message);
    });
  }

  function selectDatabase(name) {
    currentDb = name;
    activeTable = '';
    savePref(name);
    setConnected(true, name);
    return loadTables();
  }

  function showTreeMessage(text) {
    tableList.innerHTML = '';
    tableList.appendChild(el('div', 'tree-msg', text));
    tableCount.textContent = '0';
  }

  function loadTables() {
    var refresh = $('refreshBtn');
    refresh.classList.add('spinning');
    showTreeMessage('Lade Tabellen …');
    return api('/tables?db=' + encodeURIComponent(currentDb)).then(function (data) {
      tables = data.tables;
      renderTables();
    }).catch(function (err) {
      tables = [];
      showTreeMessage(err.message);
    }).then(function () {
      refresh.classList.remove('spinning');
    });
  }

  function renderTables() {
    var q = tableFilter.value.trim().toLowerCase();
    var visible = tables.filter(function (t) {
      return !q || (t.schema + '.' + t.name).toLowerCase().indexOf(q) !== -1;
    });
    tableCount.textContent = String(tables.length);
    tableList.innerHTML = '';

    if (!tables.length) return showTreeMessage('Keine Tabellen vorhanden.');
    if (!visible.length) {
      tableList.appendChild(el('div', 'tree-msg', 'Keine Treffer für „' + tableFilter.value + '“.'));
      return;
    }

    [
      { label: 'Tabellen', items: visible.filter(function (t) { return !t.view; }), icon: 'table' },
      { label: 'Ansichten', items: visible.filter(function (t) { return t.view; }), icon: 'view' },
    ].forEach(function (group) {
      if (!group.items.length) return;
      tableList.appendChild(el('div', 'tree-group', group.label));
      var ul = el('ul');
      group.items.forEach(function (t) {
        var key = t.schema + '.' + t.name;
        var li = el('li');
        var btn = el('button', 'tree-item' + (key === activeTable ? ' active' : ''));
        btn.type = 'button';
        btn.title = key;
        btn.appendChild(icon(group.icon));
        var name = el('span', 'name');
        name.appendChild(el('span', 'schema', t.schema + '.'));
        name.appendChild(document.createTextNode(t.name));
        btn.appendChild(name);
        btn.addEventListener('click', function () {
          activeTable = key;
          renderTables();
          editor.value = 'SELECT TOP (100) *\nFROM ' + quoteIdent(t.schema) + '.' + quoteIdent(t.name) + ';';
          updateGutter();
          runQuery();
        });
        li.appendChild(btn);
        ul.appendChild(li);
      });
      tableList.appendChild(ul);
    });
  }

  tableFilter.addEventListener('input', renderTables);
  dbSelect.addEventListener('change', function () { selectDatabase(dbSelect.value); });
  $('refreshBtn').addEventListener('click', loadTables);

  // ---------------- Results ----------------

  function resetResultBar() {
    tabs.innerHTML = '';
    meta.innerHTML = '';
    csvBtn.hidden = true;
  }

  function addMeta(label, value) {
    var span = el('span');
    span.appendChild(el('b', '', value));
    span.appendChild(document.createTextNode(' ' + label));
    meta.appendChild(span);
  }

  function showError(message) {
    lastResult = null;
    resetResultBar();
    result.innerHTML = '';
    var box = el('div', 'alert-box');
    box.appendChild(icon('alert', 'icon'));
    box.appendChild(el('pre', '', message));
    result.appendChild(box);
  }

  function renderResult(data) {
    lastResult = data;
    activeSet = 0;
    resetResultBar();

    var affected = (data.rowsAffected || []).reduce(function (a, b) { return a + b; }, 0);
    if (!data.resultSets.length) {
      result.innerHTML = '';
      var ok = el('div', 'success-box');
      ok.appendChild(icon('check', 'icon'));
      ok.appendChild(el('span', '', 'Anweisung erfolgreich ausgeführt · ' + affected + ' Zeile(n) betroffen'));
      result.appendChild(ok);
      addMeta('ms', String(data.durationMs));
      return;
    }

    if (data.resultSets.length > 1) {
      data.resultSets.forEach(function (rs, i) {
        var tab = el('button', 'tab', 'Ergebnis ' + (i + 1));
        tab.type = 'button';
        tab.setAttribute('role', 'tab');
        tab.addEventListener('click', function () { showSet(i); });
        tabs.appendChild(tab);
      });
    }
    showSet(0);
  }

  function showSet(index) {
    var data = lastResult;
    var rs = data.resultSets[index];
    activeSet = index;

    Array.prototype.forEach.call(tabs.children, function (t, i) {
      t.classList.toggle('active', i === index);
      t.setAttribute('aria-selected', String(i === index));
    });

    meta.innerHTML = '';
    addMeta('Zeilen', rs.totalRows.toLocaleString('de-AT'));
    addMeta('Spalten', String(rs.columns.length));
    addMeta('ms', String(data.durationMs));
    csvBtn.hidden = !rs.rows.length;

    result.innerHTML = '';
    var table = el('table', 'grid');
    var thead = el('thead');
    var tr = el('tr');
    tr.appendChild(el('th', 'rownum', '#'));
    rs.columns.forEach(function (c) { tr.appendChild(el('th', '', c || '(ohne Name)')); });
    thead.appendChild(tr);
    table.appendChild(thead);

    var tbody = el('tbody');
    rs.rows.forEach(function (row, r) {
      var line = el('tr');
      line.appendChild(el('td', 'rownum', String(r + 1)));
      row.forEach(function (v) {
        var td;
        if (v === null) td = el('td', 'null', 'NULL');
        else if (typeof v === 'number') td = el('td', 'num', String(v));
        else td = el('td', '', String(v));
        if (v !== null) td.title = String(v);
        line.appendChild(td);
      });
      tbody.appendChild(line);
    });
    table.appendChild(tbody);
    result.appendChild(table);

    if (!rs.rows.length) {
      var empty = el('div', 'empty');
      empty.appendChild(el('strong', '', 'Keine Zeilen'));
      empty.appendChild(el('span', '', 'Die Abfrage hat keine Daten zurückgegeben.'));
      result.appendChild(empty);
    }
    if (rs.truncated) {
      result.appendChild(el('div', 'truncated-note', 'Es werden die ersten ' + rs.rows.length.toLocaleString('de-AT') + ' von ' + rs.totalRows.toLocaleString('de-AT') + ' Zeilen angezeigt.'));
    }
    result.scrollTop = 0;
  }

  csvBtn.addEventListener('click', function () {
    if (!lastResult) return;
    var rs = lastResult.resultSets[activeSet];
    var esc = function (v) {
      if (v === null || v === undefined) return '';
      var s = String(v);
      return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    var lines = [rs.columns.map(esc).join(';')].concat(rs.rows.map(function (r) { return r.map(esc).join(';'); }));
    var blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (activeTable || currentDb || 'ergebnis').replace(/[^\w.-]+/g, '_') + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
  });

  function runQuery() {
    var sqlText = editor.value;
    if (!sqlText.trim() || runBtn.disabled) return;
    runBtn.disabled = true;
    runLabel.textContent = 'Läuft …';
    api('/query', { method: 'POST', body: { sql: sqlText, db: currentDb } })
      .then(renderResult)
      .catch(function (err) { showError(err.message); })
      .then(function () {
        runBtn.disabled = false;
        runLabel.textContent = 'Ausführen';
      });
  }
  runBtn.addEventListener('click', runQuery);

  // ---------------- Account / status menu ----------------

  function toggleStatus(show) {
    var open = show !== undefined ? show : statusPopover.hidden;
    statusPopover.hidden = !open;
    statusBtn.setAttribute('aria-expanded', String(open));
    if (!open) return;
    var list = $('statusList');
    list.innerHTML = '';
    list.appendChild(el('dt', '', 'Status'));
    list.appendChild(el('dd', '', 'Prüfe …'));
    api('/status').then(function (s) {
      list.innerHTML = '';
      [
        ['Status', 'Verbunden · ' + s.latencyMs + ' ms'],
        ['Server', s.serverName],
        ['Version', s.version],
        ['Edition', s.edition],
        ['SQL-Login', s.login],
        ['Datenbank', currentDb || '–'],
      ].forEach(function (p) {
        list.appendChild(el('dt', '', p[0]));
        list.appendChild(el('dd', '', p[1] || '–'));
      });
      setConnected(true, currentDb || 'Verbunden');
    }).catch(function (err) {
      list.innerHTML = '';
      list.appendChild(el('dt', '', 'Status'));
      list.appendChild(el('dd', '', 'Nicht verbunden: ' + err.message));
      setConnected(false, 'Nicht verbunden');
    });
  }

  statusBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleStatus(); });
  statusPopover.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!statusPopover.hidden) toggleStatus(false); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !statusPopover.hidden) toggleStatus(false); });

  // ---------------- Init ----------------

  updateGutter();
  api('/me').then(function (me) {
    $('userName').textContent = me.user;
    $('menuUser').textContent = me.user;
    $('avatar').textContent = (me.user || '?').charAt(0).toUpperCase();
    var chips = $('allowedInfo');
    me.allowedStatements.forEach(function (s) { chips.appendChild(el('span', 'chip', s)); });
    return loadDatabases(me.defaultDatabase);
  });
})();
