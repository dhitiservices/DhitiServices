@echo off
rem Drop a backup file (.enc) on this file. It opens the backup, restores it into a throwaway database and compares.
if "%~1"=="" echo Drop a backup file, ending in .enc, on this file. & pause & exit /b 1
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0owner-backup.ps1" -Check "%~1"
echo.
pause
