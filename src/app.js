/*
 * Ruin DE [ Beta ] — интерфейс.
 *
 * Один файл, без зависимостей и сборки: работает и как index.html + src/*.js, и как
 * собранный build.js одностраничник. Ничего не отправляется наружу — jar читается локально.
 *
 * Версия 0.1.1 rev1: настройки и темы (4), кастомный курсор, закрытие архива,
 * режим правки восстановленного кода и сборка jar с патчем текстовых файлов.
 * Версия 0.1.1 rev3: страница декомпиляции как в IDE — рельса иконок, вкладки
 * открытых файлов, нижная панель (байткод/класс/строки/зависимости/правки/сравнение),
 * чипы в шапке и статус-бар с позицией курсора и зумом кода/интерфейса.
 * Версия 0.1.1 rev4: раскладка по образцу — плавающий док с переключателем режима
 * (исходник / split с байткодом / сравнение), редактор и эксплорер двумя карточками,
 * pills файлов внизу карточки редактора, байткод правой колонкой, тема obsidian по умолчанию.
 * Версия 0.1.1 rev5: эксплорер переехал на левый край, как в IDE, и появился канал
 * обновлений: чип в шапке, окно «Обновления» с прогрессом и подмена exe по кнопке.
 * Версия 0.1.1 rev7: вкладка «Градиент» — цвета и текст, на выходе строка кодов
 * &#RRGGBB по знаку, как её делает rgb.birdflop.com. Считает src/gradient.js, экран живёт
 * третьим переключателем в доке (Alt+G), состояние — в CFG.grad.
 * Версия 0.1.1 rev8: в «Градиенте» кнопка «Добавить Цвета» — опорных цветов может быть от двух
 * до восьми (кусочки интерполяции по отрезкам, CFG.grad.stops), а кнопка «Домой» в доке теперь
 * действительно ведёт на главную страницу и из градиента, и из оболочки проекта.
 * Версия 0.1.1 rev9: в «Градиенте» переключатель формата — прежний &#RRGGBB по знаку или
 * компактный MiniMessage <gradient:#…>текст</gradient> для Paper/Adventure; текст для
 * MiniMessage экранируется ('<' и обратный слэш), галочка «не экранировать» оставляет его
 * как есть. Формат и флаг живут в CFG.grad (идеи — из PR #1, OnixNine). И «Собрать jar»
 * больше не портит отредактированные классы: правка исходника в запись .class не пишется,
 * вместо этого приложение говорит, что класс надо собирать javac.
 * Версия 0.1.1 rev10: интерфейс перестал щёлкать состояниями — наведение, нажатие, появление
 * панелей, окна настроек, тосты и статус живут одной шкалой 120/200/260 мс (prefers-reduced-motion
 * отключает всё). Плюс док больше не переносится в две строки на полном экране: подписи
 * второстепенных кнопок уходят, когда ряд шире окна, а не когда окно стало узким.
 * Версия 0.2.1 rev Alpha: содержимое то же, что было в 0.1.1 rev10, — сменился только
 * счётчик. Ревизия пишется стадией (Alpha → Beta → Ready), а не числом, и перед публикацией
 * ядро стало 0.2.1: на GitHub живёт 0.1.1, поэтому 0.2.1 — следующая ступень, а не 1.2.0.
 * Стадия ready для канала обновлений равна нулю, то есть «0.2.1 rev Ready» и тег v0.2.1 —
 * одна и та же сборка.
 * Версия 0.2.1 rev Beta: канал обновлений стал честным — история релизов с выбором версии и
 * откатом на оставшийся .old, докачка оборванной загрузки по Range, сверка контрольной суммы (digest
 * из GitHub, рядом лежащий .sha256 или явная плашка «сумму не проверяли»), кэш проверки на
 * сутки с ETag и человеческие тексты ошибок GitHub. После подмены приложение встречает
 * надписью «обновлено с X на Y» и предложением откатиться.
 * Версия 0.2.1 rev Ready: две вещи для того, кто открыл программу впервые. В настройках на
 * странице «Курсор» появился «свой» курсор — картинка с диска, которую страница вписывает
 * в 96 px, хранит data URL в настройках и рисует с остриём, которое ставит кликом по превью.
 * И помощник (F1): офлайн-база тем с поиском, советами про текущее состояние и кнопками,
 * которые ведут туда же, куда человек дошёл бы мышкой. Ни нейросети, ни сети — правила и
 * тексты лежат в src/helper.js, и их проверяет тест. Третье — вкладка «Качество» рядом с
 * «Аудитом» (Alt+Q): разбор jar по девяти категориям и 68 правилам — с профилем счёта,
 * радаром по категориям и таблицей сравнения нескольких архивов, где каждая находка —
 * это класс, метод и ссылка, а не «оценка автора». Четвёртое — «Шаблоны» внизу «Градиента»:
 * 91 пресет из галереи RGBirdflop на birdflop.com (страница /resources/rgb/presets разобрана
 * 01.12.2026) с поиском по имени, группами и позициями опорных цветов, поэтому «Portal»
 * приходит резкой границей на 49/51%, а не размазывается по равным отрезкам.
 */
(function (root) {
  "use strict";
  var R = root.RuinDE;
  if (typeof document === "undefined") return;

  var S = {
    arc: null, name: "", bytes: null, sel: null, tab: "dis",
    cache: Object.create(null), tree: [], filter: "", find: "",
    opts: { lines: false, synth: false },
    arc2: null, name2: "", idx2: null, busy: false,
    edits: Object.create(null), // имя записи -> текст после правки (в памяти, до экспорта)
    edit: false,                // правка прямо в редакторе источника
    home: true,                 // главный экран вместо декомпиляции
    wantCmp: false,             // «сравнить» с главной: после первого архива сам попросим второй
    wantAudit: false,           // «проверка на вредоносный код» с главной: открыть файл и сразу строить паспорт
    open: [],                   // вкладки: имена открытых записей, по порядку открытия
    bottom: false,              // ящик под редактором развёрнут (класс/строки/связи/правки/diff)
    split: false,               // байткод правой колонкой рядом с исходником
    drawer: "info",             // какой вид был в ящике до split, чтобы вернуться к нему
    shell: "de",                // de — разбор чужого jar, proj — свои файлы и Maven, grad — градиент для чата
  };

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function esc(s) {
    return String(s).replace(/[&<>]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]; });
  }
  function kb(n) { return n > 1024 * 1024 ? (n / 1048576).toFixed(1) + " МБ" : n > 1024 ? (n / 1024).toFixed(1) + " КБ" : n + " Б"; }
  // Русская плюстрализация: 1 запись, 2 записи, 5 записей.
  function pl(n, one, few, many) {
    var m10 = n % 10, m100 = n % 100;
    var w = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
    return n + " " + w;
  }
  function status(t, kind) {
    var s = $("status");
    s.textContent = t;
    s.style.color = kind === "bad" ? "var(--bad)" : kind === "warn" ? "var(--warn)" : "";
    // Подпись состояния меняется незаметно, а по ней судят, что действие случилось.
    // Перезапуск анимации — снять класс, заставить браузер перечитать геометрию (offsetWidth),
    // иначе на второй одинаковой строке переход не стартовал бы.
    s.classList.remove("tick");
    void s.offsetWidth;
    s.classList.add("tick");
  }
  function prog(f) {
    var p = $("prog");
    p.style.width = Math.round((f || 0) * 100) + "%";
    // Блик по полосе — только пока работа идёт: на 0% и 100% он мелькал бы впустую.
    if (p.parentNode) p.parentNode.classList.toggle("run", f > 0 && f < 1);
  }
  function toast(t, kind) {
    var box = $("toast");
    if (!box) return;
    var n = el("div", kind, t);
    box.appendChild(n);
    // уход через класс .out, а не style.opacity: тогда вход и выход описаны одним CSS-слоем
    setTimeout(function () { n.classList.add("out"); }, 2600);
    setTimeout(function () { n.remove(); }, 3000);
    while (box.childNodes.length > 4) box.removeChild(box.firstChild);
  }

  /* ------------------------------------------------------------ настройки */

  // Всё хранится в одной JSON-строке: в браузере — localStorage, в .exe — файл
  // %LOCALAPPDATA%\RuinDE\settings.json (пишет оболочка, читает до загрузки страницы).
  var CFG_KEY = "ruinde.settings.v1";
  var DEFAULTS = {
    theme: "obsidian", accent: "auto", uifs: 14, fs: 12.5, density: "normal", wrap: false,
    cursor: "sys", cursorColor: "auto", cursorSize: 110,
    // rev Ready: «свой» курсор. Картинка хранится data: URL (уже вписанная в 96 px), остриё —
    // долями 0…1 от размера: тогда центр остаётся центром при любом ползунке «Размер».
    // Тип полей важен: loadCfg копирует значение, только если typeof совпал с DEFAULTS.
    cursorImg: "", cursorHotX: 0, cursorHotY: 0,
    editDefault: false, confirmClose: true, gutter: true, migratedRev4: false,
    autoUpdate: true, updateRepo: "", updateBeta: false, updateEvery: 24,
    // grad: состояние вкладки «Градиент» — два цвета и текст, чтобы открыть и продолжить.
    grad: null,
    // audit: глубина разбора вложенных jar и режим поиска на вкладке «Аудит».
    audit: null,
    // qual: режим разбора на качество — профиль и выключенные категории, чтобы
    // балл на экране был тем же, что человек настроил в прошлый раз.
    qual: null,
  };
  var CFG = JSON.parse(JSON.stringify(DEFAULTS));

  var THEMES = [
    { id: "obsidian", name: "Обсидиан", hint: "графитовый стеклянный, по умолчанию" },
    { id: "light", name: "Светлая", hint: "синий акцент, обычная для дня" },
    { id: "paper", name: "Бумага", hint: "тёплый беж, кирпичный акцент" },
    { id: "mist", name: "Дымка", hint: "прохладный серый, бирюзовый акцент" },
    { id: "night", name: "Ночь", hint: "тёмно-синий сланец, не чёрный" },
    { id: "graphite", name: "Графит", hint: "нейтральный тёмно-серый, янтарь" },
    { id: "contrast", name: "Контраст", hint: "белый фон, жирные границы" },
  ];
  var DENSITIES = [{ id: "compact", name: "плотная" }, { id: "normal", name: "обычная" }, { id: "roomy", name: "просторная" }];
  var ACCENTS = [
    { id: "auto", css: null, name: "как в теме" },
    { id: "blue", css: "#2563eb", name: "синий" },
    { id: "teal", css: "#0d9488", name: "бирюза" },
    { id: "violet", css: "#7c3aed", name: "фиолет" },
    { id: "amber", css: "#b45309", name: "янтарь" },
    { id: "rose", css: "#db2777", name: "роза" },
    { id: "slate", css: "#475569", name: "графит" },
  ];
  var CURSORS = [
    { id: "sys", name: "системный", hint: "как в Windows" },
    { id: "thin", name: "тонкий", hint: "острая стрелка" },
    { id: "big", name: "крупный", hint: "хорошо видно" },
    { id: "ring", name: "кольцо", hint: "точка в центре" },
    { id: "cross", name: "перекрёстие", hint: "для точного выделения" },
    { id: "img", name: "свой", hint: "картинка с диска" },
  ];
  // Две быстрые привязки для «своего» курсора. Имена обязаны совпадать с ANCHORS у
  // RuinCursor — это проверяет test/cursor.test.cjs, иначе подпись в окне врала бы
  // про точку, которая рисуется в другом месте.
  var CUR_HOT = [{ id: "tl", name: "верх-лево" }, { id: "cc", name: "центр" }];
  var CURSOR_COLORS = [
    { id: "auto", css: null, name: "как текст" },
    { id: "black", css: "#111418", name: "чёрный" },
    { id: "white", css: "#ffffff", name: "белый" },
    { id: "accent", css: null, name: "акцент" },
  ];
  // Список тем = готовые: Ctrl+T, чип в шапке и страница «Оформление» видят одно и то же.
  function themeList() {
    return THEMES;
  }
  function themeOf(id) {
    var list = themeList();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }
  function themeName() {
    var t = themeOf(CFG.theme);
    return t ? t.name.toLowerCase() : CFG.theme;
  }

  function loadCfg() {
    var raw = null;
    try { if (typeof window.RUIN_STATE === "string") raw = window.RUIN_STATE; } catch (e) { }
    if (raw == null) { try { raw = localStorage.getItem(CFG_KEY); } catch (e) { raw = null; } }
    if (raw) {
      try {
        var o = JSON.parse(raw);
        Object.keys(DEFAULTS).forEach(function (k) { if (o && o[k] !== undefined && typeof o[k] === typeof DEFAULTS[k]) CFG[k] = o[k]; });
      } catch (e) { }
    }
    // rev7: состояние вкладки «Градиент» принимается только своей формы.
    if (!CFG.grad || typeof CFG.grad !== "object") CFG.grad = null;
    // rev Ready: режим разбора на качество — тоже только своя форма; qLoadCfg() сам
    // сведёт чужой профиль к «обычному» и выбросит пустой список категорий.
    if (!CFG.qual || typeof CFG.qual !== "object") CFG.qual = null;
    // rev Ready: картинка своего курсора — только свой data URL и только влезающий в настройки;
    // остриё — доли, иначе после чужих правок в settings.json курсор уехал бы за край.
    var C = root.RuinCursor;
    if (typeof CFG.cursorImg !== "string" || (C && (CFG.cursorImg.indexOf("data:image/") !== 0 || CFG.cursorImg.length > C.MAX_LEN))) CFG.cursorImg = "";
    if (C) { CFG.cursorHotX = C.clampFrac(CFG.cursorHotX); CFG.cursorHotY = C.clampFrac(CFG.cursorHotY); }
    // rev4: стеклянный obsidian становится темой по умолчанию — один раз, остальное как было.
    // Вернуться можно на Ctrl+T или в настройках («Темы»), выбор больше не перезапишется.
    if (!CFG.migratedRev4) { CFG.theme = "obsidian"; CFG.migratedRev4 = true; saveCfg(); }
  }
  function saveCfg() {
    var json = JSON.stringify(CFG);
    try { localStorage.setItem(CFG_KEY, json); } catch (e) { }
    if (window.RUIN && window.RUIN.state) { try { window.RUIN.state(json); } catch (e) { } }
  }

  /* ------------------------------------------------------------- палитра */

  function hexOf(v) {
    v = String(v || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(v)) return v.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(v)) return ("#" + v[1] + v[1] + v[2] + v[2] + v[3] + v[3]).toLowerCase();
    var m = /rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/.exec(v);
    if (m) return "#" + [1, 2, 3].map(function (i) { return ("0" + (+m[i]).toString(16)).slice(-2); }).join("");
    return null;
  }
  function rgb(h) { h = hexOf(h) || "#000000"; return [parseInt(h.substr(1, 2), 16), parseInt(h.substr(3, 2), 16), parseInt(h.substr(5, 2), 16)]; }
  function toHex(a) { return "#" + a.map(function (v) { return ("0" + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2); }).join(""); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return toHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; })); }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }

  function cssVar(name) {
    return String(getComputedStyle(document.documentElement).getPropertyValue(name) || "").trim();
  }

  // Тема живёт в data-theme (готовые палитры в CSS), а поверх — только inline-переменные
  // ползунка акцента: их надо снимать перед применением, иначе прошлый акцент останется в --sel.
  function applyTheme() {
    var root = document.documentElement;
    if (!themeOf(CFG.theme)) CFG.theme = DEFAULTS.theme;
    root.setAttribute("data-theme", CFG.theme);
    root.setAttribute("data-density", CFG.density);
    root.style.setProperty("--fs", CFG.fs + "px");
    root.style.setProperty("--uifs", CFG.uifs + "px");
    ["--accent", "--accent-soft", "--sel", "--sel-text", "--on-accent"]
      .forEach(function (p) { root.style.removeProperty(p); });
    var pick = ACCENTS.filter(function (a) { return a.id === CFG.accent; })[0];
    if (pick && pick.css) {
      var panel = hexOf(cssVar("--panel")) || "#ffffff";
      var dark = lum(panel) < .5;
      var base = dark ? mix(pick.css, "#ffffff", .45) : pick.css;
      root.style.setProperty("--accent", base);
      root.style.setProperty("--accent-soft", mix(base, panel, dark ? .78 : .86));
      root.style.setProperty("--sel", mix(base, panel, dark ? .66 : .8));
      root.style.setProperty("--sel-text", dark ? mix(base, "#ffffff", .5) : mix(base, "#0b1220", .28));
      root.style.setProperty("--on-accent", lum(base) > .58 ? "#10151f" : "#ffffff");
    }
    applyCursor();
    var tn = $("themeName");
    // Подпись в футере короткая: панель 230–270px, а «Ruin DE · тема: obsidian · акцент Мята»
    // в неё не влезало и выползало за край. «Ruin DE ·» уже стоит до <b>, поэтому слово
    // «тема:» лишнее — остаётся имя темы и, если акцент свой, его название.
    if (tn) tn.textContent = themeName() + (pick && pick.css ? " · " + pick.name : "");
    updateZoomChips();
    markChips();
  }

  /* ------------------------------------------------------ курсор (canvas) */

  var CURSOR_SHAPES = {
    thin: { w: 19, h: 24, hot: [1, 0], path: "M2,1 L2,18.6 L6.4,14.3 L9.2,21.2 L11.7,20.1 L8.9,13.4 L14.7,13.4 Z" },
    big: { w: 26, h: 31, hot: [2, 1], path: "M3,2 L3,24.5 L9,18.9 L12.6,27.6 L16.6,25.8 L13,17.5 L21.6,17.5 Z" },
    ring: { w: 22, h: 22, hot: [11, 11], ring: true },
    cross: { w: 23, h: 23, hot: [11, 11], cross: true },
  };
  function cursorImage(kind, scale, fill) {
    var sh = CURSOR_SHAPES[kind];
    if (!sh) return null;
    var c = document.createElement("canvas");
    if (!c.getContext) return null;
    var w = Math.max(14, Math.round(sh.w * scale)), h = Math.max(14, Math.round(sh.h * scale));
    c.width = w; c.height = h;
    var g = c.getContext("2d"), k = Math.min(w / sh.w, h / sh.h);
    g.translate(.5, .5); g.scale(k, k);
    g.lineJoin = "round"; g.lineCap = "round";
    var halo = lum(fill) > .55 ? "#0d1117" : "#ffffff";
    if (sh.ring) {
      g.beginPath(); g.arc(sh.w / 2, sh.h / 2, sh.w * .34, 0, 6.2832);
      g.lineWidth = 3.4; g.strokeStyle = halo; g.stroke();
      g.lineWidth = 1.8; g.strokeStyle = fill; g.stroke();
      g.beginPath(); g.arc(sh.w / 2, sh.h / 2, 1.7, 0, 6.2832); g.fillStyle = fill; g.fill();
    } else if (sh.cross) {
      g.beginPath(); g.moveTo(sh.w / 2, 2); g.lineTo(sh.w / 2, sh.h - 2); g.moveTo(2, sh.h / 2); g.lineTo(sh.w - 2, sh.h / 2);
      g.lineWidth = 3.6; g.strokeStyle = halo; g.stroke();
      g.lineWidth = 1.6; g.strokeStyle = fill; g.stroke();
    } else if (window.Path2D) {
      var p = new Path2D(sh.path);
      g.lineWidth = 2.8; g.strokeStyle = halo; g.stroke(p);
      g.fillStyle = fill; g.fill(p);
    } else return null;
    try { return { url: c.toDataURL("image/png"), x: Math.round(sh.hot[0] * k), y: Math.round(sh.hot[1] * k) }; } catch (e) { return null; }
  }
  function applyCursor() {
    var root = document.documentElement;
    ["--cur", "--cur-pointer", "--cur-text"].forEach(function (p) { root.style.removeProperty(p); });
    root.classList.remove("ccur");
    if (CFG.cursor === "sys") return;
    var fill = CFG.cursorColor === "accent" ? (hexOf(cssVar("--accent")) || "#2563eb")
      : CFG.cursorColor === "auto" ? (hexOf(cssVar("--text")) || "#1f2733")
        : (hexOf(CFG.cursorColor) || "#111418");
    var k = Math.max(.8, Math.min(2.4, CFG.cursorSize / 100));
    var img = CFG.cursor === "img" ? cursorPicture(k) : cursorImage(CFG.cursor, k, fill);
    // «свой» без картинки или с картинкой, которую движок не смог превратить в data URL, —
    // не повод оставлять окно вообще без указателя: показываем тонкую стрелку и пишем причину.
    if (!img) img = cursorImage("thin", k, fill);
    if (!img) return;
    var v = RC() ? RC().css(img.url, img.x, img.y, "auto") : "url(" + img.url + ") " + img.x + " " + img.y + ", auto";
    root.style.setProperty("--cur", v);
    root.style.setProperty("--cur-pointer", v.replace(/auto$/, "pointer"));
    root.style.setProperty("--cur-text", v.replace(/auto$/, "text"));
    root.classList.add("ccur");
  }

  /* ------------------------------------------------- свой курсор: картинка с диска
   * Размеры, остриё и строка CSS живут в src/cursor.js — их проверяет тест. Здесь только
   * DOM: прочитать выбранный файл, вписать его в 96 px, положить data: URL в настройки и
   * не оставить окно без указателя, если картинка не загрузилась.
   *
   * Файл берём <input type="file">, а не через мост: так один и тот же код работает в
   * браузере, в WebView2 и в Photino, и ничего не зависит от выбранных папок.
   */
  var CUR = { img: null, src: "", w: 0, h: 0, err: "", name: "", busy: false };

  // Оба модуля — UMD: в exe и в собранном файле они просто лежат на window, а test/*.cjs
  // подключает их через require. Поэтому обращаемся через root, как к RuinProject и RuinAudit.
  function RC() { return root.RuinCursor || null; }
  function RH() { return root.RuinHelp || null; }

  function cursorCanvas(img, w, h) {
    var c = document.createElement("canvas");
    if (!c.getContext) return "";
    c.width = w; c.height = h;
    var g = c.getContext("2d");
    if (!g) return "";
    g.imageSmoothingEnabled = true;
    try { g.imageSmoothingQuality = "high"; } catch (e) { }
    try { g.drawImage(img, 0, 0, w, h); return c.toDataURL("image/png"); } catch (e) { return ""; }
  }

  // Картинка под текущий ползунок «Размер»: {url,x,y,w,h} или null — причина в CUR.err.
  function cursorPicture(k) {
    var C = RC();
    CUR.err = "";
    if (!C || !CUR.img || !CUR.src) { CUR.err = "картинка не загружена"; return null; }
    var d = C.target(CUR.w, CUR.h, k * 100);
    if (!d) { CUR.err = "размер картинки не читается"; return null; }
    var url = d.w === CUR.w && d.h === CUR.h ? CUR.src : cursorCanvas(CUR.img, d.w, d.h);
    var bad = C.check(url);
    if (bad) { CUR.err = bad; return null; }
    var hs = C.hotspot(CFG.cursorHotX, CFG.cursorHotY, d.w, d.h);
    if (!hs) { CUR.err = "остриё вне картинки"; return null; }
    return { url: url, x: hs.x, y: hs.y, w: d.w, h: d.h };
  }

  // data: URL -> живая картинка. cb(ok, что сказать): нормализует размер ДО записи в
  // настройки, иначе в settings.json жил бы скриншот на сотни килобайт.
  function cursorLoad(dataUrl, name, cb) {
    var C = RC();
    CUR.busy = true;
    function fail(why) {
      CUR.busy = false; CUR.img = null; CUR.src = ""; CUR.w = CUR.h = 0; CUR.err = why;
      if (cb) cb(false, why);
    }
    if (!C) return fail("модуль курсора не загружен");
    var bad = C.check(dataUrl);
    if (bad) return fail(bad);
    var im = new Image();
    im.onload = function () {
      var w = im.naturalWidth || im.width, h = im.naturalHeight || im.height;
      var f = C.fit(w, h);
      if (!f) return fail("у картинки нет размеров");
      var src = (f.w === w && f.h === h) ? dataUrl : cursorCanvas(im, f.w, f.h);
      var b2 = C.check(src);
      if (!src || b2) return fail(b2 || "картинка не перерисовывается");
      var small = new Image();
      small.onload = function () {
        CUR.img = small; CUR.src = src; CUR.w = f.w; CUR.h = f.h; CUR.err = ""; CUR.busy = false;
        CUR.name = name || "картинка";
        CFG.cursorImg = src;
        if (cb) cb(true, f.w + "×" + f.h + " px");
      };
      small.onerror = function () { fail("картинка не читается"); };
      small.src = src;
    };
    im.onerror = function () { fail("файл не является картинкой"); };
    im.src = dataUrl;
  }

  // То, что лежит в настройках с прошлого запуска: читаем асинхронно и перекрашиваем курсор,
  // когда пришло. Пустой или чужой строкой считать canvas не будем — check() отсекает заранее.
  function cursorRestore() {
    if (!CFG.cursorImg) return;
    cursorLoad(CFG.cursorImg, "свой курсор", function (ok, info) {
      if (!ok) { CFG.cursorImg = ""; CFG.cursor = CFG.cursor === "img" ? "thin" : CFG.cursor; saveCfg(); }
      applyCursor();
      if (setPage === "Курсор" && !$("overlay").hidden) openSettings();
    });
  }

  function cursorSetPic(f) {
    if (!f) return;
    if (RC() && !RC().accepts(f.name)) { status("подходят png, gif, bmp, webp, jpg, ico, cur", "warn"); return; }
    if (RC() && f.size > RC().MAX_BYTES) { status("файл больше 2 МБ — возьмите картинку меньше", "warn"); return; }
    var fr = new FileReader();
    fr.onerror = function () { status("файл не читается", "bad"); toast("файл не читается", "bad"); };
    fr.onload = function () {
      cursorLoad(String(fr.result || ""), f.name, function (ok, info) {
        if (!ok) {
          CFG.cursorImg = "";
          saveCfg(); applyCursor();
          status("картинка не подошла: " + info, "warn");
          toast("картинка не подошла: " + info, "warn");
        } else {
          CFG.cursor = "img";
          saveCfg(); applyTheme();
          status("свой курсор: " + (f.name || "") + " · " + info);
          toast("курсор взят из файла " + (f.name || ""));
        }
        if (setPage === "Курсор") openSettings();
      });
    };
    fr.readAsDataURL(f);
  }

  function cursorClearPic() {
    CFG.cursorImg = ""; CUR.img = null; CUR.src = ""; CUR.w = CUR.h = 0; CUR.err = "";
    if (CFG.cursor === "img") CFG.cursor = "thin";
    saveCfg(); applyTheme();
    status("свой курсор убран");
    toast("картинка курсора удалена из настроек");
    if (setPage === "Курсор") openSettings();
  }

  // Снимок для самопроверки: что движок видит в картинке и что реально попало в CSS.
  function cursorInfo() {
    var v = String(cssVar("--cur") || "");
    var m = v.match(/\)\s*(\d+)\s+(\d+)/) || [];
    return {
      module: !!RC(), kind: CFG.cursor, size: CFG.cursorSize, has: !!CUR.img, busy: CUR.busy,
      w: CUR.w, h: CUR.h, name: CUR.name, err: CUR.err,
      hot: [CFG.cursorHotX, CFG.cursorHotY], stored: String(CFG.cursorImg || "").length,
      anchors: RC() ? RC().ANCHORS.length : 0,
      head: v.slice(0, 22), len: v.length, ccur: document.documentElement.classList.contains("ccur"),
      // Остриё в строке CSS: «url(…) 13 13, auto». Без него не видно, кликабельна картинка.
      pos: (m[1] || "") + "," + (m[2] || ""),
    };
  }

  // Картинка, на которой проверяется дорога «файл → fit → canvas → настройки → CSS»:
  // проводник в --selftest не открыть, поэтому такой же data URL рисуется холстом.
  function cursorTestPic(cb) {
    var c = document.createElement("canvas");
    c.width = 24; c.height = 24;
    var g = c.getContext && c.getContext("2d");
    if (!g) { if (cb) cb(false, "canvas недоступен"); return; }
    g.clearRect(0, 0, 24, 24);
    g.fillStyle = "#1f2733";
    g.beginPath();
    g.moveTo(2, 2); g.lineTo(2, 17); g.lineTo(7, 13); g.lineTo(10, 20); g.lineTo(13, 19); g.lineTo(10, 12); g.lineTo(16, 12);
    g.closePath();
    g.fill();
    cursorLoad(c.toDataURL("image/png"), "проверка", function (ok, info) {
      if (ok) CFG.cursor = "img";
      saveCfg(); applyTheme();
      if (cb) cb(ok, info);
    });
  }

  /* ------------------------------------------------- помощник (F1)
   * Окно помощи: не чат, не ИИ и не сеть. База тем и правила над состоянием лежат в
   * src/helper.js (их проверяет test/helper.test.cjs), здесь — только DOM. Каждая кнопка
   * перехода ведёт туда же, куда человек дошёл бы мышкой, и ни одна не обещает действие,
   * которого в программе нет: за этим следит и selftest, и тест.
   */
  var helpUI = { q: "", group: "", topic: "", ui: null };

  // Что страница знает о себе прямо сейчас. Поля ровно те, на которые смотрит checklist().
  function helpState() {
    var info = window.RuinApp ? window.RuinApp.info() : {};
    return {
      host: !!bridge(), shell: S.shell, home: atHome(), arc: !!S.arc,
      entries: info.entries || 0, classes: info.classes || 0,
      sel: S.sel ? S.sel.name : null, edits: Object.keys(S.edits).length, open: S.open.length,
      audit: !!AUD.rep, proj: { root: !!P.root, name: P.name, problems: P.problems.length },
      cursor: CFG.cursor, cursorImg: !!CFG.cursorImg,
      upd: { state: U.state, hasUpdate: !!U.hasUpdate, tag: U.tag || "", shaOk: U.shaOk, note: String(U.error || "").slice(0, 90) },
      pending: !!(U.pending && U.pending.ok !== false),
    };
  }

  function helpFind() {
    var H = RH();
    if (!H) return [];
    var q = String(helpUI.q || "").trim();
    var list = q ? H.find(q, 40) : H.topics();
    if (helpUI.group) list = list.filter(function (t) { return t.g === helpUI.group; });
    return list;
  }

  // Тема по умолчанию — не первая в списке, а та, которую подсказало состояние.
  function helpTopic() {
    var H = RH();
    if (!H) return null;
    if (helpUI.topic) { var t = H.byId(helpUI.topic); if (t) return t; }
    return H.byId(H.first(helpState())) || H.topics()[0] || null;
  }

  function helpGo(id) { helpUI.topic = id; helpRender(); }

  // Один совет = строка с точкой уровня, текстом и (если есть к чему вести) кнопкой перехода.
  function helpAdvice(it) {
    var H = RH();
    var link = !!(H && it.topic);
    var r = el("button", "hprow" + (link && helpUI.topic === it.topic ? " on" : ""));
    r.appendChild(el("i", "hlvl " + it.lvl));
    var t = el("div");
    // Жирная строка — название темы, серая — сам совет. Когда темы нет, дублировать текст
    // двумя строками бессмысленно: это был бы тот же самый совет, только дважды.
    t.appendChild(el("b", null, link ? H.title(it.topic) : it.text));
    if (link) t.appendChild(el("span", null, it.text));
    r.appendChild(t);
    if (link) {
      r.onclick = function () { helpGo(it.topic); status("помощь: " + H.title(it.topic)); };
      r.title = "открыть тему «" + H.title(it.topic) + "»";
    }
    return r;
  }

  function helpCard(t) {
    var H = RH(), box = el("div", "card");
    box.id = "helpCard";
    var cap = el("div");
    cap.appendChild(el("h4", null, t.title));
    cap.appendChild(el("span", "pill", (H.group(t.g) || {}).name || t.g));
    box.appendChild(cap);
    var ol = el("ol", "hsteps");
    t.steps.forEach(function (s) { ol.appendChild(el("li", null, s)); });
    box.appendChild(ol);
    if (t.note) box.appendChild(el("div", "note", t.note));
    var acts = el("div", "hacts");
    (t.acts || []).forEach(function (a) {
      var b = el("button", "btn glass", a.label);
      b.title = a.arg ? "перейти: " + a.arg : "сделать это сейчас";
      b.onclick = function () { helpAct(a.op, a.arg); };
      acts.appendChild(b);
    });
    box.appendChild(acts);
    return box;
  }

  function helpRender() {
    var H = RH(), body = $("helpBody");
    if (!H || !body) return;
    var st = helpState();
    body.innerHTML = "";

    var row = el("div", "row"), lbl = el("div", "lbl");
    lbl.appendChild(el("b", null, "Что нужно сделать?"));
    lbl.appendChild(el("span", null, "по-русски, по названию кнопки или по клавише: «курсор», «maven», «ctrl+o»"));
    row.appendChild(lbl);
    var ctl = el("div", "ctl");
    var inp = el("input");
    inp.type = "search"; inp.id = "helpQ"; inp.placeholder = "найти в помощи"; inp.value = helpUI.q;
    inp.title = "список сужается, пока пишете";
    inp.oninput = function () { helpUI.q = inp.value; helpSync(); };
    var clr = el("button", "btn ghost", "Сбросить");
    clr.title = "показать все темы";
    clr.onclick = function () { helpUI.q = ""; if ($("helpQ")) $("helpQ").value = ""; helpSync(); };
    ctl.appendChild(inp);
    ctl.appendChild(clr);
    ctl.appendChild(el("span", "pill", pl(H.stats().topics, "тема", "темы", "тем")));
    row.appendChild(ctl);
    body.appendChild(row);

    var ch = H.checklist(st);
    var box = el("div", "card");
    box.appendChild(el("h4", null, "сейчас по ситуации"));
    var list = el("div", "hlist");
    if (!ch.length) list.appendChild(el("div", "hint", "придраться не к чему — вот темы ниже"));
    ch.forEach(function (it) { list.appendChild(helpAdvice(it)); });
    box.appendChild(list);
    body.appendChild(box);

    var t = helpTopic();
    if (t) body.appendChild(helpCard(t));

    var all = el("div", "card");
    var cap = el("div");
    cap.appendChild(el("h4", null, String(helpUI.q || "").trim() ? "найдено" : "все темы"));
    var cnt = el("span", "pill", "");
    cnt.id = "helpCount";
    cap.appendChild(cnt);
    all.appendChild(cap);
    var l2 = el("div", "hlist");
    l2.id = "helpList";
    helpFind().forEach(function (x) {
      var r = el("button", "hprow" + (t && x.id === t.id ? " on" : ""));
      r.appendChild(el("i", "hlvl " + (t && x.id === t.id ? "info" : "ok")));
      var d = el("div");
      d.appendChild(el("b", null, x.title));
      d.appendChild(el("span", null, x.steps[0]));
      r.appendChild(d);
      r.onclick = function () { helpGo(x.id); status("помощь: " + x.title); };
      l2.appendChild(r);
    });
    all.appendChild(l2);
    body.appendChild(all);
    body.appendChild(el("div", "note",
      "Помощник не подключается к сети и ничего не читает с диска: он смотрит, что открыто в этой программе, " +
      "и говорит, что из этого стоит сделать дальше. Ошиблись темой — Ctrl+, настройки, F1 снова сюда."));
    helpSync();
    helpUI.ui = {
      q: $("helpQ"), count: $("helpCount"), list: l2, card: $("helpCard"),
      advice: box.querySelectorAll(".hprow").length,
    };
  }

  // Поиск не пересобирает всё окно: список и счётчик обновляются на месте.
  function helpSync() {
    var H = RH();
    if (!H || !helpUI.ui) return;
    var list = helpFind();
    var l2 = helpUI.ui.list;
    l2.innerHTML = "";
    var cur = helpTopic();
    list.forEach(function (x) {
      var r = el("button", "hprow" + (cur && x.id === cur.id ? " on" : ""), null);
      r.appendChild(el("i", "hlvl " + (cur && x.id === cur.id ? "info" : "ok")));
      var d = el("div");
      d.appendChild(el("b", null, x.title));
      d.appendChild(el("span", null, x.steps[0]));
      r.appendChild(d);
      r.onclick = function () { helpGo(x.id); status("помощь: " + x.title); };
      l2.appendChild(r);
    });
    if (!list.length) l2.appendChild(el("div", "hint", "ничего не нашлось по «" + helpUI.q + "» — попробуйте название кнопки или Alt+/Ctrl-сочетание"));
    helpUI.ui.count.textContent = list.length + " из " + H.stats().topics;
  }

  // Одна строка про базу: «24 темы · 6 групп». Числа берутся из модуля, а не из головы,
  // чтобы после добавления темы счёт не остался прежним.
  function helpStats() {
    var H = RH();
    if (!H) return "база не загружена";
    var s = H.stats();
    return pl(s.topics, "тема", "темы", "тем") + " · " + pl(s.groups, "группа", "группы", "групп") + " · офлайн";
  }

  function buildHelp() {
    var H = RH();
    var ov = $("overlay");
    ov.innerHTML = "";
    var dlg = el("div", "dialog");
    var head = el("div", "head");
    head.appendChild(el("h3", null, "Помощник"));
    head.appendChild(el("span", "grow"));
    head.appendChild(el("span", "hint", helpStats()));
    var x = el("button", "icon");
    x.title = "Закрыть — Esc";
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = function () { closeSettings(); };
    head.appendChild(x);
    dlg.appendChild(head);

    var body = el("div", "body"), nav = el("nav"), page = el("div", "page");
    var groups = [["", "все темы"]].concat(H ? H.groups().map(function (g) { return [g.id, g.name]; }) : []);
    groups.forEach(function (g) {
      var n = el("div", g[0] === helpUI.group ? "on" : null, g[1]);
      n.onclick = function () { helpUI.group = g[0]; helpUI.q = ""; buildHelp(); };
      nav.appendChild(n);
    });
    page.id = "helpBody";
    body.appendChild(nav);
    body.appendChild(page);
    dlg.appendChild(body);

    var foot = el("div", "foot");
    var bk = el("button", "btn", "Все клавиши");
    bk.title = "страница «Клавиши» в настройках";
    bk.onclick = function () { helpAct("keys"); };
    var bs = el("button", "btn glass", "Настройки");
    bs.title = "Ctrl+,";
    bs.onclick = function () { helpAct("settings"); };
    foot.appendChild(bk);
    foot.appendChild(bs);
    foot.appendChild(el("span", "grow"));
    foot.appendChild(tgLink("tgmini"));
    foot.appendChild(el("span", "hint", "помощь офлайн"));
    var ok = el("button", "btn primary", "Готово");
    ok.onclick = function () { closeSettings(); };
    foot.appendChild(ok);
    dlg.appendChild(foot);
    ov.appendChild(dlg);
    ov.hidden = false;
    ov.onclick = function (e) { if (e.target === ov) closeSettings(); };
    helpRender();
    var i = $("helpQ");
    if (i) i.focus();
  }

  function openHelp(topicId) {
    if (topicId) helpUI.topic = String(topicId);
    if (!RH()) { toast("база помощи не загружена", "bad"); return false; }
    if (!$("helpBody")) buildHelp(); else helpRender();
    return true;
  }

  function goHelp(topicId) {
    if (openHelp(topicId)) status("помощь: " + ((RH().byId(helpUI.topic) || {}).title || "что сделать дальше"));
  }

  // Живость перехода без последствий: чем он должен быть обеспечен, чтобы кнопка не была
  // пустой. dry-режим самопроверки опирается именно на это — строить jar или выгружать
  // исходники «для проверки кнопки» нельзя: сборка до правки потом врал бы за проверку патча.
  function helpNeeds(op, arg) {
    switch (op) {
      case "open": return !!$("file");
      case "jar": return S.shell === "proj" || !!S.arc;
      case "exportAll": case "mode": case "bottom": case "edit": return !!S.arc;
      case "check": return !!S.sel;
      case "update": return !!updBridge();
      case "keys": return SET_PAGES.indexOf("Клавиши") >= 0;
      case "settings": return SET_PAGES.indexOf(String(arg || "Оформление")) >= 0;
      case "shell": case "home": case "close": case "quality": return true;
      default: return false;
    }
  }

  // Переходы помощника: только существующие кнопки и вкладки. Возвращает, что получилось,
  // — это читает самопроверка, чтобы мёртвая кнопка не осталась незамеченной.
  // dry=1 нужен именно ей: он сверяет предусловие и ничего не трогает в состоянии.
  function helpAct(op, arg, dry) {
    var r = { op: op || "", arg: arg || "", ok: false };
    if (dry) {
      r.ok = helpNeeds(op, arg);
      if (!r.ok) r.err = "переходу нечего делать в текущем состоянии";
      else r.dry = "предусловие сверено, состояние не тронуто";
      return r;
    }
    switch (op) {
      case "open":
        closeSettings();
        $("file").click(); r.ok = true; break;
      case "home":
        closeSettings(); r.msg = goHomeScreen(); r.ok = true; break;
      case "keys":
        r.ok = openSettings2("Клавиши"); break;
      case "edit":
        closeSettings(); r.msg = toggleEdit(true); r.ok = true; break;
      case "jar":
        closeSettings();
        if (S.shell === "proj") { projBuild(); } else if (S.arc) { buildJar(); } else { toast("сначала откройте архив — Ctrl+O", "warn"); break; }
        r.ok = true; break;
      case "check":
        closeSettings();
        if (!S.sel) { toast("выберите файл в дереве слева", "warn"); break; }
        checkFile(); r.ok = true; break;
      case "exportAll":
        closeSettings();
        if (!S.arc) { toast("архив не открыт", "warn"); break; }
        exportAll(); r.ok = true; break;
      case "mode":
        if (!S.arc) { toast("режим включается, когда открыт архив", "warn"); break; }
        closeSettings(); setMode(arg === "cmp" ? "cmp" : arg === "src" ? "src" : "dis"); r.ok = true; break;
      case "bottom":
        if (!S.arc) { toast("панель — про открытый архив", "warn"); break; }
        closeSettings(); setBottom(true, arg || "info"); r.ok = true; break;
      case "shell":
        closeSettings(); setShell(arg === "proj" || arg === "grad" || arg === "audit" ? arg : "de"); r.ok = true; break;
      case "quality":
        // Тот же «Аудит», но сразу вкладка «Качество»: помощник не должен гадать, где переключатель.
        closeSettings(); qualityHotkey(); r.ok = true; break;
      case "settings":
        r.ok = openSettings2(arg || "Оформление"); break;
      case "update":
        closeSettings();
        if (!updBridge()) { toast("окно обновлений есть в Ruin-DE.exe", "warn"); break; }
        updDialog(); r.ok = true; break;
      case "close":
        closeSettings(); r.ok = true; break;
      default:
        r.err = "неизвестное действие";
    }
    if (r.msg) status(r.msg);
    if (helpUI.ui) helpRender();
    return r;
  }

  // Снимок окна помощника для самопроверки: считает настоящие узлы DOM, а не то, что
  // должно было получиться. rows=0 при открытом окне означало бы пустой список.
  function helpInfo() {
    var H = RH(), t = helpTopic();
    // .hlist в окне два: первый — советы по ситуации, второй — список тем.
    var lists = document.querySelectorAll("#helpBody .hlist");
    var ft = document.querySelector(".dialog .foot");
    return {
      foot: ft ? Math.round(ft.getBoundingClientRect().height) : 0,
      module: !!H, open: !$("overlay").hidden && !!$("helpBody"),
      topics: H ? H.stats().topics : 0, groups: H ? H.stats().groups : 0,
      steps: H ? H.stats().steps : 0,
      nav: document.querySelectorAll(".dialog nav div").length,
      rows: document.querySelectorAll("#helpBody .hprow").length,
      card: t ? t.title : "", cardId: t ? t.id : "", cardSteps: t ? t.steps.length : 0,
      acts: document.querySelectorAll("#helpBody .hacts .btn").length,
      search: !!$("helpQ"), q: helpUI.q, group: helpUI.group,
      advice: lists.length ? lists[0].querySelectorAll(".hprow").length : 0,
      count: ($("helpCount") || {}).textContent || "",
    };
  }

  // Настройки из помощника: окно одно, поэтому сначала закрываем помощь, потом открываем
  // нужную страницу. Страницы, которой нет в SET_PAGES, — это не «открылось», а ошибка.
  function openSettings2(page) {
    var want = String(page || "");
    if (want && SET_PAGES.indexOf(want) < 0) return false;
    closeSettings();
    openSettings(want || undefined);
    return true;
  }

  /* --------------------------------------------------------- окно настроек */
  var SET_PAGES = ["Оформление", "Курсор", "Редактор", "Клавиши", "О программе"];
  var setPage = "Оформление";

  function rowBox(parent, title, hint) {
    var r = el("div", "row"), l = el("div", "lbl");
    l.appendChild(el("b", null, title));
    if (hint) l.appendChild(el("span", null, hint));
    r.appendChild(l);
    var c = el("div", "ctl");
    r.appendChild(c);
    parent.appendChild(r);
    return c;
  }
  function segRow(parent, title, hint, opts, cur, set) {
    var c = rowBox(parent, title, hint), s = el("div", "seg");
    opts.forEach(function (o) {
      var b = el("button", o.id === cur ? "on" : null, o.name);
      b.title = o.hint || o.name;
      b.onclick = function () { set(o.id); Array.prototype.forEach.call(s.childNodes, function (x) { x.classList.remove("on"); }); b.classList.add("on"); };
      s.appendChild(b);
    });
    c.appendChild(s);
    return c;
  }
  function rangeRow(parent, title, hint, min, max, step, val, fmt, set) {
    var c = rowBox(parent, title, hint), i = el("input");
    i.type = "range"; i.min = min; i.max = max; i.step = step; i.value = val;
    var out = el("span", "mono", fmt(val));
    i.oninput = function () { set(parseFloat(i.value)); out.textContent = fmt(i.value); };
    c.appendChild(i); c.appendChild(out);
  }
  function swatchRow(parent, title, hint, opts, cur, set, custom) {
    var c = rowBox(parent, title, hint);
    opts.forEach(function (o) {
      var b = el("button", "swatch" + (o.id === cur ? " on" : ""));
      b.title = o.name;
      b.style.background = o.css || (o.id === "accent" ? "linear-gradient(135deg,#2563eb,#0d9488)" : "repeating-conic-gradient(#808080 0 25%, #fff 0 50%)");
      b.onclick = function () {
        set(o.id);
        Array.prototype.forEach.call(c.querySelectorAll(".swatch"), function (x) { x.classList.remove("on"); });
        b.classList.add("on");
        if (custom) custom.value = o.css || "#2563eb";
      };
      c.appendChild(b);
    });
    if (custom) {
      custom.type = "color";
      custom.title = "свой цвет";
      custom.oninput = function () { set(custom.value); Array.prototype.forEach.call(c.querySelectorAll(".swatch"), function (x) { x.classList.remove("on"); }); };
      c.appendChild(custom);
    }
  }
  function checkRow(parent, title, hint, val, set) {
    var c = rowBox(parent, title, hint), i = el("input");
    i.type = "checkbox"; i.checked = !!val;
    i.onchange = function () { set(i.checked); };
    c.appendChild(i);
  }

  function closeSettings() {
    $("overlay").hidden = true; $("overlay").innerHTML = "";
  }

  function openSettings(page) {
    if (page) setPage = page;
    var ov = $("overlay");
    ov.innerHTML = "";
    var dlg = el("div", "dialog");

    var head = el("div", "head");
    head.appendChild(el("h3", null, "Настройки"));
    head.appendChild(el("span", "grow"));
    head.appendChild(el("span", "hint", "всё хранится локально, между запусками"));
    var x = el("button", "icon");
    x.title = "Закрыть — Esc";
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = closeSettings;
    head.appendChild(x);
    dlg.appendChild(head);

    var body = el("div", "body"), nav = el("nav"), pageEl = el("div", "page");
    SET_PAGES.forEach(function (p) {
      var n = el("div", p === setPage ? "on" : null, p);
      n.onclick = function () { setPage = p; openSettings(); };
      nav.appendChild(n);
    });
    body.appendChild(nav);
    body.appendChild(pageEl);
    dlg.appendChild(body);

    var foot = el("div", "foot");
    var reset = el("button", "btn", "Сбросить всё");
    reset.onclick = function () {
      CFG = JSON.parse(JSON.stringify(DEFAULTS));
      applyTheme(); saveCfg(); openSettings();
      toast("настройки сброшены");
    };
    var ok = el("button", "btn primary", "Готово");
    ok.onclick = closeSettings;
    foot.appendChild(reset);
    foot.appendChild(el("span", "grow"));
    var info = el("span", "hint", S.arc ? "" : "архив не открыт");
    foot.appendChild(info);
    foot.appendChild(ok);
    dlg.appendChild(foot);

    renderSetPage(pageEl);
    ov.appendChild(dlg);
    ov.hidden = false;
    ov.onclick = function (e) { if (e.target === ov) closeSettings(); };
  }

  // Блок «свой курсор» на странице «Курсор»: кнопка выбора файла, превью, по которому кликают
  // по острию, и две готовые привязки. Никаких правок реестра и системной схемы — CSS-курсор
  // живёт только в этом окне, о чём прямо сказано в подсказке.
  function cursorBlock(host) {
    var C = RC();
    var has = !!CUR.img;

    var pick = rowBox(host, "Картинка", "png, gif, bmp, webp, jpg, ico — сторона до " + (C ? C.MAXD : 96) + " px");
    var btn = el("button", "btn", "Загрузить картинку…");
    btn.title = "файл читается страницей и хранится в настройках, на диск ничего не пишем";
    btn.onclick = function () { $("curFile").click(); };
    pick.appendChild(btn);
    var pic = el("span", "pill" + (has ? "" : " warn"),
      has ? CUR.w + "×" + CUR.h + " px" : (CUR.err || "не загружена"));
    pick.appendChild(pic);
    if (has) {
      var del = el("button", "btn ghost", "Убрать");
      del.title = "удалить картинку из настроек";
      del.onclick = function () { cursorClearPic(); };
      pick.appendChild(del);
    }
    if (has) pick.appendChild(el("span", "hint", (CUR.name || "") + " · хранится в настройках"));

    var box = rowBox(host, "Остриё", "кликните по картинке там, где кончик указателя");
    if (!has) {
      box.appendChild(el("span", "hint", "сначала загрузите картинку"));
      host.appendChild(el("div", "hint",
        "Курсор меняется только в окне Ruin DE: системную схему Windows страница не трогает. " +
        "У .ico и .cur их собственное остриё не читается — поставьте его кликом."));
      return;
    }
    var z = Math.max(2, Math.floor(132 / Math.max(1, Math.min(CUR.w, CUR.h))));
    var prev = el("div", "curprev");
    var cv = document.createElement("canvas");
    cv.width = CUR.w * z; cv.height = CUR.h * z;
    var g = cv.getContext && cv.getContext("2d");
    if (g) {
      try {
        g.imageSmoothingEnabled = false;
        g.drawImage(CUR.img, 0, 0, cv.width, cv.height);
      } catch (e) { /* картинка уже проверена, а без превью курсор всё равно работает */ }
    }
    prev.appendChild(cv);
    var dot = el("i");
    prev.appendChild(dot);
    prev.title = "клик = куда смотрит курсор";
    prev.onclick = function (ev) {
      var r = (cv.getBoundingClientRect && cv.getBoundingClientRect()) || prev.getBoundingClientRect();
      if (!C || !r.width || !r.height) return;
      CFG.cursorHotX = Math.round(C.clampFrac((ev.clientX - r.left) / r.width) * 1000) / 1000;
      CFG.cursorHotY = Math.round(C.clampFrac((ev.clientY - r.top) / r.height) * 1000) / 1000;
      saveCfg(); applyTheme(); mark();
    };
    var coord = el("span", "mono");
    // Подсветка пресета: активна та кнопка, чья точка ближайшая к тому, что выбрали кликом.
    function mark() {
      dot.style.left = (CFG.cursorHotX * 100).toFixed(1) + "%";
      dot.style.top = (CFG.cursorHotY * 100).toFixed(1) + "%";
      var hs = C ? C.hotspot(CFG.cursorHotX, CFG.cursorHotY, CUR.w, CUR.h) : null;
      coord.textContent = hs ? hs.x + "," + hs.y + " px" : "—";
      var near = C ? C.anchorNear(CFG.cursorHotX, CFG.cursorHotY).id : "";
      Array.prototype.forEach.call(box.querySelectorAll(".seg button"), function (b) {
        b.classList.toggle("on", b.dataset.hot === near);
      });
    }
    var s = el("div", "seg");
    CUR_HOT.forEach(function (h) {
      var b = el("button", null, h.name);
      b.dataset.hot = h.id;
      b.title = (C ? (C.anchor(h.id).fx * 100) + "% × " + (C.anchor(h.id).fy * 100) + "%" : h.name);
      b.onclick = function () {
        var a = C ? C.anchor(h.id) : { fx: 0, fy: 0 };
        CFG.cursorHotX = a.fx; CFG.cursorHotY = a.fy;
        saveCfg(); applyTheme(); mark(); status("остриё: " + h.name);
      };
      s.appendChild(b);
    });
    box.appendChild(prev);
    box.appendChild(s);
    box.appendChild(coord);
    box.appendChild(el("span", "hint", "курсор в окне · не в Windows"));
    mark();
    host.appendChild(el("div", "hint",
      "Ползунок «Размер» тянет картинку вместе с остриём: доли сохраняются, поэтому центр остаётся центром. " +
      "Если движок не смог взять файл, вместо него покажется тонкая стрелка — окно не останется без курсора."));
  }

  function renderSetPage(host) {
    if (setPage === "Оформление") {
      segRow(host, "Тема", "Ctrl+T листает темы по кругу", themeList(), CFG.theme,
        function (v) { CFG.theme = v; applyTheme(); saveCfg(); });
      swatchRow(host, "Акцент", "кнопки, выделения, классы в дереве", ACCENTS, CFG.accent,
        function (v) { CFG.accent = v; applyTheme(); saveCfg(); }, null);
      rangeRow(host, "Интерфейс", "размер подписей и кнопок, он же «UI» в статус-баре", 12, 17, .5, CFG.uifs, function (v) { return v + " px"; },
        function (v) { CFG.uifs = v; applyTheme(); saveCfg(); });
      rangeRow(host, "Код", "редактор, байткод и диффы, он же «Код» в статус-баре", 11, 18, .5, CFG.fs, function (v) { return v + " px"; },
        function (v) { CFG.fs = v; applyTheme(); saveCfg(); });
      segRow(host, "Плотность", "отступы строк, кнопок и карточек", DENSITIES, CFG.density, function (v) { CFG.density = v; applyTheme(); saveCfg(); });
      checkRow(host, "Перенос длинных строк", "иначе код листается вбок", CFG.wrap, function (v) { CFG.wrap = v; if (S.sel) show(); saveCfg(); });
    } else if (setPage === "Курсор") {
      segRow(host, "Форма", "рисуется на лету, действует только в окне Ruin DE", CURSORS, CFG.cursor,
        function (v) {
          CFG.cursor = v; applyTheme(); saveCfg();
          if (v === "img") { openSettings(); if (CUR.err) toast("свой курсор: " + CUR.err, "warn"); }
        });
      if (CFG.cursor === "img") cursorBlock(host);
      rangeRow(host, "Размер", "100 % ≈ обычный", 80, 240, 10, CFG.cursorSize, function (v) { return v + " %"; },
        function (v) { CFG.cursorSize = v; applyTheme(); saveCfg(); });
      swatchRow(host, "Цвет", "обводка подбирается сама под контраст", CURSOR_COLORS, CFG.cursorColor,
        function (v) { CFG.cursorColor = v; if (CFG.cursor === "sys") { CFG.cursor = "thin"; } applyTheme(); saveCfg(); },
        null);
      var c = rowBox(host, "Свой цвет", "палитра Windows");
      var cu = el("input");
      cu.type = "color";
      cu.value = /^#[0-9a-f]{6}$/i.test(CFG.cursorColor) ? CFG.cursorColor : "#2563eb";
      cu.oninput = function () { CFG.cursorColor = cu.value; if (CFG.cursor === "sys") CFG.cursor = "thin"; applyTheme(); saveCfg(); };
      c.appendChild(cu);
      c.appendChild(el("span", "hint", CFG.cursor === "sys" ? "сейчас выбран системный курсор — форма включится сама" : "применено"));
    } else if (setPage === "Редактор") {
      checkRow(host, "Правка включена при открытии", "иначе — карандаш в доке сверху или Ctrl+E", CFG.editDefault,
        function (v) { CFG.editDefault = v; saveCfg(); });
      checkRow(host, "Номера строк в редакторе", "слева от поля ввода", CFG.gutter,
        function (v) { CFG.gutter = v; if (S.sel) show(); saveCfg(); });
      checkRow(host, "Спрашивать перед закрытием архива", "если есть несохранённые правки", CFG.confirmClose,
        function (v) { CFG.confirmClose = v; saveCfg(); });
      var n = Object.keys(S.edits).length;
      var cc = rowBox(host, "Правки в текущем архиве", "держатся в памяти, пока архив открыт", null);
      cc.appendChild(el("span", "pill" + (n ? " warn" : ""), n ? pl(n, "файл", "файла", "файлов") : "нет"));
      if (n) {
        var b = el("button", "btn", "Отменить все");
        b.onclick = function () { S.edits = Object.create(null); S.cache = Object.create(null); buildTree(); show(); markChips(); saveCfg(); openSettings(); toast("все правки отменены"); };
        cc.appendChild(b);
      }
    } else if (setPage === "Клавиши") {
      var t = el("table", "keys");
      [["Ctrl+O", "открыть jar / war / zip / class"], ["Ctrl+F", "фокус в «найти в тексте»"], ["Ctrl+Shift+F", "фокус в поиске по дереву"],
      ["Ctrl+E", "режим правки вкл/выкл (карандаш в доке)"],
      ["Ctrl+S", "сохранить правку текущего файла"], ["Ctrl+B", "собрать jar с правками ресурсов"],
      ["Ctrl+W", "закрыть текущую вкладку файла"], ["Ctrl+K", "закрыть архив (правки спрошу)"], ["Ctrl+T", "следующая тема"],
      ["Ctrl+H", "главный экран / назад к архиву"], ["Ctrl+,", "настройки"], ["F1", "помощник — что делать, если запутались"],
      ["Alt+↓ / Alt+↑", "панель под редактором: показать / спрятать"],
      ["Alt+P", "декомпилятор ↔ свой проект"], ["Alt+G", "декомпилятор ↔ градиент"],
      ["Alt+A", "декомпилятор ↔ аудит jar — проверка на вредоносный код"],
      ["Alt+Q", "аудит jar — вкладка «Качество»: оценки по категориям и список находок"],
      ["Ctrl+1", "режим «Исходник» — только код"], ["Ctrl+2", "режим «Split + Байткод» — код и дизассемблер рядом"], ["Ctrl+7", "режим «Сравнить» со вторым архивом"],
      ["Ctrl+3 … Ctrl+6", "вид в панели: класс, строки, зависимости, правки"],
      ["Esc", "закрыть настройки / сбросить поиск"], ["Tab", "в редакторе — 4 пробела"]]
        .forEach(function (p) {
          var r = el("tr");
          var a = el("td"), k = el("span", "kbd", p[0]);
          a.appendChild(k);
          r.appendChild(a);
          r.appendChild(el("td", null, p[1]));
          t.appendChild(r);
        });
      host.appendChild(t);
      host.appendChild(el("div", "hint", "В редакторе Ctrl+S пишет правку в память архива; на диске оказывается только экспорт."));
    } else {
      var env = window.RUIN_ENV || { host: "браузер" };
      var box = rowBox(host, "Ruin DE [ Beta ]", null);
      box.appendChild(el("span", "pill", "движок " + R.version));
      box.appendChild(el("span", "pill", "оболочка: " + (env.host || "браузер")));
      box.appendChild(el("span", "pill", R.version.replace("-", " ")));
      host.appendChild(el("div", "hint",
        "Своё: constant pool, разбор байткода по JVMS, эвристическая сборка блоков, свой ZIP-читатель и свой компоновщик архивов. " +
        "Компиляции нет: правка меняет текст, .class остаются как в оригинале."));
      var who = rowBox(host, "Ruin Studio", null);
      who.appendChild(tgLink("tgmini"));
      who.appendChild(el("span", "hint", "автор "));
      who.appendChild(el("b", null, "@feather_off"));
      // Обновления: здесь только переключатели, сами действия — в окне по чипу в шапке.
      var up = rowBox(host, "Обновления", "GitHub Releases своей программы: оболочка сверяет версию и качает по кнопке");
      if (updBridge()) {
        up.appendChild(el("span", "pill" + (U.hasUpdate ? " warn" : " ok"),
          updHead() || ("актуальна · " + (U.current || ""))));
        var ob = el("button", "btn glass", U.hasUpdate ? "Открыть окно" : "Проверить сейчас");
        ob.onclick = function () { updDialog(); };
        up.appendChild(ob);
      } else {
        up.appendChild(el("span", "hint", "в браузере обновлений нет: подменять exe должно приложение"));
      }
      checkRow(host, "Проверять при запуске", "тихий запрос при открытии окна; частота — ниже", CFG.autoUpdate,
        function (v) { CFG.autoUpdate = v; saveCfg(); });
      var rc = rowBox(host, "Канал", "репозиторий с релизами; пусто — как задано в сборке");
      var ri = el("input");
      ri.type = "text";
      ri.value = CFG.updateRepo || "";
      ri.placeholder = "Featheroff/Ruin-DE";
      ri.onchange = function () {
        CFG.updateRepo = ri.value.trim();
        saveCfg();
        toast("канал: " + (CFG.updateRepo || "по умолчанию"));
      };
      rc.appendChild(ri);
      rc.appendChild(el("span", "hint", "свои релизы — только свой репозиторий"));
      checkRow(host, "Бета-канал", "считать предварительные релизы (prerelease) обновлением, а не просто показывать в списке", CFG.updateBeta,
        function (v) {
          CFG.updateBeta = v;
          saveCfg();
          toast(v ? "бета-канал включён" : "бета-канал выключен");
          updCheck(false);
        });
      segRow(host, "Тихая проверка", "как часто спрашивать GitHub в фоне; кнопка «Проверить» всегда идёт в сеть",
        [{ id: 0, name: "каждый запуск", hint: "запрос при каждом открытии окна" },
        { id: 24, name: "раз в сутки", hint: "не чаще раза в сутки — GitHub даёт 60 запросов в час без токена" },
        { id: 168, name: "раз в неделю" }],
        CFG.updateEvery, function (v) {
          CFG.updateEvery = v;
          saveCfg();
          toast("тихая проверка: " + (v <= 0 ? "каждый запуск" : v >= 168 ? "раз в неделю" : "раз в сутки"));
        });
      var st = window.RuinApp ? window.RuinApp.info() : { entries: 0, classes: 0 };
      var kvbox = rowBox(host, "Что сейчас открыто", null);
      kvbox.appendChild(el("span", "pill", st.entries ? pl(st.entries, "запись", "записи", "записей") : "пусто"));
      kvbox.appendChild(el("span", "pill", st.classes ? pl(st.classes, "класс", "класса", "классов") : "—"));
      if (env.html) host.appendChild(el("div", "hint", "страница: " + env.html));
      if (env.data) host.appendChild(el("div", "hint", "данные: " + env.data));
    }
  }

  function markChips() {
    [["chipLines", "optLines"], ["chipSynth", "optSynth"]].forEach(function (p) {
      var w = $(p[0]), i = $(p[1]);
      if (w && i) w.classList.toggle("on", !!i.checked);
    });
    var re = $("railEdit");
    if (re) re.classList.toggle("on", !!S.edit);
    var ne = $("nedit");
    var n = Object.keys(S.edits).length;
    if (ne) { ne.textContent = n || ""; ne.classList.toggle("zero", !n); }
    var tab = document.querySelector('.tab[data-t="edit"]');
    if (tab) tab.classList.toggle("dirty", !!n);
    var rv = $("btnRevertAll");
    if (rv) rv.disabled = !n;
    var cnt = $("chipCount");
    if (cnt) cnt.firstChild.textContent = S.arc ? pl(S.arc.entries.length, "запись", "записи", "записей") : "—";
    markFileTabs();
  }

  /* ------------------------------------------------------------ загрузка файла */

  function loadFile(file, second) {
    if (!file) return;
    status("читаю " + file.name + " …");
    file.arrayBuffer().then(function (buf) {
      return R.openArchive(new Uint8Array(buf), file.name);
    }).then(function (arc) {
      if (second) {
        S.arc2 = arc; S.name2 = file.name;
        S.idx2 = indexFiles(arc);
        setHome(false); buildTree(); setBottom(true, "cmp");
        $("projName").textContent = S.name + " ↔ " + file.name;
        status("сравнение: " + S.name + " ↔ " + file.name);
        return;
      }
      var wasCompare = S.wantCmp;
      S.wantCmp = false;
      var wasAudit = S.wantAudit;
      S.wantAudit = false;
      var wasQuality = S.wantQuality;
      S.wantQuality = false;
      setOpened(arc, file.name);
      buildTree();
      if (arc.kind === "class" && arc.primary) pick(arc.primary); else show();
      status("открыт " + file.name);
      if (wasCompare) { status("теперь второй архив — для вкладки «Сравнение»"); $("file2").click(); }
      // Кнопка «Проверка плагина на вредоносный код» с главного экрана: файл выбрали —
      // сами уводим в аудит и считаем паспорт, человеку не нужно ничего искать руками.
      else if (wasAudit) { auditStart(); }
      else if (wasQuality) { qualityStart(); }
    }).catch(function (err) {
      status("не читается: " + (err && err.message || err), "bad");
      $("pane").innerHTML = '<div class="note bad">Ошибка разбора: ' + esc(err && err.message || err) + "</div>";
    });
  }

  // Единая точка «архив открыт»: состояние, кнопки, счётчики.
  function setOpened(arc, name) {
    S.arc = arc; S.name = name; S.bytes = arc ? arc.bytes : null;
    S.cache = Object.create(null); S.edits = Object.create(null);
    S.sel = null; S.arc2 = null; S.idx2 = null;
    S.open = []; S.bottom = false; S.split = false; S.tab = S.tab === "cmp" ? "dis" : S.tab;
    S.edit = !!CFG.editDefault;
    bufCache = Object.create(null);
    S.jdmap = null;
    // Паспорт привязан к конкретным байтам: сменился архив — старые хэши и вердикт врали бы.
    AUD.rep = null; AUD.repB = null; AUD.diff = null; AUD.rows = null; AUD.hits = null;
    AUD.err = ""; AUD.open = ""; AUD.scan = null;
    document.body.classList.remove("bottom-open");
    document.body.classList.remove("split-open");
    ["search", "exportZip", "compare", "btnClose", "btnJar", "exportJava", "btnCheck", "railTree", "btnRefreshTree"].forEach(function (id) {
      var b = $(id);
      if (b) b.disabled = !arc;
    });
    $("search").value = ""; S.filter = "";
    $("find").value = ""; S.find = "";
    $("btnEdit").checked = S.edit;
    $("drop").classList.remove("hot");
    S.home = !arc;
    document.body.classList.toggle("home-mode", atHome());
    prog(0);
    markChips(); updateSrcname(); updateStats(); updateChips();
  }

  // Закрыть открытый архив: всё, что было в памяти (включая правки), забывается.
  function closeArchive(quiet) {
    if (!S.arc) { status("архив и так закрыт"); return false; }
    var n = Object.keys(S.edits).length;
    if (n && !quiet && CFG.confirmClose &&
      !confirm("Правок: " + n + ". Они держатся только в памяти — после закрытия пропадут.\nЗакрыть архив?")) return false;
    var name = S.name;
    setOpened(null, "");
    buildTree();
    show();
    status("закрыт " + name + (n ? " · отменено правок: " + n : ""));
    toast("«" + name + "» закрыт" + (n ? " · правки (" + n + ") не сохранены" : ""), n ? "warn" : "");
    return true;
  }

  // Хлебные крошки: архив › путь внутри него — путь показываем целиком, как в IDE.
  function updateSrcname() {
    var n = $("srcname");
    if (!n) return;
    if (!S.arc) { n.textContent = "файл не открыт"; n.title = "Путь к файлу в архиве"; return; }
    n.textContent = S.sel ? S.sel.name : "выберите файл в дереве";
    n.title = S.sel ? S.sel.name + (S.edits[S.sel.name] != null ? " — изменён" : "") : S.name;
  }

  // Чипы дока, хлебные крошки и заголовок панели проекта.
  function updateChips() {
    var base = String(S.name || "").replace(/\.(jar|war|zip|ear|aar|class)$/i, "");
    var proj = $("projName"), kind = $("projKind"), side = $("sideTitle"), jar = $("jarChip");
    var crumb = $("crumbJar"), dot = $("crumbDot");
    if (crumb) { crumb.textContent = S.arc ? S.name : "архив не открыт"; crumb.title = S.name || ""; }
    if (dot) dot.classList.toggle("off", !S.arc);
    if (proj) proj.textContent = S.arc ? S.name : "нет архива";
    if (kind) {
      kind.textContent = !S.arc ? "—" : S.arc.kind === "class" ? "class" :
        /\.war$/i.test(S.name) ? "war" : /\.ear$/i.test(S.name) ? "ear" :
        /\.aar$/i.test(S.name) ? "aar" : /\.zip$/i.test(S.name) ? "zip" : "jar";
      kind.title = S.arc ? pl(classesIn(S.arc).length, "класс", "класса", "классов") + " · " +
        pl(S.arc.entries.length, "запись", "записи", "записей") : "формат архива";
    }
    if (side) side.textContent = S.arc ? base : "нет проекта";
    if (jar) jar.textContent = S.arc ? base + "-ruin.jar" : "нет jar";
  }

  function updateStats() {
    if (!S.arc) { $("stats").textContent = ""; return; }
    $("stats").textContent = pl(classesIn(S.arc).length, "класс", "класса", "классов") + " · " +
      pl(S.arc.entries.length, "запись", "записи", "записей");
  }

  function classesIn(arc) { return arc.classes || arc.entries.filter(function (e) { return /\.class$/i.test(e.name) && !e.dir; }); }
  function indexFiles(arc) {
    var out = Object.create(null), src = arc.zip && arc.zip.length ? arc.zip : arc.entries;
    src.forEach(function (z) {
      if (z.dir) return;
      out[z.name] = { name: z.name, size: z.usize != null ? z.usize : z.size, csize: z.csize, crc: z.crc, method: z.method };
    });
    return out;
  }

  /* ------------------------------------------------------------------- дерево */

  function kindOf(name) { return /\.class$/i.test(name) ? "cls" : "res"; }

  function buildTree() {
    if (S.shell === "proj") { projTree(); return; }
    var host = $("tree");
    host.innerHTML = "";
    if (!S.arc) { host.appendChild(el("div", "empty", "Файл не выбран.")); markChips(); return; }
    var mode = $("sort").value;
    var entries = S.arc.entries.filter(function (e) { return !e.dir; });
    if (S.filter) {
      var q = S.filter.toLowerCase();
      entries = entries.filter(function (e) { return e.name.toLowerCase().indexOf(q) >= 0; });
    }
    if (mode === "flat" || mode === "size") {
      if (mode === "size") entries = entries.slice().sort(function (a, b) { return b.size - a.size; });
      else entries = entries.slice().sort(function (a, b) { return a.name < b.name ? -1 : 1; });
      var box = el("div");
      entries.forEach(function (e) { box.appendChild(row(e, 0)); });
      host.appendChild(box);
      return;
    }
    var root = { dirs: Object.create(null), files: [] };
    entries.forEach(function (e) {
      var parts = e.name.split("/"), node = root;
      for (var i = 0; i < parts.length - 1; i++) {
        var d = node.dirs[parts[i]] || (node.dirs[parts[i]] = { dirs: Object.create(null), files: [], name: parts[i] });
        node = d;
      }
      node.files.push(e);
    });
    host.appendChild(branch(root, 0));
  }

  function branch(node, depth) {
    var box = el("div", "fold open");
    Object.keys(node.dirs).sort().forEach(function (nm) {
      var wrap = el("div", "fold open");
      var head = el("div", "node");
      head.appendChild(el("span", "tw", "▾"));
      head.appendChild(el("span", "nm", nm + "/"));
      head.onclick = function () { wrap.classList.toggle("open"); head.firstChild.textContent = wrap.classList.contains("open") ? "▾" : "▸"; };
      wrap.appendChild(head);
      var kids = el("div", "kids");
      kids.appendChild(branch(node.dirs[nm], depth + 1));
      wrap.appendChild(kids);
      box.appendChild(wrap);
    });
    node.files.sort(function (a, b) { return a.name.split("/").pop() < b.name.split("/").pop() ? -1 : 1; })
      .forEach(function (e) { box.appendChild(row(e, depth)); });
    return box;
  }

  function row(e, depth) {
    var nm = e.name.split("/").pop();
    var n = el("div", "node " + kindOf(e.name));
    n.dataset.name = e.name;
    n.appendChild(el("span", "tw", ""));
    var dot = el("span", "dot " + kindOf(e.name));
    n.appendChild(dot);
    n.appendChild(el("span", "nm", nm));
    if (S.edits[e.name] != null) n.appendChild(el("span", "mod", "●"));
    n.appendChild(el("span", "sz", kb(e.size)));
    n.title = e.name + (S.edits[e.name] != null ? " — изменён" : "");
    n.onclick = function () { pick(e, n, dot); };
    if (S.sel && S.sel.name === e.name) n.classList.add("on");
    return n;
  }

  function touchKind(e, cls) {
    var n = document.querySelector('.node[data-name="' + cssEsc(e.name) + '"] .dot');
    if (n) n.className = "dot " + cls;
  }
  function cssEsc(s) { return String(s).replace(/["\\]/g, "\\$&"); }

  function pick(e, node, dot) {
    S.sel = e;
    openTab(e.name);
    Array.prototype.forEach.call(document.querySelectorAll(".node.on"), function (n) { n.classList.remove("on"); });
    if (node) node.classList.add("on");
    else {
      var q = document.querySelector('.node[data-name="' + cssEsc(e.name) + '"]');
      if (q) q.classList.add("on");
    }
    show();
  }

  /* -------------------------------------------------------------- разбор класса */

  function parsed(e) {
    var key = e.name;
    if (S.cache[key]) return S.cache[key];
    var rec = { e: e };
    try {
      rec.cls = R.parseClass(bytesOf(e));
      rec.ok = rec.cls.ok !== false;
    } catch (err) {
      rec.err = err.message || String(err);
      rec.cls = null;
    }
    if (!rec.ok && rec.cls && !rec.err) rec.err = rec.cls.error || "класс не разобран";
    if (rec.ok) touchKind(e, rec.cls.isInterface ? "ifc" : rec.cls.isEnum ? "enum" : rec.cls.record ? "rec" : "cls");
    else touchKind(e, "bad");
    S.cache[key] = rec;
    return rec;
  }

  var bufCache = Object.create(null);
  function bytesOf(e) {
    if (bufCache[e.name]) return bufCache[e.name];
    var u8 = readEntry(e);
    bufCache[e.name] = u8;
    return u8;
  }
  // Центральный каталог уже прочитан движком; локальный заголовок даёт смещение данных.
  function readEntry(e) {
    if (e._u8) return e._u8;
    var arc = S.arc || S.arc2, u8 = arc.bytes;
    if (e.data) return e.data;
    if (e._u8) return e._u8;
    var z = zipOf(arc, e.name);
    if (!z) throw new Error("запись не найдена в архиве");
    var at = R.localDataOffset(u8, z), raw = u8.subarray(at, at + z.csize);
    e._u8 = z.method === 0 ? raw : R.inflateRaw(raw, z.usize);
    return e._u8;
  }
  function zipOf(arc, name) {
    if (!arc._zmap) {
      arc._zmap = Object.create(null);
      (arc.zip || []).forEach(function (z) { arc._zmap[z.name] = z; });
    }
    return arc._zmap[name];
  }

  function sourceOf(rec) {
    if (rec.src) return rec.src;
    if (!rec.cls) return { text: "", notes: [], stats: {} };
    var r = R.decompile(rec.cls, { source: S.name, lineNumbers: S.opts.lines, showSynthetic: S.opts.synth, brand: "Ruin DE " + R.version });
    rec.src = r;
    return r;
  }

  /* ---------------------------------------------------------------- вкладки */

  // Вкладки открытых файлов — как в редакторе: имя и крестик. S.open хранит порядок открытия.
  function openTab(name) {
    if (S.open.indexOf(name) < 0) S.open.push(name);
    while (S.open.length > 24) S.open.shift();
  }

  function closeTab(name) {
    var at = S.open.indexOf(name);
    if (at < 0) return;
    S.open.splice(at, 1);
    if (S.sel && S.sel.name === name) {
      var next = S.open[Math.min(at, S.open.length - 1)];
      S.sel = next ? findEntry(next) : null;
    }
    show();
  }

  function markFileTabs() {
    Array.prototype.forEach.call(document.querySelectorAll(".ft"), function (t) {
      var name = t.dataset.name;
      t.classList.toggle("on", !!S.sel && S.sel.name === name);
      t.classList.toggle("mod", S.edits[name] != null);
    });
  }

  function updateFileTabs() {
    var box = $("ftabs");
    if (!box) return;
    box.innerHTML = "";
    if (!S.open.length) {
      box.appendChild(el("span", "ft-empty", "файлы не открыты — выберите класс в дереве справа"));
      return;
    }
    S.open.forEach(function (name) {
      var e = findEntry(name);
      var t = el("div", "ft");
      t.dataset.name = name;
      t.title = name + (S.edits[name] != null ? " — есть правки" : "");
      t.appendChild(el("span", "nm", name.split("/").pop()));
      var x = el("i", "x", "\u00d7");
      x.title = "Закрыть вкладку";
      x.onclick = function (ev) { ev.stopPropagation(); closeTab(name); };
      t.appendChild(x);
      t.onclick = function () { if (e) pick(e); };
      box.appendChild(t);
    });
  }

  // Что показано рядом с исходником: байткод — правой колонкой (split), остальные
  // виды — ящиком под редактором. open=false — свернуть всё, только источник.
  function setBottom(open, tab) {
    if (tab) S.tab = tab;
    S.split = !!open && S.tab === "dis";
    S.bottom = !!open && S.tab !== "dis";
    if (S.bottom) S.drawer = S.tab;
    document.body.classList.toggle("split-open", S.split);
    document.body.classList.toggle("bottom-open", S.bottom);
    markTab();
    showBottom();
  }

  // Кнопки режима в доке: исходник / split + байткод / сравнение.
  function setMode(mode) {
    if (mode === "src") { setBottom(false); show(); status("только исходник"); return "src"; }
    if (mode === "cmp") {
      if (!S.arc2) { setBottom(true, "cmp"); $("file2").click(); return "cmp"; }
      setBottom(true, "cmp"); status("сравнение архивов"); return "cmp";
    }
    setBottom(true, "dis");
    status(S.sel ? "split: исходник и байткод — " + S.sel.name.split("/").pop() : "split: выберите класс в дереве");
    return "dis";
  }

  // Текущий режим для самопроверки: home | src | dis (split) | вид в ящике.
  function modeOf() { return atHome() ? "home" : S.split ? "dis" : S.bottom ? S.tab : "src"; }

  function markTab() {
    var home = atHome();
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      t.classList.toggle("on", !home && S.tab === t.dataset.t && (S.bottom || S.split));
    });
    var h = $("btnHome");
    if (h) h.classList.toggle("on", home);
    var b = $("btnBottom");
    if (b) {
      b.style.transform = S.bottom ? "" : "rotate(180deg)";
      b.title = S.bottom ? "Свернуть панель — Alt+Стрелка вниз" : "Открыть панель — Alt+Стрелка вверх";
    }
    var src = $("vmSource"), spl = $("vmSplit"), cmp = $("vmCmp");
    if (src) src.classList.toggle("on", !home && !S.split && !S.bottom);
    if (spl) spl.classList.toggle("on", S.split && !home);
    if (cmp) cmp.classList.toggle("on", S.bottom && S.tab === "cmp" && !home);
    markFileTabs();
  }

  // Главный экран: пока архив не открыт (или пользователь нажал «Домой»).
  function atHome() { return S.home || !S.arc; }

  function setHome(on) {
    S.home = !!on;
    document.body.classList.toggle("home-mode", atHome());
    markChips();
    show();
  }

  // Кнопка «Домой» и Ctrl+H. В оболочке «Градиент» или «Проект» одного setHome(true) мало:
  // show() отдаёт pane своей вкладке, и экран не менялся бы — поэтому сначала возврат к
  // декомпилятору. Назад к архиву тумблер остаётся только там, где он и был нужен: главная
  // уже открыта, а архив загружен.
  function goHomeScreen() {
    if (atHome() && S.shell === "de" && S.arc) { setHome(false); return "назад к архиву"; }
    if (S.shell !== "de") setShell("de");
    setHome(true);
    return "главный экран";
  }

  function show() {
    markTab();
    var pane = $("pane");
    pane.innerHTML = "";
    // Экран градиента живёт своим DOM: как только pane перерисован во что-то другое,
    // ссылка на него уходит в null, чтобы RuinApp.gradient() не писал в мёртвые поля.
    if (S.shell !== "grad") gradUI = null;
    if (S.shell !== "audit") auditUI = null;
    if (S.shell === "grad") return gradView(pane);
    if (S.shell === "audit") return auditView(pane);
    if (S.shell === "proj") return projView(pane);
    if (atHome()) return homeView(pane);
    updateFileTabs();
    updateSrcname();
    var e = S.sel;
    $("exportJava").disabled = !e;
    $("btnCheck").disabled = !e;
    if (!e) overview(pane);
    else if (!/\.class$/i.test(e.name)) resource(pane, e);
    else {
      var rec = parsed(e);
      if (!rec.ok || !rec.cls) {
        pane.appendChild(el("div", "note bad", "Класс не разобрался: " + esc(rec.err || (rec.cls && rec.cls.error) || "нет данных")));
      } else {
        sourceView(pane, rec.cls, rec);
        counter("nstr", (rec.cls.strings || []).length);
        counter("ndep", (rec.cls.classes || []).length);
        var st = sourceOf(rec).stats || {};
        $("stats").textContent = pl(rec.cls.methods.length, "метод", "метода", "методов") + " · " +
          pl(rec.cls.fields.length, "поле", "поля", "полей") + " · циклов " + (st.loops || 0) +
          " · try " + (st.tries || 0) + " · switch " + (st.switches || 0) + " · goto " + (st.gotos || 0);
      }
    }
    showBottom();
    updateCaret();
  }

  // Байткод рисуется в правой колонке split, всё остальное — в ящике под редактором.
  function showBottom() {
    var box = $("bpane"), split = $("splitPane");
    if (box) box.innerHTML = "";
    if (split) split.innerHTML = "";
    if (atHome()) return;
    if (S.split) {
      if (!split) return;
      var se = S.sel;
      if (!se) { split.appendChild(el("div", "note", "Выберите класс в дереве — здесь появится байткод.")); return; }
      if (!/\.class$/i.test(se.name)) { split.appendChild(el("div", "note", "Это ресурс: байткода у него нет.")); return; }
      var sr = parsed(se);
      if (!sr.ok || !sr.cls) { split.appendChild(el("div", "note bad", "Класс не разобрался: " + esc(sr.err || "нет данных"))); return; }
      disView(split, sr.cls);
      return;
    }
    if (!S.bottom) return;
    if (S.tab === "cmp") return cmpView(box);
    if (S.tab === "edit") return editView(box);
    var e = S.sel;
    if (!e) { box.appendChild(el("div", "note", "Откройте файл — здесь появятся состав класса, строки и зависимости.")); return; }
    if (!/\.class$/i.test(e.name)) {
      box.appendChild(el("div", "note", "Это ресурс: constant pool и байткод бывают только у .class. Текст файла — в редакторе выше."));
      return;
    }
    var rec = parsed(e);
    if (!rec.ok || !rec.cls) {
      box.appendChild(el("div", "note bad", "Класс не разобрался: " + esc(rec.err || "нет данных")));
      return;
    }
    if (S.tab === "dis") disView(box, rec.cls);
    else if (S.tab === "info") infoView(box, rec.cls);
    else if (S.tab === "str") strView(box, rec.cls);
    else if (S.tab === "dep") depView(box, rec.cls);
  }

  /* ------------------------------------------- статус-бар: курсор, зум, проверка */

  // Позиция каретки — как в IDE. В режиме правки считаем из textarea, иначе — строки кода.
  function updateCaret() {
    var out = $("caret");
    if (!out) return;
    var ta = document.querySelector(".editor textarea");
    if (ta) {
      var upto = String(ta.value).slice(0, ta.selectionStart == null ? 0 : ta.selectionStart).split("\n");
      out.textContent = "Стр " + upto.length + ", Кол " + (upto[upto.length - 1].length + 1);
      out.title = "курсор в редакторе";
      return;
    }
    var pre = document.querySelector("#pane .code");
    if (pre && pre.childNodes.length) {
      out.textContent = "строк " + pre.childNodes.length;
      out.title = "строк в текущем виде";
    } else {
      out.textContent = "";
      out.title = "";
    }
  }

  function uiPercent() { return Math.round(CFG.uifs / DEFAULTS.uifs * 100); }

  // Ctrl+S внутри редактора пишет правку, снаружи — сохраняет файл на диск.
  function isEditor(node) { return !!node && String(node.tagName) === "TEXTAREA"; }

  // Самопроверка сравнивает вкладки по объёму содержимого — считаем от того контейнера, который рисовали.
  function measure(box, tab) {
    if (!box) return { tab: tab, chars: 0, rows: 0, cards: 0, notes: 0 };
    return {
      tab: tab, chars: (box.textContent || "").length,
      rows: box.querySelectorAll("table.t tr").length,
      cards: box.querySelectorAll(".card").length,
      notes: box.querySelectorAll(".note").length,
    };
  }

  function updateZoomChips() {
    var c = $("codeVal"), u = $("uiVal");
    if (c) c.textContent = CFG.fs + "px";
    if (u) u.textContent = uiPercent() + "%";
  }

  function zoomCode(step) {
    CFG.fs = Math.max(9, Math.min(26, Math.round((CFG.fs + step * 0.5) * 2) / 2));
    applyTheme(); saveCfg(); updateZoomChips();
    status("размер кода: " + CFG.fs + "px");
  }

  function zoomUi(step) {
    CFG.uifs = Math.max(11, Math.min(20, CFG.uifs + step));
    applyTheme(); saveCfg(); updateZoomChips();
    status("масштаб интерфейса: " + uiPercent() + "%");
  }

  // «Проверить»: честный прогон разбора текущего файла, отчёт в статусе и в панели «Класс».
  function checkFile() {
    var e = S.sel;
    if (!e) { status("сначала откройте файл"); return null; }
    if (!/\.class$/i.test(e.name)) {
      setBottom(true, "edit");
      status(e.name.split("/").pop() + " · " + (S.edits[e.name] != null ? "изменён" : "как в оригинале"));
      return { resource: true, edited: S.edits[e.name] != null };
    }
    var t0 = Date.now(), rec = parsed(e);
    if (!rec.ok || !rec.cls) {
      setBottom(true, "info");
      status("разбор не прошёл: " + (rec.err || "нет данных"), "bad");
      return { ok: false };
    }
    var r = sourceOf(rec), bad = (rec.cls.errors || []).length, notes = (r.notes || []).length;
    setBottom(true, "info");
    status("разбор ок · " + pl(rec.cls.methods.length, "метод", "метода", "методов") + " · " +
      pl(rec.cls.fields.length, "поле", "поля", "полей") + " · заметок " + notes +
      (bad ? " · предупреждений " + bad : "") + " · " + (Date.now() - t0) + " мс", bad ? "warn" : "");
    toast("проверка: " + e.name.split("/").pop() + " · заметок " + notes + (bad ? ", предупреждений " + bad : ""), bad ? "warn" : "");
    return { ok: true, notes: notes, errors: bad, methods: rec.cls.methods.length };
  }

  function counter(id, v) {
    var n = $(id);
    if (!n) return;
    n.textContent = v || "";
    n.classList.toggle("zero", !v);
  }

  function codeBlock(text) {
    var pre = el("pre", "code" + (CFG.wrap ? " wrap" : ""));
    var lines = String(text).split("\n");
    var q = S.find;
    lines.forEach(function (l, i) {
      var rowEl = el("div");
      if (S.opts.lines) {
        var g = el("span", "ln", String(i + 1));
        rowEl.appendChild(g);
      }
      var html = jd(l);
      if (q && l.toLowerCase().indexOf(q.toLowerCase()) >= 0) html = highlightFind(l, q);
      var s = el("span");
      s.innerHTML = html;
      rowEl.appendChild(s);
      pre.appendChild(rowEl);
    });
    return pre;
  }

  var KW_SRC = "\\b(public|protected|private|static|final|class|interface|enum|extends|implements|return|if|else|for|while|do|switch|case|default|break|continue|try|catch|finally|throw|throws|new|this|super|null|true|false|void|int|long|double|float|boolean|byte|char|short|import|package|synchronized|abstract|instanceof|record|var)\\b";
  var KW = new RegExp(KW_SRC, "g");
  function kw(chunk) { return esc(chunk).replace(KW, '<span class="kw">$1</span>'); }
  function hl(line) {
    var out = "", re = /("(?:\\.|[^"\\])*")|(\/\/.*$)|(\b\d[\d_.]*[lLfFdD]?\b)|(@[A-Za-z_$][\w$.]*)|(@interface)/g, last = 0, m;
    while ((m = re.exec(line))) {
      out += kw(line.slice(last, m.index));
      var t = m[0];
      out += '<span class="' + (m[1] ? "str" : m[2] ? "cmt" : m[3] ? "num" : "ann") + '">' + esc(t) + "</span>";
      last = m.index + t.length;
    }
    out += kw(line.slice(last));
    return out;
  }
  function kw(chunk) {
    return esc(chunk).replace(/<\/?(span|em)[^>]*>/g, "").length ? esc(chunk).replace(new RegExp(KW.source, "g"), '<span class="kw">$1</span>') : "";
  }
  function highlightFind(line, q) {
    var parts = String(line).split(new RegExp("(" + q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig"));
    return parts.map(function (p) { return p.toLowerCase() === q.toLowerCase() ? "<mark>" + esc(p) + "</mark>" : hl(p); }).join("");
  }

  function sourceView(pane, cls, rec) {
    var r = sourceOf(rec);
    if (S.edit) {
      var bar = el("div", "bar-edit");
      bar.appendChild(el("b", null, "правка"));
      var st = el("span", null, S.edits[rec.e.name] != null ? "изменён" : "как в оригинале");
      bar.appendChild(st);
      bar.appendChild(el("span", "hint", "заметки декомпилятора: " + (r.notes || []).length + " · Ctrl+S — запомнить, Ctrl+E — выйти из правки" +
        (/\.class$/i.test(rec.e.name) ? " · в «Собрать jar» эта правка не попадёт: там байткод, а здесь исходник — соберите его javac" : "")));
      bar.appendChild(el("span", "grow"));
      var bd = el("button", "btn", "различия");
      bd.onclick = function () { setBottom(true, "edit"); };
      bar.appendChild(bd);
      if (S.edits[rec.e.name] != null) {
        var br = el("button", "btn", "отменить файл");
        br.onclick = function () { revert(rec.e.name); };
        bar.appendChild(br);
      }
      pane.appendChild(bar);
      pane.appendChild(editorBox(rec.e.name, r.text, function (same) { st.textContent = same ? "как в оригинале" : "изменён"; }));
      return;
    }
    if ((r.notes || []).length) {
      var n = el("div", "note");
      n.innerHTML = "<b>заметки декомпилятора (" + r.notes.length + ")</b><br>" + r.notes.map(esc).join("<br>");
      pane.appendChild(n);
    }
    if ((cls.errors || []).length) {
      var b = el("div", "note bad");
      b.innerHTML = "<b>предупреждения разбора</b><br>" + cls.errors.map(esc).join("<br>");
      pane.appendChild(b);
    }
    pane.appendChild(codeBlock(r.text));
  }

  /* --------------------------------------------------------------- правки */

  // Базовый текст файла: для .class — восстановленный исходник, для ресурса — его текст.
  function originalText(e) {
    if (/\.class$/i.test(e.name)) return sourceOf(parsed(e)).text;
    return textOfEntry(e).text;
  }
  function textOfEntry(e) {
    var u8 = bytesOf(e);
    var text = e.text != null ? e.text : R.decodeSmart(u8);
    var isText = /[\x09\x0a\x0d\x20-\x7e]/.test(text.slice(0, 200)) && text.charCodeAt(0) !== 0xfffd;
    return { text: text, u8: u8, isText: isText };
  }
  function revert(name) {
    if (S.edits[name] == null) return;
    delete S.edits[name];
    paintModified(name);
    markChips(); updateSrcname();
    show();
    status("правка отменена: " + name.split("/").pop());
  }
  function paintModified(name) {
    var n = document.querySelector('.node[data-name="' + cssEsc(name) + '"]');
    if (!n) return;
    var has = S.edits[name] != null, m = n.querySelector(".mod"), sz = n.querySelector(".sz");
    if (has && !m && sz) n.insertBefore(el("span", "mod", "●"), sz);
    if (!has && m) m.remove();
    n.title = name + (has ? " — изменён" : "");
  }

  function editorBox(name, base, onState) {
    var box = el("div", "editor" + (S.edits[name] != null ? " dirty" : ""));
    var ta = el("textarea");
    ta.wrap = "off";
    ta.spellcheck = false;
    ta.value = S.edits[name] != null ? S.edits[name] : base;
    ta.setAttribute("aria-label", "исходник " + name);
    var g = CFG.gutter ? el("div", "gutter") : null;
    function gut() {
      if (!g) return;
      var n = ta.value.split("\n").length, s = [];
      for (var i = 1; i <= n; i++) s.push(i);
      g.textContent = s.join("\n");
    }
    function commit(quiet) {
      var t = ta.value, same = t === base;
      if (same) delete S.edits[name]; else S.edits[name] = t;
      box.classList.toggle("dirty", !same);
      paintModified(name); markChips(); updateSrcname();
      if (onState) onState(same);
      if (!quiet) status(same ? "файл совпадает с оригиналом" : "правка запомнена: " + name.split("/").pop());
      return !same;
    }
    var timer = null;
    ta.oninput = function () {
      gut();
      clearTimeout(timer);
      timer = setTimeout(function () { commit(true); }, 250);
    };
    ta.onblur = function () { clearTimeout(timer); commit(true); };
    ta.onscroll = function () { if (g) g.scrollTop = ta.scrollTop; };
    ta.onkeyup = ta.onclick = ta.onselect = function () { updateCaret(); };
    ta.onkeydown = function (ev) {
      if (ev.key === "Tab") {
        ev.preventDefault();
        var s = ta.selectionStart, e2 = ta.selectionEnd;
        ta.setRangeText("    ", s, e2, "end");
        clearTimeout(timer);
        timer = setTimeout(function () { gut(); commit(true); }, 250);
      } else if ((ev.ctrlKey || ev.metaKey) && ev.key && ev.key.toLowerCase() === "s") {
        ev.preventDefault();
        clearTimeout(timer);
        commit(false);
      }
    };
    gut();
    if (g) box.appendChild(g);
    box.appendChild(ta);
    return box;
  }

  function diffMid(A, B) {
    if (!A.length) return B.map(function (l) { return ["+", l]; });
    if (!B.length) return A.map(function (l) { return ["-", l]; });
    if (A.length * B.length > 900000) {
      return A.map(function (l) { return ["-", l]; }).concat(B.map(function (l) { return ["+", l]; }));
    }
    var n = A.length, m = B.length, dp = [], i, j;
    for (i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (j = m - 1; j >= 0; j--) {
      dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
    var out = [];
    i = 0; j = 0;
    while (i < n && j < m) {
      if (A[i] === B[j]) { out.push([" ", A[i]]); i++; j++; }
      else if (dp[i + 1][j] >= dp[i][j + 1]) { out.push(["-", A[i]]); i++; }
      else { out.push(["+", B[j]]); j++; }
    }
    while (i < n) out.push(["-", A[i++]]);
    while (j < m) out.push(["+", B[j++]]);
    return out;
  }

  function diffLines(a, b) {
    var A = String(a).split("\n"), B = String(b).split("\n"), p = 0, s = 0;
    while (p < A.length && p < B.length && A[p] === B[p]) p++;
    while (s < A.length - p && s < B.length - p && A[A.length - 1 - s] === B[B.length - 1 - s]) s++;
    var mid = diffMid(A.slice(p, A.length - s), B.slice(p, B.length - s));
    var hp = Math.min(p, 4), hs = Math.min(s, 4), rows = [], i;
    if (p - hp > 0) rows.push(["…", "совпадает " + pl(p - hp, "строка", "строки", "строк")]);
    for (i = p - hp; i < p; i++) rows.push([" ", A[i]]);
    rows = rows.concat(mid);
    for (i = A.length - s; i < A.length - s + hs; i++) rows.push([" ", A[i]]);
    if (s - hs > 0) rows.push(["…", "совпадает " + pl(s - hs, "строка", "строки", "строк")]);
    return {
      rows: rows,
      dels: mid.filter(function (x) { return x[0] === "-"; }).length,
      adds: mid.filter(function (x) { return x[0] === "+"; }).length,
    };
  }

  function diffBlock(a, b) {
    var d = diffLines(a, b), box = el("div", "diff");
    d.rows.forEach(function (r) {
      var cls = r[0] === "-" ? "del" : r[0] === "+" ? "add" : r[0] === "…" ? "skip" : "ctx";
      var pre = r[0] === " " ? "  " : r[0];
      box.appendChild(el("i", cls, r[0] === "…" ? r[1] : pre + " " + r[1]));
    });
    box._d = d;
    return box;
  }

  function editView(pane) {
    var names = Object.keys(S.edits);
    if (S.sel && S.edits[S.sel.name] != null) {
      var d0 = diffLines(originalText(S.sel), S.edits[S.sel.name]);
      pane.appendChild(noteHTML("note", "<b>" + esc(S.sel.name) + "</b> · +" + d0.adds + " −" + d0.dels +
        " · базой служит восстановленный текст, а не оригинальный .class"));
      pane.appendChild(diffBlock(originalText(S.sel), S.edits[S.sel.name]));
      return;
    }
    if (!names.length) {
      pane.appendChild(noteHTML("note", "Правок пока нет. Включите чип <b>правка в «Источнике»</b> (Ctrl+E), поправьте текст и нажмите Ctrl+S — " +
        "файл появится здесь и в «Экспорт zip»."));
      pane.appendChild(el("div", "card", "Классы не перекомпилируются: правка .java меняет только исходник. Текстовые ресурсы (plugin.yml, config.yml, MANIFEST.MF) можно вернуть обратно в архив кнопкой «Собрать jar»."));
      return;
    }
    var t = el("table", "t");
    t.appendChild(tr(null, ["файл", "+", "−", "размер", ""]));
    var ta = 0, td2 = 0;
    names.forEach(function (n) {
      var e = findEntry(n), base = "", d;
      try { base = e ? originalText(e) : ""; } catch (err) { }
      d = diffLines(base, S.edits[n]);
      ta += d.adds; td2 += d.dels;
      var row = tr(null, [n, "+" + d.adds, "−" + d.dels, kb(S.edits[n].length), "открыть"]);
      row.style.cursor = "pointer";
      row.onclick = function () { if (e) { pick(e); } };
      t.appendChild(row);
    });
    pane.appendChild(cardWith("изменённые файлы · " + pl(names.length, "файл", "файла", "файлов") + " · +" + ta + " −" + td2, t));
    var c = el("div", "card");
    c.appendChild(el("h4", null, "что дальше"));
    c.appendChild(el("div", null, "«Экспорт zip» кладёт в архив исходники уже с вашими правками. «Собрать jar» переносит правки текстовых файлов в копию архива — .class остаются оригинальными, поэтому компилировать их нужно обычным javac."));
    pane.appendChild(c);
  }

  var TG_URL = "https://t.me/feather_official";
  var TG_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.78 18.65l.28-4.18 7.68-6.92c.34-.31-.07-.46-.52-.19L7.74 12.1 3.6 10.75c-1.1-.35-1.13-1.1.23-1.62l15.14-5.83c.97-.35 1.86.23 1.51 1.68l-2.51 11.75c-.25 1.17-.97 1.45-1.98.99l-5.48-4.05-2.63 2.55c-.3.3-.55.55-1.1.55z"/></svg>';

  function tgLink(cls) {
    var a = el("a", cls);
    a.href = TG_URL; a.target = "_blank"; a.rel = "noreferrer";
    a.title = "Канал @feather_official — открывается в браузере";
    a.innerHTML = TG_SVG + "<span>t.me/feather_official</span>";
    return a;
  }

  /* Главный экран вместо пустой декомпиляции: чем платить, где клавиши, кто сделал. */
  function homeView(pane) {
    var box = el("section", "home");
    var orbs = el("div", "orbs");
    ["a", "b", "c"].forEach(function (k) { orbs.appendChild(el("i", k)); });
    box.appendChild(orbs);

    var hero = el("div", "hero");
    var top = el("div", "hero-top");
    var mark = el("div", "mark");
    mark.title = "Ruin DE [ Beta ]";
    top.appendChild(mark);
    var titles = el("div");
    var h1 = el("h1");
    h1.innerHTML = 'Ruin <b>DE</b> <span class="beta">Beta</span>';
    titles.appendChild(h1);
    titles.appendChild(el("p", "sub", "свой декомпилятор Java · движок " + R.version + " · без сервера и без сети"));
    top.appendChild(titles);
    top.appendChild(el("span", "grow"));
    top.appendChild(el("span", "ver", R.version.replace("-", " ")));
    hero.appendChild(top);

    hero.appendChild(el("p", "hero-lead",
      "Лёгкая среда для разбора плагинов Paper и Spigot. Откройте jar, war, zip или отдельный class — " +
      "исходник, байткод, строки и зависимости соберутся на месте. Можно и править: текст исходника и config-файлы, " +
      "а затем собрать патченный jar."));

    var act = el("div", "hero-actions");
    var b1 = el("button", "btn big primary");
    b1.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Открыть jar / war / zip</span>';
    b1.title = "Ctrl+O";
    b1.onclick = function () { $("file").click(); };
    var b2 = el("button", "btn big");
    b2.innerHTML = '<svg viewBox="0 0 24 24"><path d="M5 6h6l2 2h6v10H5z"/><path d="M4 4h5"/></svg><span>Сравнить два архива</span>';
    b2.title = "сначала первый, потом второй";
    b2.onclick = function () { S.wantCmp = true; $("file").click(); };
    act.appendChild(b1); act.appendChild(b2);
    var b3 = el("button", "btn big");
    b3.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>Свой плагин</span>';
    b3.title = "Alt+P";
    b3.onclick = function () { setShell("proj"); if (S.shell === "proj" && !P.root) projWizard(); };
    act.appendChild(b3);
    var b4 = el("button", "btn big");
    b4.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 18h16"/><path d="M6 14l4-8 4 8"/><path d="M15 8h4v4h-4z"/></svg><span>Градиент</span>';
    b4.title = "раскраска текста через &#RRGGBB — Alt+G";
    b4.onclick = function () { setShell("grad"); };
    act.appendChild(b4);
    // Отдельная кнопка про «вредоносный код»: человек ищет именно её, а не «аудит».
    var b5 = el("button", "btn big");
    b5.id = "homeAudit";
    b5.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 3l8 4v5c0 5-3.4 7.6-8 9-4.6-1.4-8-4-8-9V7z"/><path d="M12 8v4"/><path d="M12 15h.01"/></svg><span>Проверка плагина на вредоносный код</span>';
    b5.title = "паспорт jar без запуска: сеть, exec, подозрительные строки и sha256 — Alt+A";
    b5.onclick = function () {
      if (S.arc && S.bytes && S.bytes.length) { auditStart(); return; }
      S.wantAudit = true; $("file").click();
    };
    act.appendChild(b5);
    // «Разбор на качество» — про тот же jar, но вопрос другой, поэтому кнопка своя:
    // человеку чаще нужно «написать лучше», чем «проверить на вирус».
    var b6 = el("button", "btn big");
    b6.id = "homeQuality";
    b6.innerHTML = '<svg viewBox="0 0 24 24"><path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-6"/><path d="M2 20h20"/></svg><span>Разбор плагина на качество</span>';
    b6.title = "оценка кода без запуска: plugin.yml, конфиг и байткод — Alt+Q";
    b6.onclick = function () {
      if (S.arc && S.bytes && S.bytes.length) { qualityStart(); return; }
      S.wantQuality = true; $("file").click();
    };
    act.appendChild(b6);
    hero.appendChild(act);

    var keys = el("div", "hero-keys");
    [["Ctrl+O", "открыть архив"], ["Alt+P", "декомпилятор / свой проект"], ["Alt+G", "градиент для чата"], ["Alt+A", "аудит jar: паспорт и сравнение"], ["Alt+Q", "аудит jar: разбор на качество"], ["Ctrl+E", "режим правки (карандаш в доке)"], ["Ctrl+2", "split: код и байткод рядом"],
     ["Ctrl+W", "закрыть вкладку файла"], ["Ctrl+T", "сменить тему"],
     ["Ctrl+B", "собрать jar"], ["Ctrl+,", "настройки"], ["Ctrl+H", "эта страница"]].forEach(function (p) {
      var d = el("div");
      d.appendChild(el("span", "kbd", p[0]));
      d.appendChild(el("span", null, p[1]));
      keys.appendChild(d);
    });
    hero.appendChild(keys);
    box.appendChild(hero);
    box.appendChild(el("div", "drop-hint", "отпустите — разберу этот файл"));

    var foot = el("div", "home-foot");
    foot.appendChild(tgLink());
    var sep = el("span", "sep2", "·");
    foot.appendChild(sep);
    foot.appendChild(el("span", null, "автор "));
    var au = el("b", null, "@feather_off");
    foot.appendChild(au);
    foot.appendChild(el("span", "sep2", "·"));
    foot.appendChild(el("span", null, "всё считается локально"));
    box.appendChild(foot);

    pane.appendChild(box);
    $("stats").textContent = "";
  }

  function disView(pane, cls) {
    var box = el("div");
    box.appendChild(head(cls));
    cls.methods.forEach(function (m) {
      if (m.synthetic && !S.opts.synth) return;
      var h = el("div", "card");
      var cap = el("div");
      cap.innerHTML = "<b class=\"mono\">" + esc(m.name === "<init>" ? cls.simple + "(…)" : m.name + "()") + "</b> " +
        "<span class=\"mono\" style=\"color:var(--muted)\">" + esc(m.desc) +
        (m.code ? " · код " + m.code.length + " Б · " + (m.code.ins || []).length + " инстр. · maxStack " + m.code.maxStack + " · maxLocals " + m.code.maxLocals : " · без кода") +
        ((m.access || m.synthetic) ? " · " + esc(m.access || "") : "") + "</span>";
      h.appendChild(cap);
      if (m.code && m.code.handlers.length) {
        m.code.handlers.forEach(function (x) {
          var d = el("div", "mono", "catch " + x.start + "…" + x.end + " → " + x.handler + "   " + (x.catchType || "любое исключение"));
          h.appendChild(d);
        });
      }
      if (m.code && m.code.ins) {
        var pre = el("div", "mono");
        m.code.ins.forEach(function (i) {
          pre.appendChild(el("div", null, ("0000" + i.off).slice(-4) + "  " + R.insText(i)));
        });
        h.appendChild(pre);
      }
      box.appendChild(h);
    });
    if (cls.fields.some(function (f) { return f.constant; })) {
      var hf = el("div", "card");
      hf.appendChild(el("h4", null, "значения полей из атрибута ConstantValue"));
      cls.fields.forEach(function (f) {
        if (!f.constant) return;
        hf.appendChild(el("div", "mono", f.name + " : " + f.type + " = " + (f.constant.kind === "string" ? JSON.stringify(f.constant.text) : f.constant.text)));
      });
      box.appendChild(hf);
    }
    pane.appendChild(box);
  }

  function head(cls) {
    var d = el("div", "note");
    d.innerHTML = "<b>" + esc(cls.access || "") + "</b> " + esc(cls.name) +
      " · Java " + cls.java + " (class " + cls.major + "." + cls.minor + ") · " + kb(cls.bytes) +
      (cls.sourceFile ? " · из " + esc(cls.sourceFile) : "");
    return d;
  }

  function infoView(pane, cls) {
    var box = el("div");
    box.appendChild(head(cls));
    var card = el("div", "card");
    card.appendChild(el("h4", null, "класс"));
    var sig = cls.signature ? R.signature(cls.signature, false) : null;
    card.appendChild(kv({
      "имя": cls.name,
      "пакет": cls.pkg || "(пусто)",
      "родитель": cls.superName || "—",
      "интерфейсы": (cls.interfaces || []).join(", ") || "—",
      "сигнатура": cls.signature ? cls.signature + (sig && sig.super ? "  →  " + sig.super + (sig.interfaces ? " extends " + sig.interfaces.join(", ") : "") : "") : "—",
      "вложенные классы": (cls.innerClasses || []).map(function (i) { return (i.innerName || i.inner || "?") + (i.access ? " [" + i.access + "]" : ""); }).join(", ") || "—",
      "аннотации": (cls.annotations || []).map(function (a) { return R.annotationText(a); }).join(" ") || "—",
      "record": cls.record ? (cls.record.components || []).map(function (c) { return R.typeOf(c.desc) + " " + c.name; }).join(", ") : "—",
      "обёртка": cls.enclosing ? (cls.enclosing.owner || "?") + "." + ((cls.enclosing.method || {}).name || "") : "—",
      "nest host / members": (cls.nestHost || "—") + " / " + (cls.nestMembers || []).length,
      "bootstrap-методы": (cls.bootstrap || []).length ? String(cls.bootstrap.length) : "—",
      "пул констант": cls.poolSize + " позиций",
      "строки / классы в пуле": (cls.strings || []).length + " / " + (cls.classes || []).length,
      "атрибуты": (cls.attrs || []).map(function (a) { return a.name + "(" + a.len + ")"; }).join(", ") || "—",
      "флаги": "0x" + cls.flags.toString(16) + " · " + (cls.access || ""),
    }));
    box.appendChild(card);

    var tf = el("table", "t");
    tf.appendChild(tr(null, ["модификаторы", "тип", "имя", "ConstantValue", "аннотации"]));
    cls.fields.forEach(function (f) {
      tf.appendChild(tr(null, [f.access || "", f.type || R.typeOf(f.desc), f.name,
        f.constant ? f.constant.kind + " " + f.constant.text : "",
        (f.annotations || []).map(function (a) { return R.annotationText(a); }).join(" ")], "mono"));
    });
    box.appendChild(cardWith("поля · " + cls.fields.length, tf));

    var tm = el("table", "t");
    tm.appendChild(tr(null, ["модификаторы", "метод", "код", "стек/локалы", "исключения", "атрибуты"]));
    cls.methods.forEach(function (m) {
      var args = (m.params || []).map(function (p) { return p.type + " " + p.name; }).join(", ");
      tm.appendChild(tr(null, [
        m.access || "",
        (m.name === "<init>" ? cls.simple : m.ret + " " + m.name) + "(" + args + ")" + (m.defaultValue ? " = " + m.defaultValue.text : ""),
        m.code ? kb(m.code.length) + " / " + (m.code.ins || []).length + " инстр." : "—",
        m.code ? m.code.maxStack + " / " + m.code.maxLocals : "—",
        (m.throws || []).join(", ") || (m.code && m.code.handlers.length ? m.code.handlers.length + " обработч." : ""),
        (m.attrs || []).map(function (a) { return a.name; }).filter(function (n) { return n !== "Code"; }).join(", "),
      ], "mono"));
    });
    box.appendChild(cardWith("методы · " + cls.methods.length, tm));
    pane.appendChild(box);
  }

  function kv(obj) {
    var d = el("div", "kv");
    Object.keys(obj).forEach(function (k) {
      d.appendChild(el("div", null, k));
      d.appendChild(el("div", "mono", String(obj[k])));
    });
    return d;
  }
  function cardWith(title, node) {
    var c = el("div", "card");
    c.appendChild(el("h4", null, title));
    c.appendChild(node);
    return c;
  }
  function tr(cls, cells, cellCls) {
    var r = el("tr", cls);
    var tag = cellCls ? "td" : "th";
    cells.forEach(function (t) { r.appendChild(el(tag, cellCls, String(t == null ? "" : t))); });
    return r;
  }

  function strView(pane, cls) {
    var list = (cls.strings || []).slice();
    var uniq = Object.create(null), out = [];
    list.forEach(function (s) { if (!uniq[s]) { uniq[s] = 0; out.push(s); } uniq[s]++; });
    out.sort(function (a, b) { return b.length - a.length; });
    var t = el("table", "t");
    t.appendChild(tr(null, ["#", "длина", "встречается", "значение"]));
    out.forEach(function (s, i) {
      if (S.find && s.toLowerCase().indexOf(S.find.toLowerCase()) < 0) return;
      t.appendChild(tr(null, [i + 1, s.length, uniq[s], s.length > 400 ? s.slice(0, 400) + "…" : s], "mono"));
    });
    pane.appendChild(cardWith("строки constant pool · " + out.length + " уникальных", t));
  }

  function depView(pane, cls) {
    var refs = (cls.classes || []).slice().sort(function (a, b) { return b.uses - a.uses || (a.name < b.name ? -1 : 1); });
    var q = S.find.toLowerCase();
    if (q) refs = refs.filter(function (c) { return c.name.toLowerCase().indexOf(q) >= 0; });
    var t = el("table", "t");
    t.appendChild(tr(null, ["класс", "упоминаний", "пакет"]));
    refs.forEach(function (c) {
      var d = c.name.replace(/\//g, ".");
      t.appendChild(tr(null, [d, c.uses, d.indexOf(".") < 0 ? "(пусто)" : d.slice(0, d.lastIndexOf("."))], "mono"));
    });
    var ext = el("div");
    var used = Object.create(null);
    cls.methods.forEach(function (me) { (me.throws || []).forEach(function (x) { used[x] = 1; }); });
    (cls.interfaces || []).forEach(function (i) { used[i] = 1; });
    if (cls.superName) used[cls.superName] = 1;
    var list = Object.keys(used).sort();
    if (list.length) {
      var c = el("div", "card");
      c.appendChild(el("h4", null, "наследует / реализует / бросает"));
      list.forEach(function (n) { c.appendChild(el("span", "pill", n)); });
      ext.appendChild(c);
    }
    if ((cls.bootstrap || []).length) {
      var bc = el("div", "card");
      bc.appendChild(el("h4", null, "BootstrapMethods · " + cls.bootstrap.length));
      cls.bootstrap.forEach(function (b, i) {
        bc.appendChild(el("div", "mono", "#" + i + "  " + ((b.ref || {}).text || "?") + "  args: " + (b.args || []).map(function (a) { return a.text; }).join(", ")));
      });
      ext.appendChild(bc);
    }
    pane.appendChild(cardWith("классы из constant pool · " + refs.length, t));
    pane.appendChild(ext);
  }

  function findEntry(name) {
    if (!S.arc) return null;
    for (var i = 0; i < S.arc.entries.length; i++) if (S.arc.entries[i].name === name) return S.arc.entries[i];
    return null;
  }

  function overview(pane) {
    if (!S.arc) return;
    var cls = classesIn(S.arc), byPkg = Object.create(null), total = 0;
    cls.forEach(function (e) {
      var d = e.name.replace(/\/[^/]*$/, "") || "(пусто)";
      var p = byPkg[d] || (byPkg[d] = { n: 0, b: 0 });
      p.n++; p.b += e.size; total += e.size;
    });
    var head = el("div", "note");
    head.innerHTML = "<b>" + esc(S.name) + "</b> · " + esc(S.arc.kind === "zip" ? "ZIP-архив" : "файл класса") +
      " · " + pl(S.arc.entries.length, "запись", "записи", "записей") + " · " + pl(cls.length, "класс", "класса", "классов") + " · " + kb(total) + " в распакованном виде" +
      (S.arc.bytes ? " · файл " + kb(S.arc.bytes.length) : "");
    pane.appendChild(head);
    var res = S.arc.entries.filter(function (e) { return !e.dir && !/\.class$/i.test(e.name); });
    var top = el("div", "card");
    top.appendChild(el("h4", null, "как открыть"));
    top.appendChild(el("div", null, "Клик по классу в дереве справа — исходник, байткод, метаданные. Ресурсы (plugin.yml, MANIFEST.MF, .yml, .json) открываются как текст или таблица."));
    if (res.length) {
      var t2 = el("table", "t");
      t2.appendChild(tr(null, ["ресурс", "размер"]));
      res.slice(0, 40).forEach(function (e) {
        var r = tr(null, [e.name, kb(e.size)], "mono");
        r.onclick = function () { pick(e); };
        r.style.cursor = "pointer";
        t2.appendChild(r);
      });
      top.appendChild(el("h4", null, "не-классы · " + res.length + (res.length > 40 ? " (показаны 40)" : "")));
      top.appendChild(t2);
    }
    pane.appendChild(top);
    var t = el("table", "t");
    t.appendChild(tr(null, ["пакет", "классов", "размер"]));
    Object.keys(byPkg).sort().forEach(function (p) {
      var e = findEntry0(p);
      var row = tr(null, [p === "(пусто)" ? p : p.replace(/\//g, "."), byPkg[p].n, kb(byPkg[p].b)], "mono");
      if (e) { row.style.cursor = "pointer"; row.onclick = function () { pick(e); }; }
      t.appendChild(row);
    });
    pane.appendChild(cardWith("пакеты · " + Object.keys(byPkg).length, t));
  }
  function findEntry0(pkg) {
    var list = classesIn(S.arc).filter(function (e) { return e.name.replace(/\/[^/]*$/, "") === pkg; });
    return list.filter(function (e) { return !/\$/.test(e.name); })[0] || list[0] || null;
  }

  function noteHTML(cls, html) { var d = el("div", cls); d.innerHTML = html; return d; }

  function resource(pane, e) {
    var t = textOfEntry(e), text = t.text, u8 = t.u8, isText = t.isText, box = el("div");
    box.appendChild(noteHTML("note", "<b>" + esc(e.name) + "</b> · " + kb(e.size) +
      (e.method ? " · deflate" : " · без сжатия") + (isText ? "" : " · двоичный файл") +
      (S.edits[e.name] != null ? " · <b style=\"color:var(--warn)\">изменён</b>" : "")));
    if (S.edit && isText) {
      var bar = el("div", "bar-edit");
      bar.appendChild(el("b", null, "правка ресурса"));
      var st = el("span", null, S.edits[e.name] != null ? "изменён" : "как в оригинале");
      bar.appendChild(st);
      bar.appendChild(el("span", "hint", "вернётся в архив через «Собрать jar»"));
      bar.appendChild(el("span", "grow"));
      if (S.edits[e.name] != null) {
        var br = el("button", "btn", "отменить файл");
        br.onclick = function () { revert(e.name); };
        bar.appendChild(br);
      }
      pane.appendChild(bar);
      pane.appendChild(editorBox(e.name, text, function (same) { st.textContent = same ? "как в оригинале" : "изменён"; }));
      return;
    }
    if (/META-INF\/MANIFEST.MF$/i.test(e.name)) {
      var mf = R.parseManifest(text), t = el("table", "t");
      t.appendChild(tr(null, ["атрибут", "значение"]));
      Object.keys(mf).forEach(function (k) { t.appendChild(tr(null, [k, mf[k]], "mono")); });
      box.appendChild(cardWith("манифест", t));
      var mainCls = mf["Main-Class"];
      if (mainCls) {
        var jarEntry = { name: mainCls.replace(/\./g, "/") + ".class" };
        box.appendChild(noteHTML("note", "главный класс jar: <b>" + esc(mainCls) + "</b> · " + esc(jarEntry.name) +
          (indexFiles(S.arc)[jarEntry.name] ? " — есть в архиве" : " — в архиве нет")));
      }
    } else if (/(^|\/)(plugin|paper-plugin|bungee|velocity)\.yml$/i.test(e.name)) {
      var y = R.parseYaml(text), rows = yamlRows(y, 0);
      var ty = el("table", "t");
      ty.appendChild(tr(null, ["ключ", "значение"]));
      rows.forEach(function (r) { ty.appendChild(tr(null, [r[0], r[1]], "mono")); });
      box.appendChild(cardWith("описание плагина · " + rows.length + " строк", ty));
      if (y && y.main) {
        var ce = { name: String(y.main).replace(/\./g, "/") + ".class" };
        var note = noteHTML("note", "главный класс плагина: <b>" + esc(y.main) + "</b> · версия " + esc(String(y.version || "?")) +
          " · api " + esc(String(y.api_version || y["api-version"] || "?")) +
          (indexFiles(S.arc)[ce.name] ? " — открыть можно в дереве справа" : " — не найден в архиве"));
        note.style.cursor = "pointer";
        note.onclick = function () { var real = findEntry(ce.name); if (real) { pick(real); } };
        box.appendChild(note);
      }
    } else if (/\.java$/i.test(e.name)) {
      box.appendChild(codeBlock(text));
      return pane.appendChild(box);
    } else if (isText) {
      box.appendChild(codeBlock(text.slice(0, 40000)));
    } else {
      var hex = el("pre", "code");
      for (var i = 0; i < Math.min(u8.length, 2048); i += 16) {
        var line = ("0000" + i.toString(16)).slice(-4) + "  ", asc = "";
        for (var j = 0; j < 16 && i + j < u8.length; j++) {
          line += ("0" + u8[i + j].toString(16)).slice(-2) + " ";
          asc += u8[i + j] >= 32 && u8[i + j] < 127 ? String.fromCharCode(u8[i + j]) : ".";
        }
        hex.appendChild(el("div", null, line.padEnd(52) + " |" + asc + "|"));
      }
      box.appendChild(hex);
    }
    pane.appendChild(box);
  }

  function yamlRows(value, depth, out) {
    out = out || [];
    depth = depth || 0;
    var pad = "  ".repeat(Math.min(6, depth));
    if (Array.isArray(value)) {
      value.forEach(function (v) {
        if (v && typeof v === "object") { out.push([pad + "- ", pretty(v)]); yamlRows(v, depth + 1, out); }
        else out.push([pad + "- ", String(v)]);
      });
      return out;
    }
    if (value && typeof value === "object") {
      var keys = value.__order && value.__order.length ? value.__order : Object.keys(value);
      keys.forEach(function (k) {
        var v = value[k];
        if (v && typeof v === "object") { out.push([pad + k + ":", Array.isArray(v) ? v.length + " элементов" : ""]); yamlRows(v, depth + 1, out); }
        else out.push([pad + k + ":", v === null ? "" : String(v)]);
      });
    }
    return out;
  }
  function pretty(v) { return Array.isArray(v) ? "[…]" : "{…}"; }

  function cmpView(pane) {
    if (!S.arc) { pane.appendChild(el("div", "note", "Основной jar не открыт.")); return; }
    if (!S.arc2) {
      pane.appendChild(el("div", "note", "Второй jar не открыт. Нажмите «Второй jar» в доке сверху — дерево справа останется от первого архива."));
      return;
    }
    var idx1 = indexFiles(S.arc), idx2 = S.idx2 || indexFiles(S.arc2);
    var only1 = [], same = [], changed = [];
    Object.keys(idx1).forEach(function (n) {
      var x = idx1[n], y = idx2[n];
      if (!y) only1.push([x, null]);
      else if (x.crc !== y.crc || x.size !== y.size) changed.push([x, y]);
      else same.push([x, y]);
    });
    var only2 = Object.keys(idx2).filter(function (n) { return !idx1[n]; }).map(function (n) { return [null, idx2[n]]; });
    var sum = el("div", "card");
    sum.appendChild(el("h4", null, "итоги"));
    sum.appendChild(kv({
      "A": S.name + " · " + pl(Object.keys(idx1).length, "файл", "файла", "файлов"),
      "B": S.name2 + " · " + pl(Object.keys(idx2).length, "файл", "файла", "файлов"),
      "только в A": String(only1.length),
      "только в B": String(only2.length),
      "изменены": String(changed.length),
      "идентичны": String(same.length),
      "различие в байте": diffBytes(idx1, idx2, changed),
    }));
    pane.appendChild(sum);
    var t = el("table", "t cmp");
    t.appendChild(tr(null, ["файл", "размер A", "размер B", "crc A", "crc B", "статус"]));
    function add(x, y, st, mark) {
      var row = tr(null, [x ? x.name : y.name, x ? kb(x.size) : "—", y ? kb(y.size) : "—",
        x && x.crc != null ? "0x" + (x.crc >>> 0).toString(16) : "—",
        y && y.crc != null ? "0x" + (y.crc >>> 0).toString(16) : "—", st]);
      row.lastChild.className = mark;
      t.appendChild(row);
    }
    changed.slice(0, 800).forEach(function (p) { add(p[0], p[1], "изменён", "d-c"); });
    only1.slice(0, 800).forEach(function (p) { add(p[0], null, "только в A", "d-a"); });
    only2.slice(0, 800).forEach(function (p) { add(null, p[1], "только в B", "d-d"); });
    pane.appendChild(cardWith("различия · " + (changed.length + only1.length + only2.length) + " (показаны первые 800 строк)", t));
  }

  // Побайтовое сравнение одного перепакованного класса — чтобы «изменён» не был голословным.
  function diffBytes(idx1, idx2, changed) {
    if (!changed.length) return "—";
    var name = changed[0][0].name;
    try {
      var a = bytesIn(S.arc, idx1[name]), b = bytesIn(S.arc2, idx2[name]), d = 0;
      for (var i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d++;
      return pl(d, "различающийся байт", "различающихся байта", "различающихся байт") + " в " + name + " (из " + changed.length + " изменённых)";
    } catch (err) { return "не удалось прочитать: " + err.message; }
  }
  function bytesIn(arc, rec) {
    if (rec._u8) return rec._u8;
    var z = arc.zip ? indexZip(arc, rec.name) : null;
    if (!z) throw new Error("нет данных");
    var at = R.localDataOffset(arc.bytes, z), raw = arc.bytes.subarray(at, at + z.csize);
    return z.method === 0 ? raw : R.inflateRaw(raw, z.usize);
  }
  function indexZip(arc, name) {
    if (!arc._zlist) { arc._zlist = Object.create(null); (arc.zip || []).forEach(function (z) { arc._zlist[z.name] = z; }); }
    return arc._zlist[name];
  }

  /* ------------------------------------------------------------------ экспорт */

  function download(name, data, type) {
    if (window.RUIN && window.RUIN.save) { window.RUIN.save(name, data, type); return; }
    var blob = data instanceof Blob ? data : new Blob([data], { type: type || "application/octet-stream" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  function javaName(entryName) {
    var p = entryName.replace(/\.class$/i, "").replace(/\$/g, "_");
    return p + ".java";
  }

  function exportOne() {
    var e = S.sel;
    if (!e) return;
    var name, data;
    if (/\.class$/i.test(e.name)) {
      name = javaName(e.name).split("/").pop();
      data = S.edits[e.name] != null ? S.edits[e.name] : sourceOf(parsed(e)).text;
    } else {
      name = e.name.split("/").pop();
      data = S.edits[e.name] != null ? S.edits[e.name] : bytesOf(e);
    }
    download(name, data, "text/plain;charset=utf-8");
    status("сохранён " + name + (S.edits[e.name] != null ? " · с вашей правкой" : ""));
  }

  function exportAll() {
    if (!S.arc || S.busy) return;
    S.busy = true;
    var list = classesIn(S.arc), files = [], done = 0, bad = 0, kept = 0;
    status("декомпилирую весь архив …");
    prog(0);
    (function step() {
      var t0 = Date.now();
      while (done < list.length && Date.now() - t0 < 450) {
        var e = list[done++];
        try {
          var r;
          if (S.edits[e.name] != null) { r = { text: S.edits[e.name] }; kept++; }
          else {
            var cls = R.parseClass(bytesOf(e));
            r = R.decompile(cls, { source: S.name, lineNumbers: S.opts.lines, showSynthetic: S.opts.synth });
          }
          files.push({ name: "src/" + javaName(e.name), data: r.text });
        } catch (err) { bad++; }
      }
      prog(done / list.length);
      status("декомпилировано " + done + " из " + list.length + (bad ? " · ошибок " + bad : ""));
      if (done < list.length) return setTimeout(step, 0);
      // Правки текстовых ресурсов кладём рядом с исходниками, чтобы ничего не потерялось.
      Object.keys(S.edits).forEach(function (n) {
        if (/\.class$/i.test(n)) return;
        files.push({ name: "res/" + n, data: S.edits[n] });
        kept++;
      });
      var jarBase = S.name.replace(/\.(jar|war|zip|ear|aar|class)$/i, "");
      download(jarBase + "-sources.zip", R.zipStore(files), "application/zip");
      status("экспортировано " + pl(files.length, "файл", "файла", "файлов") + (kept ? " · правок " + kept : "") +
        (bad ? " · с ошибками " + bad : ""), bad ? "warn" : "");
      S.busy = false;
      prog(1);
    })();
  }

  /**
   * Копия архива: оригинальные байты + ваши правки текстовых файлов (без сжатия).
   *
   * Правку класса сюда НЕ кладём. S.edits ключуется именем записи, а в редакторе класса
   * лежит восстановленный Java-исходник: если записать его вместо байтов, в jar окажется
   * текст «package …» под именем .class — файл перестанет быть классом, не откроется ни в
   * одном декомпиляторе и уронит плагин при загрузке. Именно на это жаловались: «после
   * редактирования и сборки jar ломается отредактированный класс». Класс правится другим
   * путём — «Экспорт zip» исходников и обычный javac/Maven; сколько классов так ждёт,
   * говорим прямо в статусе.
   */
  function buildJar() {
    if (!S.arc) return null;
    var list = S.arc.entries.filter(function (e) { return !e.dir; });
    var files = [], patched = 0, signed = 0, clsEdits = 0;
    status("собираю архив …");
    prog(0);
    for (var i = 0; i < list.length; i++) {
      // `data` обязан обнуляться на каждом шаге: `var data` без инициализатора во втором витке
      // цикла НЕ сбрасывает значение, и запись получала байты ПРЕДЫДУЩЕЙ записи. Именно так
      // в rev8 и раньше «собрать jar» ломал классы: в Ctx.class лежал текст MANIFEST.MF, а в
      // plugin.yml — config.yml. Архив после этого не открывает ни один декомпилятор.
      var e = list[i], data = null, isCls = /\.class$/i.test(e.name);
      if (/^META-INF\/.*\.(sf|dsa|rsa|ec)$/i.test(e.name)) signed++;
      if (S.edits[e.name] != null) {
        if (isCls) clsEdits++;
        else { data = S.edits[e.name]; patched++; }
      }
      if (data == null) {
        try { data = bytesOf(e); } catch (err) { status("не удалось прочитать " + e.name, "bad"); return null; }
      }
      files.push({ name: e.name, data: data });
      if (i % 40 === 0) prog(i / list.length);
    }
    var out = R.zipStore(files);
    var base = S.name.replace(/\.(jar|war|zip|ear|aar|class)$/i, "") || "archive";
    prog(1);
    download(base + "-ruin.jar", out, "application/java-archive");
    status("jar собран: " + pl(files.length, "файл", "файла", "файлов") + " · " + kb(out.length) +
      (patched ? " · патч " + patched : "") + (clsEdits ? " · правок классов не собрано " + clsEdits : "") +
      (signed && patched ? " · подпись сломана" : ""),
      (clsEdits || (signed && patched)) ? "warn" : "");
    if (clsEdits) {
      toast("Классы в jar пошли оригинальными: правка " + pl(clsEdits, "класса", "классов", "классов") +
        " — это исходник, а не байткод. Соберите его javac: «Экспорт zip» и ваша сборка.", "warn");
    } else if (signed && patched) {
      toast("В архиве " + pl(signed, "подписанный файл", "подписанных файла", "подписанных файлов") +
        " META-INF — после правки подпись не проверится.", "warn");
    }
    return { entries: files.length, patched: patched, signed: signed, bytes: out.length, classEdits: clsEdits };
  }

  /* ====================================================== оболочка «Проект» ====
   * Файлы с диска и mvn трогает нативная часть (window.RUIN.fs / .proc). В браузере
   * двойным кликом раздела нет — страница говорит об этом прямо, а не делает вид.
   * Шаблоны и разбор сборки живут в src/project.js и покрыты юнит-тестами.
   */

  var P = {
    root: "", name: "", map: Object.create(null), files: [], open: "",
    text: "", base: "", bin: false, truncated: false,
    log: [], raw: "", problems: [], counts: null, jar: "", status: "",
    running: false, key: "", ms: 0, tool: null, audit: null, tab: "log",
    err: "", dockClosed: false,
  };

  var PJ_SKIP = /^(target|build|out|bin|node_modules|logs?|plugins|\.mvn|\.gradle)$/i;
  var PJ_TEXT = /\.(java|xml|yml|yaml|properties|json|md|cmd|bat|sh|txt|gitignore|editorconfig)$/i;
  var PJ_MAX = 2500;

  function bridge() { return window.RUIN && window.RUIN.fs && window.RUIN.proc ? window.RUIN : null; }
  function RP() { return root.RuinProject; }

  function looksBinary(s) {
    var t = String(s).slice(0, 400), bad = 0;
    for (var i = 0; i < t.length; i++) { var c = t.charCodeAt(i); if (c === 0 || c < 9) bad++; }
    return bad > 2;
  }

  // Две оболочки в одном окне: «Декомпилятор» про чужой jar, «Проект» про свои файлы.
  // «Градиент» — третья: ей не нужен ни архив, ни диск, это калькулятор раскраски чата.
  function setShell(mode) {
    mode = mode === "proj" || mode === "grad" || mode === "audit" ? mode : "de";
    if (mode === "proj" && !bridge()) {
      toast("папка проекта и Maven доступны в Ruin-DE.exe", "warn");
      return S.shell;
    }
    if (mode === S.shell) return S.shell;
    S.shell = mode;
    document.body.classList.toggle("proj-mode", mode === "proj");
    document.body.classList.toggle("grad-mode", mode === "grad");
    document.body.classList.toggle("audit-mode", mode === "audit");
    var a = $("smDe"), b = $("smProj"), g = $("smGrad"), u = $("smAudit");
    if (a) a.classList.toggle("on", mode === "de");
    if (b) b.classList.toggle("on", mode === "proj");
    if (g) g.classList.toggle("on", mode === "grad");
    if (u) u.classList.toggle("on", mode === "audit");
    if (mode === "proj") {
      setHome(false);
      projTool();
      projTree();
      projState();
      show();
      status(P.root ? "проект: " + P.name + " — Ctrl+B собирает, Alt+P назад" : "оболочка проекта — создайте или откройте папку");
    } else if (mode === "grad") {
      setHome(false);
      show();
      status("градиент — цвета и текст, Alt+G назад");
    } else if (mode === "audit") {
      setHome(false);
      show();
      status(AUD.tab === "quality"
        ? (QU.rep ? "качество: " + QU.rep.name + " — " + QU.rep.score.toFixed(1) + " из 100, Alt+Q назад"
          : "разбор на качество — откройте jar и нажмите «Разобрать», Alt+Q назад")
        : (AUD.rep ? "аудит: " + AUD.rep.name : "аудит — откройте jar и нажмите «Паспорт», Alt+A назад"));
    } else {
      updateChips();
      buildTree();
      show();
      status("оболочка декомпилятора");
    }
    return mode;
  }

  /* ------------------------------------------------------ вкладка «Градиент» */

  var gradUI = null;   // живой экран вкладки: по нему RuinApp.gradient() перекрашивает DOM, а не только счёт

  // Состояние вкладки. stops — список опорных цветов КАК ИХ ВВЕЛ человек (можно печатать "#54d"
  // и не потерять каретку), движок сам решает, цвет это или нет, и рисует красное поле. a/b —
  // первый и последний: так настройки и вызовы rev7 (в том числе selftest в exe) продолжают
  // работать, а экран с двумя цветами выглядит ровно как раньше.
  function gradState() {
    var D = (root.RuinGradient || {}).DEFAULTS || { a: "#54daf4", b: "#545eb6", text: "" };
    var g = CFG.grad || {};
    // Нет сохранённого состояния (первый запуск) — берём дефолт целиком. Раньше [g.a, g.b]
    // превращалось в [undefined, undefined], a map() сделал из них две пустые строки: длина
    // два, нижняя проверка не срабатывала и вкладка открывалась с пустыми полями и пустым
    // выводом. Поймано в PR #1 (OnixNine).
    var base = Array.isArray(g.stops) && g.stops.length
      ? g.stops
      : [g.a != null ? g.a : D.a, g.b != null ? g.b : D.b];
    var stops = base
      .map(function (v) { return typeof v === "string" ? v : ""; })
      .slice(0, gradMax());
    if (!stops.length) stops = [D.a, D.b];
    if (stops.length === 1) stops = [stops[0], D.b];
    return {
      stops: stops, a: stops[0], b: stops[stops.length - 1],
      text: typeof g.text === "string" ? g.text : D.text,
      lower: !!g.lower,
      // rev9: формат вывода. Нет поля — значит, настройка из rev7/rev8, там был только &#RRGGBB.
      format: g.format === "mini" ? "mini" : "hex",
      escape: g.escape !== false,
      // pos — позиции опор в процентах, их приносит выбранный шаблон (G.PRESETS). Живёт ровно
      // пока длина совпадает со stops: поля ввода показывают чистый hex, и без отдельного
      // массива разрыв вроде Portal 49%/51% потерялся бы при первом же клике по пипетке.
      pos: Array.isArray(g.pos) && g.pos.length === stops.length ? g.pos.slice() : null,
    };
  }
  function gradMax() {
    return (root.RuinGradient || {}).MAXSTOPS || 8;
  }
  function gradPut(patch) {
    var st = gradState();
    if (patch) {
      var was = st.stops.length;
      if (Array.isArray(patch.stops) && patch.stops.length) {
        st.stops = patch.stops.map(function (v) { return typeof v === "string" ? v : ""; });
        // Число опор поменялось — старые позиции к новому списку не подходят: без этого
        // добавленный цвет встал бы на позицию чужого шаблона и градиент скакнул бы на глазах.
        if (st.stops.length !== was) st.pos = null;
      }
      if (typeof patch.a === "string") st.stops[0] = patch.a;
      if (typeof patch.b === "string") st.stops[st.stops.length - 1] = patch.b;
      if (typeof patch.text === "string") st.text = patch.text;
      if (patch.lower !== undefined) st.lower = !!patch.lower;
      if (patch.format === "hex" || patch.format === "mini") st.format = patch.format;
      if (patch.escape !== undefined) st.escape = !!patch.escape;
      // pos: null снять позиции, массив — поставить, если он по длине совпадает со списком опор.
      if (patch.pos !== undefined) {
        st.pos = Array.isArray(patch.pos) && patch.pos.length === st.stops.length ? patch.pos.slice() : null;
      }
    }
    var D = (root.RuinGradient || {}).DEFAULTS || { a: "#54daf4", b: "#545eb6" };
    if (!st.stops.length) st.stops = [D.a, D.b];
    if (st.stops.length === 1) st.stops = [st.stops[0], D.b];
    CFG.grad = {
      stops: st.stops.slice(0, gradMax()), text: st.text, lower: !!st.lower,
      format: st.format === "mini" ? "mini" : "hex", escape: st.escape !== false,
      pos: st.pos && st.pos.length === st.stops.length ? st.pos.slice() : null,
    };
    saveCfg();
    return gradState();
  }
  // Поставить i-й опорный цвет, ничего вокруг не трогая.
  function gradStop(i, v) {
    var st = gradState();
    if (i < 0 || i >= st.stops.length) return st;
    st.stops[i] = v;
    return gradPut({ stops: st.stops });
  }

  // Совпадает ли текущий набор опор с одним из шаблонов: нужен и для подсветки плитки, и для
  // отчёта selftest («применили — и правда этот шаблон»). Сравнение по нормализованным hex и
  // позициям, потому что человек мог напечатать «#54D» вместо «#5544dd».
  function gradTplMatch(st) {
    var G = root.RuinGradient;
    if (!G || !G.presets || !st) return null;
    var hit = null;
    G.presets().forEach(function (p) {
      if (hit || p.count !== st.stops.length) return;
      for (var i = 0; i < p.count; i++) {
        if ((G.hex(p.stops[i]) || "") !== (G.hex(st.stops[i]) || "")) return;
        var a = p.pos ? p.pos[i] : null, b = st.pos ? st.pos[i] : null;
        if ((a == null ? -1 : a) !== (b == null ? -1 : b)) return;
      }
      hit = p;
    });
    return hit;
  }

  // Применить шаблон: опорные цвета и их позиции целиком, всё остальное (текст, регистр,
  // формат) остаётся как было — человек выбирает раскраску, а не пересобирает вкладку.
  function gradUseTpl(p) {
    if (!p) return gradState();
    return gradPut({ stops: p.stops.slice(), pos: p.pos ? p.pos.slice() : null });
  }
  // Три записи из одних и тех же цветов: &#RRGGBB (Vanilla 1.16+, Adventure) по знаку,
  // &x&… (BungeeCord, LiteBans) и компактный MiniMessage <gradient:#a:#b>текст</gradient>.
  // out — ВЫБРАННЫЙ формат: его показывает поле и копирует кнопка. hex остаётся отдельным
  // полем, чтобы самопроверки видели прежнюю посимвольную строку при включённом MiniMessage.
  function gradResult(st) {
    var G = root.RuinGradient;
    var r = G ? G.build(st) : { ok: false, out: "", mm: "", parts: [], units: 0, chars: 0, codes: 0, error: "модуль gradient.js не загрузился" };
    // Второй формат пустой, когда основной пустой: при битом цвете движок красит от
    // чёрного, и строка «&x&0&0&0&0&0&0…» выглядела бы как настоящий результат.
    r.alt = r.ok && G ? (r.parts || []).map(function (p) { return G.bungee(p.color, r.lower); }).join("") : "";
    r.hex = r.out;
    r.format = st.format === "mini" ? "mini" : "hex";
    r.escape = st.escape !== false;
    r.mm = r.mm || "";
    r.out = r.format === "mini" ? r.mm : r.hex;
    return r;
  }

  // Копирование без запросов и без сети: сначала синхронный execCommand (работает и в
  // WebView2), если он молчит — navigator.clipboard, его итог пишем в window.__GRADCLIP,
  // чтобы selftest проверил факт, а не надежду. В буфер уходит ВЫБРАННЫЙ формат (r.out):
  // переключатель решает, посимвольная строка это или MiniMessage-тег.
  function gradCopy() {
    var r = gradResult(gradState());
    var text = r.out || "";
    if (!r.ok || !text) {
      status(r.error || "сначала введите текст", "bad");
      toast(r.error || "текст пустой", "warn");
      return { copied: false, proof: "none", error: r.error || "текст пустой", out: r.out || "", units: r.units || 0 };
    }
    var proof = "none", done = false;
    // В exe сначала просим нативную часть: WebView2 отдаёт браузерный буфер только окну
    // в фокусе, а кнопка должна работать всегда. В просто HTML-файле этого моста нет.
    if (window.RUIN && window.RUIN.clip) {
      try { done = window.RUIN.clip(text) !== false; proof = "host"; } catch (e) { }
    }
    if (!done) {
      try {
        var ta = el("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.cssText = "position:fixed;top:-1000px;left:0;opacity:0";
        document.body.appendChild(ta);
        ta.focus(); ta.select();
        try { ta.setSelectionRange(0, text.length); } catch (e) { }
        done = !!document.execCommand("copy");
        document.body.removeChild(ta);
        if (done) proof = "execCommand";
      } catch (e) { }
    }
    if (!done && navigator.clipboard && navigator.clipboard.writeText) {
      try {
        navigator.clipboard.writeText(text).then(function () { window.__GRADCLIP = { ok: true, n: text.length, at: Date.now() }; },
          function (err) { window.__GRADCLIP = { ok: false, err: String(err && err.name || err), at: Date.now() }; });
        done = true; proof = "clipboard";
      } catch (e) { }
    }
    var btn = document.querySelector(".grad .gcopy");
    if (btn && done) {
      var label = btn.getAttribute("data-label") || btn.textContent;
      btn.setAttribute("data-label", label);
      btn.classList.add("ok");
      btn.textContent = "Скопировано";
      setTimeout(function () { btn.classList.remove("ok"); btn.textContent = label; }, 1300);
    }
    if (done) {
      status("скопировано: " + (r.format === "mini" ? "MiniMessage" : pl(r.units, "знак", "знака", "знаков")) +
        " · " + pl(text.length, "символ", "символа", "символов"));
      toast("готово — вставляйте в config или в чат");
    }
    else {
      var fld = document.querySelector(".grad .gout");
      if (fld) { try { fld.focus(); fld.select(); } catch (e) { } }
      status("буфер обмена недоступен — текст выделен, Ctrl+C", "warn");
    }
    return { copied: done, proof: proof, out: r.out, hex: r.hex, mm: r.mm, format: r.format, units: r.units, codes: r.codes, chars: r.chars };
  }

  function gradView(pane) {
    var G = root.RuinGradient;
    var box = el("section", "grad");
    var head = el("div", "ghead");
    head.appendChild(el("h2", null, "Градиент для Minecraft"));
    head.appendChild(el("p", "gnote",
      "Каждому знаку свой цвет: перед ним ставится &#RRGGBB. Формат — как на rgb.birdflop.com, " +
      "его читают Vanilla 1.16+, Adventure, LiteBans и CMI. Для Paper/Adventure есть компактный " +
      "MiniMessage — <gradient:#…:#…>текст</gradient>, включается переключателем."));
    box.appendChild(head);

    var cols = el("div", "gcolors");
    var cells = [];   // по одной строке на опорный цвет; пересобираются, когда их число меняется

    // Два цвета подписаны по-старому — их так же называет движок в ошибке. С тремя подпись по
    // номеру: «цвет 2» в тексте ошибки обязано совпадать со второй строкой на экране.
    function caption(n, i) {
      if (n === 2) return i ? "конечный цвет" : "начальный цвет";
      return "цвет " + (i + 1) + (i === 0 ? " · начало" : i === n - 1 ? " · конец" : "");
    }

    function buildCells() {
      var n = gradState().stops.length;
      cols.innerHTML = "";
      cells = [];
      gradState().stops.forEach(function (v, i) {
        var cell = el("div", "gcolor");
        var pick = el("input"); pick.type = "color"; pick.className = "gpick"; pick.title = "пипетка системы";
        var inp = el("input"); inp.type = "text"; inp.className = "hexin mono"; inp.spellcheck = false; inp.maxLength = 9;
        inp.placeholder = (G && G.PALETTE && G.PALETTE[i]) || (G ? G.DEFAULTS.a : "#54daf4");
        inp.title = "можно три цифры (#f49) или без решётки";
        var cap = el("span", "gcap", caption(n, i));
        var del = el("button", "gdel", "×");
        del.title = "убрать этот цвет";
        inp.oninput = function () { gradStop(i, inp.value); gradUI.sync(); };
        pick.oninput = function () { inp.value = pick.value; gradStop(i, pick.value); gradUI.sync(true); };
        del.onclick = function () {
          var st = gradState();
          if (st.stops.length <= 2) { status("нужно минимум два цвета — градиент между ними", "warn"); return; }
          gradPut({ stops: st.stops.filter(function (_, j) { return j !== i; }) });
          gradUI.sync(true);
          status("цвет убран — осталось " + pl(gradState().stops.length, "цвет", "цвета", "цветов"));
        };
        cell.appendChild(pick); cell.appendChild(inp); cell.appendChild(cap); cell.appendChild(del);
        cols.appendChild(cell);
        cells.push({ pick: pick, inp: inp, cap: cap, del: del });
      });
    }
    buildCells();
    box.appendChild(cols);

    var bar = el("div", "gbar");
    var add = el("button", "btn glass gadd", "Добавить Цвета");
    add.title = "ещё один опорный цвет — градиент пойдёт через все по порядку";
    add.onclick = function () {
      var st = gradState();
      if (st.stops.length >= gradMax()) {
        status("дальше нельзя: " + pl(gradMax(), "цвет", "цвета", "цветов") + " максимум", "warn");
        toast("максимум " + pl(gradMax(), "цвет", "цвета", "цветов") + " — лишние уберите крестиком", "warn");
        return;
      }
      gradPut({ stops: st.stops.concat([(G && G.nextStop) ? G.nextStop(st.stops) : "#ffffff"]) });
      gradUI.sync(true);
      var now = gradState();
      status("добавлен " + pl(now.stops.length, "цвет", "цвета", "цветов") + " — " + now.stops[now.stops.length - 1]);
    };
    bar.appendChild(add);
    var swap = el("button", "btn glass", "Развернуть цвета");
    swap.title = "порядок опорных цветов наоборот";
    swap.onclick = function () {
      var st = gradState();
      // Позиции при развороте не просто переставляются, а зеркалятся (100 − p), иначе шаблон
      // с неровными опорами после нажатия поехал бы в другую сторону от своих же цветов.
      gradPut({
        stops: st.stops.slice().reverse(),
        pos: st.pos ? st.pos.slice().reverse().map(function (v) { return 100 - v; }) : null,
      });
      gradUI.sync(true);
      status("порядок цветов перевёрнут");
    };
    bar.appendChild(swap);

    // Формат вывода: посимвольный &#RRGGBB (как было) или компактный MiniMessage. Переключатель
    // меняет только то, что показывает поле и копирует кнопка; BungeeCord остаётся отдельной
    // строкой ниже — он нужен там, где не читают ни то, ни другое. Идея и разметка — PR #1.
    var fsel = el("div", "gsel");
    fsel.setAttribute("role", "group");
    fsel.setAttribute("aria-label", "формат вывода");
    var bHex = el("button", "gfmtbtn on", "&#RRGGBB");
    bHex.dataset.fmt = "hex";
    bHex.title = "посимвольно: перед каждым знаком &#RRGGBB";
    var bMini = el("button", "gfmtbtn", "MiniMessage");
    bMini.dataset.fmt = "mini";
    bMini.title = "компактно: <gradient:#…>текст</gradient> для Paper/Adventure";
    bHex.onclick = function () { gradPut({ format: "hex" }); gradUI.sync(true); status("формат: &#RRGGBB по знаку"); };
    bMini.onclick = function () { gradPut({ format: "mini" }); gradUI.sync(true); status("формат: MiniMessage для Paper/Adventure"); };
    fsel.appendChild(bHex); fsel.appendChild(bMini);
    bar.appendChild(fsel);

    var lw = el("label", "gcheck");
    var low = el("input"); low.type = "checkbox"; low.className = "glower";
    low.onchange = function () { gradPut({ lower: low.checked }); gradUI.sync(true); };
    lw.appendChild(low); lw.appendChild(el("span", null, "hex строчными"));
    bar.appendChild(lw);
    // Экранирование относится только к MiniMessage: без него '<' в тексте закрывает тег.
    var ew = el("label", "gcheck");
    var raw = el("input"); raw.type = "checkbox"; raw.className = "gescape";
    raw.onchange = function () { gradPut({ escape: !raw.checked }); gradUI.sync(true); };
    ew.appendChild(raw); ew.appendChild(el("span", null, "не экранировать"));
    bar.appendChild(ew);
    var meta = el("span", "gmeta mono");
    bar.appendChild(meta);
    box.appendChild(bar);

    var ta = el("textarea"); ta.className = "gtext"; ta.rows = 2; ta.spellcheck = false;
    ta.placeholder = "текст, который раскрасить";
    ta.oninput = function () { gradPut({ text: ta.value }); gradUI.sync(); };
    box.appendChild(ta);

    var prev = el("div", "gprev");
    prev.title = "примерно так это выглядит в чате: шрифт и межстрочный свои";
    box.appendChild(prev);

    var outRow = el("div", "gout-row");
    var out = el("textarea"); out.className = "gout mono"; out.rows = 3; out.readOnly = true;
    out.title = "это вставляйте в сообщение плагина или в config";
    outRow.appendChild(out);
    box.appendChild(outRow);

    var side = el("div", "gside");
    var cp = el("button", "btn primary gcopy", "Копировать");
    cp.title = "в буфер обмена — Ctrl+C, если буфер закрыт";
    cp.onclick = function () { gradCopy(); };
    side.appendChild(cp);
    var rs = el("button", "btn glass greset", "Сброс");
    rs.title = "вернуть цвета и текст по умолчанию";
    rs.onclick = function () {
      var D = G.DEFAULTS;
      CFG.grad = { stops: [D.a, D.b], text: D.text, lower: false, format: "hex", escape: true };
      saveCfg();
      gradUI.sync(true);
      status("градиент сброшен по умолчанию");
    };
    side.appendChild(rs);
    outRow.appendChild(side);

    var fmt = el("div", "gfmt");
    fmt.appendChild(el("span", "gcap", "там, где &# не читают (BungeeCord, LiteBans):"));
    var alt = el("input"); alt.type = "text"; alt.className = "galt mono"; alt.readOnly = true;
    alt.title = "тот же градиент записью &x&r&r&g&g&b&b — клик выделяет";
    alt.onclick = function () { try { alt.focus(); alt.select(); } catch (e) { } };
    fmt.appendChild(alt);
    box.appendChild(fmt);

    var bad = el("div", "gbad");
    box.appendChild(bad);

    /* --- Шаблоны -------------------------------------------------------------
     * Готовые наборы опорных цветов из галереи пресетов RGBirdflop на birdflop.com. Сама таблица
     * цветов живёт в src/gradient.js (G.PRESETS), здесь — сетка, поиск, группы и применение:
     * клик по плитке заменяет опорные цвета выше целиком, вместе с их позициями. Поэтому
     * «Portal» остаётся резкой границей на 49/51%, а не размазывается по равным отрезкам.
     * Секция в самом низу вкладки намеренно: поля, превью и результат не должны съезжать,
     * когда человек просто открыл вкладку.
     */
    var tsec = el("div", "gtpl");
    var thead = el("div", "gtpl-head");
    thead.appendChild(el("h3", null, "Шаблоны"));
    var tcount = el("span", "gtpl-n", "");
    thead.appendChild(tcount);
    var trand = el("button", "btn glass gtpl-rand", "Случайный");
    trand.title = "взять наугад любой шаблон из текущей подборки";
    thead.appendChild(trand);
    var tnote = el("p", "gtpl-note",
      "Цвета и позиции взяты из галереи пресетов RGBirdflop на birdflop.com. Нажми на плитку — " +
      "опорные цвета вверху заменятся целиком, текст и формат останутся твои.");
    var tqwrap = el("div", "gtpl-tools");
    var tq = el("input");
    tq.type = "text"; tq.className = "gtpl-q"; tq.spellcheck = false;
    tq.placeholder = "найти шаблон по имени…";
    tq.title = "ищет по названию, регистр не важен: sky, rain, portal";
    tqwrap.appendChild(tq);
    var tclear = el("button", "btn glass gtpl-clear", "Снять фильтр");
    tclear.title = "вернуть всю подборку";
    tqwrap.appendChild(tclear);
    var tbar = el("div", "gtpl-kinds");
    var tgrid = el("div", "gtpl-grid");
    tsec.appendChild(thead); tsec.appendChild(tnote); tsec.appendChild(tqwrap);
    tsec.appendChild(tbar); tsec.appendChild(tgrid);
    box.appendChild(tsec);
    var tplNodes = [];   // {p, el} — только видимые плитки: подсветку обновлять без пересборки сетки
    var TF = { q: "", k: "" };

    function buildKinds() {
      tbar.innerHTML = "";
      var all = G && G.presets ? G.presets() : [];
      function chip(k, label, n) {
        var b = el("button", "gtpl-kind");
        b.type = "button";
        b.dataset.k = k;
        b.appendChild(el("span", "gtpl-kind-l", label));
        b.appendChild(el("span", "gtpl-kind-n mono", String(n)));
        b.title = k ? "показать только «" + label + "»" : "показать все группы";
        if ((TF.k || "") === k) b.classList.add("on");
        b.onclick = function () {
          TF.k = k;
          buildKinds(); renderTpls();
          status(k ? "группа: " + label : "группа снята — все шаблоны");
        };
        tbar.appendChild(b);
      }
      chip("", "все", all.length);
      if (G && G.kinds) G.kinds().forEach(function (x) { chip(x.k, x.label, x.n); });
    }

    function renderTpls() {
      if (!G || !G.presets) {
        tgrid.innerHTML = "";
        tgrid.appendChild(el("p", "gbad", "модуль gradient.js не загрузился — шаблоны недоступны"));
        tcount.textContent = "";
        return;
      }
      var needle = TF.q.trim().toLowerCase();
      var shown = G.presets().filter(function (p) {
        return (!TF.k || p.kind === TF.k) && (!needle || String(p.name).toLowerCase().indexOf(needle) >= 0);
      });
      tgrid.innerHTML = "";
      tplNodes = [];
      shown.forEach(function (p) {
        var b = el("button", "gtpl-card");
        b.type = "button";
        b.dataset.i = String(p.i);
        var bar = el("span", "gtpl-bar");
        bar.style.background = p.css;
        b.appendChild(bar);
        b.appendChild(el("span", "gtpl-name", p.name));
        b.appendChild(el("span", "gtpl-meta", pl(p.count, "цвет", "цвета", "цветов") + (p.pos ? " · позиции" : "")));
        b.title = p.name + " — " + p.stops.join(" ") + (p.pos ? " (позиции " + p.pos.join(" / ") + "%)" : "");
        b.onclick = function () { useTpl(p); };
        tgrid.appendChild(b);
        tplNodes.push({ p: p, el: b });
      });
      if (!shown.length) {
        tgrid.appendChild(el("p", "gtpl-none",
          "ни один шаблон не подходит — попробуй sky, rain, portal или сними группу"));
      }
      tcount.textContent = pl(shown.length, "шаблон", "шаблона", "шаблонов");
      tclear.hidden = !TF.q && !TF.k;
      markTpl();
    }

    // Подсветка «этот» — совпадают ли сейчас опоры с плиткой. Сравнение ведёт движок вкладки
    // (gradTplMatch), потому что человек мог напечатать "#54D" и это тот же цвет.
    function markTpl() {
      var hit = gradTplMatch(gradState());
      tplNodes.forEach(function (n) { n.el.classList.toggle("on", !!hit && hit.i === n.p.i); });
    }

    function useTpl(p) {
      gradUseTpl(p);
      gradUI.sync(true);
      status("шаблон «" + p.name + "» — " + pl(p.count, "цвет", "цвета", "цветов") +
        (p.pos ? " с позициями" : ""));
      toast("шаблон «" + p.name + "» применён");
    }

    tq.oninput = function () { TF.q = tq.value; renderTpls(); };
    tclear.onclick = function () { TF.q = ""; TF.k = ""; tq.value = ""; buildKinds(); renderTpls(); };
    trand.onclick = function () {
      if (!tplNodes.length) { status("подборка пуста — сначала сними фильтр", "warn"); return; }
      useTpl(tplNodes[Math.floor(Math.random() * tplNodes.length)].p);
    };
    buildKinds();
    renderTpls();

    pane.appendChild(box);
    gradUI = {
      box: box,
      // force=true — писать и в поле, где сейчас печать (им пользуются кнопки и RuinApp.gradient()).
      // Без него каретку не трогаем: перетирать то, что человек печатает, нельзя.
      sync: function (force) {
        var st = gradState(), r = gradResult(st), act = document.activeElement;
        // Кнопка «Добавить Цвета» и крестик меняют ЧИСЛО строк — их надо пересобрать, иначе
        // sync обновлял бы первые две, а лишние цвета висели бы нетронутыми.
        if (cells.length !== st.stops.length) buildCells();
        st.stops.forEach(function (v, i) {
          var c = G.hex(v), cc = cells[i];
          if (!cc) return;
          if (force && cc.inp !== act) cc.inp.value = v;
          if (c && cc.pick.value !== c) cc.pick.value = c;
          cc.inp.classList.toggle("bad", !!v && !c);
          cc.del.hidden = st.stops.length <= 2;
          cc.cap.textContent = caption(st.stops.length, i);
        });
        if (force && ta !== act) ta.value = st.text;
        low.checked = !!st.lower;
        // Переключатель формата и галочка экранирования живут на экране: без этого RuinApp.gradient()
        // мог посчитать MiniMessage, а человек бы всё ещё видел подсвеченным &#RRGGBB.
        bHex.classList.toggle("on", st.format === "hex");
        bMini.classList.toggle("on", st.format === "mini");
        raw.checked = !st.escape;
        raw.disabled = st.format !== "mini";
        ew.classList.toggle("off", st.format !== "mini");
        ew.title = st.format === "mini"
          ? "выключить, чтобы вставить в текст свои теги MiniMessage"
          : "относится только к MiniMessage";
        add.disabled = st.stops.length >= gradMax();
        add.textContent = st.stops.length >= gradMax() ? "Достигнут максимум" : "Добавить Цвета";
        var cap = 600, parts = r.parts.length > cap ? r.parts.slice(0, cap) : r.parts;
        prev.textContent = "";
        parts.forEach(function (p) {
          var s = el("span", null, p.ch);
          s.style.color = p.color;
          prev.appendChild(s);
        });
        if (r.parts.length > cap) prev.appendChild(el("span", "gcut", " …ещё " + (r.parts.length - cap)));
        if (!r.parts.length) prev.appendChild(el("span", "gempty", "текст пустой"));
        out.value = r.out;
        alt.value = r.ok ? r.alt : "";
        meta.textContent = (r.format === "mini" ? "MiniMessage · " : "") +
          pl(r.units, "знак", "знака", "знаков") + " · " +
          pl(r.out.length, "символ", "символа", "символов") + " вывода" +
          (r.count > 2 ? " · " + pl(r.count, "цвет", "цвета", "цветов") : "") +
          (r.out.length > 1024 ? " · ~" + (r.out.length / 1024).toFixed(1) + " КБ" : "");
        bad.textContent = r.ok ? "" : r.error;
        bad.hidden = !!r.ok;
        cp.disabled = !r.out;
        // Плитка «этот» обязана подсвечиваться и когда цвет поменяли вводом, и когда вкладку
        // перекрасил RuinApp.gradient() из selftest — иначе подсветка врёт после первого клика.
        markTpl();
      },
    };
    gradUI.sync(true);
  }

  /* ------------------------------------------------------------ вкладка «Аудит»
   *
   * Четвёртая оболочка дока. Повод — разбор сборки CloudStudio 29.11.2026: тогда руками
   * считали sha256 каждого jar внутри, искали exec и openStream по пулу констант и сверяли
   * подменённый TAB с официальным списком классов. «Паспорт» делает ровно это одной кнопкой,
   * «Сравнить» — то же про два архива. Ничего не запускаем: только читаем байты.
   */

  var AUD = {
    rep: null, repB: null, diff: null, rows: null, hits: null,
    query: "", open: "", busy: false, scan: null, err: "", ms: 0, file: "",
    tab: "risk",   // "risk" — паспорт, "quality" — разбор на качество (см. qualityView)
  };
  var auditUI = null;   // живой экран: RuinApp.audit() сверяет DOM с ним, а не с мёртвой копией

  function AA() { return root.RuinAudit; }

  function auditCfg(patch) {
    var a = CFG.audit || {};
    var clamp = function (v, d) { v = Math.round(+v); return isNaN(v) ? d : Math.max(0, Math.min(3, v)); };
    CFG.audit = {
      // nested — насколько глубоко нырять во вложенные jar. 1 = посчитать хэш и вердикт
      // каждому, 2 = разобрать и их содержимое тоже.
      nested: clamp(patch && patch.nested != null ? patch.nested : a.nested, 1),
      src: patch && patch.src !== undefined ? !!patch.src : !!a.src,
      lib: patch && patch.lib !== undefined ? !!patch.lib : !!a.lib,
    };
    saveCfg();
    return CFG.audit;
  }

  /** Ядро: синхронно собрать паспорт. sync-путь нужен --selftest, чтобы не гонять таймеры. */
  function auditDo(u8, name) {
    var A = AA();
    if (!A) { AUD.err = "модуль audit.js не загрузился"; return null; }
    AUD.err = "";
    var t0 = Date.now();
    try {
      AUD.rep = A.passport(u8, name, { nested: auditCfg().nested });
      AUD.rows = A.index(AUD.rep);
      AUD.repB = null; AUD.diff = null; AUD.hits = null;
    } catch (e) {
      AUD.rep = null;
      AUD.err = "паспорт не собрался: " + ((e && e.message) || e);
    }
    AUD.ms = Date.now() - t0;
    AUD.busy = false;
    // Строка состояния обязана отражать то, что на экране: иначе после «Паспорт» внизу
    // всё ещё висит «откройте jar и нажмите…».
    status(AUD.err ? AUD.err : "аудит: " + AUD.rep.name + " · " + AUD.ms + " мс", AUD.err ? "warn" : "");
    return AUD.rep;
  }

  function auditRun(opt) {
    opt = opt || {};
    var u8 = opt.bytes || S.bytes;
    var name = opt.name || S.name || "archive";
    if (!u8 || !u8.length) {
      AUD.err = "нет архива — откройте jar (Ctrl+O) или возьмите файл с диска";
      if (opt.render !== false) show();
      status(AUD.err, "warn");
      return null;
    }
    AUD.file = name;
    if (opt.sync) { var r = auditDo(u8, name); if (opt.render !== false) show(); return r; }
    AUD.busy = true;
    show();
    setTimeout(function () { auditDo(u8, name); show(); }, 30);
    return null;
  }

  /**
   * Единый вход в аудит с главного экрана: показываем вкладку и сразу считаем паспорт.
   * Вызывается и по кнопке, и после того как человек выбрал файл по той же кнопке.
   */
  function auditStart() {
    AUD.tab = "risk";
    if (S.shell !== "audit") setShell("audit"); else show();
    auditRun();
  }

  function auditLevel(l) {
    return l === "bad" ? "опасно" : l === "watch" ? "присмотреться" : "чисто";
  }

  // Одна строка «где лежит признак»: своя кода / чужая библиотека / островок.
  function auditWhere(rep, at) {
    var A = AA();
    if (!rep || !at) return "—";
    if (A && A.where) return A.where(rep, at);
    return "";
  }

  function auditCounts(rep, key) {
    var c = { own: 0, lib: 0, orphan: 0 };
    ((rep.flags || {})[key] || []).forEach(function (h) { c[auditWhere(rep, h.at)]++; });
    return c;
  }

  // Сколько цепляющихся признаков лежит в своём коде (а не в чужих библиотеках) —
  // ровно та цифра, по которой человек решает, читать паспорт дальше или закрыть jar.
  function auditOwnHits(rep) {
    var n = 0, f = (rep || {}).flags || {}, keys = Object.keys(f);
    keys.forEach(function (k) {
      (f[k] || []).forEach(function (h) { if (auditWhere(rep, h.at) === "own") n++; });
    });
    return n;
  }

  // Первый адрес из паспорта, по которому имеет смысл прыгать: сначала свои классы с
  // признаками, иначе любой разобранный класс. Самопроверка жмёт именно эту ссылку.
  function auditTarget(rep) {
    var f = (rep || {}).flags || {}, keys = Object.keys(f), i, j;
    for (i = 0; i < keys.length; i++) {
      for (j = 0; j < (f[keys[i]] || []).length; j++) {
        var at = f[keys[i]][j].at;
        if (at && /\.class$/i.test(at) && auditWhere(rep, at) === "own") return at;
      }
    }
    for (i = 0; i < keys.length; i++) {
      for (j = 0; j < (f[keys[i]] || []).length; j++) if (f[keys[i]][j].at) return f[keys[i]][j].at;
    }
    return ((rep.byClass || [])[0] || {}).at || "";
  }

  /**
   * Переход к объявлению из любой строки паспорта: переключаемся в декомпилятор, открываем
   * файл и подсвечиваем нужную строку. Для класса внутри вложенного jar честный ответ —
   * показать сам .jar: распаковки в памяти движок не делает.
   */
  function auditJump(at, needle) {
    var s = String(at || "");
    var bang = s.indexOf("!");
    if (bang >= 0) {
      var host = s.slice(0, bang), inner = s.slice(bang + 1);
      var e = S.arc && S.arc.entries.filter(function (x) { return x.name === host; })[0];
      if (e) {
        setShell("de");
        pick(e);
        toast("«" + inner + "» лежит внутри " + host.split("/").pop() + " — открыт сам вложенный jar, его хэш и вердикт в таблице", "warn");
      } else toast("класс внутри вложенного jar " + host + " — откройте этот jar отдельным файлом", "warn");
      return { ok: false, nested: true, at: s };
    }
    if (!S.arc) {
      toast("паспорт собран с диска: чтобы перейти к классу, откройте тот же jar в декомпиляторе", "warn");
      return { ok: false, noarc: true, at: s };
    }
    var hit = findEntry(s) || findEntry(s.replace(/^\/+/, ""));
    if (!hit) {
      hit = S.arc.entries.filter(function (x) {
        return !x.dir && (x.name === s || /\/versions\/[^/]+\/.+$/i.test(x.name) && x.name.slice(-s.length) === s);
      })[0];
    }
    if (!hit) { status("в открытом архиве нет «" + s + "»", "warn"); return { ok: false, missing: true, at: s }; }
    setShell("de");
    if (needle) { S.find = String(needle); var f = $("find"); if (f) f.value = S.find; }
    pick(hit);
    var line = revealRow(function (txt) {
      return needle ? txt.toLowerCase().indexOf(String(needle).toLowerCase()) >= 0
        : /\b(class|interface|enum|record)\s+/.test(txt);
    });
    status("переход: " + s + (line ? " · строка " + line : ""));
    return { ok: true, at: s, line: line };
  }

  // Найти в открытом исходнике первую строку под тест и показать её.
  function revealRow(test) {
    var pane = $("pane");
    if (!pane || !pane.querySelectorAll) return 0;
    var rows = pane.querySelectorAll(".code > div");
    for (var i = 0; i < rows.length; i++) {
      if (test(rows[i].textContent)) {
        rows[i].classList.add("hit");
        try { rows[i].scrollIntoView({ block: "center" }); } catch (e) { rows[i].scrollTop = 0; }
        (function (r) { setTimeout(function () { r.classList.remove("hit"); }, 2000); })(rows[i]);
        return i + 1;
      }
    }
    return 0;
  }

  /* ------------------------------------------------- переход по имени класса */

  // Карта «имя → путь в архиве» для кликабельных имён в исходнике. Короткие имена с
  // конфликтом выбрасываем: ссылаться на первый попавшийся класс из двух одинаковых —
  // значит водить человека не туда.
  function jdMap() {
    if (S.jdmap) return S.jdmap;
    var m = Object.create(null), dup = Object.create(null);
    if (S.arc) {
      classesIn(S.arc).forEach(function (e) {
        var p = e.name.replace(/\.class$/i, "");
        var simple = p.split("/").pop();
        var top = simple.replace(/\$.*$/, "");
        var dir = p.slice(0, p.length - simple.length);
        var fq = dir ? dir.replace(/\//g, ".") + top : top;
        [[fq, e.name], [simple, e.name], [dir + top, e.name]].forEach(function (pair) {
          var k = pair[0], v = pair[1];
          if (dup[k]) return;
          if (m[k] && m[k] !== v) { delete m[k]; dup[k] = 1; return; }
          m[k] = v;
        });
      });
    }
    S.jdmap = m;
    return m;
  }

  /**
   * Разметка строки исходника: имена классов из этого же архива становятся ссылками,
   * остальное — как рисовал hl(). Строки и комментарии не трогаем: в них «Foo.Bar» —
   * текст, а не тип.
   */
  function jd(line) {
    var map = jdMap();
    if (!map || !line || !Object.keys(map).length) return hl(line);
    var out = "", i = 0, n = line.length;
    while (i < n) {
      var c = line.charAt(i);
      if (c === "/" && line.charAt(i + 1) === "/") { out += hl(line.slice(i)); break; }
      if (c === '"' || c === "'") {
        var j = i + 1;
        while (j < n) {
          if (line.charAt(j) === "\\") { j += 2; continue; }
          if (line.charAt(j) === c) { j++; break; }
          j++;
        }
        out += hl(line.slice(i, Math.min(j, n)));
        i = Math.min(j, n);
        continue;
      }
      var m = /^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*/.exec(line.slice(i));
      if (m) {
        var tok = m[0], ref = map[tok];
        if (ref) out += '<a class="jd" href="#" data-ref="' + esc(ref) + '" title="к объявлению — ' + esc(ref) + '">' + esc(tok) + "</a>";
        else out += kw(tok);
        i += tok.length;
        continue;
      }
      out += esc(c);
      i++;
    }
    return out;
  }

  /* --------------------------------------------------------- сравнение двух jar */

  // Правая половина сравнения: паспорт второго файла. Левая — уже собранный (или открытый
  // сейчас): так «Сравнить два jar» работает и с парой «подозрительный ↔ официальный»,
  // когда ни один из них не является архивом в декомпиляторе.
  function auditOther(u8, name) {
    var A = AA();
    if (!A) return null;
    if (!AUD.rep && S.bytes) auditDo(S.bytes, S.name || "archive");
    if (!AUD.rep) { AUD.err = "слева нечего сравнивать — соберите паспорт первого файла"; show(); return null; }
    var t0 = Date.now();
    AUD.repB = A.passport(u8, name, { nested: auditCfg().nested });
    AUD.ms = Date.now() - t0;
    try { AUD.diff = A.diff(AUD.rep, AUD.repB); } catch (e) { AUD.err = "сравнение не вышло: " + ((e && e.message) || e); AUD.diff = null; }
    show();
    status(AUD.diff ? "сравнение: +" + AUD.diff.added.length + " / −" + AUD.diff.removed.length +
      " / ~" + AUD.diff.changed.length + " классов" : AUD.err, AUD.diff && AUD.diff.added.length ? "warn" : "");
    return AUD.diff;
  }

  function auditDiffRun(a, b) {
    var A = AA();
    if (!A || !a || !b) { AUD.err = "нужны оба архива"; return null; }
    AUD.diff = A.diff(a, b);
    AUD.repB = b;
    show();
    return AUD.diff;
  }

  /* ------------------------------------------------------- поиск по исходникам */

  /**
   * Медленный слой поиска: декомпилируем класс за классом и ищем по строкам исходника,
   * плюс текст ресурсов. 4000 классов — порядка шести секунд, поэтому режем шаг по 250 мс
   * и честно показываем прогресс: результаты появляются по ходу, а не в конце.
   */
  function auditScan(q) {
    if (!S.arc) { AUD.err = "исходники есть только у открытого архива"; show(); return; }
    var list = classesIn(S.arc);
    var res = S.arc.entries.filter(function (e) {
      return !e.dir && /\.(ya?ml|json|properties|txt|cfg|conf|ini|md|html?|xml|sql|toml)$/i.test(e.name);
    });
    var total = list.length + res.length, done = 0, low = String(q).toLowerCase();
    var hits = [], bad = 0;
    AUD.scan = { on: true, done: 0, total: total, q: q };
    AUD.hits = { query: q, rows: hits, total: 0, src: true };
    (function step() {
      var t0 = Date.now();
      while (done < total && Date.now() - t0 < 250) {
        if (done < list.length) {
          var e = list[done];
          try {
            var cls = R.parseClass(bytesOf(e));
            var src = cls && cls.ok !== false ? R.decompile(cls, { source: e.name, lineNumbers: false, showSynthetic: S.opts.synth }).text : "";
            src.split("\n").forEach(function (l, k) {
              if (l.toLowerCase().indexOf(low) < 0) return;
              if (hits.length < 600) hits.push({ kind: "src", at: e.name, text: l.trim().slice(0, 180), extra: "строка " + (k + 1) });
            });
          } catch (err) { bad++; }
        } else {
          var re2 = res[done - list.length];
          try {
            var txt = jdText(re2);
            txt.split("\n").forEach(function (l, k) {
              if (l.toLowerCase().indexOf(low) < 0) return;
              if (hits.length < 600) hits.push({ kind: "res", at: re2.name, text: l.trim().slice(0, 180), extra: "строка " + (k + 1) });
            });
          } catch (err) { bad++; }
        }
        done++;
        AUD.scan.done = done;
      }
      AUD.hits.total = hits.length;
      if (auditUI) auditUI.scan();
      prog(done / total);
      status("искать в исходниках: просмотрено " + done + " из " + total + (bad ? " · сбоев " + bad : ""));
      if (done < total) return setTimeout(step, 0);
      AUD.scan.on = false;
      prog(1);
      if (auditUI) auditUI.scan();
    })();
  }

  function jdText(e) {
    try {
      var u8 = readEntry(e);
      if (e.text) return e.text;
      return new TextDecoder("utf-8", { fatal: false }).decode(u8);
    } catch (err) { return ""; }
  }

  /* ------------------------------------------------------------------- экран */

  function auditView(pane) {
    var A = AA();
    var box = el("section", "audit");
    box.appendChild(el("h2", null, "Аудит jar"));

    // Про один архив здесь два разных вопроса: «опасно ли» и «хорошо ли написано».
    // Четвёртой оболочки в доке ради этого не появляется — переключение этой полосой.
    var tabs = el("div", "atabs");
    [["risk", "Вредоносный код", "паспорт: хэши, сетевые вызовы, exec, подозрительные строки, сравнение двух jar"],
    ["quality", "Качество", "разбор кода: 68 правил в девяти категориях, профиль счёта и сравнение jar"]]
      .forEach(function (t) {
        var b = el("button", "atab" + (AUD.tab === t[0] ? " active" : ""), t[1]);
        b.title = t[2];
        b.onclick = function () { if (AUD.tab !== t[0]) { AUD.tab = t[0]; show(); } };
        tabs.appendChild(b);
      });
    box.appendChild(tabs);

    if (AUD.tab === "quality") {
      box.appendChild(el("p", "anote",
        "Разбор без запуска: читаем plugin.yml, конфиг, ресурсы и байткод своих классов, прогоняем " +
        "68 правил в девяти категориях и считаем от них балл. Профиль счёта можно сменить, " +
        "категорию — выключить плиткой, а несколько jar — сравнить таблицей. Балл говорит про то, как плагин написан, " +
        "а не про то, вредит ли он серверу — за этим на соседнюю вкладку."));
      qualityView(box);
      pane.appendChild(box);
      return;
    }

    box.appendChild(el("p", "anote",
      "Паспорт плагина без запуска: sha256 всех файлов внутри, списки сетевых вызовов, exec, " +
      "подозрительных строк и адресов, плюс сравнение двух архивов по классам. Балл — это " +
      "подсказка, а не приговор: читаем пул констант и ресурсы, байткод не исполняем."));

    if (!A) {
      box.appendChild(el("div", "note bad", "Модуль аудита не загрузился — вкладка не работает."));
      pane.appendChild(box);
      return;
    }

    // --- полоса действий
    var bar = el("div", "abar");
    var bRun = el("button", "btn glass abtn", "Паспорт");
    bRun.title = "разобрать открытый архив по классам и ресурсам";
    bRun.onclick = function () { auditRun(); };
    var bFile = el("button", "btn glass abtn", "Jar с диска");
    bFile.title = "взять файл проводником и построить паспорт, не трогая открытый архив";
    bFile.onclick = function () { var f = $("auditFile"); if (f) f.click(); };
    var bCmp = el("button", "btn glass abtn", "Сравнить два jar");
    bCmp.title = "второй файл слева от него — тот, с чем сравниваем";
    bCmp.onclick = function () { var f = $("auditFile2"); if (f) f.click(); };
    var bMd = el("button", "btn glass abtn", "Отчёт .md");
    bMd.title = "markdown с хэшами — вставить в баг-репорт или в чат";
    bMd.onclick = function () { auditExport("md"); };
    var bJs = el("button", "btn glass abtn", "Отчёт .json");
    bJs.title = "машина-читаемый дамп: те же данные, что на экране";
    bJs.onclick = function () { auditExport("json"); };
    [bRun, bFile, bCmp, bMd, bJs].forEach(function (b) { b.disabled = !!AUD.busy; bar.appendChild(b); });
    bMd.disabled = bJs.disabled = !AUD.rep;

    var nest = el("label", "acheck");
    var nsel = el("select");
    nsel.className = "anest";
    [["0", "вложенные jar: не читать"], ["1", "вложенные jar: хэш и вердикт"], ["2", "вложенные jar: разбирать вглубь"]]
      .forEach(function (o) { var e = el("option", null, o[1]); e.value = o[0]; nsel.appendChild(e); });
    nsel.value = String(auditCfg().nested);
    nsel.onchange = function () { auditCfg({ nested: nsel.value }); status("глубина вложенных jar: " + nsel.value); };
    nest.appendChild(nsel);
    bar.appendChild(nest);

    var srcw = el("label", "acheck");
    var srci = el("input"); srci.type = "checkbox"; srci.checked = !!auditCfg().src;
    srci.onchange = function () { auditCfg({ src: srci.checked }); status(srci.checked ? "поиск будет читать восстановленный исходник" : "поиск только по пулу констант — быстрее"); };
    srcw.appendChild(srci); srcw.appendChild(el("span", null, "искать в исходниках"));
    bar.appendChild(srcw);

    var meta = el("span", "ameta");
    meta.textContent = AUD.rep
      ? pl(AUD.rep.classes, "класс", "класса", "классов") + " · " + kb(AUD.rep.size) + " · " + AUD.ms + " мс"
      : S.arc ? "архив открыт — нажмите «Паспорт»" : "архива нет";
    bar.appendChild(meta);
    box.appendChild(bar);

    if (AUD.err) box.appendChild(el("div", "note bad", AUD.err));
    if (AUD.busy) {
      box.appendChild(el("div", "note", "читаю архив и пулы констант … большой jar считает несколько секунд"));
      pane.appendChild(box);
      auditUI = { scan: function () { } };
      return;
    }

    var rep = AUD.rep;
    if (!rep) {
      box.appendChild(el("div", "note",
        "Откройте jar (Ctrl+O) и нажмите «Паспорт», либо возьмите файл кнопкой «Jar с диска». " +
        "Сравнение: «Сравнить два jar» — текущий архив слева, файл справа от него."));
      pane.appendChild(box);
      auditUI = { scan: function () { } };
      return;
    }

    // --- вердикт
    var v = rep.verdict || { level: "ok", score: 0, reasons: [], caps: 0, evid: 0 };
    var ver = el("div", "averdict a" + v.level);
    var lv = el("div", "alevel");
    lv.appendChild(el("span", "atag atag-" + v.level, auditLevel(v.level)));
    lv.appendChild(el("b", "ascore", String(v.score)));
    lv.appendChild(el("span", "asub", " из 100+ · возможности " + (v.caps || 0) + " + доказательства " + (v.evid || 0)));
    ver.appendChild(lv);
    var ul = el("ul", "areasons");
    (v.reasons || []).forEach(function (r) {
      var li = el("li", null, r);
      var m = /([A-Za-z0-9_.$/-]+\.class)/.exec(r);
      if (m) {
        var a = el("button", "alink", "к классу");
        a.onclick = function () { auditJump(m[1], ""); };
        li.appendChild(a);
      }
      ul.appendChild(li);
    });
    if (!(v.reasons || []).length) ul.appendChild(el("li", "aempty", "признаков нет — но это не гарантия чистоты: байткод не исполняется"));
    ver.appendChild(ul);
    box.appendChild(ver);

    // --- кто файл
    var idn = el("table", "t");
    idn.appendChild(tr(null, ["поле", "значение"]));
    (function () {
      var p = rep.plugin || rep.velocity || rep.bungee || {};
      [["файл", rep.name + " · " + kb(rep.size)],
      ["sha256", rep.sha256],
      ["записей / классов", rep.entries + " / " + rep.classes + (rep.skipped ? " · пропущено " + rep.skipped : "")],
      ["тип", p.main ? (rep.plugin ? "plugin.yml (Bukkit)" : rep.velocity ? "velocity-plugin.json" : "bungee.yml") : (rep.manifest && rep.manifest["Main-Class"] ? "обычный jar с Main-Class" : "не плагин Bukkit")],
      ["имя / версия", (p.name || "?") + " · " + (p.version || "?")],
      ["главный класс", p.main || (rep.manifest && rep.manifest["Main-Class"]) || "—"],
      ["api-version", p["api-version"] || p.api_version || "—"],
      ["своё пространство", rep.own || "—"],
      ["островки классов", (rep.orphans || []).length ? (rep.orphans || []).length + " — вне своего пакета" : "нет"],
      ["разобрал движок", String(rep.parsedWith || "")]].forEach(function (row) {
        idn.appendChild(tr(null, [row[0], row[1]], "mono"));
      });
    })();
    box.appendChild(cardWith("файл", idn));

    // --- признаки
    var keys = Object.keys(rep.flags || {});
    var tf = el("table", "t");
    tf.appendChild(tr(null, ["вид", "что это", "всего", "в своей кодовой базе", "" ]));
    keys.forEach(function (k) {
      var list = rep.flags[k] || [], c = auditCounts(rep, k);
      var r = el("tr", AUD.open === k ? "on" : null);
      r.appendChild(el("td", "mono ak", k));
      r.appendChild(el("td", null, (A.RISK.filter(function (x) { return x.key === k; })[0] || {}).title || k));
      r.appendChild(el("td", "mono", String(list.length)));
      r.appendChild(el("td", "mono", "своё " + c.own + " · остров " + c.orphan + " · библиотеки " + c.lib));
      var td = el("td");
      var b = el("button", "alink", AUD.open === k ? "скрыть" : "показать");
      b.onclick = function () { AUD.open = AUD.open === k ? "" : k; show(); };
      td.appendChild(b);
      r.appendChild(td);
      tf.appendChild(r);
    });
    box.appendChild(cardWith("признаки · " + pl(keys.length, "вид", "вида", "видов"), tf));
    if (AUD.open && (rep.flags[AUD.open] || []).length) {
      var th = el("table", "t");
      th.appendChild(tr(null, ["класс", "откуда видно", "где лежит"]));
      (rep.flags[AUD.open] || []).slice(0, auditCfg().lib ? 4000 : 400).forEach(function (h) {
        var r = el("tr");
        var c1 = el("td", "mono");
        var a = el("button", "alink amono", h.at);
        a.title = "открыть класс и подсветить " + h.how;
        a.onclick = function () { auditJump(h.at, h.how); };
        c1.appendChild(a);
        r.appendChild(c1);
        r.appendChild(el("td", "mono", h.how));
        r.appendChild(el("td", null, auditWhere(rep, h.at) === "own" ? "свой код" : auditWhere(rep, h.at) === "orphan" ? "островок вне своего пакета" : "библиотека"));
        th.appendChild(r);
      });
      box.appendChild(cardWith("признаки · " + AUD.open + " · " + (rep.flags[AUD.open] || []).length, th));
    }

    // --- адреса, base64, ссылки
    if ((rep.ioc || []).length) {
      var ti = el("table", "t");
      ti.appendChild(tr(null, ["метка", "насколько серьёзно", "что нашли", "где"]));
      rep.ioc.slice(0, 300).forEach(function (x) {
        var r = el("tr");
        r.appendChild(el("td", "mono", x.tag));
        r.appendChild(el("td", null, x.level === "bad" ? "красный флаг" : x.level === "watch" ? "на заметку" : "фон"));
        var c = el("td", "mono");
        c.appendChild(el("span", "aclip", x.hit));
        r.appendChild(c);
        var cd = el("td");
        if (x.at) { var b2 = el("button", "alink", "открыть"); b2.onclick = function () { auditJump(x.at, x.hit); }; cd.appendChild(b2); }
        r.appendChild(cd);
        ti.appendChild(r);
      });
      box.appendChild(cardWith("адреса и метки извне · " + rep.ioc.length, ti));
    }
    if ((rep.b64 || []).length) {
      var tb = el("table", "t");
      tb.appendChild(tr(null, ["в пуле", "распаковывается в", "метки"]));
      rep.b64.slice(0, 120).forEach(function (x) {
        var r = el("tr");
        r.appendChild(el("td", "mono", x.b64 + (x.b64.length >= 64 ? "…" : "")));
        var c = el("td", "mono aclip", x.decoded);
        r.appendChild(c);
        r.appendChild(el("td", "mono", (x.ioc || []).join(", ") || "—"));
        tb.appendChild(r);
      });
      box.appendChild(cardWith("base64 · " + rep.b64.length + " (прямые ссылки — так прячут дроппер)", tb));
    }
    if ((rep.urls || []).length) {
      var tu = el("table", "t");
      tu.appendChild(tr(null, ["ссылка", "класс"]));
      rep.urls.slice(0, 200).forEach(function (x) {
        var r = el("tr");
        r.appendChild(el("td", "mono aclip", x.url || String(x)));
        var c = el("td");
        var b3 = el("button", "alink amono", x.at || "");
        b3.onclick = function () { auditJump(x.at, x.url); };
        c.appendChild(b3);
        r.appendChild(c);
        tu.appendChild(r);
      });
      box.appendChild(cardWith("ссылки из классов · " + rep.urls.length, tu));
    }

    // --- вложенные jar, нативные, подписи, крючки
    if ((rep.nested || []).length) {
      var tn = el("table", "t");
      tn.appendChild(tr(null, ["путь", "размер", "sha256", "вердикт", ""]));
      rep.nested.forEach(function (n) {
        var r = el("tr");
        var c0 = el("td", "mono");
        var b4 = el("button", "alink amono", n.at);
        b4.onclick = function () { auditJump(n.at, ""); };
        c0.appendChild(b4);
        r.appendChild(c0);
        r.appendChild(el("td", "mono", kb(n.size || 0)));
        r.appendChild(el("td", "mono aclip", n.sha256));
        r.appendChild(el("td", null, auditLevel((n.verdict || {}).level || "ok") + " · " + ((n.verdict || {}).score || 0)));
        var c5 = el("td");
        if ((n.verdict || {}).level === "bad") {
          var b5 = el("button", "alink", "раскрыть");
          b5.onclick = function () { AUD.open = "nested:" + n.at; show(); };
          c5.appendChild(b5);
        }
        r.appendChild(c5);
        tn.appendChild(r);
      });
      box.appendChild(cardWith("jar внутри · " + rep.nested.length + " (у каждого свой хэш — сверяйте с официальным)", tn));
      var deep = Object.keys(AUD).length && AUD.open.indexOf("nested:") === 0 ? rep.nested.filter(function (n) { return n.at === AUD.open.slice(7); })[0] : null;
      if (deep) {
        var td2 = el("table", "t");
        td2.appendChild(tr(null, ["класс", "признаки"]));
        (deep.byClass || []).slice(0, 200).forEach(function (c) {
          if (!(c.keys || []).length) return;
          td2.appendChild(tr(null, [c.at, c.keys.join(", ") + ((c.refs || []).length ? " · ссылок " + c.refs.length : "")], "mono"));
        });
        box.appendChild(cardWith("содержимое " + deep.at, td2));
      }
    }
    if ((rep.natives || []).length) {
      var tv = el("table", "t");
      tv.appendChild(tr(null, ["файл", "размер", "sha256"]));
      rep.natives.slice(0, 200).forEach(function (x) {
        tv.appendChild(tr(null, [x.at, kb(x.size || 0), x.sha256 || ""], "mono"));
      });
      box.appendChild(cardWith("нативные библиотеки · " + rep.natives.length + " (логику надо читать в dll — здесь её нет)", tv));
    }
    if (rep.signed && (rep.signed.blocks || []).length) {
      var ts = el("table", "t");
      ts.appendChild(tr(null, ["блок подписи", "статус"]));
      rep.signed.blocks.forEach(function (x) { ts.appendChild(tr(null, [x.name || x.at || String(x), x.ok === false ? "подпись не сходится" : "есть"], "mono")); });
      box.appendChild(cardWith("подписи jar", ts));
      box.appendChild(el("div", "note warn",
        "Подписанный jar, где подпись «не сходится», и есть признак подмены: править класс в " +
        "залитом на rscripts/vmarket jar нельзя именно поэтому."));
    }
    if ((rep.boot || []).length) {
      var tboot = el("table", "t");
      tboot.appendChild(tr(null, ["что", "почему важно"]));
      rep.boot.forEach(function (b) { tboot.appendChild(tr(null, [b.what, b.why], "mono")); });
      box.appendChild(cardWith("точки входа и крючки · " + rep.boot.length, tboot));
    }
    if ((rep.errors || []).length) {
      box.appendChild(el("div", "note warn", "Разбор прошёл не весь: " + rep.errors.slice(0, 8).join(" · ")));
    }

    // --- сравнение
    box.appendChild(auditDiffCard());

    // --- поиск
    box.appendChild(auditSearchCard());

    var blind = el("div", "note ablind");
    blind.innerHTML = "<b>Чего я не вижу.</b> Байткод не исполняется: строки, собранные из частей, " +
      "и адрес, прилетевший с сервера, остаются невидимыми. Нет строк из самих dll, нет " +
      "поведения при первой загрузке. Паспорт — это «где искать», а не «виноват».";
    box.appendChild(blind);

    pane.appendChild(box);
    auditUI = {
      scan: function () {
        var n = box.querySelector(".ascan");
        if (n && AUD.scan) n.textContent = "просеяно " + AUD.scan.done + " из " + AUD.scan.total + " · найдено " + (AUD.hits ? AUD.hits.rows.length : 0);
      },
    };
  }

  function auditDiffCard() {
    var box = el("div", "card adiff");
    box.appendChild(el("h4", null, "сравнение двух архивов"));
    if (!AUD.diff) {
      box.appendChild(el("p", "anote",
        "Кнопка «Сравнить два jar» берёт открытый архив слева и файл справа. Так видно, что " +
        "в подделке три лишних класса и появился shell, а остальное — байт в байт оригинал."));
      return box;
    }
    var d = AUD.diff;
    var ul = el("ul", "areasons");
    (d.summary || []).forEach(function (s) { ul.appendChild(el("li", null, s)); });
    box.appendChild(ul);
    var t = el("table", "t");
    t.appendChild(tr(null, ["запись", "статус", "детали"]));
    d.added.slice(0, 200).forEach(function (x) {
      var r = el("tr");
      var c = el("td", "mono");
      var b = el("button", "alink amono", x.at);
      b.onclick = function () { auditJump(x.at, ""); };
      c.appendChild(b);
      r.appendChild(c);
      r.appendChild(el("td", null, "только во втором"));
      r.appendChild(el("td", "mono", ((x.keys || []).join(", ") || "без признаков") + " · " + kb(x.size || 0)));
      t.appendChild(r);
    });
    d.removed.slice(0, 100).forEach(function (x) {
      var r = el("tr");
      r.appendChild(el("td", "mono", x.at));
      r.appendChild(el("td", null, "только в первом"));
      r.appendChild(el("td", "mono", "исчез код"));
      t.appendChild(r);
    });
    d.changed.slice(0, 100).forEach(function (x) {
      var r = el("tr");
      var c = el("td", "mono");
      var b = el("button", "alink amono", x.at);
      b.onclick = function () { auditJump(x.at, ""); };
      c.appendChild(b);
      r.appendChild(c);
      r.appendChild(el("td", null, "изменён"));
      r.appendChild(el("td", "mono", (x.delta > 0 ? "+" : "") + x.delta + " Б" +
        ((x.strings && x.strings.added || []).length ? " · строк +" + x.strings.added.length : "") +
        ((x.keys && x.keys.added || []).length ? " · новые признаки: " + x.keys.added.join(", ") : "")));
      t.appendChild(r);
    });
    box.appendChild(t);
    box.appendChild(el("p", "anh",
      "Слева: " + (AUD.rep || {}).name + " · " + ((AUD.rep || {}).sha256 || "").slice(0, 16) + "…   " +
      "Справа: " + (AUD.repB || {}).name + " · " + ((AUD.repB || {}).sha256 || "").slice(0, 16) + "…" +
      (d.identicalBytes ? " — это один и тот же файл" : "")));
    var bmd = el("button", "btn glass", "Дифф в .md");
    bmd.onclick = function () { download((AUD.rep ? AUD.rep.name.replace(/\.[^.]+$/, "") : "diff") + "-diff.md", AA().diffMarkdown(AUD.diff), "text/markdown;charset=utf-8"); status("дифф сохранён"); };
    box.appendChild(bmd);
    return box;
  }

  function auditSearchCard() {
    var box = el("div", "card asearch");
    box.appendChild(el("h4", null, "поиск по всему архиву"));
    var row = el("div", "asrow");
    var inp = el("input");
    inp.type = "text"; inp.className = "ainp mono"; inp.placeholder = "webhookUrl, javaw.exe, Socket.connect, /run\\(.*cmd/i";
    inp.value = AUD.query || "";
    inp.title = "две буквы минимум; /регэксп//i — регуляркой";
    var b = el("button", "btn glass", "Искать");
    var go = function () {
      AUD.query = inp.value;
      var q = AUD.query;
      if (q.length < 2) { AUD.hits = { query: q, need: "2 символа", rows: [], total: 0 }; show(); return; }
      if (!AUD.rep) { AUD.err = "сначала соберите паспорт"; show(); return; }
      var base = AA().search(AUD.rows || [], q, 300);
      AUD.hits = base;
      AUD.err = "";
      show();
      if (auditCfg().src && S.arc) auditScan(q);
      status("поиск: " + base.total + " совпадений в пулах и ресурсах" + (auditCfg().src ? " · добавляю исходники" : ""));
    };
    b.onclick = go;
    inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
    row.appendChild(inp); row.appendChild(b);
    var cnt = el("span", "anh acnt", AUD.hits ? pl(AUD.hits.total, "совпадение", "совпадения", "совпадений") : "");
    row.appendChild(cnt);
    box.appendChild(row);
    box.appendChild(el("span", "anh ascan", AUD.scan && AUD.scan.on ? "считаю…" : ""));
    if (AUD.hits && AUD.hits.need) box.appendChild(el("p", "anh", "нужно " + AUD.hits.need));
    if (AUD.hits && AUD.hits.rows && AUD.hits.rows.length) {
      var t = el("table", "t");
      t.appendChild(tr(null, ["что", "где", "фрагмент"]));
      AUD.hits.rows.slice(0, 300).forEach(function (x) {
        var r = el("tr");
        r.appendChild(el("td", null, x.kind));
        var c = el("td", "mono");
        var a = el("button", "alink amono", x.at || (x.jar || ""));
        a.onclick = function () { auditJump(x.at, x.mark || x.text); };
        c.appendChild(a);
        r.appendChild(c);
        r.appendChild(el("td", "mono aclip", (x.mark || x.text || "").slice(0, 140)));
        t.appendChild(r);
      });
      box.appendChild(t);
      if (AUD.hits.total > 300) box.appendChild(el("p", "anh", "показаны первые 300 из " + AUD.hits.total));
    } else if (AUD.hits && !AUD.hits.need) {
      box.appendChild(el("p", "anh", "ничего — в пулах констант и ресурсах такого нет"));
    }
    return box;
  }

  function auditExport(kind) {
    var A = AA();
    if (!AUD.rep) { status("сначала соберите паспорт", "warn"); return; }
    if (kind === "json") {
      var dump = JSON.parse(JSON.stringify(AUD.rep));
      dump.exportedAt = new Date().toISOString();
      dump.engine = (root.RuinDE || {}).version || "";
      download(AUD.rep.name.replace(/\.[^.]+$/, "") + "-audit.json", JSON.stringify(dump, null, 1), "application/json;charset=utf-8");
    } else {
      download(AUD.rep.name.replace(/\.[^.]+$/, "") + "-audit.md", A.toMarkdown(AUD.rep), "text/markdown;charset=utf-8");
    }
    status("отчёт сохранён: " + kind);
  }

  /* ==================================================================== *
   * РАЗБОР ПЛАГИНА НА КАЧЕСТВО (src/quality.js)
   * --------------------------------------------------------------------
   * Вторая вкладка страницы «Аудит»: «опасно?» и «хорошо ли написано» — два
   * вопроса про один архив, поэтому экран один и четвёртой оболочки в доке не
   * появляется. Балл считается как среднее шести категорий минус штраф за
   * ошибки: если просто вычитать все находки, обычный плагин получает 40 из
   * 100, и цифра перестаёт что-то значить. Прогон на экране идёт ровно через
   * review() — тот же путь, что в тестах и в самопроверке; отдельной «быстрой»
   * ветки, которую никто не проверял, здесь намеренно нет.
   * ==================================================================== */

  var QU = {
    rep: null, busy: false, err: "", ms: 0, file: "", open: "", query: "", lvl: "",
    // Профиль и набор категорий — это настройки: открыл вкладку, увидел тот же режим,
    // что и в прошлый раз. hist — разборы текущей сессии: оттуда и таблица сравнения,
    // и «вернуться к предыдущему jar».
    profile: "normal", cats: null, bytes: null, hist: [],
  };

  function QQ() { return root.RuinQuality; }

  function qLevel(l) {
    return l === "bad" ? "ошибка" : l === "warn" ? "замечание" : l === "ok" ? "чисто" : "справка";
  }

  /**
   * Профиль и категории доводим до того, что знает движок: чужое имя берём как «обычный»,
   * «всё включено» и «ничего не включено» — это null, а не пустой список (пустой выбор
   * движок трактует как суд по всем категориям, и балл не должен зависеть от порядка кликов).
   */
  function qSync() {
    var Q = QQ();
    if (!Q) return;
    if (!Q.PROFILE_BY_ID || !Q.PROFILE_BY_ID[QU.profile]) QU.profile = "normal";
    if (!QU.cats) return;
    var map = {}, n = 0;
    (Q.CATS || []).forEach(function (c) { map[c.id] = QU.cats[c.id] === 0 ? 0 : 1; n += map[c.id]; });
    QU.cats = (n && n < (Q.CATS || []).length) ? map : null;
  }

  function qOpts() {
    qSync();
    var o = { profile: QU.profile };
    if (QU.cats) o.cats = QU.cats;
    return o;
  }

  function qLoadCfg() {
    var q = CFG.qual;
    if (!q || typeof q !== "object") return;
    if (typeof q.profile === "string") QU.profile = q.profile;
    if (q.cats && typeof q.cats === "object" && !Array.isArray(q.cats)) {
      var m = {};
      Object.keys(q.cats).forEach(function (k) { m[k] = q.cats[k] ? 1 : 0; });
      QU.cats = m;
    }
    qSync();
  }

  function qSaveCfg() {
    CFG.qual = { profile: QU.profile, cats: QU.cats || {} };
    saveCfg();
  }

  /** Ядро: синхронный проход по архиву. sync нужен --selftest, без таймеров. */
  function qualityDo(u8, name, opt) {
    var Q = QQ();
    QU.busy = false;
    if (!Q) { QU.err = "модуль quality.js не загрузился"; QU.rep = null; return null; }
    QU.err = "";
    var t0 = Date.now();
    try {
      QU.rep = Q.review(u8, name, opt || qOpts());
      QU.file = name;
      QU.bytes = u8;
      QU.ms = Date.now() - t0;
      QU.rep.tookMs = QU.ms;
      qRemember(QU.rep, u8, QU.ms);
    } catch (e) {
      QU.rep = null;
      QU.err = "разбор не собрался: " + ((e && e.message) || e);
      QU.ms = Date.now() - t0;
    }
    status(QU.err ? QU.err
      : "качество: " + QU.rep.name + " · " + QU.rep.score.toFixed(1) + " из 100 (" + QU.rep.grade +
      ") · " + ((QU.rep.profile || {}).title || "обычный") +
      " · " + pl(QU.rep.stats.classes, "класс", "класса", "классов") + " · " + QU.ms + " мс",
      QU.err ? "warn" : "");
    return QU.rep;
  }

  /**
   * Один разбор на архив, свежие — первыми. Байты держим только для небольших файлов и
   * только у последних шести: иначе «сравнить десяток jar» съедал бы память открытого
   * проекта, а без байтов пересчёт профиля невозможен — это честно сказано в подсказке.
   */
  function qRemember(rep, u8, ms) {
    var key = String(rep.name || "?") + "@" + (rep.size || 0);
    for (var i = 0; i < QU.hist.length; i++) if (QU.hist[i].key === key) QU.hist.splice(i, 1);
    QU.hist.unshift({
      key: key, name: rep.name, at: Date.now(), ms: ms, rep: rep,
      bytes: (rep.size || 0) < 24 * 1024 * 1024 ? u8 : null,
    });
    while (QU.hist.length > 12) QU.hist.pop();
    for (var k = 6; k < QU.hist.length; k++) QU.hist[k].bytes = null;
  }

  /** Тот же архив, другой профиль: пересчёт без повторного чтения диска. */
  function qRescore() {
    var Q = QQ();
    if (!Q || !QU.rep) return null;
    var src = QU.bytes, name = QU.file || "archive";
    for (var i = 0; i < QU.hist.length; i++) {
      if (QU.hist[i].rep !== QU.rep) continue;
      if (!QU.hist[i].bytes) break;
      src = QU.hist[i].bytes; name = QU.hist[i].name;
      break;
    }
    if (!src) {
      status("профиль применится к следующему разбору: байты этого архива не держим в памяти", "warn");
      return null;
    }
    return qualityDo(src, name);
  }

  function qProfilePick(id) {
    var Q = QQ();
    if (!Q || !Q.PROFILE_BY_ID[id]) return;
    QU.profile = id;
    qSaveCfg();
    qRescore();
    show();
  }

  function qCatToggle(cat) {
    var Q = QQ();
    if (!Q) return;
    var map = {};
    (Q.CATS || []).forEach(function (c) { map[c.id] = !QU.cats || QU.cats[c.id] !== 0 ? 1 : 0; });
    if (map[cat] == null) return;
    map[cat] = map[cat] ? 0 : 1;
    QU.cats = map;
    qSync();
    qSaveCfg();
    qRescore();
    show();
  }

  /** Сравнение строится из разборов сессии: цифры в таблице обязаны быть теми же, что показаны выше. */
  function qCmp() {
    var Q = QQ();
    if (!Q || QU.hist.length < 2) return null;
    return Q.compare(QU.hist.map(function (h) { return h.rep; }));
  }

  function qCmpExport() {
    var Q = QQ(), cmp = qCmp();
    if (!Q || !cmp) { status("нужно минимум два разбора — «Сравнить jar» берёт несколько файлов сразу", "warn"); return; }
    download("ruin-quality-cmp.md", Q.compareMarkdown(cmp), "text/markdown;charset=utf-8");
    status("сравнение сохранено: " + cmp.rows.length + " архива, разброс " + cmp.spread);
  }

  function qHistoryDrop(i) {
    var h = QU.hist[i];
    if (!h) return;
    if (QU.rep === h.rep) {
      QU.hist.splice(i, 1);
      QU.rep = QU.hist.length ? QU.hist[0].rep : null;
      QU.bytes = QU.hist.length ? QU.hist[0].bytes : null;
      QU.file = QU.rep ? QU.rep.name : "";
      QU.ms = QU.rep ? QU.hist[0].ms : 0;
    } else QU.hist.splice(i, 1);
    show();
  }

  /** «Сравнить jar»: читаем выбранные файлы по очереди, каждый — своим разбором в историю. */
  function qualityFiles(files) {
    var list = Array.prototype.slice.call(files || []);
    if (!list.length) return;
    AUD.tab = "quality";
    if (S.shell !== "audit") setShell("audit"); else show();
    var i = 0;
    status("читаю " + pl(list.length, "архив", "архива", "архивов") + " …");
    (function next() {
      if (i >= list.length) {
        show();
        var cmp = qCmp();
        status(cmp ? "сравнение: " + cmp.rows.length + " архива · лучше " + cmp.best + ", хуже " + cmp.worst
          : "разобрано: " + pl(list.length, "архив", "архива", "архивов"));
        return;
      }
      var f = list[i++];
      f.arrayBuffer().then(function (buf) {
        qualityDo(new Uint8Array(buf), f.name);
        show();
        next();
      }, function (e) {
        QU.err = f.name + " не читается: " + ((e && e.message) || e);
        show();
        next();
      });
    })();
  }

  function qualityRun(opt) {
    opt = opt || {};
    var u8 = opt.bytes || S.bytes;
    var name = opt.name || S.name || "archive";
    if (!u8 || !u8.length) {
      QU.err = "нет архива — откройте jar (Ctrl+O) или возьмите файл кнопкой «Jar с диска»";
      if (opt.render !== false) show();
      status(QU.err, "warn");
      return null;
    }
    if (opt.sync) { var r = qualityDo(u8, name); if (opt.render !== false) show(); return r; }
    QU.busy = true;
    show();
    setTimeout(function () { qualityDo(u8, name); show(); }, 30);
    return null;
  }

  /** Вход с главного экрана и по Alt+Q: страница «Аудит», но вкладка «Качество». */
  function qualityStart() {
    AUD.tab = "quality";
    if (S.shell !== "audit") setShell("audit"); else show();
    qualityRun();
  }

  /**
   * Alt+Q: та же страница «Аудит», но сразу с вкладкой «Качество». Второе нажатие
   * возвращает паспорт — искать переключатель руками не нужно.
   */
  function qualityHotkey() {
    if (S.shell === "audit" && AUD.tab === "quality") { AUD.tab = "risk"; show(); return; }
    AUD.tab = "quality";
    if (S.shell !== "audit") setShell("audit"); else show();
    if (!QU.rep) qualityRun();
  }

  function qualityExport(kind) {
    var Q = QQ();
    if (!QU.rep) { status("сначала разберите jar", "warn"); return; }
    var stem = String(QU.rep.name || "jar").replace(/\.[^.]+$/, "");
    if (kind === "json") {
      var dump = JSON.parse(JSON.stringify(QU.rep));
      dump.exportedAt = new Date().toISOString();
      dump.engine = (root.RuinDE || {}).version || "";
      download(stem + "-quality.json", JSON.stringify(dump, null, 1), "application/json;charset=utf-8");
    } else {
      download(stem + "-quality.md", Q.toMarkdown(QU.rep), "text/markdown;charset=utf-8");
    }
    status("отчёт сохранён: " + kind);
  }

  // Одно и то же правило в двенадцати местах — это одна строка с «×12», а не
  // двенадцать строк, из-за которых список невозможно прочитать.
  function qGroup(rep, query, lvl) {
    var needle = String(query || "").toLowerCase(), by = {}, order = [];
    (rep.findings || []).forEach(function (f) {
      if (lvl && f.level !== lvl) return;
      if (needle && (String(f.rule) + " " + f.title + " " + f.at + " " + f.text + " " + f.extra).toLowerCase().indexOf(needle) < 0) return;
      var g = by[f.rule];
      if (!g) {
        g = by[f.rule] = { rule: f.rule, title: f.title, level: f.level, cat: f.cat, why: f.why, fix: f.fix, items: [], n: 0, nos: 0 };
        order.push(g);
      }
      g.items.push(f);
      g.n += f.n || 1;
      if (f.noScore) g.nos++;
    });
    order.forEach(function (g) { g.off = g.nos === g.items.length ? 1 : 0; });
    var w = { bad: 0, warn: 1, info: 2 };
    order.sort(function (a, b) {
      return (w[a.level] - w[b.level]) || (b.n - a.n) || String(a.rule).localeCompare(String(b.rule));
    });
    return order;
  }

  // Адрес в списке короткая: «GuiListener.class:88», а не путь с именем jar.
  // Полный путь остаётся в title и в отчёте, и по нему же идёт переход.
  function qAt(at) {
    var s = String(at || "").replace(/^.*!/, "");
    var m = /^(?:.*\/)?([^/]+)$/.exec(s);
    return m ? m[1] : (s || "—");
  }

  function qLink(parent, at) {
    var b = el("button", "alink amono", qAt(at));
    b.title = String(at || "");
    b.onclick = function () { auditJump(at, ""); };
    parent.appendChild(b);
    return b;
  }

  /* ---------------------------------------------------------------- дашборд */

  /*
   * Кольцо и радар нарисованы svg, и цвет у них несёт класс, а не атрибут:
   * var(--good) внутри stroke="…" браузер не раскрывает, а в CSS-правиле
   * раскрывает — только так подсветка следует за темой пользователя.
   */
  var SVGNS = "http://www.w3.org/2000/svg";

  function sv(tag, at, cls) {
    var n = document.createElementNS(SVGNS, tag);
    if (at) Object.keys(at).forEach(function (k) { n.setAttribute(k, at[k]); });
    if (cls) n.setAttribute("class", cls);
    return n;
  }

  function svText(x, y, s, cls, anchor) {
    var t = sv("text", { x: x.toFixed(1), y: y.toFixed(1), "text-anchor": anchor || "middle" }, cls);
    t.textContent = s;
    return t;
  }

  // Полоса баллов та же, что у шкал категорий: a — чисто, d — плохо.
  function band(v) { return v >= 90 ? "a" : v >= 75 ? "b" : v >= 55 ? "c" : "d"; }

  function qRing(rep) {
    var box = el("div", "qgauge");
    var R = 82, C = 2 * Math.PI * R;
    var pct = Math.max(0, Math.min(100, rep.score));
    var svg = sv("svg", { viewBox: "0 0 200 200", "aria-hidden": "true" }, "qring");
    svg.appendChild(sv("circle", { cx: 100, cy: 100, r: R, "stroke-width": 13 }, "qtrack"));
    for (var i = 0; i < 20; i++) {
      // Риска каждые 5 баллов: дуга 88 и дуга 92 на глаз одинаковы, а по рискам
      // разницу видно, и человек не принимает 88 за «почти чисто».
      var a = (i / 20) * 2 * Math.PI - Math.PI / 2;
      var big = i % 4 === 0, r1 = R + 9, r2 = R + (big ? 15 : 11);
      svg.appendChild(sv("line", {
        x1: (100 + r1 * Math.cos(a)).toFixed(1), y1: (100 + r1 * Math.sin(a)).toFixed(1),
        x2: (100 + r2 * Math.cos(a)).toFixed(1), y2: (100 + r2 * Math.sin(a)).toFixed(1),
        "stroke-width": big ? 1.7 : 1,
      }, "qtick"));
    }
    svg.appendChild(sv("circle", {
      cx: 100, cy: 100, r: R, "stroke-width": 13, "stroke-linecap": "round",
      "stroke-dasharray": C.toFixed(1), "stroke-dashoffset": (C * (1 - pct / 100)).toFixed(1),
      transform: "rotate(-90 100 100)",
    }, "qarc qarc-" + rep.level));
    box.appendChild(svg);

    var mid = el("div", "qgmid");
    var badge = el("div", "qgrade " + rep.level, rep.score.toFixed(1));
    var pf = rep.profile || {};
    badge.title = "средневзвешенное по включённым категориям минус штраф за ошибки · всего снято " +
      rep.lost + " · потолок одной категории " + (pf.catCap || 45);
    mid.appendChild(badge);
    mid.appendChild(el("div", "qword", rep.grade));
    box.appendChild(mid);
    return box;
  }

  /**
   * Оси — ВСЕ категории, а не только судившиеся: выключенная должна быть видна
   * провалом в центр, иначе радар на двух режимах менял бы форму figure и
   * сравнивать снимки было бы нельзя.
   */
  function qRadar(rep) {
    var Q = QQ(), box = el("div", "qradar"), by = {};
    (rep.groups || []).forEach(function (g) { by[g.id] = g; });
    var gs = (Q && Q.CATS && Q.CATS.length ? Q.CATS : null)
      ? Q.CATS.map(function (c) {
        return by[c.id] || { id: c.id, title: c.title, short: c.short || c.title, score: 0, off: 1, findings: [] };
      })
      : (rep.groups || []).slice();
    var n = gs.length || 1;
    // Рамок шире самого паука: подписи «зависим.» и «производительность» при якорях
    // start/end влезали бы за край viewBox и обрезались бы — поэтому по 38 px запаса сбоку.
    var CX = 170, CY = 118, R = 80;
    var svg = sv("svg", { viewBox: "0 0 340 236", "aria-hidden": "true" }, "qsvg");
    var ang = function (i) { return (i / n) * 2 * Math.PI - Math.PI / 2; };
    var px = function (i, f) { return CX + R * f * Math.cos(ang(i)); };
    var py = function (i, f) { return CY + R * f * Math.sin(ang(i)); };
    [1, 0.75, 0.5, 0.25].forEach(function (f) {
      var pts = [];
      for (var i = 0; i < n; i++) pts.push(px(i, f).toFixed(1) + "," + py(i, f).toFixed(1));
      svg.appendChild(sv("polygon", { points: pts.join(" ") }, f === 1 ? "qgrid qgrid-o" : "qgrid"));
    });
    for (var k = 0; k < n; k++) {
      svg.appendChild(sv("line", { x1: CX, y1: CY, x2: px(k, 1).toFixed(1), y2: py(k, 1).toFixed(1) }, "qaxis"));
    }
    function frac(g) { return g.off ? 0.015 : Math.max(0.02, Math.min(1, g.score / 100)); }
    var vp = [];
    gs.forEach(function (g, i) { vp.push(px(i, frac(g)).toFixed(1) + "," + py(i, frac(g)).toFixed(1)); });
    svg.appendChild(sv("polygon", { points: vp.join(" ") }, "qpoly"));
    gs.forEach(function (g, i) {
      var d = sv("circle", { cx: px(i, frac(g)).toFixed(1), cy: py(i, frac(g)).toFixed(1), r: 3.2 },
        "qdot qdot-" + (g.off ? "x" : band(g.score)));
      var tt = sv("title");
      tt.textContent = g.title + " — " + g.score + (g.off ? " · не судится" : " · " + g.findings.length + " находок");
      d.appendChild(tt);
      svg.appendChild(d);
      var s = Math.sin(ang(i)), ax = px(i, 1);
      var anchor = Math.abs(ax - CX) < 10 ? "middle" : (ax > CX ? "start" : "end");
      var lx = px(i, 1.26) + (anchor === "start" ? 3 : anchor === "end" ? -3 : 0);
      var t = svText(lx, py(i, 1.26) + (s > 0.35 ? 9 : s < -0.35 ? -4 : 3), g.short,
        "qax" + (g.off ? " qax-off" : ""), anchor);
      var t2 = sv("title");
      t2.textContent = g.title + " — " + g.score;
      t.appendChild(t2);
      svg.appendChild(t);
    });
    box.appendChild(svg);
    box.appendChild(el("div", "qrmid", "центр — 0, край — 100 · " + pl(n, "ось", "оси", "осей") +
      ", провал в центр — категория выключена"));
    return box;
  }

  function qCatTiles(rep) {
    var Q = QQ(), grid = el("div", "qcats"), by = {};
    (rep.groups || []).forEach(function (g) { by[g.id] = g; });
    (Q.CATS || []).forEach(function (c) {
      var g = by[c.id], off = !g, score = g ? g.score : 0;
      var t = el("button", "qcat" + (off ? " qoff" : " lvl-" + band(score)));
      t.type = "button";
      t.title = c.note + " · клик — " + (off ? "вернуть категорию в разбор" : "исключить категорию из разбора") +
        (g ? " · вес " + g.weight + " · снято " + g.lost : "");
      t.onclick = function () { qCatToggle(c.id); };
      var l = el("div", "ql");
      l.appendChild(document.createTextNode(c.title));
      if (g && g.findings.length) l.appendChild(el("span", "qn", " " + g.findings.length));
      t.appendChild(l);
      t.appendChild(el("div", "qv", off ? "выкл" : String(Math.round(score))));
      var pb = el("div", "qbar" + (off ? "" : " lvl-" + band(score)));
      var fill = el("i");
      fill.style.width = (off ? 0 : Math.max(0, Math.min(100, score))).toFixed(0) + "%";
      pb.appendChild(fill);
      t.appendChild(pb);
      if (!g) {
        t.appendChild(el("div", "qcfind", "не судится — верните плиткой"));
      } else {
        var worst = null;
        ["bad", "warn"].forEach(function (lv) {
          if (!worst) g.findings.forEach(function (f) { if (!worst && f.level === lv) worst = f; });
        });
        if (!worst) worst = g.findings[0];
        t.appendChild(el("div", "qcfind", g.findings.length
          ? worst.title + (g.findings.length > 1 ? " + ещё " + (g.findings.length - 1) : "")
          : "ни одной находки"));
      }
      grid.appendChild(t);
    });
    return grid;
  }

  function qStats(rep) {
    var st = rep.stats || {}, p = rep.plugin || {};
    var box = el("div", "qmet");
    [
      [pl(st.classes, "класс", "класса", "классов"), "в архиве, своих " + st.ownClasses],
      [st.shaded ? "зашейдено " + st.shaded : "без зашейденных", "чужих пакетов " + st.extRoots],
      [pl(st.methods, "метод", "метода", "методов"), "полей " + st.fields + " · catch " + st.catches],
      [kb(rep.size), st.entries + " записей в zip"],
      ["Java " + (st.maxJava || "?"), "api-version " + (p.apiVersion || "—")],
      [rep.rules.fired + " / " + rep.rules.total, "правил сработало из " + rep.rules.total],
      [(rep.tookMs || QU.ms || 0) + " мс", "разбор без запуска кода"],
      [rep.noScore ? rep.noScore + " вне балла" : "всё в балле", "ошибок " + rep.counts.bad + " · замечаний " + rep.counts.warn],
    ].forEach(function (x) {
      var i = el("div", "qmi");
      i.appendChild(el("b", "qmv", String(x[0])));
      i.appendChild(el("span", "qmk", String(x[1])));
      box.appendChild(i);
    });
    if (st.nms) box.appendChild(el("div", "qmw", "нутряных обращений сервера (net.minecraft, craftbukkit): " + st.nms));
    if (rep.skipped) box.appendChild(el("div", "qmw", "классов пропущено сверх лимита: " + rep.skipped));
    if (rep.errors.length) box.appendChild(el("div", "qmw", "записей не разобралось: " + rep.errors.length));
    return box;
  }

  /**
   * Профиль меняет балл, но не список находок, поэтому он над итогом, а не в
   * настройках: человек должен видеть, при каком режиме стоит цифра.
   */
  function qModeBar(Q, rep) {
    var bar = el("div", "qmode");
    bar.appendChild(el("span", "qmlbl", "профиль"));
    (Q.PROFILES || []).forEach(function (p) {
      var b = el("button", "qpb" + (QU.profile === p.id ? " on" : ""), p.title);
      b.type = "button";
      b.title = p.note + " · снятие ×" + p.mult + " · потолок категории " + p.catCap +
        " · штраф за ошибки " + p.badStep + " до " + p.badCap;
      b.onclick = function () { qProfilePick(p.id); };
      bar.appendChild(b);
    });
    var off = rep ? (rep.catsOff || []) : [];
    var info = el("span", "qpres");
    info.appendChild(document.createTextNode(off.length
      ? "судим " + ((Q.CATS || []).length - off.length) + " из " + (Q.CATS || []).length + " категорий"
      : "все категории в разборе"));
    if (off.length) {
      info.appendChild(document.createTextNode(" · "));
      var r = el("button", "alink", "вернуть все");
      r.type = "button";
      r.onclick = function () { QU.cats = null; qSaveCfg(); qRescore(); show(); };
      info.appendChild(r);
    }
    bar.appendChild(info);
    if (rep) {
      var pf = rep.profile || {};
      var m = el("span", "qpmeta", "снято " + rep.lost);
      m.title = "потолок одной категории " + (pf.catCap || 45) + " · " + (pf.note || "");
      bar.appendChild(m);
    }
    return bar;
  }

  function qHistoryPick(i) {
    var h = QU.hist[i];
    if (!h) return;
    QU.rep = h.rep;
    QU.file = h.name;
    QU.bytes = h.bytes;
    QU.ms = h.ms;
    QU.open = "";
    show();
    status("показан разбор " + h.name + " · " + h.rep.score.toFixed(1) + " из 100");
  }

  function qHistory() {
    var card = el("div", "card");
    card.appendChild(el("h4", null, "разборы этой сессии"));
    var tb = el("table", "qhist");
    var hr = el("tr");
    [["jar", ""], ["балл", "num"], ["профиль", ""], ["находок", "num"], ["байты", "num"], ["", "num"]].forEach(function (h) {
      hr.appendChild(el("th", h[1] || null, h[0]));
    });
    var thead = el("thead");
    thead.appendChild(hr);
    tb.appendChild(thead);
    var tbody = el("tbody");
    QU.hist.forEach(function (h, i) {
      var tr = el("tr", h.rep === QU.rep ? "on" : null);
      var nm = el("td");
      var b = el("button", "alink", h.name);
      b.type = "button";
      b.title = new Date(h.at).toLocaleString() + " · показать этот разбор";
      b.onclick = function () { qHistoryPick(i); };
      nm.appendChild(b);
      tr.appendChild(nm);
      tr.appendChild(el("td", "num qsc-" + h.rep.level, h.rep.score.toFixed(1)));
      tr.appendChild(el("td", null, ((h.rep.profile || {}).title) || "обычный"));
      tr.appendChild(el("td", "num", String(h.rep.findings.length)));
      tr.appendChild(el("td", "num", h.bytes ? "в памяти" : "нет"));
      var del = el("td", "num");
      var x = el("button", "qdel", "убрать");
      x.type = "button";
      x.title = "убрать из сравнения";
      x.onclick = function () { qHistoryDrop(i); };
      del.appendChild(x);
      tr.appendChild(del);
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    card.appendChild(tb);
    card.appendChild(el("p", "qtip",
      "Свежие разборы — первыми, держим 12 последних. Байты архива остаются в памяти только у " +
      "первых шести и только пока файл меньше 24 МБ: без них профиль пересчитать нельзя, и в " +
      "графе «байты» это сказано честно."));
    return card;
  }

  function qCmpTable(cmp) {
    var card = el("div", "card");
    card.appendChild(el("h4", null, "сравнение"));
    var tb = el("table", "qcmp");
    var hr = el("tr");
    hr.appendChild(el("th", null, "jar"));
    hr.appendChild(el("th", "num", "балл"));
    (cmp.cats || []).forEach(function (c) {
      var t = el("th", "num", c.short);
      t.title = c.title;
      hr.appendChild(t);
    });
    hr.appendChild(el("th", "num", "находок"));
    var thead = el("thead");
    thead.appendChild(hr);
    tb.appendChild(thead);
    var tbody = el("tbody");
    cmp.rows.forEach(function (r, i) {
      var tr = el("tr", i === 0 ? "qbest" : (i === cmp.rows.length - 1 && cmp.rows.length > 1 ? "qworst" : null));
      var nm = el("td");
      var b = el("button", "alink", r.name);
      b.type = "button";
      b.title = "показать этот разбор";
      b.onclick = function () {
        for (var k = 0; k < QU.hist.length; k++) if (QU.hist[k].name === r.name) { qHistoryPick(k); return; }
        status("этого разбора уже нет в списке сессии", "warn");
      };
      nm.appendChild(b);
      tr.appendChild(nm);
      tr.appendChild(el("td", "num qsc-" + r.level, String(r.score)));
      (cmp.cats || []).forEach(function (c) {
        var v = r.by[c.id];
        tr.appendChild(el("td", "num", v == null ? "—" : String(v)));
      });
      tr.appendChild(el("td", "num", String(r.findings)));
      tbody.appendChild(tr);
    });
    tb.appendChild(tbody);
    card.appendChild(tb);
    card.appendChild(el("p", "qtip", (cmp.rows.length > 1
      ? "разброс " + cmp.spread + " балла · лучше всех " + cmp.best + " · хуже " + cmp.worst + " · средний " + cmp.avg
      : "разобран один архив — добавьте второй через «Сравнить jar», чтобы таблица стала списком") +
      " · профили в таблице: " + (cmp.profiles || []).join(", ")));
    return card;
  }

  /**
   * --selftest: вторая строка таблицы без второго файла на диске. Считаем её честно:
   * тот же архив, прогнанный движком в другом профиле, и имя это называет.
   */
  function qDupe(profileId) {
    var Q = QQ();
    if (!Q || !QU.rep) return null;
    var src = QU.bytes;
    for (var i = 0; i < QU.hist.length && !src; i++) if (QU.hist[i].rep === QU.rep) src = QU.hist[i].bytes;
    if (!src) { status("вторая строка не получилась: байты этого архива не в памяти", "warn"); return null; }
    var p = Q.PROFILE_BY_ID[profileId] || Q.PROFILE_BY_ID.strict;
    var o = qOpts();
    var rep = Q.review(src, String(QU.rep.name).replace(/\.jar$/i, "") + " · " + p.title + ".jar", o.profile === p.id
      ? o : { profile: p.id, cats: o.cats });
    rep.tookMs = 0;
    qRemember(rep, null, 0);
    return rep;
  }

  function qualityView(box) {
    var Q = QQ();

    // --- полоса действий
    var bar = el("div", "abar");
    var bRun = el("button", "btn glass abtn", "Разобрать");
    bRun.title = "пройтись по открытому jar: plugin.yml, конфиг, ресурсы и байткод своих классов";
    bRun.onclick = function () { qualityRun(); };
    var bFile = el("button", "btn glass abtn", "Jar с диска");
    bFile.title = "взять файл проводником и разобрать его, не подменяя открытый архив";
    bFile.onclick = function () { var f = $("qualityFile"); if (f) f.click(); };
    var bCmp = el("button", "btn glass abtn", "Сравнить jar");
    bCmp.title = "выберите несколько jar сразу: каждый разберётся, а ниже появится таблица баллов по категориям";
    bCmp.onclick = function () { var f = $("qualityFile"); if (f) f.click(); };
    var bMd = el("button", "btn glass abtn", "Отчёт .md");
    bMd.title = "markdown с оценками по категориям — в баг-репорт или в чат";
    bMd.onclick = function () { qualityExport("md"); };
    var bJs = el("button", "btn glass abtn", "Отчёт .json");
    bJs.title = "те же данные машиной читаемо";
    bJs.onclick = function () { qualityExport("json"); };
    var bCMd = el("button", "btn glass abtn", "Сравнение .md");
    bCMd.title = "таблица баллов по всем разборам сессии";
    bCMd.onclick = function () { qCmpExport(); };
    [bRun, bFile, bCmp, bMd, bJs, bCMd].forEach(function (b) { b.disabled = !!QU.busy; bar.appendChild(b); });
    if (QU.rep && !QU.busy) { bMd.disabled = false; bJs.disabled = false; }
    bCmp.disabled = bCMd.disabled = !!QU.busy;

    var lsel = el("select");
    lsel.className = "anest";
    [["", "все уровни"], ["bad", "только ошибки"], ["warn", "только замечания"], ["info", "только справки"]]
      .forEach(function (o) { var e = el("option", null, o[1]); e.value = o[0]; lsel.appendChild(e); });
    lsel.value = QU.lvl || "";
    lsel.onchange = function () { QU.lvl = lsel.value; show(); };
    bar.appendChild(lsel);

    var inp = el("input");
    inp.type = "text"; inp.className = "ainp";
    inp.placeholder = "фильтр: класс, правило, текст находки";
    inp.value = QU.query || "";
    var go = function () { QU.query = inp.value; show(); };
    var bGo = el("button", "btn glass", "Фильтр");
    bGo.onclick = go;
    inp.onkeydown = function (e) { if (e.key === "Enter") go(); };
    bar.appendChild(inp);
    bar.appendChild(bGo);

    var meta = el("span", "ameta");
    var rep = QU.rep;
    meta.textContent = rep
      ? pl(rep.stats.classes, "класс", "класса", "классов") + " · " + kb(rep.size) + " · " + QU.ms + " мс"
      : S.arc ? "архив открыт — нажмите «Разобрать»" : "архива нет";
    bar.appendChild(meta);
    box.appendChild(bar);

    if (!Q) {
      box.appendChild(el("div", "note bad", "Модуль качества не загрузился — вкладка не работает."));
      return;
    }
    if (QU.err) box.appendChild(el("div", "note bad", QU.err));

    // --- профиль и категории: меняют цифру, поэтому показываем их до цифры
    var c0 = el("div", "card");
    c0.appendChild(qModeBar(Q, rep));
    box.appendChild(c0);

    if (QU.busy) {
      box.appendChild(el("div", "note",
        "разбираю архив: пулы констант и байткод своих классов — большой jar считается несколько секунд"));
      return;
    }
    if (!rep) {
      box.appendChild(el("div", "note",
        "Откройте jar (Ctrl+O) и нажмите «Разобрать», либо возьмите файл кнопкой «Jar с диска». " +
        "«Сравнить jar» берёт несколько файлов сразу: каждый попадёт в историю сессии и в таблицу ниже. " +
        "Разбор статический: код читается, но не исполняется."));
      return;
    }

    // --- итог: кольцо балла, радар категорий, чем архив является
    var dash = el("div", "qcard");
    dash.appendChild(qRing(rep));
    dash.appendChild(qRadar(rep));
    var side = el("div", "qside");
    var sub = el("div", "qsub");
    sub.appendChild(el("span", "atag atag-" + rep.level, qLevel(rep.level)));
    sub.appendChild(el("span", "asub", pl(rep.findings.length, "совпадение", "совпадения", "совпадений") +
      " · ошибок " + rep.counts.bad + " · замечаний " + rep.counts.warn + " · справок " + rep.counts.info +
      (rep.noScore ? " · вне балла " + rep.noScore : "")));
    side.appendChild(sub);
    var p = rep.plugin || {};
    side.appendChild(el("div", "qnote",
      (p.main ? (p.name || "?") + " " + (p.version || "?") + " · главный класс " + p.main +
        " · api " + (p.apiVersion || "—") + " · команд " + (p.commands || 0) + " · " :
        "архив не похож на плагин Bukkit · ") +
      "своих классов " + rep.stats.ownClasses + " из " + rep.stats.classes +
      (rep.stats.shaded ? ", из них зашейденных библиотек " + rep.stats.shaded : "") +
      " · методов " + rep.stats.methods + " · обработчиков исключений " + rep.stats.catches +
      (rep.catsOff && rep.catsOff.length ? " · категорий выключено: " + rep.catsOff.length : "")));
    side.appendChild(qStats(rep));
    dash.appendChild(side);
    var c1 = el("div", "card");
    c1.appendChild(dash);
    box.appendChild(c1);

    // --- категории
    var c2 = el("div", "card");
    c2.appendChild(el("h4", null, "оценки по категориям"));
    c2.appendChild(qCatTiles(rep));
    c2.appendChild(el("p", "qtip",
      "Вес у категорий разный: plugin.yml и обработка ошибок значат больше, чем стиль кода. " +
      "Больше потолка одной категории потерять нельзя — десять мелких придирок не обнуляют балл, " +
      "но одна настоящая ошибка видна: за уровень bad сверху идёт отдельный штраф. " +
      "Клик по плитке исключает категорию из разбора, и балл пересчитывается сразу."));
    box.appendChild(c2);

    // --- сравнение и история сессии. Сбой показываем здесь же: show() чистит панель до
    // перерисовки, и без catch одна кривая строка обнулила бы весь экран качества.
    try {
      var cmp = qCmp();
      if (cmp) box.appendChild(qCmpTable(cmp));
      if (QU.hist.length > 1) box.appendChild(qHistory());
    } catch (e) {
      box.appendChild(el("div", "note bad", "таблица сравнения не построилась: " + ((e && e.message) || e)));
    }

    // --- находки
    var groups = qGroup(rep, QU.query, QU.lvl);
    var c3 = el("div", "card");
    c3.appendChild(el("h4", null, "что нашли" +
      (QU.query || QU.lvl ? " — после фильтра " + groups.length + " из " + rep.findings.length : "")));
    if (!groups.length) {
      c3.appendChild(el("p", "qtip", rep.findings.length
        ? "фильтр не оставил ничего — снимите его и список вернётся целиком"
        : "ни одно правило не сработало — такое бывает у небольших чистых плагинов"));
    }
    groups.forEach(function (g) {
      var open = QU.open === g.rule;
      var row = el("div", "qrule lv-" + g.level + (open ? " open" : ""));
      row.appendChild(el("span", "atag atag-" + g.level, qLevel(g.level)));
      row.appendChild(el("b", "qt", g.title));
      if (g.n > 1) row.appendChild(el("span", "qn", "×" + g.n));
      row.appendChild(el("span", "qn", g.rule));
      if (g.off) row.appendChild(el("span", "qtag", "вне балла"));
      var more = el("button", "alink", open ? "скрыть" : "почему и как чинить");
      more.type = "button";
      more.onclick = function () { QU.open = open ? "" : g.rule; show(); };
      row.appendChild(more);
      var where = el("div", "qwhere");
      g.items.slice(0, open ? 14 : 3).forEach(function (it) {
        qLink(where, it.at);
        var t = String(it.text || it.extra || "");
        if (t) where.appendChild(el("span", "qn", t.length > 90 ? t.slice(0, 90) + "…" : t));
      });
      if (g.items.length > (open ? 14 : 3)) {
        where.appendChild(el("span", "qn", "и ещё " + (g.items.length - (open ? 14 : 3))));
      }
      row.appendChild(where);
      if (open) {
        var det = el("div", "qfix");
        det.appendChild(el("div", null, "Почему: " + g.why));
        det.appendChild(el("div", null, "Как чинить: " + g.fix));
        row.appendChild(det);
      }
      c3.appendChild(row);
    });
    box.appendChild(c3);

    // --- как считать
    var how = el("ul", "areasons");
    (Q.LIMITS || []).forEach(function (x) { how.appendChild(el("li", null, x)); });
    var c4 = el("div", "card");
    c4.appendChild(el("h4", null, "как считать этот балл"));
    c4.appendChild(how);
    c4.appendChild(el("p", "qtip", "Модуль качества " + (Q.version || "?") + " · правил " +
      (Q.RULES || []).length + " в " + (Q.CATS || []).length + " категориях · движок декомпиляции " +
      ((root.RuinDE || {}).version || "?")));
    box.appendChild(c4);
  }

  /* --------------------------------------------------------------- состояние */

  function projState() {
    var b = bridge();
    var st = $("pjState");
    if (st) {
      st.textContent = P.running ? "собирается…"
        : P.err ? P.err
        : P.status === "ok" ? "jar готов"
        : P.status === "fail" ? "сборка упала"
        : P.root ? P.name : "проект не выбран";
    }
    var dot = $("pjDot");
    if (dot) dot.classList.toggle("off", !(P.status === "ok" && !P.running));
    var tool = $("pjTool");
    if (tool) {
      tool.textContent = !b ? "нужен .exe"
        : !P.tool ? "смотрю PATH…"
        : P.tool.mvn ? "mvn " + (RP().majorVersion(P.tool.mvn) || "?") : "mvn не найден";
    }
    var n = $("pjPrbN");
    if (n) { n.textContent = String(P.problems.length); n.classList.toggle("zero", !P.problems.length); }
    var build = $("projBuild"), run = $("pjRun"), stop = $("pjStop");
    if (build) build.disabled = !P.root || P.running;
    if (run) run.disabled = !P.root || P.running;
    if (stop) stop.disabled = !P.running;
    if (S.shell === "proj") {
      var pn = $("projName"), pk = $("projKind"), side = $("sideTitle"), crumb = $("crumbJar"), src = $("srcname"), jc = $("jarChip");
      if (pn) pn.textContent = P.name || "нет проекта";
      if (pk) pk.textContent = P.root ? "проект" : "—";
      if (side) side.textContent = P.name || "нет проекта";
      if (crumb) crumb.textContent = P.root || "папка не выбрана";
      if (src) src.textContent = P.open || "файл не открыт";
      if (jc) jc.textContent = P.jar ? P.jar.split(/[\\/]/).pop() : "нет jar";
      var cnt = document.querySelector("#chipCount .cnt");
      if (cnt) cnt.textContent = String(P.files.length);
    }
    var tab = $("pjTabLog"), prb = $("pjTabPrb"), log = $("pjLog"), list = $("pjPrb");
    if (tab) tab.classList.toggle("on", P.tab === "log");
    if (prb) prb.classList.toggle("on", P.tab === "prb");
    if (log) log.hidden = P.tab !== "log";
    if (list) list.hidden = P.tab !== "prb";
    document.body.classList.toggle("dock-closed", !!P.dockClosed);
    var tg = $("pjToggle");
    if (tg) tg.style.transform = P.dockClosed ? "rotate(180deg)" : "";
  }

  function projTab(which) {
    P.tab = which === "prb" ? "prb" : "log";
    if (P.tab === "prb") projPaintProblems();
    projState();
    return P.tab;
  }

  // Один вызов на запуск раздела: где лежит mvn и на каком JDK он работает.
  function projTool() {
    var b = bridge();
    if (!b) return Promise.resolve(null);
    return b.toolchain().then(function (r) {
      P.tool = r || null;
      P.err = (r && !r.ok && r.err) || "";
      if (RP() && r) P.audit = RP().auditToolchain({ mvn: r.mvn, java: r.java, javaHome: r.javaHome });
      projState();
      if (S.shell === "proj" && !P.root) show();
      return r;
    }, function () {
      P.tool = { mvn: null };
      P.err = "оболочка не ответила";
      projState();
      return null;
    });
  }

  /* ------------------------------------------------------------------- дерево */

  function projTree() {
    var host = $("tree");
    if (!host) return Promise.resolve(null);
    var b = bridge();
    host.innerHTML = "";
    if (!b) {
      host.appendChild(el("div", "empty", "Раздел «Проект» работает в Ruin-DE.exe: ему нужны файлы на диске и Maven в PATH."));
      return Promise.resolve(null);
    }
    if (!P.root) {
      var e0 = el("div", "empty");
      e0.appendChild(el("h2", null, "папка проекта не выбрана"));
      e0.appendChild(el("div", null, "«Создать» — новый плагин по шаблону студии. «Папка» — проект, который уже лежит на диске."));
      host.appendChild(e0);
      return Promise.resolve(null);
    }
    host.appendChild(el("div", "empty", "читаю папку…"));
    var out = { map: Object.create(null), files: [] };
    return projWalk(b, "", 0, out).then(function () {
      host.innerHTML = "";
      if (out.err && !out.files.length) {
        host.appendChild(el("div", "empty", out.err));
        P.err = out.err;
        projState();
        return 0;
      }
      P.map = out.map; P.files = out.files;
      host.appendChild(projBranch("", 0));
      projState();
      return out.files.length;
    });
  }

  // Обход вглубь: target/ и .git не интересуют, у файлов есть разумный потолок.
  function projWalk(b, path, depth, out) {
    if (depth > 7 || out.files.length > 700) return Promise.resolve(out);
    return b.fs("list", { root: P.root, path: path }).then(function (r) {
      if (!r || !r.ok) { out.err = (r && r.err) || "папка не читается"; return out; }
      var list = (r.entries || []).filter(function (e) {
        return !(e.dir && (PJ_SKIP.test(e.name) || e.name.charAt(0) === "."));
      });
      out.map[path] = list;
      var chain = Promise.resolve();
      list.forEach(function (e) {
        if (e.dir) chain = chain.then(function () { return projWalk(b, e.path, depth + 1, out); });
        else out.files.push(e.path);
      });
      return chain.then(function () { return out; });
    });
  }

  function projBranch(path, depth) {
    var box = el("div", "fold" + (depth === 0 ? " open" : ""));
    var list = (P.map[path] || []).slice();
    var dirs = list.filter(function (e) { return e.dir; });
    var files = list.filter(function (e) { return !e.dir; });
    dirs.concat(files).forEach(function (e) {
      var isJava = /\.java$/i.test(e.name);
      var wrap = el("div", "fold" + (e.dir && depth === 0 ? " open" : ""));
      var rowEl = el("div", "node " + (e.dir ? "dir" : isJava ? "cls" : "res"));
      rowEl.dataset.name = e.path;
      var tw = el("span", "tw", e.dir ? (depth === 0 ? "▾" : "▸") : "");
      var dot = el("span", "dot " + (e.dir ? "ifc" : isJava ? "cls" : "res"));
      var nm = el("span", "nm", e.name);
      var sz = el("span", "sz", e.dir ? "" : kb(e.size));
      rowEl.appendChild(tw); rowEl.appendChild(dot); rowEl.appendChild(nm); rowEl.appendChild(sz);
      wrap.appendChild(rowEl);
      if (e.dir) {
        var kids = el("div", "kids");
        kids.appendChild(projBranch(e.path, depth + 1));
        wrap.appendChild(kids);
        rowEl.onclick = function () {
          wrap.classList.toggle("open");
          tw.textContent = wrap.classList.contains("open") ? "▾" : "▸";
        };
      } else {
        rowEl.onclick = function () { projPick(e.path, rowEl); };
      }
      box.appendChild(wrap);
    });
    return box;
  }

  function projPick(path, node) {
    Array.prototype.forEach.call(document.querySelectorAll("#tree .node.on"), function (n) { n.classList.remove("on"); });
    var n = node || document.querySelector('#tree .node[data-name="' + cssEsc(path) + '"]');
    if (n) n.classList.add("on");
    return projOpenFile(path);
  }

  /* ------------------------------------------------------------------ файлы */

  function projOpenFile(path) {
    var b = bridge();
    if (!b || !path || !P.root) return Promise.resolve(null);
    if (path === P.open && P.text === P.base) { show(); return Promise.resolve({ path: path, cached: true }); }
    if (P.text !== P.base && !confirm("Файл " + P.open + " изменён и не записан. Открыть другой и потерять правки?")) {
      return Promise.resolve(null);
    }
    return b.fs("read", { root: P.root, path: path }).then(function (r) {
      if (!r || !r.ok) { toast((r && r.err) || "не читается", "bad"); return null; }
      P.open = path;
      P.text = String(r.text == null ? "" : r.text);
      P.base = P.text;
      P.truncated = !!r.truncated;
      P.bin = looksBinary(P.text);
      var node = document.querySelector('#tree .node[data-name="' + cssEsc(path) + '"]');
      if (node) projPick(path, node); else show();
      // Хлеб с именем файла должен поспеть за открытием и когда файла нет в дереве
      // (переход из списка проблем к файлу, который появился уже после листинга).
      projState();
      // Новый файл — новый текст: смещаем каретку в начало, иначе счётчик строк
      // остаётся на позиции из прошлого файла (браузер не сбрасывает selectionStart).
      var ta = document.querySelector(".editor textarea");
      if (ta) { try { ta.setSelectionRange(0, 0); } catch (e) { } }
      updateCaret();
      return { path: path, size: r.size || P.text.length, lines: P.text.split("\n").length };
    });
  }

  function projSave() {
    var b = bridge();
    if (!b || !P.open) { status("файл не открыт", "warn"); return Promise.resolve(false); }
    return b.fs("write", { root: P.root, path: P.open, text: P.text }).then(function (r) {
      if (!r || !r.ok) { toast((r && r.err) || "не записано", "bad"); status("не записано: " + ((r && r.err) || ""), "bad"); return false; }
      P.base = P.text;
      toast("записан " + P.open);
      status("записан: " + P.open + " · " + kb(r.size || 0));
      show();
      return true;
    }, function (e) { toast("запись упала: " + (e && e.message || e), "bad"); return false; });
  }

  function projReload() {
    if (!P.open) return null;
    var path = P.open;
    P.open = ""; P.text = P.base = "";
    return projOpenFile(path);
  }

  /* ------------------------------------------------------------------- вид */

  function projView(pane) {
    if (!pane) return;
    if (!P.root) return projEmpty(pane);
    var dirty = P.text !== P.base;
    var bar = el("div", "bar-edit");
    var label = el("span", null, (P.open || "файл не выбран") + (dirty ? "  — изменён" : "") + (P.truncated ? "  — показана часть файла" : ""));
    bar.appendChild(label);
    var save = el("button", "btn" + (dirty ? " toggled" : ""), "сохранить");
    save.disabled = !dirty;
    save.onclick = projSave;
    var rel = el("button", "btn", "перечитать");
    rel.disabled = dirty;
    rel.title = "Вернуть файл с диска";
    rel.onclick = function () {
      if (P.text !== P.base && !confirm("Правки пропадут. Перечитать?")) return;
      P.text = P.base = "";
      projOpenFile(P.open);
    };
    var bld = el("button", "btn", "собрать");
    bld.onclick = function () { projBuild(); };
    bar.appendChild(save); bar.appendChild(rel); bar.appendChild(el("span", "grow")); bar.appendChild(bld);
    pane.appendChild(bar);
    if (!P.open) {
      var hint = el("div", "empty");
      hint.appendChild(el("h2", null, "проект: " + P.name));
      hint.appendChild(el("div", null, "Слева дерево с диска. Откройте pom.xml, plugin.yml или класс — правка и Ctrl+S работают как в редакторе исходников."));
      hint.appendChild(el("div", "mono", P.root));
      pane.appendChild(hint);
      return;
    }
    if (P.bin) {
      pane.appendChild(el("div", "note warn", "похоже на бинарный файл — правка выключена, чтобы не испортить его кодировкой"));
      return;
    }
    var box = el("div", "editor" + (dirty ? " dirty" : ""));
    var gut = CFG.gutter ? el("div", "gutter") : null;
    var ta = el("textarea");
    ta.value = P.text;
    ta.spellcheck = false;
    ta.wrap = CFG.wrap ? "soft" : "off";
    function paint() {
      if (!gut) return;
      var n = ta.value.split("\n").length, s = [];
      for (var i = 1; i <= n; i++) s.push(i);
      gut.textContent = s.join("\n");
    }
    ta.oninput = function () {
      P.text = ta.value;
      box.classList.toggle("dirty", P.text !== P.base);
      label.textContent = P.open + (P.text !== P.base ? "  — изменён" : "");
      save.classList.toggle("toggled", P.text !== P.base);
      save.disabled = P.text === P.base;
      rel.disabled = P.text !== P.base;
      paint();
      updateCaret();
    };
    ta.onkeydown = function (e) {
      if (e.key === "Tab") {
        e.preventDefault();
        var s = ta.selectionStart, t = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + "  " + ta.value.slice(t);
        ta.selectionStart = ta.selectionEnd = s + 2;
        ta.oninput();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        projSave();
      }
    };
    ta.onkeyup = updateCaret;
    ta.onclick = updateCaret;
    ta.onscroll = function () { if (gut) gut.scrollTop = ta.scrollTop; };
    if (gut) box.appendChild(gut);
    box.appendChild(ta);
    pane.appendChild(box);
    paint();
    if (!PJ_TEXT.test(P.open)) {
      pane.appendChild(el("div", "note", "нераспознанный тип файла — редактируется как текст, сохранение идёт байт в байт"));
    }
    if (S.find) projFindIn(ta);
    updateCaret();
  }

  // Поиск по открытому файлу проекта: первая же строка, что содержит запрос.
  function projFindIn(ta) {
    ta = ta || document.querySelector(".editor textarea");
    if (!ta) return null;
    var q = S.find;
    if (!q) return null;
    var at = ta.value.toLowerCase().indexOf(String(q).toLowerCase());
    if (at < 0) { status("не найдено: " + q, "warn"); return null; }
    ta.focus();
    ta.setSelectionRange(at, at + q.length);
    var lines = ta.value.slice(0, at).split("\n").length;
    var lh = ta.scrollHeight / Math.max(1, ta.value.split("\n").length);
    ta.scrollTop = Math.max(0, (lines - 4) * lh);
    updateCaret();
    return at;
  }

  function projEmpty(pane) {
    var b = bridge();
    var box = el("div", "empty");
    box.appendChild(el("h2", null, "оболочка «Проект»"));
    box.appendChild(el("div", null, b
      ? "Создаёт новый плагин по шаблонам студии (pom под выбранную версию сервера, plugin.yml, главный класс, команда, config.yml, тексты RU+EN, тест паритета) и собирает его через mvn package."
      : "Раздел работает только в Ruin-DE.exe: ему нужны настоящие файлы на диске и Maven в PATH."));
    var act = el("div", "hero-actions");
    var b1 = el("button", "btn big primary", "Создать новый плагин");
    b1.onclick = projWizard;
    var b2 = el("button", "btn big", "Открыть папку проекта");
    b2.onclick = projFolder;
    act.appendChild(b1); act.appendChild(b2);
    box.appendChild(act);
    var ul = el("ul");
    var lines = (P.audit && P.audit.lines) || (b ? [{ sev: "info", text: "проверяю PATH…" }] : []);
    lines.forEach(function (l) { ul.appendChild(el("li", null, l.text)); });
    if (!lines.length) ul.appendChild(el("li", null, "Maven и Java: " + (b ? "готово" : "нужен .exe")));
    box.appendChild(ul);
    box.appendChild(el("div", "hint", "Alt+P — назад к декомпилятору, Ctrl+B — сборка."));
    pane.appendChild(box);
  }

  /* ------------------------------------------------------------- консоль/проблемы */

  function projClearLog() {
    P.raw = ""; P.log = [];
    var host = $("pjLog");
    if (host) host.innerHTML = "";
  }

  function projFeed(line, stream) {
    line = String(line == null ? "" : line);
    P.raw += line + "\n";
    var cls = RP().classify(line);
    P.log.push({ text: line, cls: cls, stream: stream || "out" });
    var host = $("pjLog");
    if (!host) return;
    var n = el("span", "l l-" + cls, line.length ? line : " ");
    host.appendChild(n);
    while (host.childNodes.length > PJ_MAX) host.removeChild(host.firstChild);
    if (P.tab === "log" && host.parentNode) host.parentNode.scrollTop = host.parentNode.scrollHeight;
  }

  function projPaintProblems() {
    var host = $("pjPrb");
    if (!host) return;
    host.innerHTML = "";
    if (!P.problems.length) {
      host.appendChild(el("div", "empty", P.status === "ok"
        ? "проблем нет — сборка прошла чисто."
        : "сборка ещё не запускалась или Maven ничего не сообщил."));
      return;
    }
    P.problems.forEach(function (p) {
      var sev = p.sev === "err" ? "err" : p.sev === "warn" ? "warn" : "info";
      var row = el("div", "prb " + sev);
      row.appendChild(el("span", "sev", sev === "err" ? "✕" : sev === "warn" ? "▲" : "•"));
      row.appendChild(el("span", "at", projRel(p.file) + (p.line ? ":" + p.line : "")));
      row.appendChild(el("span", "msg", p.msg));
      if (p.detail) row.appendChild(el("span", "det", p.detail));
      row.onclick = function () { projGoTo(p.file, p.line); };
      host.appendChild(row);
    });
  }

  // Maven печатает абсолютные пути — нам нужен путь внутри проекта, чтобы открыть файл.
  function projRel(abs) {
    var a = String(abs || "").replace(/\\/g, "/");
    var r = String(P.root || "").replace(/\\/g, "/").replace(/\/+$/, "");
    if (!a) return "";
    if (r && a.toLowerCase().indexOf(r.toLowerCase()) === 0) return a.slice(r.length).replace(/^\/+/, "");
    return a.split("/").pop();
  }

  function projGoTo(file, line) {
    var rel = projRel(file);
    if (!rel || !P.root) return Promise.resolve(false);
    if (P.files.indexOf(rel) < 0) {
      toast("этого файла нет в открытой папке: " + rel, "warn");
      return Promise.resolve(false);
    }
    projTab("log");
    return projOpenFile(rel).then(function (r) {
      if (!r) return false;
      var ta = document.querySelector(".editor textarea");
      if (!ta) return true;
      if (line) {
        var lines = ta.value.split("\n");
        var at = 0;
        for (var i = 0; i < Math.min(line - 1, lines.length); i++) at += lines[i].length + 1;
        ta.focus();
        ta.setSelectionRange(at, at + (lines[line - 1] || "").length);
        var lh = ta.scrollHeight / Math.max(1, lines.length);
        ta.scrollTop = Math.max(0, (line - 4) * lh);
      } else {
        ta.focus();
      }
      updateCaret();
      return true;
    });
  }

  /* ------------------------------------------------------------------ сборка */

  function projBuild(goal) {
    var b = bridge();
    if (!b) { toast("собирает .exe-оболочка — в браузере Maven недоступен", "warn"); return Promise.resolve(null); }
    if (!P.root) { toast("сначала выберите папку проекта", "warn"); return Promise.resolve(null); }
    if (P.running) { status("сборка уже идёт — «стоп» прерывает", "warn"); return Promise.resolve({ ok: false, busy: true }); }
    var args = ["-B", "-ntp"].concat(String(goal || "clean package").split(/\s+/).filter(Boolean));
    P.running = true; P.status = "run"; P.err = ""; P.problems = []; P.jar = ""; P.dockClosed = false;
    projClearLog();
    projFeed("$ mvn " + args.join(" "), "run");
    projFeed("  в " + P.root, "run");
    projTab("log");
    projState();
    var t0 = Date.now();
    return b.proc({
      file: "mvn", args: args, root: P.root,
      onId: function (k) { P.key = k; },
    }, function (m) { projFeed(m.data, m.stream); }).then(function (r) {
      P.running = false; P.key = ""; P.ms = Date.now() - t0;
      if (r && r.err) projFeed(r.err, "err");
      var res = RP().parseBuild(P.raw);
      P.problems = res.problems; P.counts = res.counts; P.jar = res.jar || ""; P.status = res.status;
      projFeed("— " + (res.status === "ok" ? "готово" : "сбой") + " за " + (Math.round(P.ms / 100) / 10) + " с"
        + (res.jar ? " · jar: " + res.jar : ""), res.status === "ok" ? "ok" : "err");
      projState();
      status(res.status === "ok"
        ? "собралось: " + (P.jar ? P.jar.split(/[\\/]/).pop() : "jar") + " за " + (Math.round(P.ms / 100) / 10) + " с"
        : "сборка упала: " + pl(res.problems.length, "проблема", "проблемы", "проблем") + " — вкладка «проблемы»",
        res.status === "ok" ? "" : "bad");
      if (res.status !== "ok" && res.problems.length) projTab("prb");
      return { ok: res.status === "ok", code: r && r.code, problems: res.problems.length, jar: res.jar, ms: P.ms };
    }, function (e) {
      P.running = false; P.key = ""; P.status = "fail"; P.err = (e && e.message) || String(e);
      projFeed(P.err, "err");
      projState();
      status("сборка не запустилась: " + P.err, "bad");
      return { ok: false, err: P.err };
    });
  }

  function projStop() {
    var b = bridge();
    if (!b || !P.key) { status("останавливать нечего", "warn"); return false; }
    b.kill(P.key);
    projFeed("^ остановлено вручную", "warn");
    return true;
  }

  // Готовый jar из target/ — сразу в декомпилятор: проверить, что собралось.
  function projOpenJar(abs) {
    var b = bridge();
    if (!b) return Promise.resolve(null);
    return b.fs("open", { root: P.root, path: projRel(abs) || abs }).then(function (r) {
      if (!r || !r.ok) { toast((r && r.err) || "jar не найден", "bad"); return null; }
      setShell("de");
      return r.path;
    });
  }

  /* --------------------------------------------------------------- папка/мастер */

  function projFolder() {
    var b = bridge();
    if (!b) { toast("папку выбирает .exe-оболочка — в браузере так нельзя", "warn"); return Promise.resolve(null); }
    return b.pickFolder().then(function (r) {
      if (!r || !r.ok || !r.path) { status("папка не выбрана"); return null; }
      projLoaded(r.path, r.path.replace(/[\\/]+$/, "").split(/[\\/]/).pop());
      return r.path;
    });
  }

  function projLoaded(dir, name) {
    P.root = dir;
    P.name = name || String(dir).replace(/[\\/]+$/, "").split(/[\\/]/).pop();
    P.open = ""; P.text = P.base = ""; P.problems = []; P.jar = ""; P.status = ""; P.err = "";
    P.map = Object.create(null); P.files = [];
    projTool();
    projState();
    projTree().then(function (n) {
      if (n) projOpenFile(P.files.indexOf("pom.xml") >= 0 ? "pom.xml" : (P.files[0] || ""));
    });
    toast("открыт проект: " + P.name);
  }

  function projPlan(opts) {
    var rp = RP();
    var merged = Object.assign({}, rp.DEFAULTS, opts || {});
    return rp.plan(merged);
  }

  function projCreate(dir, opts) {
    var b = bridge();
    if (!b) return Promise.reject(new Error("создаёт файлы .exe-оболочка"));
    var plan = projPlan(opts);
    if (plan.unresolved.length) return Promise.reject(new Error("в шаблоне не подставились токены: " + plan.unresolved.join(", ")));
    var errs = plan.problems.filter(function (p) { return p.sev === "err"; });
    if (errs.length) return Promise.reject(new Error(errs[0].msg));
    var chain = Promise.resolve(), written = [];
    plan.files.forEach(function (f) {
      chain = chain.then(function () {
        return b.fs("write", { root: dir, path: f.path, text: f.content }).then(function (r) {
          if (!r || !r.ok) throw new Error((r && r.err) || "не записан " + f.path);
          written.push(f.path);
        });
      });
    });
    return chain.then(function () {
      return { files: written.length, problems: plan.problems.length, meta: plan.meta, dir: dir };
    });
  }

  var PJ_WIZ = null;

  function projWizard() {
    if (!bridge()) { toast("мастер запускается из Ruin-DE.exe", "warn"); return null; }
    var rp = RP();
    var ov = $("overlay");
    ov.innerHTML = "";
    var dlg = el("div", "dialog");
    var head = el("div", "head");
    head.appendChild(el("h3", null, "Новый плагин"));
    head.appendChild(el("span", "grow"));
    head.appendChild(el("span", "hint", "шаблон повторяет ваши проекты: тот же pom, те же тексты в двух языках"));
    var x = el("button", "icon");
    x.title = "Закрыть — Esc";
    x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    x.onclick = closeSettings;
    head.appendChild(x);
    dlg.appendChild(head);

    var body = el("div", "body"), page = el("div", "page");
    dlg.appendChild(body);
    body.appendChild(page);

    var opts = Object.assign({}, PJ_WIZ || rp.DEFAULTS);
    var inputs = {};

    function fld(title, hint, node) {
      var r = el("div", "row"), l = el("div", "lbl");
      l.appendChild(el("b", null, title));
      l.appendChild(el("span", null, hint || ""));
      var c = el("div", "ctl");
      c.appendChild(node);
      r.appendChild(l); r.appendChild(c);
      page.appendChild(r);
      return r;
    }
    function text(key, title, hint, wide) {
      var i = el("input");
      i.type = "text";
      i.value = opts[key] == null ? "" : String(opts[key]);
      if (wide) i.size = 46;
      i.oninput = function () { opts[key] = i.value.trim(); preview(); };
      inputs[key] = i;
      fld(title, hint, i);
    }
    function check(key, title, hint) {
      var i = el("input");
      i.type = "checkbox";
      i.checked = !!opts[key];
      i.onchange = function () { opts[key] = i.checked; preview(); };
      fld(title, hint, i);
    }

    text("name", "Имя плагина", "Ruin-Watch, FeatherPunish — по нему выводятся пакет, artifactId и команды", true);
    text("groupId", "groupId", "обычно com.featheroff");
    text("version", "Версия", "1.0.0");
    var sel = el("select");
    rp.VERSIONS.forEach(function (v) {
      var o = el("option", null, v.mc + " · Java " + v.java);
      o.value = v.mc;
      sel.appendChild(o);
    });
    sel.value = opts.mc;
    if (!sel.value) sel.value = rp.DEFAULTS.mc;
    sel.onchange = function () { opts.mc = sel.value; mcExtra.value = ""; preview(); };
    var mcRow = fld("Самый старый сервер", "api-version и release берутся отсюда: jar, собранный под старую Java, грузится и на новой", sel);
    var mcExtra = el("input");
    mcExtra.type = "text";
    mcExtra.placeholder = "или своя, 1.21.11";
    mcExtra.size = 14;
    mcExtra.title = "Версии вне списка: baseline возьмём от ближайшей более старой";
    mcExtra.oninput = function () {
      opts.mc = mcExtra.value.trim() || sel.value;
      preview();
    };
    inputs.mcExtra = mcExtra;
    mcRow.querySelector(".ctl").appendChild(mcExtra);
    text("description", "Описание", "одна строка в plugin.yml", true);
    text("author", "Автор", "как в plugin.yml", true);
    text("color", "Цвет сообщений", "шесть hex-символов, без решётки");
    var subsIn = el("input");
    subsIn.type = "text";
    subsIn.value = (opts.subs || rp.SUBS).join(" ");
    subsIn.size = 30;
    subsIn.oninput = function () {
      opts.subs = subsIn.value.split(/[\s,]+/).filter(Boolean);
      preview();
    };
    fld("Подкоманды", "помогают: " + rp.SUBS.join(" ") + " — лишнее можно убрать", subsIn);
    check("tests", "Тест паритета текстов", "сравнивает messages.yml и messages-ru.yml по ключам");
    check("scripts", "build.cmd", "скрипт сборки с явным JDK под каждый стенд");

    var meta = el("div", "pjmeta");
    page.appendChild(meta);
    var list = el("div", "pjlist");
    page.appendChild(list);

    function preview() {
      var plan = projPlan(opts);
      var m = plan.meta;
      meta.innerHTML = "";
      [["пакет", m.PACKAGE], ["класс", m.CLASS], ["команда", "/" + m.COMMAND + " +" + m.ALIAS],
      ["artifact", m.ARTIFACT], ["право", m.PERM + ".*"], ["api-version", m.API], ["Java", String(m.JAVA)],
      ["baseline", m.BASELINE + " (" + (m.NOTE || "") + ")"]].forEach(function (p) {
        var s = el("span");
        s.appendChild(document.createTextNode(p[0] + " "));
        s.appendChild(el("b", null, p[1]));
        meta.appendChild(s);
      });
      list.innerHTML = "";
      plan.files.forEach(function (f) {
        var i = el("div", "pjitem");
        i.appendChild(el("span", "dot " + (/\.java$/.test(f.path) ? "cls" : "res")));
        i.appendChild(el("span", "mono", f.path));
        i.appendChild(el("span", "p", kb(f.content.length)));
        i.onclick = function () {
          i._open = !i._open;
          var old = i.querySelector(".pjprev");
          if (old) { old.remove(); return; }
          var pre = el("pre", "code pjprev");
          pre.textContent = f.content.split("\n").slice(0, 24).join("\n") + (f.content.split("\n").length > 24 ? "\n…" : "");
          i.parentNode.insertBefore(pre, i.nextSibling);
        };
        list.appendChild(i);
      });
      plan.problems.forEach(function (p) {
        var d = el("div", "pjnote " + p.sev, (p.sev === "err" ? "ошибка: " : p.sev === "warn" ? "проверьте: " : "") + p.msg);
        list.appendChild(d);
      });
      go.disabled = plan.problems.some(function (p) { return p.sev === "err"; }) || !String(m.NAME || "").trim();
      setWhere(m);
      PJ_WIZ = opts;
    }

    var foot = el("div", "foot");
    var where = el("span", "hint");
    function setWhere(m) {
      where.textContent = P.root
        ? "создам " + m.NAME_HYPHEN + " внутри " + P.root
        : "выберите родительскую папку — внутри появится " + (m.NAME_HYPHEN || "имя-плагина");
    }
    var pickBtn = el("button", "btn ghost", "другая папка…");
    pickBtn.title = "Показать диалог выбора папки, но проект не открывать";
    var go = el("button", "btn primary", "Создать проект");
    go.onclick = function () {
      var b = bridge();
      var plan = projPlan(opts);
      var m = plan.meta, sub = m.NAME_HYPHEN;
      go.disabled = true;
      var parent = P.root ? Promise.resolve(P.root)
        : b.pickFolder().then(function (r) { return r && r.ok ? r.path : null; });
      parent.then(function (dir) {
        if (!dir) { go.disabled = false; status("папка не выбрана", "warn"); return null; }
        var dest = String(dir).replace(/[\\/]+$/, "") + "/" + sub;
        return b.fs("exists", { root: dir, path: sub }).then(function (ex) {
          if (ex && ex.exists && !confirm("Папка " + sub + " уже есть — перезаписать в ней файлы?")) {
            go.disabled = false;
            return null;
          }
          return b.fs("mkdir", { root: dir, path: sub }).then(function (mk) {
            if (mk && mk.ok === false) throw new Error(mk.err || "не создалась папка " + sub);
            return projCreate(dest, opts).then(function (res) {
              closeSettings();
              projLoaded(dest, m.NAME);
              toast("создан " + m.NAME + ": " + res.files + " файлов");
              status("проект создан: " + dest + " — Ctrl+B собирает");
              return res;
            });
          });
        });
      }).catch(function (e) {
        go.disabled = false;
        toast((e && e.message) || String(e), "bad");
        status("не создалось: " + ((e && e.message) || e), "bad");
      });
    };
    foot.appendChild(where);
    foot.appendChild(el("span", "grow"));
    foot.appendChild(pickBtn);
    foot.appendChild(go);
    dlg.appendChild(foot);
    preview();
    ov.appendChild(dlg);
    ov.hidden = false;
    ov.onclick = function (e) { if (e.target === ov) closeSettings(); };
    if (inputs.name) inputs.name.focus();
    return opts;
  }

  /* ============================================================================
   * ОБНОВЛЕНИЯ
   * ---------------------------------------------------------------------------
   * Канал — GitHub Releases своей программы. Решает и качает оболочка (Updater.cs):
   * страница только показывает состояние и спрашивает разрешение на два шага —
   * «скачать» и «перезапустить». Никакой статистики наружу не уходит: запрос к
   * api.github.com выглядит как запрос любого читателя релизов.
   *
   * Прогресс приходит отдельными сообщениями t='upd' (их несёт RUIN.on), итог
   * каждой операции — ответом на запрос. Поэтому чип в шапке живой, даже когда
   * окно обновления закрыто.
   * ========================================================================== */

  var U = {
    state: "idle", error: "", note: "", current: "", repo: "", api: "", tag: "", name: "", notes: "",
    page: "", published: "", asset: "", kind: "", size: 0, sha: "", hasUpdate: false,
    pct: 0, got: 0, total: 0, speed: 0, staged: "", stagedExe: "", shaOk: false,
    exe: "", appDir: "", events: 0, lastCheck: 0, dialogOpen: false,
    // Новое в канале: список релизов вместо одного «latest», честная сверка и откат.
    releases: [], checkedAt: "", fromCache: false, etag: "", hasBeta: false, choice: "",
    shaChecked: false, shaMode: "", localSha: "", stagedVersion: "", resumed: 0, attempts: 0,
    rollback: { available: false, path: "", size: 0, version: "" },
    prerelease: false, updateDir: "", isFake: false, clicked: "", acting: "", pending: null,
  };

  function updBridge() { return window.RUIN && window.RUIN.update ? window.RUIN : null; }

  function updCopy(r) {
    if (!r) return;
    Object.keys(r).forEach(function (k) {
      if (k === "t" || k === "id" || k === "ok") return;
      if (r[k] !== undefined) U[k] = r[k];
    });
  }

  // Один вход для всех ответов оболочки: обновить модель, перекрасить чип и окно.
  function updAsk(op, ms, extra) {
    var b = updBridge();
    if (!b) return Promise.resolve({ ok: false, state: U.state, err: "обновления работают только в Ruin-DE.exe" });
    var args = { repo: CFG.updateRepo || "" };
    if (extra) Object.keys(extra).forEach(function (k) { args[k] = extra[k]; });
    return b.update(op, args, ms).then(function (r) {
      updCopy(r);
      U.isFake = false;
      updPaint();
      return r;
    }, function (e) {
      U.state = "error"; U.error = String((e && e.message) || e);
      updPaint();
      return { ok: false, err: U.error };
    });
  }

  /**
   * Сколько часов результату можно быть несвежим. Ручная кнопка «Проверить» всегда
   * идёт в сеть (0), тихая — столько, сколько выбрано в настройках: GitHub отдаёт
   * 60 запросов в час на адрес, и каждый запуск окна по запросу сжигал этот запас.
   */
  function updAge(manual) {
    if (manual) return 0;
    var n = parseFloat(CFG.updateEvery);
    return isNaN(n) ? 24 : n;
  }

  function updCheck(manual) {
    if (!updBridge()) {
      if (manual) toast("проверка обновлений есть только в Ruin-DE.exe", "warn");
      return Promise.resolve(null);
    }
    if (U.state === "checking" || U.state === "downloading") return Promise.resolve(null);
    U.state = "checking"; U.error = ""; updPaint();
    return updAsk("check", 25000, { beta: CFG.updateBeta ? 1 : 0, maxAgeHours: updAge(manual) }).then(function (r) {
      if (!r) return r;
      U.lastCheck = Date.now();
      if (r.state === "error") { if (manual) toast("проверка не прошла: " + r.error, "bad"); }
      else if (r.hasUpdate) toast("доступно обновление " + r.tag, "warn");
      else if (manual) toast("обновлений нет — стоит " + (r.current || ""), "good");
      else if (r.hasBeta && !CFG.updateBeta) toast("есть бета " + r.tag + ": бета-канал включается в окне «Обновления»", "warn");
      return r;
    });
  }

  function updDownload() {
    if (!updBridge() || U.state === "downloading") return Promise.resolve(null);
    // В fake-режиме самопроверки ничего не качаем: оболочка трогала бы настоящий канал.
    if (U.isFake) {
      U.clicked = "download"; U.state = "ready"; U.pct = 100; U.got = U.total || U.size || 0;
      U.shaChecked = true; U.shaOk = true; U.attempts = 1;
      U.stagedExe = (U.updateDir || "RuinDE/update") + "\\staged\\Ruin-DE.exe";
      updPaint();
      return Promise.resolve({ ok: true, state: U.state });
    }
    U.state = "downloading"; U.pct = 0; U.got = 0; updPaint();
    // Таймаут 0: файл на десятки мегабайт может идти долго, рвать его на полуслове нельзя.
    return updAsk("download", 0).then(function (r) {
      if (r && r.state === "ready") {
        prog(1);
        var extra = r.resumed ? " · продолжено с " + kb(r.resumed) : "";
        var warn = r.shaChecked ? "" : " — сумму сверить было нечем";
        toast("скачано " + (r.tag || "") + extra + warn + " — можно перезапускать", r.shaChecked ? "good" : "warn");
        setTimeout(function () { prog(0); }, 1500);
      } else if (r && r.state === "error") toast("скачивание упало: " + r.error, "bad");
      return r;
    });
  }

  /** Версия из списка: «не самая свежая, а вот эта» — когда последний релиз сломан. */
  function updPick(tag) {
    if (!updBridge()) return Promise.resolve(null);
    if (U.isFake) { U.choice = tag; U.state = "available"; U.clicked = "pick:" + tag; updPaint(); return Promise.resolve({ ok: true }); }
    return updAsk("pick", 15000, { tag: String(tag || "") }).then(function (r) {
      if (r && r.state !== "error") { U.state = "available"; updPaint(); }
      else if (r) toast(r.error || "версию выбрать не удалось", "bad");
      return r;
    });
  }

  function updApply() {
    if (!updBridge()) return Promise.resolve(null);
    if (U.isFake) { U.clicked = "apply"; U.acting = "apply"; return Promise.resolve({ ok: true, state: U.state }); }
    U.state = "applied"; U.acting = "apply"; updPaint();
    status("перезапускаю Ruin DE…");
    // Ответ мог не успеть доехать: процесс оболочки завершится сам, подменщик подождёт.
    return updAsk("apply", 0).then(function (r) {
      if (r && r.state !== "applied") {
        U.state = r.state || "error"; U.error = r.error || "";
        updPaint();
        toast(r.error || "установить не удалось", "bad");
      }
      return r;
    });
  }

  /**
   * Откат: подменщик двигает обратно Ruin-DE.exe.old. Кнопка появляется только когда
   * файл рядом с программой действительно есть — иначе она вела бы в никуда.
   */
  function updRollback() {
    if (!updBridge()) return Promise.resolve(null);
    if (U.isFake) { U.clicked = "rollback"; U.acting = "rollback"; return Promise.resolve({ ok: true, state: U.state }); }
    U.state = "applied"; U.acting = "rollback"; U.note = "возвращаю предыдущую версию…"; updPaint();
    status("возвращаю предыдущую версию…");
    return updAsk("rollback", 0).then(function (r) {
      if (r && r.state !== "applied") {
        U.state = r.state || "error"; U.error = r.error || "";
        updPaint();
        toast(r.error || "вернуть не удалось", "bad");
      }
      return r;
    });
  }

  /**
   * Первый запуск после подмены: оболочка отдаёт метку и стирает её. Если версия
   * сменилась — говорим, с какой на какую, и предлагаем откат. Если нет — значит
   * подмена не дошла (новый exe не запустился или в релизе лежал тот же файл),
   * и это надо сказать прямо, а не сделать вид, что всё в порядке.
   */
  function updPending() {
    var b = updBridge();
    if (!b) return Promise.resolve(null);
    return b.update("pending", { repo: CFG.updateRepo || "" }, 15000).then(function (r) {
      if (!r || !r.found) return r;
      U.pending = r;
      if (r.swapped) {
        toast("обновлено с " + (r.from || "?") + " на " + (r.current || "?") +
          (U.rollback && U.rollback.available ? " — не нравится, можно откатить" : ""), "good");
        status("обновлено: " + (r.from || "?") + " → " + (r.current || "?"));
      } else {
        toast("подмена не сработала: стоит та же " + (r.current || "?") + ", скачанный файл лежит в " + (U.updateDir || "папке RuinDE"), "bad");
      }
      updPaint();
      return r;
    }, function () { return null; });
  }

  function updHead() {
    switch (U.state) {
      case "checking": return "проверяю…";
      case "available": return (U.choice ? "ставлю " : "доступно ") + (U.tag || "");
      case "downloading": return "качаю " + Math.round(U.pct) + "%" + (U.resumed && U.got <= U.resumed ? " (докачка)" : "");
      case "ready": return "готово: " + (U.tag || "") + (U.shaChecked ? "" : " · не проверено");
      case "applied": return U.acting === "rollback" ? "возврат…" : "перезапуск…";
      case "error": return "обновления: сбой";
      case "latest": return "";
      default: return "";
    }
  }

  function updPaint() {
    if (!U.current) U.current = (window.RUIN_ENV || {}).app || "";
    var c = $("updChip");
    if (c) {
      var on = U.state !== "idle" && U.state !== "latest" && U.state !== "error";
      var bad = U.state === "error";
      c.hidden = !(on || bad);
      var risky = U.state === "ready" && !U.shaChecked;
      c.className = "hchip upd" + (U.state === "available" || U.state === "downloading" || risky ? " warn" : "") +
        (U.state === "ready" && !risky || U.state === "applied" ? " good" : "") + (bad ? " bad" : "");
      var t = c.querySelector("span:last-child");
      if (t) t.textContent = bad ? "обновления: сбой" : updHead();
      c.title = bad ? (U.error || "") : ("Ruin DE " + (U.current || "") + " → " + (U.tag || "") +
        (U.note ? "\n" + U.note : ""));
    }
    if (U.state === "downloading" && U.total) prog(U.got / U.total);
    if (U.state !== "downloading" && U.state !== "ready") prog(0);
    if (U.dialogOpen) updFill();
  }

  function updRow(host, title, hint, val, cls) {
    var c = rowBox(host, title, hint);
    c.appendChild(el("span", cls || "pill", val));
    return c;
  }

  function updFill() {
    var host = $("updBody"), foot = $("updFoot");
    if (!host || !foot) return;
    host.innerHTML = "";
    foot.innerHTML = "";

    var cur = U.current || (window.RUIN_ENV || {}).app || "";
    updRow(host, "Установлено", "эта сборка", cur || "—");
    // Перебивка RUIN_UPDATE_API/--api уводит канал на локальный стенд — показываем адрес,
    // иначе ошибка «нет связи» выглядит как проблема с интернетом.
    var stand = U.api && U.api.indexOf("api.github.com") < 0;
    if (U.repo) updRow(host, "Канал", stand ? "стенд-дубль: " + U.api : "GitHub Releases, список релизов", U.repo);
    if (U.checkedAt) updRow(host, "Проверка", U.fromCache ? "без сети: " + (U.note || "кэш") : "список обновлён", updAgo(U.checkedAt));

    if (U.state === "error") {
      host.appendChild(el("div", "hint", "Оболочка не смогла закончить операцию: " + (U.error || "неизвестно")));
      host.appendChild(el("div", "hint",
        "Само приложение работает как работало — обновление тут ни при чём. Попробуйте ещё раз позже."));
      if (U.fromCache) host.appendChild(el("div", "hint", "Список ниже — из кэша, ему " + updAgo(U.checkedAt) + "."));
    }
    if (U.state === "available" || U.state === "ready" || U.state === "downloading" || U.state === "applied") {
      updRow(host, U.choice ? "Выбрано" : "Доступно",
        U.published ? "опубликовано " + String(U.published).slice(0, 10) : "свежий релиз",
        (U.tag || "") + (U.prerelease ? " · бета" : "") + (U.name && U.name !== U.tag ? " · " + U.name : ""), "pill kind");
      if (U.asset) updRow(host, "Файл", U.kind === "zip" ? "архив с папкой программы" : "сам exe",
        U.asset + " · " + kb(U.size));
      updControl(host);
      if (U.state === "ready" && U.stagedExe) updRow(host, "Скачано", "лежит в " + (U.updateDir || "папке RuinDE"), kb(U.got));
      if (U.attempts > 1) updRow(host, "Попытки", "обрыв долетел не с первого раза", String(U.attempts));
    }

    if (U.state === "downloading" || U.state === "ready") {
      var line = el("div", "upd-prog");
      var bar = el("span", "bar");
      var fill = el("i");
      bar.appendChild(fill);
      line.appendChild(bar);
      var txt = el("span", "hint");
      txt.textContent = U.state === "ready"
        ? kb(U.got) + " · готово" + (U.resumed ? " (продолжено с " + kb(U.resumed) + ")" : "")
        : Math.round(U.pct) + "% · " + kb(U.got) + " из " + (U.total ? kb(U.total) : "?") +
          (U.speed ? " · " + kb(U.speed) + "/с" : "") + (U.resumed ? " · докачка" : "");
      line.appendChild(txt);
      host.appendChild(line);
      if (fill) fill.style.width = Math.max(0, Math.min(100, U.pct)) + "%";
    }

    if (U.note) host.appendChild(el("div", "hint", U.note));

    // История: тот же список, что и «доступно», но построчно. Нужен, когда последний
    // релиз сломан и человеку нужен конкретный тег, а не «самый свежий с завода».
    if (U.releases && U.releases.length > 1) updHistory(host);

    if (U.notes) host.appendChild(updNotes(U.notes));

    var btn = function (label, cls, fn, title) {
      var b = el("button", "btn " + (cls || "glass"), label);
      b.onclick = fn;
      if (title) b.title = title;
      foot.appendChild(b);
      return b;
    };
    foot.appendChild(el("span", "hint", U.exe ? "папка программы: " + U.exe : ""));
    foot.appendChild(el("span", "grow"));
    if (U.state !== "downloading") btn("Проверить снова", "glass", function () { updCheck(true); });
    if (U.page) btn("Страница релиза", "glass", function () { updAsk("open", 10000); });
    // «Скачать» имеет смысл только когда есть что скачивать: при ошибке проверки
    // (404, нет сети) манифеста нет, и кнопка звала бы в пустоту.
    if ((U.state === "available" || U.state === "error") && U.asset) btn("Скачать", "primary", updDownload,
      "файл ляжет в " + (U.updateDir || "%LOCALAPPDATA%\\RuinDE\\update") + ", ничего не заменится само");
    if (U.state === "downloading") btn("Отменить", "glass", function () { updAsk("cancel", 10000); });
    if (U.state === "ready") btn("Перезапустить и установить", "primary", updApply,
      "сейчас запустится новая версия, старый файл останется как Ruin-DE.exe.old");
    // Откат виден только когда есть что откатывать: .old появляется после первой подмены.
    if (U.rollback && U.rollback.available) {
      btn("Вернуть предыдущую версию", "glass", updRollback,
        "назад на " + (U.rollback.version || "прежний exe") + " (" + kb(U.rollback.size || 0) + ")" +
        "\n" + (U.rollback.path || "") + "\nфайлы, добавленные архивом, останутся на месте").dataset.rb = "1";
    }
    var done = el("button", "btn", "Закрыть");
    done.onclick = closeSettings;
    foot.appendChild(done);
  }

  /**
   * Строка контроля. Три честных исхода, и худший из них назван словом «не сверялась»:
   * пустой digest в манифесте — это не «всё хорошо», это «сверять было нечем».
   */
  function updControl(host) {
    var ready = U.state === "ready" || U.state === "applied";
    if (U.shaChecked && U.shaOk) {
      updRow(host, "Контроль", U.shaMode === "sidecar" ? "сверено по файлу .sha256" : "сверено по digest GitHub",
        ready ? "совпала" : "есть в манифесте", "pill ok");
    } else if (U.shaChecked) {
      updRow(host, "Контроль", "сумма из манифеста не совпала", "брак", "pill bad");
    } else if (ready) {
      updRow(host, "Контроль", U.note || "в релизе нет ни digest, ни .sha256", "не сверялась", "pill warn");
    } else {
      updRow(host, "Контроль", "файл ещё не скачан", "—");
    }
    if (U.localSha) updRow(host, "SHA-256 файла", "посчитана локально — сверьте со страницей релиза",
      U.localSha.slice(0, 16) + "…", "mono");
  }

  /** Список релизов: самый свежий сверху, «эта версия» помечена, чужие — кнопкой скачивания. */
  function updHistory(host) {
    var box = el("div", "upd-hist");
    var head = el("div", "hint");
    head.appendChild(el("b", null, "Другие версии"));
    head.appendChild(el("span", null, " · " + U.releases.length + " из списка GitHub, можно поставить любую"));
    box.appendChild(head);
    U.releases.forEach(function (r) {
      var row = el("div", "hrow" + (r.tag === U.tag ? " on" : ""));
      var l = el("div", "l");
      l.appendChild(el("b", "mono", r.tag || "—"));
      if (r.prerelease) l.appendChild(el("span", "pill warn", "бета"));
      if (r.mine) l.appendChild(el("span", "pill", "эта версия"));
      if (r.name && r.name !== r.tag) l.appendChild(el("span", "hint", r.name));
      row.appendChild(l);
      var meta = el("span", "hint");
      meta.textContent = (r.published ? String(r.published).slice(0, 10) + " · " : "") + kb(r.size || 0) +
        (r.asset ? " · " + r.asset : "");
      row.appendChild(meta);
      var b = el("button", "btn glass" + (r.tag === U.tag ? " on" : ""),
        r.mine ? "Та же" : r.newer ? "Скачать эту" : "Откатить на эту");
      b.disabled = !!r.mine;
      b.title = "взять релиз " + r.tag + " и скачать его файл";
      b.onclick = function () { updPick(r.tag).then(function (x) { if (x && x.state !== "error") updDownload(); }); };
      row.appendChild(b);
      box.appendChild(row);
    });
    host.appendChild(box);
  }

  /** Тело релиза: markdown здесь пишут руками, поэтому разбор минимальный и без HTML из файла. */
  function updNotes(text) {
    var box = el("div", "upd-notes");
    String(text).replace(/\r/g, "").split("\n").forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var m = t.match(/^[-*]\s+(.*)$/);
      var node = el("div", m ? "nl" : null);
      if (m) node.appendChild(el("span", "bl", "•"));
      mdInline(node, m ? m[1] : t);
      box.appendChild(node);
    });
    return box;
  }

  /** **жирный**, `моно`, ссылки [текст](https://…) — остальное остаётся текстом. */
  function mdInline(node, s) {
    var re = /(\*\*([^*]+)\*\*)|(`([^`]+)`)|(\[([^\]]+)\]\((https?:\/\/[^\s)]+)\))/g;
    var at = 0, m;
    while ((m = re.exec(s))) {
      if (m.index > at) node.appendChild(document.createTextNode(s.slice(at, m.index)));
      if (m[2] !== undefined) node.appendChild(el("b", null, m[2]));
      else if (m[4] !== undefined) node.appendChild(el("code", null, m[4]));
      else {
        var a = el("a", "lnk", m[6]);
        a.href = m[7]; a.target = "_blank"; a.rel = "noreferrer";
        node.appendChild(a);
      }
      at = m.index + m[0].length;
    }
    if (at < s.length) node.appendChild(document.createTextNode(s.slice(at)));
  }

  /** «только что» / «3 ч назад» / «2 дн назад» — по времени последней успешной проверки. */
  function updAgo(iso) {
    var t = Date.parse(iso || "");
    if (isNaN(t)) return "—";
    var min = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (min < 2) return "только что";
    if (min < 90) return min + " мин назад";
    var h = Math.round(min / 60);
    if (h < 48) return h + " ч назад";
    return Math.round(h / 24) + " дн назад";
  }

  function updDialog() {
    U.dialogOpen = true;
    var ov = $("overlay");
    if (!$("updBody")) {
      ov.innerHTML = "";
      var dlg = el("div", "dialog");
      var head = el("div", "head");
      head.appendChild(el("h3", null, "Обновления"));
      head.appendChild(el("span", "grow"));
      head.appendChild(el("span", "hint", updBridge() ? "спрашиваем GitHub, качает оболочка" : "нужен Ruin-DE.exe"));
      var x = el("button", "icon");
      x.title = "Закрыть — Esc";
      x.innerHTML = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
      x.onclick = closeSettings;
      head.appendChild(x);
      dlg.appendChild(head);

      var body = el("div", "body");
      var page = el("div", "page");
      page.id = "updBody";
      body.appendChild(page);
      dlg.appendChild(body);

      var foot = el("div", "foot");
      foot.id = "updFoot";
      dlg.appendChild(foot);
      ov.appendChild(dlg);
      ov.hidden = false;
      ov.onclick = function (e) { if (e.target === ov) updClose(); };
    }
    updFill();
    if (updBridge() && U.state === "idle") updCheck(true);
  }

  function updClose() {
    U.dialogOpen = false;
    closeSettings();
  }

  // Прогресс идёт потоком: оболочка шлёт t='upd', страница перекрашивает чип и окно.
  function updWatch() {
    var b = updBridge();
    if (!b || !b.on) return;
    b.on(function (msg) {
      if (!msg || msg.t !== "upd") return;
      U.events++;
      U.state = msg.state || U.state;
      if (msg.tag) U.tag = msg.tag;
      if (msg.asset) U.asset = msg.asset;
      U.pct = msg.pct || U.pct;
      U.got = msg.got || U.got;
      U.total = msg.total || U.total;
      U.speed = msg.speed || 0;
      if (msg.attempts) U.attempts = msg.attempts;
      if (msg.resumed !== undefined && msg.resumed !== null) U.resumed = msg.resumed;
      if (U.total) prog(U.got / U.total);
      updPaint();
    });
  }

  /* ------------------------------------------------------- замер вёрстки
   * Строки, где кнопки стоят в ряд. На Windows они помещаются, но движок на Linux
   * (WebKitGTK) рисует тем же CSS при другом шрифте и, возможно, без flex-gap:
   * кнопки начинают наползать друг на друга и вылезать за карточку дока. Глазами
   * это увидит только тот, у кого Linux, поэтому самопроверка считает пиксели:
   * на сколько child вылез за правый край родителя и какие соседи пересеклись.
   */
  var LAYOUT_ROWS = [".dock", ".dock-left", ".dock-center", ".dock-right", ".stage-head",
    ".side-head", ".side-tools", ".side-foot", ".chips", ".tabs", "footer", ".grad .gbar", ".grad .gcolor",
    // Главная экран тоже «приложение», и наезд на нём виден не хуже: заголовок с версией,
    // четыре кнопки, сетка клавиш и подвал со ссылкой на Telegram. Раньше мерились только
    // ряды IDE, поэтому жалоба «в приложении ничего не изменилось» оставалась без цифр.
    ".hero-top", ".hero-actions", ".hero-keys", ".home-foot",
    // Четвёртая оболочка — «Аудит»: у неё свой ряд кнопок (.abar), и на узком окне он
    // переносится так же, как док. Без замера жалоба «наехал и там» осталась бы без цифр.
    ".audit .abar",
    // Ряд кнопок-переходов в помощнике: он виден только когда окно открыто, и ряды дока
    // его не заменяют — при битом цвете их просто нет в DOM. Подвал окна — то же самое:
    // именно ссылка на Telegram без класса раздула его до 145 px и уткнула кнопки в край.
    ".dialog .hacts", ".dialog .foot"];

  function layoutName(k) {
    if (k.id) return "#" + k.id;
    var c = typeof k.className === "string" ? k.className.trim().split(/\s+/)[0] : "";
    return (c ? "." + c : k.tagName.toLowerCase());
  }

  /** Один ряд: где стоит и что с ним у каждого видимого ребёнка. */
  function layoutRow(sel) {
    var box = document.querySelector(sel);
    if (!box || !box.getClientRects().length) return null;
    var cs = getComputedStyle(box), br = box.getBoundingClientRect();
    var left = br.left + (parseFloat(cs.paddingLeft) || 0);
    var right = br.right - (parseFloat(cs.paddingRight) || 0);
    var o = { sel: sel, w: Math.round(br.width), h: Math.round(br.height), gap: cs.columnGap || "", clip: cs.overflowX, kids: [] };
    // Полоса с overflow-x:auto|scroll, у которой есть чем прокручиваться, — не дефект: контент
    // не потерян, до него есть доступ скроллом. Такие выносы помечаем отдельно, иначе тест
    // требовал бы влезать в .tabs (там три вкладки) и ломал бы задуманную прокрутку.
    // overflow:hidden под это правило НЕ подходит: то, что обрезано без прокрутки, — потеря.
    o.scroll = /auto|scroll/.test(cs.overflowX) && box.scrollWidth > box.clientWidth + 1 ? 1 : 0;
    var prev = null, tops = [];
    for (var i = 0; i < box.children.length; i++) {
      var k = box.children[i], kc = getComputedStyle(k);
      if (kc.display === "none" || kc.visibility === "hidden") continue;
      var kr = k.getBoundingClientRect();
      if (!kr.width && !kr.height) continue;
      var e = { n: layoutName(k), x: Math.round(kr.left - br.left), w: Math.round(kr.width) };
      var past = Math.max(0, kr.right - right) + Math.max(0, left - kr.left);
      if (past > 1) { if (o.scroll) e.roll = Math.round(past); else e.past = Math.round(past); }
      // «Та же линия» — это когда блоки перекрываются по вертикали больше, чем на половину
      // меньшего из них. По top считать нельзя: ряд с align-items:center ставит кнопку 26px
      // и кнопку 32px на разные top, оставаясь одной линией. Ряды с flex-wrap (.chips) иначе
      // ругались сами на себя: чип второй строки «наезжал» на последний чип первой.
      // Нулевой по высоте ребёнок (разделитель, прогресс-полоса) перекрыть никого не может:
      // для него сравниваем центры, иначе status-бар из строк 5px и 17px считался двухстрочным.
      var line = -1;
      for (var t = 0; t < tops.length; t++) {
        var o2 = tops[t];
        var hm = Math.min(o2.r.height, kr.height);
        var ov = Math.min(o2.r.bottom, kr.bottom) - Math.max(o2.r.top, kr.top);
        var centerGap = Math.abs((o2.r.top + o2.r.height / 2) - (kr.top + kr.height / 2));
        if (hm >= 4 ? ov > hm * 0.5 : centerGap <= Math.max(o2.r.height, kr.height) / 2 + 2) { line = t; break; }
      }
      if (line < 0) { line = tops.length; tops.push({ r: kr }); }
      e.line = line;
      var sameLine = prev && prev.line === line;
      if (sameLine) {
        var over = prev.rect.right - kr.left;
        if (over > 1) e.clash = Math.round(over);
        else if (over > -1 && parseFloat(o.gap) > 0) e.touch = 1;
      }
      prev = { rect: kr, line: line };
      o.kids.push(e);
    }
    o.lines = tops.length;
    return o;
  }

  /** Понимает ли движок flex-gap: два блока по 10px с gap:10px должны разойтись на 20px. */
  function gapProbe() {
    var host = document.createElement("div");
    host.style.cssText = "position:absolute;left:-9999px;top:0;display:flex;gap:10px;";
    var a = document.createElement("i"), b = document.createElement("i");
    a.style.cssText = b.style.cssText = "display:block;width:10px;height:4px";
    host.appendChild(a); host.appendChild(b);
    document.body.appendChild(host);
    var got = Math.round(b.getBoundingClientRect().left - a.getBoundingClientRect().right);
    var cs = getComputedStyle(host).columnGap;
    host.remove();
    return { px: got, css: cs, ok: got >= 9 };
  }

  /** Насколько шрифт интерфейса шире эталона: одна и та же фраза, та же переменная --ui. */
  function fontProbe() {
    var s = document.createElement("span");
    s.textContent = "Декомпилятор Split + Байткод";
    s.style.cssText = "position:absolute;left:-9999px;top:0;white-space:nowrap;font:var(--uifs) var(--ui)";
    document.body.appendChild(s);
    var w = Math.round(s.getBoundingClientRect().width);
    s.remove();
    return w;
  }

  function layoutReport() {
    var rows = [], spill = [], clash = [], touch = [], roll = [];
    for (var i = 0; i < LAYOUT_ROWS.length; i++) {
      var o = layoutRow(LAYOUT_ROWS[i]);
      if (!o) continue;
      rows.push({ sel: o.sel, w: o.w, h: o.h, gap: o.gap, kids: o.kids.length, lines: o.lines, scroll: o.scroll });
      for (var j = 0; j < o.kids.length; j++) {
        var k = o.kids[j];
        if (k.past) spill.push(o.sel + " › " + k.n + " на " + k.past + "px за краем ряда");
        if (k.roll) roll.push(o.sel + " › " + k.n + " под скроллом (" + k.roll + "px)");
        if (k.clash) clash.push(o.sel + " › " + k.n + " наезжает на соседа на " + k.clash + "px");
        if (k.touch) touch.push(o.sel + " › " + k.n);
      }
    }
    return {
      vw: window.innerWidth, vh: window.innerHeight, dpr: window.devicePixelRatio || 1,
      gap: gapProbe(), fontPx: fontProbe(), rows: rows, spill: spill, clash: clash, touch: touch, roll: roll,
    };
  }

  /* ------------------------------------------------------- мост с .exe-оболочкой */

  // Оболочка Ruin-DE.exe (WebView2) инжектит window.RUIN до старта страницы.
  // Здесь — ответная сторона: окно ошибок, путь сохранённого файла и API для
  // самопроверки (--selftest), чтобы exe проверялся кодом, а не «на глаз».
  window.RUIN_ERRORS = [];
  window.RUIN_ON_SAVE = function (p) {
    window.RUIN_SAVED = p;
    if (p) { status("сохранено: " + p); toast("файл записан: " + p); }
  };

  window.RuinApp = {
    loadBytes: function (name, u8) {
      var copy = u8.slice ? u8.slice(0) : u8;
      return loadFile({ name: name, arrayBuffer: function () { return Promise.resolve(copy.buffer); } }, false);
    },
    info: function () {
      return {
        name: S.name, entries: S.arc ? S.arc.entries.length : 0,
        classes: S.arc ? classesIn(S.arc).length : 0,
        sel: S.sel ? S.sel.name : null, tab: S.tab, edit: !!S.edit,
        edits: Object.keys(S.edits).length, theme: CFG.theme, home: atHome(),
        nodes: document.querySelectorAll("#tree .node").length,
        tabs: S.open.length, bottom: !!S.bottom, split: !!S.split, mode: modeOf(),
        shell: S.shell,
      };
    },
    openFirstClass: function (needle) {
      var list = S.arc ? classesIn(S.arc) : [];
      if (!list.length) return null;
      var e = list[0];
      if (needle) {
        for (var i = 0; i < list.length; i++) if (list[i].name.indexOf(needle) >= 0) { e = list[i]; break; }
      }
      pick(e);
      var rec = parsed(e), pane = $("pane");
      return {
        name: e.name, ok: rec.ok, chars: (pane.textContent || "").length,
        lines: pane.querySelectorAll(".code .ln").length,
        notes: pane.querySelectorAll(".note").length,
      };
    },
    // «src» — только исходник, «dis» — split с байткодом, остальное — вид в ящике под редактором.
    tab: function (t) {
      if (t === "src") { setBottom(false); show(); return measure($("pane"), "src"); }
      setBottom(true, t);
      return measure(t === "dis" ? $("splitPane") : $("bpane"), t);
    },
    // Режим извне: "src" | "dis" | "cmp" — те же три кнопки, что в доке.
    mode: function (m) { return { mode: setMode(m === "dis" ? "dis" : m === "cmp" ? "cmp" : "src"), split: S.split, bottom: S.bottom }; },
    // Оболочка извне: "de" | "proj" | "grad". Без аргумента — только сказать, какая сейчас.
    shell: function (m) {
      if (m !== undefined) setShell(String(m));
      return { shell: S.shell, home: atHome(), grad: !!document.querySelector(".grad"), bridge: !!bridge() };
    },
    // Вкладка «Градиент»: патч {stops:[...]} или {a,b,text,lower} -> пересчёт и перекраска экрана.
    // a и b — это первый и последний опорный цвет: вызовы rev7 продолжают работать как раньше.
    // {tpl:3} или {tpl:"Portal"} — взять набор опор из вкладки «Шаблоны» (src/gradient.js).
    // 'copy' — то же, что кнопка «Копировать». Возвращает и цифры, и проверку, что DOM
    // сошёлся со счётом (domSync): selftest смотрит именно на них.
    gradient: function (patch) {
      if (patch === "copy") return gradCopy();
      var G = root.RuinGradient;
      var p = patch && typeof patch === "object" ? patch : null;
      var tplErr = "";
      if (p && p.tpl !== undefined) {
        var found = G && G.preset ? G.preset(p.tpl) : null;
        if (!found) tplErr = "нет такого шаблона: " + p.tpl;
        else p = { stops: found.stops.slice(), pos: found.pos ? found.pos.slice() : null };
      }
      var st = gradPut(p);
      var r = gradResult(st);
      if (gradUI) gradUI.sync(true);
      var gout = document.querySelector(".grad .gout");
      var hit = gradTplMatch(st);
      return {
        ok: r.ok && !tplErr, a: st.a, b: st.b, stops: st.stops.slice(), count: st.stops.length,
        pos: st.pos ? st.pos.slice() : null,
        lower: st.lower, text: st.text, format: r.format, escape: r.escape,
        tpl: hit ? hit.name : "", tplKind: hit ? hit.kind : "", tplN: G && G.presets ? G.presets().length : 0,
        out: r.out, hex: r.hex, mm: r.mm, alt: r.alt, units: r.units, chars: r.chars, codes: r.codes,
        first: r.first, last: r.last, error: tplErr || r.error || "",
        screen: !!gout, domSync: !!gout && gout.value === r.out,
      };
    },
    // Вкладка «Аудит»: {run:1} — собрать паспорт синхронно, {shell:1} — переключиться,
    // {query:"..."} — поиск, {export:"md"|"json"} — вернуть текст отчёта (без скачивания),
    // {jump:"me/x/Foo.class"} — переход к объявлению. Без аргумента — только сказать, что видно.
    audit: function (opt) {
      opt = opt || {};
      // home: выйти на главный экран и посмотреть, что кнопка «Проверка плагина на
      // вредоносный код» там есть. click:1 — нажать её по-настоящему, как делает человек.
      var home = null;
      if (opt.home) {
        goHomeScreen();
        var hb = document.getElementById("homeAudit");
        home = { found: !!hb, label: hb ? (hb.textContent || "").trim() : "", hero: !!document.querySelector(".hero-actions") };
        if (hb && opt.click) hb.click();
      }
      if (opt.shell) setShell("audit");
      if (opt.run) auditRun({ sync: true, bytes: opt.bytes, name: opt.name, render: false });
      // diffSelf — сравнение архива с самим собой: честная проверка, что diff не выдумывает
      // изменения. Настоящая пара «подозрительный ↔ официальный» проверяется юнит-тестом.
      if (opt.diffSelf && AUD.rep && S.bytes) auditOther(S.bytes, S.name || "archive");
      if (typeof opt.query === "string") {
        AUD.query = opt.query;
        if (AUD.rows) AUD.hits = AA() ? AA().search(AUD.rows, opt.query, 300) : null;
      }
      // scan — медленный слой: чанками декомпилируем открытые классы и ищем по исходнику.
      if (opt.scan) auditScan(String(opt.scan));
      // Экран читаем после перерисовки: иначе selftest мерил бы прошлую оболочку и
      // никогда бы не увидел ни таблицы, ни вердикта.
      if (opt.render) show();
      var r = AUD.rep ? {
        level: AUD.rep.verdict.level, score: AUD.rep.verdict.score,
        caps: AUD.rep.verdict.caps, evid: AUD.rep.verdict.evid,
        reasons: (AUD.rep.verdict.reasons || []).slice(),
      } : null;
      var out = {
        shell: S.shell, has: !!AUD.rep, name: AUD.rep ? AUD.rep.name : "",
        classes: AUD.rep ? AUD.rep.classes : 0, entries: AUD.rep ? AUD.rep.entries : 0,
        sha256: AUD.rep ? AUD.rep.sha256 : "", ms: AUD.ms, err: AUD.err,
        nested: AUD.rep ? (AUD.rep.nested || []).length : 0,
        ioc: AUD.rep ? (AUD.rep.ioc || []).length : 0,
        b64: AUD.rep ? (AUD.rep.b64 || []).length : 0,
        flags: AUD.rep ? Object.keys(AUD.rep.flags || {}) : [],
        verdict: r, diff: AUD.diff ? {
          added: AUD.diff.added.length, removed: AUD.diff.removed.length,
          changed: AUD.diff.changed.length, summary: AUD.diff.summary.slice(), identicalBytes: AUD.diff.identicalBytes,
        } : null,
        hits: AUD.hits ? { total: AUD.hits.total, rows: AUD.hits.rows.length, need: AUD.hits.need || "", src: !!AUD.hits.src } : null,
        scan: AUD.scan ? { on: !!AUD.scan.on, done: AUD.scan.done, total: AUD.scan.total, q: AUD.scan.q } : null,
        // target — первая ссылка «признак → класс», чтобы самопроверка могла нажать её по-настоящему,
        // не угадывая имя класса в открытом jar.
        target: AUD.rep ? auditTarget(AUD.rep) : "",
        ownHits: AUD.rep ? auditOwnHits(AUD.rep) : 0,
        cfg: auditCfg(),
        screen: !!document.querySelector(".audit"),
        screenRows: document.querySelectorAll(".audit table.t tr").length,
        screenVerdict: (document.querySelector(".audit .alevel .atag") || {}).textContent || "",
        screenScore: (document.querySelector(".audit .ascore") || {}).textContent || "",
        home: home, homeShell: S.shell,
      };
      if (opt.export) {
        var A2 = AA();
        var text = AUD.rep ? (opt.export === "json" ? JSON.stringify(AUD.rep) : A2.toMarkdown(AUD.rep)) : "";
        out.exportLen = text.length;
        out.exportHead = text.slice(0, 240);
        // хэш и имя ищем по всему тексту: в markdown строка sha256 идёт ниже шапки,
        // и проверка по первым 240 символам валила бы отчёт, в котором всё на месте.
        out.exportSha = text.indexOf("sha256") >= 0;
        // для json проверяем обратимость прямо здесь: текст обязан читаться и давать тот же sha256
        if (opt.export === "json" && AUD.rep) {
          try { out.exportParse = JSON.parse(text).sha256 === AUD.rep.sha256; } catch (e) { out.exportParse = false; }
        }
      }
      if (typeof opt.jump === "string") {
        var jr = auditJump(opt.jump, opt.needle || "");
        out.jump = jr || { ok: false, none: true };
        // поле «ok» у самого ответа — чтобы у вызывающего был один понятный признак успеха
        out.jumpOk = !!(jr && jr.ok);
      }
      return out;
    },
    // Вкладка «Качество» внутри аудита: {run:1} — разобрать jar синхронно (открытый или
    // переданный байтами), {home:1,click:1} — нажать настоящую кнопку главного экрана,
    // {tab:"risk"|"quality"} — переключить вкладку, {export:...} — вернуть текст отчёта.
    quality: function (opt) {
      opt = opt || {};
      var home = null;
      if (opt.home) {
        goHomeScreen();
        var hb = document.getElementById("homeQuality");
        home = { found: !!hb, label: hb ? (hb.textContent || "").trim() : "", hero: !!document.querySelector(".hero-actions") };
        if (hb && opt.click) hb.click();
      }
      if (opt.tab) AUD.tab = opt.tab === "risk" ? "risk" : "quality";
      if (opt.shell) setShell("audit");
      var Q0 = QQ();
      // Профиль и набор категорий задаём ДО разбора: самопроверка обязана видеть те же
      // цифры, что видит человек, а не «сначала обычный, потом пересчёт на экране».
      if (Q0 && typeof opt.profile === "string" && Q0.PROFILE_BY_ID[opt.profile]) QU.profile = opt.profile;
      if (Q0 && opt.cats === null) QU.cats = null;
      if (Q0 && Array.isArray(opt.cats)) {
        var want = {};
        Q0.CATS.forEach(function (c) { want[c.id] = 0; });
        opt.cats.forEach(function (id) { if (want[id] != null) want[id] = 1; });
        QU.cats = want;
      }
      qSync();
      if (opt.run) qualityRun({ sync: true, bytes: opt.bytes, name: opt.name, render: false });
      if (typeof opt.query === "string") QU.query = opt.query;
      if (typeof opt.lvl === "string") QU.lvl = opt.lvl;
      if (opt.dupe) qDupe(opt.dupe === true ? "strict" : String(opt.dupe));
      // clear: оставить в списке только текущий разбор — так самопроверка не тащит
      // за собой синтетическую строку, когда дальше меряет обычный экран.
      if (opt.clear) { QU.hist = []; if (QU.rep) qRemember(QU.rep, QU.bytes, QU.ms); }
      if (opt.render) show();
      var rep = QU.rep, cmp = qCmp();
      var out = {
        shell: S.shell, tab: AUD.tab, has: !!rep, name: rep ? rep.name : "", err: QU.err, ms: QU.ms,
        score: rep ? rep.score : -1, grade: rep ? rep.grade : "", level: rep ? rep.level : "",
        classes: rep ? rep.stats.classes : 0, ownClasses: rep ? rep.stats.ownClasses : 0,
        shaded: rep ? rep.stats.shaded : 0, methods: rep ? rep.stats.methods : 0,
        findings: rep ? rep.findings.length : 0, counts: rep ? rep.counts : null,
        rules: rep ? rep.rules : null, errors: rep ? rep.errors.slice(0, 5) : [],
        groups: rep ? rep.groups.map(function (g) { return { id: g.id, title: g.title, short: g.short, score: g.score, lost: g.lost, findings: g.findings.length }; }) : [],
        fired: rep ? qGroup(rep, QU.query, QU.lvl).map(function (g) { return g.rule; }) : [],
        profile: (Q0 && Q0.PROFILE_BY_ID[QU.profile]) ? QU.profile : "",
        profileTitle: rep ? ((rep.profile || {}).title || "") : "",
        catsOff: rep ? (rep.catsOff || []).length : 0,
        noScore: rep ? rep.noScore : 0,
        hist: QU.hist.map(function (h) { return { name: h.name, score: h.rep.score, bytes: h.bytes ? 1 : 0, profile: (h.rep.profile || {}).id }; }),
        cmp: cmp ? {
          rows: cmp.rows.length, best: cmp.best, worst: cmp.worst, spread: cmp.spread, avg: cmp.avg,
          cats: cmp.cats.map(function (c) { return c.short; }),
          first: cmp.rows.length ? cmp.rows[0].name : "", last: cmp.rows.length ? cmp.rows[cmp.rows.length - 1].name : "",
        } : null,
        screen: !!document.querySelector(".audit .qcard"),
        screenGrade: (document.querySelector(".audit .qgrade") || {}).textContent || "",
        screenCats: document.querySelectorAll(".audit .qcat").length,
        screenTabs: document.querySelectorAll(".audit .atab").length,
        screenActive: (document.querySelector(".audit .atab.active") || {}).textContent || "",
        screenRing: !!document.querySelector(".audit .qring .qarc"),
        screenAxes: document.querySelectorAll(".audit .qradar .qax").length,
        screenTiles: document.querySelectorAll(".audit .qrule").length,
        screenCmp: document.querySelectorAll(".audit table.qcmp tbody tr").length,
        screenHist: document.querySelectorAll(".audit table.qhist tbody tr").length,
        screenOff: document.querySelectorAll(".audit .qcat.qoff").length,
        screenModes: document.querySelectorAll(".audit .qpb").length,
        screenModeOn: (document.querySelector(".audit .qpb.on") || {}).textContent || "",
        home: home,
      };
      if (opt.export && rep) {
        var Q2 = QQ();
        var text = opt.export === "json" ? JSON.stringify(rep)
          : opt.export === "cmp" ? (cmp ? Q2.compareMarkdown(cmp) : "")
            : Q2.toMarkdown(rep);
        out.exportLen = text.length;
        out.exportHead = text.slice(0, 200);
        // для json обратимость проверяем прямо здесь: score обязан читаться из дампа
        out.exportOk = opt.export === "json"
          ? (function () { try { return JSON.parse(text).score === rep.score; } catch (e) { return false; } })()
          : opt.export === "cmp"
            ? /\|\s*\*\*.+\*\*\s*\|/.test(text) && text.split("\n").filter(function (l) { return /^\|\s*\*\*/.test(l); }).length === (cmp ? cmp.rows.length : 0)
            : text.indexOf("категорий") >= 0;
      }
      return out;
    },
    // --- страница декомпиляции: док, режимы, pills файлов, split, ящик, статус-бар
    ui: function () {
      var box = S.split ? $("splitPane") : S.bottom ? $("bpane") : $("pane");
      var rect = function (n) {
        var e = n;
        if (typeof n === "string") e = document.getElementById(n) || document.querySelector(n);
        if (!e) return [0, 0];
        var b = e.getBoundingClientRect();
        return [Math.round(b.width), Math.round(b.height)];
      };
      return {
        rail: document.querySelectorAll(".dock-right .rb").length,
        dockBtns: document.querySelectorAll(".dock-right .btn").length,
        modes: document.querySelectorAll("#vmGroup .mode-btn").length,
        mode: modeOf(), split: !!S.split,
        shellBtns: document.querySelectorAll(".shell-switch .mode-btn").length,
        shellOn: Array.prototype.map.call(document.querySelectorAll(".shell-switch .mode-btn.on"), function (b) { return b.id; }).join(","),
        geo: {
          dock: rect("header"), side: rect("aside"), stage: rect(".stage"), strip: rect(".bottom"),
          pane: rect(".pane"), splitpane: rect(".splitpane"), box: rect(box), foot: rect("footer"),
        },
        railOn: Array.prototype.map.call(document.querySelectorAll(".dock-right .rb.on"), function (b) { return b.id; }).join(","),
        modeOn: Array.prototype.map.call(document.querySelectorAll("#vmGroup .mode-btn.on"), function (b) { return b.id; }).join(","),
        fileTabs: document.querySelectorAll("#ftabs .ft").length,
        active: S.sel ? S.sel.name : null,
        bottom: !!S.bottom, bottomTab: S.tab,
        btabs: document.querySelectorAll("#tabs .tab").length,
        cards: box.querySelectorAll(".card").length,
        rows: box.querySelectorAll("table.t tr").length,
        chars: (box.textContent || "").length,
        caret: ($("caret") || {}).textContent || "",
        code: ($("codeVal") || {}).textContent || "",
        ui: ($("uiVal") || {}).textContent || "",
        path: ($("srcname") || {}).textContent || "",
        crumb: ($("crumbJar") || {}).textContent || "",
        proj: ($("projName") || {}).textContent || "",
        kind: ($("projKind") || {}).textContent || "",
        side: ($("sideTitle") || {}).textContent || "",
        jar: ($("jarChip") || {}).textContent || "",
        logo: !!cssVar("--logo"),
      };
    },
    openFile: function (needle) {
      if (!S.arc) return null;
      var hit = S.arc.entries.filter(function (e) { return !e.dir && e.name.indexOf(String(needle)) >= 0; })[0];
      if (hit) pick(hit);
      return hit ? hit.name : null;
    },
    closeFile: function (name) { closeTab(name || (S.sel && S.sel.name)); return S.open.length; },
    setBottom: function (open, tab) { setBottom(!!open, tab); return { bottom: S.bottom, split: S.split, tab: S.tab }; },
    check: function () { return checkFile(); },
    zoom: function (what, step) {
      if (what === "code") zoomCode(step || 1); else zoomUi(step || 1);
      return { fs: CFG.fs, uifs: CFG.uifs, code: CFG.fs + "px", ui: uiPercent() + "%" };
    },
    // Замер вёрстки: без аргумента — отчёт по всем рядам, с селектором — один ряд.
    layout: function (sel) { return sel ? layoutRow(String(sel)) : layoutReport(); },
    exportOne: function () { exportOne(); return S.sel ? javaName(S.sel.name).split("/").pop() : null; },
    exportAll: function () { exportAll(); return S.arc ? S.name.replace(/\.(jar|war|zip|ear)$/i, "") + "-sources.zip" : null; },
    jarBuild: function () { return buildJar(); },
    close: function (quiet) { return closeArchive(quiet !== false); },
    // --- оформление: то, что раньше делалось только мышкой в настройках
    setTheme: function (id) {
      CFG.theme = themeOf(id) ? id : DEFAULTS.theme;
      applyTheme(); saveCfg();
      return {
        theme: CFG.theme, name: themeName(),
        bg: cssVar("--bg"), panel: cssVar("--panel"), text: cssVar("--text"), accent: cssVar("--accent"),
      };
    },
    cycleTheme: function () {
      var list = themeList();
      var i = list.map(function (t) { return t.id; }).indexOf(CFG.theme);
      return this.setTheme(list[(i + 1) % list.length].id);
    },
    setAccent: function (id) { CFG.accent = id; applyTheme(); saveCfg(); return { accent: id, css: cssVar("--accent") }; },
    themeIds: function () { return themeList().map(function (t) { return t.id; }); },
    goHome: function (on) {
      if (on === undefined) { goHomeScreen(); return this.info(); }
      // true с аргументом = «покажи главную», включая выход из оболочки градиента/проекта:
      // иначе selftest в градиенте жаловался бы, что home=true, а на экране всё та же вкладка.
      if (on && S.shell !== "de") setShell("de");
      setHome(!!on);
      return this.info();
    },
    homeInfo: function () {
      var h = document.querySelector(".home");
      return {
        home: atHome(), cls: document.body.classList.contains("home-mode") ? "home-mode" : "",
        hero: !!h && !!h.querySelector(".hero"), orbs: h ? h.querySelectorAll(".orbs i").length : 0,
        actions: h ? h.querySelectorAll(".hero-actions .btn").length : 0,
        keys: h ? h.querySelectorAll(".hero-keys div").length : 0,
        tg: h && h.querySelector(".home-foot a") ? h.querySelector(".home-foot a").href : null,
        author: h && h.querySelector(".home-foot b") ? h.querySelector(".home-foot b").textContent : null,
      };
    },
    // --- движение (rev10) для --selftest: анимация считается живой, только если она
    // разрешается (имя keyframes найдено в стилях), у кнопок объявлен переход и на середине
    // твина браузер реально ведёт список анимаций. Ход: open -> (пауза ~100 мс) -> sample.
    motion: function (op, arg) {
      var want = ["ru-fade", "ru-rise", "ru-pop", "ru-slide", "ru-pulse", "ru-sweep"];
      var have = {};
      try {
        var sheets = document.styleSheets || [];
        for (var i = 0; i < sheets.length; i++) {
          var rules;
          try { rules = sheets[i].cssRules; } catch (e) { continue; }
          if (!rules) continue;
          for (var j = 0; j < rules.length; j++) {
            var r = rules[j];
            if (r.name && r.type === 7) have[r.name] = 1;
            // keyframes внутри @media тоже считаются — часть правил лежит в условиях плотности
            var inner = r.cssRules;
            if (inner) for (var k = 0; k < inner.length; k++) {
              var q = inner[k];
              if (q.name && q.type === 7) have[q.name] = 1;
            }
          }
        }
      } catch (e) { }
      var btn = document.querySelector(".dock .btn") || document.querySelector(".btn");
      var cs = btn ? getComputedStyle(btn) : null;
      var dlg = document.querySelector(".dialog");
      var api = typeof document.getAnimations === "function";
      var live = 0, names = [];
      if (api) {
        try {
          var list = document.getAnimations({ subtree: true }) || [];
          for (var m = 0; m < list.length; m++) {
            var a = list[m];
            if (a.playState === "running") {
              live++;
              if (names.length < 6) names.push(String(a.animationName || a.transitionProperty || "anim"));
            }
          }
        } catch (e) { }
      }
      // Переход считается живым, если по transform и хотя бы одна длительность больше нуля.
      var tween = !!cs && String(cs.transitionProperty).indexOf("transform") >= 0 &&
        String(cs.transitionDuration).split(",").some(function (t) { return parseFloat(t) > 0; });
      if (op === "freeze") {
        document.documentElement.classList.add("notrans");
        var f = btn ? getComputedStyle(btn) : null;
        var frz = !f || String(f.transitionDuration).split(",").every(function (t) { return !(parseFloat(t) > 0); });
        document.documentElement.classList.remove("notrans");
        return { frozenOk: frz, after: !document.documentElement.classList.contains("notrans"), tween: tween, kf: want.filter(function (n) { return !have[n]; }).length === 0 };
      }
      return {
        kf: want.filter(function (n) { return !have[n]; }).length === 0,
        kfMissing: want.filter(function (n) { return !have[n]; }),
        tprop: cs ? String(cs.transitionProperty) : "",
        tdur: cs ? String(cs.transitionDuration) : "",
        tween: tween,
        api: api, live: live, names: names,
        dlgOpacity: dlg && !document.getElementById("overlay").hidden ? String(getComputedStyle(dlg).opacity) : "",
        reduced: !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches),
        barRun: !!document.querySelector(".bar.run"),
      };
    },
    motionOpen: function (page) {
      if (!$("overlay").hidden) closeSettings();
      // Без аргумента открылась бы текущая страница настроек — для замера это не важно,
      // важно, что .dialog создан заново и его ru-pop стартует с нуля.
      openSettings(page);
      return { opened: !$("overlay").hidden };
    },
    motionClose: function () { closeSettings(); return $("overlay").hidden === true; },
    setCursor: function (kind, size, color) {
      CFG.cursor = kind;
      if (size) CFG.cursorSize = size;
      if (color) CFG.cursorColor = color;
      applyTheme(); saveCfg();
      return {
        kind: CFG.cursor, size: CFG.cursorSize, cls: document.documentElement.classList.contains("ccur") ? "ccur" : "",
        varlen: String(cssVar("--cur")).length, head: String(cssVar("--cur")).slice(0, 24),
      };
    },
    // --- свой курсор: состояние и дороги, которые в окне делает мышкой.
    // Длительные вещи (чтение файла) стартуют и возвращаются отдельно — оболочка промисы не ждёт.
    cursor: function (op, arg) {
      if (op === "state") return cursorInfo();
      if (op === "test") { cursorTestPic(function () { }); return { started: true, busy: CUR.busy }; }
      if (op === "clear") { cursorClearPic(); return cursorInfo(); }
      if (op === "set") {
        if (typeof arg !== "string" || arg.indexOf("data:image/") !== 0) return { ok: false, err: "нужен data:image/…" };
        cursorLoad(arg, "тест", function (ok, info) {
          if (ok) CFG.cursor = "img";
          saveCfg(); applyTheme();
        });
        return { started: true, busy: CUR.busy, err: CUR.err };
      }
      if (op === "hot") {
        var C = RC();
        if (!C) return { ok: false, err: "модуль не загружен" };
        CFG.cursorHotX = C.clampFrac((arg || {}).fx); CFG.cursorHotY = C.clampFrac((arg || {}).fy);
        saveCfg(); applyTheme();
        return cursorInfo();
      }
      if (op === "block") {
        setPage = "Курсор";
        openSettings("Курсор");
        return {
          open: !$("overlay").hidden, rows: document.querySelectorAll(".dialog .row").length,
          prev: document.querySelectorAll(".dialog .curprev").length,
          // Сегмент «свой» в ряду «Форма»: без него до картинки не добраться, а rows и prev
          // его не показывают — блок-то появляется только когда форма уже выбрана.
          forms: Array.prototype.filter.call(document.querySelectorAll(".dialog button"), function (b) {
            return b.textContent === "свой";
          }).length,
          kind: CFG.cursor,
          picks: Array.prototype.filter.call(document.querySelectorAll(".dialog button"), function (b) {
            return b.textContent === "Загрузить картинку…";
          }).length,
          input: !!$("curFile"),
        };
      }
      if (op === "form") {
        CFG.cursor = String(arg || "thin");
        saveCfg(); applyTheme();
        // Как при настоящем клике по сегменту: окно на этой странице перерисовывается,
        // иначе самопроверка меряла бы DOM, которого пользователь не видит.
        if (!$("overlay").hidden && setPage === "Курсор") openSettings();
        return { kind: CFG.cursor, cur: cursorInfo() };
      }
      return { started: false, op: op };
    },
    // --- помощник: окно, поиск, переходы. helpAct возвращает то, что получилось, —
    // так самопроверка видит мёртвую кнопку.
    help: function (op, arg) {
      var H = RH();
      op = String(op || "state");
      if (op === "state") return helpInfo();
      if (op === "open") {
        var ok = openHelp(typeof arg === "string" ? arg : "");
        return { opened: ok, info: helpInfo() };
      }
      if (op === "close") { closeSettings(); return { closed: $("overlay").hidden === true }; }
      if (op === "go") { helpGo(String(arg || "")); return helpInfo(); }
      if (op === "group") { helpUI.group = String(arg || ""); helpUI.q = ""; buildHelp(); return helpInfo(); }
      if (op === "find") {
        helpUI.q = String(arg || "");
        var ids = helpFind().map(function (t) { return t.id; });
        if (helpUI.ui) helpSync();
        return { q: helpUI.q, n: ids.length, first: ids[0] || "", ids: ids.join(",") };
      }
      if (op === "act") return helpAct((arg || {}).op, (arg || {}).arg, (arg || {}).dry);
      if (op === "checklist") return { items: H ? H.checklist(helpState()) : [], state: helpState() };
      if (op === "stats") return H ? H.stats() : { topics: 0, groups: 0, steps: 0 };
      return { started: false, op: op };
    },
    setOption: function (k, v) {
      if (DEFAULTS[k] === undefined) return null;
      CFG[k] = v; applyTheme(); saveCfg();
      return JSON.parse(JSON.stringify(CFG));
    },
    settings: function () {
      return { cfg: JSON.parse(JSON.stringify(CFG)), defaults: JSON.parse(JSON.stringify(DEFAULTS)), host: !!(window.RUIN && window.RUIN.state), env: window.RUIN_ENV || null };
    },
    settingsOpen: function (page) {
      openSettings(page);
      return {
        page: setPage, pages: document.querySelectorAll(".dialog nav div").length,
        rows: document.querySelectorAll(".dialog .row").length,
        open: !$("overlay").hidden,
      };
    },
    settingsClose: function () { closeSettings(); return $("overlay").hidden === true; },
    // --- обновления: для --selftest и --shots. Долгие операции стартуют и возвращают
    // {started:true}, состояние читается отдельным вызовом — промисы оболочка не ждёт.
    update: function (op, arg) {
      if (op === "state") return JSON.parse(JSON.stringify(U));
      if (op === "chip") {
        updPaint();
        var c = $("updChip"), t = c ? c.querySelector("span:last-child") : null;
        return { hidden: !c || c.hidden, text: t ? t.textContent : "", cls: c ? c.className : "", events: U.events };
      }
      if (op === "dialog") { updDialog(); return { open: !$("overlay").hidden, rows: document.querySelectorAll("#updBody .row").length }; }
      if (op === "close") { U.dialogOpen = false; closeSettings(); return { open: !$("overlay").hidden }; }
      if (op === "fake") {
        var o = arg || {};
        Object.keys(o).forEach(function (k) { U[k] = o[k]; });
        updPaint();
        return JSON.parse(JSON.stringify(U));
      }
      if (op === "check") { updCheck(true); return { started: true }; }
      if (op === "download") { updDownload(); return { started: true }; }
      if (op === "apply") { updApply(); return { started: true }; }
      if (op === "rollback") { updRollback(); return { started: true, note: U.note }; }
      if (op === "pending") { updPending(); return { started: true }; }
      if (op === "pick") { updPick((arg && arg.tag) || ""); return { started: true, want: (arg && arg.tag) || "" }; }
      // Список версий рисуется только в открытом окне, поэтому снимок берём оттуда же.
      if (op === "history") {
        updDialog();
        var rows = Array.prototype.slice.call(document.querySelectorAll("#updBody .hrow"));
        return {
          rows: rows.length,
          tags: rows.map(function (r) { var b = r.querySelector(".l b"); return b ? b.textContent : ""; }).join(" "),
          labels: rows.map(function (r) { var b = r.querySelector("button"); return b ? b.textContent : ""; }).join(" | "),
          beta: document.querySelectorAll("#updBody .hrow .pill.warn").length,
          rollback: !!document.querySelector("#updFoot button[data-rb]")
        };
      }
      return { started: false, op: op };
    },
    // --- правка
    editMode: function (on) {
      S.edit = on === undefined ? !S.edit : !!on;
      CFG.editDefault = S.edit;
      $("btnEdit").checked = S.edit;
      markChips(); show(); saveCfg();
      return { edit: S.edit, textarea: !!document.querySelector(".editor textarea"), gutter: !!document.querySelector(".editor .gutter") };
    },
    applyEdit: function (fn) {
      var e = S.sel;
      if (!e) return null;
      var base = originalText(e);
      var next = typeof fn === "function" ? fn(base) : String(fn);
      if (next === base) delete S.edits[e.name]; else S.edits[e.name] = next;
      paintModified(e.name); markChips(); updateSrcname();
      return { name: e.name, edited: next !== base, lines: next.split("\n").length, marks: document.querySelectorAll("#tree .mod").length };
    },
    // Правка текстового ресурса по подстроке в имени (для «Собрать jar» и самопроверки).
    editResource: function (needle, fn) {
      if (!S.arc) return null;
      var hit = S.arc.entries.filter(function (e) {
        return !e.dir && e.name.toLowerCase().indexOf(String(needle).toLowerCase()) >= 0;
      })[0];
      if (!hit) return null;
      var base = originalText(hit);
      var next = typeof fn === "function" ? fn(base) : String(fn);
      S.edits[hit.name] = next;
      paintModified(hit.name); markChips(); updateSrcname();
      return { name: hit.name, chars: next.length, added: next.length - base.length };
    },
    diffInfo: function () {
      var e = S.sel;
      if (!e || S.edits[e.name] == null) return null;
      var d = diffLines(originalText(e), S.edits[e.name]);
      return { adds: d.adds, dels: d.dels, rows: d.rows.length };
    },
    revert: function (name) { revert(name || (S.sel && S.sel.name)); return Object.keys(S.edits).length; },
    // --- вкладка «Проект»: свой плагин, файлы на диске и сборка Maven
    project: function (what, arg) {
      if (what === "open") return setShell("proj");
      if (what === "load") { projLoaded(String(arg), null); return P.root; }
      if (what === "wizard") return projWizard();
      if (what === "de") return setShell("de");
      if (what === "goto") return projGoTo(arg.file, arg.line);
      if (what === "problems") {
        return P.problems.map(function (p) { return { sev: p.sev, file: p.file, line: p.line, msg: p.msg }; });
      }
      if (what === "plan") return RP().plan(arg);
      if (what === "scaffold") return projCreate(arg.dir, arg.opts);
      if (what === "parse") return RP().parseBuild(arg);
      if (what === "build") return projBuild(arg);
      if (what === "tab") return projTab(arg);
      if (what === "file") return projOpenFile(arg);
      if (what === "tree") { projTree(); return P.files.length; }
      if (what === "save") return projSave();
      if (what === "find") return P.files.filter(function (n) { return n.indexOf(String(arg)) >= 0; });
      if (what === "kill") return projStop();
      if (what === "tool") return P.tool;
      if (what === "audit") return RP().auditToolchain(P.tool || {});
      var box = $("projDock");
      var g = box ? box.getBoundingClientRect() : { width: 0, height: 0 };
      var lg = $("pjLog");
      return {
        shell: S.shell, root: P.root, name: P.name, open: P.open, files: P.files.length,
        dirty: P.text !== P.base, running: P.running, status: P.status, jar: P.jar,
        problems: P.problems.length, counts: P.counts, lines: P.log.length, tab: P.tab,
        nodes: document.querySelectorAll("#tree .node").length, bridge: !!bridge(),
        dockW: Math.round(g.width), dockH: Math.round(g.height),
        logChars: lg ? (lg.textContent || "").length : 0,
        switches: document.querySelectorAll(".shell-switch .mode-btn").length,
        editor: !!document.querySelector(".editor textarea"),
        treeFiles: document.querySelectorAll("#tree .node").length,
      };
    },
    // Самопроверка раздела «Проект»: те же fs/proc, чем пользуются кнопки, только без мыши.
    projectSelfTest: function (opt) {
      opt = opt || {};
      var t = {
        ok: false, done: false, stage: "старт", err: "", listed: -1, roundtrip: "", written: 0,
        clean: false, paths: [], tool: null, probe: null, build: null, ms: 0,
      };
      window.__PJT = t;
      var b = bridge(), rp = RP();
      if (!b || !rp) { t.err = "нет моста"; t.done = true; return t; }
      var dir = String(opt.dir || ""), sub = "proj", t0 = Date.now();
      if (!dir) { t.err = "не указана папка"; t.done = true; return t; }
      function must(r, what) {
        if (!r || r.ok === false) throw new Error(what + ": " + ((r && (r.err || r.error)) || "нет ответа"));
        return r;
      }
      // 1) листинг + 2) запись/чтение одного файла
      t.stage = "листинг";
      var p = b.fs("list", { root: dir, path: "" }).then(function (r) {
        t.listed = r && r.ok ? (r.entries || []).length : -1;
        t.stage = "запись";
        return must(b.fs("write", { root: dir, path: "probe.txt", text: "привет\nмир\n" }), "запись");
      }).then(function () {
        t.stage = "чтение";
        return must(b.fs("read", { root: dir, path: "probe.txt" }), "чтение");
      }).then(function (r) {
        t.roundtrip = r.text === "привет\nмир\n" && !r.bin && !r.truncated ? "ok"
          : "bad:" + JSON.stringify({ text: String(r.text || "").slice(0, 24), bin: !!r.bin, trunc: !!r.truncated });
        // 3) мастер: сколько файлов обещает и действительно ли записались
        t.stage = "шаблон";
        var plan = rp.plan(Object.assign({}, rp.DEFAULTS, { name: "selftest-plugin" }));
        t.planFiles = plan.files.length;
        t.clean = plan.unresolved.length === 0 && !plan.files.some(function (f) { return /@@[A-Z_]+@@/.test(f.content); });
        t.paths = plan.files.map(function (f) { return f.path; });
        t.stage = "файлы";
        var chain = Promise.resolve();
        plan.files.forEach(function (f) {
          chain = chain.then(function () {
            return must(b.fs("write", { root: dir, path: sub + "/" + f.path, text: f.content }), "записал " + f.path);
          });
        });
        return chain.then(function () { return plan; });
      }).then(function () {
        t.written = t.planFiles;
        t.stage = "обратное чтение";
        return must(b.fs("read", { root: dir, path: sub + "/pom.xml" }), "pom");
      }).then(function (r) {
        t.pomChars = String(r.text || "").length;
        t.stage = "окно инструментов";
        return b.toolchain();
      }).then(function (tc) {
        t.tool = { mvn: !!tc.mvn, java: !!tc.java, javaHome: tc.javaHome || "" };
        if (!tc.mvn) { t.probe = "mvn нет в PATH — пропускаю"; return null; }
        t.stage = "mvn -v";
        var out = "", str0 = window.__RSTR || 0;
        return b.proc({ file: "mvn", args: ["-v"], root: dir }, function (m) { out += (m.data || "") + "\n"; })
          .then(function (r) {
            var m = /Apache Maven (\S+)/.exec(out || "");
            t.probe = { code: r.code, chars: out.length, jdk: m ? m[1] : "?", got: (window.__RSTR || 0) - str0 };
          });
      }).then(function () {
        if (!opt.build) return null;
        var tc0 = t.tool;
        if (!tc0 || !tc0.mvn) { t.build = "maven недоступен"; return null; }
        t.stage = "mvn package";
        var raw = "", str1 = window.__RSTR || 0;
        return b.proc({
          file: "mvn", args: ["-B", "-ntp"].concat(String(opt.goals || "clean package").split(" ")),
          root: dir + "/" + sub, timeoutMs: opt.ms || 420000,
        }, function (m) { raw += (m.data || "") + "\n"; }).then(function (r) {
          var res = rp.parseBuild(raw);
          var want = res.jar || "";
          return b.fs("list", { root: dir, path: sub + "/target" }).then(function (l) {
            var jars = ((l && l.entries) || []).filter(function (e) { return !e.dir && /\.jar$/i.test(e.name); });
            t.build = {
              code: r.code, status: res.status, problems: res.problems.length, jar: want,
              got: (window.__RSTR || 0) - str1,
              counts: res.counts, lines: raw.split("\n").length, hasJar: jars.length > 0,
              kinds: res.problems.map(function (x) { return x.file ? "file" : x.cause || x.kind || "other"; }).slice(0, 6),
            };
          });
        });
      }).then(function () {
        t.ms = Date.now() - t0;
        t.ok = t.listed >= 0 && t.roundtrip === "ok" && t.written > 0 && t.clean;
        t.stage = "готово";
        t.done = true;
      }, function (e) {
        t.err = String((e && e.message) || e);
        t.ms = Date.now() - t0;
        t.done = true;
      });
      return t;
    },
    // Тот же путь, но через функции кнопок: мастер -> дерево -> правка -> запись -> mvn.
    projectUiSelfTest: function (opt) {
      opt = opt || {};
      var t = {
        ok: false, done: false, stage: "старт", err: "", created: 0, files: 0, editor: false,
        dirty: false, saved: false, status: "", jar: "", lines: 0, problems: 0, logChars: 0, ms: 0,
      };
      window.__PJUI = t;
      var b = bridge(), rp = RP();
      if (!b || !rp) { t.err = "нет моста"; t.done = true; return t; }
      var dir = String(opt.dir || "").replace(/[\\/]+$/, "");
      if (!dir) { t.err = "не указана папка"; t.done = true; return t; }
      var opts = Object.assign({}, rp.DEFAULTS, { name: "ui-plugin" }, opt.opts || {});
      var t0 = Date.now();
      setShell("proj");
      function wait(what, tries) {
        return new Promise(function (res, rej) {
          var n = 0;
          (function tick() {
            var v = what();
            if (v) return res(v);
            if (++n > (tries || 600)) return rej(new Error("не дождался: " + t.stage));
            setTimeout(tick, 50);
          })();
        });
      }
      t.stage = "мастер";
      projCreate(dir, opts).then(function (res) {
        t.created = res.files;
        t.stage = "папка";
        projLoaded(dir, opts.name);
        return wait(function () { return P.files.length ? P.files : null; });
      }).then(function (files) {
        t.files = files.length;
        t.stage = "правка pom";
        return projOpenFile(files.indexOf("pom.xml") >= 0 ? "pom.xml" : files[0]);
      }).then(function () {
        var ta = document.querySelector(".editor textarea");
        t.editor = !!ta;
        if (!ta) throw new Error("редактор не показался");
        ta.value = P.text + "\n<!-- ruin-ui-selftest -->\n";
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        t.dirty = P.text !== P.base;
        if (!t.dirty) throw new Error("правка не попала в модель");
        t.stage = "запись";
        return projSave();
      }).then(function (saved) {
        t.saved = !!saved;
        if (!saved) throw new Error("файл не записался");
        if (!opt.build) return null;
        t.stage = "mvn package";
        return projBuild("clean package");
      }).then(function (r) {
        if (opt.build && !r) throw new Error("сборка не вернула результат");
        var lg = $("pjLog");
        t.status = P.status; t.jar = P.jar; t.lines = P.log.length; t.problems = P.problems.length;
        t.logChars = lg ? (lg.textContent || "").length : 0;
        t.ok = t.created > 0 && t.files > 0 && t.editor && t.saved && t.dirty
          && (!opt.build || (t.status === "ok" && t.lines > 10 && t.logChars > 40));
        t.ms = Date.now() - t0;
        t.done = true;
      }, function (e) {
        t.err = String((e && e.message) || e);
        t.ms = Date.now() - t0;
        t.done = true;
      });
      return t;
    },
    state: S,
  };

  /* ---------------------------------------------------------------- сигналы */

  var TABS_ORDER = ["src", "dis", "info", "str", "dep", "edit", "cmp"];
  var TAB_NAMES = { src: "исходник", dis: "байткод", info: "класс", str: "строки", dep: "связи", edit: "правки", cmp: "сравнение" };

  function folds(open, quiet) {
    Array.prototype.forEach.call(document.querySelectorAll("#tree .fold"), function (f) {
      f.classList.toggle("open", open);
      var t = f.querySelector(":scope > .node .tw");
      if (t) t.textContent = open ? "▾" : "▸";
    });
    var r = $("railTree");
    if (r) r.classList.toggle("on", !open && !!S.arc);
    if (!quiet) status(open ? "пакеты развернуты" : "пакеты свернуты");
  }

  // Одна точка переключения правки: скрытый чекбокс остаётся источником истины для старого кода.
  function toggleEdit(on) {
    S.edit = on === undefined ? !S.edit : !!on;
    var box = $("btnEdit");
    if (box) box.checked = S.edit;
    CFG.editDefault = S.edit;
    markChips(); show(); saveCfg();
    status(S.edit ? "режим правки включён — Ctrl+E выключает" : "режим правки выключен");
    return S.edit;
  }

  function revertAll() {
    var n = Object.keys(S.edits).length;
    if (!n) { status("правок нет"); return 0; }
    if (!confirm("Отменить все правки (" + n + ")? Они держатся только в памяти до сборки jar.")) return n;
    S.edits = Object.create(null);
    markChips(); updateSrcname(); show();
    status("отменено правок: " + n);
    return 0;
  }

  function boot() {
    loadCfg();
    qLoadCfg();
    S.edit = !!CFG.editDefault;
    $("ver").textContent = R.version;
    $("verChip").textContent = String(R.version).replace("-", " ");
    $("open").onclick = function () { $("file").click(); };
    $("file").onchange = function (ev) { loadFile(ev.target.files[0], false); ev.target.value = ""; };
    $("file2").onchange = function (ev) { loadFile(ev.target.files[0], true); ev.target.value = ""; };
    $("compare").onclick = function () { $("file2").click(); };
    $("exportJava").onclick = exportOne;
    $("exportZip").onclick = exportAll;
    $("btnJar").onclick = function () { buildJar(); };
    $("btnCheck").onclick = function () { checkFile(); };
    $("btnClose").onclick = function () { closeArchive(false); };
    $("btnSettings").onclick = function () { openSettings(); };
    if ($("btnHelp")) $("btnHelp").onclick = function () { goHelp(); };
    // Картинка своего курсора приходит через обычный <input type="file">: ни одной
    // новой нативной операции, поэтому код одинаков в браузере, WebView2 и Photino.
    if ($("curFile")) $("curFile").onchange = function (ev) {
      cursorSetPic(ev.target.files && ev.target.files[0]);
      ev.target.value = "";
    };
    $("btnTheme").onclick = function () { var r = window.RuinApp.cycleTheme(); status("тема: " + r.name); };
    $("btnHome").onclick = function () { status(goHomeScreen()); };
    $("railSearch").onclick = function () { if (!S.arc) { $("file").click(); return; } $("search").focus(); $("search").select(); };
    $("railTree").onclick = function () {
      var anyOpen = document.querySelector("#tree .fold.open");
      folds(!!anyOpen);
    };
    $("railEdit").onclick = function () { toggleEdit(); };
    $("btnRefreshTree").onclick = function () { buildTree(); status("дерево пересобрано"); };
    $("btnRevertAll").onclick = revertAll;
    $("btnBottom").onclick = function () {
      if (S.split) { setBottom(false); status("split свёрнут — только исходник"); return; }
      setBottom(!S.bottom, S.bottom ? null : (S.tab === "dis" ? S.drawer : null));
      status(S.split ? "split: байткод правой колонкой" : S.bottom ? "панель открыта — " + TAB_NAMES[S.tab] : "панель свернута");
    };
    $("codeMinus").onclick = function () { zoomCode(-1); };
    $("codePlus").onclick = function () { zoomCode(1); };
    $("uiMinus").onclick = function () { zoomUi(-1); };
    $("uiPlus").onclick = function () { zoomUi(1); };
    $("btnCollapse").onclick = function () { folds(false); };
    $("btnExpand").onclick = function () { folds(true); };
    $("search").oninput = function (ev) { S.filter = ev.target.value.trim(); buildTree(); };
    $("find").oninput = function (ev) { S.find = ev.target.value.trim(); show(); };
    $("sort").onchange = buildTree;
    $("optLines").onchange = function (ev) {
      S.opts.lines = ev.target.checked; S.cache = Object.create(null); markChips(); show();
    };
    $("optSynth").onchange = function (ev) { S.opts.synth = ev.target.checked; S.cache = Object.create(null); markChips(); show(); };
    $("btnEdit").onchange = function (ev) { toggleEdit(ev.target.checked); };
    Array.prototype.forEach.call(document.querySelectorAll(".tab"), function (t) {
      t.onclick = function () {
        if (t.dataset.t === "cmp" && !S.arc2) { setBottom(true, t.dataset.t); $("file2").click(); return; }
        setBottom(S.tab !== t.dataset.t || !(S.bottom || S.split), t.dataset.t);
        if (S.bottom || S.split) status(t.dataset.t === "dis" ? "split: байткод правой колонкой" : "панель: " + (TAB_NAMES[t.dataset.t] || t.dataset.t));
      };
    });
    [["vmSource", "src"], ["vmSplit", "dis"], ["vmCmp", "cmp"]].forEach(function (p) {
      var b = $(p[0]);
      if (b) b.onclick = function () {
        if (!S.arc) { $("file").click(); return; }
        setMode(p[1]);
      };
    });
    var drop = $("drop");
    ["dragenter", "dragover"].forEach(function (ev) {
      document.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add("hot"); document.body.classList.add("dragging"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      document.addEventListener(ev, function (e) {
        e.preventDefault();
        if (ev === "drop") { drop.classList.remove("hot"); document.body.classList.remove("dragging"); }
      });
    });
    document.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) (S.tab === "cmp" && S.arc ? loadFile(f, true) : loadFile(f, false));
    });
    // --- вкладка «Проект»: переключатель оболочки, мастер, папка и сборка
    if ($("smDe")) $("smDe").onclick = function () { setShell("de"); };
    if ($("smProj")) $("smProj").onclick = function () { setShell("proj"); };
    if ($("smGrad")) $("smGrad").onclick = function () { setShell("grad"); };
    if ($("smAudit")) $("smAudit").onclick = function () { setShell("audit"); };
    // Файлы для аудита читаем сами: чужой jar не должен подменять открытый архив.
    ["auditFile", "auditFile2", "qualityFile"].forEach(function (id) {
      var inp = $(id);
      if (!inp) return;
      inp.onchange = function () {
        var files = inp.files, f = files && files[0];
        // Для «Качества» выбор из нескольких jar — это сравнение: читаем по очереди,
        // каждый попадает в историю сессии, и ниже растёт таблица баллов.
        if (id === "qualityFile" && files && files.length > 1) {
          var many = Array.prototype.slice.call(files);
          inp.value = "";
          qualityFiles(many);
          return;
        }
        inp.value = "";
        if (!f) return;
        status("читаю " + f.name + " …");
        f.arrayBuffer().then(function (buf) {
          var u8 = new Uint8Array(buf);
          if (id === "qualityFile") { QU.file = f.name; qualityDo(u8, f.name); show(); return; }
          if (id === "auditFile") { AUD.file = f.name; auditDo(u8, f.name); show(); status("паспорт: " + f.name + " · " + auditLevel((AUD.rep || {}).verdict || "ok")); }
          else auditOther(u8, f.name);
        }).catch(function (e) { AUD.err = "файл не читается: " + ((e && e.message) || e); show(); });
      };
    });
    // Клик по имени класса в исходнике — переход к объявлению (делегирование: строки перерисуются).
    if ($("pane")) $("pane").addEventListener("click", function (e) {
      var a = e.target && e.target.closest ? e.target.closest("a.jd") : null;
      if (!a) return;
      e.preventDefault();
      auditJump(a.getAttribute("data-ref") || a.dataset.ref, "");
    });
    if ($("projNew")) $("projNew").onclick = function () { projWizard(); };
    if ($("projOpen")) $("projOpen").onclick = function () { projFolder(); };
    if ($("projBuild")) $("projBuild").onclick = function () { projBuild(); };
    if ($("pjRun")) $("pjRun").onclick = function () { projBuild(); };
    if ($("pjStop")) $("pjStop").onclick = function () { projStop(); };
    if ($("pjToggle")) $("pjToggle").onclick = function () { P.dockClosed = !P.dockClosed; projState(); };
    if ($("pjTabLog")) $("pjTabLog").onclick = function () { projTab("log"); };
    if ($("pjTabPrb")) $("pjTabPrb").onclick = function () { projTab("prb"); };
    document.addEventListener("keydown", function (e) {
      var k = (e.key || "").toLowerCase();
      if (window.RUIN && window.RUIN.isHost &&
        (e.key === "F12" || (e.ctrlKey && e.shiftKey && ["i", "j", "c"].indexOf(k) >= 0))) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Escape") {
        if (!$("overlay").hidden) closeSettings();
        else if (S.find) { $("find").value = ""; S.find = ""; show(); status("поиск сброшен"); }
        return;
      }
      if (e.key === "F1") { e.preventDefault(); goHelp(); return; }
      if ((e.ctrlKey || e.metaKey) && /^[1-7]$/.test(e.key)) {
        e.preventDefault();
        var t = TABS_ORDER[+e.key - 1];
        if (!S.arc) { status("сначала откройте архив — Ctrl+O", "warn"); return; }
        if (t === "src" || t === "dis" || t === "cmp") { setMode(t); return; }
        setBottom(true, t);
        status("панель: " + TAB_NAMES[t]);
        return;
      }
      if (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
        e.preventDefault();
        if (e.key === "ArrowDown") setBottom(false);
        else setBottom(true, S.tab === "dis" ? S.drawer : null);
        status(S.split ? "split: байткод правой колонкой" : S.bottom ? "панель открыта — " + TAB_NAMES[S.tab] : "панель свернута");
        return;
      }
      if (e.altKey && k === "p") { e.preventDefault(); setShell(S.shell === "proj" ? "de" : "proj"); }
      else if (e.altKey && k === "g") { e.preventDefault(); setShell(S.shell === "grad" ? "de" : "grad"); }
      else if (e.altKey && k === "a") { e.preventDefault(); setShell(S.shell === "audit" ? "de" : "audit"); }
      else if (e.altKey && k === "q") { e.preventDefault(); qualityHotkey(); }
      else if ((e.ctrlKey || e.metaKey) && k === "o") { e.preventDefault(); if (S.shell === "proj" && bridge()) { projFolder(); } else { $("file").click(); } }
      else if ((e.ctrlKey || e.metaKey) && e.shiftKey && k === "f") { e.preventDefault(); if (S.arc) { $("search").focus(); $("search").select(); } }
      else if ((e.ctrlKey || e.metaKey) && k === "f" && !e.shiftKey) { e.preventDefault(); $("find").focus(); $("find").select(); }
      else if ((e.ctrlKey || e.metaKey) && k === "w") { e.preventDefault(); if (S.sel) closeTab(S.sel.name); }
      else if ((e.ctrlKey || e.metaKey) && k === "s" && !isEditor(e.target)) { e.preventDefault(); if (S.shell === "proj") { projSave(); } else if (S.sel) exportOne(); }
      else if ((e.ctrlKey || e.metaKey) && k === "t") { e.preventDefault(); var r = window.RuinApp.cycleTheme(); status("тема: " + r.name); }
      else if ((e.ctrlKey || e.metaKey) && k === "e") { e.preventDefault(); toggleEdit(); }
      else if ((e.ctrlKey || e.metaKey) && k === "k") { e.preventDefault(); closeArchive(false); }
      else if ((e.ctrlKey || e.metaKey) && k === "b") { e.preventDefault(); if (S.shell === "proj") { projBuild(); } else if (S.arc) buildJar(); }
      else if ((e.ctrlKey || e.metaKey) && k === "h") { e.preventDefault(); status(goHomeScreen()); }
      else if ((e.ctrlKey || e.metaKey) && k === ",") { e.preventDefault(); openSettings(); }
    });
    window.addEventListener("error", function (e) {
      if (window.RUIN_ERRORS.length < 50) {
        window.RUIN_ERRORS.push((e.message || "ошибка") + " @" + (e.filename || "?") + ":" + e.lineno);
      }
      status("ошибка: " + e.message, "bad");
    });
    window.addEventListener("unhandledrejection", function (e) {
      if (window.RUIN_ERRORS.length < 50) {
        window.RUIN_ERRORS.push("promise: " + ((e.reason && e.reason.message) || e.reason || ""));
      }
    });
    // Картинка своего курсора из настроек дочитывается асинхронно: к первому applyTheme()
    // её ещё нет, поэтому cursorRestore() перекрашивает курсор сам, когда файл дойдёт.
    cursorRestore();
    applyTheme();
    if (location.protocol === "file:") $("dropinfo").textContent = "работает с диска, сервер не нужен";
    buildTree();
    show();
    markChips();
    // Обновления: слушаем прогресс оболочки, вешаем чип. Сначала читаем метку подмены
    // (если exe обновился в прошлый раз — сказать об этом и предложить откат), потом
    // тихая проверка: окно должно открыться первым, поэтому с задержкой.
    updWatch();
    var chip = $("updChip");
    if (chip) chip.onclick = function () { updDialog(); };
    updPaint();
    if (updBridge()) {
      updPending();
      if (CFG.autoUpdate) setTimeout(function () { updCheck(false); }, 3500);
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})(typeof globalThis !== "undefined" ? globalThis : this);
