# Accounts OS - Tally helper
# Runs hidden on the PC where TallyPrime is open. Every minute it asks Accounts OS for work, sends each request
# to Tally on this PC (http://localhost:9000) and returns Tally's answer. It opens nothing to the internet:
# it only makes outgoing calls to Accounts OS.
# It reads from Tally, and from 1.4.0 it can also enter ONE bank voucher at a time that Dinesh has approved in
# Accounts OS. It refuses everything else: no changes, no deletions, no ledgers, never more than one voucher.
#
# One window or two: Dinesh may keep both companies in one Tally window, or each in its own window. Each Tally
# window answers on its own port (9000, and 9001 for a second copy of TallyPrime). Every 10 minutes the helper asks
# each port which companies are open there, and sends each read to the window that has that company open.
# Between those checks it does not touch Tally unless there is something to read.
#
#   helper.ps1          run (started at sign-in by the shortcut in the Startup folder)
#   helper.ps1 -Test    one pass with messages on screen, to check the setup
#
# From 1.1.0 it updates itself: when Accounts OS says a newer helper is out, it downloads it from
# Accounts OS, checks it, swaps it in and restarts. Nobody needs to touch the PC for an update.

param([switch]$Test)

$ErrorActionPreference = 'Stop'
$Version = '1.4.0'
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
# Ports to look for Tally on. config.json may list them as "tallyPorts"; older configs have one "tally" URL.
$Ports = @(9000, 9001)
if ($Config.tallyPorts) { $Ports = @($Config.tallyPorts | ForEach-Object { [int]$_ }) }
elseif ($Config.tally -and ([string]$Config.tally -match ':(\d+)')) { $Ports = @([int]$Matches[1]) + @(9000, 9001) | Select-Object -Unique }
$DiscoverEveryMin = 10
$script:Instances = @()
$script:DiscoveredAt = [datetime]::MinValue
$CompaniesXml = '<ENVELOPE><HEADER><VERSION>1</VERSION><TALLYREQUEST>Export</TALLYREQUEST><TYPE>Collection</TYPE><ID>AOSCompanies</ID></HEADER><BODY><DESC><STATICVARIABLES><SVEXPORTFORMAT>$$SysName:XML</SVEXPORTFORMAT></STATICVARIABLES><TDL><TDLMESSAGE><COLLECTION NAME="AOSCompanies" ISMODIFY="No"><TYPE>Company</TYPE><FETCH>Name</FETCH></COLLECTION></TDLMESSAGE></TDL></DESC></BODY></ENVELOPE>'

$TallyTimeoutMs = 8 * 60 * 1000   # big reads (thousands of ledgers on a server copy of the data) can take minutes
$AosTimeoutMs = 60 * 1000
$script:Restart = $false
$script:Polled = [bool]$Test   # a -Test pass must not take back jobs the running copy is working on

# POST (or GET with no body) with a real timeout; WebClient stops at 100 seconds.
function Invoke-Http([string]$url, [string]$body, [string]$contentType, [hashtable]$headers, [int]$timeoutMs, [bool]$once = $false) {
  $req = [System.Net.HttpWebRequest]::Create($url)
  $req.Timeout = $timeoutMs
  $req.ReadWriteTimeout = $timeoutMs
  if ($once) { $req.KeepAlive = $false }   # a fresh connection, so Windows never quietly sends the same request twice
  if ($headers) { foreach ($k in $headers.Keys) { $req.Headers.Add($k, $headers[$k]) } }
  if (-not [string]::IsNullOrEmpty($body)) {   # PowerShell turns $null into '' for [string] parameters
    $req.Method = 'POST'
    $req.ContentType = $contentType
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($body)
    $req.ContentLength = $bytes.Length
    $s = $req.GetRequestStream(); $s.Write($bytes, 0, $bytes.Length); $s.Close()
  } else { $req.Method = 'GET' }
  try { $resp = $req.GetResponse() }
  catch {
    $ex = $_.Exception; if ($ex.InnerException) { $ex = $ex.InnerException }
    if ($ex.Response) {
      $rd = New-Object System.IO.StreamReader($ex.Response.GetResponseStream(), [System.Text.Encoding]::UTF8)
      $t = $rd.ReadToEnd(); $rd.Close()
      $t = ($t -replace '<[^>]+>', ' ' -replace '\s+', ' ').Trim()
      if ($t.Length -gt 300) { $t = $t.Substring(0, 300) }
      throw ('HTTP {0}: {1}' -f [int]$ex.Response.StatusCode, $t)
    }
    throw $ex.Message
  }
  $enc = [System.Text.Encoding]::UTF8
  if ($resp.ContentType -match 'utf-16') { $enc = [System.Text.Encoding]::Unicode }
  $rd = New-Object System.IO.StreamReader($resp.GetResponseStream(), $enc)
  $text = $rd.ReadToEnd(); $rd.Close(); $resp.Close()
  return $text
}

function Test-ReadOnly([string]$xml) {
  return ($xml -match '<TALLYREQUEST>\s*Export\s*</TALLYREQUEST>') -and -not ($xml -match '<TALLYREQUEST>\s*Import')
}

# Exactly one new voucher and nothing else.
function Test-OneVoucher([string]$xml) {
  return ($xml -match '^<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>') -and
    ($xml -match '<REPORTNAME>Vouchers</REPORTNAME>') -and
    ([regex]::Matches($xml, '<VOUCHER[ >]').Count -eq 1) -and
    ([regex]::Matches($xml, 'ACTION="').Count -eq 1) -and ($xml -cmatch '<VOUCHER [^>]*ACTION="Create"') -and
    -not ($xml -match '<(LEDGER|GROUP|VOUCHERTYPE|COMPANY|STOCKITEM)[ >]')
}

# Enter one approved voucher. Sent once, to the window that has the company open right now; never tried again here.
# Accounts OS reads Tally afterwards to see whether it was saved.
function Send-Voucher([string]$xml) {
  if (-not (Test-OneVoucher $xml)) { throw 'Refused by the helper: not a single new voucher' }
  if (-not ($xml -match '<SVCURRENTCOMPANY>([^<]+)</SVCURRENTCOMPANY>')) { throw 'Refused by the helper: no company named' }
  $company = [System.Net.WebUtility]::HtmlDecode($Matches[1])
  Find-Tally | Out-Null
  $port = Get-TallyPort $company
  if (-not $port) { throw "The company '$company' is not open in Tally (looked on ports $($Ports -join ', '))" }
  return Invoke-Http "http://localhost:$port" $xml 'text/xml; charset=utf-8' $null (3 * 60 * 1000) $true
}

# Ask every port which companies are open there. A port nobody listens on is skipped at once (no cost).
function Find-Tally {
  $found = @()
  foreach ($p in $Ports) {
    try {
      $r = Invoke-Http "http://localhost:$p" $CompaniesXml 'text/xml; charset=utf-8' $null 60000
      $names = @([regex]::Matches($r, '<COMPANY\b[^>]*?\bNAME="([^"]*)"') | ForEach-Object { [System.Net.WebUtility]::HtmlDecode($_.Groups[1].Value) } | Select-Object -Unique)
      $found += @{ port = $p; up = $true; companies = $names; info = '' }
    } catch {
      $msg = [string]$_
      if ($msg -notmatch 'refused|Unable to connect|No connection could be made') { $found += @{ port = $p; up = $false; companies = @(); info = $msg } }
    }
  }
  $script:Instances = $found
  $script:DiscoveredAt = Get-Date
  $summary = ($found | ForEach-Object { if ($_.up) { 'port ' + $_.port + ': ' + $(if ($_.companies.Count) { $_.companies -join ', ' } else { 'no company open' }) } else { 'port ' + $_.port + ': not answering (busy?)' } }) -join ' | '
  if (-not $summary) { $summary = 'Tally is not running (nothing on ports ' + ($Ports -join ', ') + ')' }
  Write-Log ('Tally: ' + $summary)
  return $summary
}

function Get-TallyPort([string]$company) {
  foreach ($i in $script:Instances) { if ($i.up -and (-not $company -or ($i.companies -contains $company))) { return $i.port } }
  return $null
}

function Invoke-Tally([string]$xml) {
  if (-not (Test-ReadOnly $xml)) { throw 'Refused by the helper: only reads may go this way' }
  # The open-companies question is answered from every window at once.
  if ($xml -match '<ID>AOSCompanies</ID>') {
    Find-Tally | Out-Null
    $all = @($script:Instances | ForEach-Object { $_.companies } | Select-Object -Unique)
    return '<ENVELOPE><BODY><DATA><COLLECTION>' + (($all | ForEach-Object { '<COMPANY NAME="' + [System.Security.SecurityElement]::Escape($_) + '"/>' }) -join '') + '</COLLECTION></DATA></BODY></ENVELOPE>'
  }
  $company = ''
  if ($xml -match '<SVCURRENTCOMPANY>([^<]*)</SVCURRENTCOMPANY>') { $company = [System.Net.WebUtility]::HtmlDecode($Matches[1]) }
  $port = Get-TallyPort $company
  if (-not $port) { Find-Tally | Out-Null; $port = Get-TallyPort $company }   # Dinesh may have just opened it, or switched windows
  if (-not $port) { throw $(if ($company) { "The company '$company' is not open in Tally (looked on ports $($Ports -join ', '))" } else { 'Tally is not answering' }) }
  $resp = $null
  try { $resp = Invoke-Http "http://localhost:$port" $xml 'text/xml; charset=utf-8' $null $TallyTimeoutMs }
  catch { if ([string]$_ -notmatch 'refused|Unable to connect|No connection could be made') { throw } }   # that window was closed
  # The window answered but the company isn't open there any more (Dinesh moved between one window and two): look again, try once more.
  if ($null -eq $resp -or ($company -and $resp -match 'Could not find Company')) {
    Find-Tally | Out-Null
    $again = Get-TallyPort $company
    if (-not $again) { throw "The company '$company' is not open in Tally (looked on ports $($Ports -join ', '))" }
    if ($again -ne $port -or $null -eq $resp) { $resp = Invoke-Http "http://localhost:$again" $xml 'text/xml; charset=utf-8' $null $TallyTimeoutMs }
  }
  return $resp
}

function Compress-Text([string]$text) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($text)
  $ms = New-Object System.IO.MemoryStream
  $gz = New-Object System.IO.Compression.GZipStream($ms, [System.IO.Compression.CompressionMode]::Compress)
  $gz.Write($bytes, 0, $bytes.Length); $gz.Close()
  return [Convert]::ToBase64String($ms.ToArray())
}

function Invoke-AOS([string]$action, $body) {
  $json = $body | ConvertTo-Json -Depth 5 -Compress
  $text = Invoke-Http "$Url/api/tally/export?action=$action" $json 'application/json; charset=utf-8' @{ 'x-agent-token' = $Key } $AosTimeoutMs
  return $text | ConvertFrom-Json
}

# Download the newer helper from Accounts OS, check it, swap it in. The old copy is kept as helper.old.ps1.
function Update-Helper([string]$want) {
  $new = Join-Path $Dir 'helper.new.ps1'
  $code = Invoke-Http "$Url/tally-helper/helper.ps1" $null $null $null $AosTimeoutMs
  $errs = $null
  [System.Management.Automation.Language.Parser]::ParseInput($code, [ref]$null, [ref]$errs) | Out-Null
  if ($errs.Count) { throw "the new helper has errors ($($errs[0].Message))" }
  if ($code -notmatch ('\$Version = ''' + [regex]::Escape($want) + '''')) { throw "the download is not version $want" }
  [System.IO.File]::WriteAllText($new, $code, (New-Object System.Text.UTF8Encoding($false)))
  Copy-Item (Join-Path $Dir 'helper.ps1') (Join-Path $Dir 'helper.old.ps1') -Force
  Move-Item $new (Join-Path $Dir 'helper.ps1') -Force
  Write-Log "Updated helper $Version -> $want"
  $script:Restart = $true
}

function Invoke-Pass {
  $wait = 60
  # Look at Tally only every 10 minutes (or in a test); in between, Tally is touched only to answer a read.
  if ($Test -or ((Get-Date) - $script:DiscoveredAt).TotalMinutes -ge $DiscoverEveryMin) { $script:Summary = Find-Tally }
  $up = @($script:Instances | Where-Object { $_.up }).Count -gt 0
  $inst = @($script:Instances | ForEach-Object { @{ port = $_.port; up = $_.up; companies = @($_.companies) } })
  $r = Invoke-AOS 'poll' @{ version = $Version; host = $env:COMPUTERNAME; tallyUp = $up; tallyInfo = $script:Summary; instances = $inst; started = (-not $script:Polled) }
  $script:Polled = $true
  if ($Test) { Write-Log ('Accounts OS: key accepted. {0}' -f $(if ($r.note) { $r.note } else { 'Jobs waiting: ' + @($r.jobs).Count })) }
  if ($r.next) { $wait = [int]$r.next }
  if ($r.update -and $r.update.version -and $r.update.version -ne $Version) {
    try { Update-Helper ([string]$r.update.version); return 1 } catch { Write-Log ('Update to ' + $r.update.version + ' failed: ' + $_) }
  }
  foreach ($job in @($r.jobs)) {
    if (-not $job) { continue }
    $sw = [Diagnostics.Stopwatch]::StartNew()
    try {
      $answer = if ($job.post -eq $true) { Send-Voucher ([string]$job.request) } else { Invoke-Tally ([string]$job.request) }
      $res = @{ id = $job.id; ok = $true; response = $answer; ms = $sw.ElapsedMilliseconds }
    }
    catch { $res = @{ id = $job.id; ok = $false; error = [string]$_; ms = $sw.ElapsedMilliseconds } }
    # Big answers go compressed (Accounts OS takes at most ~4 MB a request; Tally's XML shrinks ~10x).
    if ($res.ok -and $res.response.Length -gt 200000) { $res.responseGz = Compress-Text $res.response; $res.chars = $res.response.Length; $res.Remove('response') }
    try { Invoke-AOS 'result' $res | Out-Null }
    catch {
      # Say why, so the job shows as failed in Settings instead of hanging as running.
      $why = 'Could not send Tally''s answer to Accounts OS: ' + $_
      Invoke-AOS 'result' @{ id = $job.id; ok = $false; error = $why; ms = $res.ms } | Out-Null
      $res = @{ ok = $false; error = $why; ms = $res.ms }
    }
    if (-not $res.ok -and $res.error -match 'timed out|not open') { $script:DiscoveredAt = [datetime]::MinValue }   # look again next time
    Write-Log ('Job {0}: {1} ({2} ms)' -f $job.id, $(if ($res.ok) { 'answered, ' + $(if ($res.chars) { $res.chars } else { $res.response.Length }) + ' characters' } else { 'failed - ' + $res.error }), $res.ms)
  }
  return $wait
}

if ($Test) {
  try { Invoke-Pass | Out-Null; if ($script:Restart) { Write-Log 'Helper updated; the running copy picks it up when it restarts.' }; Write-Log 'Test finished.' } catch { Write-Log ('Test FAILED: ' + $_); exit 1 }
  exit 0
}

# One copy only, even if started twice.
$mutex = New-Object System.Threading.Mutex($false, 'Local\AccountsOSTallyHelper')
if (-not $mutex.WaitOne(0)) { exit 0 }
Write-Log "Helper $Version started on $env:COMPUTERNAME"
while ($true) {
  try { $wait = Invoke-Pass }
  catch { Write-Log ('Problem: ' + $_); $wait = 120 }
  if ($script:Restart) {
    # Hand over to the new copy: free the single-copy lock first, then start it hidden and stop this one.
    # If it can't be started, carry on with this copy; the new file is used at the next sign-in.
    $ps = (Get-Process -Id $PID).Path   # the same powershell.exe this copy runs in
    $argv = @('-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', ('"' + (Join-Path $Dir 'helper.ps1') + '"'))
    $mutex.ReleaseMutex()
    try {
      if ($IsLinux) { Start-Process $ps -ArgumentList $argv } else { Start-Process $ps -ArgumentList $argv -WindowStyle Hidden }
      Write-Log 'Restarted with the new helper.'
      exit 0
    } catch {
      Write-Log ('Could not start the new helper (' + $_ + '); carrying on with this one until the next sign-in.')
      $null = $mutex.WaitOne(0)
      $script:Restart = $false
    }
  }
  Start-Sleep -Seconds $wait
}
