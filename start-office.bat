@echo off
rem MIT Office Tasks - start the server (website + API on port 5000).
rem A project at myG Institute of Technology (MIT).
title MIT Office Tasks server
cd /d "%~dp0server"
if not exist ".env" (
  echo server\.env is missing. Copy server\.env.example to server\.env and fill it in first.
  pause
  exit /b 1
)
if not exist "..\client\dist\index.html" (
  echo The website is not built yet. Run update-office.bat first.
  pause
  exit /b 1
)
set NODE_ENV=production
echo Starting MIT Office Tasks... keep this window open. Close it to stop the server.
node src\server.js
echo.
echo The server stopped. See the messages above.
pause
