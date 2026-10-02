# Datenbankbrowser

A web-based SQL browser for **Microsoft SQL Server**, protected by a login page.

- **Login page:** only the configured users can get in (by default `Fabian`, `Oli` and `Schuetti`, all with password `WI01`).
- **Sidebar:** pick a database from the dropdown. The tables (and views) of that database are listed below it, and clicking one runs `SELECT TOP (100) *` on it.
- **SQL editor:** write SQL and run it with the button or **Ctrl + Enter**.
- **Results:** shown as a table, including multiple result sets and rows affected by `INSERT`s.
- **Status button:** shows server, version, SQL login and the current user, and has the logout button.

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

Open <http://localhost:3000>.

If the connection fails, run the connection check. It tests login and database step by step and explains the error:

```bash
npm run check-db
```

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
GRANT INSERT TO dbbrowser;                       -- INSERT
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
