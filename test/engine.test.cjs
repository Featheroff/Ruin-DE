// Движок против настоящих jar'ов и против javap. Узлы jar'ов ищутся рядом с Ruin-DE;
// если их нет — тесты, которым нужны jar'ы, пропускаются, а не падают.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { execFileSync } = require("node:child_process");

const E = require("../src/engine.js");
const ROOT = path.resolve(__dirname, "..", "..");
const JARS = [
  "FeatherPunish/release/FeatherPunish-1.0.0.jar",
  "Ruin-RegenZone/release/Ruin-RegenZone-1.1.0.jar",
  "Ruin-Watch/release/Ruin-Watch-1.0.0.jar",
].map((p) => path.join(ROOT, p)).filter((p) => fs.existsSync(p));

const load = (file) => E.openArchive(new Uint8Array(fs.readFileSync(file)), path.basename(file));

test("inflateRaw совпадает с zlib на всех записях jar'ов", async (t) => {
  if (!JARS.length) return t.skip("рядом нет release-jar'ов");
  let checked = 0;
  for (const file of JARS) {
    const u8 = new Uint8Array(fs.readFileSync(file));
    for (const e of E.readZipIndex(u8)) {
      if (e.dir || e.method !== 8) continue;
      const start = E.localDataOffset(u8, e);
      const raw = u8.subarray(start, start + e.csize);
      const mine = E.inflateRaw(raw), ref = zlib.inflateRawSync(raw);
      assert.equal(mine.length, ref.length, file + "!" + e.name);
      assert.ok(Buffer.from(mine).equals(ref), file + "!" + e.name + ": байты разошлись");
      checked++;
    }
  }
  assert.ok(checked > 100, "проверено мало записей: " + checked);
  t.diagnostic(`записей сверено: ${checked}`);
});

test("каждый класс jar'ов разбирается без ошибок и без расхождений в границах атрибутов", async (t) => {
  if (!JARS.length) return t.skip("рядом нет release-jar'ов");
  let classes = 0;
  for (const file of JARS) {
    const arc = await load(file);
    for (const e of arc.entries) {
      if (!/\.class$/.test(e.name)) continue;
      const bytes = await e.bytes();
      assert.equal(bytes.length, e.size, "распакованный размер: " + e.name);
      const c = E.parseClass(bytes);
      assert.equal(c.ok, true, e.name + ": " + c.error);
      assert.deepEqual(c.errors, [], e.name);
      assert.deepEqual(c.warnings, [], e.name + " — атрибут прочитан не до конца");
      assert.ok(c.name.length > 0 && c.methods instanceof Array, e.name);
      for (const m of c.methods) {
        if (!m.code) continue;
        // Последняя инструкция не выходит за пределы кода, и все ветки попадают внутрь.
        const last = m.code.ins[m.code.ins.length - 1];
        assert.equal(last.off + last.len, m.code.length, e.name + "." + m.name + ": хвост кода не разобран");
        for (const ins of m.code.ins) {
          if (ins.branch == null) continue;
          assert.ok(ins.branch >= 0 && ins.branch < m.code.length, e.name + "." + m.name + ": ветка мимо кода " + ins.branch);
          assert.ok(m.code.ins.some((x) => x.off === ins.branch), e.name + "." + m.name + ": ветка не на границу инструкции " + ins.branch);
        }
      }
      classes++;
    }
  }
  assert.ok(classes > 200, "классов мало: " + classes);
  t.diagnostic(`классов разобрано: ${classes}`);
});

test("дизассемблер совпадает с javap: смещения и мнемоники всех инструкций", async (t) => {
  if (!JARS.length) return t.skip("рядом нет release-jar'ов");
  let javap;
  try { javap = execFileSync("javap", ["-version"], { encoding: "utf8" }); } catch (e) { return t.skip("нет javap: " + e.message); }
  t.diagnostic("javap " + javap.trim());

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruin-de-"));
  let compared = 0, instructions = 0;
  try {
    for (const file of JARS) {
      const arc = await load(file);
      // Больше 25 классов с каждого jar'а: берём каждый k-й, чтобы попались и большие.
      const names = arc.entries.filter((e) => /\.class$/.test(e.name) && !e.dir).map((e) => e.name);
      const step = Math.max(1, Math.floor(names.length / 25));
      for (let i = 0; i < names.length; i += step) {
        const name = names[i];
        const cls = E.parseClass(await arc.entries.find((e) => e.name === name).bytes());
        const out = fs.mkdtempSync(path.join(dir, "c-"));
        const cf = path.join(out, "X.class");
        fs.writeFileSync(cf, await arc.entries.find((e) => e.name === name).bytes());
        const text = execFileSync("javap", ["-p", "-c", cf], { encoding: "utf8", maxBuffer: 64 << 20 });
        const mine = [];
        for (const m of cls.methods) {
          if (!m.code) continue;
          for (const ins of m.code.ins) {
            if (ins.name === "wide") { mine.push([ins.off, ins.sub]); continue; }
            mine.push([ins.off, ins.name]);
          }
        }
        const theirs = [];
        for (const line of text.split(/\r?\n/)) {
          const m = /^\s+(\d+): ([a-z_][a-z0-9_]*)/.exec(line);
          if (m) theirs.push([Number(m[1]), m[2]]);
        }
        assert.deepEqual(mine, theirs, name + ": список инструкций отличается от javap");
        compared++; instructions += mine.length;
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  assert.ok(compared >= 40, "сверено мало классов: " + compared);
  t.diagnostic(`классов сверено: ${compared}, инструкций: ${instructions}`);
});

test("типы, дескрипторы и сигнатуры читаются как в Java", () => {
  assert.equal(E.typeOf("Ljava/lang/String;"), "java.lang.String");
  assert.equal(E.typeOf("Ljava/util/Map$Entry;"), "java.util.Map.Entry");
  assert.equal(E.typeOf("[[I"), "int[][]");
  assert.equal(E.typeOf("[Lcom/featheroff/regenzone/zone/Zone;"), "com.featheroff.regenzone.zone.Zone[]");
  assert.equal(E.typeOf("Z"), "boolean");
  const m = E.methodOf("(ILjava/lang/String;[J)V");
  assert.deepEqual(m.args.map((a) => a.type), ["int", "java.lang.String", "long[]"]);
  assert.equal(m.ret, "void");
  const s = E.signature("<T:Ljava/lang/Object;>(Ljava/util/List<+TT;>;ILjava/util/Map<Ljava/lang/String;Ljava/util/List<TT;>;>;)TT;^Ljava/io/IOException;^TT;", true);
  assert.equal(s.error, undefined);
  assert.equal(s.typeParams, "<T>");
  assert.deepEqual(s.params, ["java.util.List<? extends T>", "int", "java.util.Map<java.lang.String, java.util.List<T>>"]);
  assert.equal(s.ret, "T");
  assert.deepEqual(s.throws, ["java.io.IOException", "T"]);
  const cs = E.signature("Ljava/lang/Object;Ljava/lang/Comparable<Ljava/lang/String;>;Ljava/util/Map$Entry<Ljava/lang/String;Ljava/lang/String;>;", false);
  assert.equal(cs.super, "java.lang.Object");
  assert.deepEqual(cs.interfaces, ["java.lang.Comparable<java.lang.String>", "java.util.Map.Entry<java.lang.String, java.lang.String>"]);
  // Generic-класс и wildcards не должны давать error на настоящих сигнатурах.
  const inner = E.signature("<K:Ljava/lang/Object;V:Ljava/lang/Object;>Ljava/lang/Object;", false);
  assert.equal(inner.typeParams, "<K, V>");
  const wild = E.signature("(Ljava/lang/Class<*>;)Ljava/util/stream/Stream<+Ljava/lang/String;>;", true);
  assert.deepEqual(wild.params, ["java.lang.Class<?>"]);
  assert.equal(wild.ret, "java.util.stream.Stream<? extends java.lang.String>");
});

test("числовые литералы из пула печатаются валидным Java", () => {
  assert.equal(E.longLit(0, 2147483648), "2147483648L");
  assert.equal(E.longLit(0, 2147483647), "2147483647L");
  assert.equal(E.longLit(0x200000, 1), "9007199254740993L");
  assert.equal(E.longLit(0x7fffffff, 0xffffffff), "Long.MAX_VALUE");
  assert.equal(E.longLit(0x80000000, 0), "Long.MIN_VALUE");
  assert.equal(E.longLit(0xffffffff, 1), "-4294967295L");
  assert.equal(E.floatLit(1.5), "1.5F");
  assert.equal(E.doubleLit(0.1), "0.1D");
});
test("мини-YAML разбирает plugin.yml настоящих плагинов", async (t) => {
  if (!JARS.length) return t.skip("рядом нет release-jar'ов");
  const arc = await load(JARS[1]);
  const yml = arc.entries.find((e) => e.name === "plugin.yml");
  assert.ok(yml, "в RegenZone нет plugin.yml");
  const y = E.parseYaml(await yml.bytes().then((b) => E.decodeSmart(b)));
  assert.equal(typeof y.name, "string");
  assert.ok(y.main.includes("."), "main-класс: " + y.main);
  assert.equal(typeof y.commands, "object", "commands в plugin.yml — карта «команда: описание»");
  const sample = E.parseYaml([
    "name: Demo",
    "commands:",
    "  rz:",
    "    description: Управление зонами",
    "    aliases: [regenzone, зона]",
    "    permission: ruinregenzone.use",
    "permissions:",
    "  ruinregenzone.use:",
    "    description: Доступ",
    "    default: true",
    "  other:",
    "    default: op",
    "    children:",
    "      ruinregenzone.use: true",
    "list:",
    "- a",
    "-",
    "  x: 1",
    "- b: 2",
    "  c: 3",
  ].join("\n"));
  assert.deepEqual(sample.commands.rz.aliases, ["regenzone", "зона"]);
  assert.equal(sample.permissions["ruinregenzone.use"].default, true);
  assert.equal(sample.permissions.other.children["ruinregenzone.use"], true);
  assert.deepEqual(sample.list, ["a", { x: 1 }, { b: 2, c: 3 }]);
});

test("zipStore пишет архив, который сам же читает обратно", async () => {
  const src = "package x;\npublic class A {\n    public static void main(String[] a) { System.out.println(\"привет\"); }\n}\n";
  const bin = new Uint8Array([0, 1, 2, 3, 250, 251, 252, 253]);
  const z = E.zipStore([{ name: "x/A.java", data: src }, { name: "bin.dat", data: bin }, { name: "папка/", data: new Uint8Array(0) }]);
  const arc = await E.openArchive(z, "out.zip");
  assert.equal(arc.kind, "zip");
  assert.equal(arc.entries.length, 3);
  assert.equal(E.decodeSmart(await arc.entries[0].bytes()), src);
  assert.ok(Buffer.from(await arc.entries[1].bytes()).equals(bin));
  // А ещё проверяем, что архив принимает настоящий jar-инструмент JDK.
  const { execFileSync: run } = require("node:child_process");
  const tmp = path.join(os.tmpdir(), "ruin-de-zip-" + Date.now() + ".zip");
  fs.writeFileSync(tmp, z);
  try {
    const listed = run("jar", ["tf", tmp], { encoding: "utf8" });
    assert.match(listed, /x\/A\.java/);
    assert.match(listed, /bin\.dat/);
  } catch (e) {
    t.diagnostic("jar tf недоступен, проверен только собственный читатель");
  } finally { fs.rmSync(tmp, { force: true }); }
});
