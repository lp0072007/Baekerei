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

function Test-AppPort([int]$p) {
    # Direkt auf 127.0.0.1 pruefen: "localhost" ist unter Windows oft zuerst IPv6 (::1)
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync('127.0.0.1', $p)
        return ($task.Wait(1000) -and $client.Connected)
    } catch { return $false } finally { $client.Close() }
}

$app = $null
if (Test-AppPort $port) {
    Write-Host "App laeuft bereits auf Port $port, nutze diese." -ForegroundColor Cyan
} else {
    Write-Host "Starte App auf http://localhost:$port ..." -ForegroundColor Cyan
    $app = Start-Process -FilePath 'cmd.exe' -ArgumentList '/k', 'title Datenbankbrowser && npm start' -PassThru

    # Warten, bis die App antwortet
    $ready = $false
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Seconds 1
        if (Test-AppPort $port) { $ready = $true; break }
    }
    if (-not $ready) {
        Write-Host 'Die App startet nicht. Fehlermeldung im zweiten Fenster ansehen.' -ForegroundColor Red
        Read-Host 'Enter zum Schliessen'; exit 1
    }
}

Write-Host 'App laeuft. Starte Tunnel ...' -ForegroundColor Cyan
try {
    $shown = $false
    & cloudflared tunnel --url "http://127.0.0.1:$port" 2>&1 | ForEach-Object {
        $text = "$_"
        Write-Host $text -ForegroundColor DarkGray
        if (-not $shown -and $text -match 'https://(?!api\.)[a-z0-9-]+\.trycloudflare\.com') {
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
