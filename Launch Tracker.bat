@echo off
cd /d "%~dp0"
if not exist "dist-local\server.mjs" (
  echo Building TipidPC Laptop Tracker local app...
  call npm run build:local
  if errorlevel 1 (
    echo Build failed. Press any key to close.
    pause >nul
    exit /b 1
  )
)
node dist-local\server.mjs --open
