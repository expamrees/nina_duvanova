@echo off
setlocal
cd /d "%~dp0"
docker compose up --build -d --wait
if errorlevel 1 (
  echo.
  echo Could not start SMZ. Check that Docker Desktop is running in Linux containers mode.
  pause
  exit /b 1
)
start "" "http://localhost:3192/smz/"
