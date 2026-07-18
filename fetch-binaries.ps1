$ErrorActionPreference = "Stop"
$DestDir = ".\src-tauri\binaries"

if (!(Test-Path $DestDir)) {
    New-Item -ItemType Directory -Force -Path $DestDir | Out-Null
}

Write-Host "Downloading binaries into $DestDir..."

# Note: These URLs download static Windows builds for the required CLI tools.
# They are simplified for the purpose of scaffolding. In a real environment, 
# you'd extract zip files or use specific verified releases.

# 1. FFmpeg (gyan.dev static build)
$FfmpegZip = "$DestDir\ffmpeg.zip"
Write-Host "Downloading FFmpeg..."
Invoke-WebRequest -Uri "https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip" -OutFile $FfmpegZip
Write-Host "Extracting FFmpeg..."
Expand-Archive -Path $FfmpegZip -DestinationPath $DestDir -Force
$FfmpegExe = (Get-ChildItem -Path $DestDir -Recurse -Filter "ffmpeg.exe")[0].FullName
Move-Item -Path $FfmpegExe -Destination "$DestDir\ffmpeg-x86_64-pc-windows-msvc.exe" -Force
Remove-Item -Path $FfmpegZip -Force
# Cleanup extracted dir
Get-ChildItem -Path $DestDir -Directory -Filter "ffmpeg-*" | Remove-Item -Recurse -Force

# 2. Pandoc
$PandocZip = "$DestDir\pandoc.zip"
Write-Host "Downloading Pandoc..."
Invoke-WebRequest -Uri "https://github.com/jgm/pandoc/releases/download/3.1.11/pandoc-3.1.11-windows-x86_64.zip" -OutFile $PandocZip
Write-Host "Extracting Pandoc..."
Expand-Archive -Path $PandocZip -DestinationPath $DestDir -Force
$PandocExe = (Get-ChildItem -Path $DestDir -Recurse -Filter "pandoc.exe")[0].FullName
Move-Item -Path $PandocExe -Destination "$DestDir\pandoc-x86_64-pc-windows-msvc.exe" -Force
Remove-Item -Path $PandocZip -Force
Get-ChildItem -Path $DestDir -Directory -Filter "pandoc-*" | Remove-Item -Recurse -Force

# 3. ImageMagick
# Downloading portable static version
$MagickZip = "$DestDir\magick.zip"
Write-Host "Downloading ImageMagick..."
Invoke-WebRequest -Uri "https://imagemagick.org/archive/binaries/ImageMagick-7.1.1-26-portable-Q16-x64.zip" -OutFile $MagickZip
Write-Host "Extracting ImageMagick..."
Expand-Archive -Path $MagickZip -DestinationPath "$DestDir\magick_tmp" -Force
$MagickExe = "$DestDir\magick_tmp\magick.exe"
Move-Item -Path $MagickExe -Destination "$DestDir\magick-x86_64-pc-windows-msvc.exe" -Force
Remove-Item -Path $MagickZip -Force
Remove-Item -Path "$DestDir\magick_tmp" -Recurse -Force

Write-Host "Done! You can now run 'npm run tauri dev'."
