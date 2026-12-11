@echo off
setlocal
cd /d "%~dp0"
title Recuperar acessos do HUB Pioneiro
where python.exe >nul 2>nul
if not errorlevel 1 (
    python.exe instalar_windows.py --recover
    goto finished
)
where py.exe >nul 2>nul
if not errorlevel 1 (
    py.exe -3 instalar_windows.py --recover
    goto finished
)
echo Python nao encontrado neste Windows. Nenhuma alteracao foi feita.
:finished
echo.
pause
endlocal
