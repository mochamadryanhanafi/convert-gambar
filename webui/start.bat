@echo off
title WebP Studio
cd /d "%~dp0"
where bun >nul 2>nul
if %errorlevel%==0 (
  bun server.js
  goto end
)
where node >nul 2>nul
if %errorlevel%==0 (
  node server.js
  goto end
)
echo Bun atau Node.js tidak ditemukan. Install salah satunya terlebih dahulu.
:end
pause
