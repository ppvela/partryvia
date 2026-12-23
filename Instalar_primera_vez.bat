@echo off
chcp 65001 >nul
title Instalar Partryvia - primera vez
cd /d "%~dp0"
echo ============================================
echo   PARTRYVIA - Instalacion de primera vez
echo ============================================
echo.
echo Esto instala todo lo necesario para jugar.
echo Solo hay que hacerlo UNA vez. Ten paciencia,
echo puede tardar unos minutos.
echo.
pause

where node >nul 2>nul
if %errorlevel%==0 goto node_ok

echo.
echo [1 de 3] Instalando Node.js (el motor del juego)...
where winget >nul 2>nul
if %errorlevel%==0 (
  winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
) else (
  echo No se encontro winget. Se abrira la pagina de Node.js:
  echo descarga la version LTS, instalala con Siguiente, Siguiente
  echo y luego vuelve a ejecutar este archivo.
  start https://nodejs.org/es/download
  pause
  exit /b
)
set "PATH=%PATH%;%ProgramFiles%\nodejs\"
where node >nul 2>nul
if not %errorlevel%==0 (
  echo.
  echo Node.js se instalo pero esta ventana aun no lo ve.
  echo Cierra esta ventana y vuelve a ejecutar
  echo Instalar_primera_vez.bat para terminar.
  pause
  exit /b
)

:node_ok
echo.
echo [2 de 3] Node.js listo:
node --version
echo.
echo [3 de 3] Instalando las piezas del juego...
call npm install --omit=dev
if not %errorlevel%==0 (
  echo.
  echo Algo salio mal instalando. Revisa tu conexion
  echo a internet y vuelve a ejecutar este archivo.
  pause
  exit /b
)

echo.
echo Creando accesos directos con icono...
powershell -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell); $d=[Environment]::GetFolderPath('Desktop'); foreach($n in @('Instalar_primera_vez','iniciar')){ $l=$s.CreateShortcut(\"$d\$n.lnk\"); $l.TargetPath=\"%~dp0$n.bat\"; $l.WorkingDirectory=\"%~dp0\"; $l.IconLocation=\"%~dp0$n.ico\"; $l.Save() }"

echo.
echo ============================================
echo   LISTO. Ya puedes jugar.
echo   De ahora en adelante solo usa iniciar.bat
echo   (o su acceso directo en el Escritorio).
echo ============================================
echo.
pause
