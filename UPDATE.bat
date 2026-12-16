@echo off
title Meezan Hardware and Paint Store POS - Update
cd /d "%~dp0"

rem npm can rewrite package-lock.json on this PC; that file must always match the
rem downloaded version, so local changes to it are thrown away before the download.
git checkout -- package-lock.json >nul 2>nul

echo Naya version download ho raha hai...
git pull --ff-only
if errorlevel 1 goto failed

rem npm ci installs exactly what package-lock.json says and never changes that file.
echo Packages update ho rahe hain...
call npm ci --no-audit --no-fund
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
