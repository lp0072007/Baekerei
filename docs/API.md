# API der Bäckerei-App

Die App ist in drei Schichten gebaut (3-Tier). Browser und Server reden nur über eine **API**
(Application Programming Interface) mit **JSON**. Der Browser kommt nie direkt an die Datenbank.

```
Frontend User  (Shop, /)          ─┐
                                   ├─ JSON über HTTPS ─▶  Middleware: Node.js/Express  ─ TCP/IP ─▶  SQL Server
Frontend Admin (/admin)           ─┘                      (Prüfung, Rechte, Audit-Log)              (eigener Port, eingeschränkte Logins)
```

Alle Antworten sind JSON. Fehler kommen als `{ "error": "Text" }` mit passendem HTTP-Status
(400 falsche Eingabe, 401 nicht angemeldet, 403 nicht erlaubt, 409 Konflikt, 429 zu viele Anfragen).
Schreibende Anfragen (POST, PUT, DELETE) werden nur von der eigenen Seite angenommen (Origin-Prüfung).

## Shop (öffentlich)

| Methode | Pfad | Wofür |
|---|---|---|
| GET | `/shop/api/catalog` | Produkte, Lieferorte, Regeln, „Beliebt“ |
| GET | `/shop/api/availability?date=JJJJ-MM-TT` | belegte eigene Zeitfenster an einem Tag |
| POST | `/shop/api/order` | verbindliche Bestellung |
| POST | `/shop/api/register` | Kundenkonto anlegen |
| POST | `/shop/api/login` · `/shop/api/logout` | Kunde an- und abmelden |
| GET · POST | `/shop/api/me` | eigene Kontodaten lesen und ändern |

Beispiel Bestellung:

```json
POST /shop/api/order
{
  "items": [{ "id": 1, "qty": 1 }, { "id": 13, "qty": 1 }],
  "lieferortId": 1, "datum": "2026-11-23", "fenster": "fix",
  "customer": { "vorname": "Fabian", "nachname": "Muster", "email": "fabian@schule.at" },
  "zahlung": "karte", "verbindlich": true
}
→ { "ok": true, "orderId": 97, "total": 2.85, "uhrzeit": "13:10–13:30", "zahlung": "Karte (Demo)" }
```

Preise rechnet nur der Server. Was der Browser schickt, sind IDs und Mengen.

## Admin (Login nötig, optional nur aus Schulnetz/VPN)

| Methode | Pfad | Wofür |
|---|---|---|
| GET | `/api/me` · `/api/status` | angemeldeter Benutzer, Verbindungsstatus |
| GET | `/api/databases` · `/api/tables` | Datenbanken und Tabellen |
| GET | `/api/overview` · `/api/meta` | Kacheln, Spalten einer Tabelle |
| GET · POST · PUT · DELETE | `/api/rows` | Datensätze lesen, anlegen, ändern, löschen |
| POST | `/api/query` | SQL-Konsole (nur freigegebene Befehle, SELECT über Lese-Login) |
| GET | `/api/auftraege` | Aufträge, offen oben |
| POST | `/api/auftraege/:nr/status` | Auftrag abschließen oder wieder öffnen |
| GET | `/api/dashboard?days=14` | Kennzahlen und Umsatz pro Tag |

## Schutz der Middleware

- **SQL-Injection:** Werte gehen immer als Parameter an SQL Server, nie als Text in die Abfrage.
  Tabellen- und Spaltennamen kommen nur aus den Metadaten der Datenbank.
- **SQL-Konsole:** nur freigegebene Befehle (`ALLOWED_STATEMENTS`), `SELECT … INTO`, `EXEC`, `DROP` blockiert.
- **Rechte in der Datenbank:** App-Login ohne DDL, Lese-Login nur SELECT (`npm run sql-logins`).
- **Grenzen:** 5 Bestellungen pro Stunde und Kunde, 60 pro IP, Login-Sperre nach Fehlversuchen.
- **Audit-Log:** jede Anmeldung, Abfrage, Bestellung und Statusänderung, 30 Tage aufbewahrt.
