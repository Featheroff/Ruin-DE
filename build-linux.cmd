@echo off
rem ============================================================
rem  Сборка Ruin DE для Linux (app-linux, Photino + WebKitGTK)
rem
rem  build-linux.cmd          папка dist-linux + архив dist-linux\Ruin-DE-linux-x64.tar.gz
rem  build-linux.cmd check    только dotnet build, без publish и архива
rem
rem  Оболочку Windows этот скрипт не трогает: у неё свой build-app.cmd и свой dist\.
rem  Собираем self-contained: человеку на Ubuntu не нужен .NET, но нужен webkit2gtk-4.1
rem  (скрипт напоминает списком библиотек в конце).
rem ============================================================
setlocal
cd /d "%~dp0"
set RT=linux-x64
set OUT=dist-linux
set ARCHIVE=%OUT%\Ruin-DE-linux-x64.tar.gz

echo [1/4] страница: node build.js
node build.js || goto :fail

if /i "%1"=="check" (
  echo [2/2] dotnet build %RT%
  dotnet build app-linux\RuinDe.Linux.csproj -c Release || goto :fail
  echo готово: проверка компиляции, бинарь не собран
  goto :eof
)

echo [2/4] dotnet publish self-contained %RT%
dotnet publish app-linux\RuinDe.Linux.csproj -c Release -r %RT% --self-contained true -o %OUT% || goto :fail

rem без нативной библиотеки Photino окно не откроется — на Windows-машине это молчаливая дырка
if not exist %OUT%\Photino.Native.so (
  echo в %OUT% нет Photino.Native.so: Photino.Native не положил натив для %RT%
  echo проверьте, что пакет есть в NuGet-кэше: dotnet nuget locals all --list
  goto :fail
)
if not exist %OUT%\Ruin-DE (
  echo в %OUT% нет запускаемого файла Ruin-DE
  goto :fail
)
del /q %OUT%\*.xml 2>nul

echo [3/4] архив: %ARCHIVE%
rem пишем в %TEMP% и переносим: tar не должен читать сам себя, иначе «file changed as we read it»
set TMPARCH=%TEMP%\Ruin-DE-linux-x64.tar.gz
if exist "%TMPARCH%" del /q "%TMPARCH%"
if exist %ARCHIVE% del /q %ARCHIVE%
rem берём bsdtar из System32: git-овский GNU tar спотыкается о «C:\» — ему видится удалённый хост
set TAR=%SystemRoot%\System32\tar.exe
if not exist "%TAR%" set TAR=tar
"%TAR%" -czf "%TMPARCH%" -C %OUT% . || goto :fail
move /y "%TMPARCH%" "%ARCHIVE%" >nul || goto :fail

echo [4/4] готово
for %%F in (%ARCHIVE%) do echo   архив: %%~fF  (%%~zF байт)
echo   папка: %~dp0%OUT%
echo.
echo на машине человека:
echo   tar -xzf Ruin-DE-linux-x64.tar.gz -C ruin-de ^&^& cd ruin-de
echo   chmod +x ./Ruin-DE ^&^& ./Ruin-DE --selftest --out /tmp/ruin-de-selftest.json
echo нужен webkit2gtk-4.1 и libnotify: Ubuntu sudo apt install -y libwebkit2gtk-4.1-0 libnotify4
echo                             Fedora webkit2gtk4.1 libnotify, Arch webkit2gtk-4.1 libnotify
goto :eof

:fail
echo.
echo сборка упала, код %ERRORLEVEL%
exit /b 1
