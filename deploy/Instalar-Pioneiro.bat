@echo off
setlocal
cd /d "%~dp0"
title Instalar HUB Pioneiro no Debian
where python.exe >nul 2>nul
if not errorlevel 1 (
    python.exe instalar_windows.py
    goto finished
)
where py.exe >nul 2>nul
if not errorlevel 1 (
    py.exe -3 instalar_windows.py
    goto finished
)
echo Python nao encontrado neste Windows. A instalacao nao foi iniciada.
:finished
echo.
pause
endlocal
