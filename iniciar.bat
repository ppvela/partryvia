@echo off
chcp 65001 >nul
title Partryvia
cd /d "%~dp0"
where node >nul 2>nul
if not %errorlevel%==0 (
  echo Todavia falta instalar. Ejecuta primero
  echo Instalar_primera_vez.bat y luego vuelve aqui.
  pause
  exit /b
)
if not exist node_modules (
  echo Falta terminar la instalacion. Ejecuta primero
  echo Instalar_primera_vez.bat y luego vuelve aqui.
  pause
  exit /b
)
echo ============================================
echo   PARTRYVIA esta arrancando...
echo.
echo   Se abrira el navegador con el juego, ya con
echo   la direccion correcta para el codigo QR.
echo.
echo   IMPORTANTE: esta computadora y todos los
echo   telefonos deben estar conectados a la
echo   MISMA red Wi-Fi. Los demas entran escaneando
echo   el codigo QR con su telefono.
echo.
echo   NO cierres esta ventana mientras juegan.
echo   Para terminar: cierra esta ventana.
echo ============================================
echo.
set ABRIR_NAVEGADOR=1
node server.js
pause
