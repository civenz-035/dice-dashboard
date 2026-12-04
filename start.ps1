<#
.SYNOPSIS
  Starts the Dice Lab Dashboard with one command (Vite frontend + live API).

.DESCRIPTION
  What it does, in order:
    1. checks Node.js / Python
    2. installs dependencies on first run (npm install / pip install -r)
    3. frees ports 3000 and 7374 if an old run is still holding them
    4. starts the FastAPI live API in the background (log in %TEMP%\dice-dashboard)
    5. starts Vite in the foreground and opens http://localhost:3000
  Ctrl+C stops the frontend and the backend together.

.PARAMETER Sim
  Skip the live API backend (simulation only, no real-bet endpoints).

.PARAMETER NoOpen
  Do not open the browser.

.EXAMPLE
  .\start.ps1

.EXAMPLE
  .\start.ps1 -Sim
#>
[CmdletBinding()]
param(
  [switch]$Sim,
  [switch]$NoOpen
)

$ErrorActionPreference = 'Stop'

$Root      = $PSScriptRoot
$Frontend  = Join-Path $Root 'frontend'
$Backend   = Join-Path $Root 'backend'
$FrontPort = 3000
$ApiPort   = if ($env:DASHBOARD_API_PORT) { [int]$env:DASHBOARD_API_PORT } else { 7374 }

# Bind the API where the Lightsail Caddy can reach it: the Tailscale IP, not
# loopback. (Caddy reverse-proxies /api/* to this machine so LIVE bets leave
# from the home IP.) Vite's proxy follows the same host so localhost:3000
# keeps working. Set DASHBOARD_API_HOST=127.0.0.1 to opt out.
$ApiHost = $env:DASHBOARD_API_HOST
if (-not $ApiHost) {
  foreach ($cand in @('tailscale', 'C:\Program Files\Tailscale\tailscale.exe')) {
    try {
      $tsIp = @(& $cand ip -4 2>$null) | Select-Object -First 1
      if ($tsIp) { $ApiHost = $tsIp.Trim(); break }
    } catch { }
  }
}
if (-not $ApiHost) { $ApiHost = '127.0.0.1' }
$env:DASHBOARD_API_HOST = $ApiHost
if (-not $env:DASHBOARD_API_URL) { $env:DASHBOARD_API_URL = "http://${ApiHost}:$ApiPort" }
$HealthHost = if ($ApiHost -in @('0.0.0.0', '::')) { '127.0.0.1' } else { $ApiHost }
$Url       = "http://localhost:$FrontPort"
$HealthUrl = "http://${HealthHost}:$ApiPort/api/health"
$LogDir    = Join-Path $env:TEMP 'dice-dashboard'

function Write-Step($msg) { Write-Host "  $msg" -ForegroundColor DarkGray }
function Write-Ok($msg)   { Write-Host "  [ok] $msg" -ForegroundColor Green }
function Write-Warn2($msg){ Write-Host "  [!]  $msg" -ForegroundColor Yellow }
function Fail($msg)       { Write-Host "  [x]  $msg" -ForegroundColor Red; exit 1 }

# ── helpers ───────────────────────────────────────────────────────────

function Get-PortOwner([int]$Port) {
  $conns = @(Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
  return @($conns | Select-Object -ExpandProperty OwningProcess -Unique)
}

function Clear-Port([int]$Port, [string]$Label) {
  $owners = Get-PortOwner $Port
  if ($owners.Count -eq 0) { return }

  foreach ($procId in $owners) {
    $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
    if (-not $proc) { continue }

    # Only take back ports from our own stack. Anything else is the user's
    # business — refuse and let them decide.
    if ($proc.ProcessName -notmatch '^(node|python|pythonw|uvicorn)$') {
      Fail "$Label port $Port is held by '$($proc.ProcessName)' (PID $procId). Close it, then run again."
    }

    Write-Warn2 "$Label port $Port was still held by $($proc.ProcessName) (PID $procId) - stopping it"
    & taskkill /PID $procId /T /F *> $null
  }

  for ($i = 0; $i -lt 40; $i++) {
    if ((Get-PortOwner $Port).Count -eq 0) {
      Write-Ok "$Label port $Port is free"
      return
    }
    Start-Sleep -Milliseconds 250
  }
  Fail "Could not free $Label port $Port"
}

function Wait-Healthy([string]$CheckUrl, [int]$TimeoutSec) {
  $deadline = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $deadline) {
    try {
      $res = Invoke-WebRequest -Uri $CheckUrl -UseBasicParsing -TimeoutSec 2
      if ($res.StatusCode -eq 200) { return $true }
    } catch {
      # not up yet
    }
    Start-Sleep -Milliseconds 400
  }
  return $false
}

function Resolve-Python {
  if (Get-Command python -ErrorAction SilentlyContinue) {
    return @{ Exe = 'python'; Prefix = @() }
  }
  if (Get-Command py -ErrorAction SilentlyContinue) {
    return @{ Exe = 'py'; Prefix = @('-3') }
  }
  Fail 'Python 3.9+ not found. Install it from https://www.python.org/downloads/ (tick "Add python.exe to PATH").'
}

# ── banner ────────────────────────────────────────────────────────────

Write-Host ''
Write-Host '  Dice Lab Dashboard' -ForegroundColor White
Write-Host "  frontend : $Url"
if ($Sim) {
  Write-Host '  live api : off (-Sim)' -ForegroundColor DarkGray
} else {
  Write-Host "  live api : http://${ApiHost}:$ApiPort"
  if ($ApiHost -ne '127.0.0.1') { Write-Host "             (reachable from Lightsail via Tailscale)" -ForegroundColor DarkGray }
}
Write-Host ''

# ── 1. prerequisites ──────────────────────────────────────────────────

Write-Step 'Checking prerequisites...'
if (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Fail 'Node.js not found. Install Node.js 18+ from https://nodejs.org/ and run again.'
}
Write-Ok "Node $(node -v)"

$py = Resolve-Python
& $py.Exe @($py.Prefix + @('-c', 'import sys; print(sys.version.split()[0])')) 2>$null | Out-Null
if ($LASTEXITCODE -ne 0) { Fail 'Python does not run. Reinstall Python 3.9+.' }
Write-Ok "Python $((& $py.Exe @($py.Prefix + @('-c', 'import sys; print(sys.version.split()[0])'))))"

if (-not (Test-Path (Join-Path $Frontend 'node_modules'))) {
  Write-Warn2 'frontend/node_modules missing - running npm install (first run only)'
  Push-Location $Frontend
  try { & npm install; if ($LASTEXITCODE -ne 0) { Fail 'npm install failed' } }
  finally { Pop-Location }
}
Write-Ok 'frontend dependencies present'

# ── 2. ports ──────────────────────────────────────────────────────────

Write-Step 'Checking ports...'
Clear-Port $FrontPort 'frontend'
if (-not $Sim) { Clear-Port $ApiPort 'live api' }

# ── 3. backend ────────────────────────────────────────────────────────

$backendProc = $null

try {
  if (-not $Sim) {
    & $py.Exe @($py.Prefix + @('-c', 'import fastapi, uvicorn')) 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
      Write-Warn2 'FastAPI missing - installing backend requirements'
      Push-Location $Backend
      try {
        & $py.Exe @($py.Prefix + @('-m', 'pip', 'install', '-r', 'requirements.txt'))
        if ($LASTEXITCODE -ne 0) { Fail 'pip install failed' }
      }
      finally { Pop-Location }
    }

    New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
    $outLog = Join-Path $LogDir 'live-api.log'
    $errLog = Join-Path $LogDir 'live-api.err.log'

    Write-Step 'Starting live API...'
    $backendProc = Start-Process -FilePath $py.Exe `
      -ArgumentList (@($py.Prefix) + @('live_api.py')) `
      -WorkingDirectory $Backend -PassThru -WindowStyle Hidden `
      -RedirectStandardOutput $outLog -RedirectStandardError $errLog

    if (Wait-Healthy $HealthUrl 25) {
      Write-Ok "live API ready (PID $($backendProc.Id))"

      # Watchdog: if this launcher dies for any reason (Ctrl+C, closed window,
      # hard kill) the hidden backend would survive on its own. A tiny python
      # helper (~10 MB, idle CPU) waits for the launcher to exit, then stops
      # the backend so port 7374 is never left busy.
      $watchScript = Join-Path $LogDir 'watchdog.py'
      @'
import ctypes, subprocess, sys

parent, backend = int(sys.argv[1]), int(sys.argv[2])
SYNCHRONIZE = 0x00100000
handle = ctypes.windll.kernel32.OpenProcess(SYNCHRONIZE, False, parent)
if not handle:
    sys.exit(0)
ctypes.windll.kernel32.WaitForSingleObject(handle, 0xFFFFFFFF)
subprocess.run(["taskkill", "/PID", str(backend), "/T", "/F"], capture_output=True)
'@ | Set-Content -Path $watchScript -Encoding ASCII

      Start-Process -FilePath $py.Exe `
        -ArgumentList (@($py.Prefix) + @($watchScript, "$PID", "$($backendProc.Id)")) `
        -WindowStyle Hidden | Out-Null
    } else {
      Write-Warn2 "live API did not answer within 25s - see $errLog"
      if (Test-Path $errLog) { Get-Content $errLog -Tail 12 | ForEach-Object { Write-Host "      $_" -ForegroundColor DarkGray } }
      Write-Warn2 'Continuing in simulation-only mode (LIVE tab will not work).'
      if ($backendProc -and -not $backendProc.HasExited) { & taskkill /PID $backendProc.Id /T /F *> $null }
      $backendProc = $null
    }
  }

  # ── 4. frontend ──────────────────────────────────────────────────────

  if (-not $NoOpen) {
    # Small detached helper: wait for Vite, then open the browser.
    $opener = "Start-Sleep -Seconds 4; Start-Process '$Url'"
    Start-Process -FilePath 'powershell' `
      -ArgumentList @('-NoProfile', '-WindowStyle', 'Hidden', '-Command', $opener) `
      -WindowStyle Hidden | Out-Null
  }

  Write-Host ''
  Write-Host "  Dashboard: $Url   (Ctrl+C stops everything)" -ForegroundColor Cyan
  Write-Host ''

  Push-Location $Frontend
  try {
    & npm run dev
  }
  finally {
    Pop-Location
  }
}
finally {
  if ($backendProc -and -not $backendProc.HasExited) {
    & taskkill /PID $backendProc.Id /T /F *> $null
    Write-Host ''
    Write-Host '  live API stopped' -ForegroundColor DarkGray
  }
}
