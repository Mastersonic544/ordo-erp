@echo off
title ORDO Server
cd /d "%~dp0"
node.exe --disable-warning=ExperimentalWarning server.mjs --open
echo.
echo ORDO Server has stopped. Close this window, then open "ORDO Server" on the desktop to start it again.
pause
