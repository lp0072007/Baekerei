(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var dbSelect = $('dbSelect');
  var tableList = $('tableList');
  var editor = $('editor');
  var runBtn = $('runBtn');
  var result = $('result');
  var meta = $('meta');
  var connLabel = $('connLabel');
  var statusDot = $('statusDot');
  var statusBtn = $('statusBtn');
  var statusPopover = $('statusPopover');

  var STORAGE_KEY = 'dbbrowser.db';
  var currentDb = '';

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

  function quoteIdent(name) {
    return '[' + String(name).replace(/\]/g, ']]') + ']';
  }

  function setConnected(ok, text) {
    connLabel.textContent = text;
    connLabel.classList.toggle('off', !ok);
    statusDot.classList.toggle('off', !ok);
  }

  function savePref(db) {
    try { localStorage.setItem(STORAGE_KEY, db); } catch (e) { /* ignore */ }
  }
  function loadPref() {
    try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
  }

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
        setConnected(true, 'Verbunden · keine Datenbank');
        tableList.innerHTML = '';
        tableList.appendChild(el('li', 'side-msg', 'Keine Datenbanken gefunden.'));
        return;
      }
      dbSelect.value = pick;
      return selectDatabase(pick);
    }).catch(function (err) {
      setConnected(false, 'Nicht verbunden');
      tableList.innerHTML = '';
      tableList.appendChild(el('li', 'side-msg', err.message));
      showError(err.message);
    });
  }

  function selectDatabase(name) {
    currentDb = name;
    savePref(name);
    setConnected(true, 'Verbunden · ' + name);
    return loadTables();
  }

  function loadTables() {
    var refresh = $('refreshBtn');
    refresh.classList.add('spin');
    tableList.innerHTML = '';
    tableList.appendChild(el('li', 'side-msg', 'Lade Tabellen …'));
    return api('/tables?db=' + encodeURIComponent(currentDb)).then(function (data) {
      tableList.innerHTML = '';
      if (!data.tables.length) {
        tableList.appendChild(el('li', 'side-msg', 'Keine Tabellen vorhanden.'));
      }
      data.tables.forEach(function (t) {
        var li = el('li');
        var btn = el('button');
        btn.type = 'button';
        btn.title = t.schema + '.' + t.name;
        btn.appendChild(el('span', 'schema', t.schema + '.'));
        btn.appendChild(document.createTextNode(t.name));
        if (t.view) btn.appendChild(el('span', 'tag', 'View'));
        btn.addEventListener('click', function () {
          Array.prototype.forEach.call(tableList.querySelectorAll('button'), function (b) { b.classList.remove('active'); });
          btn.classList.add('active');
          editor.value = 'SELECT TOP (100) *\nFROM ' + quoteIdent(t.schema) + '.' + quoteIdent(t.name) + ';';
          runQuery();
        });
        li.appendChild(btn);
        tableList.appendChild(li);
      });
    }).catch(function (err) {
      tableList.innerHTML = '';
      tableList.appendChild(el('li', 'side-msg', err.message));
    }).then(function () {
      refresh.classList.remove('spin');
    });
  }

  // ---------------- Queries ----------------

  function showError(message) {
    result.innerHTML = '';
    result.appendChild(el('div', 'error', message));
  }

  function renderResult(data) {
    result.innerHTML = '';
    var affected = (data.rowsAffected || []).reduce(function (a, b) { return a + b; }, 0);

    if (!data.resultSets.length) {
      result.appendChild(el('div', 'info', 'Anweisung erfolgreich ausgeführt. ' + affected + ' Zeile(n) betroffen.'));
      return;
    }

    data.resultSets.forEach(function (rs, i) {
      var block = el('div', 'rs');
      var head = rs.totalRows + ' Zeile(n)';
      if (rs.truncated) head += ' · erste ' + rs.rows.length + ' angezeigt';
      if (data.resultSets.length > 1) head = 'Ergebnis ' + (i + 1) + ' · ' + head;
      block.appendChild(el('div', 'rs-head', head));

      var wrap = el('div', 'table-wrap');
      var table = el('table', 'grid');
      var thead = el('thead');
      var tr = el('tr');
      rs.columns.forEach(function (c) { tr.appendChild(el('th', '', c || '(ohne Name)')); });
      thead.appendChild(tr);
      table.appendChild(thead);

      var tbody = el('tbody');
      rs.rows.forEach(function (row) {
        var r = el('tr');
        row.forEach(function (v) {
          var td;
          if (v === null) td = el('td', 'null', 'NULL');
          else if (typeof v === 'number') td = el('td', 'num', String(v));
          else td = el('td', '', String(v));
          if (v !== null) td.title = String(v);
          r.appendChild(td);
        });
        tbody.appendChild(r);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
      block.appendChild(wrap);
      result.appendChild(block);
    });
  }

  function runQuery() {
    var sqlText = editor.value;
    if (!sqlText.trim() || runBtn.disabled) return;
    runBtn.disabled = true;
    runBtn.textContent = 'Wird ausgeführt …';
    meta.textContent = '';
    api('/query', { method: 'POST', body: { sql: sqlText, db: currentDb } })
      .then(function (data) {
        renderResult(data);
        meta.textContent = data.database + ' · ' + data.durationMs + ' ms';
      })
      .catch(function (err) { showError(err.message); })
      .then(function () {
        runBtn.disabled = false;
        runBtn.textContent = 'Abfrage ausführen';
      });
  }

  // ---------------- Status popover ----------------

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
        ['Status', 'Verbunden (' + s.latencyMs + ' ms)'],
        ['Server', s.serverName],
        ['Version', s.version + (s.edition ? ' · ' + s.edition : '')],
        ['SQL-Login', s.login],
        ['Datenbank', currentDb || '–'],
        ['Benutzer', s.user],
      ].forEach(function (p) {
        list.appendChild(el('dt', '', p[0]));
        list.appendChild(el('dd', '', p[1] || '–'));
      });
      setConnected(true, currentDb ? 'Verbunden · ' + currentDb : 'Verbunden');
    }).catch(function (err) {
      list.innerHTML = '';
      list.appendChild(el('dt', '', 'Status'));
      list.appendChild(el('dd', '', 'Nicht verbunden: ' + err.message));
      setConnected(false, 'Nicht verbunden');
    });
  }

  // ---------------- Events ----------------

  runBtn.addEventListener('click', runQuery);
  dbSelect.addEventListener('change', function () { selectDatabase(dbSelect.value); });
  $('refreshBtn').addEventListener('click', loadTables);
  statusBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleStatus(); });
  statusPopover.addEventListener('click', function (e) { e.stopPropagation(); });
  document.addEventListener('click', function () { if (!statusPopover.hidden) toggleStatus(false); });

  editor.addEventListener('keydown', function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
      e.preventDefault();
      runQuery();
    } else if (e.key === 'Tab' && !e.shiftKey) {
      e.preventDefault();
      var s = editor.selectionStart;
      editor.setRangeText('    ', s, editor.selectionEnd, 'end');
    } else if (e.key === 'Escape') {
      editor.blur();
    }
  });

  // ---------------- Init ----------------

  api('/me').then(function (me) {
    $('allowedInfo').textContent = 'Freigegeben: ' + me.allowedStatements.join(', ');
    return loadDatabases(me.defaultDatabase);
  });
})();
