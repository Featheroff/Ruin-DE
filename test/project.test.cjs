// Проектный слой: правила имён, шаблоны каркаса и разбор вывода Maven.
// Имена сверяются с его же реальными плагинами — Ruin-Watch, Ruin-RegenZone, FeatherPunish.
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../src/project.js");

test("имена выводятся по правилам его плагинов", () => {
  const cases = [
    ["Ruin-Watch", { cls: "RuinWatchPlugin", pkg: "watch", art: "ruin-watch", alias: "rw", name: "Ruin-Watch" }],
    ["Ruin-RegenZone", { cls: "RuinRegenZonePlugin", pkg: "regenzone", art: "ruin-regenzone", alias: "rz", name: "Ruin-RegenZone" }],
    ["FeatherPunish", { cls: "FeatherPunishPlugin", pkg: "punish", art: "featherpunish", alias: "fp", name: "FeatherPunish" }],
  ];
  for (const [input, want] of cases) {
    const m = P.meta({ name: input });
    assert.equal(m.CLASS, want.cls, input + ": main-класс");
    assert.equal(m.PKG_TAIL, want.pkg, input + ": хвост пакета");
    assert.equal(m.PACKAGE, "com.featheroff." + want.pkg, input + ": пакет");
    assert.equal(m.ARTIFACT, want.art, input + ": artifactId");
    assert.equal(m.ALIAS, want.alias, input + ": алиас");
    assert.equal(m.NAME_HYPHEN, want.name, input + ": имя в plugin.yml");
    assert.equal(m.CMD_CLASS, want.cls.replace(/Plugin$/, "") + "Command", input + ": класс команды");
  }
  // Разные написания одного имени не должны плодить разные пакеты.
  assert.equal(P.meta({ name: "ruin notes" }).PACKAGE, P.meta({ name: "RuinNotes" }).PACKAGE);
  assert.equal(P.meta({ name: "RuinNotes" }).COMMAND, "notes");
});

test("план создаёт проект целиком и без незаполненных токенов", () => {
  const r = P.plan({ name: "Ruin-Notes", mc: "1.21.1" });
  assert.deepEqual(r.unresolved, [], "в шаблонах не должно остаться @@TOKEN@@");
  const paths = r.files.map((f) => f.path);
  ["pom.xml", "src/main/resources/plugin.yml", "src/main/resources/config.yml",
    "src/main/resources/messages.yml", "src/main/resources/messages-ru.yml",
    "src/main/java/com/featheroff/notes/RuinNotesPlugin.java"].forEach((p) => {
    assert.ok(paths.includes(p), "нет файла " + p + " в " + paths.join(", "));
  });
  const yml = r.files.find((f) => f.path === "src/main/resources/plugin.yml").content;
  const main = /main:\s*(\S+)/.exec(yml)[1];
  assert.equal("src/main/java/" + main.split(".").join("/") + ".java",
    r.files.find((f) => /Plugin\.java$/.test(f.path)).path, "main в plugin.yml обязан вести на реальный файл");
  assert.ok(r.files.some((f) => f.path.endsWith("RuinNotesCommand.java")), "класс команды из main обязан существовать");
});

test("все пресеты версий согласованы между pom, plugin.yml и таблицей стендов", () => {
  for (const v of P.VERSIONS) {
    const r = P.plan({ name: "Ruin-Test", mc: v.mc });
    const pom = r.files.find((f) => f.path === "pom.xml").content;
    const yml = r.files.find((f) => f.path === "src/main/resources/plugin.yml").content;
    assert.match(pom, new RegExp("<maven.compiler.release>" + v.java + "</maven.compiler.release>"), v.mc + ": release");
    assert.match(pom, new RegExp("<spigot.api>" + v.spigot.replace(/\./g, "\\.") + "</spigot.api>"), v.mc + ": baseline API");
    assert.match(yml, new RegExp('api-version: "' + v.api + '"'), v.mc + ": api-version");
    assert.equal(r.meta.JAVA, String(v.java));
  }
  assert.equal(P.preset("1.99.99"), null, "несуществующей версии быть не должно");
  assert.ok(P.STANDS.length >= 6, "стендов ptest минимум шесть");
});

test("валидатор ловит кривые имена, версии и цвет", () => {
  const bad = P.validate({ name: "9lives", groupId: "Com.Feather", version: "v1", mc: "1.5.2", color: "zz" });
  const fields = bad.map((p) => p.field);
  ["name", "groupId", "version", "mc", "color"].forEach((f) => assert.ok(fields.includes(f), "не поймали " + f));
  assert.deepEqual(P.validate({}), [], "дефолты обязаны проходить");
  const warned = P.validate({ name: "Ruin-Dev", mc: "1.21.11" });
  assert.ok(warned.some((p) => p.sev === "info" && /1\.21\.4/.test(p.msg)),
    "для 1.21.11 надо сказать, от какой ветки берётся baseline: " + JSON.stringify(warned));
  const r11 = P.plan({ name: "Ruin-Dev", mc: "1.21.11" });
  assert.equal(r11.meta.MC, "1.21.11");
  assert.equal(r11.meta.BASELINE, "1.21.4");
  assert.match(r11.files.find((f) => f.path === "src/main/resources/plugin.yml").content, /api-version: "1.21"/);
  assert.ok(P.validate({ mc: "1.5.2" }).some((p) => p.field === "mc" && p.sev === "err"), "версия старше всех известных — ошибка");
});

test("тексты en и ru зеркальны по ключам", () => {
  const r = P.plan({ name: "Ruin-Notes" });
  const keys = (text) => {
    const out = [];
    let path = [];
    text.split("\n").forEach((line) => {
      const t = line.trim();
      if (!t || t.startsWith("#") || t.startsWith("-")) return;
      const colon = t.indexOf(":");
      if (colon < 0) return;
      const indent = line.length - t.length;
      while (path.length * 2 > indent) path.pop();
      path.push(t.slice(0, colon).trim());
      out.push(path.join("."));
    });
    return out;
  };
  const en = keys(r.files.find((f) => f.path.endsWith("messages.yml")).content);
  const ru = keys(r.files.find((f) => f.path.endsWith("messages-ru.yml")).content);
  assert.deepEqual(ru.sort(), en.sort(), "ключи ru должны полностью покрывать en");
  assert.ok(en.includes("command.usage") && en.includes("admin.reloaded"), "базовые ключи на месте");
});

test("разбор Maven: ошибка компиляции становится проблемой файл:строка", () => {
  const log = [
    "[INFO] Scanning for projects...",
    "[INFO] Building Ruin-Notes 1.0.0",
    "[INFO] --- compiler:3.13.0:compile (default-compile) @ ruin-notes ---",
    "[ERROR] /C:/Users/Admin/work/Ruin-Notes/src/main/java/com/featheroff/notes/NotesPlugin.java:[42,17] cannot find symbol",
    "[ERROR]   symbol:   variable foo",
    "[ERROR]   location: class com.featheroff.notes.NotesPlugin",
    "[WARNING] /C:/Users/Admin/work/Ruin-Notes/pom.xml:[7,12] 'build.plugins.plugin.version' is missing",
    "[INFO] 8 errors",
    "[ERROR] BUILD FAILURE",
    "[INFO] Total time:  3.412 s",
    "[ERROR] Failed to execute goal org.apache.maven.plugins:maven-compiler-plugin:3.13.0:compile (default-compile) on project ruin-notes: Compilation failure",
    "[ERROR] To see the full stack trace of the errors, re-run Maven with the -e switch.",
    "[INFO] BUILD FAILURE",
  ].join("\n");
  const r = P.parseBuild(log);
  assert.equal(r.status, "fail");
  const first = r.problems.find((p) => p.file.endsWith("NotesPlugin.java"));
  assert.ok(first, "не нашёл ошибку компиляции: " + JSON.stringify(r.problems));
  assert.equal(first.line, 42);
  assert.equal(first.col, 17);
  assert.equal(first.sev, "err");
  assert.equal(P.fileName(first.file), "NotesPlugin.java");
  assert.match(first.file, /^C:\//, "путь обязан нормализоваться в C:/…: " + first.file);
  assert.match(first.detail || "", /symbol/, "детали symbol/location должны прикрепиться: " + JSON.stringify(first));
  assert.ok(r.problems.some((p) => p.sev === "warn"), "warning должен попасть в список");
  assert.ok(!r.problems.some((p) => /full stack trace/.test(p.msg)), "служебная строка Maven не проблема");
});

test("разбор Maven: упавший тест и провал цели", () => {
  const tests = [
    "[INFO] Tests run: 2, Failures: 1, Errors: 0, Skipped: 0",
    "[ERROR] MessagesParityTest.ключиСовпадают:41 нет перевода: command.usage",
    "[ERROR] Failed to execute goal org.apache.maven.plugins:maven-surefire-plugin:3.5.4:test (default-test) on project ruin-notes: There are test failures.",
  ].join("\n");
  const r = P.parseBuild(tests);
  const t = r.problems.find((p) => p.test);
  assert.ok(t, "не разобрал провал теста: " + JSON.stringify(r.problems));
  assert.equal(t.file, "MessagesParityTest.java");
  assert.equal(t.line, 41);
  const goal = r.problems.find((p) => p.goal);
  assert.ok(goal && /surefire/.test(goal.goal), "цель-виновник не найден");
  assert.equal(goal.file, "pom.xml", "провал цели относится к pom, а не к исходнику");

  const ok = P.parseBuild([
    "[INFO] Building jar: C:\\work\\Ruin-Notes\\target\\ruin-notes-1.0.0.jar",
    "[INFO] BUILD SUCCESS",
    "[INFO] Total time:  6.204 s",
  ].join("\n"));
  assert.equal(ok.status, "ok");
  assert.equal(ok.jar, "C:/work/Ruin-Notes/target/ruin-notes-1.0.0.jar");
  assert.deepEqual(ok.problems, []);
});

test("дубли Maven-блоков не удваивают список проблем", () => {
  // Ровно так печатает maven-compiler-plugin: сначала COMPILATION ERROR, потом повтор после Failed to execute goal.
  const log = [
    "[ERROR] COMPILATION ERROR :",
    "[ERROR] /C:/work/Ruin-Example/src/main/java/com/featheroff/example/RuinExamplePlugin.java:[38,23] cannot find symbol",
    "[ERROR]   symbol:   method nano()",
    "[ERROR]   location: class com.featheroff.example.RuinExamplePlugin",
    "[ERROR] /C:/work/Ruin-Example/src/main/java/com/featheroff/example/RuinExamplePlugin.java:[39,17] incompatible types: java.lang.String cannot be converted to int",
    "[INFO] BUILD FAILURE",
    "[ERROR] Failed to execute goal org.apache.maven.plugins:maven-compiler-plugin:3.13.0:compile (default-compile) on project ruin-example: Compilation failure: Compilation failure:",
    "[ERROR] /C:/work/Ruin-Example/src/main/java/com/featheroff/example/RuinExamplePlugin.java:[38,23] cannot find symbol",
    "[ERROR] /C:/work/Ruin-Example/src/main/java/com/featheroff/example/RuinExamplePlugin.java:[39,17] incompatible types: java.lang.String cannot be converted to int",
    "[ERROR] -> [Help 1]",
  ].join("\n");
  const r = P.parseBuild(log);
  assert.equal(r.status, "fail");
  assert.equal(r.problems.filter((p) => p.file.endsWith(".java")).length, 2, JSON.stringify(r.problems));
  assert.equal(r.errors, 3, "две в файле плюс одна про pom: " + JSON.stringify(r.problems));
  assert.ok(!r.problems.some((p) => /Help 1|COMPILATION ERROR/.test(p.msg)), "служебные строки не проблемы");
});

test("classify красит ленту консоли", () => {
  assert.equal(P.classify("[ERROR] boom"), "err");
  assert.equal(P.classify("[WARNING] hmm"), "warn");
  assert.equal(P.classify("[INFO] BUILD SUCCESS"), "ok");
  assert.equal(P.classify("[INFO] Building jar: x"), "info");
  assert.equal(P.classify("downloading something"), "run");
});

test("сверка инструменталия видит расхождение JDK", () => {
  const a = P.auditToolchain({
    mvn: "Apache Maven 3.9.16\nJava version: 21.0.12.1, vendor: Eclipse Adoptium",
    java: 'openjdk version "17.0.20.1" 2026 Temurin-17.0.20.1+1',
    javaHome: "C:\\Program Files\\Java\\jdk-21.0.12.1+1",
  });
  assert.equal(a.mvnJava, 21);
  assert.equal(a.pathJava, 17);
  assert.ok(a.lines.some((l) => l.sev === "warn" && /21/.test(l.text) && /17/.test(l.text)),
    "расхождение JDK надо показать: " + JSON.stringify(a.lines));
  const b = P.auditToolchain({});
  assert.ok(b.lines.some((l) => l.sev === "err"), "без Maven — ошибка");
  assert.equal(P.majorVersion('openjdk version "1.8.0_451"'), "1.8.0_451");
  assert.equal(P.majorFromDotted("1.8.0_451"), 8);
  assert.equal(P.majorFromDotted("21.0.12.1"), 21);
});
