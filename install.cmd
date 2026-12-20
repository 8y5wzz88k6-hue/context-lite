@echo off
setlocal
node "%~dp0install.mjs" %*
set "RESULT=%ERRORLEVEL%"
if "%~1"=="" pause
exit /b %RESULT%
