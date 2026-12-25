@echo off
rem Builds the Windows app from this folder and installs it over the current one, without opening it.
title Update the ORDO Windows app
cd /d "%~dp0"
set LOG="%~dp0build-windows.log"
echo %date% %time% started > %LOG%
echo Building the Windows app. The first build can take 10 minutes or more...
call npm run build:desktop >> %LOG% 2>&1 || goto failed
rem A build without the Firebase settings would install an app that cannot sign in.
findstr /m "ordo-workspace-demo" apps\desktop\dist\assets\*.js >> %LOG% 2>&1 || goto failed
echo BUILT >> %LOG%
set SETUP=
for /f "delims=" %%f in ('dir /b /o-d "apps\desktop\src-tauri\target\release\bundle\nsis\*-setup.exe"') do if not defined SETUP set "SETUP=%%f"
echo Installing %SETUP%...
start "" /wait "apps\desktop\src-tauri\target\release\bundle\nsis\%SETUP%" /S
if errorlevel 1 goto failed
echo INSTALLED %SETUP% >> %LOG%
reg query "HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\ORDO Register" /v DisplayVersion >> %LOG% 2>&1
if not exist apps\site\public\downloads mkdir apps\site\public\downloads
copy /y "apps\desktop\src-tauri\target\release\bundle\nsis\%SETUP%" apps\site\public\downloads\ORDO-Windows-setup.exe >> %LOG% 2>&1 || goto failed
echo %date% %time% finished >> %LOG%
echo Done. The ORDO app on this PC is up to date.
exit /b 0
:failed
echo FAILED >> %LOG%
echo Something failed. Details are in build-windows.log.
pause
exit /b 1
