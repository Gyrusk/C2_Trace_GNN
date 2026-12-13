# C2-TRACE offline launcher (Windows PowerShell 5.1+).
# Starts the local API + built frontend on http://127.0.0.1:8765 . Never downloads data or trains models.
param([int]$Port = 8765, [switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

$py = Join-Path $PSScriptRoot '.venv\Scripts\python.exe'
if (-not (Test-Path $py)) { Write-Host 'Python environment missing. Run .\setup.ps1 first.' -ForegroundColor Red; exit 1 }
$need = @('data\processed\events', 'data\processed\checkpoints', 'artifacts\metrics\results.json', 'artifacts\demo_cache\case_index.json', 'frontend\dist\index.html')
$missing = $need | Where-Object { -not (Test-Path $_) }
if ($missing) {
  Write-Host 'Missing prepared files:' -ForegroundColor Red
  $missing | ForEach-Object { Write-Host "  $_" }
  Write-Host 'Prepare them once with: .\setup.ps1 -Data -Train   (see README.md)'
  exit 1
}
$preds = Get-ChildItem artifacts\predictions -Filter 'heldout_*.parquet' -ErrorAction SilentlyContinue
Write-Host "C2-TRACE: $($preds.Count) model(s) with held-out predictions available."
Write-Host "Starting on http://127.0.0.1:$Port  (Ctrl+C to stop)"
if (-not $NoBrowser) { Start-Job -ScriptBlock { param($u) Start-Sleep 5; Start-Process $u } -ArgumentList "http://127.0.0.1:$Port/" | Out-Null }
& $py -X utf8 -W ignore -m uvicorn backend.main:app --host 127.0.0.1 --port $Port
