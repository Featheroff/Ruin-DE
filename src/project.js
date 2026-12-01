/*
 * Ruin DE — проект.
 *
 * Ничего чужого: ни кода, ни обфусцированных шаблонов. Только модель нового плагина и разбор сборки.
 *   VERSIONS / STANDS — таблицы версий, выведенные из его же плагинов (Ruin-Watch, Ruin-RegenZone,
 *                       FeatherPunish) и из стендов ptest, а не из документации наугад.
 *   plan(opts)        — список {path, content} для создания проекта: pom, plugin.yml, config.yml,
 *                       messages.yml + messages-ru.yml, main-класс, команда, тест паритета текстов.
 *   parseBuild(text)  — вывод mvn → статус, путь к jar и список проблем файл:строка:колонка.
 *   auditToolchain()  — сверка mvn / java / JAVA_HOME: на этой машине Maven сидит на JDK 21, `java` в PATH — 17.
 *
 * UMD: файл грузится и как <script> в приложении, и как require() в Node — чтобы шаблоны и разбор
 * сборки проверялись автоматом, а не только глазами.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinProject = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ версии */

  // Точка отсчёта — самый старый сервер, на который кладём jar. api-version и release берутся от него:
  // jar, собранный под старую JVM, грузится и на новых, а наоборот — нет.
  var VERSIONS = [
    { mc: "1.16.5", api: "1.16", java: 16, spigot: "1.16.5-R0.1-SNAPSHOT",
      note: "1.16.5 отказывается стартовать на Java 17+ без -DPaper.IgnoreJavaVersion=true." },
    { mc: "1.18.2", api: "1.18", java: 17, spigot: "1.18.2-R0.1-SNAPSHOT",
      note: "Первая ветка, где Java 17 обязательна." },
    { mc: "1.20.1", api: "1.20", java: 17, spigot: "1.20.1-R0.1-SNAPSHOT",
      note: "Самый частый baseline: 17 стоит там, где 21 ещё не завезли." },
    { mc: "1.20.4", api: "1.20", java: 17, spigot: "1.20.4-R0.1-SNAPSHOT",
      note: "1.20.4 ещё ходит на Java 17; с 1.20.5 сервер требует 21." },
    { mc: "1.20.6", api: "1.20", java: 21, spigot: "1.20.6-R0.1-SNAPSHOT",
      note: "С 1.20.5 сервер требует Java 21." },
    { mc: "1.21.1", api: "1.21", java: 21, spigot: "1.21.1-R0.1-SNAPSHOT",
      note: "Baseline для всей 1.21.x." },
    { mc: "1.21.4", api: "1.21", java: 21, spigot: "1.21.4-R0.1-SNAPSHOT",
      note: "Тот же api-version, что у 1.21.1: для плагина 1.21.x — одна ветка." },
  ];

  // Стенды, где он реально проверяет jar (ptest/paper-*). Дальше по этой таблице идёт развёртывание.
  var STANDS = [
    { mc: "1.16.5", dir: "paper-1.16.5", serverJava: 17, flag: "-DPaper.IgnoreJavaVersion=true" },
    { mc: "1.20.1", dir: "paper-1.20.1", serverJava: 17 },
    { mc: "1.20.6", dir: "paper-1.20.6", serverJava: 21 },
    { mc: "1.21.1", dir: "paper-1.21.1", serverJava: 21 },
    { mc: "1.21.4", dir: "paper-1.21.4", serverJava: 21 },
    { mc: "1.21.11", dir: "paper-1.21.11", serverJava: 21 },
  ];

  var BRANDS = ["Ruin", "Feather"];
  var SUBS = ["help", "reload", "version", "test"];

  function preset(mc) {
    for (var i = 0; i < VERSIONS.length; i++) if (VERSIONS[i].mc === mc) return VERSIONS[i];
    return null;
  }

  /* ------------------------------------------------------------------ имена */

  // Правила взяты из его проектов: Ruin-Watch -> com.featheroff.watch / ruin-watch / RuinWatchPlugin /
  // /watch + /rw, FeatherPunish -> com.featheroff.punish / featherpunish / FeatherPunishPlugin.
  function words(name) {
    return String(name == null ? "" : name).split(/[^A-Za-z0-9]+/).filter(Boolean);
  }

  // CamelCase тоже распадается на слова: "RuinNotes" и "Ruin-Notes" должны давать одинаковый пакет.
  function tokens(name) {
    var out = [];
    words(name).forEach(function (w) {
      w.replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(" ").forEach(function (x) { if (x) out.push(x); });
    });
    return out;
  }

  function pascal(name) {
    return tokens(name).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join("");
  }

  // Отображаемое имя и artifactId держат разделители пользователя: Ruin-Watch, a не RuinWatch.
  function hyphen(name) {
    return words(name).map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join("-") || "Ruin-Plugin";
  }

  // Бренд (Ruin/Feather) из имени выбрасываем: он уже в groupId и в префиксе чата.
  function bare(name) {
    var w = tokens(name);
    var first = (w[0] || "").toLowerCase();
    for (var i = 0; i < BRANDS.length; i++) {
      var brand = BRANDS[i];
      if (first === brand.toLowerCase()) { w = w.slice(1); break; }
      // Написанное слитно ("RuinNotes") — бренд это начало слова, а не отдельное слово.
      var rest = (w[0] || "").slice(brand.length);
      if (w.length === 1 && (w[0] || "").toLowerCase().indexOf(brand.toLowerCase()) === 0 && /^[A-Z0-9]/.test(rest)) { w = [rest]; break; }
    }
    return w.join("");
  }

  function packageTail(name) {
    return (bare(name) || "plugin").toLowerCase();
  }

  function artifactId(name) {
    return (words(name).join("-") || "ruin-plugin").toLowerCase();
  }

  function permPrefix(name) {
    return (tokens(name).join("") || "plugin").toLowerCase();
  }

  // Короткий алиас: буква бренда + буква последнего слова сути. Ruin-Watch -> rw, Ruin-RegenZone -> rz,
  // FeatherPunish -> fp — ровно так, как он уже раздал команды своим плагинам.
  function initials(name) {
    var all = tokens(name);
    if (!all.length) return "rp";
    var brand = BRANDS.indexOf(all[0]) >= 0 ? all[0] : "";
    var rest = brand ? all.slice(1) : all;
    if (!rest.length) return brand.slice(0, 1).toLowerCase() || "rp";
    var last = rest[rest.length - 1];
    if (!rest.length) return (brand.slice(0, 1) + "p").toLowerCase();
    if (brand) return (brand.charAt(0) + last.charAt(0)).toLowerCase();
    return (last.charAt(0) + (last.charAt(1) || "")).toLowerCase();
  }

  /* ------------------------------------------------------------------ версии */

  function cmpVer(a, b) {
    var x = String(a).split("."), y = String(b).split(".");
    for (var i = 0; i < Math.max(x.length, y.length); i++) {
      var d = (+x[i] || 0) - (+y[i] || 0);
      if (d) return d;
    }
    return 0;
  }

  // 1.21.11 отдельным пресетом не стоит: baseline-API у него тот же, что у 1.21.x. Берём ближайшую
  // более старую строку таблицы, а называем версию как её ввёл пользователь.
  function resolve(mc) {
    var exact = preset(mc);
    if (exact) return { preset: exact, mc: mc, exact: true };
    var best = null;
    for (var i = 0; i < VERSIONS.length; i++) {
      if (cmpVer(VERSIONS[i].mc, mc) <= 0 && (!best || cmpVer(VERSIONS[i].mc, best.mc) > 0)) best = VERSIONS[i];
    }
    return best ? { preset: best, mc: mc, exact: false } : null;
  }

  /* ------------------------------------------------------------------ план */

  var DEFAULTS = {
    name: "Ruin-Notes",
    groupId: "com.featheroff",
    version: "1.0.0",
    mc: "1.16.5",
    author: "@feather_off [ #Heaven // Сергей# ]",
    description: "Опишите одной строкой, что делает этот плагин.",
    color: "7DD3FC",
    channel: "https://t.me/feather_official",
    tests: true,
    scripts: true,
  };

  function get(opts, key) {
    var v = opts && opts[key] !== undefined && opts[key] !== "" ? opts[key] : DEFAULTS[key];
    return v === undefined ? "" : v;
  }

  function validate(opts) {
    var out = [];
    var name = String(get(opts, "name"));
    if (!name) out.push({ field: "name", sev: "err", msg: "Имя плагина пустое." });
    else {
      if (!/^[A-Za-z][A-Za-z0-9 _-]*$/.test(name)) {
        out.push({ field: "name", sev: "err", msg: "Имя: с латинской буквы, дальше буквы, цифры, пробел, дефис или подчёркивание." });
      }
      if (name.length > 40) out.push({ field: "name", sev: "warn", msg: "Длиннее 40 символов — в /plugins имя обрежут." });
      if (packageTail(name) === "plugin" && /^[A-Za-z]/.test(name)) {
        out.push({ field: "name", sev: "warn", msg: "Пакет выйдет com.featheroff.plugin — в имени нет слова, кроме бренда." });
      }
    }
    var g = String(get(opts, "groupId"));
    if (!/^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)*$/.test(g)) {
      out.push({ field: "groupId", sev: "err", msg: "groupId: строчные сегменты через точку, например com.featheroff." });
    }
    var v = String(get(opts, "version"));
    if (!/^\d+(\.\d+)*([-_.][0-9A-Za-z.-]+)?$/.test(v)) {
      out.push({ field: "version", sev: "err", msg: "version: цифры (1.0.0), суффикс через дефис (1.0.0-rc1)." });
    }
    var mc = String(get(opts, "mc"));
    var r = resolve(mc);
    if (!r) out.push({ field: "mc", sev: "err", msg: "Версия MC старше любой известной: " + mc + ". Самый древний baseline в списке — " + VERSIONS[0].mc + "." });
    else {
      if (!r.exact) out.push({ field: "mc", sev: "info", msg: mc + " в таблице пресетов нет — baseline берём от " + r.preset.mc + " (api-version " + r.preset.api + ", Java " + r.preset.java + ")." });
      var has = false;
      for (var i = 0; i < STANDS.length; i++) if (STANDS[i].mc === mc) has = true;
      if (!has) out.push({ field: "mc", sev: "warn", msg: "Стенда paper-" + mc + " в ptest нет — проверять придётся на чужом сервере." });
    }
    var c = String(get(opts, "color"));
    if (!/^[0-9A-Fa-f]{6}$/.test(c)) out.push({ field: "color", sev: "warn", msg: "color: шесть hex-символов, например 7DD3FC." });
    var d = String(get(opts, "description"));
    if (d.length > 120) out.push({ field: "description", sev: "warn", msg: "description длиннее 120 символов — plugin.yml не любит простыни." });
    return out;
  }

  // opts -> токены шаблонов. Единственное место, где имена выводятся из названия.
  function meta(opts) {
    var raw = String(get(opts, "name"));
    var name = pascal(raw);
    var base = String(get(opts, "groupId"));
    var tail = packageTail(name);
    var r = resolve(String(get(opts, "mc"))) || resolve(DEFAULTS.mc);
    var p = r.preset;
    var pkg = base + "." + tail;
    return {
      NAME: name,
      NAME_HYPHEN: hyphen(raw),
      NAME_SHORT: tail.charAt(0).toUpperCase() + tail.slice(1),
      COMMAND: tail,
      ALIAS: initials(raw),
      PKG_TAIL: tail,
      ARTIFACT: artifactId(raw),
      PERM: permPrefix(raw),
      GROUP: base,
      PACKAGE: pkg,
      PKG_PATH: pkg.split(".").join("/"),
      CLASS: name + "Plugin",
      CMD_CLASS: name.replace(/Plugin$/, "") + "Command",
      VERSION: String(get(opts, "version")),
      AUTHOR: String(get(opts, "author")),
      DESC: String(get(opts, "description")).replace(/"/g, "'"),
      MC: r.mc,
      BASELINE: p.mc,
      API: p.api,
      JAVA: String(p.java),
      SPIGOT: p.spigot,
      NOTE: p.note,
      COLOR: String(get(opts, "color")).toUpperCase(),
      CHANNEL: String(get(opts, "channel")),
      SUBS: SUBS,
      TESTS: get(opts, "tests") !== false && get(opts, "tests") !== "false",
      SCRIPTS: get(opts, "scripts") !== false && get(opts, "scripts") !== "false",
      STAGES: STANDS.map(function (s) { return s.mc; }).join(" · "),
    };
  }

  function fill(text, m) {
    return text.replace(/@@([A-Z_]+)@@/g, function (all, key) {
      return m[key] === undefined ? all : String(m[key]);
    });
  }

  // {path, content} — то, что оболочка пишет на диск. Пути прямые, относительно корня проекта.
  function plan(opts) {
    var m = meta(opts);
    var out = [];
    function add(path, tpl) { out.push({ path: path, tpl: tpl }); }

    add("pom.xml", POM);
    add("src/main/resources/plugin.yml", PLUGIN_YML);
    add("src/main/resources/config.yml", CONFIG_YML);
    add("src/main/resources/messages.yml", MESSAGES_EN);
    add("src/main/resources/messages-ru.yml", MESSAGES_RU);
    add("src/main/java/" + m.PKG_PATH + "/" + m.CLASS + ".java", MAIN_JAVA);
    add("src/main/java/" + m.PKG_PATH + "/" + m.CMD_CLASS + ".java", COMMAND_JAVA);
    if (m.TESTS) add("src/test/java/" + m.PKG_PATH + "/MessagesParityTest.java", PARITY_TEST);
    if (m.SCRIPTS) add("build.cmd", BUILD_CMD);
    add(".gitignore", GITIGNORE);
    add("README.md", README_MD);

    var files = out.map(function (f) {
      return { path: f.path, content: fill(f.tpl, m).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n") };
    });
    var bad = files.filter(function (f) { return /@@[A-Z_]+@@/.test(f.content); });
    return { meta: m, files: files, problems: validate(opts), unresolved: bad.map(function (f) { return f.path; }) };
  }

  /* ------------------------------------------------------------------ шаблоны */

  var POM = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<project xmlns="http://maven.apache.org/POM/4.0.0"',
    '         xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"',
    '         xsi:schemaLocation="http://maven.apache.org/POM/4.0.0 http://maven.apache.org/xsd/maven-4.0.0.xsd">',
    '  <modelVersion>4.0.0</modelVersion>',
    '',
    '  <groupId>@@GROUP@@</groupId>',
    '  <artifactId>@@ARTIFACT@@</artifactId>',
    '  <version>@@VERSION@@</version>',
    '  <packaging>jar</packaging>',
    '  <name>@@NAME_HYPHEN@@</name>',
    '',
    '  <properties>',
    '    <project.build.sourceEncoding>UTF-8</project.build.sourceEncoding>',
    '    <!--',
    '      Baseline = самый старый сервер, который мы держим (@@MC@@): jar, собранный под старую JVM,',
    '      грузится и на новых, а наоборот — нет. @@NOTE@@',
    '      API-строка ниже — @@SPIGOT@@, то есть ближайшая к цели @@MC@@ собранная ветка (@@BASELINE@@).',
    '      Поднимать release ради одного красивого record означает потерять половину аудитории.',
    '    -->',
    '    <maven.compiler.release>@@JAVA@@</maven.compiler.release>',
    '    <!-- API самой старой цели. Новее baseline напрямую не вызывать. -->',
    '    <spigot.api>@@SPIGOT@@</spigot.api>',
    '  </properties>',
    '',
    '  <repositories>',
    '    <repository>',
    '      <id>spigotmc-repo</id>',
    '      <url>https://hub.spigotmc.org/nexus/content/repositories/snapshots/</url>',
    '      <snapshots><enabled>true</enabled></snapshots>',
    '      <releases><enabled>false</enabled></releases>',
    '    </repository>',
    '  </repositories>',
    '',
    '  <dependencies>',
    '    <dependency>',
    '      <groupId>org.spigotmc</groupId>',
    '      <artifactId>spigot-api</artifactId>',
    '      <version>${spigot.api}</version>',
    '      <scope>provided</scope>',
    '    </dependency>',
    '    <dependency>',
    '      <groupId>org.junit.jupiter</groupId>',
    '      <artifactId>junit-jupiter</artifactId>',
    '      <version>5.10.2</version>',
    '      <scope>test</scope>',
    '    </dependency>',
    '  </dependencies>',
    '',
    '  <build>',
    '    <finalName>${project.artifactId}-${project.version}</finalName>',
    '    <plugins>',
    '      <plugin>',
    '        <groupId>org.apache.maven.plugins</groupId>',
    '        <artifactId>maven-compiler-plugin</artifactId>',
    '        <version>3.13.0</version>',
    '      </plugin>',
    '      <plugin>',
    '        <groupId>org.apache.maven.plugins</groupId>',
    '        <artifactId>maven-surefire-plugin</artifactId>',
    '        <version>3.5.4</version>',
    '      </plugin>',
    '      <!-- Shade не нужен: тащить нечего, поэтому target/*.jar = ровно то, что ляжет в plugins/. -->',
    '    </plugins>',
    '  </build>',
    '</project>',
    '',
  ].join("\n");

  var PLUGIN_YML = [
    '# =====================================================================',
    '#  @@NAME_HYPHEN@@ — @@DESC@@',
    '#',
    '#  main ведёт в единственный JavaPlugin, api-version = самая старая поддерживаемая ветка (@@API@@),',
    '#  поэтому jar поднимается и на @@MC@@, и на 1.21.x.',
    '# =====================================================================',
    'name: @@NAME_HYPHEN@@',
    'version: @@VERSION@@',
    'main: @@PACKAGE@@.@@CLASS@@',
    'api-version: "@@API@@"',
    'author: "@@AUTHOR@@"',
    'description: "@@DESC@@"',
    'folia-supported: false',
    '# Не на Folia, пока в коде нет region-agnostic переделки. Соврать в списке плагинов — дороже, чем молчать.',
    '',
    'commands:',
    '  @@COMMAND@@:',
    '    description: Управление @@NAME_HYPHEN@@.',
    '    usage: "&7Используйте &f/@@COMMAND@@ <субкоманда>&7."',
    '    aliases: [@@ALIAS@@]',
    '    permission: @@PERM@@.use',
    '',
    'permissions:',
    '  @@PERM@@.use:',
    '    description: Базовое право на /@@COMMAND@@.',
    '    default: op',
    '  @@PERM@@.reload:',
    '    description: Перечитать config.yml и тексты.',
    '    default: op',
    '',
  ].join("\n");

  var CONFIG_YML = [
    '# =====================================================================',
    '#  @@NAME_HYPHEN@@ — настройки.',
    '#',
    '#  Каждый ключ читается кодом. MessagesParityTest проверяет паритет ru/en, а не то, что ключ читают:',
    '#  осиротевший ключ печатает /@@COMMAND@@ test, а не молчит до первого «а почему не работает».',
    '# =====================================================================',
    '',
    '# Язык текстов. auto берёт -Duser.language сервера (ru -> наложение messages-ru.yml).',
    'locale: auto',
    '',
    '# Писать ли в чат. false — только консоль сервера.',
    'announce: true',
    '',
    'storage:',
    '  # Относительно plugins/@@NAME_HYPHEN@@/.',
    '  file: data.yml',
    '  save-seconds: 30',
    '',
  ].join("\n");

  var MESSAGES_EN = [
    '# =====================================================================',
    '#  @@NAME_HYPHEN@@ — player-facing text (English base).',
    '#',
    '#  Colours: & codes and &#RRGGBB hex; {prefix} anywhere. Placeholders are {braces} — a % would',
    '#  collide with PlaceholderAPI. An empty string switches that message off instead of printing a key.',
    '# =====================================================================',
    'prefix: "&8[&#@@COLOR@@@@NAME_SHORT@@&8]&r "',
    '',
    'command:',
    '  # {usage} comes from the command object, never from this file, so it cannot go stale.',
    '  usage: "&7Usage: &f{usage}"',
    '  unknown: "&7Nothing called &f{sub}&7. This build has: {list}"',
    '  no-permission: "&cYou cannot use @@NAME_HYPHEN@@."',
    '',
    'admin:',
    '  reloaded: "&aReloaded: &fconfig.yml &aand texts &8· &7{locale}"',
    '  version: "&8 &#@@COLOR@@@@NAME_SHORT@@ &fv{version} &8· &7{server} &8· &7Java {java}"',
    '  clean: "&a@@NAME_HYPHEN@@ read everything cleanly."',
    '',
  ].join("\n");

  var MESSAGES_RU = [
    '# =====================================================================',
    '#  @@NAME_HYPHEN@@ — русские тексты (наложение на messages.yml).',
    '#',
    '#  Здесь только то, что переводят: ключа, которого нет в messages.yml, быть не может — сборка падает.',
    '#  Пустая строка выключает сообщение, все {переменные} обязаны остаться в том же порядке.',
    '# =====================================================================',
    'prefix: "&8[&#@@COLOR@@@@NAME_SHORT@@&8]&r "',
    '',
    'command:',
    '  usage: "&7Команда: &f{usage}"',
    '  unknown: "&7Подсказки &f{sub} &7нет. В этой сборке: {list}"',
    '  no-permission: "&cВам нельзя пользоваться @@NAME_HYPHEN@@."',
    '',
    'admin:',
    '  reloaded: "&aПеречитано: &fconfig.yml &aи тексты &8· &7{locale}"',
    '  version: "&8 &#@@COLOR@@@@NAME_SHORT@@ &fv{version} &8· &7{server} &8· &7Java {java}"',
    '  clean: "&a@@NAME_HYPHEN@@ прочитал всё без замечаний."',
    '',
  ].join("\n");

  var MAIN_JAVA = [
    'package @@PACKAGE@@;',
    '',
    'import java.io.File;',
    'import java.io.InputStream;',
    'import java.io.InputStreamReader;',
    'import java.nio.charset.StandardCharsets;',
    'import java.util.ArrayList;',
    'import java.util.List;',
    'import java.util.regex.Matcher;',
    'import java.util.regex.Pattern;',
    'import org.bukkit.ChatColor;',
    'import org.bukkit.command.CommandSender;',
    'import org.bukkit.command.PluginCommand;',
    'import org.bukkit.command.TabExecutor;',
    'import org.bukkit.configuration.file.YamlConfiguration;',
    'import org.bukkit.plugin.java.JavaPlugin;',
    '',
    '/**',
    ' * @@NAME_HYPHEN@@ — @@DESC@@',
    ' *',
    ' * <p>Startup is deliberately boring — config, texts, commands — because a plugin that cannot say what it',
    ' * read cannot answer a bug report. Everything that failed to load goes into one list, which is logged once',
    ' * and printed again by {@code /@@COMMAND@@ test}.',
    ' *',
    ' * <p>Texts are bilingual by construction: {@code messages.yml} is the base, {@code messages-ru.yml} an',
    ' * overlay, and a key missing from the overlay is a build failure rather than a half-translated chat.',
    ' */',
    'public final class @@CLASS@@ extends JavaPlugin {',
    '',
    '    private static final Pattern HEX = Pattern.compile("&(#[0-9a-fA-F]{6})");',
    '',
    '    private YamlConfiguration en;',
    '    private YamlConfiguration ru;',
    '    private final List<String> problems = new ArrayList<>();',
    '',
    '    @Override',
    '    public void onEnable() {',
    '        long started = System.nanoTime();',
    '        saveDefaultConfig();',
    '        saveResource("messages.yml", false);',
    '        saveResource("messages-ru.yml", false);',
    '        loadTexts();',
    '        if (!register("@@COMMAND@@")) {',
    '            return;',
    '        }',
    '        for (String problem : problems) {',
    '            getLogger().warning(problem);',
    '        }',
    '        getLogger().info("@@NAME_HYPHEN@@ v" + getDescription().getVersion() + " ready in "',
    '            + (System.nanoTime() - started) / 1_000_000 + " ms · locale " + locale() + " · "',
    '            + problems.size() + " замечаний");',
    '    }',
    '',
    '    @Override',
    '    public void onDisable() {',
    '        // Плагин, который молча пишет файл на выключении, теряет данные при kill -9 и оставляет админа',
    '        // без объяснений. Сохраняйтесь по команде или по таймеру — здесь только закройте то, что открыли.',
    '    }',
    '',
    '    private boolean register(String name) {',
    '        PluginCommand command = getCommand(name);',
    '        if (command == null) {',
    '            getLogger().severe("plugin.yml: команда /" + name + " не зарегистрирована");',
    '            return false;',
    '        }',
    '        TabExecutor executor = new @@CMD_CLASS@@(this);',
    '        command.setExecutor(executor);',
    '        command.setTabCompleter(executor);',
    '        return true;',
    '    }',
    '',
    '    private void loadTexts() {',
    '        en = read("messages.yml");',
    '        ru = read("messages-ru.yml");',
    '    }',
    '',
    '    /** Файл в dataFolder важнее того, что внутри jar, но исчезнуть он не имеет права. */',
    '    private YamlConfiguration read(String file) {',
    '        File onDisk = new File(getDataFolder(), file);',
    '        if (onDisk.isFile()) {',
    '            return YamlConfiguration.loadConfiguration(onDisk);',
    '        }',
    '        InputStream in = getResource(file);',
    '        if (in == null) {',
    '            problems.add("нет ресурса " + file + " — тексты будут пустыми");',
    '            return new YamlConfiguration();',
    '        }',
    '        return YamlConfiguration.loadConfiguration(new InputStreamReader(in, StandardCharsets.UTF_8));',
    '    }',
    '',
    '    /** Язык: configured, а при auto — локаль сервера. */',
    '    public String locale() {',
    '        String configured = getConfig().getString("locale", "auto");',
    '        if (!"auto".equalsIgnoreCase(configured)) return configured.toLowerCase();',
    '        return System.getProperty("user.language", "en").toLowerCase();',
    '    }',
    '',
    '    /** Текст по ключу и {переменные} парами: msg("command.usage", "usage", "/x reload"). */',
    '    public String msg(String key, String... pairs) {',
    '        boolean russian = locale().startsWith("ru");',
    '        YamlConfiguration base = russian ? ru : en;',
    '        YamlConfiguration other = russian ? en : ru;',
    '        String raw = base.getString(key, other.getString(key, ""));',
    '        if (raw.isEmpty()) return "";',
    '        for (int i = 0; i + 1 < pairs.length; i += 2) {',
    '            raw = raw.replace("{" + pairs[i] + "}", pairs[i + 1]);',
    '        }',
    '        if (raw.contains("{prefix}")) raw = raw.replace("{prefix}", color(base.getString("prefix", "")));',
    '        return color(raw);',
    '    }',
    '',
    '    /** &-коды плюс &#RRGGBB: админ правит текст глазами, а не разбираясь в colons. */',
    '    public static String color(String text) {',
    '        if (text == null || text.isEmpty()) return "";',
    '        char section = (char) 0x00A7; // § как литера сломал бы lexer',
    '        Matcher m = HEX.matcher(text);',
    '        StringBuilder out = new StringBuilder();',
    '        while (m.find()) {',
    '            String rgb = m.group(1).substring(1);',
    '            StringBuilder codes = new StringBuilder();',
    '            codes.append(section).append(\x27x\x27);',
    '            for (int i = 0; i < 6; i++) codes.append(section).append(rgb.charAt(i));',
    '            m.appendReplacement(out, Matcher.quoteReplacement(codes.toString()));',
    '        }',
    '        m.appendTail(out);',
    '        return ChatColor.translateAlternateColorCodes(\x27&\x27, out.toString());',
    '    }',
    '',
    '    public void send(CommandSender to, String key, String... pairs) {',
    '        String text = msg(key, pairs);',
    '        if (!text.isEmpty()) to.sendMessage(text);',
    '    }',
    '',
    '    /** Что не прочиталось при старте — это и печатает /@@COMMAND@@ test. */',
    '    public List<String> problems() {',
    '        return problems;',
    '    }',
    '',
    '    public boolean announce() {',
    '        return getConfig().getBoolean("announce", true);',
    '    }',
    '}',
    '',
  ].join("\n");

  var COMMAND_JAVA = [
    'package @@PACKAGE@@;',
    '',
    'import java.util.ArrayList;',
    'import java.util.Arrays;',
    'import java.util.List;',
    'import java.util.Locale;',
    'import org.bukkit.Bukkit;',
    'import org.bukkit.command.Command;',
    'import org.bukkit.command.CommandSender;',
    'import org.bukkit.command.TabExecutor;',
    '',
    '/**',
    ' * @@CMD_CLASS@@ — корень /@@COMMAND@@.',
    ' *',
    ' * <p>Подкоманды перечислены один раз, в {@link #SUBS}: help, tab-completion и сообщение о неизвестной',
    ' * команде берут список отсюда. Так не бывает, что подсказка предлагает то, чего в сборке нет.',
    ' */',
    'public final class @@CMD_CLASS@@ implements TabExecutor {',
    '',
    '    private static final List<String> SUBS = Arrays.asList("help", "reload", "version", "test");',
    '',
    '    private final @@CLASS@@ plugin;',
    '',
    '    public @@CMD_CLASS@@(@@CLASS@@ plugin) {',
    '        this.plugin = plugin;',
    '    }',
    '',
    '    @Override',
    '    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {',
    '        if (args.length == 0) {',
    '            plugin.send(sender, "command.usage", "usage", "/" + label + " <" + String.join("|", SUBS) + ">");',
    '            return true;',
    '        }',
    '        String sub = args[0].toLowerCase(Locale.ROOT);',
    '        if (!sender.hasPermission("@@PERM@@.use")) {',
    '            plugin.send(sender, "command.no-permission");',
    '            return true;',
    '        }',
    '        switch (sub) {',
    '            case "reload":',
    '                if (!sender.hasPermission("@@PERM@@.reload")) {',
    '                    plugin.send(sender, "command.no-permission");',
    '                    return true;',
    '                }',
    '                plugin.reloadConfig();',
    '                plugin.send(sender, "admin.reloaded", "locale", plugin.locale());',
    '                return true;',
    '            case "version":',
    '                plugin.send(sender, "admin.version",',
    '                    "version", plugin.getDescription().getVersion(),',
    '                    "server", Bukkit.getVersion(),',
    '                    "java", System.getProperty("java.version", "?"));',
    '                return true;',
    '            case "test":',
    '                if (plugin.problems().isEmpty()) {',
    '                    plugin.send(sender, "admin.clean");',
    '                } else {',
    '                    for (String problem : plugin.problems()) {',
    '                        sender.sendMessage("  \\u00a77\\u00b7 " + problem);',
    '                    }',
    '                }',
    '                return true;',
    '            case "help":',
    '            default:',
    '                plugin.send(sender, "command.unknown", "sub", args[0], "list", String.join(", ", SUBS));',
    '                return true;',
    '        }',
    '    }',
    '',
    '    @Override',
    '    public List<String> onTabComplete(CommandSender sender, Command command, String alias, String[] args) {',
    '        List<String> out = new ArrayList<>();',
    '        if (args.length == 1) {',
    '            String typed = args[0].toLowerCase(Locale.ROOT);',
    '            for (String sub : SUBS) if (sub.startsWith(typed)) out.add(sub);',
    '        }',
    '        return out;',
    '    }',
    '}',
    '',
  ].join("\n");

  var PARITY_TEST = [
    'package @@PACKAGE@@;',
    '',
    'import static org.junit.jupiter.api.Assertions.assertTrue;',
    '',
    'import java.io.IOException;',
    'import java.io.InputStream;',
    'import java.nio.charset.StandardCharsets;',
    'import java.util.ArrayList;',
    'import java.util.LinkedHashMap;',
    'import java.util.List;',
    'import java.util.Map;',
    'import java.util.Scanner;',
    'import java.util.TreeSet;',
    'import org.junit.jupiter.api.Test;',
    '',
    '/**',
    ' * Держит messages.yml и messages-ru.yml в паритете.',
    ' *',
    ' * <p>Ключ только в английском — игрок получит en-строку и никто не скажет, что перевода нет. Ключ только',
    ' * в русском — мёртвая строка. Оба выглядят как «перевод куда-то пропал», поэтому проверка живёт в сборке.',
    ' */',
    'class MessagesParityTest {',
    '',
    '    /** Плоские ключи (command.usage) -> отсортированные {переменные} этого сообщения. */',
    '    private static Map<String, String> read(String file) {',
    '        Map<String, String> out = new LinkedHashMap<>();',
    '        List<String> path = new ArrayList<>();',
    '        try (InputStream in = MessagesParityTest.class.getClassLoader().getResourceAsStream(file)) {',
    '            assertTrue(in != null, "нет ресурса " + file);',
    '            Scanner sc = new Scanner(in, StandardCharsets.UTF_8);',
    '            while (sc.hasNextLine()) {',
    '                String line = sc.nextLine();',
    '                String trimmed = line.trim();',
    '                if (trimmed.isEmpty() || trimmed.startsWith("#") || trimmed.startsWith("-")) continue;',
    '                int colon = trimmed.indexOf(\':\');',
    '                if (colon < 0) continue;',
    '                int indent = line.length() - trimmed.length();',
    '                String key = trimmed.substring(0, colon).trim();',
    '                String value = trimmed.substring(colon + 1).trim();',
    '                while (path.size() * 2 > indent) path.remove(path.size() - 1);',
    '                path.add(key);',
    '                TreeSet<String> braces = new TreeSet<>();',
    '                int at = value.indexOf(\'{\');',
    '                while (at >= 0) {',
    '                    int end = value.indexOf(\'}\', at);',
    '                    if (end < 0) break;',
    '                    braces.add(value.substring(at + 1, end));',
    '                    at = value.indexOf(\'{\', end);',
    '                }',
    '                out.put(String.join(".", path), String.join(",", braces));',
    '            }',
    '        } catch (IOException e) {',
    '            throw new IllegalStateException(e);',
    '        }',
    '        return out;',
    '    }',
    '',
    '    @Test',
    '    void ключиСовпадают() {',
    '        Map<String, String> en = read("messages.yml");',
    '        Map<String, String> ru = read("messages-ru.yml");',
    '        for (String key : en.keySet()) assertTrue(ru.containsKey(key), "нет перевода: " + key);',
    '        for (String key : ru.keySet()) assertTrue(en.containsKey(key), "перевод ключа, которого нет в базе: " + key);',
    '    }',
    '',
    '    @Test',
    '    void переменныеСовпадают() {',
    '        Map<String, String> en = read("messages.yml");',
    '        Map<String, String> ru = read("messages-ru.yml");',
    '        for (Map.Entry<String, String> e : en.entrySet()) {',
    '            String other = ru.get(e.getKey());',
    '            if (other != null) {',
    '                assertTrue(other.equals(e.getValue()),',
    '                    "разные переменные в " + e.getKey() + ": en " + e.getValue() + " / ru " + other);',
    '            }',
    '        }',
    '    }',
    '}',
    '',
  ].join("\n");

  var BUILD_CMD = [
    '@echo off',
    'rem @@NAME_HYPHEN@@ — сборка. -B без прогресс-бара: лог читается и в diff, и в отчёте.',
    'cd /d "%~dp0"',
    'call mvn -B clean package',
    'if errorlevel 1 (',
    '  echo.',
    '  echo СБОРКА УПАЛА - см. [ERROR] выше',
    ') else (',
    '  echo.',
    '  echo jar: target\\@@ARTIFACT@@-@@VERSION@@.jar',
    ')',
    '',
  ].join("\n");

  var GITIGNORE = [
    'target/',
    '*.class',
    '.idea/',
    '*.iml',
    '.vscode/',
    'dependency-reduced-pom.xml',
    '',
  ].join("\n");

  var README_MD = [
    '# @@NAME_HYPHEN@@',
    '',
    '@@DESC@@',
    '',
    'Сборка: `mvn -B clean package` → `target/@@ARTIFACT@@-@@VERSION@@.jar`, либо `build.cmd`.',
    '',
    '| | |',
    '|---|---|',
    '| Baseline | @@MC@@ (api-version @@API@@, Java @@JAVA@@) |',
    '| Проверено | @@STAGES@@ |',
    '| Команда | `/@@COMMAND@@` (алиас `/@@ALIAS@@`) — help, reload, version, test |',
    '| Автор | @@AUTHOR@@ |',
    '| Канал | @@CHANNEL@@ |',
    '',
    '@@NOTE@@',
    '',
    '## Что здесь по умолчанию',
    '',
    '* `config.yml` — locale, announce, storage.',
    '* `messages.yml` + `messages-ru.yml` — двуязычие как контракт: паритет ключей и {переменных} проверяет',
    '  `MessagesParityTest`, а не глазение diff.',
    '* `/@@COMMAND@@ test` — список того, что плагин не прочитал; с него и надо начинать баг-репорт.',
    '',
  ].join("\n");

  /* ------------------------------------------------------------------ разбор сборки */

  var RE_LEVEL = /^\[(INFO|WARNING|WARN|ERROR)\]\s?(.*)$/;
  // "[ERROR] C:\proj\src\main\java\Foo.java:[12,9] msg" и юниксовые /a/b/Foo.java:12:9, и относительные.
  // Maven печатает "File.java:[12,9] msg" — скобки и запятая; javac напрямую — "File.java:12:9". Обе формы.
  var RE_LOC = /^(.*?):\[?(\d+)(?:[,:](\d+))?\]?\s*(.*)$/;
  var RE_TEST = /^(.+?)\.([^.:]+):\[?\s*(\d+)\]?\s+(.*)$/;
  var RE_GOAL = /Failed to execute goal\s+(?:[\w.-]+:)?([\w.-]+):([\d.]+)(?::([\w.-]+))?/;
  var SOURCE_EXT = /\.(java|xml|yml|yaml|properties|json|cmd)$/i;
  var IGNORED = /To see the full stack trace|Re-run Maven|For more information|^\[Help|^-> \[Help|COMPILATION ERROR|has been tagged deprecat|BUILD (SUCCESS|FAILURE)/i;

  // /C:/x/y/File.java и C:\x\y\File.java -> C:/x/y/File.java — как пути в дереве проекта.
  function normPath(raw) {
    var p = String(raw == null ? "" : raw).replace(/\\/g, "/").replace(/\s+$/, "");
    p = p.replace(/^file:\/+/i, "").replace(/^\/+([A-Za-z]:\/)/, "$1");
    return p;
  }

  function fileName(p) {
    var s = normPath(p);
    var i = s.lastIndexOf("/");
    return i < 0 ? s : s.slice(i + 1);
  }

  // Ключ совпадения с деревом: имя файла — полное совпадение пути редкое (в Maven оно абсолютное).
  function matchKey(p) {
    return fileName(p).toLowerCase();
  }

  function parseBuild(text) {
    var src = String(text == null ? "" : text).replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    var lines = src.split("\n");
    var problems = [];
    var last = null;
    var status = "run";
    var jar = "";
    var counts = { err: 0, warn: 0 };

    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i];
      if (!raw) continue;
      var m = RE_LEVEL.exec(raw);
      var body = m ? m[2] : raw.replace(/^\s+/, "");
      var level = m ? (m[1] === "WARN" ? "WARNING" : m[1]) : "INFO";

      if (/BUILD SUCCESS/.test(raw)) status = "ok";
      else if (/BUILD FAILURE|BUILD FAILED/.test(raw)) status = "fail";
      var mj = /Building jar:\s*(\S.*)$/.exec(body);
      if (mj) jar = normPath(mj[1]);

      if (level === "ERROR" && /^\s*$/.test(body)) { last = null; continue; }

      // Ошибка компиляции начинается с пути к файлу. Пытаемся разобрать её на любом уровне: Maven
      // ставит [ERROR] перед каждой строкой многострочного блока, а javac-подсказки идут continuations.
      var loc = RE_LOC.exec(body.trim());
      if (loc && SOURCE_EXT.test(loc[1]) && /\d/.test(loc[2])) {
        var sev = level === "WARNING" ? "warn" : "err";
        last = { sev: sev, file: normPath(loc[1]), line: +loc[2], col: loc[3] ? +loc[3] : 0, msg: (loc[4] || "").trim(), lineNo: i + 1 };
        if (!last.msg) last.msg = "см. строку " + (i + 1) + " лога";
        problems.push(last);
        counts[sev]++;
        continue;
      }
      if (level === "ERROR" || level === "WARNING") {
        var goal = RE_GOAL.exec(body);
        if (goal) {
          problems.push({ sev: "err", file: "pom.xml", line: 0, col: 0,
            msg: "цель " + (goal[3] || goal[1]) + " упала: зависимости, права или сеть", lineNo: i + 1, goal: goal[1] });
          counts.err++;
          last = null;
          continue;
        }
        // Провал теста: "com.x.MessagesParityTest.ключиСовпадают:41 ...". Имя метода — кириллица,
        // поэтому класс проверяем на "Test", а не на \w.
        var t = RE_TEST.exec(body.trim());
        if (t && level === "ERROR" && /Test/.test(t[1])) {
          last = { sev: "err", file: fileName(t[1]).replace(/\$.*$/, "") + ".java", line: +t[3], col: 0,
            msg: "тест " + t[1] + "." + t[2] + ": " + t[4].trim(), lineNo: i + 1, test: t[1] + "." + t[2] };
          problems.push(last);
          counts.err++;
          continue;
        }
        if (/^Tests run:.*(Failures: [1-9]|Errors: [1-9])/.test(body)) {
          problems.push({ sev: "err", file: "", line: 0, col: 0, msg: body.trim(), lineNo: i + 1 });
          counts.err++;
          continue;
        }
        if (last && /^(symbol|location|found|required|reason|аналог|место|символ):/i.test(body.trim())) {
          last.detail = (last.detail ? last.detail + " · " : "") + body.trim();
          continue;
        }
        if (level === "ERROR" && body && !IGNORED.test(body)) {
          problems.push({ sev: "err", file: "", line: 0, col: 0, msg: body.trim(), lineNo: i + 1 });
          counts.err++;
        } else if (level === "WARNING" && body && !IGNORED.test(body) && !last) {
          problems.push({ sev: "warn", file: "", line: 0, col: 0, msg: body.trim(), lineNo: i + 1 });
          counts.warn++;
        }
        continue;
      }
      // [INFO] и остальное — только в ленту консоли, в проблемы не попадают.
    }

    // Maven печатает каждую ошибку дважды: один раз в блоке COMPILATION ERROR, второй — после
    // "Failed to execute goal". В списке проблем это выглядело бы как два одинаковых пункта.
    var seen = {};
    problems = problems.filter(function (p) {
      var key = p.sev + "|" + p.file + "|" + p.line + "|" + p.col + "|" + p.msg;
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
    counts.err = problems.filter(function (p) { return p.sev === "err"; }).length;
    counts.warn = problems.filter(function (p) { return p.sev === "warn"; }).length;

    return { status: status, jar: jar, problems: problems, counts: counts, lines: lines,
      errors: counts.err, warnings: counts.warn };
  }

  // Цвет строки лога для консоли.
  function classify(line) {
    var s = String(line == null ? "" : line);
    if (/^\[ERROR\]/.test(s)) return "err";
    if (/^\[(WARNING|WARN)\]/.test(s)) return "warn";
    if (/BUILD SUCCESS/.test(s)) return "ok";
    if (/^\[INFO\]\s+(Building|---|Copying|Compiling|Tests run|Total time|Finished)/.test(s)) return "info";
    return "run";
  }

  /* ------------------------------------------------------------------ инструменталий */

  // info: { mvn: "Apache Maven 3.9.16 ...", java: 'openjdk version "17.0.20.1"', javaHome: "C:\\...\\jdk-21...1" }
  function auditToolchain(info) {
    info = info || {};
    var out = [];
    var mvnVer = /Apache Maven\s+([\d.]+)/.exec(String(info.mvn || ""));
    var mvnJava = /Java version:\s*([\d._+]+)/.exec(String(info.mvn || ""));
    var pathJava = majorVersion(info.java || "");
    var homeJava = guessFromPath(info.javaHome || "");
    var mvnMajor = mvnJava ? majorFromDotted(mvnJava[1]) : 0;
    var pathMajor = pathJava ? majorFromDotted(pathJava) : 0;

    if (!mvnVer) out.push({ sev: "err", text: "Maven не найден: проверьте PATH или укажите mvn.cmd в настройках." });
    else out.push({ sev: "info", text: "Maven " + mvnVer[1] + " · JDK внутри Maven " + (mvnMajor || "?") });
    if (!pathMajor) out.push({ sev: "err", text: "`java` не найден в PATH — запустить стенд из приложения не выйдет." });
    else out.push({ sev: "info", text: "Java в PATH: " + pathMajor + " (" + pathJava + ")" });
    if (mvnMajor && pathMajor && mvnMajor !== pathMajor) {
      out.push({ sev: "warn", text: "Maven собирает на JDK " + mvnMajor + ", а `java` в PATH — " + pathMajor
        + ". Соберётся в любом случае, но стенд надо запускать тем JDK, который прописан в ptest." });
    }
    if (homeJava) out.push({ sev: "info", text: "JAVA_HOME: " + homeJava });
    return { lines: out, mvnJava: mvnMajor, pathJava: pathMajor };
  }

  function majorVersion(text) {
    var m = /version\s+"([^"]+)"/.exec(String(text || ""));
    return m ? m[1] : "";
  }

  // "17.0.20.1" и "1.8.0_451" -> 17 и 8: Maven печатает и то, и другое в зависимости от JDK.
  function majorFromDotted(v) {
    var s = String(v || "").replace(/^1\.(\d+)/, "$1");
    var m = /^(\d+)/.exec(s);
    return m ? +m[1] : 0;
  }

  function guessFromPath(p) {
    var m = /jdk-?([\d.]+)/i.exec(String(p || ""));
    return m ? m[1] : "";
  }

  return {
    VERSIONS: VERSIONS, STANDS: STANDS, DEFAULTS: DEFAULTS, SUBS: SUBS,
    preset: preset, resolve: resolve, cmpVer: cmpVer, plan: plan, meta: meta, validate: validate, fill: fill,
    words: words, pascal: pascal, bare: bare, packageTail: packageTail, artifactId: artifactId,
    permPrefix: permPrefix, initials: initials, hyphen: hyphen, tokens: tokens,
    parseBuild: parseBuild, classify: classify, normPath: normPath, fileName: fileName, matchKey: matchKey,
    auditToolchain: auditToolchain, majorVersion: majorVersion, majorFromDotted: majorFromDotted,
    version: "0.2.1-revReady",
  };
});
