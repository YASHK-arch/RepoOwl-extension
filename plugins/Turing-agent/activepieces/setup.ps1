<#
.SYNOPSIS
    Bootstraps self-hosted Activepieces (unlimited workflow executions) for Turing-agent.

.DESCRIPTION
    1. Verifies Docker & Docker Compose are installed and running.
    2. Creates plugins/Turing-agent/activepieces/.env from .env.example if missing,
       generating cryptographically random secrets for AP_ENCRYPTION_KEY, AP_JWT_SECRET,
       AP_API_KEY, and AP_POSTGRES_PASSWORD.
    3. Starts Activepieces (app, worker, postgres, redis) via docker compose up -d.
    4. Prints next steps to import/sync the Turing-agent workflows.
#>

param (
    [switch]$SkipStart
)

$ErrorActionPreference = "Stop"
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$EnvExample = Join-Path $ScriptDir ".env.example"
$EnvFile = Join-Path $ScriptDir ".env"
$ComposeFile = Join-Path $ScriptDir "docker-compose.yml"

function New-RandomHex {
    param([int]$ByteLength = 16)
    $bytes = New-Object byte[] $ByteLength
    $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes)
    $rng.Dispose()
    return ($bytes | ForEach-Object { $_.ToString("x2") }) -join ""
}

if (-not (Test-Path $EnvFile)) {
    Write-Host "[Activepieces] Creating .env from .env.example with generated secrets..." -ForegroundColor Cyan
    $content = Get-Content -Path $EnvExample -Raw
    $encKey = New-RandomHex -ByteLength 16      # 32 hex chars (128-bit hex string expected by AP_ENCRYPTION_KEY)
    $jwtSecret = New-RandomHex -ByteLength 32   # 64 hex chars
    $apiKey = New-RandomHex -ByteLength 24      # 48 hex chars
    $pgPassword = New-RandomHex -ByteLength 16  # 32 hex chars

    $content = $content -replace "(?m)^AP_ENCRYPTION_KEY=$", "AP_ENCRYPTION_KEY=$encKey"
    $content = $content -replace "(?m)^AP_JWT_SECRET=$", "AP_JWT_SECRET=$jwtSecret"
    $content = $content -replace "(?m)^AP_API_KEY=$", "AP_API_KEY=$apiKey"
    $content = $content -replace "(?m)^AP_POSTGRES_PASSWORD=$", "AP_POSTGRES_PASSWORD=$pgPassword"

    Set-Content -Path $EnvFile -Value $content -Encoding UTF8 -NoNewline
    Write-Host "[Activepieces] Created $EnvFile (gitignored)." -ForegroundColor Green
} else {
    Write-Host "[Activepieces] Existing .env found — keeping current secrets." -ForegroundColor Gray
}

if ($SkipStart) {
    Write-Host "[Activepieces] -SkipStart specified; skipping docker compose up." -ForegroundColor Yellow
    exit 0
}

if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Write-Error "Docker is not installed or not in PATH. Install Docker Desktop first: https://www.docker.com/products/docker-desktop/"
    exit 1
}

docker info *> $null
if ($LASTEXITCODE -ne 0) {
    Write-Error "Docker daemon is not running. Start Docker Desktop and re-run .\setup.ps1."
    exit 1
}

Write-Host "[Activepieces] Starting self-hosted Activepieces stack (unlimited executions)..." -ForegroundColor Cyan
docker compose -f $ComposeFile --env-file $EnvFile up -d
if ($LASTEXITCODE -ne 0) {
    Write-Error "docker compose up failed."
    exit 1
}

$PortLine = Select-String -Path $EnvFile -Pattern "^AP_PORT=(.+)$" | Select-Object -First 1
$Port = if ($PortLine) { $PortLine.Matches[0].Groups[1].Value.Trim() } else { "8080" }
$Url = "http://localhost:$Port"

Write-Host "`n[Activepieces] Waiting for Activepieces UI at $Url ..." -ForegroundColor Cyan
$Ready = $false
for ($i = 0; $i -lt 30; $i++) {
    try {
        $resp = Invoke-WebRequest -Uri "$Url/api/v1/flags" -UseBasicParsing -TimeoutSec 3
        if ($resp.StatusCode -eq 200) {
            $Ready = $true
            break
        }
    } catch {
        Start-Sleep -Seconds 2
    }
}

if ($Ready) {
    Write-Host "[Activepieces] Ready at $Url" -ForegroundColor Green
} else {
    Write-Host "[Activepieces] Containers started (still warming up). Check logs with:" -ForegroundColor Yellow
    Write-Host "  docker compose -f `"$ComposeFile`" logs -f app" -ForegroundColor Gray
}

Write-Host @"

Next steps:
  1. Open $Url and create your local admin account.
  2. Fill ACTIVEPIECES_EMAIL, ACTIVEPIECES_PASSWORD, and GITHUB_TOKEN in:
       $EnvFile
  3. Sync and publish all 4 Turing-agent flows:
       python ..\scripts\sync_activepieces_flows.py
  4. Point GitHub / Jira webhooks to the printed /api/v1/webhooks/<flowId> URLs
     (use a public URL such as Cloudflare Tunnel, ngrok, or a VPS when testing live).
"@ -ForegroundColor Cyan
