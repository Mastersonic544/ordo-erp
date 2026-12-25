@echo off
title Install ORDO Server
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0app\install.ps1"
if errorlevel 1 (echo. & echo The installation did not finish. The reason is above. & pause)
