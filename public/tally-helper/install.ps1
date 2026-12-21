# Accounts OS - install the Tally helper on this PC (the one where TallyPrime runs).
# In Windows PowerShell (no administrator rights needed), paste this one line and press Enter:
#   iex (irm https://accounts-os-kappa.vercel.app/tally-helper/install.ps1)
# It asks for the helper key from Accounts OS (Settings > Tally), downloads helper.ps1 and sets it to start with Windows.
# To remove later: powershell -ExecutionPolicy Bypass -File "$env:LOCALAPPDATA\AccountsOS\TallyHelper\uninstall.ps1"

$ErrorActionPreference = 'Stop'
$Url = 'https://accounts-os-kappa.vercel.app'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Key = $env:AOS_TALLY_KEY
$Src = if ($PSCommandPath) { Split-Path -Parent $PSCommandPath } else { $null }   # empty when run with iex (irm ...)
$Dir = Join-Path $env:LOCALAPPDATA 'AccountsOS\TallyHelper'
$Lnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'Accounts OS Tally helper.lnk'
$Ps = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'

if (-not $Key) { $Key = Read-Host 'Paste the helper key from Accounts OS (Settings > Tally)' }
$Key = $Key.Trim()
if ($Key -notmatch '^aos_tally_[A-Za-z0-9_-]{20,}$') { throw 'That is not a helper key. It starts with aos_tally_' }

# Stop a copy that is already running (re-install / new key).
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*AccountsOS\TallyHelper\helper.ps1*' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }

New-Item -ItemType Directory -Force -Path $Dir | Out-Null
if ($Src -and (Test-Path (Join-Path $Src 'helper.ps1'))) { Copy-Item (Join-Path $Src 'helper.ps1') $Dir -Force }
else { (New-Object System.Net.WebClient).DownloadFile("$Url/tally-helper/helper.ps1", (Join-Path $Dir 'helper.ps1')) }
@{ url = $Url; key = $Key; tally = 'http://localhost:9000' } | ConvertTo-Json | Set-Content (Join-Path $Dir 'config.json') -Encoding ASCII

@"
# Removes the Accounts OS Tally helper from this PC.
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { `$_.CommandLine -like '*AccountsOS\TallyHelper\helper.ps1*' } | ForEach-Object { Stop-Process -Id `$_.ProcessId -Force -ErrorAction SilentlyContinue }
Remove-Item '$Lnk' -Force -ErrorAction SilentlyContinue
Remove-Item '$Dir' -Recurse -Force -ErrorAction SilentlyContinue
Write-Host 'Accounts OS Tally helper removed.'
"@ | Set-Content (Join-Path $Dir 'uninstall.ps1') -Encoding ASCII
Get-ChildItem $Dir -Filter *.ps1 | Unblock-File

# Start with Windows: a hidden shortcut in this user's Startup folder.
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($Lnk)
$s.TargetPath = $Ps
$s.Arguments = "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$Dir\helper.ps1`""
$s.WorkingDirectory = $Dir
$s.WindowStyle = 7
$s.Description = 'Accounts OS Tally helper'
$s.Save()

Write-Host ''
Write-Host 'Checking Tally and Accounts OS...'
& $Ps -NoProfile -ExecutionPolicy Bypass -File "$Dir\helper.ps1" -Test
$ok = $LASTEXITCODE -eq 0

Start-Process $Ps -ArgumentList '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', "`"$Dir\helper.ps1`"" -WindowStyle Hidden
Write-Host ''
if ($ok) { Write-Host 'Installed and running. It starts by itself when this user signs in to Windows.' -ForegroundColor Green }
else { Write-Host 'Installed, but the check above failed. Send the messages above to Tanay.' -ForegroundColor Yellow }
Write-Host "Folder: $Dir  (log: helper.log)"
