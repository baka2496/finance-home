# One-time setup of the backend on this PC:
#   1. a scheduled task that starts run-backend.ps1 at logon (no window) and
#      checks every 5 minutes that it is still there
#   2. Tailscale Funnel: https://<pc>.<tailnet>.ts.net -> 127.0.0.1:8000
# Only HTTPS 443 is added to Tailscale; any existing "tailscale serve" entries
# (for example on port 80) are left alone.
#
#   powershell -ExecutionPolicy Bypass -File deploy\local\install.ps1
$ErrorActionPreference = "Stop"
$TaskName = "FinanceHome Backend"
$Runner = Join-Path $PSScriptRoot "run-backend.ps1"
$Tailscale = "C:\Program Files\Tailscale\tailscale.exe"

# "conhost --headless", not powershell.exe with -WindowStyle Hidden: Windows hands
# that window to Windows Terminal, and when the terminal closes it the watcher dies
# with it (task result 0xC000013A), so nothing restarted a stopped backend.
$action = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\conhost.exe" `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File `"$Runner`""
# The second trigger brings the watcher back if it is ever closed anyway. While it
# is running, IgnoreNew skips the extra start.
$trigger = @(
  (New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME),
  (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 5))
)
# Priority 4 is normal. Tasks default to 7 (below normal), which the backend
# inherits: on a busy PC the start then took minutes instead of seconds.
$options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -Priority 4 `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $options -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

& $Tailscale funnel --bg --https=443 http://127.0.0.1:8000
$dns = ((& $Tailscale status --json | ConvertFrom-Json).Self.DNSName).TrimEnd(".")
Write-Host "Backend address: https://$dns" -ForegroundColor Green
