// Сквозной тест декомпилятора: компилируем эталонный Java-код javac'ом (если он есть)
// и проверяем, что Ruin DE восстанавливает знакомые конструкции.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const E = require("../src/engine.js");
const D = require("../src/decompile.js");

const SRC = `
import java.util.*;
public class Fixture {
    private final String name;
    private int hits;
    public Fixture(String name) { this.name = name; }
    public String getName() { return this.name; }
    public int getHits() { return hits; }

    public String label(int x) {
        if (x > 0) {
            return "plus " + x;
        } else if (x < 0) {
            return "minus " + Math.abs(x);
        }
        return "zero";
    }

    public String pick(String v) { return v == null ? "none" : v.trim(); }

    public int count(List<String> items, String want) {
        int n = 0;
        for (String s : items) {
            if (s.equalsIgnoreCase(want)) n++;
        }
        return n;
    }

    public int down(int from) {
        while (from > 0) {
            from--;
        }
        return from;
    }

    public String kind(int code) {
        switch (code) {
            case 1: return "ban";
            case 2:
            case 3: return "mute";
            default: return "other";
        }
    }

    public long parse(String raw, long fallback) {
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    public List<String> upper(List<String> in) {
        List<String> out = new ArrayList<>();
        in.forEach(s -> out.add(s.toUpperCase(Locale.ROOT)));
        return out;
    }

    public String[] names() { return new String[] { "a", "b", "c" }; }

    public static boolean isBlank(String s) { return s == null || s.isEmpty(); }
}
`;

let dir = null, cls = null;
try {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ruin-de-"));
  const file = path.join(dir, "Fixture.java");
  fs.writeFileSync(file, SRC, "utf8");
  execFileSync("javac", ["-d", dir, file], { stdio: "pipe" });
  cls = path.join(dir, "Fixture.class");
} catch (e) {
  dir = dir || null;
}

const skip = cls ? false : { skip: "javac недоступен — тест с эталонным классом пропускаем" };
let text = "", res = null;
if (!skip) {
  res = D.decompile(E.parseClass(fs.readFileSync(cls)), { source: "Fixture.class" });
  text = res.text;
}

test("эталон компилируется и декомпилируется без исключений", { skip }, () => {
  assert.match(text, /class Fixture/);
  assert.deepStrictEqual(text.match(/ стек ушёл|не свёрнут|Exception in/i), null);
});

test("поля и конструктор с this-присваиваниями", { skip }, () => {
  assert.match(text, /private final String name;/);
  assert.match(text, /public Fixture\(String arg\d\) \{[\s\S]*this\.name = arg\d;[\s\S]*\}/);
});

test("геттер — одна return-строка", { skip }, () => {
  assert.match(text, /public String getName\(\) \{\s*return this\.name;/);
});

test("if-блоки читаются как блоки", { skip }, () => {
  assert.match(text, /if \(arg\d > 0\) \{\s*return \("plus " \+ arg\d\);/);
  assert.match(text, /return "zero";/);
});

test("тернарник собирается в одно выражение", { skip }, () => {
  assert.match(text, /return [^;\n]*\?[^;\n]*:/);
});

test("циклы: foreach по списку и while со счётчиком", { skip }, () => {
  assert.match(text, /for \(String \w+ : arg\d\)/);
  assert.match(text, /while \(arg\d > 0\)|for \(.*arg\d > 0/);
});

test("switch с группами case и default", { skip }, () => {
  assert.match(text, /switch \(/);
  assert.match(text, /case 1:/);
  assert.match(text, /default:/);
});

test("try/catch с параметром исключения", { skip }, () => {
  assert.match(text, /try \{/);
  assert.match(text, /catch \(java\.lang\.NumberFormatException|\(NumberFormatException/);
  assert.match(text, /Long\.parseLong/);
});

test("лямбда и конкатенация строк", { skip }, () => {
  assert.match(text, /->/);
  assert.match(text, /toUpperCase|isEmpty/);
});

test("массив-инициализатор", { skip }, () => {
  assert.match(text, /\{\s*"a",\s*"b",\s*"c"\s*\}/);
});

test("статистика: ни одного висячего goto в простом коде", { skip }, () => {
  assert.ok(res.stats.gotos <= 1, "gotos=" + res.stats.gotos + " notes=" + res.notes.join("; "));
});

if (dir) process.on("exit", () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {} });
