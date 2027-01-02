@echo off
rem Starts owner-backup.ps1 once. The rule about scripts on this computer is not changed.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0owner-backup.ps1" %*
echo.
pause
