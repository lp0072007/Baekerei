# Startet den Datenbankbrowser und einen Cloudflare-Tunnel fuer Praesentationen.
# Start per Doppelklick auf start-demo.cmd. Beenden: Strg + C in diesem Fenster.

Set-Location $PSScriptRoot

if (-not (Test-Path '.env')) {
    Write-Host 'Keine .env im Projektordner gefunden (siehe ANLEITUNG.md, Schritt 3).' -ForegroundColor Red
    Read-Host 'Enter zum Schliessen'; exit 1
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host 'Node.js fehlt: https://nodejs.org' -ForegroundColor Red
    Read-Host 'Enter zum Schliessen'; exit 1
}
if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Write-Host 'cloudflared fehlt. Installieren mit:  winget install --id Cloudflare.cloudflared' -ForegroundColor Yellow
    Write-Host 'Danach dieses Fenster schliessen und neu starten.'
    Read-Host 'Enter zum Schliessen'; exit 1
}
if (-not (Test-Path 'node_modules')) { npm install }

# Port aus der .env lesen (Standard 3000)
$port = 3000
$line = Select-String -Path '.env' -Pattern '^\s*PORT\s*=\s*(\d+)' | Select-Object -First 1
if ($line) { $port = [int]$line.Matches[0].Groups[1].Value }

# Nur fuer diesen Start: dem Tunnel als Proxy vertrauen (echte IP fuer die Login-Sperre),
# App bleibt trotzdem nur lokal erreichbar. Die .env wird nicht veraendert.
$env:TRUST_PROXY = 'loopback'
$env:HOST = '127.0.0.1'

Write-Host "Starte App auf http://localhost:$port ..." -ForegroundColor Cyan
$app = Start-Process -FilePath 'cmd.exe' -ArgumentList '/k', 'title Datenbankbrowser && npm start' -PassThru

# Warten, bis die App antwortet
$ready = $false
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep -Seconds 1
    try {
        Invoke-WebRequest -Uri "http://localhost:$port/" -UseBasicParsing -TimeoutSec 2 | Out-Null
        $ready = $true; break
    } catch { }
}
if (-not $ready) {
    Write-Host 'Die App startet nicht. Fehlermeldung im zweiten Fenster ansehen.' -ForegroundColor Red
    Read-Host 'Enter zum Schliessen'; exit 1
}

Write-Host 'App laeuft. Starte Tunnel ...' -ForegroundColor Cyan
try {
    $shown = $false
    & cloudflared tunnel --url "http://localhost:$port" 2>&1 | ForEach-Object {
        $text = "$_"
        if (-not $shown -and $text -match 'https://[a-z0-9-]+\.trycloudflare\.com') {
            $shown = $true
            $url = $Matches[0]
            try { Set-Clipboard -Value $url } catch { }
            Write-Host ''
            Write-Host '==============================================================' -ForegroundColor Green
            Write-Host "  Link zum Weiterschicken:  $url" -ForegroundColor Green
            Write-Host '  (bereits in die Zwischenablage kopiert)' -ForegroundColor Green
            Write-Host '  Beenden: Strg + C' -ForegroundColor Green
            Write-Host '==============================================================' -ForegroundColor Green
            Write-Host ''
        }
    }
}
finally {
    Write-Host 'Beende App ...'
    if ($app -and -not $app.HasExited) { & taskkill /PID $app.Id /T /F | Out-Null }
}
