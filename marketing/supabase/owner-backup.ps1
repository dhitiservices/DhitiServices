# For the owner, on the owner's own Windows computer. One private backup of the Studio database that has been proved: it is
# restored into a throwaway database on this computer and compared with the original. Start it with owner-backup.cmd.
#
#   owner-backup.cmd                               make a backup
#   drop a .enc file on owner-backup-check.cmd     open that backup, restore it into a throwaway database, compare
#
# It only reads the live database, and it can restore only into a database it has just made itself on this computer.
# Passwords are typed, not shown, never saved and never part of a command. Nothing is uploaded. If any step is not right it
# stops and keeps nothing. Needs PostgreSQL 17 for Windows (with its server) and the Supabase certificate; see
# marketing/supabase/WINDOWS-BACKUP.md. Works in Windows PowerShell 5.1. This file is plain ASCII on purpose: 5.1 misreads the rest.
[CmdletBinding()]
param([string]$Check = '', [string]$Folder = '', [string]$PgBin = '', [string]$Certificate = '')
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'

$Project = 'yexxrcgxhwsopssfyylo'
$Major = 17
$Rounds = 600000
$Utf8 = New-Object System.Text.UTF8Encoding($false)
$IsWin = $env:OS -eq 'Windows_NT'
$Exe = ''; if ($IsWin) { $Exe = '.exe' }
# Only for the test: then it can reach nothing but this computer.
$Test = $env:DHITI_BACKUP_TEST -eq '1'
if ($Test) { $Major = [int]$env:DHITI_BACKUP_TEST_MAJOR }

function Say([string]$t) { [Console]::Out.WriteLine($t) }
function Stop-Here([string]$t) { throw (New-Object System.OperationCanceledException($t)) }

# One argument, quoted the way Windows programs read it.
function Quote([string]$a) {
  if ($a -ne '' -and $a -notmatch '[\s"]') { return $a }
  $a = [regex]::Replace($a, '(\\*)"', '$1$1\"'); $a = [regex]::Replace($a, '(\\+)$', '$1$1')
  return '"' + $a + '"'
}

# Runs one program. A password goes only into the environment of that one program. What it printed is returned, never shown,
# because a database error can quote a record.
function Run([string]$file, [string[]]$a, [hashtable]$vars = @{}, [switch]$NoOutput) {
  $i = New-Object System.Diagnostics.ProcessStartInfo
  $i.FileName = $file; $i.Arguments = (@($a | ForEach-Object { Quote $_ }) -join ' ')
  $i.UseShellExecute = $false; $i.CreateNoWindow = $true
  foreach ($k in @($i.EnvironmentVariables.Keys)) { if ($k -like 'PG*') { $i.EnvironmentVariables.Remove($k) } }
  $i.EnvironmentVariables['PGCLIENTENCODING'] = 'UTF8'; $i.EnvironmentVariables['PGCONNECT_TIMEOUT'] = '20'
  foreach ($k in $vars.Keys) { $i.EnvironmentVariables[$k] = [string]$vars[$k] }
  # A server started by pg_ctl would keep a pipe open for ever, so its output is not collected.
  if (-not $NoOutput) { $i.RedirectStandardOutput = $true; $i.RedirectStandardError = $true }
  $p = New-Object System.Diagnostics.Process; $p.StartInfo = $i
  $out = ''; $err = ''
  try {
    [void]$p.Start()
    if (-not $NoOutput) { $o = $p.StandardOutput.ReadToEndAsync(); $e = $p.StandardError.ReadToEndAsync() }
    while (-not $p.WaitForExit(200)) { }
    if (-not $NoOutput) { $out = $o.Result; $err = $e.Result }
    return New-Object PSObject -Property @{ Code = $p.ExitCode; Out = $out; Err = $err }
  } finally {
    try { if (-not $p.HasExited) { $p.Kill() } } catch { }
    $p.Dispose()
  }
}

# The reason of a failure, only in words that cannot hold a record.
function Reason([string]$err) {
  $known = [ordered]@{
    'password authentication failed|Wrong password|SASL authentication' = 'the database password is not right'
    'Tenant or user not found|tenant/user' = 'the connection line is not right'
    'certificate verify failed|root certificate|does not match host name|server certificate' = 'the server could not be proved with this certificate'
    'could not translate host name|Name or service not known|No such host' = 'the address was not found; check the internet connection'
    'timeout|timed out|Connection refused|Network is unreachable' = 'no answer; a firewall or VPN may block port 5432'
    'server version mismatch' = 'this PostgreSQL is older than the live database'
    'No space left|not enough space' = 'the disk is full'
  }
  foreach ($k in $known.Keys) { if ($err -match $k) { return $known[$k] } }
  $m = [regex]::Match($err, '(role|schema|extension|type|function|relation) "?[A-Za-z0-9_.]+"? does not exist'); if ($m.Success) { return $m.Value }
  return 'no known reason'
}

function Read-Secret([string]$prompt) {
  $s = Read-Host -Prompt $prompt -AsSecureString
  $h = [Runtime.InteropServices.Marshal]::SecureStringToGlobalAllocUnicode($s)
  try { $t = [Runtime.InteropServices.Marshal]::PtrToStringUni($h) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeGlobalAllocUnicode($h); $s.Dispose() }
  if ($t -match '[\x00-\x1f]') { Stop-Here 'The password holds a key press such as Ctrl+V. Type it, or paste with a right click.' }
  return $t
}

function Random-Bytes([int]$n) { $b = New-Object byte[] $n; $r = [Security.Cryptography.RandomNumberGenerator]::Create(); try { $r.GetBytes($b) } finally { $r.Dispose() }; return , $b }

# AES-256, the key made from the file password. The same format as "openssl enc -aes-256-cbc -pbkdf2 -iter 600000", so the
# file can also be opened without this script.
function New-Cipher([string]$key, [byte[]]$salt) {
  try { $d = [Security.Cryptography.Rfc2898DeriveBytes]::new($Utf8.GetBytes($key), $salt, $Rounds, [Security.Cryptography.HashAlgorithmName]::SHA256) }
  catch { Stop-Here 'Windows is too old to lock the file (.NET Framework 4.7.2 or newer is needed). Run Windows Update.' }
  $a = [Security.Cryptography.Aes]::Create(); $a.Mode = [Security.Cryptography.CipherMode]::CBC; $a.Padding = [Security.Cryptography.PaddingMode]::PKCS7
  $a.Key = $d.GetBytes(32); $a.IV = $d.GetBytes(16); $d.Dispose()
  return $a
}
function Lock-File([string]$from, [string]$to, [string]$key) {
  $salt = Random-Bytes 8; $aes = New-Cipher $key $salt
  $in = [IO.File]::OpenRead($from); $out = [IO.File]::Create($to)
  try {
    $head = [Text.Encoding]::ASCII.GetBytes('Salted__'); $out.Write($head, 0, 8); $out.Write($salt, 0, 8)
    $enc = $aes.CreateEncryptor(); $c = New-Object Security.Cryptography.CryptoStream($out, $enc, [Security.Cryptography.CryptoStreamMode]::Write)
    $in.CopyTo($c); $c.FlushFinalBlock(); $c.Dispose(); $enc.Dispose()
  } finally { $in.Dispose(); $out.Dispose(); $aes.Dispose() }
}
function Unlock-File([string]$from, [string]$to, [string]$key) {
  $in = [IO.File]::OpenRead($from); $out = [IO.File]::Create($to); $aes = $null
  try {
    $h = New-Object byte[] 16
    if ($in.Read($h, 0, 16) -ne 16 -or [Text.Encoding]::ASCII.GetString($h, 0, 8) -ne 'Salted__') { Stop-Here 'This is not a backup file of this script.' }
    $aes = New-Cipher $key ([byte[]]$h[8..15]); $dec = $aes.CreateDecryptor()
    $c = New-Object Security.Cryptography.CryptoStream($in, $dec, [Security.Cryptography.CryptoStreamMode]::Read)
    try { $c.CopyTo($out) } catch [Security.Cryptography.CryptographicException] { Stop-Here 'The file does not open: the file password is not right.' }
  } finally { $out.Dispose(); $in.Dispose(); if ($aes) { $aes.Dispose() } }
  $f = [IO.File]::OpenRead($to); try { $m = New-Object byte[] 5; $n = $f.Read($m, 0, 5) } finally { $f.Dispose() }
  if ($n -ne 5 -or [Text.Encoding]::ASCII.GetString($m) -ne 'PGDMP') { Stop-Here 'The file does not open: the file password is not right.' }
}
function Hash([string]$f) { $h = [Security.Cryptography.SHA256]::Create(); $s = [IO.File]::OpenRead($f); try { return [BitConverter]::ToString($h.ComputeHash($s)).Replace('-', '').ToLowerInvariant() } finally { $s.Dispose(); $h.Dispose() } }

function Tool([string]$name) { return (Join-Path $script:bin ($name + $Exe)) }

# Counts and hashes of every table, rule, right and function; never a record.
function Fingerprint([string[]]$where, [hashtable]$vars, [string]$of) {
  $a = $where + @('-w', '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1')
  foreach ($s in 'default_transaction_read_only = on', "timezone = 'UTC'", "datestyle = 'ISO, MDY'", "intervalstyle = 'postgres'", 'extra_float_digits = 1', "dhiti.whole = 'on'", 'search_path = public') { $a += @('-c', "set $s") }
  $r = Run (Tool 'psql') ($a + @('-f', $script:fp)) $vars
  if ($r.Code -ne 0) { Stop-Here "Could not read ${of}: $(Reason $r.Err). Nothing was kept." }
  $l = @($r.Out -split '\r?\n' | Where-Object { $_ -ne '' -and $_ -notlike 'scheduled jobs|*' })
  foreach ($need in 'rows: *', 'columns|?*', 'policies|?*', 'functions|?*', 'row security|?*', 'table grants|?*') { if (@($l | Where-Object { $_ -like $need }).Count -eq 0) { Stop-Here "The check of $of came back incomplete. Nothing was kept." } }
  return , $l
}
function Differences($a, $b) { return @(Compare-Object @($a) @($b) | ForEach-Object { ($_.InputObject -split '\|')[0] } | Sort-Object -Unique) }

function Stop-Copy([string]$dir) {
  if ($script:bin -and (Test-Path -LiteralPath (Join-Path $dir 'postmaster.pid'))) { [void](Run (Tool 'pg_ctl') @('-D', $dir, '-m', 'immediate', '-w', 'stop')) }
}
# Only ever the folder "work" that this script made, known by the mark inside it.
function Clear-Work {
  if (-not (Test-Path -LiteralPath $script:work)) { return $true }
  if (-not (Test-Path -LiteralPath (Join-Path $script:work 'made-by-owner-backup'))) { Stop-Here "$($script:work) is not from this script. Move it away first." }
  Stop-Copy (Join-Path $script:work 'db')
  foreach ($n in 1..10) {
    # the mark goes last, so a half-removed folder is still known
    try { Get-ChildItem -LiteralPath $script:work -Force | Where-Object { $_.Name -ne 'made-by-owner-backup' } | Remove-Item -Recurse -Force; Remove-Item -LiteralPath $script:work -Recurse -Force; return $true } catch { Start-Sleep -Milliseconds 500 }
  }
  return $false
}

# Restores the copy into a new database on this computer, with a random password nobody else has, and compares it.
function Prove([string]$dump, $original) {
  $db = Join-Path $script:work 'db'; $pw = [Convert]::ToBase64String((Random-Bytes 24)); $pwf = Join-Path $script:work 'local'
  [IO.File]::WriteAllText($pwf, $pw, $Utf8)
  $r = Run (Tool 'initdb') @('-D', $db, '-U', 'postgres', '-A', 'scram-sha-256', "--pwfile=$pwf", '-E', 'UTF8', '--no-locale')
  Remove-Item -LiteralPath $pwf -Force
  if ($r.Code -ne 0) { Stop-Here "The throwaway database could not be made: $(Reason $r.Err). Nothing was kept." }
  $s = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0); $s.Start(); $port = $s.LocalEndpoint.Port; $s.Stop()
  [IO.File]::AppendAllText((Join-Path $db 'postgresql.conf'), "`nlisten_addresses = '127.0.0.1'`nport = $port`nunix_socket_directories = ''`nfsync = off`nmax_connections = 20`n", $Utf8)
  $r = Run (Tool 'pg_ctl') @('-D', $db, '-l', (Join-Path $script:work 'log'), '-w', '-t', '60', 'start') -NoOutput
  if ($r.Code -ne 0) { Stop-Here 'The throwaway database did not start. Nothing was kept.' }
  $here = @('-h', '127.0.0.1', '-p', "$port", '-U', 'postgres', '-d', 'postgres'); $vars = @{ PGPASSWORD = $pw; PGSSLMODE = 'disable' }
  # What Supabase has around the public part, empty: just enough for the rules and functions to be created.
  $sql = @'
create role anon; create role authenticated; create role service_role; create role authenticator; create role supabase_admin;
create schema auth; create schema extensions; create schema storage; create schema vault;
create function auth.jwt() returns jsonb language sql stable as 'select null::jsonb';
create function auth.uid() returns uuid language sql stable as 'select null::uuid';
create function auth.role() returns text language sql stable as 'select null::text';
create function auth.email() returns text language sql stable as 'select null::text';
create table auth.users (id uuid primary key, email text);
create extension pgcrypto schema extensions; create extension "uuid-ossp" schema extensions;
drop schema public cascade;
'@
  $f = Join-Path $script:work 'around.sql'; [IO.File]::WriteAllText($f, $sql, $Utf8)
  $r = Run (Tool 'psql') ($here + @('-w', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-f', $f)) $vars
  if ($r.Code -ne 0) { Stop-Here "The throwaway database could not be prepared: $(Reason $r.Err). Nothing was kept." }
  $r = Run (Tool 'pg_restore') ($here + @('-w', '--no-owner', '--exit-on-error', $dump)) $vars
  if ($r.Code -ne 0) { Stop-Here "The copy could not be restored, so it is not a backup: $(Reason $r.Err). Nothing was kept." }
  Say 'Comparing it with the original'
  $diff = @(Differences $original (Fingerprint $here $vars 'the restored copy'))
  if ($diff.Count) { Say 'Different parts:'; $diff | ForEach-Object { Say "  $_" }; Stop-Here 'The restored copy is not the same as the original. Nothing was kept.' }
  Stop-Copy $db
}

function Words($l) { $t = @($l | Where-Object { $_ -like 'rows: *' }).Count; return "$t tables and $(@($l).Count - $t) kinds of rules" }

$work = ''; $bin = ''; $lock = $null; $dbPassword = ''; $fileKey = ''; $exit = 1; $told = $false
try {
  $fp = Join-Path (Join-Path $PSScriptRoot 'tests') 'fingerprint.sql'
  if (-not (Test-Path -LiteralPath $fp)) { Stop-Here 'tests\fingerprint.sql is missing. Unpack the whole ZIP first, then start it from there.' }
  $profileDir = $env:USERPROFILE; if (-not $profileDir) { $profileDir = $HOME }

  # --- PostgreSQL on this computer: the same main version as the live database, or the comparison is not fair
  $places = @($PgBin)
  if (-not $PgBin) {
    $roots = @($env:ProgramW6432, $env:ProgramFiles | Where-Object { $_ } | Select-Object -Unique | ForEach-Object { Join-Path $_ 'PostgreSQL/*/bin' }) + @(Join-Path ([Management.Automation.WildcardPattern]::Escape($PSScriptRoot)) 'pgsql/bin')
    $places = @(Resolve-Path -Path $roots -ErrorAction SilentlyContinue | ForEach-Object { $_.ProviderPath })
  }
  foreach ($d in $places) {
    $all = $true; foreach ($t in 'psql', 'pg_dump', 'pg_restore', 'initdb', 'pg_ctl', 'postgres') { if (-not (Test-Path -LiteralPath (Join-Path $d ($t + $Exe)))) { $all = $false } }
    if ($all) { $v = Run (Join-Path $d ('pg_dump' + $Exe)) @('--version'); if ($v.Out -match ' (\d+)[.\d]*' -and [int]$Matches[1] -eq $Major) { $bin = $d; break } }
  }
  if (-not $bin) { Stop-Here "PostgreSQL $Major, with its server, was not found on this computer. See WINDOWS-BACKUP.md, step 1." }

  # --- where the backup goes: on this computer only
  if (-not $Folder) { $Folder = Join-Path $profileDir 'dhiti-backup' }
  $typed = $Folder; $Folder = [IO.Path]::GetFullPath($Folder).TrimEnd('\', '/')
  if (@($typed, $Folder | Where-Object { $_ -match '^[\\/]{2}' }).Count) { Stop-Here 'The folder is on a network. Choose one on this computer.' }
  $synced = @($env:OneDrive, $env:OneDriveCommercial, $env:OneDriveConsumer) | Where-Object { $_ }
  foreach ($s in $synced) { if (($Folder + '/').Replace('\', '/').StartsWith($s.TrimEnd('\', '/').Replace('\', '/') + '/', [StringComparison]::OrdinalIgnoreCase)) { Stop-Here 'The folder is copied to OneDrive. Choose one that is not.' } }
  if ($Folder -match '(?i)[\\/](OneDrive[^\\/]*|Dropbox[^\\/]*|Google ?Drive|My Drive|iCloud ?Drive|Box( Sync)?)([\\/]|$)') { Stop-Here 'The folder is copied to the internet. Choose one that is not.' }
  $up = $Folder; while ($up) { if (Test-Path -LiteralPath (Join-Path $up '.git')) { Stop-Here 'The folder is inside a code repository. Choose another.' }; $up = Split-Path -Path $up -Parent }
  $mark = Join-Path $Folder 'dhiti-backup-folder.txt'
  if ((Test-Path -LiteralPath $Folder) -and -not (Test-Path -LiteralPath $mark) -and @(Get-ChildItem -LiteralPath $Folder -Force).Count) { Stop-Here "$Folder already holds other files. Choose another folder." }
  [void][IO.Directory]::CreateDirectory($Folder)
  if ($IsWin) {
    $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
    $r = Run (Join-Path $env:SystemRoot 'System32\icacls.exe') @($Folder, '/inheritance:r', '/grant:r', "*${sid}:(OI)(CI)F")
  } else { $r = Run '/bin/chmod' @('700', $Folder) }
  if ($r.Code -ne 0) { Stop-Here 'The folder could not be closed to other users of this computer.' }
  [IO.File]::WriteAllText($mark, "Private backups of the Studio database. Do not share or upload.`r`n", $Utf8)
  try { $lock = New-Object IO.FileStream((Join-Path $Folder 'running.lock'), [IO.FileMode]::OpenOrCreate, [IO.FileAccess]::ReadWrite, [IO.FileShare]::None) } catch { Stop-Here 'Another backup is running in this folder.' }
  $script:work = Join-Path $Folder 'work'
  if (-not (Clear-Work)) { Stop-Here "An unlocked copy of an earlier try is still in $work and could not be removed. Restart the computer and run this again." }
  [void][IO.Directory]::CreateDirectory($work); [IO.File]::WriteAllText((Join-Path $work 'made-by-owner-backup'), '', $Utf8)
  $dump = Join-Path $work 'live.dump'

  if ($Check) {
    # --- an older backup: no connection to the live database at all
    if (-not (Test-Path -LiteralPath $Check -PathType Leaf)) { Stop-Here 'That file is not there.' }
    $Check = (Resolve-Path -LiteralPath $Check).ProviderPath; $note = "$Check.check.txt"
    if (-not (Test-Path -LiteralPath $note)) { Stop-Here 'Its .check.txt file is not beside it, so there is nothing to compare with.' }
    $n = @([IO.File]::ReadAllLines($note, $Utf8)); $sum = @($n | Where-Object { $_ -like 'sha256 *' }); $was = @($n | Where-Object { $_ -like '*|*' })
    if ($sum.Count -ne 1 -or $was.Count -lt 5) { Stop-Here 'Its .check.txt file is not complete.' }
    if ($sum[0].Substring(7) -ne (Hash $Check)) { Stop-Here 'The backup file changed since it was made. Do not rely on it.' }
    $fileKey = Read-Secret 'Password of the backup file (not shown)'
    Say '1 of 2  Opening the file'
    Unlock-File $Check $dump $fileKey; $fileKey = ''
    Say '2 of 2  Restoring it into a throwaway database on this computer'
    Prove $dump $was
    Say "ok: the backup opens and restores. $(Words $was) are the same as on the day it was made"
  } else {
    # --- the certificate of Supabase: it proves that the password goes to Supabase and to nobody else
    if (-not $Certificate) { $Certificate = @($PSScriptRoot, (Join-Path $profileDir 'Downloads') | Where-Object { Test-Path -LiteralPath $_ } | ForEach-Object { Get-ChildItem -LiteralPath $_ | Where-Object { $_.Name -match '^prod-ca-\d+.*\.(crt|cer)$' } } | Sort-Object -Property LastWriteTime -Descending | ForEach-Object { $_.FullName }) | Select-Object -First 1 }
    if (-not $Certificate) { $Certificate = (Read-Host -Prompt 'Supabase certificate file (drag it into this window)').Trim().Trim('"') }
    if (-not $Certificate -or -not (Test-Path -LiteralPath $Certificate -PathType Leaf)) { Stop-Here 'The Supabase certificate is not there. See WINDOWS-BACKUP.md, step 2.' }
    $ca = Join-Path $work 'ca.crt'
    try {
      $x = [Security.Cryptography.X509Certificates.X509Certificate2]::new((Resolve-Path -LiteralPath $Certificate).ProviderPath); $until = $x.NotAfter
      [IO.File]::WriteAllText($ca, "-----BEGIN CERTIFICATE-----`n" + [Convert]::ToBase64String($x.RawData, [Base64FormattingOptions]::InsertLineBreaks).Replace("`r", '') + "`n-----END CERTIFICATE-----`n", $Utf8)
    } catch { Stop-Here 'That file is not a certificate.' }
    if ($until -lt (Get-Date)) { Stop-Here 'That certificate has run out. Download the new one from Supabase.' }

    Say 'In Supabase: Connect, Session pooler. Copy the line that starts with postgresql:// and leave [YOUR-PASSWORD] in it as it is.'
    $line = (Read-Host -Prompt 'Paste that line').Trim()
    $m = [regex]::Match($line, '^postgres(ql)?://(?<u>[^:@/\s]+)(:(?<p>.*))?@(?<h>[^:/@\s]+):(?<port>\d+)/(?<d>[^/?\s]+)$')
    if (-not $m.Success) { Stop-Here 'That is not the connection line.' }
    if ($m.Groups['p'].Success -and $m.Groups['p'].Value -ne '[YOUR-PASSWORD]') { Stop-Here 'That line has a password in it. Copy it again from Supabase and change nothing in it.' }
    $u = $m.Groups['u'].Value; $h = $m.Groups['h'].Value; $port = $m.Groups['port'].Value; $d = $m.Groups['d'].Value
    if ($Test) { if ($h -ne 'localhost') { Stop-Here 'A test can only use this computer.' } }
    else {
      if ($u -ne "postgres.$Project") { Stop-Here 'That line is of another project.' }
      if ($h -notmatch '^[a-z0-9-]+\.pooler\.supabase\.com$' -or $port -ne '5432' -or $d -ne 'postgres') { Stop-Here 'That is not the Session pooler line (it ends in pooler.supabase.com:5432/postgres).' }
    }
    $dbPassword = Read-Secret 'Database password (not shown)'
    if (-not $dbPassword) { Stop-Here 'No password was typed.' }
    Say 'Now a new password that locks the backup file: at least 12 characters, kept in your password manager. Without it nobody can open the file.'
    while ($true) {
      $fileKey = Read-Secret 'Password for the file'
      if ($fileKey.Length -lt 12) { Say 'Too short.'; continue }
      if ($fileKey -notmatch '^[\x20-\x7e]+$') { Say 'Use only a-z, 0-9 and the plain signs of the keyboard, so that it opens on every computer.'; continue }
      if ($fileKey -ceq $dbPassword) { Say 'Not the database password. Choose another.'; continue }
      if ($fileKey -ceq (Read-Secret 'Once more')) { break }; Say 'Not the same.'
    }

    $live = @('-h', $h, '-p', $port, '-U', $u, '-d', $d)
    $vars = @{ PGPASSWORD = $dbPassword; PGSSLMODE = 'verify-full'; PGSSLROOTCERT = $ca }
    $r = Run (Tool 'psql') ($live + @('-w', '-X', '-A', '-t', '-c', 'show server_version_num')) $vars
    if ($r.Code -ne 0) { Stop-Here "Could not sign in to the database: $(Reason $r.Err). Nothing was made." }
    $server = [int]$r.Out.Trim()
    if ([Math]::Floor($server / 10000) -ne $Major) { Stop-Here "The live database is version $([Math]::Floor($server / 10000)) now, and this script compares with $Major. Ask for an update of the script." }

    Say '1 of 4  Reading the database'
    $before = Fingerprint $live $vars 'the live database'
    $r = Run (Tool 'pg_dump') ($live + @('-w', '--format=custom', '--schema=public', '--no-owner', "--file=$dump")) $vars
    if ($r.Code -ne 0) { Stop-Here "The database could not be copied: $(Reason $r.Err). Nothing was kept." }
    $after = Fingerprint $live $vars 'the live database'
    $vars.Clear(); $dbPassword = ''
    if (@(Differences $before $after).Count) { Stop-Here 'Something changed in the database while it was copied. Nothing was kept. Run this again.' }

    Say '2 of 4  Restoring it into a throwaway database on this computer'
    Prove $dump $before

    Say '3 of 4  Locking the file'
    $name = 'dhiti-' + (Get-Date).ToString('yyyy-MM-dd-HHmmss') + '.dump.enc'; $enc = Join-Path $work $name; $back = Join-Path $work 'again.dump'
    Lock-File $dump $enc $fileKey; Unlock-File $enc $back $fileKey; $fileKey = ''
    if ((Hash $dump) -ne (Hash $back)) { Stop-Here 'The locked file does not open as it was. Nothing was kept.' }
    $keep = Join-Path $Folder $name
    [IO.File]::WriteAllLines("$keep.check.txt", [string[]](@('Counts and hashes only, no records. owner-backup-check.cmd needs this file beside the backup.', "sha256 $(Hash $enc)", "server $server") + $before), $Utf8)
    [IO.File]::Move($enc, $keep)
    Say '4 of 4  Removing the unlocked copies'
    Say "ok: $(Words $before) are the same in the restored copy"
    Say "ok: backup saved in $keep"
  }
  $exit = 0; $told = $true
} catch [System.OperationCanceledException] {
  $told = $true
  Say "STOPPED: $($_.Exception.Message)"
} catch {
  $told = $true
  # the kind and the place, not the text: that could quote something private
  Say "STOPPED: an unexpected problem ($($_.Exception.GetType().Name), line $($_.InvocationInfo.ScriptLineNumber)). Nothing was kept as a backup."
} finally {
  $dbPassword = ''; $fileKey = ''
  if (-not $told) { Say ''; Say 'STOPPED: cancelled. Removing the unlocked copies.' } # Ctrl+C
  $clean = $true
  if ($lock) { try { if ($work) { $clean = Clear-Work } } catch { $clean = $false }; $lock.Dispose(); Remove-Item -LiteralPath (Join-Path $Folder 'running.lock') -Force -ErrorAction SilentlyContinue }
  if (-not $clean) { Say "NOT CLEAN: an unlocked copy is still in $work. Restart the computer and delete that folder."; $exit = 2 }
  elseif ($exit -eq 0) { Say 'ok: no unlocked copy is left on this computer'; if (-not $Check) { Say 'It holds contact records. Keep it on this computer only, and delete it when the release is settled.' } }
}
exit $exit
