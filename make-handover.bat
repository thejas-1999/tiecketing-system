@echo off
rem MIT Office Tasks - make a clean zip to hand over to a client.
rem Leaves out: passwords (.env, backup.cnf), installed packages, builds, backups.
setlocal
set "SRC=%~dp0"
set "OUT=%~dp0..\MIT-Office-Tasks-handover"
set "STAGE=%OUT%\MIT-Office-Tasks"
if exist "%STAGE%" rmdir /s /q "%STAGE%"
mkdir "%STAGE%"
robocopy "%SRC%." "%STAGE%" /E /NFL /NDL /NJH /NJS /NP /XD node_modules dist backups .vite coverage /XF .env backup.cnf *.log make-handover.bat >nul
if errorlevel 8 goto :error
powershell -NoProfile -Command "Compress-Archive -Path %STAGE% -DestinationPath %OUT%\MIT-Office-Tasks.zip -Force" || goto :error
rmdir /s /q "%STAGE%"
echo.
echo Done: %OUT%\MIT-Office-Tasks.zip
echo Give this zip + HANDOVER.md to the client. No passwords are inside.
pause
exit /b 0
:error
echo Something went wrong above.
pause
exit /b 1
