@echo off
title Filenova Dev Launcher
echo Starting Filenova (Development Mode)...
cd /d "%~dp0"

:: Ensure the local Cargo bin path is available so rust tools work seamlessly
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

:: Free port 1420 if left open by a background dev server
for /f "tokens=5" %%a in ('netstat -aon ^| findstr :1420 2^>nul') do (
    taskkill /F /PID %%a >nul 2>&1
)

call npm run tauri dev
pause
