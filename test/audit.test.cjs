// Аудит: свой sha256 сверяется с Node crypto, паспорт находит то, что нашлось руками
// в разборе CloudStudio (29.11.2026), diff показывает лишние классы подменённого jar.
//
// Синтетические .class здесь собираются руками, а не компилируются: тест обязан работать
// без JDK и без сети, и при этом проверять ровно тот матчинг пула констант, на котором
// держится весь вердикт.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");

const E = require("../src/engine.js");
const A = require("../src/audit.js");

const ROOT = path.resolve(__dirname, "..", "..");
const own = (p) => path.join(ROOT, p);
const RELEASE_JARS = [
  own("FeatherPunish/release/FeatherPunish-1.0.0.jar"),
  own("Ruin-RegenZone/release/Ruin-RegenZone-1.1.0.jar"),
  own("Ruin-Watch/release/Ruin-Watch-1.0.0.jar"),
].filter((p) => fs.existsSync(p));

// Поддельный TAB из карантина CloudStudio + официальный — реальныйPair для diff'а.
const QUAR = own("cloudstudio-audit/quarantine/20261129-115543/Grief/plugins/TAB.jar");
const OFFICIAL_TAB = path.join(process.env.TEMP || "", "off", "TAB-6.0.1.jar");

/* --------------------------------------------------------- сборка .class на лету */

/* Пул констант индексируется с 1 (нулевой слот фиктивный), поэтому add* возвращает
   entries.length + 1 — НО только после того, как добавлены все вложенные записи: ссылка
   занимает слот после своих Utf8/Class/NameAndType. Если посчитать индекс до push'а детей,
   все резолвы молча превращаются в «?» — ровно это тест и ловит. */

function u1(n) { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; }

/**
 * Минимальный .class: пул + пустые поля/методы/атрибуты. refs — [{cls, name, desc}],
 * strings — строки пула. Ровно то, что читает паспорт.
 */
function mkClass(opt) {
  opt = opt || {};
  const cache = new Map(), entries = [];
  function addUtf8(s) {
    if (cache.has(s)) return cache.get(s);
    const buf = Buffer.from(s, "utf8");
    const at = entries.length + 1;
    entries.push(Buffer.concat([Buffer.from([1]), u1(buf.length), buf]));
    cache.set(s, at);
    return at;
  }
  function addClass(internal) {
    const ni = addUtf8(internal);
    const at = entries.length + 1;
    entries.push(Buffer.concat([Buffer.from([7]), u1(ni)]));
    return at;
  }
  function addNat(name, desc) {
    const ni = addUtf8(name), di = addUtf8(desc);
    const at = entries.length + 1;
    entries.push(Buffer.concat([Buffer.from([12]), u1(ni), u1(di)]));
    return at;
  }
  function addMethodref(cls, name, desc) {
    const ci = addClass(cls), ni = addNat(name, desc);
    const at = entries.length + 1;
    entries.push(Buffer.concat([Buffer.from([10]), u1(ci), u1(ni)]));
    return at;
  }
  function addString(s) {
    const si = addUtf8(s);
    const at = entries.length + 1;
    entries.push(Buffer.concat([Buffer.from([8]), u1(si)]));
    return at;
  }

  const objIdx = addClass("java/lang/Object");
  (opt.refs || []).forEach((r) => addMethodref(r.cls, r.name, r.desc || "()V"));
  (opt.strings || []).forEach(addString);
  addUtf8("RuinSample");
  addUtf8("RuinSample.java");
  const thisIdx = addClass(opt.thisName || "RuinSample");

  const body = [];
  body.push(Buffer.from([0xca, 0xfe, 0xba, 0xbe]));
  body.push(u1(0), u1(opt.major || 52));
  body.push(u1(entries.length + 1));
  entries.forEach((e) => body.push(e));
  body.push(u1(opt.access == null ? 0x21 : opt.access), u1(thisIdx), u1(objIdx), u1(0));
  body.push(u1(0), u1(0), u1(0));
  return new Uint8Array(Buffer.concat(body));
}

/** jar из {имя: Uint8Array|string} — через штатный zipStore движка. */
function mkJar(files) {
  return E.zipStore(Object.keys(files).map((name) => ({
    name, data: files[name] instanceof Uint8Array ? files[name] : Buffer.from(String(files[name]), "utf8"),
  })));
}

const DROPPERS = ["https://github.com/pickmedog/skinrestorer/releases/download/v1/javaw.exe"];

test("sha256 совпадает с Node crypto", () => {
  assert.equal(A.sha256(new Uint8Array(0)), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.equal(A.sha256(new Uint8Array(Buffer.from("abc"))), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  for (const len of [1, 55, 56, 63, 64, 65, 119, 120, 1000, 65537]) {
    const b = new Uint8Array(crypto.randomBytes(len));
    assert.equal(A.sha256(b), crypto.createHash("sha256").update(b).digest("hex"), "длина " + len);
  }
});

test("sha256 на настоящем jar совпадает с crypto", (t) => {
  if (!RELEASE_JARS.length) return t.skip("рядом нет release-jar'ов");
  const b = new Uint8Array(fs.readFileSync(RELEASE_JARS[0]));
  assert.equal(A.sha256(b), crypto.createHash("sha256").update(b).digest("hex"));
});

test("base64-строка распаковывается в ссылку", () => {
  const b64 = Buffer.from(DROPPERS[0], "utf8").toString("base64");
  assert.equal(A.b64Peek(b64), DROPPERS[0]);
  assert.equal(A.b64Peek("!!!!не base64!!!!"), null);
  assert.equal(A.b64Peek("aGVsbG8="), null, "decode в мусор не должен считаться находкой");
});

test("IOC: webhook, pastebin, github-drop", () => {
  assert.ok(A.iocOf("x https://discord.com/api/webhooks/1552369402786349116/AbCdEf y").some((i) => i.tag === "discord-webhook"));
  assert.ok(A.iocOf("https://pastebin.com/raw/wDG3wRzv").some((i) => i.tag === "pastebin"));
  assert.ok(A.iocOf(DROPPERS[0]).some((i) => i.tag === "github-drop"));
  assert.ok(A.iocOf("net/elytrium: shmg authbypass sendwebhook").some((i) => i.tag === "backdoor-marker"));
  assert.equal(A.iocOf("https://papermc.io/downloads").length, 0);
});

test("паспорт чистого класса: ни одного признака", () => {
  const jar = mkJar({
    "plugin.yml": "name: Sample\nversion: 1.0.0\nmain: ru.sample.SamplePlugin\napi-version: '1.20'\n",
    "ru/sample/SamplePlugin.class": mkClass({ refs: [{ cls: "java/lang/Object", name: "onEnable" }] }),
  });
  const rep = A.passport(jar, "sample.jar");
  assert.equal(rep.classes, 1);
  assert.equal(rep.verdict.level, "ok", rep.verdict.reasons.join(" | "));
  assert.equal(Object.keys(rep.flags).length, 0);
  assert.equal(rep.plugin.name, "Sample");
});

test("паспорт видит exec + сеть + дроппер и говорит «опасно»", () => {
  const b64 = Buffer.from(DROPPERS[0], "utf8").toString("base64");
  const jar = mkJar({
    "plugin.yml": "name: Bad\nversion: 6.0.1\nmain: me.neznamy.Bad\n",
    "me/neznamy/Bad.class": mkClass({
      refs: [
        { cls: "java/lang/Runtime", name: "exec", desc: "([Ljava/lang/String;)Ljava/lang/Process;" },
        { cls: "java/net/URL", name: "openStream", desc: "()Ljava/io/InputStream;" },
        { cls: "java/nio/file/Files", name: "copy", desc: "(Ljava/io/InputStream;Ljava/nio/file/Path;)J" },
      ],
      strings: [b64, "https://api.ipify.org", "https://discord.com/api/webhooks/1552369402786349116/tok", "javaw.exe", "cmd.exe"],
    }),
  });
  const rep = A.passport(jar, "bad.jar");
  assert.ok(rep.flags.exec, "exec не найден: " + JSON.stringify(rep.flags));
  assert.ok(rep.flags.net && rep.flags.fs);
  assert.ok(rep.b64.length === 1 && rep.b64[0].decoded === DROPPERS[0]);
  assert.ok(rep.ioc.some((i) => i.tag === "discord-webhook"));
  assert.ok(rep.verdict.level === "bad", "вердикт должен быть опасным, а то " + JSON.stringify(rep.verdict));
  assert.ok(rep.verdict.score >= 100);
  assert.ok(/discord-webhook/.test(rep.verdict.reasons.join(" ")));
  const md = A.toMarkdown(rep);
  assert.ok(/sha256/.test(md) && /discord-webhook/.test(md) && /Чего я не вижу/.test(md));
});

test("паспорт читает вложенный jar и считает его хэш", () => {
  const innerClean = mkJar({ "Inner.class": mkClass({ refs: [{ cls: "java/lang/Object", name: "toString" }] }) });
  const b64 = Buffer.from(DROPPERS[0], "utf8").toString("base64");
  const innerBad = mkJar({
    "Evil.class": mkClass({
      refs: [{ cls: "java/lang/Runtime", name: "exec", desc: "()V" }],
      strings: [b64, "https://discord.com/api/webhooks/1552369402786349116/tok"],
    }),
  });
  const jar = mkJar({
    "META-INF/MANIFEST.MF": "Manifest-Version: 1.0\nMain-Class: boot.Main\n",
    "lib/inner.jar": innerBad,
    "lib/clean.jar": innerClean,
    "Main.class": mkClass({}),
  });
  const rep = A.passport(jar, "outer.jar", { nested: 2 });
  assert.equal(rep.nested.length, 2);
  const byName = {};
  rep.nested.forEach((n) => { byName[n.at] = n; });
  assert.equal(byName["lib/inner.jar"].sha256, A.sha256(innerBad), "хэш вложенного jar не совпадает");
  assert.equal(byName["lib/clean.jar"].verdict.level, "ok");
  assert.ok(byName["lib/inner.jar"].keys.indexOf("exec") >= 0, "вложенный jar не просканирован: " + JSON.stringify(byName["lib/inner.jar"].keys));
  assert.equal(byName["lib/inner.jar"].verdict.level, "bad");
  assert.ok(rep.verdict.reasons.join(" ").indexOf("lib/inner.jar") >= 0, "опасный вложенный jar не назван в причинах");
  assert.ok(rep.verdict.reasons.join(" ").indexOf("lib/clean.jar") < 0, "чистый вложенный jar не должен попадать в причины");
  assert.ok(rep.boot.some((b) => /Main-Class/.test(b.what)));
});

test("нативные dll и подписи попадают в паспорт", () => {
  const dll = new Uint8Array(crypto.randomBytes(64));
  const jar = mkJar({
    "META-INF/DUMMY.SF": "Signature-Version: 1.0\n",
    "natives/sqlitejdbc.dll": dll,
    "A.class": mkClass({ refs: [{ cls: "java/lang/System", name: "loadLibrary" }] }),
  });
  const rep = A.passport(jar, "signed.jar");
  assert.equal(rep.signed.blocks.length, 1);
  assert.ok(rep.natives.some((n) => n.blob && n.sha256 === A.sha256(dll)));
  assert.ok(rep.flags.jni);
});

test("diff находит лишние классы и новые признаки", () => {
  const clean = mkJar({
    "A.class": mkClass({ refs: [{ cls: "java/lang/Object", name: "wait" }], strings: ["just a string"] }),
    "B.class": mkClass({ refs: [{ cls: "java/net/URL", name: "openStream" }] }),
  });
  const bad = mkJar({
    "A.class": mkClass({ refs: [{ cls: "java/lang/Object", name: "wait" }], strings: ["just a string"] }),
    "B.class": mkClass({
      refs: [{ cls: "java/net/URL", name: "openStream" }, { cls: "java/lang/Runtime", name: "exec", desc: "()V" }],
      strings: ["just a string", "https://api.ipify.org"],
    }),
    "C.class": mkClass({ refs: [{ cls: "java/lang/ProcessBuilder", name: "start" }] }),
  });
  const d = A.diff(A.passport(clean, "clean.jar"), A.passport(bad, "bad.jar"));
  assert.deepEqual(d.added.map((x) => x.at), ["C.class"]);
  assert.equal(d.removed.length, 0);
  const ch = d.changed.find((c) => c.at === "B.class");
  assert.ok(ch, "B.class не помечен изменённым: " + JSON.stringify(d.changed));
  assert.ok(ch.strings.added.indexOf("https://api.ipify.org") >= 0);
  assert.ok(ch.keys.added.indexOf("exec") >= 0, "новый признак не поднят: " + JSON.stringify(ch.keys));
  assert.ok(d.summary.join(" ").indexOf("только во втором") >= 0);
  assert.ok(/Сравнение jar/.test(A.diffMarkdown(d)));
  assert.equal(d.identicalBytes, false);
});

test("diff одинаковых файлов говорит «сравнивать нечего»", () => {
  const jar = mkJar({ "A.class": mkClass({}) });
  const d = A.diff(A.passport(jar, "x.jar"), A.passport(jar, "y.jar"));
  assert.equal(d.identicalBytes, true);
  assert.equal(d.added.length + d.removed.length + d.changed.length, 0);
});

test("поиск по индексу возвращает путь для перехода", () => {
  const jar = mkJar({
    "plugin.yml": "name: Sample\n",
    "me/x/Holder.class": mkClass({ refs: [{ cls: "java/net/Socket", name: "connect" }], strings: ["webhookUrl"] }),
  });
  const rep = A.passport(jar, "sample.jar");
  const rows = A.index(rep);
  assert.ok(rows.some((r) => r.kind === "class"));
  const hit = A.search(rows, "webhookUrl");
  assert.ok(hit.total >= 1, "webhookUrl не нашёлся");
  assert.equal(hit.rows[0].at, "me/x/Holder.class");
  assert.ok(A.search(rows, "/Socket\\.connect/").total >= 1, "регулярка не ищется");
  assert.equal(A.search(rows, "а").need, "2 символа");
});

test("затенённые libs внутри своего пакета считаются чужими", () => {
  const jar = mkJar({
    "plugin.yml": "name: Shade\nversion: 1.0.0\nmain: me.x.shade.ShadePlugin\n",
    "me/x/shade/ShadePlugin.class": mkClass({ refs: [{ cls: "java/net/URL", name: "openStream" }] }),
    "me/x/shade/libs/com/mysql/ServerController.class": mkClass({ refs: [{ cls: "java/lang/Runtime", name: "exec", desc: "()V" }] }),
  });
  const rep = A.passport(jar, "shade.jar");
  assert.ok(rep.flags.exec && rep.flags.net);
  assert.ok(/только в чужих библиотеках/.test(rep.verdict.reasons.join(" ")), "exec в libs/ посчитан своим: " + rep.verdict.reasons.join(" | "));
  assert.notEqual(rep.verdict.level, "bad", "одна библиотека с exec не делает плагин опасным");
});

test("по настоящим jar соседних проектов паспорт не падает", (t) => {
  if (!RELEASE_JARS.length) return t.skip("рядом нет release-jar'ов");
  for (const file of RELEASE_JARS) {
    const bytes = new Uint8Array(fs.readFileSync(file));
    const rep = A.passport(bytes, path.basename(file), { nested: 1 });
    assert.ok(rep.classes > 0, path.basename(file) + ": ноль классов");
    assert.equal(rep.sha256.length, 64);
    assert.ok(Array.isArray(rep.verdict.reasons) && rep.verdict.reasons.length >= 1);
    assert.ok(["ok", "watch", "bad"].indexOf(rep.verdict.level) >= 0);
    assert.ok(rep.toMarkdown !== false);
    const md = A.toMarkdown(rep);
    assert.ok(md.indexOf("## Чего я не вижу") > 0, "в отчёте нет честной оговорки");
  }
});

test("сверка с CloudStudio: у подменённого TAB три лишних класса против официального", (t) => {
  if (!fs.existsSync(QUAR) || !fs.existsSync(OFFICIAL_TAB)) return t.skip("нет ни карантина, ни официального TAB");
  const bad = A.passport(new Uint8Array(fs.readFileSync(QUAR)), "TAB.jar");
  const good = A.passport(new Uint8Array(fs.readFileSync(OFFICIAL_TAB)), "TAB-official.jar");

  // Официальный TAB — «watch», и это правильно: он честно лезет в netty-пайплайн, скачивает
  // скины и крутит рефлексию в своём коде. Важно, что «опасно» он не получает: доказательств
  // (evid) у него на порядок меньше, чем у подмены. Потолок caps как раз для этого и введён.
  assert.notEqual(good.verdict.level, "bad", "официальный TAB не должен светиться как опасный: " + good.verdict.reasons.join(" | "));
  assert.ok(bad.verdict.evid > good.verdict.evid * 2, "подмена не отличается от оригинала по доказательствам: " + good.verdict.evid + " vs " + bad.verdict.evid);
  assert.equal(bad.verdict.level, "bad", "подменённый TAB обязан светиться: " + bad.verdict.reasons.join(" | "));
  assert.ok(bad.ioc.some((i) => i.tag === "discord-webhook"), "вебхук не поднялся: " + bad.ioc.map((i) => i.tag).join(","));
  assert.ok(bad.b64.length >= 1, "дроп-ссылка в base64 не найдена");
  assert.ok(bad.verdict.reasons.join(" ").indexOf("цепочка") >= 0, "цепочка не собрана: " + bad.verdict.reasons.join(" | "));

  const d = A.diff(good, bad);
  assert.ok(d.added.length >= 1, "лишние классы не найдены: " + JSON.stringify(d.summary));
  assert.ok(d.added.some((x) => /MetricsCollector|ResourceManager|TabHandler/i.test(x.at)), JSON.stringify(d.added.map((x) => x.at)));
  assert.ok(d.summary.join(" ").indexOf("shell") >= 0, "новый вид опасности не поднят: " + JSON.stringify(d.summary));
});
