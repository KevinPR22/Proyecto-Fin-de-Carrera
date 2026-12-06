@echo off
setlocal
cd /d "%~dp0"
title Dyno - demostracion local
where node >nul 2>nul
if errorlevel 1 (
 echo Instala Node.js 22.23.4 o superior y vuelve a abrir este archivo.
 pause
 exit /b 1
)
node -e "const [a,b,c]=process.versions.node.split('.').map(Number);process.exit(a>22 || a===22 && (b>23 || b===23 && c>=4)?0:1)"
if errorlevel 1 (
 echo Se requiere Node.js 22.23.4 o superior. Version instalada:
 node --version
 pause
 exit /b 1
)
if not exist .env.development.local (
 echo Falta la configuracion de la base de pruebas: .env.development.local
 pause
 exit /b 1
)
if not exist node_modules\astro\bin\astro.mjs (
 echo Instalando dependencias. Se necesita Internet; espera a que termine...
 call npm.cmd ci
 if errorlevel 1 (
  echo No se pudo completar la instalacion. Revisa tu conexion.
  pause
  exit /b 1
 )
)
echo Abre en tu navegador la direccion Local que aparecera abajo.
echo Puerto preferido: http://localhost:3001
 echo Manten esta ventana abierta. Para detener: Ctrl+C.
call npm.cmd run dev -- --host 127.0.0.1 --port 3001
pause
