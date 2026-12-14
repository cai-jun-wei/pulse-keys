@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js not found. Please install it from https://nodejs.org
  pause
  exit /b 1
)
if not exist "dist\index.html" (
  echo dist folder missing. Run: npm install ^&^& npm run build
  pause
  exit /b 1
)
node serve.mjs
pause
