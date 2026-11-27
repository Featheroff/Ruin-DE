@echo off
rem ============================================================
rem  Сборка Ruin-DE.exe — приложение-оболочка поверх Ruin-DE.html
rem
rem  build-app.cmd            обычный exe под текущую машину (~1,6 МБ, нужен .NET Desktop Runtime 10)
rem  build-app.cmd portable   self-contained (~70 МБ), можно кидать людям без .NET
rem  build-app.cmd test       собрать и сразу прогнать самопроверку на своём jar
rem ============================================================
setlocal
cd /d "%~dp0"

echo [1/3] страница: node build.js
node build.js || goto :fail

rem занятой exe блокирует запись в dist — dotnet тогда валится невнятным MSB4018
tasklist /FI "IMAGENAME eq Ruin-DE.exe" /NH 2>nul | findstr /i /c:"Ruin-DE.exe" >nul && (
  echo закройте запущенный Ruin-DE.exe: он держит dist\Ruin-DE.exe и не даёт его перезаписать
  echo можно так: taskkill /IM Ruin-DE.exe
  goto :fail
)

if /i "%1"=="portable" (
  echo [2/3] dotnet publish self-contained win-x64
  dotnet publish app\RuinDe.csproj -c Release -r win-x64 --self-contained true ^
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true ^
    -p:EnableCompressionInSingleFile=true -o dist-portable || goto :fail
  del /q dist-portable\*.xml 2>nul
  echo [3/3] готово: %~dp0dist-portable\Ruin-DE.exe
) else (
  echo [2/3] dotnet publish framework-dependent win-x64
  dotnet publish app\RuinDe.csproj -c Release -r win-x64 --self-contained false ^
    -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true ^
    -o dist || goto :fail
  del /q dist\*.xml 2>nul
  echo [3/3] готово: %~dp0dist\Ruin-DE.exe
)

if /i "%1"=="test" (
  echo.
  echo самопроверка:
  dist\Ruin-DE.exe --selftest
  type "%TEMP%\ruin-de-selftest.json"
)

goto :eof

:fail
echo.
echo сборка упала, код %ERRORLEVEL%
exit /b 1
