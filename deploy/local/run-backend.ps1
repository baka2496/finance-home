# Runs the Finance Home backend on this PC (127.0.0.1:8000) and restarts it if
# it stops. Tailscale Funnel publishes it at https://<pc>.<tailnet>.ts.net, so
# Binance sees this home's own IP address instead of Render's shared one.
# Started at logon by the "FinanceHome Backend" scheduled task (install.ps1).
$ErrorActionPreference = "Stop"
$Repo = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Backend = Join-Path $Repo "backend"
$Python = Join-Path $Backend ".venv\Scripts\python.exe"
$StateDir = Join-Path $env:LOCALAPPDATA "FinanceHome"
$EnvFile = Join-Path $StateDir "env.xml"
$LogFile = Join-Path $StateDir "backend.log"
New-Item -ItemType Directory -Force $StateDir | Out-Null

function Write-Log([string]$Message) {
  "$(Get-Date -Format s) $Message" | Out-File -Append -Encoding utf8 $LogFile
}

if (-not (Test-Path $EnvFile)) {
  Write-Log "no settings yet; run deploy\local\finance-home-env.ps1"
  exit 1
}
$settings = Import-Clixml $EnvFile
foreach ($key in $settings.Keys) {
  $plain = [System.Net.NetworkCredential]::new("", $settings[$key]).Password
  [Environment]::SetEnvironmentVariable($key, $plain, "Process")
}

# A backend left over from an earlier run would hold the port. (A venv's
# python.exe hands off to the base Python, so match on the command line.)
Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
  $old = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" -ErrorAction SilentlyContinue
  if ($old -and $old.CommandLine -like "*uvicorn app.main:app*") { Stop-Process -Id $old.ProcessId -Force }
}

# Start-Process, not "& python": Windows PowerShell 5.1 turns uvicorn's normal
# stderr logging into a terminating error under $ErrorActionPreference=Stop.
$arguments = "-m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1"
$output = Join-Path $StateDir "uvicorn.out.log"
$errors = Join-Path $StateDir "uvicorn.log"
while ($true) {
  Write-Log "starting backend"
  $process = Start-Process -FilePath $Python -ArgumentList $arguments -WorkingDirectory $Backend `
    -RedirectStandardOutput $output -RedirectStandardError $errors -WindowStyle Hidden -PassThru
  $process.WaitForExit()
  Write-Log "backend stopped (exit $($process.ExitCode)); restarting in 10 s"
  Start-Sleep -Seconds 10
}
