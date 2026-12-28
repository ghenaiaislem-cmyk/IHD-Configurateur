@echo off
chcp 65001 >nul
title NetForge - Mise a jour et redemarrage
cd /d "%~dp0"

echo ==================================================
echo   [1/4] Arret du serveur actuel (port 3000)...
echo ==================================================
set "FOUND=0"
for /f %%a in ('powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique"') do (
    echo Arret du processus PID %%a...
    taskkill /F /T /PID %%a >nul 2>&1
    set "FOUND=1"
)
if "%FOUND%"=="0" (
    echo Aucun serveur actif sur le port 3000.
) else (
    timeout /t 2 /nobreak >nul
    echo Serveur arrete.
)

echo.
echo ==================================================
echo   [2/4] Mise a jour depuis GitHub (git pull)...
echo ==================================================
if not exist ".git" (
    echo [ERREUR] Ce dossier n'est pas un depot Git clone.
    echo Clone d'abord ton depot avec : git clone ^<URL_GITHUB^>
    pause
    exit /b 1
)

git pull
if errorlevel 1 (
    echo.
    echo [ERREUR] Echec de git pull. Verifie ta connexion ou tes modifications locales.
    pause
    exit /b 1
)

echo.
echo ==================================================
echo   [3/4] Verification des dependances...
echo ==================================================
set "NEED_INSTALL=0"
if not exist "node_modules" set "NEED_INSTALL=1"

git diff --name-only ORIG_HEAD HEAD 2>nul | findstr /i "package.json package-lock.json" >nul
if not errorlevel 1 set "NEED_INSTALL=1"

if "%NEED_INSTALL%"=="1" (
    echo Installation des dependances (npm install --legacy-peer-deps)...
    call npm install --legacy-peer-deps
    if errorlevel 1 (
        echo [ERREUR] Echec de npm install.
        pause
        exit /b 1
    )
) else (
    echo Dependances deja a jour.
)

echo.
echo ==================================================
echo   [4/4] Lancement de l'application...
echo ==================================================
echo Ouvre http://localhost:3000 dans Chrome ou Edge.
echo (Appuie sur Ctrl+C pour arreter le serveur.)
echo.
call npm run dev
pause
