@echo off
rem MIT Office Tasks - back up the database to the backups folder (keeps the last 30 days).
rem Needs server\backup.cnf with the MySQL user and password (see HANDOVER.md, step 9).
rem Schedule it daily in Task Scheduler. Copy the backups folder off this PC regularly.
setlocal
set "HERE=%~dp0"
set "CNF=%HERE%server\backup.cnf"
set "DUMP=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqldump.exe"
if not exist "%CNF%" ( echo server\backup.cnf is missing - see HANDOVER.md step 9. & exit /b 1 )
if not exist "%DUMP%" ( echo mysqldump not found at "%DUMP%" - edit this file with the right path. & exit /b 1 )
if not exist "%HERE%backups" mkdir "%HERE%backups"
for /f %%d in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HHmm"') do set "STAMP=%%d"
set "FILE=%HERE%backups\ticketing-%STAMP%.sql"
"%DUMP%" --defaults-extra-file="%CNF%" --single-transaction --routines --databases ticketing --result-file="%FILE%"
if errorlevel 1 ( echo Backup FAILED. & if exist "%FILE%" del "%FILE%" & exit /b 1 )
forfiles /p "%HERE%backups" /m ticketing-*.sql /d -30 /c "cmd /c del @path" 2>nul
echo Backup saved: %FILE%
exit /b 0
