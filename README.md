# Datenbankbrowser

A bakery web shop plus an admin area (database browser) for **Microsoft SQL Server**.

- **Shop (`/`):** public bakery start page. Customers put products from the `Produkt` table into a cart and order bindingly as guests (name, e-mail, optional phone) or with a customer account (username + password, details saved in `Kunde`, stay signed in for 30 days), paying by card as a guest (card is a locked demo form, nothing is charged) or, with an account, also in cash: delivery to HTL Hollabrunn, Lebensmitteltechnologie or HLW in the school's fixed time window (free) or in an own window (2 € per started 10 minutes, 8:00–17:00, must not overlap fixed or already booked windows), or pickup at the bakery (Mo–Sa 6:00–18:00). Orders close 60 minutes before delivery/pickup. Run `npm run setup-shop` once to prepare the database.
- **Admin (`/admin`):** login for staff, leads to the database browser below. The view `vShopBestellungen` lists all shop orders.

- **Login page:** only the configured users can get in.
- **Shell bar:** menu button, database picker, global search (**Ctrl + K**), user menu with status and logout.
- **Side navigation:** home, SQL console and every table and view with its row count; collapsible.
- **Launchpad (home):** one tile per table with its row count.
- **Table app:** search, sort by clicking a column, paging, CSV export; **create, edit and delete** records in a side panel. The form is built from the column types (number, date picker, switch for bit, …) and validates required fields and lengths. **Ctrl + S** saves, **Esc** closes.
- **SQL console:** write SQL and run it with **Ctrl + Enter**; multiple result sets as tabs, CSV export.

### Enabling create / edit / delete

The buttons follow `ALLOWED_STATEMENTS`: `INSERT` = create, `UPDATE` = edit, `DELETE` = delete. Editing and deleting need a primary key; views are read-only. The SQL login also needs the matching rights, e.g. `GRANT INSERT, UPDATE TO dbbrowser;`. The app builds these statements itself with typed parameters, so values typed into the form can never become SQL.

## Requirements

- Node.js 18 or newer
- A reachable SQL Server with **SQL Server authentication** (user + password) enabled and TCP/IP turned on

## Setup

```bash
npm install
cp .env.example .env     # Windows: copy .env.example .env
# edit .env (see below)
npm start
```

Open <http://localhost:3000> for the shop and <http://localhost:3000/admin> for the admin area.

If the connection fails, run the connection check. It tests login and database step by step and explains the error:

```bash
npm run check-db
```

## Shop setup

```bash
npm run setup-shop
```

Runs `sql/setup-shop.sql` against `DB_DEFAULT_DATABASE`: creates missing tables, adds missing columns (existing data is kept, existing names like `Bezeichnung` or `Menge` are reused), adds the tables `Lieferort` and `Zeitfenster`, the shop products, the columns `Zahlungsart`, `Benutzername` and `PasswortHash` (scrypt hash) and the view `vShopBestellungen`. Admins close orders on the **Aufträge** page. Safe to run more than once. With a limited SQL login, also grant `INSERT` on `Kunde`, `Bestellung`, `Bestellposition` and `Zeitfenster`.

### Dashboard and demo data

The admin area has a **Dashboard** (revenue per day, KPIs, top products, revenue per delivery location, payment split) and an **Aufträge** page. `npm run demo-daten` adds about 80 marked sample orders for the last 14 days so the charts have data; `npm run demo-daten -- --weg` removes them again.

### Hardening (3-tier checklist)

- `npm run sql-logins` replaces `sa` with `baeckerei_app` (SELECT/INSERT/UPDATE/DELETE, no DDL) and `baeckerei_lesen` (SELECT only, used for SELECT in the SQL console); `-- --sa-aus` then disables `sa` if another sysadmin remains. Manual version: `sql/sql-logins.sql`.
- Run SQL Server on its own port bound to 127.0.0.1 instead of 1433 (`DB_PORT`, see ANLEITUNG).
- `ADMIN_ALLOWED_IPS` limits `/admin` and `/api` to school LAN / VPN ranges; the shop stays public.
- Reverse proxy examples: `deploy/Caddyfile`, `deploy/apache-baeckerei.conf`.
- `/impressum` and `/datenschutz` (values from `IMPRESSUM_*`), audit log entries are pruned after `AUDIT_RETENTION_DAYS` (30).
- API reference: `docs/API.md`.

## Setup checklist (secure)

1. `npm run secret` and put the output into `SESSION_SECRET` (the app refuses to start without it)
2. `npm run hash-password` and put the printed line into `APP_USERS`
3. Create a limited SQL login (below) and use it as `DB_USER` / `DB_PASSWORD`
4. `npm run check-db`, then `npm start`

## SQL connection settings (`.env`)

| Variable | Meaning | Example |
|---|---|---|
| `DB_SERVER` | Hostname or IP of the SQL Server | `localhost`, `192.168.1.20` |
| `DB_PORT` | TCP port (default 1433) | `1433` |
| `DB_INSTANCE` | Named instance, used instead of the port (needs the SQL Server Browser service). Leave empty for MSSQLSERVER | `SQLEXPRESS` |
| `DB_USER` / `DB_PASSWORD` | SQL login | `dbbrowser` |
| `DB_DEFAULT_DATABASE` | Database selected after login | `Baekerei` |
| `DB_ALLOWED_DATABASES` | Only show these databases (comma separated) | `Baekerei` |
| `DB_ENCRYPT` | `true` for Azure SQL / forced encryption | `false` |
| `DB_TRUST_SERVER_CERTIFICATE` | `true` for local servers with a self-signed certificate | `true` |

## App and security settings

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` | `127.0.0.1` = only this computer, `0.0.0.0` = whole network (use HTTPS then) |
| `PORT` | `3000` | Web port |
| `SESSION_SECRET` | – | Required, min. 32 random characters (`npm run secret`) |
| `SESSION_IDLE_MINUTES` | `30` | Automatic logout after inactivity |
| `SESSION_MAX_HOURS` | `8` | Logout after this time at the latest |
| `APP_USERS` | – | `user:scrypt$...` entries from `npm run hash-password` |
| `HTTPS` / `TLS_CERT` / `TLS_KEY` | `false` | Serve over HTTPS (`npm run make-cert` creates a self-signed certificate) |
| `TRUST_PROXY` | empty | Only when a reverse proxy is in front of the app |
| `AUDIT_LOG` | `logs/audit.log` | Audit log file, empty = off |
| `ALLOWED_STATEMENTS` | `SELECT,INSERT` | Statement types users may run |
| `MAX_ROWS` | `5000` | Max rows per result set sent to the browser |
| `QUERY_TIMEOUT_MS` | `30000` | Query timeout |

## Limited SQL login (strongly recommended)

The app blocks statement types that are not allowed. That check is only a safety net. The real protection is a SQL login that can do no more than it needs to:

```sql
USE master;
CREATE LOGIN dbbrowser WITH PASSWORD = 'A-Long-Password-2026!', CHECK_POLICY = ON;

USE Baekerei;
CREATE USER dbbrowser FOR LOGIN dbbrowser;
ALTER ROLE db_datareader ADD MEMBER dbbrowser;   -- SELECT
GRANT INSERT, UPDATE TO dbbrowser;               -- INSERT + edit (add DELETE only if wanted)
```

## Security measures

| Area | Measure |
|---|---|
| Login | Session login for every page and API; passwords hashed with scrypt; constant-time comparison |
| Brute force | Lockout after 5 failed attempts per IP **and** per username for 15 minutes; client IP headers are not trusted unless `TRUST_PROXY` is set |
| Sessions | New session ID after login; `HttpOnly`, `SameSite=Strict`, `Secure` (HTTPS) cookie; 30 min idle timeout, 8 h maximum |
| Configuration | App refuses to start with a missing/placeholder `SESSION_SECRET`; warnings for plain-text passwords and the `sa` login |
| Network | Listens on `127.0.0.1` only by default; optional HTTPS with HSTS |
| SQL | Only allowed statement types (default `SELECT`, `INSERT`); blocks `DROP`, `DELETE`, `UPDATE`, `EXEC`, `xp_cmdshell`, `SELECT … INTO`, hidden statements after `;`; only existing/allowed databases; row limit and query timeout |
| Browser | Strict Content Security Policy, clickjacking protection, Origin check on POST requests, data always rendered as text |
| Traceability | Audit log (`logs/audit.log`) of logins, failed logins, lockouts, queries, blocked queries and errors |
| Secrets | `.env`, `logs/` and `certs/` are excluded from git |

## Entstehung

Projekt für den Unterricht an der HTL Hollabrunn. Konzept, Anforderungen und Tests stammen von uns; beim Programmieren habe ich [Claude](https://claude.ai) (KI-Assistent von Anthropic) als Unterstützung eingesetzt – daher taucht Claude in manchen Commits als Co-Autor auf.
