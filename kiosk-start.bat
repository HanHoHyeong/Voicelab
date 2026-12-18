@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo [!] Node.js not found. Install LTS 22+ from https://nodejs.org and run again. & pause & exit /b 1)
node -e "process.exit(+process.versions.node.split(\".\")[0]>=22?0:1)" || (echo [!] Node 22 or newer is required for the kiosk DB. & node -v & pause & exit /b 1)
if not exist "sing\node_modules" (echo Installing packages, first run only... & pushd sing & call npm install & popd)
start "Voicelab API 4173" cmd /k node server.mjs
start "Voicelab screen 5173" cmd /k "cd sing && npm run dev -- --host --port 5173 --strictPort"
timeout /t 8 /nobreak >nul
start "" "http://localhost:5173/#/kiosk"
