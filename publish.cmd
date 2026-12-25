@echo off
rem Checks and builds the ERP, saves everything to GitHub main, then publishes it to the live address.
title Publish ORDO
cd /d "%~dp0"
set LOG="%~dp0publish.log"
echo %date% %time% started > %LOG%
for /f %%b in ('git branch --show-current') do if not "%%b"=="main" (echo Not on the main branch. >> %LOG% & goto failed)
echo Checking and building...
call npx tsc >> %LOG% 2>&1 || goto failed
call npm run build:web >> %LOG% 2>&1 || goto failed
echo Pushing to GitHub main...
git add -A >> %LOG% 2>&1 || goto failed
git diff --cached --quiet || git commit -m "Keep selling when the database hits its daily limit, load every item, draw long lists in parts" >> %LOG% 2>&1 || goto failed
git push origin main >> %LOG% 2>&1 || goto failed
echo PUSHED >> %LOG%
echo Publishing the database rules...
call npx firebase deploy --only firestore:rules --project ordo-workspace-demo --non-interactive >> %LOG% 2>&1 || goto failed
echo RULES >> %LOG%
echo Publishing to the live address...
cd apps\web
call npx --yes wrangler deploy >> %LOG% 2>&1 || goto failed
echo LIVE >> %LOG%
echo Done. Open https://ordo.yassdh544.workers.dev
exit /b 0
:failed
echo FAILED >> %LOG%
type %LOG%
echo Something failed. The message is above.
pause
exit /b 1
