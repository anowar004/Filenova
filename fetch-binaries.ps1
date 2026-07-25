$ErrorActionPreference = "Stop"
$DestDir = ".\src-tauri\binaries"

if (!(Test-Path $DestDir)) {
    New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
}

Write-Host "=== Filenova Binary Downloader ===" -ForegroundColor Cyan
Write-Host "Downloading real binaries into $DestDir..." -ForegroundColor Yellow

# ----------------------------------------------------------------
# 1. FFmpeg (gyan.dev static release essentials build for Windows)
# ----------------------------------------------------------------
$FfmpegZip = "$DestDir\ffmpeg.zip"
Write-Host "`n[1/3] Downloading FFmpeg..." -ForegroundColor Cyan
Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $FfmpegZip -UseBasicParsing
Write-Host "Extracting FFmpeg..."
Expand-Archive -Path $FfmpegZip -DestinationPath "$DestDir\ffmpeg_tmp" -Force
$FfmpegExe = (Get-ChildItem -Path "$DestDir\ffmpeg_tmp" -Recurse -Filter "ffmpeg.exe" | Select-Object -First 1).FullName
if ($FfmpegExe) {
    Copy-Item -Path $FfmpegExe -Destination "$DestDir\ffmpeg-x86_64-pc-windows-msvc.exe" -Force
    Write-Host "FFmpeg installed successfully." -ForegroundColor Green
} else {
    Write-Host "ERROR: ffmpeg.exe not found in archive!" -ForegroundColor Red
}
Remove-Item -Path $FfmpegZip -Force -ErrorAction SilentlyContinue
Remove-Item -Path "$DestDir\ffmpeg_tmp" -Recurse -Force -ErrorAction SilentlyContinue

# ----------------------------------------------------------------
# 2. Pandoc (official GitHub release)
# ----------------------------------------------------------------
$PandocZip = "$DestDir\pandoc.zip"
Write-Host "`n[2/3] Downloading Pandoc..." -ForegroundColor Cyan
# Get the latest pandoc release URL dynamically
$PandocVersion = "3.6.4"
$PandocUrl = "https://github.com/jgm/pandoc/releases/download/$PandocVersion/pandoc-$PandocVersion-windows-x86_64.zip"
Invoke-WebRequest -Uri $PandocUrl -OutFile $PandocZip -UseBasicParsing
Write-Host "Extracting Pandoc..."
Expand-Archive -Path $PandocZip -DestinationPath "$DestDir\pandoc_tmp" -Force
$PandocExe = (Get-ChildItem -Path "$DestDir\pandoc_tmp" -Recurse -Filter "pandoc.exe" | Select-Object -First 1).FullName
if ($PandocExe) {
    Copy-Item -Path $PandocExe -Destination "$DestDir\pandoc-x86_64-pc-windows-msvc.exe" -Force
    Write-Host "Pandoc installed successfully." -ForegroundColor Green
} else {
    Write-Host "ERROR: pandoc.exe not found in archive!" -ForegroundColor Red
}
Remove-Item -Path $PandocZip -Force -ErrorAction SilentlyContinue
Remove-Item -Path "$DestDir\pandoc_tmp" -Recurse -Force -ErrorAction SilentlyContinue

# ----------------------------------------------------------------
# 3. ImageMagick portable (Q16 HDRI Windows x64)
# ----------------------------------------------------------------
Write-Host "`n[3/3] Downloading ImageMagick..." -ForegroundColor Cyan
# Use the Windows installer EXE instead — more reliable than portable zip
# We use the portable zip from the official imagemagick.org releases page
$MagickVersion = "7.1.1-47"
$MagickUrl = "https://imagemagick.org/archive/binaries/ImageMagick-$MagickVersion-portable-Q16-x64.zip"
$MagickZip = "$DestDir\magick.zip"
Write-Host "  Trying portable zip: $MagickUrl"
try {
    Invoke-WebRequest -Uri $MagickUrl -OutFile $MagickZip -UseBasicParsing -TimeoutSec 120
    Write-Host "  Downloaded. Extracting..."
    Expand-Archive -Path $MagickZip -DestinationPath "$DestDir\magick_tmp" -Force
    $MagickExe = (Get-ChildItem -Path "$DestDir\magick_tmp" -Recurse -Filter "magick.exe" | Select-Object -First 1).FullName
    if ($MagickExe) {
        Copy-Item -Path $MagickExe -Destination "$DestDir\magick-x86_64-pc-windows-msvc.exe" -Force
        # Copy all DLLs and XML files needed for ImageMagick portable to work
        Get-ChildItem -Path "$DestDir\magick_tmp" -Include "*.dll","*.xml" -Recurse | Copy-Item -Destination $DestDir -Force
        Write-Host "ImageMagick installed successfully." -ForegroundColor Green
    } else {
        Write-Host "ERROR: magick.exe not found in archive!" -ForegroundColor Red
    }
    Remove-Item -Path $MagickZip -Force -ErrorAction SilentlyContinue
    Remove-Item -Path "$DestDir\magick_tmp" -Recurse -Force -ErrorAction SilentlyContinue
} catch {
    Write-Host "  Portable zip failed, trying alternate version..." -ForegroundColor Yellow
    $MagickVersion2 = "7.1.1-38"
    $MagickUrl2 = "https://imagemagick.org/archive/binaries/ImageMagick-$MagickVersion2-portable-Q16-x64.zip"
    Write-Host "  Trying: $MagickUrl2"
    try {
        Invoke-WebRequest -Uri $MagickUrl2 -OutFile $MagickZip -UseBasicParsing -TimeoutSec 120
        Expand-Archive -Path $MagickZip -DestinationPath "$DestDir\magick_tmp" -Force
        $MagickExe = (Get-ChildItem -Path "$DestDir\magick_tmp" -Recurse -Filter "magick.exe" | Select-Object -First 1).FullName
        if ($MagickExe) {
            Copy-Item -Path $MagickExe -Destination "$DestDir\magick-x86_64-pc-windows-msvc.exe" -Force
            Get-ChildItem -Path "$DestDir\magick_tmp" -Include "*.dll","*.xml" -Recurse | Copy-Item -Destination $DestDir -Force
            Write-Host "ImageMagick (fallback) installed successfully." -ForegroundColor Green
        }
        Remove-Item -Path $MagickZip -Force -ErrorAction SilentlyContinue
        Remove-Item -Path "$DestDir\magick_tmp" -Recurse -Force -ErrorAction SilentlyContinue
    } catch {
        Write-Host "ERROR: Failed to download ImageMagick. Please download manually from https://imagemagick.org/script/download.php#windows" -ForegroundColor Red
    }
}

# ----------------------------------------------------------------
# Verify
# ----------------------------------------------------------------
Write-Host "`n=== Verification ===" -ForegroundColor Cyan
foreach ($name in @("ffmpeg-x86_64-pc-windows-msvc.exe", "magick-x86_64-pc-windows-msvc.exe", "pandoc-x86_64-pc-windows-msvc.exe")) {
    $path = "$DestDir\$name"
    if (Test-Path $path) {
        $size = (Get-Item $path).Length
        if ($size -gt 1000) {
            Write-Host "  [OK] $name ($([Math]::Round($size/1MB, 1)) MB)" -ForegroundColor Green
        } else {
            Write-Host "  [FAIL] $name is only $size bytes - download may have failed!" -ForegroundColor Red
        }
    } else {
        Write-Host "  [MISSING] $name" -ForegroundColor Red
    }
}

Write-Host "`nDone! Run 'npm run tauri dev' from the filenova directory to start." -ForegroundColor Cyan
