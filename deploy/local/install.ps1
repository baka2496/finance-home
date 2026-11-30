# One-time setup of the backend on this PC:
#   1. a scheduled task that starts run-backend.ps1 at logon (hidden window)
#   2. Tailscale Funnel: https://<pc>.<tailnet>.ts.net -> 127.0.0.1:8000
# Only HTTPS 443 is added to Tailscale; any existing "tailscale serve" entries
# (for example on port 80) are left alone.
#
#   powershell -ExecutionPolicy Bypass -File deploy\local\install.ps1
$ErrorActionPreference = "Stop"
$TaskName = "FinanceHome Backend"
$Runner = Join-Path $PSScriptRoot "run-backend.ps1"
$Tailscale = "C:\Program Files\Tailscale\tailscale.exe"

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Runner`""
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) `
  -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $options -Force | Out-Null
Start-ScheduledTask -TaskName $TaskName

& $Tailscale funnel --bg --https=443 http://127.0.0.1:8000
$dns = ((& $Tailscale status --json | ConvertFrom-Json).Self.DNSName).TrimEnd(".")
Write-Host "Backend address: https://$dns" -ForegroundColor Green
