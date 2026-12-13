@echo off
title Qasim Hardware POS - Update
cd /d "%~dp0"

echo Naya version download ho raha hai...
git pull
if errorlevel 1 goto failed

echo Packages update ho rahe hain...
call npm install
if errorlevel 1 goto failed

echo App tayyar ho rahi hai ^(build^)...
call npm run build
if errorlevel 1 goto failed

echo.
echo Update mukammal. App start ho rahi hai...
call "%~dp0START.bat"
goto end

:failed
echo.
echo Update mein masla aa gaya. Upar wali lines ki photo bhej dein.
pause
:end
