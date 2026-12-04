@echo off
rem Full copy of the live data (photos included) into private\backups. Keep it private.
cd /d "%~dp0"
node tools\backup-data.mjs %*
pause
