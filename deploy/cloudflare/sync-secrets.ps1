# Syncs FINANCE_AUTOMATION_TOKEN from Windows DPAPI (%LOCALAPPDATA%\FinanceHome\env.xml)
# to the Cloudflare Worker secret store without ever printing or writing the token to disk.
#
#   powershell -ExecutionPolicy Bypass -File deploy\cloudflare\sync-secrets.ps1
$ErrorActionPreference = "Stop"
$Repo = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$Frontend = Join-Path $Repo "frontend"
$EnvFile = Join-Path $env:LOCALAPPDATA "FinanceHome\env.xml"

if (-not (Test-Path $EnvFile)) {
  throw "Missing $EnvFile. Run deploy\local\finance-home-env.ps1 first."
}

$settings = Import-Clixml $EnvFile
if (-not $settings.ContainsKey("FINANCE_AUTOMATION_TOKEN")) {
  throw "FINANCE_AUTOMATION_TOKEN is not set in $EnvFile."
}

$token = [System.Net.NetworkCredential]::new("", $settings["FINANCE_AUTOMATION_TOKEN"]).Password
if ([string]::IsNullOrWhiteSpace($token)) {
  throw "FINANCE_AUTOMATION_TOKEN in $EnvFile is empty."
}

Push-Location $Frontend
try {
  $token | npx.cmd wrangler secret put FINANCE_AUTOMATION_TOKEN --config ../wrangler.jsonc
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} finally {
  $token = $null
  Pop-Location
}
Write-Host "Synced FINANCE_AUTOMATION_TOKEN to Cloudflare Worker caiwuju-finance-home." -ForegroundColor Green
