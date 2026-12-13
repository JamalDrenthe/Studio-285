@echo off
cd /d "%~dp0"
echo Studio 285  -  http://127.0.0.1:5285/
echo Laat dit venster open tijdens je sessie. Stop met Ctrl+C.
if not exist dist\index.html call npm.cmd run build
call npm.cmd run studio -- --open
