# Settles which Android release key GUIDON signs with. Run by the owner, on the
# owner's PC, by double-clicking android-signing-key.cmd beside this file.
#
#   1. If the key in the old working copy is the original GUIDON key, it says so
#      and makes nothing: existing installs keep updating in place.
#   2. Otherwise it makes a new key in a new folder in the owner's profile.
#
# The old files are only read. An existing new key is never replaced. Passwords
# are never shown, and RESULT.txt holds only the public certificate fingerprint.
# Background: docs/android-signing-continuity.md
param(
  [string]$OldApp  = 'F:\APPLICATION Development_APP Creation\guidon-app',
  [string]$NewDir  = (Join-Path $HOME 'GUIDON-signing-key'),
  [string]$Want    = '83A0CAE688A714AA008022D9AB8BE5840D327C7B0F6E673E426FE113ED1E1DA2',
  [string]$KeyTool = '',
  [string]$Result  = (Join-Path $PSScriptRoot 'RESULT.txt')
)

function Find-KeyTool {
  $places = @(
    "$env:ProgramFiles\Android\*\jbr\bin\keytool.exe",
    "$env:LOCALAPPDATA\Programs\Android Studio\jbr\bin\keytool.exe",
    "$env:JAVA_HOME\bin\keytool.exe",
    "$env:ProgramFiles\*\*\bin\keytool.exe"
  )
  $found = @(Get-ChildItem $places -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName })
  $found += @((Get-Command keytool -ErrorAction SilentlyContinue).Source)
  $found | Where-Object { $_ } | Select-Object -First 1
}

# SHA-256 fingerprints of the certificates in a keystore, as plain hex.
# Empty when the file or its password is missing, or the password is wrong.
function Get-Fingerprints([string]$Store, [string]$Props) {
  if (-not (Test-Path -LiteralPath $Store) -or -not (Test-Path -LiteralPath $Props)) { return @() }
  $line = Get-Content -LiteralPath $Props | Where-Object { $_ -match '^\s*storePassword\s*[=:]' } | Select-Object -First 1
  if (-not $line) { return @() }
  try {
    $env:GUIDON_KEY_PASS = ($line -replace '^\s*storePassword\s*[=:]\s*', '') -replace '\\(.)', '$1'
    $out = & $KeyTool '-J-Duser.language=en' -list -v -keystore $Store '-storepass:env' GUIDON_KEY_PASS
  } finally { Remove-Item Env:GUIDON_KEY_PASS -ErrorAction SilentlyContinue }
  @($out | Where-Object { $_ -match 'SHA256:\s*([0-9A-Fa-f:]{95})\s*$' } |
    ForEach-Object { ($_ -replace '^.*SHA256:\s*', '' -replace '[:\s]', '').ToUpper() })
}

function Finish([string]$Status, [string]$Print, [string[]]$Say) {
  [IO.File]::WriteAllText($Result, "status=$Status`r`nsha256=$Print`r`n")
  Write-Host ''
  $Say | ForEach-Object { Write-Host $_ }
}

if (-not $KeyTool) { $KeyTool = Find-KeyTool }
if (-not $KeyTool) {
  Finish 'no-java' '' @('STOPPED: Java was not found on this PC, so nothing was checked or made.', 'Install Android Studio, then run this again.')
  exit 1
}

$oldStore = Join-Path (Join-Path $OldApp 'keys') 'guidon-release.jks'
$oldProps = Join-Path (Join-Path $OldApp 'android') 'keystore.properties'
if ((Get-Fingerprints $oldStore $oldProps) -contains $Want.ToUpper()) {
  Finish 'original' $Want.ToUpper() @(
    'GOOD NEWS: this PC has the original GUIDON key. No new key was made.',
    'Nobody has to uninstall the app.', '',
    'Copy these two files to a USB drive and keep it somewhere safe:', "  $oldStore", "  $oldProps")
  exit 0
}

$newStore = Join-Path $NewDir 'guidon-release.jks'
$newProps = Join-Path $NewDir 'keystore.properties'
$status = 'new-existing'
if (-not (Test-Path -LiteralPath $newStore) -and -not (Test-Path -LiteralPath $newProps)) {
  $status = 'new'
  New-Item -ItemType Directory -Force -Path $NewDir | Out-Null
  $bytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes); $rng.Dispose()
  $pass = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  # Password first: a key whose password was never saved would be useless.
  [IO.File]::WriteAllText($newProps, "storeFile=../keys/guidon-release.jks`nstorePassword=$pass`nkeyAlias=guidon`nkeyPassword=$pass`n")
  try {
    $env:GUIDON_KEY_PASS = $pass
    & $KeyTool '-J-Duser.language=en' -genkeypair -storetype PKCS12 -keystore $newStore -alias guidon `
      -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 10950 `
      -dname 'CN=GUIDON, OU=Leader Development, O=GUIDON, C=US' '-storepass:env' GUIDON_KEY_PASS | Out-Null
  } finally { Remove-Item Env:GUIDON_KEY_PASS -ErrorAction SilentlyContinue }
}

$prints = @(Get-Fingerprints $newStore $newProps)
if ($prints.Count -ne 1) {
  Finish 'failed' '' @('STOPPED: the new key could not be made or opened. Nothing old was changed.', "Look in: $NewDir")
  exit 1
}
Finish $status $prints[0] @(
  'The old key file here is not the original GUIDON key, or could not be opened.', 'Your new key is ready.',
  "Its public fingerprint: $($prints[0])", '',
  'Copy BOTH files in this folder to a USB drive and keep it somewhere safe:', "  $NewDir",
  'If they are lost, every Android user has to uninstall the app again.')
exit 0
