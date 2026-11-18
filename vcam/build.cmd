@echo off
rem Compile la DLL Connector Camera et vcamctl (Release, x64).
setlocal
set VSDEV=
for /f "usebackq delims=" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath`) do set VSDEV=%%i
if "%VSDEV%"=="" ( echo Visual Studio Build Tools introuvable & exit /b 1 )
call "%VSDEV%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cd /d "%~dp0"
cmake -S . -B build -G "NMake Makefiles" -DCMAKE_BUILD_TYPE=Release || exit /b 1
cmake --build build || exit /b 1
echo.
echo OK : %~dp0build\bin\ConnectorVCam.dll et vcamctl.exe
