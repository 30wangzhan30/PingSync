@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 PingSync 网页版 (http://localhost:5173) ...
start "" http://localhost:5173
call npm.cmd run dev:web
pause
