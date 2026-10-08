# Datenbankbrowser – Anleitung zum Einrichten

Diese Anleitung führt dich Schritt für Schritt vom ZIP bis zur laufenden App.
Rechne mit etwa 20–30 Minuten. Alle Befehle werden in **PowerShell** im Projektordner eingegeben
(im Explorer in den Ordner gehen → in die Adressleiste `powershell` tippen → Enter).

---

## Schritt 0 – Was du brauchst

| Was | Woher | Prüfen mit |
|---|---|---|
| **Node.js** (LTS-Version) | https://nodejs.org → Installer mit Standard-Optionen | `node -v` und `npm -v` zeigen eine Versionsnummer |
| **SQL Server** (z. B. Express oder Developer) | https://www.microsoft.com/de-at/sql-server/sql-server-downloads | läuft als Dienst „SQL Server (…)“ |
| **SSMS** (SQL Server Management Studio) | https://aka.ms/ssms | zum Einspielen der Datenbank |
| Die **Datenbank** `Baekerei` | als `.bak`- oder `.sql`-Datei vom Projektpartner | – |

Nach der Node.js-Installation PowerShell **schließen und neu öffnen**, sonst wird `npm` nicht gefunden.

---

## Schritt 1 – Projekt auspacken und Pakete installieren

1. ZIP entpacken, z. B. nach `C:\Projekte\Baekerei`.
2. PowerShell in diesem Ordner öffnen (der Ordner, in dem `package.json` liegt).
3. Einmalig die Bibliotheken herunterladen:
   ```powershell
   npm install
   ```

> Fehlermeldung *„Ausführung von Skripts ist deaktiviert“*? Einmal ausführen:
> `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` – oder die Befehle in **cmd** statt PowerShell eingeben.

---

## Schritt 2 – Datenbank einspielen

**Mit `.bak`-Datei:** In SSMS verbinden → Rechtsklick auf **Datenbanken** → **Datenbank wiederherstellen…** →
**Medium** → `…` → `.bak`-Datei hinzufügen → **OK**.

**Mit `.sql`-Datei:** In SSMS **Datei → Öffnen → Datei…** → `.sql` auswählen → **Ausführen** (F5).

Danach muss links unter *Datenbanken* `Baekerei` stehen.

---

## Schritt 3 – Die Einstellungsdatei `.env` anlegen (ausführlich)

Die App liest alle Einstellungen aus einer Datei namens **`.env`** im Projektordner.
Diese Datei ist absichtlich **nicht** im ZIP, weil darin Passwörter stehen – jeder legt seine eigene an.

### 3.1 Datei aus der Vorlage erstellen

```powershell
copy .env.example .env
notepad .env
```

Wichtig: Die Datei muss genau `.env` heißen – **nicht** `.env.txt`.
Prüfen mit `dir -Force`; dort muss `.env` ohne `.txt` stehen.

In der Datei gilt: eine Einstellung pro Zeile, `NAME=Wert`, **keine Leerzeichen** um das `=`.
Zeilen mit `#` am Anfang sind nur Kommentare.

### 3.2 `SESSION_SECRET` – Pflicht

Ein zufälliger Schlüssel, mit dem die App das Login-Cookie unterschreibt. **Ohne ihn startet die App nicht.**

```powershell
npm run secret
```

Die Ausgabe enthält eine lange Zeile aus Buchstaben und Zahlen (96 Zeichen).
Nur **diese Zeile** kopieren (nicht die Zeilen mit `>`) und eintragen:

```env
SESSION_SECRET=3f9a1c7e…(deine lange Zeile)…e7b2
```

Kurzweg, der den Wert automatisch einträgt:
```powershell
$s = node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"; (Get-Content .env) -replace '^SESSION_SECRET=.*', "SESSION_SECRET=$s" | Set-Content .env
```

### 3.3 `APP_USERS` – wer sich in der App anmelden darf

Das sind die Logins **für die Webseite** (nicht für SQL Server).

**Einfach (zum Testen):** Benutzer:Passwort, durch Komma getrennt:
```env
APP_USERS=Fabian:WI01,Oli:WI01,Schuetti:WI01
```
Das funktioniert, die App zeigt beim Start aber eine Warnung, weil die Passwörter im Klartext stehen.

**Sicher (empfohlen):** Passwörter als Hash speichern:
```powershell
npm run hash-password
```
Benutzername eingeben → Passwort eingeben (wird beim Tippen **nicht angezeigt**, mind. 10 Zeichen) → wiederholen.
Für den nächsten Benutzer weitermachen, zum Beenden beim Benutzernamen einfach **Enter** drücken.
Am Ende wird eine fertige Zeile `APP_USERS=Fabian:scrypt$…,Oli:scrypt$…` ausgegeben – die komplett
in `.env` kopieren und die alte `APP_USERS`-Zeile damit ersetzen.

### 3.4 Verbindung zum SQL Server

Zuerst herausfinden, **wie dein SQL Server heißt**. In PowerShell:
```powershell
Get-Service *SQL* | Format-Table Name, Status, DisplayName
```

| Du siehst … | Das bedeutet | In `.env` eintragen |
|---|---|---|
| `MSSQLSERVER` (Running) | Standard-Instanz | `DB_INSTANCE=` (leer lassen!) und `DB_PORT=1433` |
| `MSSQL$SQLEXPRESS` (Running) | benannte Instanz „SQLEXPRESS“ | `DB_INSTANCE=SQLEXPRESS` |
| `MSSQL$IRGENDWAS` (Running) | benannte Instanz „IRGENDWAS“ | `DB_INSTANCE=IRGENDWAS` |

Laufen mehrere Instanzen, die nehmen, in der `Baekerei` liegt. Prüfen in SSMS mit:
`SELECT @@SERVERNAME, SERVERPROPERTY('InstanceName');` (`NULL` = Standard-Instanz).

Dann die Zugangsdaten eintragen:

```env
DB_SERVER=localhost
DB_PORT=1433
DB_INSTANCE=
DB_USER=sa
DB_PASSWORD='dein-SQL-Passwort'
DB_DEFAULT_DATABASE=Baekerei
DB_ALLOWED_DATABASES=Baekerei
DB_ENCRYPT=false
DB_TRUST_SERVER_CERTIFICATE=true
```

| Einstellung | Was eintragen |
|---|---|
| `DB_SERVER` | `localhost`, wenn SQL Server auf demselben Laptop läuft |
| `DB_USER` / `DB_PASSWORD` | Benutzer und Passwort aus dem SSMS-Anmeldefenster bei **SQL Server-Authentifizierung**. Passwort in **einfache Anführungszeichen** setzen, dann sind auch Sonderzeichen wie `#` kein Problem |
| `DB_DEFAULT_DATABASE` | Name der Datenbank **exakt** wie in SSMS (Groß-/Kleinschreibung egal) |
| `DB_ALLOWED_DATABASES` | Nur diese Datenbanken werden im Auswahlmenü angezeigt. Leer = alle |

**Besser als `sa`:** einen eigenen Login mit wenig Rechten anlegen (in SSMS als neue Abfrage ausführen):
```sql
USE master;
CREATE LOGIN dbbrowser WITH PASSWORD = 'Ein-Langes-Passwort-2026!';
USE Baekerei;
CREATE USER dbbrowser FOR LOGIN dbbrowser;
ALTER ROLE db_datareader ADD MEMBER dbbrowser;
GRANT INSERT, UPDATE TO dbbrowser;
```
Dann in `.env`: `DB_USER=dbbrowser` und `DB_PASSWORD='Ein-Langes-Passwort-2026!'`.

### 3.5 Was Benutzer in der App dürfen

```env
ALLOWED_STATEMENTS=SELECT,INSERT,UPDATE
```

| Eintrag | Wirkung in der App |
|---|---|
| `SELECT` | Daten ansehen (immer drin lassen) |
| `INSERT` | Knopf **„Anlegen“** erscheint |
| `UPDATE` | Datensätze können **bearbeitet** werden |
| `DELETE` | Mülleimer-Knopf zum **Löschen** erscheint (nur wenn wirklich gewollt) |

Der SQL-Login braucht dieselben Rechte (z. B. `GRANT DELETE TO dbbrowser;`).

### 3.6 Den Rest einfach so lassen

`PORT=3000`, `HOST=127.0.0.1`, `HTTPS=false`, `AUDIT_LOG=logs/audit.log` usw. passen für den normalen Betrieb.
`HOST=127.0.0.1` heißt: Die App ist nur am eigenen Laptop erreichbar – das ist gewollt.

### 3.7 Fertige `.env` – Beispiel

```env
PORT=3000
HOST=127.0.0.1
SESSION_SECRET=3f9a1c7e5b…(96 Zeichen)…e7b2
SESSION_IDLE_MINUTES=30
SESSION_MAX_HOURS=8
TRUST_PROXY=

HTTPS=false
TLS_CERT=certs/cert.pem
TLS_KEY=certs/key.pem

APP_USERS=Fabian:WI01,Oli:WI01,Schuetti:WI01
AUDIT_LOG=logs/audit.log

DB_SERVER=localhost
DB_PORT=1433
DB_INSTANCE=SQLEXPRESS
DB_USER=sa
DB_PASSWORD='MeinPasswort123'
DB_DEFAULT_DATABASE=Baekerei
DB_ALLOWED_DATABASES=Baekerei
DB_ENCRYPT=false
DB_TRUST_SERVER_CERTIFICATE=true

ALLOWED_STATEMENTS=SELECT,INSERT,UPDATE
MAX_ROWS=5000
QUERY_TIMEOUT_MS=30000
```

Speichern nicht vergessen (Strg + S im Editor).

---

## Schritt 4 – SQL Server für die App erreichbar machen

Die App verbindet sich über das Netzwerkprotokoll **TCP/IP** – das ist bei SQL Server oft ausgeschaltet.

1. **Win + R** → `SQLServerManager16.msc` (bei SQL Server 2025: `…17`, 2019: `…15`) → Enter.
2. **SQL Server-Netzwerkkonfiguration → Protokolle für \<deine Instanz\>** → Rechtsklick auf **TCP/IP** → **Aktivieren**.
3. Bei Standard-Instanz zusätzlich: Doppelklick auf TCP/IP → Reiter **IP-Adressen** → ganz unten **IPAll**:
   *Dynamische TCP-Ports* leer, *TCP-Port* `1433` → OK.
4. **SQL Server-Dienste** → Rechtsklick auf **SQL Server (\<Instanz\>)** → **Neu starten**.
5. Bei benannter Instanz muss der Dienst **SQL Server-Browser** laufen (Rechtsklick → Starten, Startmodus *Automatisch*).

Außerdem muss die **gemischte Anmeldung** an sein: in SSMS Rechtsklick auf den Server → **Eigenschaften →
Sicherheit** → **SQL Server- und Windows-Authentifizierungsmodus** → OK → Dienst neu starten.

---

## Schritt 5 – Verbindung testen und starten

```powershell
npm run check-db
```
Endet die Ausgabe mit **„Alles OK“**, starten:
```powershell
npm start
```
Im Browser **http://localhost:3000** öffnen und mit einem Benutzer aus `APP_USERS` anmelden.

Beenden: im PowerShell-Fenster **Strg + C**.

---

## Hilfe bei Fehlermeldungen

| Meldung | Ursache und Lösung |
|---|---|
| `npm` wird nicht erkannt | Node.js fehlt oder PowerShell nicht neu geöffnet → Schritt 0 |
| `SESSION_SECRET fehlt …` | Schritt 3.2 – Wert erzeugen und eintragen |
| `Could not connect (sequence)` | TCP/IP aus oder falscher Port → Schritt 4; Test: `Test-NetConnection localhost -Port 1433` |
| `Port for XYZ not found` | Instanzname falsch, oder `DB_INSTANCE=MSSQLSERVER` statt leer → Schritt 3.4 |
| `Login failed for user …` | Passwort falsch, Login deaktiviert, nur Windows-Anmeldung erlaubt (Schritt 4 unten) **oder** Datenbankname falsch → `npm run check-db` zeigt, was genau |
| `Die Datenbank … gibt es nicht` | `DB_DEFAULT_DATABASE` exakt wie in SSMS schreiben |
| Anmeldeseite: *zu viele Fehlversuche* | 15 Minuten warten oder App neu starten |
| Kein „Bearbeiten“-Knopf | `UPDATE` fehlt in `ALLOWED_STATEMENTS`, oder Tabelle hat keinen Primärschlüssel |
| `EADDRINUSE` beim Start | App läuft schon in einem anderen Fenster → dort Strg + C |

Mehr Details zu allen Einstellungen und Sicherheitsfunktionen stehen in der `README.md`.
