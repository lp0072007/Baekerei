/* ==========================================================================
   Eingeschränkte SQL-Logins statt sa (für SSMS, gleiche Wirkung wie npm run sql-logins)
   1. Unten die beiden Passwörter ersetzen (lang, mit Groß/klein/Ziffer/Sonderzeichen)
   2. Mit einem Admin-Login in SSMS ausführen
   3. In der .env eintragen:
        DB_USER=baeckerei_app       DB_PASSWORD=<Passwort 1>
        DB_READ_USER=baeckerei_lesen DB_READ_PASSWORD=<Passwort 2>
   4. App neu starten. Erst wenn alles läuft: ALTER LOGIN [sa] DISABLE;
   ========================================================================== */
USE master;
IF SUSER_ID('baeckerei_app') IS NULL
    CREATE LOGIN [baeckerei_app] WITH PASSWORD = N'HIER_PASSWORT_1_EINTRAGEN', DEFAULT_DATABASE = [Baekerei], CHECK_POLICY = ON;
IF SUSER_ID('baeckerei_lesen') IS NULL
    CREATE LOGIN [baeckerei_lesen] WITH PASSWORD = N'HIER_PASSWORT_2_EINTRAGEN', DEFAULT_DATABASE = [Baekerei], CHECK_POLICY = ON;
GO
USE Baekerei;
IF USER_ID('baeckerei_app') IS NULL CREATE USER [baeckerei_app] FOR LOGIN [baeckerei_app] WITH DEFAULT_SCHEMA = dbo;
IF USER_ID('baeckerei_lesen') IS NULL CREATE USER [baeckerei_lesen] FOR LOGIN [baeckerei_lesen] WITH DEFAULT_SCHEMA = dbo;
-- App: Daten lesen und schreiben, aber keine Tabellen anlegen oder ändern
GRANT SELECT, INSERT, UPDATE, DELETE ON SCHEMA::dbo TO [baeckerei_app];
-- Lese-User: nur lesen
GRANT SELECT ON SCHEMA::dbo TO [baeckerei_lesen];
DENY INSERT, UPDATE, DELETE ON SCHEMA::dbo TO [baeckerei_lesen];
GO
-- Zum Schluss, wenn ein anderer Admin-Login (z. B. dein Windows-Konto) existiert:
-- ALTER LOGIN [sa] DISABLE;
