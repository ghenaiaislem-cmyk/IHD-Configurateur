@echo off
title NetForge - Mise a jour et redemarrage
cd /d "%~dp0"

echo ==================================================
echo   [1/4] Arret du serveur actuel (port 3000)...
echo ==================================================
powershell -NoProfile -Command "$pids = Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique; if ($pids) { foreach ($p in $pids) { Write-Host ('Arret du PID ' + $p); Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } } else { Write-Host 'Aucun serveur actif sur le port 3000.' }"
timeout /t 2 /nobreak >nul

echo.
echo ==================================================
echo   [2/4] Mise a jour depuis GitHub (git pull)...
echo ==================================================
if not exist ".git" (
    echo [ERREUR] Ce dossier n'est pas un depot Git clone (.git introuvable).
    echo Clone ton depot avec : git clone URL_DE_TON_DEPOT_GITHUB
    echo.
    pause
    exit /b 1
)

git pull
if errorlevel 1 (
    echo.
    echo [ERREUR] Echec de git pull. Verifie ta connexion ou tes modifications locales.
    echo.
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
        echo.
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
echo.
pause
