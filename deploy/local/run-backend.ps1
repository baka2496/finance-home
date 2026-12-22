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

# Each process this script is responsible for is noted as "number start-time". The
# start time guards against Windows having given the number to another program.
function Save-Process($Process, [string]$File) {
  "$($Process.Id) $($Process.StartTime.Ticks)" | Out-File -Encoding ascii $File
}

function Stop-SavedProcess([string]$File, [string]$What) {
  try {
    if (-not (Test-Path $File) -or (Get-Content $File -Raw) -notmatch '^(\d+) (\d+)') { return }
    $savedId, $savedStart = $Matches[1], $Matches[2]
    $earlier = Get-Process -Id $savedId -ErrorAction SilentlyContinue
    if ($earlier -and $earlier.Id -ne $PID -and "$($earlier.StartTime.Ticks)" -eq $savedStart) {
      Write-Log "stopping the earlier $What (pid $savedId)"
      Stop-Process -Id $savedId -Force
      [void]$earlier.WaitForExit(10000)
      Start-Sleep -Seconds 1 # let it release the port and its log files
    }
  } catch {
    Write-Log "could not stop the earlier ${What}: $($_.Exception.Message)"
  }
}

# A backend nobody noted (started by hand, or before these notes existed) would
# hold the port. (A venv's python.exe hands off to the base Python, so match on the
# command line.) Ask .NET first: the two lookups below are slow on a busy PC
# (seconds, or minutes at low priority), so a normal start skips them.
function Clear-Port {
  $listening = [System.Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners()
  if ($listening.Port -notcontains 8000) { return }
  Get-NetTCPConnection -LocalPort 8000 -State Listen -ErrorAction SilentlyContinue | ForEach-Object {
    $old = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)" -ErrorAction SilentlyContinue
    if ($old -and $old.CommandLine -like "*uvicorn app.main:app*") {
      Write-Log "stopping a backend that was already running (pid $($old.ProcessId))"
      Stop-Process -Id $old.ProcessId -Force
      Start-Sleep -Seconds 2
    }
  }
}

# Only one watcher and one backend: stopping the task ends conhost but leaves this
# script and its backend running. The newest watcher takes over. The old watcher
# goes first, or it restarts the backend it sees disappear; its backend goes next,
# even when it is still starting and does not listen on the port yet.
$WatcherFile = Join-Path $StateDir "watcher.pid"
$BackendFile = Join-Path $StateDir "backend.pid"
Stop-SavedProcess $WatcherFile "watcher"
Save-Process (Get-Process -Id $PID) $WatcherFile
Stop-SavedProcess $BackendFile "backend"

# Start-Process, not "& python": Windows PowerShell 5.1 turns uvicorn's normal
# stderr logging into a terminating error under $ErrorActionPreference=Stop.
$arguments = "-m uvicorn app.main:app --host 127.0.0.1 --port 8000 --proxy-headers --forwarded-allow-ips 127.0.0.1"
$output = Join-Path $StateDir "uvicorn.out.log"
$errors = Join-Path $StateDir "uvicorn.log"
Write-Log "watcher started (pid $PID)"
while ($true) {
  try {
    Clear-Port
    # Start-Process empties the log files, so keep the last run's: they hold the
    # reason the backend stopped.
    foreach ($log in $output, $errors) {
      if (Test-Path $log) { Move-Item -Force $log "$log.previous" }
    }
    Write-Log "starting backend"
    $process = Start-Process -FilePath $Python -ArgumentList $arguments -WorkingDirectory $Backend `
      -RedirectStandardOutput $output -RedirectStandardError $errors -WindowStyle Hidden -PassThru
    $null = $process.Handle # without this, PowerShell 5.1 leaves ExitCode empty
    Save-Process $process $BackendFile
    $process.WaitForExit()
    Write-Log "backend stopped (exit $($process.ExitCode)); restarting in 10 s"
  } catch {
    # For example a log file that is still locked. Never let the watcher itself end.
    Write-Log "could not start the backend: $($_.Exception.Message); trying again in 10 s"
  }
  Start-Sleep -Seconds 10
}
