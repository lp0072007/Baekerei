'use strict';

// Creates the APP_USERS line for .env with hashed passwords.
// Usage: npm run hash-password

const readline = require('readline');
const { hashPassword } = require('./lib/passwords');

const MIN_LENGTH = 10;

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
let muted = false;
rl._writeToOutput = function (text) {
  if (!muted) rl.output.write(text);
  else if (text.includes('\n') || text.includes('\r')) rl.output.write('\n');
};

function ask(question, hidden) {
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      muted = false;
      resolve(answer);
    });
    muted = !!hidden; // the prompt is already written, now hide what is typed
  });
}

(async () => {
  console.log('Benutzer für den Datenbankbrowser anlegen.');
  console.log('Leeren Benutzernamen eingeben, um fertig zu werden.\n');

  const entries = [];
  for (;;) {
    const name = (await ask('Benutzername: ')).trim();
    if (!name) break;
    if (/[:,\s]/.test(name)) {
      console.log('  Benutzername darf keine Leerzeichen, ":" oder "," enthalten.\n');
      continue;
    }
    const pw = await ask('Passwort (unsichtbar): ', true);
    if (pw.length < MIN_LENGTH) {
      console.log(`  Passwort muss mindestens ${MIN_LENGTH} Zeichen haben.\n`);
      continue;
    }
    const pw2 = await ask('Passwort wiederholen: ', true);
    if (pw !== pw2) {
      console.log('  Passwörter stimmen nicht überein.\n');
      continue;
    }
    entries.push(`${name}:${hashPassword(pw)}`);
    console.log(`  ${name} hinzugefügt.\n`);
  }
  rl.close();

  if (!entries.length) {
    console.log('Keine Benutzer angelegt.');
    return;
  }
  console.log('\nDiese Zeile in .env einfügen (ersetzt die alte APP_USERS-Zeile):\n');
  console.log(`APP_USERS=${entries.join(',')}`);
})();
