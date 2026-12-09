@echo off
chcp 65001 >nul
title Argos - Vistoria Patrimonial
color 0F
cd /d "%~dp0"
if not exist node_modules (
  echo Instalando dependencias, so na primeira vez...
  call npm install
)
node server.js
echo.
echo O Argos foi encerrado.
pause
