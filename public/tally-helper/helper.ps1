# Accounts OS - Tally helper
# Runs hidden on the PC where TallyPrime is open. Every minute it asks Accounts OS for work, sends each request
# to Tally on this PC (http://localhost:9000) and returns Tally's answer. It opens nothing to the internet:
# it only makes outgoing calls to Accounts OS.
# This version only READS from Tally: it refuses any request that is not an Export.
#
#   helper.ps1          run (started at sign-in by the shortcut in the Startup folder)
#   helper.ps1 -Test    one pass with messages on screen, to check the setup

param([switch]$Test)

$ErrorActionPreference = 'Stop'
$Version = '1.0.0'
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Log = Join-Path $Dir 'helper.log'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

function Write-Log([string]$msg) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  try {
    Add-Content -Path $Log -Value $line -Encoding UTF8
    if ((Get-Item $Log).Length -gt 1MB) { Move-Item $Log "$Log.old" -Force }
  } catch { }
  if ($Test) { Write-Host $line }
}

$Config = Get-Content (Join-Path $Dir 'config.json') -Raw | ConvertFrom-Json
$Url = ([string]$Config.url).TrimEnd('/')
$Key = [string]$Config.key
$TallyUrl = if ($Config.tally) { [string]$Config.tally } else { 'http://localhost:9000' }

function New-Client {
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [System.Text.Encoding]::UTF8
  return $wc
}

function Test-Tally {
  try { $r = (New-Client).DownloadString($TallyUrl); return @{ up = $true; info = $r.Trim() } }
  catch { return @{ up = $false; info = $_.Exception.Message } }
}

function Test-ReadOnly([string]$xml) {
  return ($xml -match '<TALLYREQUEST>\s*Export\s*</TALLYREQUEST>') -and -not ($xml -match '<TALLYREQUEST>\s*Import')
}

function Invoke-Tally([string]$xml) {
  if (-not (Test-ReadOnly $xml)) { throw 'Refused by the helper: this version only reads from Tally' }
  $wc = New-Client
  $wc.Headers.Add('Content-Type', 'text/xml; charset=utf-8')
  return $wc.UploadString($TallyUrl, 'POST', $xml)
}

function Invoke-AOS([string]$action, $body) {
  $wc = New-Client
  $wc.Headers.Add('Content-Type', 'application/json; charset=utf-8')
  $wc.Headers.Add('x-agent-token', $Key)
  $json = $body | ConvertTo-Json -Depth 5 -Compress
  $text = $wc.UploadString("$Url/api/tally/export?action=$action", 'POST', $json)
  return $text | ConvertFrom-Json
}

function Invoke-Pass {
  $wait = 60
  $t = Test-Tally
  if ($Test) { Write-Log ('Tally on {0}: {1}' -f $TallyUrl, $(if ($t.up) { 'answering - ' + $t.info } else { 'NOT answering - ' + $t.info })) }
  $r = Invoke-AOS 'poll' @{ version = $Version; host = $env:COMPUTERNAME; tallyUp = $t.up; tallyInfo = $t.info }
  if ($Test) { Write-Log ('Accounts OS: key accepted. {0}' -f $(if ($r.note) { $r.note } else { 'Jobs waiting: ' + @($r.jobs).Count })) }
  if ($r.next) { $wait = [int]$r.next }
  foreach ($job in @($r.jobs)) {
    if (-not $job) { continue }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try { $res = @{ id = $job.id; ok = $true; response = (Invoke-Tally ([string]$job.request)); ms = $sw.ElapsedMilliseconds } }
    catch { $res = @{ id = $job.id; ok = $false; error = $_.Exception.Message; ms = $sw.ElapsedMilliseconds } }
    Invoke-AOS 'result' $res | Out-Null
    Write-Log ('Job {0}: {1} ({2} ms)' -f $job.id, $(if ($res.ok) { 'answered, ' + $res.response.Length + ' characters' } else { 'failed - ' + $res.error }), $res.ms)
  }
  return $wait
}

if ($Test) {
  try { Invoke-Pass | Out-Null; Write-Log 'Test finished.' } catch { Write-Log ('Test FAILED: ' + $_.Exception.Message); exit 1 }
  exit 0
}

# One copy only, even if started twice.
$mutex = New-Object System.Threading.Mutex($false, 'Local\AccountsOSTallyHelper')
if (-not $mutex.WaitOne(0)) { exit 0 }
Write-Log "Helper $Version started on $env:COMPUTERNAME"
while ($true) {
  try { $wait = Invoke-Pass }
  catch { Write-Log ('Problem: ' + $_.Exception.Message); $wait = 120 }
  Start-Sleep -Seconds $wait
}
