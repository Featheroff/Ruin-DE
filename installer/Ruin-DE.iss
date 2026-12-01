; Ruin DE [ Beta ] — установщик для Windows.
;
; Строит официальный Inno Setup 6 (https://jrsoftware.org/isinfo.php; автор — Jordan Russell,
; сопровождение — Martijn Laan / Pyrsys B.V.). Сборка из корня проекта:
;
;     "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\Ruin-DE.iss
;
; На входе — dist-portable\Ruin-DE.exe, то есть сначала нужен `build-app.cmd portable`:
; установщик не собирает приложение, он только упаковывает готовый self-contained exe и
; регистрирует его так, как это делают нормальные программы, — ярлыки в меню «Пуск»,
; запись в списке «Установка и удаление программ», выбор папки и кнопка «Отмена» на любом шаге.
;
; Почему по умолчанию ставимся в папку пользователя, а не в Program Files: оболочка умеет
; сама подменять свой exe при обновлении (app/Updater.cs), и для этого каталог должен быть
; записываемым без прав администратора. Установка «для всех» остаётся доступной —
; PrivilegesRequiredOverridesAllowed=dialog показывает выбор прямо в мастере, просто
; по умолчанию выбран вариант без UAC.
;
; MyAppVersion обязана совпадать со строкой <InformationalVersion> в app/RuinDe.csproj:
; это ещё одно место, где живёт версия, и её сверяет контракт-тест
; test/linux-bridge.test.cjs («версия сборки одинаковая в обоих проектах и на странице»).

#define MyAppName     "Ruin DE"
#define MyProduct     "Ruin DE [ Beta ]"
#define MyAppVersion  "0.2.1 rev Ready"
#define MyAppCore     "0.2.1"
#define MyAppExe      "Ruin-DE.exe"
#define MyAppPublisher "Feather"
#define MyAppURL      "https://github.com/Featheroff/Ruin-DE"
#define MyAppTag      "#Heaven"
#define SourceExe     "..\dist-portable\Ruin-DE.exe"
; id того же приложения, что пишет в «Установка и удаление программ». Менять нельзя:
; по нему Windows понимает, что это обновление, а не вторая программа рядом.
#define MyAppId       "{{0DDBFB6A-7EFC-4B6E-87BE-FE4F5561E187}"

[Setup]
AppId={#MyAppId}
AppName={#MyProduct}
AppVersion={#MyAppVersion}
AppVerName={#MyProduct}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}/issues
AppUpdatesURL={#MyAppURL}/releases
DefaultDirName={autopf}\Ruin-DE
DefaultGroupName=Ruin DE
DisableProgramGroupPage=yes
DisableWelcomePage=no
DisableFinishedPage=no
UninstallDisplayName={#MyProduct} {#MyAppVersion}
UninstallDisplayIcon={app}\{#MyAppExe}
OutputBaseFilename=Setup-Ruin-DE-{#MyAppCore}
OutputDir=.
SetupIconFile=..\app\ruin.ico
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; .NET 10 self-contained и WebView2 не живут ниже Windows 10 1607.
MinVersion=10.0.14393
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ShowLanguageDialog=no
VersionInfoVersion={#MyAppCore}.0
; Windows хранит обе версии как числа x.x.x.x — стадия словом сюда не влезает, она
; живёт в AppVersion (её видно в «Установке и удалении программ»).
VersionInfoProductVersion={#MyAppCore}.0
VersionInfoProductName={#MyProduct}
VersionInfoCompany={#MyAppPublisher}
VersionInfoCopyright=@feather_off · {#MyAppTag}
VersionInfoDescription={#MyProduct} — установка

[Languages]
Name: "ru"; MessagesFile: "compiler:Languages\Russian.isl"

[Messages]
ru.BeveledLabel=Feather · {#MyAppTag}
ru.WelcomeLabel1=Добро пожаловать в установщик {#MyProduct}
ru.WelcomeLabel2=Сейчас программа установится на ваш компьютер.%n%n{#MyAppPublisher} · {#MyAppURL}
ru.FinishedHeadingLabel=Установка {#MyProduct} завершена
ru.FinishedLabel=Программа {#MyProduct} установлена на ваш компьютер.%n%nНажмите «Готово», чтобы выйти из мастера.
ru.MsgVersionNotSupported={#MyProduct} работает только на Windows 10 версии 1607 и новее.%n%nУстановите программу на более свежую Windows.

[Tasks]
; Ярлык на рабочий стол по умолчанию снят: в меню «Пуск» он всё равно есть, а на
; рабочем столе лишняя иконка нужна не всем.
Name: "desktopicon"; Description: "Ярлык на рабочий стол"; GroupDescription: "Дополнительно:"; Flags: unchecked

[Files]
Source: "{#SourceExe}"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"; Comment: "Декомпилятор Java-плагинов для Paper и Spigot"
Name: "{group}\Страница {#MyAppName} в интернете"; Filename: "{#MyAppURL}"; Comment: "Релизы, список изменений и вопросы"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExe}"; Description: "Запустить {#MyAppName}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
; После самообновления рядом с exe остаётся .old — прежняя сборка про запас. При удалении
; программы её держать не за чем.
Type: files; Name: "{app}\*.old"

[Code]
const
  // WebView2 рантайм пишет свою версию в машинную ветку реестра (в обоих разрядах) и, при
  // установке «для себя», в пользовательскую. HKLM64 и HKLM32 читают нужные ветки напрямую,
  // без гадания про WOW6432Node: сам собранный установщик — 32-битный.
  EdgeClient = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';

function HasRuntime(Root: Integer; Key: String): Boolean;
var
  pv: String;
begin
  // «0.0.0.0» — способ Windows сказать «ключа нет» без ошибки чтения.
  Result := RegQueryStringValue(Root, Key, 'pv', pv) and (pv <> '') and (pv <> '0.0.0.0');
end;

function WebView2Installed: Boolean;
begin
  Result := HasRuntime(HKLM64, EdgeClient) or HasRuntime(HKLM32, EdgeClient) or
    HasRuntime(HKCU, EdgeClient);
end;

function InitializeSetup: Boolean;
begin
  Result := True;
  if WebView2Installed then Exit;
  // В тихом режиме окно показывать нельзя: оно остановит установку без человека.
  if WizardSilent then
    Log('WebView2 Runtime не найден в реестре — если при запуске будет ошибка, установите его вручную')
  else
    MsgBox('Ruin DE рисует интерфейс через Microsoft Edge WebView2.' + #13#13 +
      'Компонент не найден в реестре. На Windows 10 и 11 он обычно уже есть вместе с Edge, ' +
      'так что программа, скорее всего, заработает как есть. Если при запуске появится ошибка — ' +
      'скачайте и установите WebView2 Runtime:' + #13#13 +
      'https://developer.microsoft.com/microsoft-edge/webview2/', mbInformation, MB_OK);
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  dir: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    dir := ExpandConstant('{localappdata}\RuinDE');
    if not DirExists(dir) then Exit;
    // Тихое удаление не должно ждать ответа: папка остаётся, об этом говорит лог.
    if UninstallSilent then
    begin
      Log('Настройки Ruin DE не удалены: ' + dir);
      Exit;
    end;
    if MsgBox('Удалить и пользовательские данные Ruin DE?' + #13#13 +
      'В папке лежат темы, настройки окна, загруженная картинка курсора и журнал. ' +
      'Папка: ' + dir + #13#13 +
      'Если оставить, при следующей установке всё вернётся как было.',
      mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
    begin
      DelTree(dir, True, True, True);
      DelTree(ExpandConstant('{appdata}\RuinDE'), True, True, True);
    end;
  end;
end;
