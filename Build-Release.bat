@echo off
title Filenova Release Builder
echo ========================================
echo  Filenova One-Click Release Builder
echo ========================================
cd /d "%~dp0"

:: Ensure the local Cargo bin path is available so rust tools work seamlessly
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"

powershell -ExecutionPolicy Bypass -File .\build-release.ps1
pause
