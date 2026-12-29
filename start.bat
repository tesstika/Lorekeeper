@echo off
cd /d "%~dp0"
if not exist node_modules (call npm ci || goto fail)
call npm run build || goto fail
call npm run build:server || goto fail
call npm start -- --open
:fail
if errorlevel 1 pause
