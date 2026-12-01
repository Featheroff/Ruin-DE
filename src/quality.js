/*
 * Ruin DE — «Разбор плагина на качество».
 *
 * Чем это НЕ является. Аудит (src/audit.js) отвечает на вопрос «этот jar опасен?». Здесь
 * другой вопрос: «как плагин сделан и что в нём мешает жить» — для своего jar перед
 * релизом и для чужого, который собираешься ставить.
 *
 * Метод тот же, что во всём Ruin DE: только статика, только локально, ноль зависимостей.
 * Читается .class (пул констант, байткод методов, таблица обработчиков исключений) и
 * ресурсы (plugin.yml, config.yml, messages). Ничего не исполняется.
 *
 * Что по байткоду честно НЕ судится, и правила ниже это не меряют:
 *   — форматирование, имена локальных переменных и комментарии: декомпилятор их теряет;
 *   — вызывается ли код на самом деле: байткод доказывает наличие вызова, а не путь до него;
 *   — поведение в рантайме: тормозит ли задача, течёт ли память.
 * Поэтому вывод — находки с доказательством («класс, метод, на что ссылается»), а не
 * «оценка автора».
 *
 * Формы имён в движке, чтобы не путаться: ссылки пула (ref()) идут с СЛЭШАМИ
 * («java/lang/Runtime»), а superName/interfaces/catchType/аннотации/типы полей — с ТОЧКАМИ
 * («java.lang.Runtime»). Правила опираются именно на это.
 *
 * UMD — как остальные модули: в браузере window.RuinQuality, в Node require().
 */
(function (root, factory) {
  var api = factory(function () { return root.RuinDE; });
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinQuality = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (engine) {
  "use strict";

  function R() {
    var e = engine && engine();
    if (!e && typeof globalThis !== "undefined") e = globalThis.RuinDE;
    if (!e) throw new Error("RuinQuality: не загружен движок RuinDE");
    return e;
  }

  /* ------------------------------------------------------------------ категории */

  var CATS = [
    // short — подпись оси на радаре экрана: длинные названия туда не влезают.
    { id: "yml", title: "plugin.yml", short: "yml", note: "что сервер знает о плагине до запуска кода" },
    { id: "cfg", title: "конфиг и тексты", short: "конфиг", note: "config.yml, ключи, зашитые строки" },
    { id: "shape", title: "форма кода", short: "форма", note: "размеры классов, видимость, пакеты" },
    { id: "err", title: "ошибки и лог", short: "ошибки", note: "что происходит, когда что-то сломалось" },
    { id: "thread", title: "потоки", short: "потоки", note: "главный поток, задачи, блокировки" },
    { id: "perf", title: "производительность", short: "ресурсы", note: "что дорого вызывается часто" },
    { id: "compat", title: "совместимость", short: "версии", note: "api-version, внутренние классы сервера, Paper-only" },
    { id: "deps", title: "зависимости", short: "зависим.", note: "чужие классы, relocation, вес библиотек" },
    { id: "pack", title: "сборка и ресурсы", short: "сборка", note: "что лишнее лежит внутри jar" },
  ];

  /**
   * Профили разбора. Один и тот же архив, но разный аппетит строгости:
   * «обычный» судит по весам правил, «строгий» умножает снятие и поднимает потолок
   * категории, «только критическое» вообще не считает справки уровня info — балл
   * тогда отвечает на вопрос «есть ли что чинить», а не «насколько всё аккуратно».
   */
  var PROFILES = [
    {
      id: "normal", title: "обычный", note: "как в релизе: справки снимают по чуть-чуть",
      mult: 1, catCap: 45, badStep: 0.6, badCap: 20, levels: { bad: 1, warn: 1, info: 1 },
    },
    {
      id: "strict", title: "строгий", note: "мелкие придирки считаются всерьёз, потолок категории выше",
      mult: 1.5, catCap: 60, badStep: 0.9, badCap: 30, levels: { bad: 1, warn: 1, info: 1 },
    },
    {
      id: "critical", title: "только критическое", note: "справки не влияют на балл — вопрос «что сломается»",
      mult: 1, catCap: 30, badStep: 1, badCap: 34, levels: { bad: 1, warn: 1, info: 0 },
    },
  ];
  var PROFILE_BY_ID = {};
  PROFILES.forEach(function (p) { PROFILE_BY_ID[p.id] = p; });

  var LIMITS = [
    "Форматирование, имена локальных переменных и комментарии по байткоду не судятся — их декомпилятор теряет.",
    "Находка означает «в коде есть такой вызов», а не «он выполняется на каждом тике»: путь до кода надо смотреть руками.",
    "Ничего не исполняется: плагин не запускается, конфиг не читается сервером, потому что проверки не зависят от окружения.",
    "Лямбды и синтетические методы компилятор подписывает сам — часть находок про «поток» требует одной ручной проверки.",
    "Профиль меняет балл, но не находки: список «что нашли» при «строгом» и «обычном» одинаков, разными бывают снятие и итог.",
  ];

  /* ------------------------------------------------------------------ справочное */

  var KNOWN_YML = keyset(["name", "version", "main", "api-version", "author", "authors", "website",
    "description", "depend", "softdepend", "load", "loadbefore", "commands", "permissions", "libraries", "prefix",
    "bootstrap", "folia-supported", "provides"]);

  var CONFIG_GETTER = keyset(["getString", "getInt", "getDouble", "getBoolean", "getStringList",
    "getIntegerList", "getLong", "getConfigurationSection", "get"]);

  // Путь внутри jar, по которому видно: это завёрнутая зависимость, а не код автора.
  var SHADED_SEG = /(^|\/)(libs?|shaded|repackaged|dependencies|third[-_]?party|bundled)\//i;

  // блокирующие операции: диск, сеть, база
  var BLOCKING = [
    ["java/net/URL", "openStream"], ["java/net/URL", "openConnection"], ["java/net/http/HttpClient", "send"],
    ["java/nio/file/Files", "readAllBytes"], ["java/nio/file/Files", "readString"], ["java/nio/file/Files", "write"],
    ["java/nio/file/Files", "copy"], ["java/nio/file/Files", "newInputStream"], ["java/io/FileInputStream", "<init>"],
    ["java/io/FileOutputStream", "<init>"], ["java/io/RandomAccessFile", "<init>"],
    ["java/sql/DriverManager", "getConnection"], ["java/net/http/HttpClient", "sendAsync"],
  ];

  var REFLECT = [
    ["java/lang/Class", "forName"], ["java/lang/Class", "getMethod"], ["java/lang/Class", "getDeclaredMethod"],
    ["java/lang/Class", "getDeclaredField"], ["java/lang/Class", "getField"], ["java/lang/Class", "getDeclaredConstructor"],
  ];

  var POOL_OPS = /^(invokevirtual|invokespecial|invokestatic|invokeinterface|invokedynamic|ldc|ldc_w|ldc2_w|getfield|putfield|getstatic|putstatic|new|anewarray|checkcast|instanceof|multianewarray)$/;

  function keyset(a) { var o = {}; a.forEach(function (k) { o[k] = 1; }); return o; }
  function dotted(n) { return String(n == null ? "" : n).replace(/\//g, "."); }
  /** Короткое имя класса из любой формы («java/lang/Thread» и «java.lang.Thread» → «Thread»). */
  function short(n) {
    var s = String(n == null ? "" : n), i = Math.max(s.lastIndexOf("/"), s.lastIndexOf("."));
    return i < 0 ? s : s.slice(i + 1);
  }
  function isBukkit(owner) { return /^(org|net|com)\/(bukkit|papermc|spigotmc|destroystokyo|paper)\//.test(String(owner || "")); }
  /** Классы автора плагина: правила про код не судят зашитые библиотеки. */
  function own(m) { return m.ownClasses || m.classes || []; }
  function uniq(a) { var s = {}, out = []; a.forEach(function (x) { if (x && !s[x]) { s[x] = 1; out.push(x); } }); return out; }
  function has(list, owner, name) {
    for (var i = 0; i < list.length; i++) if (list[i].o === owner && (!name || list[i].n === name)) return true;
    return false;
  }
  function anyOwner(list, owner, name) { return has(list, owner, name); }
  function firstKeys(obj) {
    var k = Object.keys(obj);
    return k.slice(0, 4).join(", ") + (k.length > 4 ? ", …" : "");
  }
  /** Есть ли в наборе ключей хотя бы один с таким префиксом (для «сегмент известен»). */
  function hasPrefix(obj, p) {
    var ks = Object.keys(obj);
    for (var i = 0; i < ks.length; i++) if (ks[i].indexOf(p) === 0) return true;
    return false;
  }

  var CYR = /[А-Яа-яЁё]/;
  var COLORCODE = /(?:&[0-9a-fk-orA-FK-OR]|§[0-9a-fk-orA-FK-OR])/;
  var TODORE = /\b(TODO|FIXME|XXX|HACK)\b/;
  var KEYISH = /^[\w][\w.\-]{0,80}$/;

  /**
   * Минимальная Java под api-version. Версия Minecraft пишется «1.20.5», то есть первое
   * число — всегда 1, а значима вторая (feature) и третья: 1.16 и раньше — Java 8,
   * 1.17 — 16, 1.18…1.20.4 — 17, с 1.20.5 — 21. Источник — релизные требования Bukkit/Paper.
   */
  function minJavaForApi(api) {
    var nums = String(api == null ? "" : api).replace(/^['"]+/, "").split(/[.\- ]+/)
      .map(function (x) { return parseInt(x, 10); }).filter(function (x) { return !isNaN(x); });
    if (!nums.length) return null;
    var feat = nums[0] === 1 ? (nums.length > 1 ? nums[1] : 0) : nums[0];
    var sub = nums[0] === 1 ? (nums[2] || 0) : (nums[1] || 0);
    if (!feat) return null;
    if (feat < 17) return 8;
    if (feat === 17) return 16;
    if (feat < 20) return 17;
    if (feat === 20) return sub >= 5 ? 21 : 17;
    return 21;
  }

  /* -------------------------------------------------------------------- правила */
  /* weight — сколько баллов снимает одна находка, cap — потолок снятия по правилу
     целиком (иначе десять однотипных строк уронят балл в ноль).
     run(m, add) обходит модель; add(id, где, что, почему_это_плохо). */

  var RULES = [

    /* ---------------- plugin.yml ---------------- */

    {
      id: "yml.missing", cat: "yml", level: "bad", weight: 10, cap: 10,
      title: "В архиве нет plugin.yml",
      why: "Bukkit не считает такой jar плагином: в plugins/ он просто не появится в списке",
      fix: "либо это библиотека (тогда не кладите её в plugins/), либо ресурс потерялся при сборке — проверьте <resources> и filtering в pom",
      run: function (m, add) {
        if (m.plugin || m.bungee || m.velocity) return;
        add("yml.missing", "plugin.yml", "файл отсутствует", "записей в архиве: " + m.entries);
      },
    },
    {
      id: "yml.main-absent", cat: "yml", level: "bad", weight: 12, cap: 12,
      title: "main указывает на класс, которого нет в jar",
      why: "загрузка кончится ClassNotFoundException на старте сервера",
      fix: "поправьте main в plugin.yml или верните класс в сборку; частая причина — переезд в другой пакет",
      run: function (m, add) {
        var main = m.plugin && m.plugin.main;
        if (!main || m.classNames[main]) return;
        add("yml.main-absent", "plugin.yml", "main: " + main, "класса с таким именем в архиве нет");
      },
    },
    {
      id: "yml.main-not-plugin", cat: "yml", level: "bad", weight: 8, cap: 8,
      title: "main-класс не является плагином",
      why: "сервер зовёт onEnable/onDisable у JavaPlugin — у чужого класса их нет, и плагин не поднимется",
      fix: "наследуйте JavaPlugin (для Bungee/Velocity — свой базовый класс) либо укажите в main правильный класс",
      run: function (m, add) {
        var main = m.plugin && m.plugin.main, c = m.classNames[main] && m.byName[main];
        if (!main || !c || c.isPlugin || c.implementsPlugin) return;
        add("yml.main-not-plugin", c.at, c.name, "наследует " + (c.superName || "Object") + ", интерфейса Plugin нет");
      },
    },
    {
      id: "yml.api-version", cat: "yml", level: "warn", weight: 4, cap: 4,
      title: "Нет api-version",
      why: "сервер считает плагин легаси, пишет предупреждение в консоль, а на свежих ядрах такие могут не пустить",
      fix: "api-version: '1.20' — та версия, на которой реально тестировали",
      run: function (m, add) {
        if (!m.plugin || m.bungee || m.velocity) return;
        if (apiOf(m.plugin)) return;
        add("yml.api-version", "plugin.yml", "api-version отсутствует", "name: " + (m.plugin.name || "?"));
      },
    },
    {
      id: "yml.placeholder", cat: "yml", level: "warn", weight: 5, cap: 5,
      title: "В plugin.yml не подставились переменные сборки",
      why: "значение вида ${project.version} сервер прочитает как есть — имя и версия будут битыми",
      fix: "включите filtering для plugin.yml в maven-resources-plugin (или подстановку плагином)",
      run: function (m, add) {
        if (!m.plugin) return;
        ["name", "version", "main", "description"].forEach(function (k) {
          var v = String(m.plugin[k] == null ? "" : m.plugin[k]);
          if (/\$\{[^}]+\}/.test(v)) add("yml.placeholder", "plugin.yml", k + ": " + v, "maven-переменная осталась как текст");
        });
      },
    },
    {
      id: "yml.command-permission", cat: "yml", level: "warn", weight: 3, cap: 9,
      title: "У команды нет permission",
      why: "команда доступна всем, кто знает её название; фильтровать придётся внутри onCommand",
      fix: "permission: имя.команда и permission-message с текстом отказа",
      run: function (m, add) {
        eachCommand(m, function (name, def) { if (!def.permission) add("yml.command-permission", "plugin.yml", "commands." + name, "описание есть, права нет"); });
      },
    },
    {
      id: "yml.command-description", cat: "yml", level: "info", weight: 1.5, cap: 6,
      title: "У команды нет description",
      why: "в /help и в подсказке команда пустая — игрок не понимает, зачем она",
      fix: "description + usage с примером аргументов",
      run: function (m, add) {
        eachCommand(m, function (name, def) { if (!def.description) add("yml.command-description", "plugin.yml", "commands." + name, "без описания"); });
      },
    },
    {
      id: "yml.unknown-keys", cat: "yml", level: "warn", weight: 3, cap: 8,
      title: "Неизвестный ключ в plugin.yml",
      why: "сервер молча игнорирует то, чего не знает: опечатка в «permissions» или «aliases» не ругается, а просто не работает",
      fix: "сверьтесь со списком Bukkit: name, version, main, api-version, author(s), website, description, depend, softdepend, load, commands, permissions, libraries, prefix, bootstrap, folia-supported, provides",
      run: function (m, add) {
        if (!m.plugin) return;
        Object.keys(m.plugin).forEach(function (k) {
          if (!KNOWN_YML[k]) add("yml.unknown-keys", "plugin.yml", k + ":", "в спецификации Bukkit такого ключа верхнего уровня нет");
        });
      },
    },
    {
      id: "yml.getcommand", cat: "yml", level: "bad", weight: 6, cap: 12,
      title: "Код берёт команду, которой нет в plugin.yml",
      why: "getCommand(\"x\") вернёт null, и на onEnable будет NullPointerException — плагин встанет в заглушку",
      fix: "добавьте команду в plugin.yml или уберите обращение; чаще всего её переименовали в yml и забыли про код",
      run: function (m, add) {
        var cmds = m.plugin && m.plugin.commands;
        if (!cmds || typeof cmds !== "object") return;
        Object.keys(m.commandKeys).forEach(function (k) {
          if (m.commandNames[k.toLowerCase()]) return;
          var u = m.commandKeys[k];
          add("yml.getcommand", u.at, "getCommand(\"" + k + "\")", "в plugin.yml только " + Object.keys(cmds).join(", "));
        });
      },
    },
    {
      id: "yml.permission-description", cat: "yml", level: "info", weight: 1, cap: 5,
      title: "У права нет description",
      why: "в редакторе прав (LuckPerms) пункт пустой — админ не понимает, за что он отвечает, и выдаёт наугад",
      fix: "description: что именно разрешает это право",
      run: function (m, add) {
        var perms = m.plugin && m.plugin.permissions;
        if (!perms || typeof perms !== "object") return;
        Object.keys(perms).forEach(function (p) {
          var d = perms[p];
          if (d && typeof d === "object" && !d.description) add("yml.permission-description", "plugin.yml", "permissions." + p, "без описания");
        });
      },
    },
    {
      id: "yml.depend", cat: "yml", level: "info", weight: 1, cap: 2,
      title: "Жёсткая зависимость через depend",
      why: "без этого плагина ваш не загрузится вовсе — даже когда умеет работать и без него",
      fix: "перенесите в softdepend и проверяйте getPlugin(...) на null",
      run: function (m, add) {
        var d = m.plugin && m.plugin.depend;
        if (!d) return;
        add("yml.depend", "plugin.yml", "depend: " + (Array.isArray(d) ? d.join(", ") : d), "загрузка без него невозможна");
      },
    },
    {
      id: "yml.libraries", cat: "yml", level: "info", weight: 1.5, cap: 3,
      title: "plugin.yml тянет библиотеки из репозитория",
      why: "на старте сервера работает сетевой загрузчик Maven: без интернета или за прокси плагин не поднимется, и старт затянется",
      fix: "зашейте зависимости (maven-shade-plugin) с relocation или кладите jar в lib/ рядом",
      run: function (m, add) {
        var l = m.plugin && m.plugin.libraries;
        if (!l) return;
        var arr = Array.isArray(l) ? l : [l];
        add("yml.libraries", "plugin.yml", "libraries: " + arr.slice(0, 3).join(", "), arr.length + " артифакт(ов) грузятся сетью");
      },
    },
    {
      id: "yml.load-startup", cat: "yml", level: "info", weight: 1, cap: 1,
      title: "load: STARTUP",
      why: "плагин грузится до загрузки миров: обращение к миру вернёт null, и часть логики молча не сработает",
      fix: "уберите load, если вам не нужен хук строго до мира; остальное делайте в onEnable",
      run: function (m, add) {
        if (m.plugin && String(m.plugin.load || "").toUpperCase() === "STARTUP") add("yml.load-startup", "plugin.yml", "load: STARTUP", "миры ещё не загружены");
      },
    },
    {
      id: "yml.folia", cat: "yml", level: "info", weight: 1, cap: 1,
      title: "Нет folia-supported",
      why: "на Folia плагин без этого флага не запустят: сервер считает его несовместимым с region-потоками",
      fix: "если целитесь только в Paper — знайте про ограничение; иначе ставьте folia-supported и переходите на region-планировщик",
      run: function (m, add) {
        if (!m.plugin || m.bungee || m.velocity || !m.usesScheduler) return;
        if (m.plugin["folia-supported"] != null) return;
        add("yml.folia", "plugin.yml", "folia-supported не указан", "в коде есть планировщик Bukkit");
      },
    },
    {
      id: "yml.class-version", cat: "yml", level: "info", weight: 2, cap: 2,
      title: "Байткод новее, чем ожидает api-version",
      why: "это не гарантия падения: 1.16.5, запущенный на Java 17, такие классы примет. Не запустится только там, где ядро действительно живёт на старой Java (1.16.5 на Java 8). Проверьте, какую Java реально ставят игроки",
      fix: "соберите под release той Java, которую требует api-version (<release> в maven-compiler-plugin), или поднимите api-version и напишите про это в описании",
      run: function (m, add) {
        var api = m.plugin && apiOf(m.plugin);
        if (!api) return;
        var need = minJavaForApi(api);
        if (need == null || m.maxJava == null || m.maxJava <= need) return;
        add("yml.class-version", m.maxJavaAt || "классы", "bytecode Java " + m.maxJava, "api-version '" + api + "' — это Java " + need);
      },
    },

    /* ---------------- конфиг и тексты ---------------- */

    {
      id: "cfg.no-config-file", cat: "cfg", level: "warn", weight: 4, cap: 4,
      title: "Код читает getConfig(), а config.yml в jar нет",
      why: "сервер отдаст пустой конфиг: все getString(...) вернут null вместо ожидаемых значений",
      fix: "положите config.yml в ресурсы и вызовите saveDefaultConfig() в onEnable",
      run: function (m, add) {
        if (!m.usesGetConfig || m.hasConfigFile) return;
        add("cfg.no-config-file", m.getConfigAt || "код", "getConfig() вызывается", "config.yml в архиве отсутствует");
      },
    },
    {
      id: "cfg.key-missing", cat: "cfg", level: "warn", weight: 3, cap: 10,
      title: "Ключ из кода отсутствует в config.yml",
      why: "значение придёт null (или дефолт из кода), а настройка перестанет работать — сервер при этом молчит, и такой баг ищут неделю",
      fix: "добавьте ключ в config.yml или поправьте его имя: точки в ключе должны совпадать с вложенностью файла",
      run: function (m, add) {
        if (!m.hasConfigFile || !Object.keys(m.configKeys).length) return;
        Object.keys(m.usedKeys).forEach(function (k) {
          if (m.configKeys[k]) return;
          // Правило срабатывает только когда верхний сегмент ключа в config.yml есть, а
          // полный путь — нет: это настоящий признак опечатки. Ключи из других yaml
          // (сцены, данные) дают неизвестный верхний сегмент и мимо правила.
          var top = String(k).split(".")[0];
          if (!m.configKeys[top] && !hasPrefix(m.configKeys, top + ".")) return;
          var u = m.usedKeys[k];
          add("cfg.key-missing", u.at, "\"" + k + "\"", "в config.yml: " + firstKeys(m.configKeys));
        });
      },
    },
    {
      id: "cfg.messages-hardcoded", cat: "cfg", level: "warn", weight: 2, cap: 8,
      title: "Текст сообщений зашит в классы",
      why: "правка формулировки или перевод требуют перекомпиляции; у игрока нет способа поменять текст",
      fix: "вынесите строки в messages.yml (ru/en) и читайте через конфигурацию, как в ваших остальных плагинах",
      run: function (m, add) {
        if (!m.cyrCount || m.hasLangFile) return;
        add("cfg.messages-hardcoded", m.cyrAt || "классы", m.cyrCount + " строка(и) с кириллицей", "файла сообщений в архиве нет");
      },
    },
    {
      id: "cfg.lang-file-unused", cat: "cfg", level: "info", weight: 1, cap: 3,
      title: "Языковой файл есть, но строки всё равно в классах",
      why: "файл получился декоративным: игрок правит messages.yml, а изменения не видно",
      fix: "читайте messages.yml при загрузке и уберите дублирующие строки из кода",
      run: function (m, add) {
        if (!m.hasLangFile || m.cyrCount < 3) return;
        add("cfg.lang-file-unused", m.langAt || "messages.yml", "в архиве " + m.langAt, "а в классах " + m.cyrCount + " кириллических строк");
      },
    },
    {
      id: "cfg.legacy-color", cat: "cfg", level: "info", weight: 1.5, cap: 6,
      title: "Цвета легаси-кодами (&a или §a)",
      why: "такой текст нельзя отдать MiniMessage без конвертера, и &#RRGGBB через него не сделать",
      fix: "переведите строки на MiniMessage; градиенты — вкладка «Градиент» (Alt+G)",
      run: function (m, add) {
        if (!m.colorCodes) return;
        add("cfg.legacy-color", m.colorAt || "классы", m.colorCodes + " строка(и) с &- или §-кодами", "");
      },
    },
    {
      id: "cfg.no-default", cat: "cfg", level: "warn", weight: 2, cap: 6,
      title: "Чтение ключа без значения по умолчанию",
      why: "если ключ пропадёт из config.yml, метод вернёт null, а не разумный текст, и это вылезет NPE в самый неудобный момент",
      fix: "getString(\"key\", \"дефолт\") — второй аргумент, либо явная проверка на null",
      run: function (m, add) {
        (m.noDefaultKeys || []).slice(0, 6).forEach(function (u) {
          add("cfg.no-default", u.at, u.call, "вернёт null, если ключа нет в config.yml");
        });
      },
    },

    /* ---------------- форма кода ---------------- */

    {
      id: "shape.god-class", cat: "shape", level: "warn", weight: 4, cap: 8,
      title: "Класс-монстр",
      why: "в одном файле сходятся слушатели, команды, хранилище и тексты — править такое без риска не получается",
      fix: "разнесите по пакетам: listeners, commands, storage, service. Ориентир — меньше двадцати значимых методов на класс",
      run: function (m, add) {
        own(m).forEach(function (c) {
          // getter/setter сам по себе не монструозность: считаем методы с телом,
          // в котором есть что читать (больше ~30 инструкций).
          var big = c.methods.filter(function (mm) { return mm.insN > 30; }).length;
          if (big < 18 && c.codeTotal < 40000) return;
          add("shape.god-class", c.at, c.name, big + " значимых методов из " + c.methods.length + ", " + Math.round(c.codeTotal / 1024) + " КБ байткода");
        });
      },
    },
    {
      id: "shape.long-method", cat: "shape", level: "warn", weight: 3, cap: 9,
      title: "Очень длинный метод",
      why: "метод на сотни инструкций не читается целиком и ломается на любой правке",
      fix: "вырежьте куски в приватные методы с говорящими именами; если это обработчик события — разбейте по шагам",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (mm.insN < 700 || mm.name === "<clinit>") return;
            add("shape.long-method", c.at, c.name + "." + mm.name + "(…)", mm.insN + " инструкций");
          });
        });
      },
    },
    {
      id: "shape.default-package", cat: "shape", level: "warn", weight: 3, cap: 3,
      title: "Классы в пакете по умолчанию",
      why: "из другого пакета на них нельзя сослаться, а при совпадении имени с чужим плагином разбираться будет сервер",
      fix: "com.автор.плагин и подпакеты; main в plugin.yml поправьте следом",
      run: function (m, add) {
        var bad = m.classes.filter(function (c) { return !c.pkg && !c.isInner; });
        if (!bad.length) return;
        add("shape.default-package", bad[0].at, bad.length + " класс(ов) без пакета", bad.slice(0, 3).map(function (c) { return c.simple; }).join(", "));
      },
    },
    {
      id: "shape.static-mutable", cat: "shape", level: "warn", weight: 3, cap: 9,
      title: "static изменяемое поле",
      why: "такое состояние переживает выгрузку плагина: после /reload в памяти остаётся прошлый кэш и список игроков",
      fix: "храните состояние в экземпляре плагина и чистите в onDisable; static — только для final-констант",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.fields.forEach(function (f) {
            if (!f.static || f.final || !f.mutable) return;
            add("shape.static-mutable", c.at, c.name + "." + f.name, "static " + f.type + ", не final");
          });
        });
      },
    },
    {
      id: "shape.public-fields", cat: "shape", level: "info", weight: 1.5, cap: 6,
      title: "Открытое поле вместо геттера",
      why: "писать в такое может любой плагин, и источник изменения не найти",
      fix: "сделайте поле private и отдавайте через метод (коллекции — копией)",
      run: function (m, add) {
        var n = 0;
        own(m).forEach(function (c) {
          if (n >= 8) return;
          c.fields.forEach(function (f) {
            if (!f.public || f.static || c.isInterface || f.synthetic) return;
            if (n++ < 8) add("shape.public-fields", c.at, c.name + "." + f.name, f.type);
          });
        });
      },
    },
    {
      id: "shape.orphan-classes", cat: "shape", level: "warn", weight: 2, cap: 6,
      title: "Чужие пакеты лежат рядом со своими",
      why: "неперемещённая библиотека внутри jar конфликтует с той же библиотекой другого плагина — ломается, когда обновляется сосед",
      fix: "relocation в maven-shade-plugin (com.ваш.плагин.libs.*) или отдельные jar в lib/",
      run: function (m, add) {
        if (!m.orphans.length) return;
        add("shape.orphan-classes", m.orphans[0].at, m.orphans.length + " класс(ов) вне пакета " + m.own,
          m.orphans.slice(0, 3).map(function (o) { return o.pkg || o.simple; }).join(", "));
      },
    },
    {
      id: "shape.dead-classes", cat: "shape", level: "info", weight: 1.5, cap: 6,
      title: "Класс ниоткуда не вызывается",
      why: "мёртвый код раздувает jar и сбивает с толку при поиске: его читают и правят, а он не работает",
      fix: "удалите вместе с неиспользуемыми методами; если это точка входа — проверьте main и registerEvents",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (c.entry || c.referenced || c.isPlugin || c.implementsPlugin || c.isListener || c.isInner || c.isInterface) return;
          add("shape.dead-classes", c.at, c.name, "в пулах остальных классов имени нет");
        });
      },
    },
    {
      id: "shape.deprecated-used", cat: "shape", level: "info", weight: 1, cap: 4,
      title: "Свой @Deprecated метод по-прежнему вызывается",
      why: "пометка «устарело» ничего не значит, пока сам плагин ходит в старый метод",
      fix: "переведите вызовы на новый метод и удалите старый, когда внешние плагины перестанут его звать",
      run: function (m, add) {
        Object.keys(m.deprecatedUsed).slice(0, 6).forEach(function (k) {
          var u = m.deprecatedUsed[k];
          add("shape.deprecated-used", u.at, u.where + " → " + k, "помечен @Deprecated");
        });
      },
    },
    {
      id: "shape.todo", cat: "shape", level: "info", weight: 1, cap: 6,
      title: "В строках остались TODO / FIXME",
      why: "такая пометка в релизе означает, что функция доделана наполовину",
      fix: "заведите задачу в трекере и уберите метку — или честно не включайте функцию в сборку",
      run: function (m, add) {
        m.todo.slice(0, 6).forEach(function (t) { add("shape.todo", t.at, t.text, "всего таких " + m.todo.length); });
      },
    },
    {
      id: "shape.inner-heavy", cat: "shape", level: "info", weight: 1.5, cap: 4,
      title: "Много вложенных классов в одном",
      why: "каждый внутренний класс держит ссылку на внешний экземпляр и добавляет свой .class — так удобно получить утечку",
      fix: "вынесите в отдельные классы пакета, где нет зависимости от всего родителя",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (c.innerOf !== m.own || c.innerCount < 12) return;
          add("shape.inner-heavy", c.at, c.name, c.innerCount + " вложенных классов");
        });
      },
    },

    /* ---------------- ошибки и лог ---------------- */

    {
      id: "err.empty-catch", cat: "err", level: "bad", weight: 4, cap: 12,
      title: "Пустой catch",
      why: "в теле обработчика нет ни одного вызова и ни одного броска: исключение исчезает молча, и в логе не остаётся следа",
      fix: "хотя бы getLogger().warning(\"что делали: \" + e.getMessage()), либо бросайте дальше. Тишина оправдана, только когда она — часть контракта (тогда напишите об этом комментарием)",
      run: function (m, add) {
        eachCatch(m, function (c, mm, h) {
          if (!h.empty || benignCatch(h)) return;
          add("err.empty-catch", c.at, c.name + "." + mm.name + " → catch " + short(h.type), "в теле обработчика нет ни одного вызова");
        });
      },
    },
    {
      id: "err.silent-catch", cat: "err", level: "warn", weight: 1.5, cap: 6,
      title: "catch, который ничего не сообщает об ошибке",
      why: "обработчик что-то делает, но ни логгера, ни printStackTrace, ни броска: плагин переживает сбой, а узнать о нём нельзя",
      fix: "добавьте getLogger().warning(...) с конкретикой — что не получилось и на чём",
      run: function (m, add) {
        eachCatch(m, function (c, mm, h) {
          if (h.empty || h.returns || !h.silent || benignCatch(h)) return;
          add("err.silent-catch", c.at, c.name + "." + mm.name + " → catch " + short(h.type), "вызовы есть, лога и броска нет");
        });
      },
    },
    {
      id: "err.fallback-catch", cat: "err", level: "info", weight: 0.5, cap: 4,
      title: "catch молча возвращает запасное значение",
      why: "так чинят parsing-хелперы («не распарсилось — берём fallback»), и обычно это правильно; но сбой не виден ни в логе, ни в значении по умолчанию, и отличить «файл битый» от «в файле другой формат» потом невозможно",
      fix: "оставьте возврат, но добавьте одно getLogger().fine(...) — чтобы при разборе бага можно было сказать, какая ветка сработала",
      run: function (m, add) {
        eachCatch(m, function (c, mm, h) {
          if (!h.returns || benignCatch(h)) return;
          add("err.fallback-catch", c.at, c.name + "." + mm.name + " → catch " + short(h.type), "в теле только загрузка локальной и return");
        });
      },
    },
    {
      id: "err.broad-catch", cat: "err", level: "warn", weight: 1.5, cap: 8,
      title: "catch по Exception или Throwable",
      why: "под такую ловушку попадает и NullPointerException, и OutOfMemory: чинить будете не то, что сломалось",
      fix: "ловите конкретное исключение операции — IOException, SQLException, InvalidConfigurationException",
      run: function (m, add) {
        eachCatch(m, function (c, mm, h) {
          if (!catchIs(h, "java.lang.Exception") && !catchIs(h, "java.lang.Throwable")) return;
          add("err.broad-catch", c.at, c.name + "." + mm.name + " → catch " + h.type, "");
        });
      },
    },
    {
      id: "err.print-stack", cat: "err", level: "warn", weight: 2, cap: 8,
      title: "printStackTrace вместо логгера плагина",
      why: "стек уходит в stdout без префикса плагина: в логе сервера его не найти и в баг-репорт не собрать",
      fix: "getLogger().log(Level.WARNING, \"что делали\", e)",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!anyOwner(mm.refs, "java/lang/Throwable", "printStackTrace")) return;
            add("err.print-stack", c.at, c.name + "." + mm.name, "Throwable.printStackTrace()");
          });
        });
      },
    },
    {
      id: "err.sysout", cat: "err", level: "warn", weight: 2, cap: 8,
      title: "System.out / System.err вместо логгера",
      why: "такие строки не попадают в лог-файл и теряются в консоли панели хостинга",
      fix: "getLogger().info/warning — или сообщение игроку, если это для него",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.sysout) return;
            add("err.sysout", c.at, c.name + "." + mm.name, mm.sysout + " обращение(ий) к System.out/err");
          });
        });
      },
    },
    {
      id: "err.catch-npe", cat: "err", level: "warn", weight: 3, cap: 3,
      title: "Пойманный NullPointerException",
      why: "это способ сказать «я не знаю, где тут бывает null»: настоящий баг остаётся, а след исчезает",
      fix: "проверьте значение там, где оно берётся, и скажите причину — игроку или в лог",
      run: function (m, add) {
        eachCatch(m, function (c, mm, h) {
          if (!catchIs(h, "java.lang.NullPointerException")) return;
          add("err.catch-npe", c.at, c.name + "." + mm.name, "catch NullPointerException");
        });
      },
    },
    {
      id: "err.logger-mixed", cat: "err", level: "info", weight: 1.5, cap: 4,
      title: "Логи вразноброс: и логгер плагина, и Java Logging",
      why: "часть сообщений уходит мимо префикса плагина, и по логу не видно, кто именно говорил",
      fix: "выберите один способ — plugin.getLogger()",
      run: function (m, add) {
        if (!m.usesPluginLogger || !m.usesJavaLogging) return;
        add("err.logger-mixed", m.javaLogAt || "классы", "plugin.getLogger() и java.util.logging вместе", "");
      },
    },
    {
      id: "err.assert", cat: "err", level: "info", weight: 1, cap: 3,
      title: "assert в коде плагина",
      why: "JVM по умолчанию ассерты не включает: проверка выглядит как защита, а её нет",
      fix: "обычная проверка с явным исключением или логом",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.asserts) return;
            add("err.assert", c.at, c.name + "." + mm.name, mm.asserts + " assert(ов) — по умолчанию выключены");
          });
        });
      },
    },

    /* ---------------- потоки ---------------- */

    {
      id: "thread.sleep", cat: "thread", level: "warn", weight: 3, cap: 9,
      title: "Thread.sleep не в асинхронной задаче",
      why: "сон в главном потоке останавливает тик всего сервера: на эту секунду замирают все плагины и все игроки",
      fix: "runTaskLater/runTaskTimer, либо runTaskAsynchronously и возврат на главный поток через thenOnMain",
      run: function (m, add) {
        own(m).forEach(function (c) {
          // Класс сам поднимает нить или заводит async-задачу — значит sleep, скорее всего,
          // не в тике. Точный путь вызова по байткоду не виден, поэтому правило предупреждает.
          if (c.async || c.rawThreads) return;
          c.methods.forEach(function (mm) {
            if (!mm.sleep) return;
            add("thread.sleep", c.at, c.name + "." + mm.name, "Thread.sleep(); если метод зовётся из своей нити или async-задачи — проверьте вызывающий код");
          });
        });
      },
    },
    {
      id: "thread.no-cancel", cat: "thread", level: "warn", weight: 3, cap: 8,
      title: "Повторяющаяся задача, которую не отменяют",
      why: "при выгрузке плагина задача остаётся в планировщике и падает на каждой итерации, а её классы не собираются сборщиком",
      fix: "держите BukkitTask в поле и cancel() в onDisable",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (!c.repeating || c.hasOnDisable || c.cancels) return;
          add("thread.no-cancel", c.at, c.name, "runTaskTimer есть, а onDisable и cancel() — нет");
        });
      },
    },
    {
      id: "thread.raw-thread", cat: "thread", level: "info", weight: 1.5, cap: 3,
      title: "Свой поток вместо планировщика",
      why: "new Thread и Executors переживают выгрузку: после /reload нить работает с уже мёртвыми объектами плагина",
      fix: "планировщик Bukkit; если свой пул необходим — закрывайте его в onDisable и делайте нити daemon",
      run: function (m, add) {
        own(m).forEach(function (c) {
          // Пул соединений или свой воркер с корректным shutdown — не ошибка, а осознанный
          // выбор; есть onDisable — считаем, что автор про выгрузку подумал.
          if (!c.rawThreads || c.shutsDown || c.hasOnDisable) return;
          add("thread.raw-thread", c.at, c.name, c.rawThreads + " создание потоков" + (c.hasOnDisable ? "" : ", onDisable в классе нет"));
        });
      },
    },
    {
      id: "thread.static-sdf", cat: "thread", level: "warn", weight: 3, cap: 3,
      title: "static SimpleDateFormat",
      why: "он не потокобезопасен: при параллельном форматировании получаете битые даты вместо исключения",
      fix: "java.time.format.DateTimeFormatter (потокобезопасен) или создание на каждый вызов",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.fields.forEach(function (f) {
            if (f.static && /\.SimpleDateFormat$/.test(f.type)) add("thread.static-sdf", c.at, c.name + "." + f.name, "static SimpleDateFormat");
          });
        });
      },
    },
    {
      id: "thread.async-bukkit", cat: "thread", level: "info", weight: 1.5, cap: 6,
      title: "Bukkit API внутри лямбды в классе с async-задачей",
      why: "обращение к миру или игроку не из главного потока — это ConcurrentModificationException и «плывущие» данные, которые ловятся раз из ста прогонов",
      fix: "в async оставляйте только IO, изменения — через runTask(...) / thenOnMain. Лямбды компилятор подписывает одинаково, поэтому проверьте списком, какая относится к асинхронной задаче",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (!c.async) return;
          c.methods.forEach(function (mm) {
            if (mm.name.indexOf("lambda$") < 0 || !mm.bukkitRefs) return;
            add("thread.async-bukkit", c.at, c.name + "." + mm.name, mm.bukkitRefs + " вызов(ов) Bukkit API в теле лямбды");
          });
        });
      },
    },
    {
      id: "thread.io-in-handler", cat: "thread", level: "warn", weight: 3, cap: 12,
      title: "Файлы, сеть или база прямо в обработчике события",
      why: "обработчик крутится в главном потоке: диск и HTTP тормозят тик всего сервера, а не одного плагина",
      fix: "runTaskAsynchronously для запроса и возврат результата через runTask",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.event || !mm.blocking) return;
            add("thread.io-in-handler", c.at, c.name + "." + mm.name, mm.blocking + " внутри @EventHandler");
          });
        });
      },
    },

    /* ---------------- производительность ---------------- */

    {
      id: "perf.pattern", cat: "perf", level: "warn", weight: 2, cap: 8,
      title: "Pattern.compile вызывается из метода",
      why: "компиляция регулярки дороже самого сопоставления: на каждом событии чата это заметная трата",
      fix: "static final Pattern на уровне класса",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (c.staticPattern) return;
          c.methods.forEach(function (mm) {
            if (mm.name === "<clinit>" || !mm.patternCompile) return;
            add("perf.pattern", c.at, c.name + "." + mm.name, "Pattern.compile внутри метода");
          });
        });
      },
    },
    {
      id: "perf.reflection", cat: "perf", level: "warn", weight: 2, cap: 8,
      title: "Рефлексия внутри метода",
      why: "поиск метода или поля в Class на порядки дороже обычного вызова; в горячем пути это реальная просадка",
      fix: "кэшируйте Method/Field в поле класса, а лучше уберите рефлексию совсем",
      run: function (m, add) {
        own(m).forEach(function (c) {
          if (c.reflectCached) return;
          c.methods.forEach(function (mm) {
            if (mm.name === "<clinit>" || !mm.reflect) return;
            add("perf.reflection", c.at, c.name + "." + mm.name, mm.reflect + " без кэша в поле");
          });
        });
      },
    },
    {
      id: "perf.getentities", cat: "perf", level: "warn", weight: 3, cap: 6,
      title: "Обход всех сущностей мира",
      why: "getEntities() без радиуса перебирает весь мир: на большой карте это просадка TPS на ровном месте",
      fix: "getNearbyEntities с ограничением по радиусу и классу, либо своя индексация",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!anyOwner(mm.refs, "org/bukkit/World", "getEntities")) return;
            add("perf.getentities", c.at, c.name + "." + mm.name, "World.getEntities() — мир целиком");
          });
        });
      },
    },
    {
      id: "perf.save-in-event", cat: "perf", level: "warn", weight: 4, cap: 8,
      title: "Запись конфига из обработчика события",
      why: "saveConfig() — это запись файла с диска в главном потоке; на частом событии сервер упирается в IO",
      fix: "держите значения в памяти и пишите по таймеру или на disable",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.event || !mm.savesConfig) return;
            add("perf.save-in-event", c.at, c.name + "." + mm.name, "saveConfig/reloadConfig в @EventHandler");
          });
        });
      },
    },
    {
      id: "perf.string-concat-log", cat: "perf", level: "info", weight: 1, cap: 4,
      title: "Склейка строк ради лога",
      why: "текст собирается даже когда уровень логгирования его отбросит; в цикле по игрокам это лишняя работа",
      fix: "isLoggable(Level.FINE) перед сборкой сообщения",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.logConcat) return;
            add("perf.string-concat-log", c.at, c.name + "." + mm.name, "getLogger().*(a + b) — строка склеивается всегда");
          });
        });
      },
    },
    {
      id: "perf.plugin-lookup", cat: "perf", level: "info", weight: 1.5, cap: 4,
      title: "Поиск плагина по имени в рантайме",
      why: "getPlugin(\"X\") каждый раз идёт в реестр сервера; в горячем пути это лишняя работа, а при отсутствии X — тихий null",
      fix: "доставайте один раз в onEnable (для softdepend — с проверкой на null) и держите в поле",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.pluginLookup) return;
            add("perf.plugin-lookup", c.at, c.name + "." + mm.name, "PluginManager.getPlugin(\"" + mm.pluginLookup + "\")");
          });
        });
      },
    },
    {
      id: "perf.scheduler-in-event", cat: "perf", level: "info", weight: 1.5, cap: 4,
      title: "Новая задача планировщика на каждое событие",
      why: "объект задачи и лямбда создаются в цикле событий — мусор и лишняя работа планировщика",
      fix: "заводите задачу один раз (onEnable) и передавайте в неё данные",
      run: function (m, add) {
        own(m).forEach(function (c) {
          c.methods.forEach(function (mm) {
            if (!mm.event || !mm.scheduler) return;
            add("perf.scheduler-in-event", c.at, c.name + "." + mm.name, "Bukkit.getScheduler().runTask из обработчика");
          });
        });
      },
    },

    /* ---------------- совместимость ---------------- */

    {
      id: "compat.nms", cat: "compat", level: "warn", weight: 5, cap: 10,
      title: "Код лезет во внутренности сервера",
      why: "net.minecraft, org.bukkit.craftbukkit и com.mojang не входят в API Bukkit: они меняются в каждую версию ядра, и плагин, собранный под 1.20.4, на 1.21 падает с NoSuchMethodError",
      fix: "закройте доступ слоем интерфейса и меняйте только его; для того, чего в API нет, используйте Paper-аддишены или отдельную сборку под версию",
      run: function (m, add) {
        if (!m.nms || !m.nms.n) return;
        add("compat.nms", m.nms.at || "классы", m.nms.sample || "внутренний класс",
          "обращений к внутренностям: " + m.nms.n + " — на другом ядре это сломается");
      },
    },
    {
      id: "compat.nms-reflect", cat: "compat", level: "warn", weight: 4, cap: 5,
      title: "NMS через рефлексию по имени класса",
      why: "Class.forName(\"org.bukkit.craftbukkit.v1_20_R3.…\") живёт ровно до первого релиза Minecraft: пакет с версией в имени прилетает из строки, и компилятор тут не предупредит",
      fix: "выносите такие точки в отдельный класс-адаптер на версию и находите его по маске (v1_\\d+_R\\d+), а не по точному имени",
      run: function (m, add) {
        if (!m.reflectNms) return;
        add("compat.nms-reflect", m.reflectNms.at, m.reflectNms.text, "имя внутреннего класса записано строкой");
      },
    },
    {
      id: "compat.legacy-chat", cat: "compat", level: "info", weight: 2, cap: 4,
      title: "Старый chat-API из BungeeCord",
      why: "net.md_5.bungee.* — это chat-API BungeeCord, который Bukkit собирался убрать: на Paper он есть, но новые тексты (MiniMessage, Adventure) с ним не смешиваются",
      fix: "для Paper переходите на net.kyori.adventure, для общего Spigot — держите ChatColor-путь, но знайте про его статус",
      run: function (m, add) {
        if (!m.chat || !m.chat.n) return;
        add("compat.legacy-chat", m.chat.at || "классы", m.chat.sample || "net.md_5.bungee (чат-API BungeeCord)",
          "обращений: " + m.chat.n);
      },
    },
    {
      id: "compat.paper-only", cat: "compat", level: "info", weight: 2.5, cap: 4,
      title: "Только под Paper: API, которого нет на Spigot",
      why: "io.papermc…, com.destroystokyo…, net.kyori… не часть Bukkit: на Spigot плагин с такими вызовами не загрузится, и в описании это стоит написать прямо",
      fix: "либо укажите в описании «нужен Paper/Folia», либо спрячьте эти вызовы за проверкой и дайте запасной путь через Bukkit API",
      run: function (m, add) {
        if (!m.paper || !m.paper.n) return;
        add("compat.paper-only", m.paper.at || "классы", m.paper.sample || "бумажный API",
          "обращений: " + m.paper.n + " — на Spigot их нет");
      },
    },
    {
      id: "compat.folia-promise", cat: "compat", level: "warn", weight: 4, cap: 5,
      title: "folia-supported: true, а region-планировщика в коде нет",
      why: "флаг обещает серверу, что плагин готов к потокам по регионам; если весь код идёт через Bukkit.getScheduler(), на Folia это либо тихая гонка данных, либо исключение",
      fix: "переведите задачи на getRegionScheduler()/getAsyncScheduler() и только потом ставьте folia-supported: true",
      run: function (m, add) {
        var p = m.plugin;
        if (!p) return;
        var flag = p["folia-supported"];
        if (flag == null || String(flag) === "false") return;
        if (m.foliaSched) return;
        add("compat.folia-promise", "plugin.yml", "folia-supported: " + flag,
          "ни одного вызова region-/async-планировщика в своих классах");
      },
    },

    /* ---------------- зависимости ---------------- */

    {
      id: "deps.external-refs", cat: "deps", level: "warn", weight: 4, cap: 10,
      title: "Код зовёт классы, которых в jar нет",
      why: "такой вызов живёт только пока библиотека где-то есть на сервере: без неё на старте NoClassDefFoundError, а с чужой версией — NoSuchMethodError",
      fix: "зашейте зависимость с relocation (maven-shade-plugin), либо объявите её в libraries (только Paper), либо вынесите в softdepend и проверяйте наличие на null",
      run: function (m, add) {
        (m.extRefs || []).slice(0, 6).forEach(function (e) {
          add("deps.external-refs", e.at || "классы", e.root + " · " + e.sample,
            "вызовов: " + e.n + " — класса нет ни в архиве, ни в Bukkit/JDK");
        });
      },
    },
    {
      id: "deps.relocation-leak", cat: "deps", level: "warn", weight: 5, cap: 6,
      title: "Библиотека зашита своим именем (relocation выключен)",
      why: "два плагина с разными версиями одной библиотеки в одних пакетах дерутся: победит тот, кто загрузился первым, и второй получит NoSuchMethodError в случайном месте",
      fix: "в maven-shade-plugin задайте relocation для пакета библиотеки в com.featheroff.yourplugin.libs.…",
      run: function (m, add) {
        var libs = m.rawLibs || [];
        if (!libs.length) return;
        var pkgs = uniq(libs.map(function (c) { return c.pkg; })).slice(0, 4);
        add("deps.relocation-leak", libs[0].at || "классы", pkgs.join(", "),
          "чужих классов в исходных пакетах: " + libs.length);
      },
    },
    {
      id: "deps.libraries-undeclared", cat: "deps", level: "info", weight: 2, cap: 3,
      title: "Внешние классы есть, а libraries в plugin.yml пуст",
      why: "значит библиотека должна лежать в lib/ рядом или прийти от другого плагина — на голом сервере плагин не поднимется, и в описании это не видно",
      fix: "добавьте libraries: [org.x:y:1.0] (Paper) или зашейте зависимость; в описании укажите, что нужно серверу",
      run: function (m, add) {
        if (!(m.extRefs || []).length) return;
        var l = m.plugin && m.plugin.libraries;
        if (l && (!Array.isArray(l) || l.length)) return;
        if ((m.classes || []).some(function (c) { return c.shaded; })) return;
        add("deps.libraries-undeclared", "plugin.yml", "libraries не указан",
          "внешних пакетов: " + m.extRefs.length);
      },
    },
    {
      id: "deps.shade-heavy", cat: "deps", level: "info", weight: 2.5, cap: 4,
      title: "Почти весь jar — зашитые чужие классы",
      why: "каждый плагин со своим shade раздувает память сервера: одинаковые библиотеки грузятся отдельно, а обновление безопасности тянет за собой пересборку",
      fix: "выносите общее в libraries/ или в отдельный библиотечный плагин; оставляйте в jar только то, без чего он не работает",
      run: function (m, add) {
        var all = m.classes.length, sh = m.classes.filter(function (c) { return c.shaded; }).length;
        if (!all || sh / all < 0.6 || sh < 40) return;
        add("deps.shade-heavy", "классы", "зашитых " + sh + " из " + all,
          Math.round(sh / all * 100) + "% классов — свой код в меньшинстве");
      },
    },
    {
      id: "deps.depend-unused", cat: "deps", level: "info", weight: 1.5, cap: 4,
      title: "Заявленная зависимость нигде в коде не упоминается",
      why: "depend/softdepend обязывает сервер грузить плагин раньше вас (или обещает, что вы его переживёте) — лишняя строка это лишний риск и лишний вопрос в поддержке",
      fix: "уберите из plugin.yml то, чем не пользуетесь; если зависимость действительно вызывается, но имя класса собирается на лету — напишите об этом в описании",
      run: function (m, add) {
        var deps = (m.depends || []).filter(function (d) { return d.key !== "loadbefore"; });
        if (!deps.length) return;
        var need = {};
        deps.forEach(function (d) { need[String(d.name).toLowerCase()] = d; });
        var keys = Object.keys(need);
        function eat(s) {
          s = String(s || "").toLowerCase();
          for (var i = 0; i < keys.length; i++) {
            if (need[keys[i]] && s.indexOf(keys[i]) >= 0) delete need[keys[i]];
          }
          return !Object.keys(need).length;
        }
        (m.extRefs || []).forEach(function (e) { if (eat(e.root)) return; });
        Object.keys(m.allStrings || {}).some(function (s) { return eat(s); });
        if (!Object.keys(need).length) return;
        Object.keys(need).forEach(function (k) {
          var d = need[k];
          add("deps.depend-unused", "plugin.yml", d.key + ": " + d.name,
            "имя зависимости не встречается ни в строках, ни в пакетах своего кода");
        });
      },
    },

    /* ---------------- сборка и ресурсы ---------------- */

    {
      id: "pack.huge-entry", cat: "pack", level: "warn", weight: 4, cap: 8,
      title: "Внутри jar огромный файл",
      why: "такой архив качается, распаковывается и держится в памяти целиком: 2 МБ ресурса в плагине почти всегда случайность — база, тестовый дамп или модель",
      fix: "выносите файл наружу (первое скачивание в dataFolder) или в отдельный ресурс-плагин; сжатые данные держите в .gz",
      run: function (m, add) {
        (m.hugeEntries || []).forEach(function (e) {
          add("pack.huge-entry", e.name, (Math.round(e.size / 1024 / 1024 * 10) / 10) + " МБ",
            "распакованный размер больше 2 МБ");
        });
      },
    },
    {
      id: "pack.big-jar", cat: "pack", level: "info", weight: 2, cap: 3,
      title: "Тяжёлый архив",
      why: "jar грузится на старте сервера и лежит в памяти: 8 МБ — это обычно чужие библиотеки, а не ваш код",
      fix: "посмотрите «сборка и ресурсы» ниже: чаще всего помогает relocation-исключение или libraries вместо shade",
      run: function (m, add) {
        if (m.size < 8 * 1024 * 1024) return;
        add("pack.big-jar", m.name, (Math.round(m.size / 1024 / 1024 * 10) / 10) + " МБ",
          "своих классов " + (m.ownClasses || []).length + " из " + m.classes.length);
      },
    },
    {
      id: "pack.unused-resource", cat: "pack", level: "warn", weight: 3, cap: 8,
      title: "Ресурс внутри jar никем не называется",
      why: "файл, чьё имя не встречается ни в одной строке байткода, либо мёртвый груз, либо читается из собранной на лету строки — и то, и другое стоит проверить руками",
      fix: "удалите лишнее из <resources> в pom или укажите путь к файлу литералом, чтобы его было видно и в поиске, и в разборе",
      run: function (m, add) {
        var list = m.entryList || [], keys = m.allStrings || {};
        if (!list.length || list.length > 1500 || !Object.keys(keys).length) return;
        var pool = Object.keys(keys), poolLow = null;
        function lowPool() {
          if (!poolLow) poolLow = pool.map(function (s) { return String(s).toLowerCase(); });
          return poolLow;
        }
        // Каталог, в котором лежат классы зашитой библиотеки, — её собственная территория:
        // её .properties читаёт её же код, и судить за это автора плагина нельзя.
        var libDir = {};
        (m.classes || []).forEach(function (c) {
          var at = String(c.at || ""), i = at.lastIndexOf("/");
          if (i > 0 && !c.own) libDir[at.slice(0, i)] = 1;
        });
        function mentionedByAnyone(name) {
          var all = m.classes || [];
          for (var i = 0; i < all.length; i++) {
            var ss = all[i].strings || [];
            for (var k = 0; k < ss.length; k++) {
              var s = ss[k];
              if (s.length > 3 && (s === name || s.indexOf(name) >= 0)) return true;
            }
          }
          return false;
        }
        var n = 0;
        for (var i = 0; i < list.length && n < 8; i++) {
          var p = String(list[i].name || "");
          if (!/\.(ya?ml|json|properties|txt|lang|png|ogg|wav|ttf|csv)$/i.test(p)) continue;
          if (/^(plugin|bungee|velocity-plugin)\./i.test(p) || /^META-INF\//i.test(p)) continue;
          if (/(^|\/)config\.yml$/i.test(p)) continue;
          var slash = p.lastIndexOf("/"), dir = slash > 0 ? p.slice(0, slash) : "";
          if (dir && libDir[dir]) continue;
          var base = p.split("/").pop();
          if (keys[p] || keys[base]) continue;
          // Имя файла могло собраться из частей: «"messages-" + lang + ".yml» в байткоде
          // живёт recipe'ом invokedynamic, и точного «messages-ru.yml» там нет. Поэтому
          // ищем ещё и начало имени (первые буквы до цифры/дефиса) — иначе правило
          // ругалось бы на рабочие файлы.
          var stem = String(base).replace(/\.[a-z0-9]+$/i, "").toLowerCase();
          var runM = /^[a-z]+/.exec(stem), run = runM && runM[0].length >= 6 ? runM[0] : "";
          var L = lowPool(), hit = false;
          for (var k = 0; k < L.length; k++) {
            var s = L[k];
            if (s.indexOf(stem) >= 0 || stem.indexOf(s) >= 0 && s.length > 6 || (run && s.indexOf(run) >= 0)) { hit = true; break; }
          }
          if (hit) continue;
          // Строки чужих классов: библиотека может читать своё, даже если лежит в корне jar.
          if (mentionedByAnyone(base) || mentionedByAnyone(p)) continue;
          n++;
          add("pack.unused-resource", p, base + " · " + Math.max(1, Math.round((list[i].size || 0) / 1024)) + " КБ",
            "имя файла не встречается ни в одной строке байткода");
        }
      },
    },
    {
      id: "pack.stored", cat: "pack", level: "info", weight: 1.5, cap: 3,
      title: "Половина архива не сжата",
      why: "записи без сжатия (method=stored) качаются целиком: обычно это чужие архивы, которые положили в jar как есть",
      fix: "не кладите готовые zip/jar внутрь как есть; включите сжатие в shade или выносите такие файлы наружу",
      run: function (m, add) {
        var all = (m.entryList || []).length;
        if (all < 40) return;
        var st = m.storedCount || 0;
        if (st / all < 0.4) return;
        add("pack.stored", m.name, "несжатых записей " + st + " из " + all,
          Math.round(st / all * 100) + "% архива лежит без сжатия");
      },
    },
    {
      id: "pack.entry-bloat", cat: "pack", level: "info", weight: 1.5, cap: 2,
      title: "Архив из тысяч мелких файлов",
      why: "загрузка перебирает каждую запись: тысячи файлов — это медленный старт и шум в поиске, часто оттуда же, откуда и лишние ресурсы",
      fix: "соберите данные в один файл или в зашитый архив, уберите из сборки тестовые и служебные каталоги",
      run: function (m, add) {
        if (m.entries < 1500) return;
        add("pack.entry-bloat", m.name, "записей в архиве: " + m.entries,
          "классов " + m.classes.length + " — остальное ресурсы");
      },
    },
  ];

  var RULE_BY_ID = {};
  RULES.forEach(function (r) { RULE_BY_ID[r.id] = r; });

  /* --------------------------------------------------------------- мелкие хелперы */

  function apiOf(plugin) { return plugin["api-version"] || plugin.api_version || ""; }

  function eachCommand(m, cb) {
    var cmds = m.plugin && m.plugin.commands;
    if (!cmds || typeof cmds !== "object") return;
    Object.keys(cmds).forEach(function (name) {
      var d = cmds[name];
      cb(name, d && typeof d === "object" ? d : {});
    });
  }

  function eachCatch(m, cb) {
    own(m).forEach(function (c) {
      c.methods.forEach(function (mm) { mm.catches.forEach(function (h) { cb(c, mm, h); }); });
    });
  }

  /** В multi-catch тип — список через « | », поэтому сравниваем каждый вариант. */
  function catchIs(h, dottedType) {
    return String(h.type || "").split(" | ").indexOf(dottedType) >= 0;
  }

  /* Пустой catch бывает осознанным: проба «есть ли такой метод/класс» и разбор числа с
     фолбэком — идиомы, а не потерянная ошибка. Их не считаем: иначе правило кричит на
     весь совместимый код и перестаёт быть подсказкой. Потерю InterruptedException —
     наоборот, считаем: её глушить нельзя, поток должен остаться прерванным.
     NoSuchFieldError здесь не случайность: так javac размечает switch по энумам
     (синтетический $1.$SwitchMap) и так же проверяют поле, которого в старой версии
     ядра нет. Тело у такого catch по определению пустое. */
  var BENIGN_CATCH = [
    "java.lang.NumberFormatException", "java.text.ParseException", "java.time.format.DateTimeParseException",
    "java.lang.ClassNotFoundException", "java.lang.NoSuchMethodException", "java.lang.NoSuchFieldException",
    "java.lang.NoSuchMethodError", "java.lang.NoSuchFieldError", "java.io.EOFException",
  ];
  function benignCatch(h) {
    return String(h.type || "").split(" | ").some(function (t) { return BENIGN_CATCH.indexOf(t) >= 0; });
  }

  /* ------------------------------------------------------------- разбор класса */

  /**
   * bytes — один .class, path — имя записи в jar. Возвращает факты, на которых правила
   * работают без повторного разбора: методы со ссылками, строками и обработчиками.
   */
  function facts(bytes, path) {
    var cls;
    try { cls = R().parseClass(bytes); }
    catch (e) { return { at: path, ok: false, error: "разбор: " + (e && e.message || e) }; }
    if (!cls || cls.ok === false) return { at: path, ok: false, error: (cls && cls.error) || "это не .class" };

    var pool = cls.pool || [];
    var methods = (cls.methods || []).map(function (mm) { return methodFacts(pool, mm); });
    var fields = (cls.fields || []).map(function (f) {
      var type = dotted(f.type || (R().typeOf ? R().typeOf(f.desc) : ""));
      return {
        name: f.name, desc: f.desc, type: type, synthetic: !!f.synthetic,
        static: !!(f.flags & 0x0008), final: !!(f.flags & 0x0010), volatile: !!(f.flags & 0x0040),
        public: !!(f.flags & 0x0001), protected: !!(f.flags & 0x0004), private: !!(f.flags & 0x0002),
        mutable: /\.util\.(Map|HashMap|LinkedHashMap|ConcurrentHashMap|List|ArrayList|Set|HashSet|Collection)$/.test(type) ||
          /^org\.bukkit\./.test(type) || String(f.desc || "").charAt(0) === "[",
      };
    });

    var strs = cls.strings || [], cyr = 0, colors = 0, todo = [];
    for (var i = 0; i < strs.length; i++) {
      var s = String(strs[i] == null ? "" : strs[i]);
      if (CYR.test(s)) cyr++;
      if (COLORCODE.test(s)) colors++;
      if (TODORE.test(s) && s.length < 120 && todo.length < 8) todo.push(s.slice(0, 90));
    }

    var ifc = (cls.interfaces || []).map(dotted);
    return {
      ok: true, at: path, bytes: bytes.length,
      name: dotted(cls.name), simple: cls.simple, pkg: dotted(cls.pkg), internal: cls.internal,
      java: cls.java, major: cls.major, flags: cls.flags,
      superName: dotted(cls.superName), interfaces: ifc,
      isInterface: !!cls.isInterface, isEnum: !!cls.isEnum, isAnnotation: !!cls.isAnnotationType,
      isAbstract: !!cls.isAbstract, deprecated: !!cls.deprecated,
      isPlugin: /(^|\.)org\.bukkit\.plugin\.java\.(JavaPlugin|PluginBase)$|JavaPlugin$/.test(dotted(cls.superName)),
      implementsPlugin: ifc.indexOf("org.bukkit.plugin.Plugin") >= 0,
      isListener: ifc.indexOf("org.bukkit.event.Listener") >= 0,
      hasOnEnable: methods.some(function (x) { return x.name === "onEnable"; }),
      hasOnDisable: methods.some(function (x) { return x.name === "onDisable"; }),
      methods: methods, fields: fields,
      codeTotal: methods.reduce(function (a, x) { return a + x.codeLen; }, 0),
      cyr: cyr, colors: colors, todo: todo,
      // Образец строк пула: по нему видно, упоминает ли код ресурс из архива.
      strings: strs.slice(0, 400).map(function (x) { return String(x == null ? "" : x); }),
      classNames: (cls.classes || []).map(function (x) { return dotted(x.name); }),
      errors: cls.errors || [], warnings: cls.warnings || [],
    };
  }

  /**
   * Факты метода. Ключ конфигурации берётся из ближайшей предшествующей ldc — ровно так,
   * как это выглядит в байткоде до вызова getString. Аргумент-литерал дальше `<init>` не
   * ищется: там ключ мог прийти из поля, и выдумывать его нельзя.
   */
  function methodFacts(pool, mm) {
    var out = {
      name: mm.name, desc: mm.desc, refs: [], strs: [], keys: [], noDefault: [], catches: [],
      codeLen: 0, insN: 0, sysout: 0, sleep: 0, asserts: 0, bukkitRefs: 0,
      event: false, asyncLambda: false, patternCompile: false, reflect: "", blocking: "",
      savesConfig: false, commandKey: "", pluginLookup: "", logConcat: false, scheduler: false,
      static: !!mm.static, final: !!(mm.flags & 0x0010), synchronized: !!(mm.flags & 0x0800),
      native: !!(mm.flags & 0x0100), abstract: !!(mm.flags & 0x0400), synthetic: !!mm.synthetic,
      deprecated: !!mm.deprecated,
    };
    var ann = (mm.annotations || []).map(function (a) { return a.type; });
    out.annotations = ann;
    out.event = ann.some(function (t) { return /(^|\.)EventHandler$/.test(dotted(t)); });
    var code = mm.code;
    if (!code) return out;

    out.codeLen = code.length || (code.bytes ? code.bytes.length : 0);
    var ins = code.ins || [];
    out.insN = ins.length;
    var lastStr = "", prevNames = [];

    for (var i = 0; i < ins.length; i++) {
      var x = ins[i];
      if (!x || x.idx == null || !POOL_OPS.test(x.name || "")) continue;
      var r;
      try { r = R().ref(pool, x.idx); } catch (e) { continue; }
      if (!r) continue;

      if (/^ldc/.test(x.name)) {
        if (r.kind === "string") { lastStr = String(r.text == null ? "" : r.text); if (out.strs.length < 300) out.strs.push(lastStr); }
        prevNames = [];
        continue;
      }
      if (r.kind !== "member") continue;
      var o = r.owner, n = r.name;
      if (out.refs.length < 1200) out.refs.push({ o: o, n: n, d: r.desc });
      if (isBukkit(o)) out.bukkitRefs++;

      if (o === "java/lang/System" && (n === "out" || n === "err")) out.sysout++;
      if (o === "java/lang/Thread" && n === "sleep") out.sleep++;
      if (o === "java/lang/AssertionError") out.asserts++;
      if (o === "java/util/regex/Pattern" && n === "compile") out.patternCompile = true;

      if (o === "org/bukkit/plugin/java/JavaPlugin" && /^(saveConfig|reloadConfig|saveResource|saveDefaultConfig)$/.test(n)) out.savesConfig = true;
      if (/^org\/bukkit\/scheduler\//.test(o) && /^runTask/.test(n)) {
        out.scheduler = true;
        if (/^lambda\$/.test(String(mm.name))) out.asyncish = true;
      }
      if (n === "getCommand" && KEYISH.test(lastStr)) out.commandKey = lastStr;
      if (n === "getPlugin" && KEYISH.test(lastStr)) out.pluginLookup = lastStr;

      if (/Configuration|ConfigurationSection/.test(o) && CONFIG_GETTER[n] && KEYISH.test(lastStr)) {
        if (out.keys.length < 300) out.keys.push(lastStr);
        var argc = argCount(r.desc);
        if (n !== "get" && argc <= 1 && out.noDefault.length < 40) out.noDefault.push({ key: lastStr, method: n });
      }
      if (/^java\/util\/logging\/Logger$/.test(o) && /^(info|warning|fine|severe|config)$/.test(n) && prevNames.indexOf("+") >= 0) out.logConcat = true;

      for (var b = 0; b < BLOCKING.length; b++) if (BLOCKING[b][0] === o && (!BLOCKING[b][1] || BLOCKING[b][1] === n)) out.blocking = short(o) + "." + n;
      for (var f = 0; f < REFLECT.length; f++) if (REFLECT[f][0] === o && REFLECT[f][1] === n) out.reflect = (out.reflect ? ", " : "") + "Class." + n;

      // «последние op» — чтобы понять, была ли перед логом склейка строк
      prevNames = [x.name];
      lastStr = "";
    }

    if (/^lambda\$/.test(String(mm.name)) && out.scheduler && /Async/.test(String(mm.name))) out.asyncLambda = true;

    /* Таблица обработчиков: exception_table даёт начало хендлера. Тело — от h.handler до
       начала следующего хендлера (javac кладёт их подряд в конце метода), поэтому границы
       считаем по отсортированным уникальным offset'ам, а не по h.end: h.end — это конец
       защищаемого участка, а не хендлера. Различаем три формы:
         empty   — в теле нет ни работы (invoke/new/put/checkcast/monitor), ни возврата
                   значением, ни броска: только goto/return. Исключение исчезает в пустоту.
         returns — «catch → return fallback»: работа не делается, но вызывающий получает
                   запасное значение. Это уже не тишина, а молчаливая договорённость.
         silent  — вызовы есть, лога и броска нет.
       Проглотить исключение можно и через свой метод-заглушку — по байткоду это
       неразличимо, поэтому правило названо «пустой», а не «проглоченный». */
    var hs = code.handlers || [], len = out.codeLen;
    var bounds = [];
    for (i = 0; i < hs.length; i++) if (bounds.indexOf(hs[i].handler) < 0) bounds.push(hs[i].handler);
    bounds.sort(function (a, b) { return a - b; });
    var groups = {};
    for (i = 0; i < hs.length; i++) {
      var h = hs[i];
      var b = bounds.indexOf(h.handler);
      var end = b + 1 < bounds.length ? bounds[b + 1] : len;
      var g = groups[h.handler] || (groups[h.handler] = { handler: h.handler, end: end, types: [] });
      var ty = dotted(h.catchType) || "всё (finally)";
      if (g.types.indexOf(ty) < 0) g.types.push(ty);
    }
    Object.keys(groups).forEach(function (k) {
      var g = groups[k];
      if (out.catches.length >= 40) return;
      var hasInvoke = false, hasRethrow = false, hasLog = false, hasWork = false, hasValue = false, n = 0;
      for (var q = 0; q < ins.length; q++) {
        var y = ins[q];
        if (y.off < g.handler || y.off >= Math.max(g.handler + 1, g.end)) continue;
        if (n++ > 80) break;
        var nm = y.name || "";
        if (nm === "athrow") { hasRethrow = true; break; }
        if (/^(ireturn|lreturn|freturn|dreturn|areturn)$/.test(nm)) hasValue = true;
        if (/^(invoke|new|anewarray|multianewarray|checkcast|instanceof|putfield|putstatic|monitorenter)/.test(nm)) hasWork = true;
        if (!/^invoke/.test(nm) || y.idx == null) continue;
        hasInvoke = true;
        var rr; try { rr = R().ref(pool, y.idx); } catch (e) { continue; }
        if (rr && rr.kind === "member" && /printStackTrace|getMessage|getCause|getLocalizedMessage|^(log|warning|info|severe|fine|config)$/.test(rr.name)) hasLog = true;
      }
      out.catches.push({
        type: g.types.join(" | "),
        empty: !hasRethrow && !hasLog && !hasInvoke && !hasWork && !hasValue,
        returns: !hasRethrow && !hasLog && !hasWork && hasValue,
        silent: !hasRethrow && !hasLog,
        ins: n, at: g.handler, end: g.end,
      });
    });
    return out;
  }

  function argCount(desc) {
    var s = String(desc || ""), open = s.indexOf("("), close = s.indexOf(")");
    if (open < 0 || close < 0) return 0;
    var body = s.slice(open + 1, close), n = 0;
    for (var i = 0; i < body.length; i++) {
      var c = body.charAt(i);
      if (c === "L") { n++; i = body.indexOf(";", i); }
      else if (c === "[") continue;
      else if ("BCDFIJSZ".indexOf(c) >= 0) n++;
    }
    return n;
  }

  /* --------------------------------------------------------------------- модель */

  /**
   * Сессия для UI: классы и ресурсы докладываются по одному (или пачкой), finish()
   * считает правила. Так экран может идти чанками и показывать прогресс.
   */
  function begin(name, opts) {
    opts = opts || {};
    var m = { name: name || "jar", size: 0, entries: 0, classes: [], texts: [], errors: [], skipped: 0, entryList: [] };
    return {
      model: m,
      addClass: function (bytes, path) { m.classes.push({ path: path, bytes: bytes }); },
      addText: function (path, text) { m.texts.push({ path: path, text: text }); },
      // Список записей архива нужен правилам про размер и лишнее внутри jar.
      addEntry: function (e) { if (m.entryList.length < 8000) m.entryList.push(e); },
      error: function (what) { m.errors.push(what); },
      meta: function (o) { if (o && o.size) m.size = o.size; if (o && o.entries) m.entries = o.entries; },
      finish: function () { return finish(m, opts); },
    };
  }

  function finish(m, opts) {
    var classes = [];
    own(m).forEach(function (c) {
      var f = facts(c.bytes, c.path);
      if (!f.ok) { m.errors.push(c.path + ": " + f.error); return; }
      classes.push(f);
    });

    var plugin = null, bungee = null, velocity = null, config = null;
    var hasConfigFile = false, hasLangFile = false, langAt = "";
    m.texts.forEach(function (r) {
      var p = String(r.path || "");
      try {
        if (/plugin\.yml$/i.test(p) && !plugin) plugin = R().parseYaml(r.text);
        else if (/bungee\.yml$/i.test(p)) bungee = R().parseYaml(r.text);
        else if (/velocity-plugin\.json$/i.test(p)) velocity = JSON.parse(r.text);
        else if (/(^|\/)config\.yml$/i.test(p)) { hasConfigFile = true; config = R().parseYaml(r.text); }
        else if (/messages[^\/]*\.ya?ml$|(^|\/)lang\/|\.lang$/i.test(p)) { hasLangFile = true; langAt = p; }
      } catch (e) { m.errors.push(p + ": " + e.message); }
    });

    var model = {
      name: m.name, size: m.size, entries: m.entries, errors: m.errors, skipped: m.skipped,
      parsedWith: R().version || "", classes: classes, byName: {}, classNames: {},
      plugin: plugin, bungee: bungee, velocity: velocity,
      hasConfigFile: hasConfigFile, hasLangFile: hasLangFile, langAt: langAt,
      configKeys: config ? flatten(config) : {}, usedKeys: {},
      maxJava: null, maxJavaAt: "",
      cyrCount: 0, cyrAt: "", colorCodes: 0, colorAt: "", todo: [],
      commandKeys: {}, commandNames: {},
      usesGetConfig: false, getConfigAt: "", usesScheduler: false,
      usesPluginLogger: false, usesJavaLogging: false, javaLogAt: "",
      deprecatedUsed: {}, orphans: [], own: "",
      allStrings: {}, extRefs: [], nms: { n: 0, at: "", sample: "" },
      paper: { n: 0, at: "", sample: "" }, chat: { n: 0, at: "" },
      foliaSched: false, reflectNms: null, rawLibs: [], apiJava: null, depends: [],
      entryList: m.entryList || [], storedCount: 0, hugeEntries: [],
    };

    model.own = ownRoot(classes);
    var referenced = {};
    classes.forEach(function (c) {
      // Зашейденные зависимости лежат в том же дереве, что и свой код (…/libs/…), и по
      // первым двум сегментам пакета от него не отличаются. Здесь смотрим на путь внутри
      // jar: чужой байткод не судим — его автор не этот плагин.
      c.shaded = SHADED_SEG.test(String(c.at || ""));
      c.own = !c.shaded && (!model.own || c.pkg.indexOf(model.own) === 0);
      model.byName[c.name] = c;
      model.classNames[c.name] = 1;
      c.classNames.forEach(function (n) { referenced[n] = 1; });
      if (c.java != null && (model.maxJava == null || c.java > model.maxJava)) { model.maxJava = c.java; model.maxJavaAt = c.at; }
      if (!c.own) return;
      if (c.cyr) { model.cyrCount += c.cyr; if (!model.cyrAt) model.cyrAt = c.at; }
      if (c.colors) { model.colorCodes += c.colors; if (!model.colorAt) model.colorAt = c.at; }
      c.todo.forEach(function (t) { if (model.todo.length < 40) model.todo.push({ at: c.at, text: t }); });
    });

    eachCommand(model, function (name) { model.commandNames[String(name).toLowerCase()] = 1; });

    classes.forEach(function (c) {
      c.referenced = c.innerOf ? true : !!referenced[c.name];
      c.isInner = /\$/.test(String(c.simple || ""));
      c.innerOf = c.name.indexOf("$") >= 0 ? c.name.slice(0, c.name.indexOf("$")) : "";
      c.entry = !!(plugin && plugin.main && dotted(plugin.main) === c.name);
      var flags = { async: false, repeating: false, scheduler: false, cancels: false, rawThreads: 0, shutsDown: false, hasLog: false, hasJavaLog: false };
      c.methods.forEach(function (mm) {
        mm.refs.forEach(function (r) {
          var o = r.o, n = r.n;
          if (/^org\/bukkit\/scheduler\//.test(o)) {
            flags.scheduler = true;
            if (/Async/.test(n)) { flags.async = true; model.usesScheduler = true; }
            if (/runTaskTimer/.test(n)) { flags.repeating = true; model.usesScheduler = true; }
          }
          if (n === "cancel" && /\.craftbukkit|^org\/bukkit\/scheduler\//.test(o)) flags.cancels = true;
          if (o === "java/lang/Thread" && n === "<init>" || /^java\/util\/concurrent\/(ThreadPoolExecutor|Executors|FutureTask)$/.test(o)) flags.rawThreads++;
          if (/^java\/util\/concurrent\/Executors$/.test(o) && /^new\w+Thread/.test(n)) flags.rawThreads++;
          if (n === "shutdown" || n === "shutdownNow") flags.shutsDown = true;
          if (/^org\/bukkit\/plugin\/java\/JavaPlugin$/.test(o) && /^(getConfig|saveConfig|reloadConfig|saveDefaultConfig)$/.test(n)) {
            model.usesGetConfig = true;
            if (!model.getConfigAt) model.getConfigAt = c.at;
          }
          if (/^org\/bukkit\/util\/Logger$/.test(o)) model.usesPluginLogger = true;
          if (o === "java/lang/Thread" && n === "sleep") flags.sleep = true;
        });
        if (!c.own) return;
        if (mm.commandKey) model.commandKeys[mm.commandKey] = { at: c.at, call: c.simple + "." + mm.name };
        if (mm.keys.length) {
          model.usesGetConfig = true;
          if (!model.getConfigAt) model.getConfigAt = c.at;
          mm.keys.forEach(function (k) { if (!model.usedKeys[k]) model.usedKeys[k] = { at: c.at, call: c.simple + "." + mm.name }; });
        }
        if (c.own && mm.noDefault.length && (model.noDefaultKeys || (model.noDefaultKeys = [])).length < 40) {
          mm.noDefault.forEach(function (u) { model.noDefaultKeys.push({ at: c.at, call: c.simple + "." + mm.name + " → " + u.method + "(\"" + u.key + "\")" }); });
        }
        if (hasAnyName(mm.refs, ["getLogger"]) && hasAnyName(mm.refs, ["warning", "info", "severe"])) flags.hasLog = true;
        if (c.own && mm.refs.some(function (r) { return /^java\/util\/logging\//.test(r.o); })) { model.usesJavaLogging = true; if (!model.javaLogAt) model.javaLogAt = c.at; }
      });
      c.async = flags.async;
      c.repeating = flags.repeating;
      c.cancels = flags.cancels;
      c.rawThreads = flags.rawThreads;
      c.shutsDown = flags.shutsDown;
      c.staticPattern = c.fields.some(function (f) { return f.static && /Pattern$/.test(f.type); });
      c.reflectCached = c.fields.some(function (f) { return f.static && /(Method|Field|Constructor)$/.test(f.type); });
    });

    // вложенные классы: «.class» с префиксом родителя
    classes.forEach(function (c) {
      c.innerCount = c.at.indexOf("$") < 0 ? classes.filter(function (x) { return x.at.indexOf(c.at.replace(/\.class$/, "")) === 0 && x.at !== c.at; }).length : 0;
    });

    var dep = {};
    classes.forEach(function (c) {
      c.methods.forEach(function (mm) { if (mm.deprecated && !/^\$/.test(mm.name)) dep[c.name + "." + mm.name] = 1; });
    });
    classes.forEach(function (c) {
      c.methods.forEach(function (mm) {
        mm.refs.forEach(function (r) {
          var k = dotted(r.o) + "." + r.n;
          if (dep[k] && c.name !== dotted(r.o) && Object.keys(model.deprecatedUsed).length < 30 && !model.deprecatedUsed[k]) {
            model.deprecatedUsed[k] = { at: c.at, where: c.simple + "." + mm.name };
          }
        });
      });
    });

    // Правила про код судят только свой код: чужие классы внутри jar — не авторский стиль,
    // а вопрос relocation (для него есть отдельное правило про orphan-классы).
    model.ownClasses = classes.filter(function (c) { return c.own; });
    model.orphans = classes.filter(function (c) {
      return model.own && !c.isInner && c.pkg.indexOf(model.own) !== 0;
    }).slice(0, 40);
    model.libPackages = uniq(model.orphans.map(function (c) { return c.pkg.split(".").slice(0, 2).join("."); })).slice(0, 6);
    if (plugin && plugin.main) model.hasMainClass = !!model.classNames[dotted(plugin.main)];

    /* -------------------------- compat / deps / pack ---------------------------
       Считается одним проходом по своим классам. Чужой байткод зашитой библиотеки
       здесь не судится: вызовы okhttp внутри gson — это не почерк автора плагина. */
    var D_JDK = /^(java|javax|jdk|sun)\./;
    var D_API = /^(org\.bukkit|org\.spigotmc|net\.md_5|com\.destroystokyo|io\.papermc|com\.papermc|org\.papermc|net\.kyori|co\.aikar)/;
    var D_NMS = /^(net\.minecraft|org\.bukkit\.craftbukkit|com\.mojang)/;
    var D_PAPER = /^(io\.papermc|com\.destroystokyo|com\.papermc|org\.papermc|net\.kyori)/;
    // BungeeCord-чат в байткоде живёт под net.md_5.bungee (артефакт называется
    // bungeecord-chat, а пакет — md_5): судить надо по имени пакета, иначе правило
    // никогда не сработает и реальный устаревший API уйдёт в «чужие классы».
    var D_CHAT = /^net\.md_5\.bungee\./;
    var extCnt = {}, STR_LIMIT = 60000;
    function noteExt(d, at, member) {
      d = String(d || "");
      if (!d || D_JDK.test(d) || D_API.test(d) || D_NMS.test(d)) return;
      // Свой код чужим классом не считается. Движок внутри имени класса заменяет
      // «$» на «.», поэтому в пуле у вложенного класса «DropsSub$Page», а в модели
      // «DropsSub.Page» — сверяем обе формы, иначе каждый record давал бы «внешний» класс.
      if (model.classNames[d] || model.classNames[d.replace(/\$/g, ".")]) return;
      if (model.own && (d === model.own || d.indexOf(model.own + ".") === 0)) return;
      if (!/^(org|com|net|io|me|nu|de|co|uk|pl|ca|eu|tk|xyz)\./.test(d)) return;
      var parts = d.split("."), root = parts.slice(0, Math.min(3, parts.length)).join(".");
      if (extCnt[root]) extCnt[root].n++;
      else extCnt[root] = { root: root, n: 1, at: at, sample: d + (member ? "." + member : "") };
    }
    model.ownClasses.forEach(function (c) {
      var ss = c.strings || [];
      for (var si = 0; si < ss.length; si++) {
        if (Object.keys(model.allStrings).length >= STR_LIMIT) break;
        var s0 = String(ss[si] || "");
        if (s0.length > 3 && s0.length < 200) model.allStrings[s0] = c.at;
      }
      (c.classNames || []).forEach(function (d) { noteExt(d, c.at, ""); });
      (c.fields || []).forEach(function (f) { if (f.type) noteExt(f.type, c.at, f.name); });
      c.methods.forEach(function (mm) {
        mm.refs.forEach(function (r) {
          var d = dotted(r.o);
          if (!d) return;
          if (D_NMS.test(d)) {
            model.nms.n++;
            if (!model.nms.at) { model.nms.at = c.at; model.nms.sample = d + "." + r.n; }
          } else if (D_CHAT.test(d)) {
            model.chat.n++;
            if (!model.chat.at) { model.chat.at = c.at; model.chat.sample = d + "." + r.n; }
          }
          if (D_PAPER.test(d)) {
            model.paper.n++;
            if (!model.paper.at) { model.paper.at = c.at; model.paper.sample = d + "." + r.n; }
          }
          if (/^(getGlobalRegionScheduler|getRegionScheduler|getEntityScheduler|getAsyncScheduler)$/.test(String(r.n))) {
            model.foliaSched = true;
          }
          noteExt(d, c.at, r.n);
        });
        if (model.reflectNms) return;
        for (var k = 0; k < mm.strs.length; k++) {
          var s = String(mm.strs[k] || "");
          if (/^(org\.bukkit\.craftbukkit|net\.minecraft|com\.mojang)/.test(s) || /^(getNMS|getHandle|getServer)$/.test(s)) {
            model.reflectNms = { at: c.at, text: c.simple + "." + mm.name + ' → "' + s.slice(0, 60) + '"' };
            break;
          }
        }
      });
    });
    model.extRefs = Object.keys(extCnt).map(function (k) { return extCnt[k]; })
      .sort(function (a, b) { return b.n - a.n; }).slice(0, 12);
    // Библиотеки, которые лежат в jar своими пакетами, а не перемещены relocation'ом.
    model.rawLibs = classes.filter(function (c) { return !c.shaded && !c.own && isLibPackage(c.pkg); });
    model.apiJava = plugin ? minJavaForApi(apiOf(plugin)) : null;
    var depList = [];
    ["depend", "softdepend", "loadbefore"].forEach(function (k) {
      var v = plugin && plugin[k];
      if (!v) return;
      (Array.isArray(v) ? v : [v]).forEach(function (x) {
        if (x && depList.length < 12) depList.push({ key: k, name: String(x) });
      });
    });
    model.depends = depList;
    (model.entryList || []).forEach(function (e) {
      if (!e.method) model.storedCount++;
      if (e.size > 2 * 1024 * 1024 && model.hugeEntries.length < 8) model.hugeEntries.push(e);
    });

    return report(model, opts);
  }

  function hasAnyName(list, names) {
    for (var i = 0; i < list.length; i++) if (names.indexOf(list[i].n) >= 0) return true;
    return false;
  }

  function flatten(obj, prefix, out) {
    out = out || {}; prefix = prefix ? prefix + "." : "";
    Object.keys(obj || {}).forEach(function (k) {
      var v = obj[k];
      if (v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length) flatten(v, prefix + k, out);
      else out[prefix + k] = 1;
    });
    return out;
  }

  /** «Своё» пространство имён: самый частый корень пакета среди классов. */
  function ownRoot(list) {
    var cnt = {};
    list.forEach(function (c) {
      var parts = String(c.pkg || "").split(".");
      var root = parts.slice(0, Math.min(2, parts.length)).join(".");
      if (!root) return;
      cnt[root] = (cnt[root] || 0) + 1;
    });
    var best = "", n = 0;
    Object.keys(cnt).forEach(function (k) { if (cnt[k] > n) { n = cnt[k]; best = k; } });
    return best;
  }
  function isLibPackage(pkg) {
    return /^(com|org|net|io)\.(google|apache|fasterxml|jetbrains|mysql|sqlite|minecraft|mojang|kyori|adventure|dimdev|sk89q|IgniteRealtime)/.test(pkg || "");
  }

  /* ------------------------------------------------------------------------ балл */

  // Балл считается НЕ как «100 минус сумма всех снятий»: при пяти десятках
  // правил это обнуляет любой нормальный плагин. Сначала каждая категория
  // получает свою оценку 100 − снятое, но не ниже (100 − CAT_CAP). Затем они
  // усредняются с весом (важность категории), и сверху вычитается отдельный
  // штраф за найдённые ошибки уровня bad — чтобы одна настоящая проблема
  // тонула не в десятках мелочей, а была видна.
  var CAT_W = { yml: 1.2, cfg: 1.0, shape: 0.8, err: 1.2, thread: 1.0, perf: 0.8, compat: 1.1, deps: 0.9, pack: 0.6 };

  function report(m, opts) {
    opts = opts || {};
    var prof = PROFILE_BY_ID[opts.profile] || PROFILE_BY_ID.normal;
    // Какие категории участвуют: opts.cats принимает и список id, и карту {yml:1,…}.
    // Выключенная категория не судится вовсе — её правила даже не запускаются.
    var want = null;
    if (Array.isArray(opts.cats) && opts.cats.length) {
      want = {}; opts.cats.forEach(function (id) { want[id] = 1; });
    } else if (opts.cats && typeof opts.cats === "object") {
      want = {}; Object.keys(opts.cats).forEach(function (id) { if (opts.cats[id]) want[id] = 1; });
    }
    var on = {}, cats = [];
    CATS.forEach(function (c) {
      on[c.id] = !want || want[c.id] ? 1 : 0;
      if (on[c.id]) cats.push(c);
    });
    if (!cats.length) { cats = CATS.slice(); CATS.forEach(function (c) { on[c.id] = 1; }); }

    var findings = [], fired = {}, slot = {};
    function add(id, at, text, extra) {
      var r = RULE_BY_ID[id];
      if (!r || !on[r.cat]) return;
      fired[id] = (fired[id] || 0) + 1;
      var key = id + "@" + (at || "");
      var dup = slot[key];
      if (dup) { dup.n++; return; }
      if (findings.length < (opts.findingLimit || 500)) {
        var f = {
          rule: id, cat: r.cat, level: r.level, title: r.title, why: r.why, fix: r.fix,
          weight: r.weight, at: at || "", text: text || "", extra: extra || "", n: 1,
          noScore: prof.levels[r.level] ? 0 : 1,   // в «только критическое» справки видны, но балл не двигают
        };
        slot[key] = f;
        findings.push(f);
      }
    }
    RULES.forEach(function (r) {
      if (!on[r.cat]) return;
      try { r.run(m, add); }
      catch (e) { m.errors.push("правило " + r.id + ": " + (e && e.message || e)); }
    });

    var lost = 0, byCat = {}, lostBad = 0, counts = { bad: 0, warn: 0, info: 0 }, noScore = 0;
    Object.keys(fired).forEach(function (id) {
      var r = RULE_BY_ID[id];
      if (!prof.levels[r.level]) { return; }
      var d = Math.min(r.weight * fired[id], r.cap) * prof.mult;
      lost += d;
      byCat[r.cat] = (byCat[r.cat] || 0) + d;
      if (r.level === "bad") lostBad += d;
    });
    findings.forEach(function (f) { counts[f.level]++; if (f.noScore) noScore++; });

    function catScore(id) {
      return Math.round(Math.max(0, 100 - Math.min(byCat[id] || 0, prof.catCap)) * 10) / 10;
    }
    var acc = 0, wsum = 0;
    cats.forEach(function (c) {
      var w = CAT_W[c.id] || 1;
      acc += catScore(c.id) * w;
      wsum += w;
    });
    var score = Math.round(Math.max(0, acc / wsum - Math.min(prof.badCap, lostBad * prof.badStep)) * 10) / 10;
    var groups = cats.map(function (c) {
      var list = findings.filter(function (f) { return f.cat === c.id; });
      return {
        id: c.id, title: c.title, note: c.note, short: c.short || c.title, lost: Math.round((byCat[c.id] || 0) * 10) / 10,
        score: catScore(c.id), weight: CAT_W[c.id] || 1,
        bad: list.filter(function (f) { return f.level === "bad"; }).length,
        warn: list.filter(function (f) { return f.level === "warn"; }).length,
        info: list.filter(function (f) { return f.level === "info"; }).length,
        findings: list,
      };
    });
    var applicable = RULES.filter(function (r) { return on[r.cat]; }).length;

    return {
      name: m.name, size: m.size, entries: m.entries, errors: m.errors, skipped: m.skipped,
      parsedWith: m.parsedWith, version: VERSION,
      profile: { id: prof.id, title: prof.title, note: prof.note, mult: prof.mult, catCap: prof.catCap },
      catsOff: CATS.filter(function (c) { return !on[c.id]; }).map(function (c) { return c.id; }),
      stats: {
        classes: m.classes.length, ownClasses: (m.ownClasses || []).length,
        shaded: m.classes.filter(function (c) { return c.shaded; }).length,
        entries: m.entries, skipped: m.skipped, own: m.own, maxJava: m.maxJava,
        methods: m.classes.reduce(function (a, c) { return a + c.methods.length; }, 0),
        fields: m.classes.reduce(function (a, c) { return a + c.fields.length; }, 0),
        catches: m.classes.reduce(function (a, c) { return a + c.methods.reduce(function (b, mm) { return b + mm.catches.length; }, 0); }, 0),
        extRoots: (m.extRefs || []).length, nms: (m.nms || {}).n || 0,
      },
      plugin: m.plugin ? {
        name: m.plugin.name, version: m.plugin.version, main: m.plugin.main,
        apiVersion: apiOf(m.plugin), commands: Object.keys(m.plugin.commands || {}).length,
        permissions: Object.keys(m.plugin.permissions || {}).length,
      } : (m.bungee || m.velocity ? { name: (m.bungee || m.velocity).name, version: (m.bungee || m.velocity).version, main: (m.bungee || m.velocity).main, apiVersion: "", commands: 0, permissions: 0 } : null),
      score: score, lost: Math.round(lost * 10) / 10, grade: grade(score), level: gradeLevel(score),
      counts: counts, noScore: noScore, groups: groups, findings: findings, limits: LIMITS.slice(),
      rules: { total: applicable, fired: Object.keys(fired).length },
    };
  }

  function grade(s) {
    return s >= 90 ? "чисто" : s >= 75 ? "нормально" : s >= 55 ? "есть что править" : s >= 35 ? "сыровато" : "нужен разбор";
  }
  function gradeLevel(s) { return s >= 90 ? "ok" : s >= 75 ? "info" : s >= 55 ? "warn" : "bad"; }

  /* ------------------------------------------------------------- полный проход */

  /** u8 — байты jar'а; opts — {classLimit, findingLimit, progress(done,total)}. */
  function review(u8, name, opts) {
    opts = opts || {};
    var sess = begin(name || "jar", opts);
    try { walk(u8, sess, opts); }
    catch (e) {
      var rep = sess.finish();
      rep.errors.push("ZIP: " + e.message);
      rep.grade = "архив не читается";
      rep.level = "bad";
      return rep;
    }
    return sess.finish();
  }

  /** Чтёт архив и докладывает в сессию; вынесено, чтобы UI шёл теми же путями чанками. */
  function walk(u8, sess, opts) {
    var list = R().readZipIndex(u8);
    sess.meta({ size: u8.length, entries: list.length });
    var limit = opts.classLimit || 5000;
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (opts.progress && i % 100 === 0) { try { opts.progress(i, list.length); } catch (x) { } }
      if (e.dir) continue;
      sess.addEntry({ name: String(e.name), size: e.usize || 0, csize: e.csize || 0, method: e.method || 0 });
      var p = String(e.name), lower = p.toLowerCase();
      var isClass = /\.class$/.test(lower);
      var isText = /^(plugin\.yml|bungee\.yml|velocity-plugin\.json|config\.yml)$/i.test(p) ||
        /(^|\/)config\.yml$/i.test(lower) || /messages[^\/]*\.ya?ml$/i.test(lower) ||
        /(^|\/)lang\//i.test(lower) || /\.(properties|yml|json)$/i.test(lower);
      if (!isClass && !isText) continue;
      if (e.encrypted) { sess.error(p + ": зашифрованная запись ZIP"); continue; }
      var bytes;
      try { bytes = entryBytes(u8, e); } catch (err) { sess.error(p + ": " + err.message); continue; }
      if (isClass) {
        if (sess.model.classes.length >= limit) { sess.model.skipped++; continue; }
        sess.addClass(bytes, p);
      } else {
        sess.addText(p, textOf(bytes));
      }
    }
    if (opts.progress) { try { opts.progress(list.length, list.length); } catch (x) { } }
  }

  function entryBytes(u8, e) {
    var at = R().localDataOffset(u8, e);
    var raw = u8.subarray(at, at + e.csize);
    if (!e.csize && !e.usize) return new Uint8Array(0);
    return e.method === 0 ? raw : R().inflateRaw(raw);
  }
  function textOf(bytes) {
    try { return new TextDecoder("utf-8", { fatal: false }).decode(bytes); } catch (e) { return ""; }
  }

  /* ------------------------------------------------------------------ отчёт md */

  function toMarkdown(rep) {
    if (!rep) return "";
    var L = [];
    L.push("# Разбор на качество: " + rep.name);
    L.push("");
    L.push("**Балл " + rep.score + " из 100 — " + rep.grade + ".** Профиль: " +
      ((rep.profile || {}).title || "обычный") + ". Это среднее оценок " +
      (rep.groups || []).length + " категорий (вес: plugin.yml и ошибки выше) минус штраф за найденные ошибки." +
      " Найдено: " + rep.counts.bad + " критично, " + rep.counts.warn + " замечаний, " + rep.counts.info + " к сведению" +
      (rep.noScore ? " (" + rep.noScore + " справок в этом профиле на балл не влияют)" : "") + "." +
      " Классов " + (rep.stats.classes || 0) + " (своих " + (rep.stats.ownClasses || 0) + "), методов " + (rep.stats.methods || 0) +
      ", обработчиков исключений " + (rep.stats.catches || 0) + ". Правил сработало " +
      rep.rules.fired + " из " + rep.rules.total + ". Движок " + rep.parsedWith + ".");
    if ((rep.catsOff || []).length) {
      L.push("");
      L.push("Не участвовало в балле (категории выключены): " + rep.catsOff.join(", ") + ".");
    }
    if (rep.plugin) {
      L.push("");
      L.push("plugin.yml: **" + (rep.plugin.name || "?") + "** " + (rep.plugin.version || "?") +
        ", main `" + (rep.plugin.main || "—") + "`, api-version `" + (rep.plugin.apiVersion || "—") +
        "`, команд " + rep.plugin.commands + ", прав " + rep.plugin.permissions + ".");
    }
    L.push("");
    L.push("## Что видно и чего не видно");
    L.push("");
    (rep.limits || LIMITS).forEach(function (t) { L.push("- " + t); });
    (rep.groups || []).forEach(function (g) {
      if (!g.findings.length) return;
      L.push("");
      L.push("## " + g.title + " — " + g.score + " из 100 (снято " + g.lost + ")");
      L.push("");
      L.push("| находка | где | detail |");
      L.push("| --- | --- | --- |");
      g.findings.forEach(function (f) {
        L.push("| **" + f.title + "**" + (f.n > 1 ? " ×" + f.n : "") + " · " + f.level +
          " | `" + f.at + "` | " + [f.text, f.extra].filter(Boolean).join(" — ") + " |");
      });
      L.push("");
      L.push("Как чинить:");
      var seen = {};
      g.findings.forEach(function (f) {
        if (seen[f.title]) return;
        seen[f.title] = 1;
        L.push("- " + f.title + " — " + f.fix);
      });
    });
    if ((rep.errors || []).length) {
      L.push("");
      L.push("## Что не разобралось");
      L.push("");
      rep.errors.slice(0, 20).forEach(function (e) { L.push("- " + e); });
    }
    return L.join("\n");
  }

  /* --------------------------------------------------------------- сравнение */

  /**
   * Таблица по нескольким отчётам: ряды сортированы по баллу, по каждой категории
   * видно свою оценку. Функция чистая — ей можно сравнить хоть два jar, хоть один
   * jar в двух профилях, хоть пять отчётов из истории сессии.
   */
  function compare(list) {
    var reps = (list || []).filter(function (r) { return r && typeof r.score === "number"; });
    if (!reps.length) return null;
    var seenCat = {};
    reps.forEach(function (r) {
      (r.groups || []).forEach(function (g) { seenCat[g.id] = 1; });
    });
    var cats = CATS.filter(function (c) { return seenCat[c.id]; });
    var rows = reps.map(function (r) {
      var by = {};
      (r.groups || []).forEach(function (g) { by[g.id] = g.score; });
      return {
        name: r.name, score: r.score, grade: r.grade, level: r.level, lost: r.lost,
        size: r.size, entries: r.entries, profile: (r.profile || {}).title || "обычный",
        profileId: (r.profile || {}).id || "normal",
        counts: r.counts, findings: (r.findings || []).length,
        classes: (r.stats || {}).ownClasses || 0, allClasses: (r.stats || {}).classes || 0,
        errors: (r.errors || []).length, by: by, rep: r,
      };
    }).sort(function (a, b) { return b.score - a.score || a.name.localeCompare(b.name); });
    var scores = rows.map(function (r) { return r.score; });
    return {
      rows: rows,
      cats: cats.map(function (c) { return { id: c.id, title: c.title, short: c.short || c.title }; }),
      best: rows[0].name, worst: rows[rows.length - 1].name,
      spread: Math.round((scores[0] - scores[scores.length - 1]) * 10) / 10,
      avg: Math.round(scores.reduce(function (a, b) { return a + b; }, 0) / scores.length * 10) / 10,
      profiles: uniq(rows.map(function (r) { return r.profile; })),
    };
  }

  function compareMarkdown(cmp) {
    if (!cmp) return "";
    var L = [];
    L.push("# Сравнение разборов: " + cmp.rows.length + " архив" + (cmp.rows.length === 1 ? "" : "а"));
    L.push("");
    L.push("| плагин | балл | профиль | " + cmp.cats.map(function (c) { return c.title; }).join(" | ") + " |");
    L.push("| --- | --- | --- |" + cmp.cats.map(function () { return " --- |"; }).join(""));
    cmp.rows.forEach(function (r) {
      L.push("| **" + r.name + "** | " + r.score + " (" + r.grade + ") | " + r.profile + " | " +
        cmp.cats.map(function (c) { return r.by[c.id] == null ? "—" : r.by[c.id]; }).join(" | ") + " |");
    });
    L.push("");
    L.push(cmp.rows.length > 1
      ? "Разброс " + cmp.spread + " балла: лучше всех — " + cmp.best + ", хуже — " + cmp.worst + ". Средний " + cmp.avg + "."
      : "Разобран один архив — " + cmp.best + ", балл " + cmp.avg + ". Добавьте второй, чтобы сравнить.");
    return L.join("\n");
  }

  var VERSION = "0.2.1-revReady";

  return {
    CATS: CATS, RULES: RULES, RULE_BY_ID: RULE_BY_ID, LIMITS: LIMITS,
    PROFILES: PROFILES, PROFILE_BY_ID: PROFILE_BY_ID, CAT_W: CAT_W,
    begin: begin, walk: walk, review: review, facts: facts, toMarkdown: toMarkdown,
    compare: compare, compareMarkdown: compareMarkdown,
    minJavaForApi: minJavaForApi, flatten: flatten, ownRoot: ownRoot, grade: grade, entryBytes: entryBytes,
    version: VERSION,
  };
});
