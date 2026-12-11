@echo off
title Lumen
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Node.js er ikke installert.
  echo  Last ned LTS-versjonen fra https://nodejs.org og kjor denne filen igjen.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules\electron\dist" (
  echo.
  echo  Installerer Lumen - forste gang tar dette et par minutter...
  echo.
  call npm install
  if errorlevel 1 (
    echo.
    echo  Installasjonen feilet. Ta et skjermbilde av meldingen over.
    pause
    exit /b 1
  )
)

echo.
echo  Starter Lumen...
call npm start
if errorlevel 1 pause
