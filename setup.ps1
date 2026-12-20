# C2-TRACE one-time setup (Windows PowerShell 5.1+). Needs Python 3.12 and Node 20+ on PATH.
#   .\setup.ps1              -> Python venv + packages, frontend build
#   .\setup.ps1 -Data        -> also download CTU-13 .binetflow files (passive flow records only) and preprocess
#   .\setup.ps1 -Data -Train -> also train/evaluate all models (GPU recommended; several hours on CPU)
#   .\setup.ps1 -Prepared    -> instead of -Data -Train: get the processed flows + trained models (~610 MB)
#                               from the GitHub release; no training, no GPU needed. Add -Zip <path> for a local copy.
param([switch]$Data, [switch]$Train, [switch]$Cpu, [switch]$Prepared, [string]$Zip)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Invoke-Step($what, [scriptblock]$cmd) { Write-Host "`n== $what" -ForegroundColor Cyan; & $cmd; if ($LASTEXITCODE -ne 0) { throw "$what failed ($LASTEXITCODE)" } }

if (-not (Test-Path .venv\Scripts\python.exe)) { Invoke-Step 'Create venv' { py -3.12 -m venv .venv } }
$py = '.\.venv\Scripts\python.exe'
$idx = if ($Cpu) { 'https://download.pytorch.org/whl/cpu' } else { 'https://download.pytorch.org/whl/cu128' }
Invoke-Step 'Install Python packages' { & $py -m pip install --upgrade pip; & $py -m pip install -r requirements.lock.txt --extra-index-url $idx }
Invoke-Step 'Install frontend packages' { Push-Location frontend; npm ci; Pop-Location }
Invoke-Step 'Build frontend' { Push-Location frontend; npm run build; Pop-Location }

if ($Prepared -or $Zip) {
  $fa = @('-X', 'utf8', 'scripts\fetch_prepared.py'); if ($Zip) { $fa += @('--zip', $Zip) }
  Invoke-Step 'Install prepared data and models' { & $py @fa }
}
if ($Data) {
  Invoke-Step 'Download CTU-13 flow files' { & $py -X utf8 scripts\download_dataset.py }
  Invoke-Step 'Verify and index'          { & $py -X utf8 scripts\extract_dataset.py }
  Invoke-Step 'Profile dataset'           { & $py -X utf8 scripts\inspect_dataset.py }
  Invoke-Step 'Preprocess events'         { & $py -X utf8 scripts\preprocess_dataset.py }
  Invoke-Step 'Build checkpoints'         { & $py -X utf8 scripts\build_checkpoints.py }
}
if ($Train) {
  Invoke-Step 'Main experiments'   { & $py -X utf8 -W ignore scripts\run_experiments.py --models rf tgn mlp_flow sage_static sage_lstm --splits all }
  Invoke-Step 'TGN ablations'      { & $py -X utf8 -W ignore scripts\run_ablations.py }
  Invoke-Step 'Compile results'    { & $py -X utf8 scripts\evaluate.py }
  Invoke-Step 'Prepare demo cache' { & $py -X utf8 scripts\prepare_demo.py }
}
Write-Host "`nDone. Start the app with .\run.ps1" -ForegroundColor Green
