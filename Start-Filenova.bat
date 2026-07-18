@echo off
title Filenova Dev Launcher
echo Starting Filenova (Development Mode)...
cd /d "%~dp0"

:: Ensure the local Cargo bin path is available so rust tools work seamlessly
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

call npm run tauri dev
pause
