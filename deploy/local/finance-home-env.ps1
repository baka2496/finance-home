# Asks for each backend setting and saves it for the backend that runs on this
# PC. Secret values are typed hidden, never printed, and stored encrypted with
# Windows DPAPI (only this Windows user on this PC can read them). Nothing is
# written into the repository. Press Enter to keep a value that is already set.
#
#   powershell -ExecutionPolicy Bypass -File deploy\local\finance-home-env.ps1
$ErrorActionPreference = "Stop"
$StateDir = Join-Path $env:LOCALAPPDATA "FinanceHome"
$EnvFile = Join-Path $StateDir "env.xml"
New-Item -ItemType Directory -Force $StateDir | Out-Null

$settings = @{}
if (Test-Path $EnvFile) { $settings = Import-Clixml $EnvFile }

function Save-Setting([string]$Key, [string]$Value) {
  $settings[$Key] = ConvertTo-SecureString $Value -AsPlainText -Force
}

function Request-Setting([string]$Key, [bool]$Secret, [string]$Default = "", [string]$Hint = "") {
  $prompt = $Key
  if ($settings.ContainsKey($Key)) { $prompt = "$Key (already set, Enter keeps it)" }
  elseif ($Default) { $prompt = "$Key [$Default]" }
  if ($Hint) { Write-Host "  $Hint" -ForegroundColor DarkGray }
  if ($Secret) {
    $typed = Read-Host -Prompt $prompt -AsSecureString
    if ($typed.Length -gt 0) { $settings[$Key] = $typed; return }
  } else {
    $typed = Read-Host -Prompt $prompt
    if ($typed) { Save-Setting $Key $typed; return }
  }
  if (-not $settings.ContainsKey($Key) -and $Default) { Save-Setting $Key $Default }
}

$frontend = "https://caiwuju-finance-home.baka9881.workers.dev"
$defaultAllowedOrigins = "https://caiwuju-finance-home.baka9881.workers.dev,https://caiwuju-finance-home.netlify.app"
Write-Host "Copy each value from Render > finance-home-api > Environment." -ForegroundColor Cyan
Save-Setting "APP_MODE" "personal"
Save-Setting "FINANCE_REQUIRE_AUTH" "true"
Request-Setting "FINANCE_DB_URL" $true
Request-Setting "FINANCE_APP_PASSWORD" $true
Request-Setting "FINANCE_CREDENTIAL_SECRET" $true "" "If Render has no FINANCE_CREDENTIAL_SECRET, leave empty and copy FINANCE_AUTH_SECRET below."
Request-Setting "FINANCE_AUTH_SECRET" $true "" "Must match Render if FINANCE_CREDENTIAL_SECRET is empty (saved exchange keys use it)."
Request-Setting "FINANCE_AUTOMATION_TOKEN" $true "" "Leave empty to create a new one (then run deploy\cloudflare\sync-secrets.ps1)."
Request-Setting "FINANCE_GOOGLE_CLIENT_ID" $false
Request-Setting "FINANCE_GOOGLE_CLIENT_SECRET" $true
Request-Setting "FINANCE_GOOGLE_REDIRECT_URI" $false
Request-Setting "FINANCE_ALLOWED_ORIGINS" $false $defaultAllowedOrigins
Request-Setting "FINANCE_FRONTEND_URL" $false $frontend
foreach ($generated in "FINANCE_AUTH_SECRET", "FINANCE_AUTOMATION_TOKEN") {
  if (-not $settings.ContainsKey($generated)) {
    $bytes = New-Object byte[] 48
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    Save-Setting $generated (([Convert]::ToBase64String($bytes)) -replace '[/+=]', '')
  }
}

$settings | Export-Clixml $EnvFile
# Only this Windows user may open the file.
icacls $EnvFile /inheritance:r /grant:r "${env:USERNAME}:F" | Out-Null
Write-Host "Saved to $EnvFile. Restarting the backend..." -ForegroundColor Green
Stop-ScheduledTask -TaskName "FinanceHome Backend" -ErrorAction SilentlyContinue
Start-ScheduledTask -TaskName "FinanceHome Backend" -ErrorAction SilentlyContinue
