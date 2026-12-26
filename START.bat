@echo off
cd /d "%~dp0"
if exist runtime\electron.exe goto run
echo Downloading, please wait...
if not exist runtime mkdir runtime
curl.exe -L --fail -o electron.zip https://github.com/electron/electron/releases/download/v34.5.8/electron-v34.5.8-win32-x64.zip
if errorlevel 1 goto fail
echo Unpacking, please wait...
tar.exe -xf electron.zip -C runtime
if errorlevel 1 goto fail
del electron.zip
:run
start "" "%~dp0runtime\electron.exe" "%~dp0."
exit /b
:fail
rmdir /s /q runtime
echo ERROR. Take a photo of this window.
pause
