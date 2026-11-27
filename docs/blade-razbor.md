# Разбор BladeIDE 0.1.0 Portable

Файл: `BladeIDE-0.1.0-Portable.exe` · 84.3 МБ · sha256 `0f437955cd76637b…`
Разобрано статически, без запуска (неизвестный бинарник из Telegram). Инструменты:
`tools/probe-exe.cjs`, `tools/scan-sig.py`, `tools/nsis-list.py`, `tools/asar.cjs`, `tools/dump-at.py`.

## Что это внутри

| Слой | Факт |
|---|---|
| Упаковщик | NSIS-стаб (marker `NullsoftInst` @107524), в оверлее — целый 7z-архив с @119621 (CRC стартового заголовка сходится) |
| Извлечение | WinRAR: 329 МБ Electron-приложения |
| Приложение | `resources/app.asar` 45 МБ, 4015 файлов |
| package.json | `name: "mc-plugin-ide"`, `version: 0.1.0`, описание: «Lightweight Electron + React IDE for Minecraft Paper/Spigot 1.21.4-1.21.11 plugins» |
| Стек | Electron + React 19 + CodeMirror 6 (lang-java/xml/yaml/json/html, lint, autocomplete, search) + lucide-react + ssh2-sftp-client |
| Своих файлов | `dist-electron/electron/main.js` 169 КБ, `templates/pluginTemplates.js` 130 КБ, `mavenParser.js` 12 КБ, `preload.js` 23 КБ, `shared/types.js` 8.8 КБ, `dist/assets/index-*.js` 7.7 МБ, `dist/assets/index-*.css` 29 КБ |

## Главный вывод по коду

Весь свой код (main, preload, templates, рендерер) прогнан через javascript-obfuscator: имена `_0x…`, строки в таблицах, арифметика в литералах.
Читается только CSS — он не тронут. Отсюда правило для нас: **берём идеи и состав фич, а не код**. Декомпилировать их обфускацию под копирку не собираюсь, и их код/иконки в Ruin DE попадать не должны.

## Декомпилятора в BladeIDE нет

Ни vineflower/cfr/procyon/fernflower, ни `.jar` внутри, ни вызова `javap`. Это IDE для **написания** плагинов: шаблон проекта → Maven-сборка → консоль → деплой по SFTP. Ruin DE в этом смысле уникален: у нас свой декомпилятор, чего у них нет вообще.

## Карта фич по классам CSS (209 классов)

- **Оболочка**: `ide-shell`, `activity-rail` (+ `rail-btn`, `rail-toolchain`, `rail-group`, `rail-divider`), `main-column`, `sidebar`, `bottom-panel` (`bottom-header/tabs/body`), `status-bar` (`status-item`, `status-path`), `resizer-h`/`resizer-v` — раздвижные панели, VS Code-подобный рельс слева.
- **Welcome**: `welcome-screen`, `welcome-card`, `welcome-glass-head`, `welcome-icon-tile`, `welcome-actions`, `chrome-sphere` — это он и есть тот экран, что уже лёг в нашу главную.
- **Редактор**: `editor-tabs`, `editor-tab`, `tab-split-btn`, `editor-split-container`, `editor-pane` (+ header/body/close), `split-toggle-btn`, `code-editor-host`, `cm-editor`, `dirty-dot`, `jar-cluster`, `jar-drag-pill`, `drop-target-root`, `editor-drag-over`.
- **Сборка**: `maven-console`, `btn-build`, `terminal-wrap`, `terminal-output`, `terminal-prompt`, `terminal-input-row`, `log-line`, `log-ok`, `log-warn`, `log-err`, `log-sys`, `problems-list`, `problem-row`, `problem-loc`, `problem-msg`.
- **Деплой по SFTP** (самый большой блок): `sftp-pane`, `sftp-explorer-footer`, `sftp-entry-row/name/size/icon/actions`, `sftp-table-scroll`, `sftp-path-bar`, `sftp-dual-grid`, `sftp-deploy-box`, `sftp-deploy-jar`, `sftp-card` (профили серверов), `sftp-form` (+ head/actions/pass-wrap), `sftp-test-btn`, `sftp-upload-btn`, `sftp-quick-btn`, `sftp-workspace-view`, `tab-remote-tag`.
- **Справочник API**: `api-panel`, `api-list`, `api-row`, `api-detail`, `api-kind`, `api-label`, `api-col-title`, `api-dict-search`, `api-dict-col`, `api-snippets-col`, `snippet-card`, `snippet-head`, `snippet-desc`, `inline-prompt`.
- **Поиск по проекту**: `search-pane`, `search-form`, `search-result-file`, `search-result-item`, `search-result-preview`.
- **Формы/палитра**: `glass-checkbox`, `glass-select` (+ trigger/menu/option/check/value), `modal-box/backdrop/header/footer/form`, `form-grid-2`, `form-grid-3`, `input-with-btn`, `checkbox-list`, `shortcuts-grid`, `shortcut-item`, `zoom-group`/`zoom-label`/`zoom-value`, `icon-java/xml/yaml/jar/folder`.

Их токены (18 переменных): `--bg-root #070709`, `--bg-panel #0c0c10`, `--bg-elevated #141419`, `--text-main #f4f4f6`, `--text-muted #8e8e98`, `--accent #ffffff`, `--ok #4ade80`, `--warn #fbbf24`, `--err #f87171`, плюс `--chrome-btn`/`--chrome-btn-hover` (белый металл) и `--glass-bg` (135° белый 8%→2.5%).
Наш obsidian уже в этой системе координат (`--chrome`, `--glass`, `--hover`, `--active`), только с синим акцентом вместо чисто-белого.

## Размер как аргумент

Они: 84 МБ установщик → 329 МБ на диске (Electron + Chromium + 3570 файлов lucide-react).
Мы: 293 КБ HTML + 331 КБ exe, ноль зависимостей, свой декомпилятор и свой ZIP-движок.
Вывод: тащить Electron/CodeMirror/lucide в Ruin DE не нужно — нужные поведения реализуемы на нашей базе.

## Что предлагаю взять (по этапам)

1. **Проект**: мастер нового плагина (pom.xml, plugin.yml, main-класс, config.yml, messages RU+EN, .gitignore) под выбор версии MC и Java + открытие папки с диска в наше дерево и правкой файлов.
2. **Сборка**: запуск `mvn package` через C#-оболочку с потоковым выводом в консоль-панель, подсветка `ok/warn/err`, разбор ошибок компиляции в список проблем с переходом на файл:строка.
3. **Деплой**: сначала локально — копирование jar в `plugins/` его же стендов ptest (6 серверов) и перезапуск; SFTP-панель (двухпанельный браузер, профили, тест соединения) — вторым шагом через SSH.NET на стороне оболочки.
4. **UI-мелочи с высокой отдачей**: activity-rail слева, раздвижные панели, split-вкладки редактора, problems-лист, оверлей горячих клавиш, glass-наборы полей.
5. **Справочник API и сниппеты**: свой JSON (Bukkit/Paper методы, типовые куски) — то, чего нет ни у LiteBans-подобий, ни у нас.
