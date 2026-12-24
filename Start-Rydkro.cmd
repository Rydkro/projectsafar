@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0local\windows\start.ps1"
if errorlevel 1 pause
