@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在打包 Windows 绿色便携版 .exe (输出至 desktop\release\) ...
set ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/
set ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/
call npm.cmd run build:desktop:win
pause
