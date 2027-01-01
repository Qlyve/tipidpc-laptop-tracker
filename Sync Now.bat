@echo off
cd /d "%~dp0"
if not exist "dist-local\sync.mjs" (
  echo Building TipidPC Laptop Tracker CLI...
  call npm run build:local
  if errorlevel 1 (
    echo Build failed. Press any key to close.
    pause >nul
    exit /b 1
  )
)
node dist-local\sync.mjs
echo.
pause
