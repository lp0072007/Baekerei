/* ==========================================================================
   Bäckerei-Shop: ergänzt die Datenbank für Online-Bestellungen.
   - legt fehlende Tabellen an (Produkt, Kunde, Bestellung, Bestellposition)
   - ergänzt fehlende Spalten (bestehende Daten bleiben erhalten)
   - neue Tabellen: Lieferort, Zeitfenster
   - fügt die Shop-Produkte ein (nur wenn noch nicht vorhanden)
   - Sicht vShopBestellungen für die Bestellübersicht im Admin-Bereich
   Mehrfach ausführbar. Start mit:  npm run setup-shop   (oder in SSMS ausführen)
   ========================================================================== */
SET NOCOUNT ON;
GO

/* ---------- 1. Basistabellen, falls noch nicht vorhanden ---------- */
IF OBJECT_ID('dbo.Produkt', 'U') IS NULL
    CREATE TABLE dbo.Produkt (ProduktID int IDENTITY PRIMARY KEY, Name nvarchar(80) NOT NULL, Preis decimal(8,2) NOT NULL);
IF OBJECT_ID('dbo.Kunde', 'U') IS NULL
    CREATE TABLE dbo.Kunde (KundeID int IDENTITY PRIMARY KEY, Vorname nvarchar(50) NOT NULL, Nachname nvarchar(50) NOT NULL);
IF OBJECT_ID('dbo.Mitarbeiter', 'U') IS NULL
    CREATE TABLE dbo.Mitarbeiter (MitarbeiterID int IDENTITY PRIMARY KEY, Vorname nvarchar(50) NOT NULL, Nachname nvarchar(50) NOT NULL);
IF OBJECT_ID('dbo.Bestellung', 'U') IS NULL
    CREATE TABLE dbo.Bestellung (
        BestellungID int IDENTITY PRIMARY KEY,
        KundeID int NOT NULL REFERENCES dbo.Kunde (KundeID),
        MitarbeiterID int NULL REFERENCES dbo.Mitarbeiter (MitarbeiterID),
        Datum datetime2(0) NOT NULL DEFAULT SYSDATETIME());
IF OBJECT_ID('dbo.Bestellposition', 'U') IS NULL
    CREATE TABLE dbo.Bestellposition (
        BestellungID int NOT NULL REFERENCES dbo.Bestellung (BestellungID),
        ProduktID int NOT NULL REFERENCES dbo.Produkt (ProduktID),
        Anzahl int NOT NULL,
        PRIMARY KEY (BestellungID, ProduktID));
GO

/* ---------- 2. Schlüsselspalten ermitteln (Primärschlüssel, z. B. ProduktID oder Produkt_ID) ---------- */
IF OBJECT_ID('tempdb..#ShopKeys') IS NOT NULL DROP TABLE #ShopKeys;
CREATE TABLE #ShopKeys (k sysname PRIMARY KEY, col sysname NULL);

-- erste Spalte des Primärschlüssels einer Tabelle
INSERT #ShopKeys (k, col)
SELECT v.k, (SELECT TOP 1 c.name
             FROM sys.indexes i
             JOIN sys.index_columns ic ON ic.object_id = i.object_id AND ic.index_id = i.index_id
             JOIN sys.columns c ON c.object_id = ic.object_id AND c.column_id = ic.column_id
             WHERE i.object_id = OBJECT_ID(v.t) AND i.is_primary_key = 1
             ORDER BY ic.key_ordinal)
FROM (VALUES ('ProduktPK', 'dbo.Produkt'), ('KundePK', 'dbo.Kunde'), ('BestellungPK', 'dbo.Bestellung')) AS v (k, t);

-- Fremdschlüssel-Spalten: gleicher Name wie der Primärschlüssel oder übliche Schreibweisen
DECLARE @produktPK sysname = (SELECT col FROM #ShopKeys WHERE k = 'ProduktPK');
DECLARE @kundePK sysname = (SELECT col FROM #ShopKeys WHERE k = 'KundePK');
DECLARE @bestellPK sysname = (SELECT col FROM #ShopKeys WHERE k = 'BestellungPK');

INSERT #ShopKeys (k, col)
SELECT v.k, (SELECT TOP 1 c.name
             FROM sys.columns c
             JOIN STRING_SPLIT(v.cands, ',') x ON c.name = LTRIM(RTRIM(x.value))
             WHERE c.object_id = OBJECT_ID(v.t)
             ORDER BY CHARINDEX(',' + c.name + ',', ',' + v.cands + ','))
FROM (VALUES
    ('BestellungKunde', 'dbo.Bestellung', ISNULL(@kundePK, '') + ',KundeID,Kunden_ID,Kunde_ID,KundenID'),
    ('PositionBestellung', 'dbo.Bestellposition', ISNULL(@bestellPK, '') + ',BestellungID,Bestell_ID,Bestellung_ID,BestellID'),
    ('PositionProdukt', 'dbo.Bestellposition', ISNULL(@produktPK, '') + ',ProduktID,Produkt_ID,ProduktNr')) AS v (k, t, cands);

IF EXISTS (SELECT 1 FROM #ShopKeys WHERE col IS NULL)
BEGIN
    DECLARE @missing nvarchar(400) = (SELECT STRING_AGG(k, ', ') FROM #ShopKeys WHERE col IS NULL);
    DECLARE @msg nvarchar(600) = N'Schlüsselspalten nicht gefunden: ' + @missing + N'. Bitte die Tabellenstruktur an den Entwickler schicken.';
    THROW 50001, @msg, 1;
END

DECLARE @info nvarchar(600) = (SELECT STRING_AGG(k + '=' + col, ', ') FROM #ShopKeys);
PRINT N'Schlüsselspalten: ' + @info;
GO

/* ---------- 3. Fehlende Spalten ergänzen ---------- */
-- Hilfsprozedur: Spalte nur anlegen, wenn keine der Alternativen existiert
IF OBJECT_ID('tempdb..#AddColumn') IS NOT NULL DROP PROCEDURE #AddColumn;
GO
CREATE PROCEDURE #AddColumn @table sysname, @candidates nvarchar(400), @definition nvarchar(400)
AS
BEGIN
    IF NOT EXISTS (SELECT 1 FROM sys.columns c
                   WHERE c.object_id = OBJECT_ID(@table)
                     AND c.name IN (SELECT LTRIM(RTRIM(value)) FROM STRING_SPLIT(@candidates, ',')))
    BEGIN
        DECLARE @sql nvarchar(max) = N'ALTER TABLE ' + @table + N' ADD ' + @definition + N';';
        EXEC (@sql);
        PRINT N'+ Spalte ergänzt: ' + @table + N' ' + @definition;
    END
END
GO

EXEC #AddColumn 'dbo.Produkt', 'Name,Bezeichnung,Produktname,ProduktName,Titel', 'Name nvarchar(80) NULL';
EXEC #AddColumn 'dbo.Produkt', 'Preis,Verkaufspreis,Stueckpreis,Stückpreis', 'Preis decimal(8,2) NULL';
EXEC #AddColumn 'dbo.Produkt', 'Kategorie', 'Kategorie nvarchar(40) NULL';
EXEC #AddColumn 'dbo.Produkt', 'Beschreibung', 'Beschreibung nvarchar(200) NULL';
EXEC #AddColumn 'dbo.Produkt', 'Aktiv', 'Aktiv bit NOT NULL CONSTRAINT DF_Produkt_Aktiv DEFAULT 1';

EXEC #AddColumn 'dbo.Kunde', 'Vorname', 'Vorname nvarchar(50) NULL';
EXEC #AddColumn 'dbo.Kunde', 'Nachname', 'Nachname nvarchar(50) NULL';
EXEC #AddColumn 'dbo.Kunde', 'Email,EMail,E_Mail,Mail', 'Email nvarchar(120) NULL';
EXEC #AddColumn 'dbo.Kunde', 'Telefon,Telefonnummer,Tel', 'Telefon nvarchar(30) NULL';
EXEC #AddColumn 'dbo.Kunde', 'Benutzername', 'Benutzername nvarchar(40) NULL';
EXEC #AddColumn 'dbo.Kunde', 'PasswortHash', 'PasswortHash nvarchar(200) NULL';
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = 'UX_Kunde_Benutzername' AND object_id = OBJECT_ID('dbo.Kunde'))
BEGIN
    EXEC (N'CREATE UNIQUE INDEX UX_Kunde_Benutzername ON dbo.Kunde (Benutzername) WHERE Benutzername IS NOT NULL');
    PRINT N'+ Index: Benutzername eindeutig';
END

EXEC #AddColumn 'dbo.Bestellung', 'Datum,Bestelldatum,Bestellzeit', 'Datum datetime2(0) NOT NULL CONSTRAINT DF_Bestellung_Datum DEFAULT SYSDATETIME()';
EXEC #AddColumn 'dbo.Bestellung', 'Status', 'Status nvarchar(20) NULL CONSTRAINT DF_Bestellung_Status DEFAULT N''offen''';
EXEC #AddColumn 'dbo.Bestellung', 'LieferortID', 'LieferortID int NULL';
EXEC #AddColumn 'dbo.Bestellung', 'ZeitfensterID', 'ZeitfensterID int NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Lieferdatum', 'Lieferdatum date NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Abholzeit', 'Abholzeit time(0) NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Zeitfensteraufpreis', 'Zeitfensteraufpreis decimal(8,2) NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Gesamtbetrag', 'Gesamtbetrag decimal(10,2) NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Zahlungsart', 'Zahlungsart nvarchar(20) NULL';
EXEC #AddColumn 'dbo.Bestellung', 'Bemerkung', 'Bemerkung nvarchar(200) NULL';

EXEC #AddColumn 'dbo.Bestellposition', 'Anzahl,Menge,Stueck,Stück,Stueckzahl,Stückzahl', 'Anzahl int NULL';
EXEC #AddColumn 'dbo.Bestellposition', 'Einzelpreis', 'Einzelpreis decimal(8,2) NULL';
GO

-- Online-Bestellungen haben noch keinen Mitarbeiter: Mitarbeiter-Spalte darf leer sein
DECLARE @col sysname, @type nvarchar(200);
SELECT TOP 1 @col = c.name, @type = TYPE_NAME(c.user_type_id)
FROM sys.columns c
WHERE c.object_id = OBJECT_ID('dbo.Bestellung') AND c.is_nullable = 0
  AND c.name IN ('MitarbeiterID', 'Mitarbeiter_ID', 'MitarbeiterNr', 'Mitarbeiter');
IF @col IS NOT NULL
BEGIN
    DECLARE @sql nvarchar(max) = N'ALTER TABLE dbo.Bestellung ALTER COLUMN ' + QUOTENAME(@col) + N' ' + @type + N' NULL;';
    EXEC (@sql);
    PRINT N'+ Bestellung.' + @col + N' darf jetzt leer sein';
END
GO

/* ---------- 4. Lieferorte und Zeitfenster ---------- */
IF OBJECT_ID('dbo.Lieferort', 'U') IS NULL
    CREATE TABLE dbo.Lieferort (
        LieferortID int IDENTITY PRIMARY KEY,
        Name nvarchar(80) NOT NULL CONSTRAINT UQ_Lieferort_Name UNIQUE,
        Art nvarchar(20) NOT NULL CONSTRAINT CK_Lieferort_Art CHECK (Art IN (N'Lieferung', N'Abholung')),
        Sortierung int NOT NULL CONSTRAINT DF_Lieferort_Sortierung DEFAULT 0);

IF OBJECT_ID('dbo.Zeitfenster', 'U') IS NULL
    CREATE TABLE dbo.Zeitfenster (
        ZeitfensterID int IDENTITY PRIMARY KEY,
        LieferortID int NULL CONSTRAINT FK_Zeitfenster_Lieferort REFERENCES dbo.Lieferort (LieferortID),
        Typ nvarchar(10) NOT NULL CONSTRAINT CK_Zeitfenster_Typ CHECK (Typ IN (N'fix', N'eigen')),
        Datum date NULL,            -- NULL = fixes Fenster, gilt an jedem Schultag
        Beginn time(0) NOT NULL,
        Ende time(0) NOT NULL,
        Aufpreis decimal(8,2) NOT NULL CONSTRAINT DF_Zeitfenster_Aufpreis DEFAULT 0,
        CONSTRAINT CK_Zeitfenster_Zeit CHECK (Ende > Beginn));
GO

MERGE dbo.Lieferort AS t
USING (VALUES (N'HTL Hollabrunn', N'Lieferung', 1),
              (N'Lebensmitteltechnologie', N'Lieferung', 2),
              (N'HLW Hollabrunn', N'Lieferung', 3),
              (N'Abholung in der Bäckerei', N'Abholung', 4)) AS s (Name, Art, Sortierung)
ON t.Name = s.Name
WHEN NOT MATCHED THEN INSERT (Name, Art, Sortierung) VALUES (s.Name, s.Art, s.Sortierung);
GO

INSERT dbo.Zeitfenster (LieferortID, Typ, Datum, Beginn, Ende, Aufpreis)
SELECT l.LieferortID, N'fix', NULL, s.Beginn, s.Ende, 0
FROM (VALUES (N'HTL Hollabrunn', CAST('13:10' AS time(0)), CAST('13:30' AS time(0))),
             (N'Lebensmitteltechnologie', CAST('13:35' AS time(0)), CAST('13:50' AS time(0))),
             (N'HLW Hollabrunn', CAST('13:55' AS time(0)), CAST('14:10' AS time(0)))) AS s (Ort, Beginn, Ende)
JOIN dbo.Lieferort l ON l.Name = s.Ort
WHERE NOT EXISTS (SELECT 1 FROM dbo.Zeitfenster z WHERE z.LieferortID = l.LieferortID AND z.Typ = N'fix');
GO

IF OBJECT_ID('FK_Bestellung_Lieferort') IS NULL
    ALTER TABLE dbo.Bestellung ADD CONSTRAINT FK_Bestellung_Lieferort FOREIGN KEY (LieferortID) REFERENCES dbo.Lieferort (LieferortID);
IF OBJECT_ID('FK_Bestellung_Zeitfenster') IS NULL
    ALTER TABLE dbo.Bestellung ADD CONSTRAINT FK_Bestellung_Zeitfenster FOREIGN KEY (ZeitfensterID) REFERENCES dbo.Zeitfenster (ZeitfensterID);
GO

/* ---------- 5. Shop-Produkte einfügen (nur fehlende) ---------- */
DECLARE @nameCol sysname = (SELECT TOP 1 name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Produkt')
                            AND name IN ('Name', 'Bezeichnung', 'Produktname', 'ProduktName', 'Titel')
                            ORDER BY CASE name WHEN 'Name' THEN 0 ELSE 1 END);
DECLARE @priceCol sysname = (SELECT TOP 1 name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Produkt')
                             AND name IN ('Preis', 'Verkaufspreis', 'Stueckpreis', N'Stückpreis')
                             ORDER BY CASE name WHEN 'Preis' THEN 0 ELSE 1 END);
DECLARE @pk sysname = (SELECT col FROM #ShopKeys WHERE k = 'ProduktPK');
DECLARE @identity bit = COLUMNPROPERTY(OBJECT_ID('dbo.Produkt'), @pk, 'IsIdentity');

DECLARE @seed TABLE (Nr int IDENTITY, Name nvarchar(80), Kategorie nvarchar(40), Preis decimal(8,2), Beschreibung nvarchar(200));
INSERT @seed (Name, Kategorie, Preis, Beschreibung) VALUES
 (N'Kaisersemmel', N'Gebäck', 0.65, N'Knusprig, frisch aus dem Ofen'),
 (N'Kornspitz', N'Gebäck', 1.10, N'Mit Roggen und Saaten'),
 (N'Mohnflesserl', N'Gebäck', 0.95, N'Geflochten, mit Mohn'),
 (N'Salzstangerl', N'Gebäck', 0.90, N'Mit Kümmel und Salz'),
 (N'Käsestange', N'Gebäck', 1.80, N'Mit überbackenem Bergkäse'),
 (N'Bauernbrot 1 kg', N'Brot', 4.20, N'Roggenmischbrot, lange Teigführung'),
 (N'Bauernbrot ½ kg', N'Brot', 2.40, N'Das kleine Bauernbrot'),
 (N'Vollkornbrot', N'Brot', 3.80, N'Mit Sonnenblumenkernen'),
 (N'Schinken-Käse-Semmel', N'Belegtes', 3.20, N'Schinken, Gouda, Salat'),
 (N'Extrawurstsemmel', N'Belegtes', 2.80, N'Klassiker mit Essiggurkerl'),
 (N'Leberkässemmel', N'Belegtes', 3.40, N'Warm, mit Senf auf Wunsch'),
 (N'Veggie-Weckerl', N'Belegtes', 3.50, N'Hummus, Gemüse, Rucola'),
 (N'Coca-Cola 0,5 l', N'Getränke', 2.20, NULL),
 (N'Coca-Cola Zero 0,5 l', N'Getränke', 2.20, N'Ohne Zucker'),
 (N'Fanta 0,5 l', N'Getränke', 2.20, NULL),
 (N'Fanta Zero 0,5 l', N'Getränke', 2.20, N'Ohne Zucker'),
 (N'Sprite 0,5 l', N'Getränke', 2.20, NULL),
 (N'Sprite Zero 0,5 l', N'Getränke', 2.20, N'Ohne Zucker'),
 (N'Mineralwasser 0,5 l', N'Getränke', 1.50, N'Prickelnd');

DECLARE @i int = 1, @max int = (SELECT MAX(Nr) FROM @seed), @name nvarchar(80), @kat nvarchar(40), @preis decimal(8,2), @beschr nvarchar(200), @sql nvarchar(max), @exists bit;
WHILE @i <= @max
BEGIN
    SELECT @name = Name, @kat = Kategorie, @preis = Preis, @beschr = Beschreibung FROM @seed WHERE Nr = @i;
    SET @sql = N'SELECT @e = CASE WHEN EXISTS (SELECT 1 FROM dbo.Produkt WHERE ' + QUOTENAME(@nameCol) + N' = @n) THEN 1 ELSE 0 END;';
    EXEC sp_executesql @sql, N'@n nvarchar(80), @e bit OUTPUT', @n = @name, @e = @exists OUTPUT;
    IF @exists = 0
    BEGIN
        IF @identity = 1
            SET @sql = N'INSERT dbo.Produkt (' + QUOTENAME(@nameCol) + N', ' + QUOTENAME(@priceCol) + N', Kategorie, Beschreibung) VALUES (@n, @p, @k, @b);';
        ELSE
            SET @sql = N'INSERT dbo.Produkt (' + QUOTENAME(@pk) + N', ' + QUOTENAME(@nameCol) + N', ' + QUOTENAME(@priceCol) + N', Kategorie, Beschreibung)
                         SELECT ISNULL(MAX(' + QUOTENAME(@pk) + N'), 0) + 1, @n, @p, @k, @b FROM dbo.Produkt WITH (UPDLOCK, HOLDLOCK);';
        EXEC sp_executesql @sql, N'@n nvarchar(80), @p decimal(8,2), @k nvarchar(40), @b nvarchar(200)', @n = @name, @p = @preis, @k = @kat, @b = @beschr;
        PRINT N'+ Produkt: ' + @name;
    END
    SET @i += 1;
END
GO

/* ---------- 6. Sicht für die Bestellübersicht im Admin-Bereich ---------- */
DECLARE @nameCol sysname = (SELECT TOP 1 name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Produkt')
                            AND name IN ('Name', 'Bezeichnung', 'Produktname', 'ProduktName', 'Titel')
                            ORDER BY CASE name WHEN 'Name' THEN 0 ELSE 1 END);
DECLARE @qtyCol sysname = (SELECT TOP 1 name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Bestellposition')
                           AND name IN ('Anzahl', 'Menge', 'Stueck', N'Stück', 'Stueckzahl', N'Stückzahl')
                           ORDER BY CASE name WHEN 'Anzahl' THEN 0 ELSE 1 END);
DECLARE @dateCol sysname = (SELECT TOP 1 name FROM sys.columns WHERE object_id = OBJECT_ID('dbo.Bestellung')
                            AND name IN ('Datum', 'Bestelldatum', 'Bestellzeit')
                            ORDER BY CASE name WHEN 'Datum' THEN 0 ELSE 1 END);
DECLARE @pPK sysname = (SELECT col FROM #ShopKeys WHERE k = 'ProduktPK');
DECLARE @kPK sysname = (SELECT col FROM #ShopKeys WHERE k = 'KundePK');
DECLARE @bPK sysname = (SELECT col FROM #ShopKeys WHERE k = 'BestellungPK');
DECLARE @bK sysname = (SELECT col FROM #ShopKeys WHERE k = 'BestellungKunde');
DECLARE @posB sysname = (SELECT col FROM #ShopKeys WHERE k = 'PositionBestellung');
DECLARE @posP sysname = (SELECT col FROM #ShopKeys WHERE k = 'PositionProdukt');
DECLARE @sql nvarchar(max) = N'
CREATE OR ALTER VIEW dbo.vShopBestellungen AS
SELECT b.' + QUOTENAME(@bPK) + N' AS Nr,
       b.Lieferdatum,
       CASE WHEN b.Abholzeit IS NOT NULL THEN CONVERT(varchar(5), b.Abholzeit, 108)
            ELSE CONVERT(varchar(5), z.Beginn, 108) + ''-'' + CONVERT(varchar(5), z.Ende, 108) END AS Uhrzeit,
       l.Name AS Ort,
       CASE WHEN z.Typ = N''eigen'' THEN N''eigenes Fenster'' WHEN z.Typ = N''fix'' THEN N''fixes Fenster'' ELSE N''Abholung'' END AS Zeitfenster,
       LTRIM(CONCAT(k.Vorname, '' '', k.Nachname)) AS Kunde,
       (SELECT STRING_AGG(CONCAT(bp.' + QUOTENAME(@qtyCol) + N', ''x '', p.' + QUOTENAME(@nameCol) + N'), '', '')
          FROM dbo.Bestellposition bp JOIN dbo.Produkt p ON p.' + QUOTENAME(@pPK) + N' = bp.' + QUOTENAME(@posP) + N'
         WHERE bp.' + QUOTENAME(@posB) + N' = b.' + QUOTENAME(@bPK) + N') AS Positionen,
       b.Gesamtbetrag,
       b.Zahlungsart,
       b.Status,
       b.' + QUOTENAME(@dateCol) + N' AS BestelltAm
FROM dbo.Bestellung b
JOIN dbo.Kunde k ON k.' + QUOTENAME(@kPK) + N' = b.' + QUOTENAME(@bK) + N'
LEFT JOIN dbo.Lieferort l ON l.LieferortID = b.LieferortID
LEFT JOIN dbo.Zeitfenster z ON z.ZeitfensterID = b.ZeitfensterID
WHERE b.LieferortID IS NOT NULL;';
EXEC (@sql);
PRINT N'+ Sicht vShopBestellungen aktualisiert';
GO

PRINT N'Fertig: Datenbank ist bereit für den Shop.';

/* Falls die App mit einem eigenen Login (z. B. dbbrowser) läuft, braucht dieser zusätzlich:
   GRANT INSERT ON dbo.Kunde TO dbbrowser;
   GRANT INSERT ON dbo.Bestellung TO dbbrowser;
   GRANT INSERT ON dbo.Bestellposition TO dbbrowser;
   GRANT INSERT ON dbo.Zeitfenster TO dbbrowser;
*/
