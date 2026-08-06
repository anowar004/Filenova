# PowerShell script to build, sign, and package a Filenova update release
param (
    [string]$Password = $env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD
)

$ErrorActionPreference = "Stop"

if ([string]::IsNullOrWhiteSpace($Password)) {
    $HostUi = $Host.UI.RawUI
    if ($HostUi) {
        $PasswordInput = Read-Host -Prompt "Enter Tauri Signing Key Password" -AsSecureString
        $BSTR = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($PasswordInput)
        $Password = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($BSTR)
    }
}

Write-Host "========================================" -ForegroundColor Cyan
Write-Host " Building & Signing Filenova Release " -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan

# 1. Read private key
$KeyPath = "$env:USERPROFILE\.tauri\filenova.key"
if (-not (Test-Path $KeyPath)) {
    Write-Error "Private key not found at $KeyPath. Please run key generation first."
}

$env:TAURI_SIGNING_PRIVATE_KEY = Get-Content $KeyPath -Raw
$env:TAURI_SIGNING_PRIVATE_KEY_PASSWORD = $Password

# 2. Extract version from package.json
$PkgJson = Get-Content "package.json" | ConvertFrom-Json
$Version = $PkgJson.version
Write-Host "Building Release Version: v$Version" -ForegroundColor Yellow

# 3. Build bundle
npm run tauri build

# 4. Find generated setup installer, updater zip archive, and signature
$BundleDir = "src-tauri/target/release/bundle"

# 4a. Setup installer for manual download
$SetupExe = Get-ChildItem -Path $BundleDir -Recurse -Filter "*$Version*setup.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $SetupExe) {
    $SetupExe = Get-ChildItem -Path $BundleDir -Recurse -Filter "*$Version*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

# 4b. Updater archive (.nsis.zip) or target file for Tauri plugin-updater
$UpdaterZip = Get-ChildItem -Path $BundleDir -Recurse -Filter "*$Version*.nsis.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $UpdaterZip) {
    $UpdaterZip = Get-ChildItem -Path $BundleDir -Recurse -Filter "*.zip" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

if ($UpdaterZip) {
    $UpdateTargetFile = $UpdaterZip
}
else {
    Write-Host "Note: No .nsis.zip archive found. Using direct installer setup.exe for Tauri v2 updater." -ForegroundColor Yellow
    $UpdateTargetFile = $SetupExe
}

if (-not $UpdateTargetFile) {
    Write-Error "No installer executable or updater package found in $BundleDir."
}

# 4c. Find matching signature file
$SetupSig = Get-ChildItem -Path $BundleDir -Recurse -Filter "$($UpdateTargetFile.Name).sig" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $SetupSig) {
    $SetupSig = Get-ChildItem -Path $BundleDir -Recurse -Filter "*.sig" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
}

if (-not $SetupSig) {
    Write-Error "Signature file for $($UpdateTargetFile.Name) could not be found."
}

# 5. Create release_output folder
$OutputDir = "release_output"
if (Test-Path $OutputDir) {
    Remove-Item -Path $OutputDir -Recurse -Force
}
New-Item -ItemType Directory -Path $OutputDir | Out-Null

if ($SetupExe) {
    Copy-Item -Path $SetupExe.FullName -Destination "$OutputDir/$($SetupExe.Name)"
}
if ($UpdaterZip -and ($UpdaterZip.FullName -ne $SetupExe.FullName)) {
    Copy-Item -Path $UpdaterZip.FullName -Destination "$OutputDir/$($UpdaterZip.Name)"
}
Copy-Item -Path $SetupSig.FullName -Destination "$OutputDir/$($SetupSig.Name)"

$SigContent = Get-Content $SetupSig.FullName -Raw
$SigContent = $SigContent.Trim()

# 6. Generate latest.json manifest
$LatestJsonContent = @{
    "version"   = $Version
    "notes"     = "• Version $Version release.`n• Bug fixes and performance improvements."
    "pub_date"  = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    "platforms" = @{
        "windows-x86_64" = @{
            "signature" = $SigContent
            "url"       = "https://github.com/anowar004/Filenova/releases/download/v$Version/$($UpdateTargetFile.Name)"
        }
    }
} | ConvertTo-Json -Depth 5

$LatestJsonPath = "$OutputDir/latest.json"
$Utf8NoBom = New-Object System.Text.UTF8Encoding $false
[System.IO.File]::WriteAllText((Join-Path (Get-Location) $LatestJsonPath), $LatestJsonContent, $Utf8NoBom)

Write-Host ""
Write-Host "========================================" -ForegroundColor Green
Write-Host " SUCCESS! Release files created: " -ForegroundColor Green
Write-Host " Location: $(Resolve-Path $OutputDir)" -ForegroundColor Green
Write-Host " Files inside '$OutputDir':" -ForegroundColor Yellow
if ($SetupExe) { Write-Host "   - $($SetupExe.Name)" -ForegroundColor Cyan }
if ($UpdaterZip) { Write-Host "   - $($UpdaterZip.Name)" -ForegroundColor Cyan }
Write-Host "   - $($SetupSig.Name)" -ForegroundColor Cyan
Write-Host "   - latest.json" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Green
Write-Host "Upload ALL files from '$OutputDir' to GitHub Release v$Version!" -ForegroundColor Magenta
