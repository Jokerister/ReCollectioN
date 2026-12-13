@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 goto :missing_node
if not defined RECOLLECTION_BASE set /p "RECOLLECTION_BASE=Paste the path to the extracted base game folder: "
node.exe browser-launch.cjs %*
if errorlevel 1 pause
exit /b
:missing_node
echo Node.js is required. Install it from https://nodejs.org/ and try again.
pause
exit /b 1
