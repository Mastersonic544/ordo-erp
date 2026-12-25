@echo off
title ORDO Server: reset a password
cd /d "%~dp0"
node.exe --disable-warning=ExperimentalWarning server.mjs reset-password
pause
