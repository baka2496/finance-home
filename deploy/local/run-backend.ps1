# Runs the Finance Home backend on this PC (127.0.0.1:8000) and restarts it if
# it stops. Tailscale Funnel publishes it at https://<pc>.<tailnet>.ts.net, so
# Binance sees this home's own IP address instead of Render's shared one.
# Started by the "FinanceHome Backend" scheduled task (install.ps1) at logon, and
# again within 5 minutes if this script itself was closed.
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

# Only one watcher: stopping the task ends conhost but leaves this script running,
# and two watchers would each start a backend. The newest one takes over. The start
# time guards against Windows having given the old number to another program.
$PidFile = Join-Path $StateDir "watcher.pid"
try {
  if ((Test-Path $PidFile) -and (Get-Content $PidFile -Raw) -match '^(\d+) (\d+)') {
    $savedId, $savedStart = $Matches[1], $Matches[2]
    $earlier = Get-Process -Id $savedId -ErrorAction SilentlyContinue
    if ($earlier -and $earlier.Id -ne $PID -and "$($earlier.StartTime.Ticks)" -eq $savedStart) {
      Write-Log "taking over from an earlier watcher (pid $savedId)"
      Stop-Process -Id $savedId -Force
    }
  }
} catch {
  Write-Log "could not end the earlier watcher: $($_.Exception.Message)"
}
"$PID $((Get-Process -Id $PID).StartTime.Ticks)" | Out-File -Encoding ascii $PidFile

# A backend left over from an earlier run would hold the port. (A venv's
# python.exe hands off to the base Python, so match on the command line.)
# Ask .NET first: the two lookups below go through WMI, which was seen to hang for
# 4 minutes on a busy PC. Now they only run while an old backend still answers.
$listening = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
if ($listening.Port -contains 8000) {
  Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $old = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" -ErrorAction SilentlyContinue
    if ($old -and $old.CommandLine -like "*uvicorn app.main:app*") {
      Write-Log "stopping the backend left from an earlier run (pid $($old.ProcessId))"
      Stop-Process -Id $old.ProcessId -Force
      Start-Sleep -Seconds 2 # let it release the port and its log files
    }
  }
}

# Start-Process, not "& python": Windows PowerShell 5.1 turns uvicorn's normal
# stderr logging into a terminating error under $ErrorActionPreference=Stop.
$arguments = "-m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1"
$output = Join-Path $StateDir "uvicorn.out.log"
$errors = Join-Path $StateDir "uvicorn.log"
Write-Log "watcher started (pid $PID)"
while ($true) {
  try {
    # Start-Process empties the log files, so keep the last run's: they hold the
    # reason the backend stopped.
    foreach ($log in $output, $errors) {
      if (Test-Path $log) { Move-Item -Force $log "$log.previous" }
    }
    Write-Log "starting backend"
    $process = Start-Process -FilePath $Python -ArgumentList $arguments -WorkingDirectory $Backend `
      -RedirectStandardOutput $output -RedirectStandardError $errors -WindowStyle Hidden -PassThru
    $null = $process.Handle # without this, PowerShell 5.1 leaves ExitCode empty
    $process.WaitForExit()
    Write-Log "backend stopped (exit $($process.ExitCode)); restarting in 10 s"
  } catch {
    # For example a log file that is still locked. Never let the watcher itself end.
    Write-Log "could not start the backend: $($_.Exception.Message); trying again in 10 s"
  }
  Start-Sleep -Seconds 10
}
