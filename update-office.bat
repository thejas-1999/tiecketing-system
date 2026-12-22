@echo off
rem MIT Office Tasks - install / update: packages, database tables, website build.
rem Run it the first time and after every code update (stop the server first).
title MIT Office Tasks - update
cd /d "%~dp0server"
echo [1/4] Installing server packages...
call npm install || goto :error
echo [2/4] Updating the database tables...
call npx prisma migrate deploy || goto :error
echo [3/4] Preparing the database client...
call npx prisma generate || goto :error
echo [4/4] Building the website...
call npm run build:client || goto :error
echo.
echo Done. Now run start-office.bat
pause
exit /b 0
:error
echo.
echo Something went wrong above. If it says EPERM, close the running server window and try again.
pause
exit /b 1
