@echo off
rem Starts a local web server for the game (npx serve, port 3000) and opens it in the default browser.
rem ES modules need a server: opening index.html straight from disk (file://) does not work.
setlocal
cd /d "%~dp0"

where npx >nul 2>nul
if errorlevel 1 (
  echo npx was not found. Install Node.js ^(https://nodejs.org^), then run this file again.
  pause
  exit /b 1
)

rem open the browser a few seconds later, once the server is listening
start "" /min cmd /c "timeout /t 4 /nobreak >nul & start "" http://localhost:3000"

echo Serving %CD% on http://localhost:3000  (close this window or press Ctrl+C to stop)
call npx --yes serve -l 3000 .
pause
