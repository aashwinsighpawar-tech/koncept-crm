@echo off
title Koncept Philosophy CRM
cd /d "%~dp0"
start "" cmd /c "timeout /t 2 /nobreak >nul & start "" http://localhost:3000/crm"
powershell -NoExit -ExecutionPolicy Bypass -File "%~dp0start-crm.ps1"
