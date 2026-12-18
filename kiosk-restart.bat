@echo off
cd /d "%~dp0"
echo Restarting Voicelab kiosk...
rem Stop whatever listens on the API (4173) and screen (5173) ports, then start again
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":4173 .*LISTENING"') do taskkill /PID %%p /T /F >nul 2>nul
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /R /C:":5173 .*LISTENING"') do taskkill /PID %%p /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq Voicelab API 4173*" /T /F >nul 2>nul
taskkill /FI "WINDOWTITLE eq Voicelab screen 5173*" /T /F >nul 2>nul
timeout /t 2 /nobreak >nul
call "%~dp0kiosk-start.bat"
