@echo off
setlocal
cd /d "%~dp0"
if not defined INK_DEVICE set /p "INK_DEVICE=Kobo LAN IPv4: "
set "INK_STUDIO=1"
set "INK_HOST=127.0.0.1"
set "PORT=8790"
set "INK_OPEN=1"
node server.js
pause
