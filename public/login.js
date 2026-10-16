(function () {
  var messages = {
    invalid: 'Benutzername oder Passwort ist falsch.',
    locked: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.',
    server: 'Anmeldung fehlgeschlagen. Bitte erneut versuchen.',
  };
  var code = new URLSearchParams(location.search).get('error');
  if (code && messages[code]) {
    document.getElementById('alertText').textContent = messages[code];
    document.getElementById('alert').hidden = false;
    history.replaceState(null, '', '/admin');
  }

  var pw = document.getElementById('password');
  var reveal = document.getElementById('reveal');
  reveal.addEventListener('click', function () {
    var show = pw.type === 'password';
    pw.type = show ? 'text' : 'password';
    reveal.setAttribute('aria-label', show ? 'Passwort verbergen' : 'Passwort anzeigen');
    pw.focus();
  });
})();
