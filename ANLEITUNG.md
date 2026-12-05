# Datenbankbrowser – Anleitung zum Einrichten

Diese Anleitung führt dich Schritt für Schritt vom ZIP bis zur laufenden App.
Du brauchst dafür: die **ZIP**, die **`.env`** deines Projektpartners und die **Datenbank** (`.bak` oder `.sql`).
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

## Schritt 3 – Die mitgeschickte `.env` einsetzen

Du hast von deinem Projektpartner seine Einstellungsdatei **`.env`** bekommen (evtl. als `env.txt`).
Darin ist schon fast alles fertig eingestellt – du musst nur prüfen, ob die Verbindung zu **deinem** SQL Server passt.

> Die Datei enthält Passwörter. Bitte nicht weiterschicken, nicht in Gruppen posten und nicht ins GitHub-Repository hochladen.

### 3.1 Datei in den Projektordner legen

Die Datei gehört in denselben Ordner wie `package.json` und `server.js`.

Hast du sie als **`env.txt`** (oder ähnlich) bekommen, dort umbenennen:
```powershell
Rename-Item env.txt .env
```

Prüfen, ob sie richtig heißt:
```powershell
dir -Force
```
In der Liste muss **`.env`** stehen – nicht `.env.txt` und nicht `env.txt`.

> Liegt neben der `.env` auch eine `.env.example`: Die ist nur die leere Vorlage und wird nicht verwendet. Einfach liegen lassen.

### 3.2 Das bleibt unverändert

Diese Zeilen **nicht anfassen** – sie funktionieren bei dir genauso:

| Zeile | Bedeutung |
|---|---|
| `SESSION_SECRET=…` | Geheimer Schlüssel für das Login-Cookie |
| `APP_USERS=…` | Die Logins für die Webseite (gleiche Benutzer und Passwörter wie bei deinem Partner) |
| `ALLOWED_STATEMENTS=…` | Was man in der App darf (ansehen, anlegen, bearbeiten …) |
| `DB_DEFAULT_DATABASE=Baekerei` | Passt, wenn du die Datenbank in Schritt 2 als `Baekerei` eingespielt hast |
| alles andere (`PORT`, `HOST`, `HTTPS`, `AUDIT_LOG`, …) | Standardwerte |

### 3.3 Das musst du prüfen: die Verbindung zu deinem SQL Server

Die `.env` ist auf den Laptop deines Partners eingestellt. Ob sie bei dir passt, verrät ein Test:

```powershell
npm run check-db
```

**Endet die Ausgabe mit „Alles OK“** → fertig, weiter mit Schritt 4 bzw. 5.

**Kommt ein Fehler**, die Datei öffnen und die SQL-Zeilen anpassen:
```powershell
notepad .env
```

Diese Zeilen sind betroffen:
```env
DB_SERVER=localhost
DB_PORT=1433
DB_INSTANCE=
DB_USER=sa
DB_PASSWORD='…'
```

**a) Instanzname (`DB_INSTANCE`)** – herausfinden, wie dein SQL Server heißt:
```powershell
Get-Service *SQL* | Format-Table Name, Status, DisplayName
```

| Du siehst (Status *Running*) | In `.env` eintragen |
|---|---|
| `MSSQLSERVER` | `DB_INSTANCE=` **leer lassen** und `DB_PORT=1433` |
| `MSSQL$SQLEXPRESS` | `DB_INSTANCE=SQLEXPRESS` |
| `MSSQL$IRGENDWAS` | `DB_INSTANCE=IRGENDWAS` |

Laufen mehrere: die nehmen, in der `Baekerei` liegt. In SSMS prüfen mit
`SELECT SERVERPROPERTY('InstanceName');` (`NULL` = Standard-Instanz `MSSQLSERVER`).

**b) Benutzer und Passwort (`DB_USER` / `DB_PASSWORD`)** – in der Datei steht das `sa`-Passwort
**vom SQL Server deines Partners**. Auf deinem eigenen SQL Server gilt dein eigenes Passwort.
Trag hier ein, womit du dich in SSMS bei **SQL Server-Authentifizierung** anmeldest:
```env
DB_USER=sa
DB_PASSWORD='dein-eigenes-sa-Passwort'
```
Die einfachen Anführungszeichen `' '` bitte stehen lassen.

> Du meldest dich in SSMS nur mit **Windows-Authentifizierung** an und kennst kein `sa`-Passwort?
> In SSMS (mit Windows-Anmeldung verbunden) als neue Abfrage ausführen:
> ```sql
> ALTER LOGIN sa WITH PASSWORD = 'Dein-Neues-Passwort-1!';
> ALTER LOGIN sa ENABLE;
> ```
> und in Schritt 4 die gemischte Anmeldung einschalten.

Speichern (Strg + S), dann erneut `npm run check-db`, bis **„Alles OK“** erscheint.

### 3.4 Falls diese Zeilen in der Datei stehen

| Zeile | Bei dir einstellen |
|---|---|
| `COOKIE_SECURE=true` | auf `COOKIE_SECURE=false` ändern – sonst klappt die Anmeldung über `http://localhost:3000` nicht |
| `TRUST_PROXY=loopback` | auf `TRUST_PROXY=` (leer) ändern – war nur für einen Tunnel gedacht |
| `HOST=0.0.0.0` | auf `HOST=127.0.0.1` ändern, außer du willst die App bewusst im Netzwerk freigeben |
| `HTTPS=true` | auf `HTTPS=false` ändern – das Zertifikat ist nicht mitgeschickt |

### 3.5 Bearbeiten-Knopf fehlt?

Steht in der `.env` nur `ALLOWED_STATEMENTS=SELECT,INSERT`, kann man Datensätze ansehen und anlegen,
aber nicht bearbeiten. Zum Freischalten:
```env
ALLOWED_STATEMENTS=SELECT,INSERT,UPDATE
```
(mit `,DELETE` dahinter auch Löschen). Danach App neu starten.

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

## Schritt 4b – Datenbank für den Shop vorbereiten (einmalig)

```powershell
npm run setup-shop
```
Ergänzt die Datenbank um Lieferorte, Zeitfenster, fehlende Spalten und die Shop-Produkte.
Vorhandene Daten bleiben erhalten; der Befehl darf mehrmals laufen. Bei einer Fehlermeldung diese an den Projektpartner schicken.
Nach jedem `git pull` mit neuen Shop-Funktionen (z. B. Zahlungsart, Kundenkonten) noch einmal ausführen.

## Schritt 4c – Demo-Bestellungen fürs Dashboard (optional)

```powershell
npm run demo-daten
```
Legt rund 80 Beispiel-Bestellungen der letzten 14 Tage an (Bemerkung „DEMO“, Kunden mit E-Mail `…@demo.baeckerei.at`). Damit zeigt das Dashboard im Admin-Bereich Umsatzkurven. Wieder löschen: `npm run demo-daten -- --weg`.

## Schritt 5 – Verbindung testen und starten

```powershell
npm run check-db
```
Endet die Ausgabe mit **„Alles OK“**, starten:
```powershell
npm start
```
Im Browser **http://localhost:3000** öffnen: das ist der Shop. Der Admin-Bereich liegt unter **http://localhost:3000/admin** (Anmeldung mit einem Benutzer aus `APP_USERS`).

Beenden: im PowerShell-Fenster **Strg + C**.

---

---

## SQL Server absichern (Punkte von der Tafel)

Reihenfolge einhalten, sonst sperrt man sich aus. Vorher `npm run setup-shop` laufen lassen, solange noch ein Admin-Login in der `.env` steht.

### 1. Eigener Port statt 1433, nur auf diesem Laptop
1433 ist der Standardport und wird im Internet ständig abgesucht.
1. **SQL Server Configuration Manager** → *SQL Server-Netzwerkkonfiguration* → *Protokolle für MSSQLSERVER* → **TCP/IP** → Eigenschaften.
2. Reiter **IP-Adressen**:
   - beim Eintrag mit **IP-Adresse 127.0.0.1**: *Aktiviert* = Ja, *TCP-Port* = **14330**, *Dynamische TCP-Ports* leer
   - alle anderen Einträge: *Aktiviert* = Nein
   - ganz unten **IPAll**: *TCP-Port* leer, *Dynamische TCP-Ports* leer
3. Reiter **Protokoll**: *Alle überwachen* = **Nein** (sonst gelten die Einzel-Einstellungen nicht).
4. Dienst **SQL Server (MSSQLSERVER)** neu starten.
5. In der `.env`: `DB_PORT=14330`, dann `npm run check-db`.

Damit ist die Datenbank nur noch vom Laptop selbst erreichbar.
**Shared Memory** (die Verbindung, die SSMS lokal nutzt) kann Node.js nicht verwenden. Deshalb nutzt die App TCP/IP, aber eben nur auf 127.0.0.1.

### 2. `sa` ersetzen: eingeschränkte Benutzer
```powershell
npm.cmd run sql-logins
```
Das Skript legt zwei Logins an, testet sie und trägt sie in die `.env` ein:
- `baeckerei_app`: Daten lesen und schreiben, aber **keine Tabellen anlegen oder löschen**
- `baeckerei_lesen`: **nur lesen**. SELECT-Abfragen in der SQL-Konsole laufen über diesen Login.

Läuft die App danach (`npm.cmd start`), `sa` abschalten:
```powershell
npm.cmd run sql-logins -- --sa-aus
```
Das macht das Skript nur, wenn ein anderer Admin-Zugang bleibt (z. B. dein Windows-Konto in SSMS).
Für diesen zweiten Aufruf muss noch einmal ein Admin-Login in der `.env` stehen. Alternativ in SSMS: `ALTER LOGIN [sa] DISABLE;`.
Ohne Skript geht alles auch in SSMS mit `sql/sql-logins.sql`.

### 3. Admin-Bereich nur im Schulnetz oder per VPN
In der `.env`:
```
ADMIN_ALLOWED_IPS=localhost,192.168.0.0/16,10.0.0.0/8,100.64.0.0/10
```
`100.64.0.0/10` ist der Bereich von **Tailscale** (einfaches VPN). Der Shop bleibt für alle erreichbar, `/admin` und `/api` nur aus diesen Netzen.
Wichtig: Hinter einem Tunnel oder Reverse Proxy muss `TRUST_PROXY=loopback` gesetzt sein (`start-demo.cmd` macht das automatisch).
Soll der Lehrer bei der Vorführung über den Tunnel in den Admin-Bereich, `ADMIN_ALLOWED_IPS` leer lassen.

### 4. Reverse Proxy statt Tunnel (für fixes Hosting)
- **Caddy**: `deploy/Caddyfile`, holt das HTTPS-Zertifikat automatisch, sperrt `/admin` für fremde Netze
- **Apache**: `deploy/apache-baeckerei.conf`, gleiche Regeln

Die App bleibt auf `127.0.0.1:3000`, nur der Proxy ist von außen erreichbar. In der `.env`: `TRUST_PROXY=loopback`, `COOKIE_SECURE=true`.

### 5. Impressum und Datenschutz
Seiten `/impressum` und `/datenschutz`, Links unten im Shop. Eure Angaben in der `.env`:
```
IMPRESSUM_NAMEN=Vorname Nachname, Vorname Nachname
IMPRESSUM_ADRESSE=Straße Nr., 2020 Hollabrunn
IMPRESSUM_EMAIL=eure@adresse.at
```

## Präsentieren mit Link für andere (Tunnel)

Einmalig installieren:
```powershell
winget install --id Cloudflare.cloudflared
```
Danach PowerShell neu öffnen.

Zum Präsentieren im Projektordner **`start-demo.cmd` doppelklicken**:
- startet die App in einem eigenen Fenster
- startet den Cloudflare-Tunnel
- zeigt den Link `https://….trycloudflare.com` grün an und kopiert ihn in die Zwischenablage

Link verschicken, Zugangsdaten nur mündlich. Beenden: **Strg + C** im Tunnel-Fenster (schließt die App mit).
Der Link ändert sich bei jedem Start, der Laptop muss eingeschaltet bleiben.

---

## Hilfe bei Fehlermeldungen

| Meldung | Ursache und Lösung |
|---|---|
| `npm` wird nicht erkannt | Node.js fehlt oder PowerShell nicht neu geöffnet → Schritt 0 |
| `SESSION_SECRET fehlt …` | Die `.env` wurde nicht gefunden (Name/Ort prüfen, Schritt 3.1) – oder Anhang A.2 |
| `Could not connect (sequence)` | TCP/IP aus oder falscher Port → Schritt 4; Test: `Test-NetConnection localhost -Port 1433` |
| `Port for XYZ not found` | Instanzname falsch, oder `DB_INSTANCE=MSSQLSERVER` statt leer → Schritt 3.3 a |
| `Login failed for user …` | Meist: noch das `sa`-Passwort vom Partner in der `.env` → Schritt 3.3 b. Sonst Login deaktiviert, nur Windows-Anmeldung erlaubt (Schritt 4) oder Datenbankname falsch |
| `Die Datenbank … gibt es nicht` | `DB_DEFAULT_DATABASE` exakt wie in SSMS schreiben |
| Anmeldeseite: *zu viele Fehlversuche* | 15 Minuten warten oder App neu starten |
| Kein „Bearbeiten“-Knopf | `UPDATE` fehlt in `ALLOWED_STATEMENTS`, oder Tabelle hat keinen Primärschlüssel |
| `EADDRINUSE` beim Start | App läuft schon in einem anderen Fenster → dort Strg + C |

Mehr Details zu allen Einstellungen und Sicherheitsfunktionen stehen in der `README.md`.

---

## Anhang A – `.env` komplett selbst anlegen (nur falls keine `.env` mitgeschickt wurde)

Die App liest alle Einstellungen aus einer Datei namens **`.env`** im Projektordner.
Diese Datei ist absichtlich **nicht** im ZIP, weil darin Passwörter stehen – jeder legt seine eigene an.

### A.1 Datei aus der Vorlage erstellen

```powershell
copy .env.example .env
notepad .env
```

Wichtig: Die Datei muss genau `.env` heißen – **nicht** `.env.txt`.
Prüfen mit `dir -Force`; dort muss `.env` ohne `.txt` stehen.

In der Datei gilt: eine Einstellung pro Zeile, `NAME=Wert`, **keine Leerzeichen** um das `=`.
Zeilen mit `#` am Anfang sind nur Kommentare.

### A.2 `SESSION_SECRET` – Pflicht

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

### A.3 `APP_USERS` – wer sich in der App anmelden darf

Das sind die Logins **für die Webseite** (nicht für SQL Server).

**Einfach (zum Testen):** Benutzer:Passwort, durch Komma getrennt:
```env
APP_USERS=Fabian:WI02,Oli:WI02,Schuetti:WI02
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

### A.4 Verbindung zum SQL Server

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

### A.5 Was Benutzer in der App dürfen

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

### A.6 Den Rest einfach so lassen

`PORT=3000`, `HOST=127.0.0.1`, `HTTPS=false`, `AUDIT_LOG=logs/audit.log` usw. passen für den normalen Betrieb.
`HOST=127.0.0.1` heißt: Die App ist nur am eigenen Laptop erreichbar – das ist gewollt.

### A.7 Fertige `.env` – Beispiel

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

APP_USERS=Fabian:WI02,Oli:WI02,Schuetti:WI02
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
