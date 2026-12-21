@echo off
rem Opens the map editor (tools/mapeditor.html, ARCHITECTURE-WORLD.md section 3.5) in the default browser.
rem If a server already listens on port 3000 (started by spustit.bat or tabulky.bat), only the browser is opened;
rem otherwise the local dev server (node tools\devserver.js, port 3000) is started in this window first.
rem The dev server also saves the edited map layers into layers/. ES modules need a server: opening the .html files
rem straight from disk (file://) does not work.
setlocal
cd /d "%~dp0"
set "URL=http://localhost:3000/tools/mapeditor.html"

call :listening
if not errorlevel 1 (
  echo A server is already running on port 3000: opening %URL%
  start "" "%URL%"
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it ^(https://nodejs.org^), then run this file again.
  pause
  exit /b 1
)

rem open the browser as soon as the server listens (up to 30 s)
start "" /min cmd /c "for /l %%i in (1,1,30) do (netstat -an | findstr LISTENING | findstr /c:":3000 " >nul && (start "" "%URL%" & exit) || timeout /t 1 /nobreak >nul)"

node tools\devserver.js 3000
pause
exit /b

rem errorlevel 0 when something listens on TCP port 3000
:listening
netstat -an | findstr LISTENING | findstr /c:":3000 " >nul
exit /b
