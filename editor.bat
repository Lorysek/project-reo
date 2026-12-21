@echo off
rem Opens the map editor (tools/mapeditor.html, ARCHITECTURE-WORLD.md section 3.5) in the default browser.
rem If the dev server already runs on port 3000 (started by spustit.bat, tabulky.bat or editor.bat), only the browser is opened;
rem otherwise the local dev server (node tools\devserver.js, port 3000) is started in this window first.
rem A dev server started before tools\devserver.js changed is detected (node tools\devserver.js --check): restart it then.
rem The dev server also saves the edited map layers into layers/. ES modules need a server: opening the .html files
rem straight from disk (file://) does not work.
setlocal
cd /d "%~dp0"
set "URL=http://localhost:3000/tools/mapeditor.html"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js was not found. Install it ^(https://nodejs.org^), then run this file again.
  pause
  exit /b 1
)

rem errorlevel: 0 = the dev server runs and is current, 1 = it runs but is an older version, 2 = another program, 3 = nothing
node tools\devserver.js --check 3000
if errorlevel 3 goto start
if errorlevel 2 goto other
if errorlevel 1 goto outdated
echo The dev server is already running on port 3000: opening %URL%
start "" "%URL%"
exit /b 0

:outdated
echo.
echo Press a key to open the page anyway (saving may fail until the server is restarted), or close this window.
pause >nul
start "" "%URL%"
exit /b 0

:other
echo Opening %URL% anyway (it may not load, and nothing can be saved).
start "" "%URL%"
pause
exit /b 0

:start
rem open the browser as soon as the server listens (up to 30 s)
start "" /min cmd /c "for /l %%i in (1,1,30) do (netstat -an | findstr LISTENING | findstr /c:":3000 " >nul && (start "" "%URL%" & exit) || timeout /t 1 /nobreak >nul)"

node tools\devserver.js 3000
pause
exit /b
