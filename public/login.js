(function () {
  var messages = {
    invalid: 'Benutzername oder Passwort ist falsch.',
    locked: 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.',
    server: 'Anmeldung fehlgeschlagen. Bitte erneut versuchen.',
  };
  var code = new URLSearchParams(location.search).get('error');
  if (code && messages[code]) {
    var el = document.getElementById('alert');
    el.textContent = messages[code];
    el.hidden = false;
    history.replaceState(null, '', '/');
  }
})();
