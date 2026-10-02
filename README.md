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

## SQL connection settings (`.env`)

| Variable | Meaning | Example |
|---|---|---|
| `DB_SERVER` | Hostname or IP of the SQL Server | `localhost`, `192.168.1.20`, `myserver.database.windows.net` |
| `DB_PORT` | TCP port (default 1433) | `1433` |
| `DB_INSTANCE` | Named instance, used instead of the port (needs the SQL Server Browser service) | `SQLEXPRESS` |
| `DB_USER` | SQL login | `dbbrowser` |
| `DB_PASSWORD` | Password of the SQL login | |
| `DB_DEFAULT_DATABASE` | Database selected after login | `Bank` |
| `DB_ALLOWED_DATABASES` | Optional: only show these databases (comma separated) | `Bank,Lager` |
| `DB_ENCRYPT` | `true` for Azure SQL / forced encryption | `false` |
| `DB_TRUST_SERVER_CERTIFICATE` | `true` for local servers with a self-signed certificate | `true` |

Other settings:

| Variable | Meaning |
|---|---|
| `APP_USERS` | Login users as `user:password,user:password` |
| `SESSION_SECRET` | Long random string used to sign the login cookie |
| `ALLOWED_STATEMENTS` | Statement types users may run (default `SELECT,INSERT`) |
| `MAX_ROWS` | Max rows per result set sent to the browser (default 5000) |
| `QUERY_TIMEOUT_MS` | Query timeout (default 30000) |
| `COOKIE_SECURE` | `true` when served over HTTPS |

## Recommended: a dedicated SQL login

The app blocks statement types that are not in `ALLOWED_STATEMENTS` (for example `DROP`, `DELETE`, `UPDATE`, `EXEC`). That check is only a safety net. The real protection is a SQL login that can do no more than it needs to:

```sql
USE master;
CREATE LOGIN dbbrowser WITH PASSWORD = 'A-Strong-Password-123!';

USE Bank;
CREATE USER dbbrowser FOR LOGIN dbbrowser;
ALTER ROLE db_datareader ADD MEMBER dbbrowser;   -- SELECT
GRANT INSERT TO dbbrowser;                       -- INSERT
```

Repeat the `USE <db>` part for every database the browser should show.

## Security notes

- Passwords are stored in `.env`, which is excluded from git. Don't commit it.
- After 5 failed logins an IP is locked out for 15 minutes.
- If the app is reachable from outside your network, put it behind HTTPS (for example a reverse proxy) and set `COOKIE_SECURE=true`.
