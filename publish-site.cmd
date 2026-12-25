@echo off
rem Publishes the sales website to its own Vercel project, ordo-website. Signs in through the browser if this PC is not signed in yet.
title Publish the ORDO website
cd /d "%~dp0apps\site"
set LOG="%~dp0publish-site.log"
echo %date% %time% started > %LOG%
for %%f in (ORDO-Windows-setup.exe ORDO-Android.apk ORDO-Server-Windows.zip ORDO-Server-Linux-Mac.zip) do if not exist "public\downloads\%%f" (echo Missing download: %%f >> %LOG% & goto failed)
call npx --yes vercel whoami >> %LOG% 2>&1 && goto signedin
echo SIGNIN >> %LOG%
echo Sign in to Vercel in the browser to continue.
call npx --yes vercel login || goto failed
call npx --yes vercel whoami >> %LOG% 2>&1 || goto failed
:signedin
echo SIGNEDIN >> %LOG%
if exist .vercel\project.json goto deploy
rem A project that already has this name may be something else, so it is never replaced.
call npx --yes vercel project inspect ordo-website >> %LOG% 2>&1 && (echo NAME TAKEN >> %LOG% & goto failed)
call npx --yes vercel project add ordo-website >> %LOG% 2>&1 || goto failed
call npx --yes vercel link --yes --project ordo-website >> %LOG% 2>&1 || goto failed
:deploy
echo DEPLOYING >> %LOG%
call npx --yes vercel deploy --prod --yes >> %LOG% 2>&1 || goto failed
echo SITE LIVE >> %LOG%
exit /b 0
:failed
echo FAILED >> %LOG%
type %LOG%
pause
exit /b 1
