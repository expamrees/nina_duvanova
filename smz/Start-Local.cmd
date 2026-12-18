@echo off
setlocal
cd /d "%~dp0"
if errorlevel 1 goto failed
set "SMZ_NODE=%~dp0.runtime\node.exe"
if not exist "%SMZ_NODE%" set "SMZ_NODE=node"
if /i "%~1"=="--check" goto check
set "SMZ_DEMO=1"
set "SMZ_ROSTER_PREVIEW=1"
set "SMZ_LOCAL=1"
set "SMZ_HOST=127.0.0.1"
set "SMZ_PORT=3193"
set "SMZ_ORIGIN=http://localhost:3193"
set "SMZ_DATA_DIR=%LOCALAPPDATA%\SmzRoster\data"
set "SMZ_YOUGILE_TOKEN="
set "SMZ_RECEIPT_EMAIL=receipts@example.test"
"%SMZ_NODE%" demo.mjs
if errorlevel 1 goto failed
"%SMZ_NODE%" server.mjs --import "..\smz-roster.tsv"
if errorlevel 1 goto failed
"%SMZ_NODE%" server.mjs
if not errorlevel 1 exit /b 0
:failed
echo Local start failed. See the error above.
pause
exit /b 1

:check
"%SMZ_NODE%" --version
exit /b %errorlevel%
