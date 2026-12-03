@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 PingSync 桌面透明覆盖层版 ...
call npm.cmd run dev:desktop
pause
