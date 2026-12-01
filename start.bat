@echo off
REM Double-click launcher for the Dice Lab Dashboard (Windows).
REM Runs start.ps1 with execution policy bypass; extra args are forwarded,
REM e.g.  start.bat -Sim   or   start.bat -NoOpen
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start.ps1" %*
if errorlevel 1 (
  echo.
  echo Dashboard stopped with an error. Press any key to close.
  pause >nul
)
