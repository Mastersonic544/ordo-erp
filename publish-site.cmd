@echo off
rem Publishes the sales website to Vercel. The first run opens the browser so you can sign in and name the project.
title Publish the ORDO website
cd /d "%~dp0apps\site"
for %%f in (ORDO-Windows-setup.exe ORDO-Android.apk ORDO-Server-Windows.zip ORDO-Server-Linux-Mac.zip) do if not exist "public\downloads\%%f" (echo Missing download: %%f. Run build-windows.cmd and build-downloads.cmd first. & pause & exit /b 1)
call npx --yes vercel deploy --prod
pause
