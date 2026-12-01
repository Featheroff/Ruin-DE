; Ruin DE [ Beta ] — установщик для Windows.
;
; Строит официальный Inno Setup 6 (https://jrsoftware.org/isinfo.php; автор — Jordan Russell,
; сопровождение — Martijn Laan / Pyrsys B.V.). Сборка из корня проекта:
;
;     powershell -NoProfile -ExecutionPolicy Bypass -File installer\make-art.ps1
;     "C:\Program Files (x86)\Inno Setup 6\ISCC.exe" installer\Ruin-DE.iss
;
; На входе — dist-portable\Ruin-DE.exe, то есть сначала нужен `build-app.cmd portable`:
; установщик не собирает приложение, он только упаковывает готовый self-contained exe и
; регистрирует его так, как это делают нормальные программы, — ярлыки в меню «Пуск»,
; запись в списке «Установка и удаление программ», выбор папки и кнопка «Отмена» на любом шаге.
;
; Оформление — своё, а не дефолтное: картинки мастера рисует make-art.ps1 из фирменного
; icon-256.png (wizard-side.png держит пропорцию 164:314, wizard-badge.png квадратный —
; размеры требует официальная справка Inno, раздел WizardImageFile / WizardSmallImageFile),
; стиль окон modern+windows11 (скруглённые контролы), а вместо двух типовых страниц мастер
; показывает свои: «Что нового» и «Что будет установлено». Никакого [Colors] в Inno 6.7 нет —
; цвет акцента задаётся только на наших страницах, через StrToColor.
;
; Почему по умолчанию ставимся в папку пользователя, а не в Program Files: оболочка умеет
; сама подменять свой exe при обновлении (app/Updater.cs), и для этого каталог должен быть
; записываемым без прав администратора. Установка «для всех» остаётся доступной через
; /ALLUSERS, но в мастере выбора нет: PrivilegesRequiredOverridesAllowed=dialog показывает
; системное окно «для всех / только для меня» ДО первого страницы мастера (проверено живьём:
; пока оно открыто, окна TWizardForm нет вообще), а случайный ответ «для всех» уводит в UAC и
; в Program Files, где самообновление уже не сможет подменить файл.
; Формулировка «dialog» официально означает именно отдельное подавляемое окно — см. справку
; Inno Setup, [Setup]: PrivilegesRequiredOverridesAllowed и [Setup]: PrivilegesRequired.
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
; --- оформление: свой облик поверх стандартного мастера -------------------------------
; windows11 — встроенный в Inno 6.7 светлый стиль со скруглёнными контролами (авторы —
; Jordan Russell / Martijn Laan, список значений у WizardStyle в ISetup.chm).
WizardStyle=modern light windows11 hidebevels
WizardImageFile=media\wizard-side.png
WizardSmallImageFile=media\wizard-badge.png
WizardSizePercent=125
; WizardResizable в Inno 6.6.0 объявлена устаревшей и игнорируется (официальная справка,
; [Setup]: WizardResizable — «Obsolete in 6.6.0»): мастер теперь масштабируется сам.
; На страницах «Готово» и в списке программ мастер обязан показывать тот же выбор, что и
; в самом начале, иначе человек не поймёт, куда лег файл.
AlwaysShowDirOnReadyPage=yes
AlwaysShowComponentsList=no
; Если Ruin-DE.exe запущен, Inno сам предложит закрыть его перед подменой файла.
CloseApplications=yes
RestartApplications=no
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
; .NET 10 self-contained и WebView2 не живут ниже Windows 10 1607.
MinVersion=10.0.14393
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=commandline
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

[LangOptions]
; 9 pt вместо типовых 8: в русском тексте длиннее слова, и на 125% мастере строки
; «Что будет установлено» читаются без напряжения. Шрифт — системный Segoe UI.
DialogFontName=Segoe UI
DialogFontSize=9

[Messages]
ru.BeveledLabel=Feather · {#MyAppTag}
ru.WelcomeLabel1=Установка {#MyProduct}
ru.WelcomeLabel2=Мастер поставит {#MyAppVersion} в папку твоего пользователя — права администратора не нужны, и встроенное самообновление сможет подменить свой файл.%n%nДальше будет две страницы своими словами: что появилось в этой версии и что именно установится.
ru.FinishedHeadingLabel=Установка {#MyProduct} завершена
ru.FinishedLabel={#MyAppVersion} лежит на диске и готова к запуску.%n%nЯрлык — в меню «Пуск», если не снимал галочку. Данные программы (темы, настройки окна, картинка курсора, журнал) живут в %LOCALAPPDATA%\RuinDE и при обновлении не трогаются.
ru.WindowsVersionNotSupported={#MyProduct} работает только на Windows 10 версии 1607 и новее.%n%nУстановите программу на более свежую Windows.
ru.InstallingLabel=Сейчас мастер скопирует один файл — Ruin-DE.exe, ~50 МБ.%n%nНикаких служб, планировщиков и автозапуска: программа стартует только когда ты сам её откроешь.
ru.ReadyLabel2a=Проверь страницу «Что будет установлено», если что-то не так — жми «Назад». Кнопка «Установить» ничего не трогает, кроме выбранной папки и ярлыков.
ru.ClickFinish=Нажмите «Завершить», чтобы выйти из мастера.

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

  // Строки страницы «Что будет установлено». Подпись слева, значение справа.
  RowCount = 7;

var
  NewsPage: TOutputMsgMemoWizardPage;
  SumPage: TWizardPage;
  SumCard: TPanel;
  SumCap: array[0..6] of TNewStaticText;
  SumVal: array[0..6] of TNewStaticText;
  SumFoot: TNewStaticText;

function HasRuntime(Root: Integer; Key: String; var Version: String): Boolean;
var
  pv: String;
begin
  // «0.0.0.0» — способ Windows сказать «ключа нет» без ошибки чтения.
  Result := RegQueryStringValue(Root, Key, 'pv', pv) and (pv <> '') and (pv <> '0.0.0.0');
  if Result and (Version = '') then Version := pv;
end;

function WebView2Version: String;
var
  pv: String;
begin
  pv := '';
  HasRuntime(HKLM64, EdgeClient, pv);
  HasRuntime(HKLM32, EdgeClient, pv);
  HasRuntime(HKCU, EdgeClient, pv);
  Result := pv;
end;

function WebView2Installed: Boolean;
begin
  Result := WebView2Version <> '';
end;

function NewsBody: String;
var
  lines: array[0..8] of String;
  i: Integer;
begin
  lines[0] := 'Установщик. Ты его держишь: выбор папки, ярлык, запись в списке программ,';
  lines[1] := '   отмена на любом шаге и удаление, которое спрашивает про твои настройки.';
  lines[2] := 'Качество: 68 правил в девяти категориях, кольцо с итогом, радар, три профиля';
  lines[3] := '   счёта, сравнение нескольких jar сразу и история разборов этой сессии.';
  lines[4] := 'Аудит: паспорт плагина — sha256, автор, версии, зависимости и признаки опасного';
  lines[5] := '   кода с классом и методом; отдельный экран сравнивает два jar по байткоду.';
  lines[6] := 'Градиент: до восьми опорных цветов и 91 готовый шаблон из галереи RGBirdflop.';
  lines[7] := 'Помощник (F1), свой курсор, честный канал обновлений с историей релизов,';
  lines[8] := '   откатом на прежнюю сборку и докачкой по Range. Вёрстка дока больше не наезжает.';
  Result := '';
  for i := 0 to High(lines) do
  begin
    if i > 0 then Result := Result + #13#10;
    Result := Result + lines[i];
  end;
end;

procedure MakeRow(Page: TWizardPage; Index: Integer; Cap: String);
begin
  SumCap[Index] := TNewStaticText.Create(Page);
  SumCap[Index].Parent := SumCard;
  SumCap[Index].Caption := Cap;
  SumCap[Index].Font.Color := StrToColor('#6B7280');
  SumCap[Index].Font.Name := 'Segoe UI';
  SumCap[Index].Font.Size := 9;
  SumCap[Index].Left := ScaleX(10);
  SumCap[Index].Top := ScaleY(14 + Index * 27);

  SumVal[Index] := TNewStaticText.Create(Page);
  SumVal[Index].Parent := SumCard;
  SumVal[Index].Caption := '...';
  SumVal[Index].Font.Color := StrToColor('#1B1F2A');
  SumVal[Index].Font.Name := 'Segoe UI';
  SumVal[Index].Font.Size := 9;
  SumVal[Index].Top := ScaleY(14 + Index * 27);
  // Столбец значений: ширину задаём явно и включаем перенос. Без этого AutoSize растит
  // подпись за правый край панели, и TNewStaticText обрезает текст молча — живой прогон
  // на этой странице потерял конец строки «…журнал» и конец сноски под карточкой.
  SumVal[Index].Left := ScaleX(112);
  SumVal[Index].AutoSize := False;
  SumVal[Index].WordWrap := True;
  SumVal[Index].Width := SumCard.Width - ScaleX(122);
  SumVal[Index].Height := ScaleY(28);
end;

procedure InitializeWizard;
var
  i: Integer;
  caps: array[0..6] of String;
begin
  // --- страница «Что нового»: свой текст вместо дефолтной «Информации» --------------
  // Последний параметр CreateOutputMsgMemoPage в официальной справке объявлен как
  // AnsiString (см. ISetup.chm, Pascal Scripting: CreateOutputMsgMemoPage), а Pascal Script
  // конвертирует в него Unicode по системной ANSI-странице — на этой машине кириллица в
  // ней не живёт, и живой прогон нарисовал вместо текста строки вопросительных знаков.
  // Поэтому страницу создаём с пустым сообщением, а текст кладём в Unicode-свойство
  // RichEditViewer.Lines.Text (обёртка TRichEditViewer = class(TMemo), см. Support Classes).
  NewsPage := CreateOutputMsgMemoPage(wpWelcome,
    'Что нового в {#MyAppVersion}',
    'Коротко: что появилось в этой сборке. Подробности — в README релиза.',
    'Мастер ничего не отправляет в сеть и не ставит служб. Дальше спросит папку и ярлыки.',
    '');
  NewsPage.RichEditViewer.Lines.Text := NewsBody;
  // У memo-страницы шрифт не наследует [LangOptions] так, как это делают статик-тексты,
  // поэтому задаём его прямо: тот же Segoe UI 9, что и в заголовках страниц.
  NewsPage.RichEditViewer.Font.Name := 'Segoe UI';
  NewsPage.RichEditViewer.Font.Size := 9;
  NewsPage.RichEditViewer.Font.Color := StrToColor('#1B1F2A');
  NewsPage.RichEditViewer.WordWrap := True;

  // --- страница «Что будет установлено»: карточка с фактами о текущем выборе ---------
  SumPage := CreateCustomPage(wpSelectTasks,
    'Что будет установлено',
    'Список собирается из того, что ты выбрал в мастере — тут только факты.');

  SumCard := TPanel.Create(SumPage);
  SumCard.Parent := SumPage.Surface;
  SumCard.Left := ScaleX(4);
  SumCard.Top := ScaleY(4);
  SumCard.Width := SumPage.SurfaceWidth - ScaleX(8);
  SumCard.Height := SumPage.SurfaceHeight - ScaleY(64);
  SumCard.BevelOuter := bvNone;
  SumCard.Caption := '';

  // Цветную «карточку» и фиолетовую полоску здесь пришлось убрать, и вот почему:
  // WizardStyle=windows11 включает VCL-стили, а стилизованный TPanel рисует свой фон
  // кистью стиля и его Color игнорирует. Пиксельный прогон снимка мастера (1057x806) по
  // всей площади панели дал ровно #F3F3F3 — фон страницы, то есть цвет не применился.
  // Оставлять в скрипте декор, которого человек не увидит, честнее не делать: фирменный
  // цвет в мастере держат wizard-side.png и wizard-badge.png, их рисует make-art.ps1.
  // TNewStaticText.Font.Color при этом работает — его видно по серым подписям столбца.

  caps[0] := 'Версия';
  caps[1] := 'Файл';
  caps[2] := 'Папка';
  caps[3] := 'Ярлыки';
  caps[4] := 'Свободно на диске';
  caps[5] := 'WebView2';
  caps[6] := 'Твои данные';

  for i := 0 to RowCount - 1 do
    MakeRow(SumPage, i, caps[i]);

  SumFoot := TNewStaticText.Create(SumPage);
  SumFoot.Parent := SumPage.Surface;
  SumFoot.Left := ScaleX(6);
  SumFoot.Top := SumCard.Top + SumCard.Height + ScaleY(12);
  SumFoot.AutoSize := False;
  SumFoot.WordWrap := True;
  SumFoot.Width := SumPage.SurfaceWidth - ScaleX(12);
  SumFoot.Height := ScaleY(30);
  // Одна строка, влезает целиком: живой снимок показал, что более длинная формулировка
  // уводила «их.» на вторую строку и оставляла сироту под карточкой.
  SumFoot.Caption := 'Программа и ярлыки удаляются; темы, настройки и журнал остаются — мастер спросит про них.';
  SumFoot.Font.Color := StrToColor('#6B7280');
  SumFoot.Font.Name := 'Segoe UI';
  SumFoot.Font.Size := 9;
end;

// Официальная справка по GetSpaceOnDisk64: «Path specifies a directory on the drive or UNC
// share to check; it can be either the root (e.g. C:\) or an existing subdirectory». Папка,
// которую выбрал человек, на этой странице часто ещё не существует — живой прогон на машине
// дал именно False и строку «не удалось померить». Поэтому мерим корень диска-цели.
function FreeSpaceOnTarget(var Free: Int64; var Total: Int64): Boolean;
var
  probe, drive: String;
begin
  probe := WizardForm.DirEdit.Text;
  drive := ExtractFileDrive(probe);
  if drive <> '' then
  begin
    // для «C:\...» берём корень «C:\», для UNC «\\server\share» оставляем как есть
    if drive[1] <> '\' then probe := drive + '\';
  end;
  Result := GetSpaceOnDisk64(probe, Free, Total);
end;

procedure FillSummary;
var
  free, total: Int64;
  dir, wv, desk, hint, drive, where: String;
  ok: Boolean;
begin
  SumVal[0].Caption := '{#MyAppVersion} · self-contained, .NET не нужен';

  dir := WizardForm.DirEdit.Text;
  SumVal[1].Caption := 'Ruin-DE.exe · ~50 МБ';
  SumVal[2].Caption := dir;

  desk := 'Меню «Пуск»';
  if WizardIsTaskSelected('desktopicon') then desk := desk + ' + рабочий стол';
  SumVal[3].Caption := desk;

  free := 0;
  total := 0;
  ok := FreeSpaceOnTarget(free, total);
  if ok and (free > 0) then
  begin
    // ExtractFileDrive по официальной справке возвращает «C:» для локального пути и
    // «\\server\share» для сетевого; буква уместна в строке, сетевой путь — нет.
    drive := ExtractFileDrive(dir);
    where := '';
    if (drive <> '') and (drive[1] <> '\') then where := ' на диске ' + drive;
    // «Свободно на диске» уже стоит в подписи слева — в значении слово «свободно»
    // повторялось, и живой снимок показал это глазами.
    SumVal[4].Caption := IntToStr(free div 1073741824) + ' ГБ' + where;
  end
  else
    SumVal[4].Caption := 'не удалось померить — проверь место сам';

  wv := WebView2Version;
  if wv <> '' then
    SumVal[5].Caption := 'найден ' + wv + ' — интерфейс отрисуется'
  else
    SumVal[5].Caption := 'не найден — может понадобиться WebView2 Runtime';

  hint := ExpandConstant('{localappdata}\RuinDE');
  SumVal[6].Caption := hint + ' — темы, настройки, журнал';
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = SumPage.ID then FillSummary;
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
