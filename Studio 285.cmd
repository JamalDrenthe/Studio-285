@echo off
cd /d "%~dp0"
echo Studio 285  -  http://127.0.0.1:5285/
echo Laat dit venster open tijdens je sessie. Stop met Ctrl+C.
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Installeer Node.js 24 om de lokale studio te starten.
  pause
  exit /b 1
)
if not exist dist\index.html call npm.cmd run build
if not exist dist\index.html (
  echo De build ontbreekt. Pak de hele ZIP uit.
  pause
  exit /b 1
)
node.exe scripts\studio-local.mjs --open
if errorlevel 1 pause
