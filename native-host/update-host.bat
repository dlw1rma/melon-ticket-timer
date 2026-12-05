@echo off
rem Chrome native messaging host launcher. Finishes on one line (see update.bat).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update-host.ps1" & exit /b
