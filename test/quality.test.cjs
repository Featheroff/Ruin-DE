// Движок «Разбор плагина на качество»: правила проверяются на синтетических .class,
// собранных руками — без JDK и без сети. Отдельный тест (если jar на месте) гоняет
// движок по трём нашим релизным jar и требует, чтобы разбор не дал ошибок.
//
// Синтетический класс здесь НЕ копия того, что делает audit.test.cjs: там важен пул
// констант, а тут — атрибут Code с exception_table, потому что ровно по нему правила
// различают «пустой catch», «молчаливый фолбэк» и «переброс».

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const E = require("../src/engine.js");
const Q = require("../src/quality.js");

const ROOT = path.resolve(__dirname, "..", "..");
const RELEASE_JARS = [
  path.join(ROOT, "FeatherPunish", "release", "FeatherPunish-1.0.0.jar"),
  path.join(ROOT, "Ruin-RegenZone", "release", "Ruin-RegenZone-1.1.0.jar"),
  path.join(ROOT, "Ruin-Watch", "release", "Ruin-Watch-1.0.0.jar"),
].filter((p) => fs.existsSync(p));

/* --------------------------------------------------------- сборка .class на лету */

function u16(n) { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff, 0); return b; }
function u32(n) { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0, 0); return b; }

// Мнемоники, которых хватает, чтобы описать тело обработчика. len — размер инструкции.
const OPS = {
  nop: [0x00, 1], aconst_null: [0x01, 1], iconst_0: [0x03, 1], lconst_0: [0x09, 1],
  aload_0: [0x19, 1], aload_1: [0x1a, 1], iload_1: [0x1b, 1], lload_1: [0x1d, 1],
  astore_1: [0x4a, 1], pop: [0x57, 1],
  ireturn: [0xac, 1], lreturn: [0xad, 1], areturn: [0xb0, 1], return: [0xb1, 1], athrow: [0xbf, 1],
  ldc: [0x12, 2], ldc_w: [0x13, 3], getstatic: [0xb2, 3], putstatic: [0xb3, 3],
  invokespecial: [0xb7, 3], invokestatic: [0xb8, 3], invokevirtual: [0xb6, 3],
  anewarray: [0xbd, 3], checkcast: [0xc0, 3], instanceof: [0xc1, 3],
};

/**
 * items — строка ("return") либо {op:"invokestatic", ref:{cls,name,desc}} /
 * {op:"ldc_w", str:"getFoo"}. Возвращает байты и карту offset'ов по индексу инструкции.
 * meta[1] — размер инструкции после опкода: 1 = индекс в один байт (ldc), 3 = два байта
 * (ldc_w, invoke*: их javac всегда кладёт wide). Ошибиться здесь нельзя: движок идёт по
 * таблице длин, и лишний байт сдвинет всю остаток метода.
 */
function asm(cp, items) {
  const parts = [], offs = [];
  let at = 0;
  (items || []).forEach((raw) => {
    const it = typeof raw === "string" ? { op: raw } : raw;
    const meta = OPS[it.op];
    if (!meta) throw new Error("неизвестная мнемоника: " + it.op);
    offs.push(at);
    parts.push(Buffer.from([meta[0]]));
    let idx = null;
    if (it.ref) idx = cp.methodref(it.ref.cls, it.ref.name, it.ref.desc || "()V");
    else if (it.field) idx = cp.fieldref(it.field.cls, it.field.name, it.field.desc || "()V");
    else if (it.str != null) idx = cp.str(it.str);
    let len = 1;
    if (meta[1] >= 2) {
      parts.push(meta[1] === 2 ? Buffer.from([(idx || 0) & 0xff]) : u16(idx || 0));
      len = meta[1];
    }
    at += len;
  });
  return { bytes: Buffer.concat(parts), offs: offs };
}

/**
 * Минимальный, но честный .class: пул, поля, методы с Code и exception_table.
 * methods: [{name, desc, access, code:[...], handlers:[{from,to,at,catch}], maxStack, maxLocals}]
 * Индексы from/to/at — в инструкции массива code; «end» считается как начало следующей.
 *
 * Пул индексируется с 1, и ссылка занимает слот ПОСЛЕ своих детей: индекс надо считать
 * после addUtf8/addClass/addNat, иначе резолв молча уезжает на соседнюю строку и catchType
 * становится «?» — ровно та ловушка, на которой этот билдер и проверяется.
 */
function mkClass(opt) {
  opt = opt || {};
  const entries = [], cache = new Map();
  const cp = {
    utf8(s) {
      if (cache.has("u:" + s)) return cache.get("u:" + s);
      const buf = Buffer.from(s, "utf8");
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([1]), u16(buf.length), buf]));
      cache.set("u:" + s, at);
      return at;
    },
    cls(internal) {
      if (cache.has("c:" + internal)) return cache.get("c:" + internal);
      const ni = cp.utf8(internal);
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([7]), u16(ni)]));
      cache.set("c:" + internal, at);
      return at;
    },
    nat(name, desc) {
      const k = "n:" + name + desc;
      if (cache.has(k)) return cache.get(k);
      const ni = cp.utf8(name), di = cp.utf8(desc);
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([12]), u16(ni), u16(di)]));
      cache.set(k, at);
      return at;
    },
    methodref(c, name, desc) {
      const k = "m:" + c + "." + name + desc;
      if (cache.has(k)) return cache.get(k);
      const ci = cp.cls(c), ni = cp.nat(name, desc);
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([10]), u16(ci), u16(ni)]));
      cache.set(k, at);
      return at;
    },
    fieldref(c, name, desc) {
      const k = "f:" + c + "." + name + desc;
      if (cache.has(k)) return cache.get(k);
      const ci = cp.cls(c), ni = cp.nat(name, desc);
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([9]), u16(ci), u16(ni)]));
      cache.set(k, at);
      return at;
    },
    str(s) {
      const k = "s:" + s;
      if (cache.has(k)) return cache.get(k);
      const si = cp.utf8(s);
      const at = entries.length + 1;
      entries.push(Buffer.concat([Buffer.from([8]), u16(si)]));
      cache.set(k, at);
      return at;
    },
  };

  const objIdx = cp.cls(opt.superName || "java/lang/Object");
  (opt.refs || []).forEach((r) => cp.methodref(r.cls, r.name, r.desc || "()V"));
  (opt.strings || []).forEach((s) => cp.str(s));
  (opt.catchTypes || []).forEach((t) => cp.cls(t));

  const CODE = cp.utf8("Code");
  (opt.methods || []).forEach((m) => { cp.utf8(m.name); cp.utf8(m.desc || "()V"); (m.code || []).forEach((raw) => {
    const it = typeof raw === "string" ? { op: raw } : raw;
    if (it.ref) cp.methodref(it.ref.cls, it.ref.name, it.ref.desc || "()V");
    if (it.field) cp.fieldref(it.field.cls, it.field.name, it.field.desc || "()V");
    if (it.str != null) cp.str(it.str);
  }); (m.handlers || []).forEach((h) => { if (h.catch) cp.cls(h.catch); }); });
  (opt.fields || []).forEach((f) => { cp.utf8(f.name); cp.utf8(f.desc || "I"); });
  cp.utf8(opt.sourceFile || "Sample.java");
  const thisIdx = cp.cls(opt.thisName || "Sample");

  const body = [];
  body.push(Buffer.from([0xca, 0xfe, 0xba, 0xbe]), u16(0), u16(opt.major == null ? 52 : opt.major));
  body.push(u16(entries.length + 1));
  entries.forEach((e) => body.push(e));

  body.push(u16(opt.access == null ? 0x21 : opt.access), u16(thisIdx), u16(opt.superIdx == null ? objIdx : opt.superIdx), u16(0));

  const fields = opt.fields || [];
  body.push(u16(fields.length));
  fields.forEach((f) => {
    body.push(u16(f.access == null ? 1 : f.access), u16(cp.utf8(f.name)), u16(cp.utf8(f.desc || "I")), u16(0));
  });

  const methods = opt.methods || [];
  body.push(u16(methods.length));
  methods.forEach((m) => {
    const a = asm(cp, m.code);
    const hs = (m.handlers || []).map((h) => {
      const start = a.offs[h.from] || 0;
      const end = h.to != null ? (a.offs[h.to + 1] != null ? a.offs[h.to + 1] : a.bytes.length) : a.bytes.length;
      const handler = a.offs[h.at] || 0;
      return { start, end, handler, idx: h.catch ? cp.cls(h.catch) : 0 };
    });
    const inner = [];
    inner.push(u16(m.maxStack == null ? 3 : m.maxStack), u16(m.maxLocals == null ? 6 : m.maxLocals));
    inner.push(u32(a.bytes.length), a.bytes, u16(hs.length));
    hs.forEach((h) => inner.push(u16(h.start), u16(h.end), u16(h.handler), u16(h.idx)));
    inner.push(u16(0));
    const data = Buffer.concat(inner);
    body.push(u16(m.access == null ? 9 : m.access), u16(cp.utf8(m.name)), u16(cp.utf8(m.desc || "()V")), u16(1));
    body.push(u16(CODE), u32(data.length), data);
  });

  body.push(u16(0));
  return new Uint8Array(Buffer.concat(body));
}

function mkJar(files) {
  return E.zipStore(Object.keys(files).map((name) => ({
    name, data: files[name] instanceof Uint8Array ? files[name] : Buffer.from(String(files[name]), "utf8"),
  })));
}

/** class с одним методом, где try — вызов, а обработчик — то, что передали.
 * Родитель — JavaPlugin: иначе на фикстуре с plugin.yml законно сработал бы
 * yml.main-not-plugin, и тест проверял бы не то. */
function catchClass(type, handlerItems, opt) {
  opt = opt || {};
  return mkClass({
    thisName: opt.thisName || "com/featheroff/sample/Sample",
    superName: opt.superName || "org/bukkit/plugin/java/JavaPlugin",
    methods: [{
      name: opt.name || "run", desc: opt.desc || "()V",
      code: [{ op: "invokestatic", ref: { cls: "java/lang/System", name: "currentTimeMillis", desc: "()J" } }]
        .concat(opt.tail || [], handlerItems),
      handlers: [{ from: 0, to: 0, at: 1 + (opt.tail || []).length, catch: type }],
    }],
    access: opt.access,
  });
}

const YML = "name: Sample\nversion: 1.0.0\nmain: com.featheroff.sample.Sample\napi-version: '1.16'\n";

function ids(rep) { return rep.findings.map((f) => f.rule); }
function has(rep, id) { return ids(rep).indexOf(id) >= 0; }
function hits(rep, id) { return rep.findings.filter((f) => f.rule === id); }

/* ------------------------------------------------------------------ классификация */

test("пустой catch, фолбэк и переброс различаются по байткоду", () => {
  const empty = Q.facts(catchClass("java/lang/Exception", [{ op: "return" }]), "com/featheroff/sample/Sample.class");
  assert.ok(empty.ok, empty.error);
  assert.deepEqual(empty.methods[0].catches.map((h) => [h.type, h.empty, h.returns, h.silent]),
    [["java.lang.Exception", true, false, true]]);

  const fb = Q.facts(catchClass("java/lang/RuntimeException", [{ op: "lconst_0" }, { op: "lreturn" }],
    { name: "parseTime", desc: "()J" }), "com/featheroff/sample/Sample.class");
  assert.equal(fb.methods[0].catches[0].empty, false, "возврат значения — не пустой catch");
  assert.equal(fb.methods[0].catches[0].returns, true);

  const thrower = Q.facts(catchClass("java/lang/Exception", [{ op: "astore_1" }, { op: "athrow" }]),
    "com/featheroff/sample/Sample.class");
  assert.equal(thrower.methods[0].catches[0].empty, false);
  assert.equal(thrower.methods[0].catches[0].silent, false, "переброс — не тишина");

  const logged = Q.facts(catchClass("java/lang/Exception",
    [{ op: "invokestatic", ref: { cls: "java/util/logging/Logger", name: "warning", desc: "(Ljava/lang/String;)V" } }]),
    "com/featheroff/sample/Sample.class");
  assert.equal(logged.methods[0].catches[0].empty, false);
  assert.equal(logged.methods[0].catches[0].silent, false, "лог в обработчике виден");
});

test("граница тела — по offset'ам хендлеров, а не по end защищаемого участка", () => {
  // Два обработчика подряд: если взять h.end как конец тела, второй «растворится» в первом.
  const cls = mkClass({
    thisName: "com/featheroff/sample/Sample",
    methods: [{
      name: "run", desc: "()V",
      code: [
        { op: "invokestatic", ref: { cls: "java/lang/System", name: "currentTimeMillis", desc: "()J" } },
        { op: "return" },
        { op: "astore_1" }, { op: "athrow" },
      ],
      handlers: [
        { from: 0, to: 0, at: 1, catch: "java/lang/Exception" },
        { from: 0, to: 0, at: 2, catch: "java/lang/Error" },
      ],
    }],
  });
  const f = Q.facts(cls, "com/featheroff/sample/Sample.class");
  assert.equal(f.methods[0].catches.length, 2);
  assert.equal(f.methods[0].catches[0].empty, true, "первый обработчик — голая return-ветка");
  assert.equal(f.methods[0].catches[1].empty, false, "второй — переброс, и его видно");
});

test("multi-catch склеивается в один обработчик", () => {
  const cls = mkClass({
    thisName: "com/featheroff/sample/Sample",
    methods: [{
      name: "run", desc: "()V",
      code: [{ op: "invokestatic", ref: { cls: "java/lang/System", name: "nanoTime", desc: "()J" } }, { op: "return" }],
      handlers: [
        { from: 0, to: 0, at: 1, catch: "java/io/IOException" },
        { from: 0, to: 0, at: 1, catch: "java/sql/SQLException" },
      ],
    }],
  });
  const f = Q.facts(cls, "com/featheroff/sample/Sample.class");
  assert.equal(f.methods[0].catches.length, 1);
  assert.equal(f.methods[0].catches[0].type, "java.io.IOException | java.sql.SQLException");
});

/* ------------------------------------------------------------------------ правила */

test("пустой catch — bad, а NoSuchFieldError из switch-разметки — нет", () => {
  const bad = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": catchClass("java/lang/Exception", [{ op: "return" }]),
  }), "bad.jar", {});
  assert.ok(has(bad, "err.empty-catch"), "тихий catch обязан найтись");
  assert.equal(hits(bad, "err.empty-catch")[0].level, "bad");

  const sw = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample$1.class": catchClass("java/lang/NoSuchFieldError", [{ op: "return" }],
      { thisName: "com/featheroff/sample/Sample$1", name: "<clinit>" }),
  }), "switch.jar", {});
  assert.ok(!has(sw, "err.empty-catch"), "javac кладёт пустой catch вокруг $SwitchMap — это не код автора");
});

test("молчаливый фолбэк — info, а не bad", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": catchClass("java/lang/RuntimeException",
      [{ op: "lconst_0" }, { op: "lreturn" }], { name: "parseTime", desc: "()J" }),
  }), "fb.jar", {});
  assert.ok(!has(rep, "err.empty-catch"));
  assert.ok(has(rep, "err.fallback-catch"));
  assert.equal(hits(rep, "err.fallback-catch")[0].level, "info");
});

test("широкий catch по Exception/Throwable виден отдельно", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": catchClass("java/lang/Throwable",
      [{ op: "invokestatic", ref: { cls: "java/lang/System", name: "gc", desc: "()V" } }]),
  }), "broad.jar", {});
  assert.ok(has(rep, "err.broad-catch"));
  assert.ok(!has(rep, "err.empty-catch"), "в теле есть вызов — значит catch не пустой");
  assert.ok(has(rep, "err.silent-catch"), "но лога нет — это замечание");
});

test("plugin.yml: loadbefore легален, абракадабра — нет", () => {
  const ok = Q.review(mkJar({
    "plugin.yml": YML + "loadbefore: [Other]\nlibraries:\n  - com.zaxxer:HikariCP:5.0.1\n",
    "com/featheroff/sample/Sample.class": mkClass({ thisName: "com/featheroff/sample/Sample", access: 0x21 }),
  }), "ok.jar", {});
  assert.ok(!has(ok, "yml.unknown-keys"), "loadbefore — ключ Bukkit/Paper");

  const bad = Q.review(mkJar({
    "plugin.yml": YML + "not-a-real-key: 1\n",
    "com/featheroff/sample/Sample.class": mkClass({ thisName: "com/featheroff/sample/Sample" }),
  }), "bad.jar", {});
  assert.ok(has(bad, "yml.unknown-keys"));
});

test("без plugin.yml и без main в классах — два отдельных bad", () => {
  const noYml = Q.review(mkJar({ "a/Sample.class": mkClass({ thisName: "a/Sample" }) }), "noyml.jar", {});
  assert.ok(has(noYml, "yml.missing"));

  const ghost = Q.review(mkJar({
    "plugin.yml": "name: Sample\nversion: 1.0\nmain: com.featheroff.sample.Ghost\n",
    "com/featheroff/sample/Sample.class": mkClass({ thisName: "com/featheroff/sample/Sample" }),
  }), "ghost.jar", {});
  assert.ok(has(ghost, "yml.main-absent"));
  assert.ok(!has(ghost, "yml.missing"));
});

test("getCommand(\"x\"), которой нет в plugin.yml", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML + "commands:\n  shown:\n    description: ok\n",
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "onEnable", desc: "()V",
        code: [{ op: "ldc_w", str: "hidden" },
          { op: "invokevirtual", ref: { cls: "org/bukkit/plugin/java/JavaPlugin", name: "getCommand", desc: "(Ljava/lang/String;)Lorg/bukkit/command/PluginCommand;" } },
          { op: "pop" }, { op: "return" }],
      }],
    }),
  }), "cmd.jar", {});
  assert.ok(has(rep, "yml.getcommand"), "команда берётся, но её нет в yml");
  assert.match(hits(rep, "yml.getcommand")[0].text, /hidden/);
});

test("зашейденные чужие классы не судятся", () => {
  const mine = catchClass("java/lang/Exception", [{ op: "return" }]);
  const theirs = catchClass("java/lang/Exception", [{ op: "return" }], {
    thisName: "com/featheroff/sample/libs/hikari/Pool",
  });
  const rep = Q.review(mkJar({ "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": mine,
    "com/featheroff/sample/libs/hikari/Pool.class": theirs }), "shaded.jar", {});
  assert.equal(rep.stats.classes, 2);
  assert.equal(rep.stats.shaded, 1);
  assert.equal(hits(rep, "err.empty-catch").length, 1, "находка только из своего кода");
  assert.equal(hits(rep, "err.empty-catch")[0].at, "com/featheroff/sample/Sample.class");
});

test("minJavaForApi считает по номеру функции, а не по «1.»", () => {
  assert.equal(Q.minJavaForApi("1.8"), 8);
  assert.equal(Q.minJavaForApi("1.16.5"), 8);
  assert.equal(Q.minJavaForApi("1.17"), 16);
  assert.equal(Q.minJavaForApi("'1.20.1'"), 17);
  assert.equal(Q.minJavaForApi("1.20.5"), 21);
  assert.equal(Q.minJavaForApi("1.21"), 21);
  assert.equal(Q.minJavaForApi("abc"), null);
  assert.equal(Q.minJavaForApi(""), null);
});

test("байткод новее api-version — info: на Java 17 такой jar работает", () => {
  const r = Q.RULE_BY_ID["yml.class-version"];
  assert.equal(r.level, "info", "это предупреждение про сборку, а не поломка");
});

/* ------------------------------------------------------------------------- балл */

test("балл — среднее категорий с насыщением, а не сумма снятий", () => {
  const rep = Q.review(mkJar({ "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample", superName: "org/bukkit/plugin/java/JavaPlugin",
    }) }), "clean.jar", {});
  assert.ok(rep.score >= 95, "чистый jar без кода не может терять баллы: " + rep.score);
  assert.equal(rep.grade, Q.grade(rep.score));
  rep.groups.forEach((g) => {
    assert.ok(g.score >= 0 && g.score <= 100);
    assert.equal(g.score, Math.round(Math.max(0, 100 - Math.min(g.lost, 45)) * 10) / 10);
  });

  // Десять пустых catch'ей не должны обнулять балл: снятие категории ограничено.
  const many = [];
  for (let i = 0; i < 10; i++) many.push(["com/featheroff/sample/C" + i + ".class",
    catchClass("java/lang/Exception", [{ op: "return" }], { thisName: "com/featheroff/sample/C" + i })]);
  const dirty = Q.review(mkJar(Object.fromEntries(many.concat([["plugin.yml", YML]]))), "dirty.jar", {});
  assert.ok(dirty.groups.find((g) => g.id === "err").lost <= 45, "потолок категории");
  assert.ok(dirty.score > 55, "десять однотипных находок — это минус, а не ноль: " + dirty.score);
  assert.ok(dirty.score < rep.score, "грязный обязан быть ниже чистого");
});

test("находки с одинаковым местом схлопываются в одну с множителем", () => {
  const cls = mkClass({
    thisName: "com/featheroff/sample/Sample",
    methods: [0, 1].map((i) => ({
      name: "m" + i, desc: "()V",
      code: [{ op: "invokestatic", ref: { cls: "java/lang/System", name: "gc", desc: "()V" } }, { op: "return" }],
      handlers: [{ from: 0, to: 0, at: 1, catch: "java/lang/Exception" }],
    })),
  });
  const rep = Q.review(mkJar({ "plugin.yml": YML, "com/featheroff/sample/Sample.class": cls }), "dup.jar", {});
  const f = hits(rep, "err.empty-catch");
  assert.equal(f.length, 1, "одно и то же место не печатается дважды");
  assert.equal(f[0].n, 2);
});

/* ------------------------------------------------------------------- вызовы API */

test("чанковый проход даёт тот же отчёт, что и review", () => {
  const jar = mkJar({ "plugin.yml": YML, "com/featheroff/sample/Sample.class": catchClass("java/io/IOException", [{ op: "return" }]) });
  const sess = Q.begin("chunky.jar", {});
  let seen = 0;
  Q.walk(jar, sess, { progress: (done) => { seen = done; } });
  assert.ok(seen >= 2, "progress обязан дойти до числа записей");
  const chunky = sess.finish();
  const whole = Q.review(jar, "chunky.jar", {});
  assert.equal(chunky.score, whole.score);
  assert.deepEqual(ids(chunky), ids(whole));
});

test("битый вход не роняет движок, а ложится в errors", () => {
  const junk = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const rep = Q.review(junk, "junk.jar", {});
  assert.ok(rep && typeof rep.score === "number");
  assert.ok((rep.errors || []).length, "ошибка разбора должна быть названа");
  assert.ok(rep.grade);
});

test("markdown: категории, балл, множители и честные границы", () => {
  const rep = Q.review(mkJar({ "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": catchClass("java/lang/Exception", [{ op: "return" }]) }), "md.jar", {});
  const md = Q.toMarkdown(rep);
  assert.match(md, /# Разбор на качество: md\.jar/);
  assert.match(md, /Балл \d+(\.\d+)? из 100/);
  assert.ok(md.indexOf("категорий") >= 0, "объяснение методики обязательно");
  Q.CATS.forEach((c) => { if (rep.groups.find((g) => g.id === c.id).findings.length) assert.ok(md.indexOf(c.title) >= 0, c.title); });
  assert.ok(md.indexOf("Как чинить:") >= 0);
  assert.equal(Q.toMarkdown(null), "");
});

/* ------------------------------------------------------------- на настоящих jar */

(RELEASE_JARS.length ? test : test.skip)("свои release-jar: разбор без ошибок и без обнуления балла", () => {
  RELEASE_JARS.forEach((p) => {
    const b = fs.readFileSync(p);
    const rep = Q.review(new Uint8Array(b.buffer, b.byteOffset, b.length), path.basename(p), {});
    assert.deepEqual(rep.errors, [], path.basename(p) + ": " + rep.errors.join(" | "));
    assert.ok(rep.stats.classes > 0, path.basename(p));
    assert.ok(rep.stats.ownClasses > 0, path.basename(p) + ": не нашлось своего кода");
    // Плагины, которые мы сами выдаём, не должны выглядеть мусором.
    assert.ok(rep.score >= 65 && rep.score <= 100, path.basename(p) + " = " + rep.score);
    assert.ok(rep.score === Math.round(rep.score * 10) / 10, "балл округлён до знака");
  });
});

/* ---------------------------------------------------- профили, категории, сравнение */

// Профиль и набор категорий — это не косметика: от них зависит балл. Поэтому здесь
// сверяется не «кнопка нажимается», а арифметика на одной и той же фикстуре.

test("профили: строгий строже обычного, «только критическое» не судит справки", () => {
  assert.equal(Q.PROFILES.length, 3, "профиля три — обычный, строгий, только критическое");
  Q.PROFILES.forEach((p) => {
    assert.ok(p.title && p.note, "у профиля «" + p.id + "» нет подписи — в UI он будет загадкой");
    assert.ok(p.mult > 0 && p.catCap > 0 && p.badCap > 0, "профиль «" + p.id + "» без множителей не считает балл");
  });

  const jar = mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": catchClass("java/lang/RuntimeException",
      [{ op: "lconst_0" }, { op: "lreturn" }], { name: "parseTime", desc: "()J" }),
  });
  const normal = Q.review(jar, "prof.jar", {});
  const strict = Q.review(jar, "prof.jar", { profile: "strict" });
  const crit = Q.review(jar, "prof.jar", { profile: "critical" });

  assert.equal(normal.profile.id, "normal", "по умолчанию — обычный, как в релизе");
  assert.ok(normal.findings.length, "фикстура обязана что-то находить");
  assert.ok(normal.findings.every((f) => f.level === "info"),
    "здесь должны быть только справки, иначе тест про другое: " + ids(normal).join(", "));
  assert.ok(normal.findings.every((f) => f.noScore === 0), "в обычном профиле всё считается");
  assert.ok(strict.score <= normal.score,
    "строгий не может быть мягче: " + strict.score + " против " + normal.score);
  assert.equal(crit.score, 100, "в «только критическом» справки видны, но балл не двигаются");
  assert.ok(crit.findings.every((f) => f.noScore === 1));
  assert.equal(crit.noScore, crit.findings.length, "noScore — счётчик для плашки «не влияет на балл»");
  assert.equal(Q.review(jar, "prof.jar", { profile: "нет-такого" }).profile.id, "normal",
    "неизвестный id обязан молча вернуться к обычному, а не уронить разбор");
});

test("категории: выключенные не запускаются и не входят в балл", () => {
  const jar = mkJar({
    "plugin.yml": YML + "not-a-real-key: 1\n",
    "com/featheroff/sample/Sample.class": catchClass("java/lang/Exception", [{ op: "return" }]),
  });
  const all = Q.review(jar, "cats.jar", {});
  assert.ok(has(all, "err.empty-catch") && has(all, "yml.unknown-keys"), "фикстура должна цеплять две категории");

  const only = Q.review(jar, "cats.jar", { cats: ["yml"] });
  assert.ok(!has(only, "err.empty-catch"), "правила выключенной категории не должны запускаться");
  assert.ok(has(only, "yml.unknown-keys"));
  assert.equal(only.groups.length, 1);
  assert.equal(only.groups[0].id, "yml");
  assert.equal(only.catsOff.length, Q.CATS.length - 1, "отчёт обязан назвать, что не судилось");
  assert.equal(only.rules.total, Q.RULES.filter((r) => r.cat === "yml").length,
    "«правил сработало N из M» считается по включённым категориям");
  assert.ok(only.score > all.score, "выключить категорию с находкой — значит поднять балл");

  const off = {};
  Q.CATS.forEach((c) => { off[c.id] = 0; });
  assert.equal(Q.review(jar, "cats.jar", { cats: off }).groups.length, Q.CATS.length,
    "выключить всё нельзя: пустой выбор трактуется как «все», иначе 0 баллов выглядело бы приговором");
});

test("compat: нутряные классы, старый chat и Paper-only видно в отчёте", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "run", desc: "()V", code: [
          { op: "invokestatic", ref: { cls: "net/minecraft/server/MinecraftServer", name: "getServer", desc: "()Lnet/minecraft/server/MinecraftServer;" } },
          { op: "pop" },
          { op: "invokevirtual", ref: { cls: "net/md_5/bungee/api/chat/ComponentBuilder", name: "append", desc: "(Ljava/lang/String;)Lnet/md_5/bungee/api/chat/ComponentBuilder;" } },
          { op: "pop" },
          { op: "invokestatic", ref: { cls: "io/papermc/paper/plugin/lifecycle/event/LifecycleEvents", name: "get", desc: "()V" } },
          { op: "pop" }, { op: "return" }],
      }],
    }),
  }), "compat.jar", {});
  assert.ok(has(rep, "compat.nms"), "net.minecraft — это не API: " + ids(rep).join(", "));
  assert.ok(has(rep, "compat.legacy-chat"));
  assert.ok(has(rep, "compat.paper-only"));
  assert.equal(rep.stats.nms, 1, "внутренних обращений — ровно одно");
  assert.equal(hits(rep, "compat.nms")[0].level, "warn");
  assert.ok(!has(rep, "deps.external-refs"), "JDK/Bukkit/NMS в «чужих классах» не считаются");
});

test("compat: обещанный Folia без region-планировщика и NMS по имени-строке", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML + "folia-supported: true\n",
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "server", desc: "()V", code: [
          { op: "ldc_w", str: "org.bukkit.craftbukkit.v1_20_R3.MinecraftServer" },
          { op: "invokestatic", ref: { cls: "java/lang/Class", name: "forName", desc: "(Ljava/lang/String;)Ljava/lang/Class;" } },
          { op: "pop" }, { op: "return" }],
      }],
    }),
  }), "folia.jar", {});
  assert.ok(has(rep, "compat.folia-promise"), "флаг есть, region-/async-планировщика нет");
  assert.ok(has(rep, "compat.nms-reflect"), "имя внутреннего класса прилетело строкой");

  const honest = Q.review(mkJar({
    "plugin.yml": YML + "folia-supported: true\n",
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "run", desc: "()V", code: [
          { op: "invokevirtual", ref: { cls: "io/papermc/paper/plugin/PluginLifecycleManager", name: "getRegionScheduler", desc: "()V" } },
          { op: "return" }],
      }],
    }),
  }), "folia-ok.jar", {});
  assert.ok(!has(honest, "compat.folia-promise"), " region-планировщик вызывается — претензии нет");
});

test("deps: чужие вызовы, undeclared libraries и библиотека своим пакетом", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "json", desc: "()V", code: [
          { op: "invokestatic", ref: { cls: "com/google/gson/JsonParser", name: "parseString", desc: "(Ljava/lang/String;)Lcom/google/gson/JsonElement;" } },
          { op: "pop" }, { op: "return" }],
      }],
    }),
    "org/apache/commons/lang3/StringUtils.class": mkClass({ thisName: "org/apache/commons/lang3/StringUtils", access: 0x21 }),
  }), "deps.jar", {});
  assert.ok(has(rep, "deps.external-refs"), "gson в архива нет: " + ids(rep).join(", "));
  assert.ok(has(rep, "deps.relocation-leak"), "commons-lang зашит своим пакетом — это конфликт на сервере");
  assert.ok(has(rep, "deps.libraries-undeclared"), "libraries в plugin.yml пустой");
  assert.equal(rep.stats.extRoots, 1, "считается по корню пакета, а не по каждому вызову");

  const declared = Q.review(mkJar({
    "plugin.yml": YML + "libraries:\n  - com.google.code.gson:gson:2.10.1\n",
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "json", desc: "()V", code: [
          { op: "invokestatic", ref: { cls: "com/google/gson/JsonParser", name: "parseString", desc: "()V" } },
          { op: "pop" }, { op: "return" }],
      }],
    }),
  }), "declared.jar", {});
  assert.ok(!has(declared, "deps.libraries-undeclared"), "libraries объявлен — претензии нет");
});

test("deps: зависимость, о которой в коде ни слова", () => {
  const rep = Q.review(mkJar({
    "plugin.yml": YML + "softdepend:\n  - PhantomPlugin\n",
    "com/featheroff/sample/Sample.class": mkClass({ thisName: "com/featheroff/sample/Sample", access: 0x21 }),
  }), "dep.jar", {});
  assert.ok(has(rep, "deps.depend-unused"), "имя зависимости не встречается нигде в коде");

  const used = Q.review(mkJar({
    "plugin.yml": YML + "softdepend:\n  - PhantomPlugin\n",
    "com/featheroff/sample/Sample.class": mkClass({
      thisName: "com/featheroff/sample/Sample",
      methods: [{
        name: "hook", desc: "()V",
        code: [{ op: "ldc_w", str: "Plugin phantOmPlugin said hi" }, { op: "pop" }, { op: "return" }],
      }],
    }),
  }), "dep-ok.jar", {});
  assert.ok(!has(used, "deps.depend-unused"), "имя мелькнуло в строке — значит хук есть, не врать");
});

test("pack: огромный файл и никем не названный ресурс", () => {
  // Класс обязан что-то говорить строками: без строк в байткоде правилу не на что опираться,
  // и честный ответ движка — молчать, а не выдумывать «лишний файл».
  const say = (str) => mkClass({
    thisName: "com/featheroff/sample/Sample",
    methods: [{ name: "run", desc: "()V", code: [{ op: "ldc_w", str: str }, { op: "pop" }, { op: "return" }] }],
  });
  const rep = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": say("config"),
    "data/world-dump.json": new Uint8Array(Buffer.alloc(2500 * 1024, 0x20)),
    "notes/secret-list.txt": "ничего полезного\n",
  }), "pack.jar", {});
  assert.ok(has(rep, "pack.huge-entry"), "2,4 МБ внутри jar — это случайность: " + ids(rep).join(", "));
  assert.match(hits(rep, "pack.huge-entry")[0].text, /2\.4 МБ/);
  assert.ok(has(rep, "pack.unused-resource"), "имя файла не встречается ни в одной строке байткода");
  assert.deepEqual(hits(rep, "pack.unused-resource").map((f) => f.at).sort(),
    ["data/world-dump.json", "notes/secret-list.txt"], "оба молчаливых файла названы");
  assert.ok(rep.findings.filter((f) => f.cat === "pack").every((f) => f.at !== "plugin.yml"),
    "служебные файлы плагина правило «лишний ресурс» судить не должно");

  const named = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/Sample.class": say("notes/secret-list.txt"),
    "notes/secret-list.txt": "тут всё названо\n",
  }), "pack-ok.jar", {});
  assert.equal(hits(named, "pack.unused-resource").length, 0,
    "файл назван литералом — претензии нет");
});

test("compare: таблица баллов, лучший сверху, markdown без пустых ячеек", () => {
  const clean = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/A.class": mkClass({ thisName: "com/featheroff/sample/A", access: 0x21 }),
  }), "a.jar", {});
  const dirty = Q.review(mkJar({
    "plugin.yml": YML,
    "com/featheroff/sample/B.class": catchClass("java/lang/Exception", [{ op: "return" }], { thisName: "com/featheroff/sample/B" }),
  }), "b.jar", {});

  assert.equal(Q.compare([]), null, "пустой список — не таблица");
  const cmp = Q.compare([clean, null, dirty]);
  assert.equal(cmp.rows.length, 2, "мусор входе выбрасывается");
  assert.equal(cmp.rows[0].name, "a.jar", "сортировка — лучший сверху");
  assert.equal(cmp.best, "a.jar");
  assert.equal(cmp.worst, "b.jar");
  assert.ok(cmp.spread > 0, "разброс обязан быть виден");
  assert.ok(cmp.avg > 0 && cmp.avg <= 100);
  assert.equal(cmp.rows[1].by.err < 100, true, "у грязного категория «ошибки» проседает");
  assert.deepEqual(cmp.cats.map((c) => c.id), Q.CATS.map((c) => c.id), "в таблице — все категории");
  assert.equal(cmp.rows[0].profile, "обычный", "в сравнении видно, каким профилем считали");

  const md = Q.compareMarkdown(cmp);
  assert.match(md, /# Сравнение разборов: 2 архива/);
  assert.match(md, /\| \*\*a\.jar\*\* \|/);
  assert.equal(Q.compareMarkdown(null), "");
  const one = Q.compareMarkdown(Q.compare([clean]));
  assert.match(one, /Разобран один архив — a\.jar/, "на одном файле нельзя писать «лучше всех — a.jar, хуже — a.jar»");
});

/* ----------------------------------------------------------------- проводка экрана */

// Глазом вкладку не проверить: «открылась и ладно». Ломается же это всегда одинаково и
// молча — файл переименовали, тег убрали, кнопку перенесли. Поэтому здесь сверяется
// именно цепочка: скрипт → модуль → вкладка → кнопка → клавиша → стили.

const DE = path.resolve(__dirname, "..");
const srcFile = (p) => fs.readFileSync(path.join(DE, p), "utf8");
const appJs = srcFile("src/app.js");
const pageHtml = srcFile("index.html");
const buildJs = srcFile("build.js");

test("модуль доступен под тем именем, которое читает экран", () => {
  assert.equal(typeof globalThis.RuinQuality, "object", "UMD не выставил RuinQuality");
  assert.equal(globalThis.RuinQuality, Q, "require и глобал обязаны быть одним объектом");
  assert.equal(globalThis.RuinQuality.version, Q.version);
  assert.match(appJs, /root\.RuinQuality/, "app.js не обращается к RuinQuality");
});

test("сборка: quality.js инлайнится в Ruin-DE.html", () => {
  assert.ok(buildJs.includes('"src/quality.js"'), "build.js не знает про quality.js");
  assert.ok(pageHtml.includes('<script src="src/quality.js"></script>'), "в index.html нет тега скрипта");
  // Скрипт обязан идти раньше app.js: экран читает модуль в момент вызова, а не при загрузке,
  // но порядок в build.js и в разметке должен совпадать — иначе «работает дома, падает в exe».
  assert.ok(buildJs.indexOf("quality.js") < buildJs.indexOf('"src/app.js"'));
  assert.ok(pageHtml.indexOf('src/quality.js') < pageHtml.indexOf('src/app.js'));
});

test("экран: вкладка, кнопка главного экрана, клавиша и чтение файла", () => {
  assert.ok(appJs.includes('["quality", "Качество"'), "полоса вкладок не объявлена");
  assert.ok(appJs.includes('AUD.tab === "quality"'), "auditView не ветвится по вкладке");
  assert.match(appJs, /qualityView\(box\)/, "ветка не вызывает экран качества");
  assert.ok(appJs.includes('b6.id = "homeQuality"'), "на главном экране кнопки нет");
  assert.ok(appJs.includes('k === "q"'), "Alt+Q не обработан");
  assert.ok(appJs.includes('"Alt+Q"'), "Alt+Q пропал из списка клавиш");
  assert.ok(appJs.includes('"qualityFile"'), "кнопка «Jar с диска» не смотрит в свой input");
  assert.ok(pageHtml.includes('id="qualityFile"'), "в разметке нет file input для разбора");
  assert.match(pageHtml, /#file,[^}]*#qualityFile/, "input не скрыт — торчал бы в шапке");
  // Помощник обязан уметь вести на вкладку, а не только рассказывать про неё.
  assert.ok(appJs.includes('case "quality"'), "помощник не может открыть вкладку «Качество»");
});

// Тело функции верхнего уровня с отступом в два пробела: так тест читает именно
// функцию, а не совпадение по всему файлу. start — точная подстрока начала.
function fnBody(start) {
  const i = appJs.indexOf(start);
  assert.ok(i >= 0, start + " не найдено в app.js");
  const j = appJs.indexOf("\n  }", i);
  assert.ok(j > i, start + " не закрылось");
  return appJs.slice(i, j + 4);
}

test("дашборд: кольцо, радар и плитки категорий рисуются и кликабельны", () => {
  assert.ok(appJs.includes('createElementNS'), "svg не создаётся — кольцо и радар нарисовать нечем");
  ["qRing", "qRadar", "qCatTiles", "qStats", "qModeBar", "qHistory", "qCmpTable", "qDupe"].forEach((n) => {
    assert.ok(appJs.includes("function " + n + "("), n + " нет в app.js");
  });
  const view = fnBody("function qualityView(box) {");
  ["qRing(rep)", "qRadar(rep)", "qCatTiles(rep)", "qStats(rep)", "qModeBar(Q, rep)", "qCmpTable(cmp)", "qHistory()"]
    .forEach((call) => assert.ok(view.includes(call), "qualityView не вызывает " + call));
  // Классы-крючки самопроверки обязаны остаться на экране — в самом qualityView
  // или в блоках дашборда, которые он вызывает.
  const dash = view + fnBody("function qRing(rep) {") + fnBody("function qCatTiles(rep) {") +
    fnBody("function qCmpTable(cmp) {");
  ["qcard", "qgrade", "qcat", "qrule", "qcmp"].forEach((c) => assert.ok(dash.includes(c), "с экрана пропал ." + c));
  assert.ok(fnBody("function qRing(rep) {").includes('"qgrade " + rep.level'), "бейдж не покрашен по уровню");
  assert.ok(fnBody("function qRing(rep) {").includes("rep.score.toFixed(1)"), "в кольце не то число, что посчитал движок");
  assert.ok(fnBody("function qRadar(rep) {").includes("Q.CATS"), "радар обязан показывать все категории, а не только судившиеся");
  assert.ok(fnBody("function qCatTiles(rep) {").includes("qCatToggle(c.id)"), "плитка категории не переключается кликом");
  assert.ok(fnBody("function qModeBar(Q, rep) {").includes("qProfilePick(p.id)"), "профиль не переключается кликом");
  assert.ok(fnBody("function qCatTiles(rep) {").includes("qoff"), "выключенная плитка не отличается от включённой");
});

test("профили и сравнение: настройка живёт в config, таблица — из разборов сессии", () => {
  assert.ok(appJs.includes('qual: null'), "режим разбора не попадает в DEFAULTS — не сохранится");
  assert.match(appJs, /if \(!CFG\.qual \|\| typeof CFG\.qual !== "object"\) CFG\.qual = null;/,
    "чужая форма CFG.qual не отсекается");
  assert.ok(/function boot\(\) \{\n    loadCfg\(\);\n    qLoadCfg\(\);/.test(appJs),
    "qLoadCfg не вызывается на старте — профиль забылся бы после перезапуска");
  assert.ok(appJs.includes("CFG.qual = { profile: QU.profile, cats: QU.cats || {} }"), "qSaveCfg пишет не то");
  // Мульти-выбор: input обязан принимать несколько файлов, а экран — читать их по очереди.
  assert.match(pageHtml, /id="qualityFile" multiple/, "input не принимает несколько jar");
  assert.ok(appJs.includes("qualityFiles(many)"), "выбор нескольких файлов не уходит в qualityFiles");
  const cmp = fnBody("function qCmpTable(cmp) {");
  assert.ok(cmp.includes("cmp.cats") && cmp.includes("qbest"), "в таблице нет колонок категорий и порядка баллов");
  const api = fnBody("quality: function (opt) {");
  ["screenRing", "screenAxes", "screenCmp", "screenHist", "screenOff", "screenModes", "cmp:", "catsOff", "noScore"]
    .forEach((k) => assert.ok(api.includes(k), "RuinApp.quality не отдаёт самопроверке поле " + k));
});

test("стили: каждый новый класс описан в CSS", () => {
  ["atabs", "atab", "qcard", "qgrade", "qword", "qsub", "qnote", "qcats", "qcat", "qbar", "qcfind", "qfix",
    "qtip", "qrule", "qwhere", "qtag", "qgauge", "qring", "qtrack", "qarc", "qtick", "qgmid", "qradar", "qsvg",
    "qgrid", "qaxis", "qpoly", "qdot", "qax", "qrmid", "qside", "qmet", "qmi", "qmv", "qmk", "qmw", "qmode",
    "qmlbl", "qpb", "qpres", "qpmeta", "qtab", "qcmp", "qhist", "qsc-ok", "qsc-warn", "qsc-bad", "qdel", "qoff"]
    .forEach((c) => {
      assert.ok(new RegExp("\\." + c + "\\b").test(pageHtml), "." + c + " есть в JS, но не в CSS");
    });
});
