@echo off
rem Runs the ORDO sales website and its admin dashboard on this PC with demo data only.
title ORDO website - keep this window open
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js was not found on this PC. > start-website.log & type start-website.log & pause & exit /b 1)
node apps\site\scripts\local.mjs
pause
