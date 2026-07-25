$DestDir = "src-tauri\binaries"

# The .7z file was already downloaded from previous run
$archive = "$DestDir\magick.7z"

# Download 7za.exe standalone (no installation needed) from reliable GitHub mirror
$7zaPath = "$DestDir\7za.exe"
Write-Host "Downloading 7za.exe standalone extractor..." -ForegroundColor Cyan
Invoke-WebRequest -Uri "https://github.com/develar/7zip-bin/raw/master/win/x64/7za.exe" -OutFile $7zaPath -UseBasicParsing

if (!(Test-Path $7zaPath) -or (Get-Item $7zaPath).Length -lt 100000) {
    Write-Host "Trying alternate source for 7za.exe..." -ForegroundColor Yellow
    Invoke-WebRequest -Uri "https://raw.githubusercontent.com/nicowillis/7-Zip/master/7za.exe" -OutFile $7zaPath -UseBasicParsing
}

if (!(Test-Path $7zaPath) -or (Get-Item $7zaPath).Length -lt 100000) {
    Write-Host "ERROR: Could not download 7za.exe" -ForegroundColor Red
    exit 1
}
Write-Host "7za.exe downloaded: $([Math]::Round((Get-Item $7zaPath).Length/1KB, 0)) KB" -ForegroundColor Green

# Check if .7z archive is present from previous run
if (!(Test-Path $archive) -or (Get-Item $archive).Length -lt 1000000) {
    Write-Host "Re-downloading ImageMagick portable archive..." -ForegroundColor Yellow
    $url = "https://github.com/ImageMagick/ImageMagick/releases/download/7.1.2-27/ImageMagick-7.1.2-27-portable-Q16-x64.7z"
    Invoke-WebRequest -Uri $url -OutFile $archive -UseBasicParsing
    Write-Host "Downloaded: $([Math]::Round((Get-Item $archive).Length/1MB, 1)) MB" -ForegroundColor Green
} else {
    Write-Host "Using existing magick.7z: $([Math]::Round((Get-Item $archive).Length/1MB, 1)) MB" -ForegroundColor Green
}

# Extract using 7za.exe
$extractDir = "$DestDir\magick_tmp"
if (Test-Path $extractDir) { Remove-Item $extractDir -Recurse -Force }
New-Item -ItemType Directory -Path $extractDir | Out-Null

Write-Host "Extracting ImageMagick..." -ForegroundColor Cyan
& $7zaPath x $archive "-o$extractDir" -y

# Find and install magick.exe
$MagickExe = (Get-ChildItem -Path $extractDir -Recurse -Filter "magick.exe" | Select-Object -First 1).FullName
if ($MagickExe) {
    Copy-Item -Path $MagickExe -Destination "$DestDir\magick-x86_64-pc-windows-msvc.exe" -Force
    # Copy all supporting DLLs and XML config files
    Get-ChildItem -Path $extractDir -Include "*.dll","*.xml" -Recurse | Copy-Item -Destination $DestDir -Force
    $size = [Math]::Round((Get-Item "$DestDir\magick-x86_64-pc-windows-msvc.exe").Length/1MB, 1)
    Write-Host "SUCCESS: magick.exe installed ($size MB)" -ForegroundColor Green
} else {
    Write-Host "ERROR: magick.exe not found in archive!" -ForegroundColor Red
    Get-ChildItem $extractDir | Format-Table Name
    exit 1
}

# Cleanup
Remove-Item -Path $archive -Force -ErrorAction SilentlyContinue
Remove-Item -Path $extractDir -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -Path $7zaPath -Force -ErrorAction SilentlyContinue

# Final verification
Write-Host "`n=== Final Binary Verification ===" -ForegroundColor Cyan
foreach ($name in @("ffmpeg-x86_64-pc-windows-msvc.exe", "magick-x86_64-pc-windows-msvc.exe", "pandoc-x86_64-pc-windows-msvc.exe")) {
    $path = "$DestDir\$name"
    if (Test-Path $path) {
        $sz = (Get-Item $path).Length
        if ($sz -gt 100000) {
            Write-Host "  [OK]     $name  ($([Math]::Round($sz/1MB,1)) MB)" -ForegroundColor Green
        } else {
            Write-Host "  [BROKEN] $name  ($sz bytes)" -ForegroundColor Red
        }
    } else {
        Write-Host "  [MISSING] $name" -ForegroundColor Red
    }
}
Write-Host "`nRun 'npm run tauri dev' from the filenova folder to start the app." -ForegroundColor Cyan
