@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0launcher.ps1" %*
set "resultCode=%ERRORLEVEL%"
echo.
if "%resultCode%"=="0" (
    echo [OK] Completed. Exit code: 0
) else (
    echo [ERROR] Failed. Exit code: %resultCode%
)
pause
exit /b %resultCode%
