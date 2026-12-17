@echo off
cd /d "%~dp0"
if not defined INK_HOST set /p "INK_HOST=Computer LAN IPv4: "
if not defined INK_DEVICE set /p "INK_DEVICE=Kobo LAN IPv4: "
node -e "const {isIPv4}=require('node:net'); if(!isIPv4(process.env.INK_HOST)||!isIPv4(process.env.INK_DEVICE)||process.env.INK_HOST==='0.0.0.0')throw Error('Invalid IPv4 address');require('./server')"
pause
