@echo off
title Meezan Hardware and Paint Store POS
cd /d "%~dp0"

if exist data\MOVED.txt (
  echo Aap ka data naye software mein ja chuka hai. Desktop par "Meezan POS" ka icon kholein.
  echo Ye purana folder sirf hifazat ke liye hai.
  pause
  exit /b 0
)

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js nahi mila. Pehle https://nodejs.org se Node.js install karein.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Pehli dafa: packages install ho rahe hain...
  call npm ci --no-audit --no-fund
  if errorlevel 1 goto failed
)

if not exist .next\BUILD_ID (
  echo App tayyar ho rahi hai ^(build^)...
  call npm run build
  if errorlevel 1 goto failed
)

echo.
echo App chal rahi hai. Browser khud khul jayega: http://localhost:3000
echo Band karne ke liye yeh window band kar dein.
echo.
start "" cmd /c "timeout /t 4 /nobreak >nul & start http://localhost:3000"
call npm start
goto end

:failed
echo.
echo Koi masla aa gaya. Upar wali lines ki photo bhej dein.
pause
:end
