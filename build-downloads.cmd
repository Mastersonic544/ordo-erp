@echo off
rem Builds the Android app and the ORDO Server packages into apps\site\public\downloads.
title Build the ORDO downloads
cd /d "%~dp0"
set LOG="%~dp0build-downloads.log"
set OUT=apps\site\public\downloads
echo %date% %time% started > %LOG%
if not exist %OUT% mkdir %OUT%
if not defined JAVA_HOME if exist "%ProgramFiles%\Android\Android Studio\jbr" set "JAVA_HOME=%ProgramFiles%\Android\Android Studio\jbr"
if not defined ANDROID_HOME if exist "%LOCALAPPDATA%\Android\Sdk" set "ANDROID_HOME=%LOCALAPPDATA%\Android\Sdk"
echo Building the server...
node -v >> %LOG% 2>&1
call node apps\server\build.mjs --pack >> %LOG% 2>&1 || goto failed
call node apps\server\check.mjs >> %LOG% 2>&1 || goto failed
echo SERVER >> %LOG%
echo Building the Android app...
call apps\android\gradlew.bat -p apps\android :app:assembleDebug --console=plain >> %LOG% 2>&1 || goto failed
copy /y apps\android\app\build\outputs\apk\debug\app-debug.apk %OUT%\ORDO-Android.apk >> %LOG% 2>&1 || goto failed
echo ANDROID >> %LOG%
dir %OUT% >> %LOG%
echo %date% %time% FINISHED >> %LOG%
echo Done.
exit /b 0
:failed
echo FAILED >> %LOG%
echo Something failed. Details are in build-downloads.log.
pause
exit /b 1
