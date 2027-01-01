# RITA Live 3D Defense Demo Launcher
# Starts the real 7-Agent Python + SciPy HiGHS presentation server on port 8765
# and opens http://127.0.0.1:8765/ in your browser automatically.

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$Python = Join-Path $RepoRoot ".venv\Scripts\python.exe"
$Server = Join-Path $PSScriptRoot "server.py"

if (-not (Test-Path $Python)) {
    Write-Host "Virtual environment not found at $Python, falling back to system python." -ForegroundColor Yellow
    $Python = "python"
}

Write-Host "====================================================" -ForegroundColor Yellow
Write-Host "  RITA Live 3D Defense Demo (7-Agent + Game Theory)" -ForegroundColor Yellow
Write-Host "====================================================" -ForegroundColor Yellow
Write-Host "Starting real Python Multi-Agent + HiGHS server on http://127.0.0.1:8765/ ..."

Start-Job -ScriptBlock {
    Start-Sleep -Seconds 3
    Start-Process "http://127.0.0.1:8765/"
} | Out-Null

& $Python $Server
