#!/usr/bin/env node
/*
 * ruin-de.js — консольный режим Ruin DE [ Beta ].
 *
 * CMD / PowerShell:
 *   node ruin-de.js plugin.jar                    — декомпилировать весь архив в out/
 *   node ruin-de.js plugin.jar --class ru/ruin/X   — распечатать один класс в консоль
 *   node ruin-de.js plugin.jar --stats             — только сводка по архиву
 *   node ruin-de.js Foo.class                      — одиночный .class
 */
"use strict";
const fs = require("fs");
const path = require("path");
const E = require("./src/engine.js");
const D = require("./src/decompile.js");

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith("--"));
const opt = (name, def) => {
  const i = args.indexOf("--" + name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : (args.includes("--" + name) ? true : def);
};

if (!file) {
  console.log("использование: node ruin-de.js <файл.jar|.war|.zip|.class> [--class путь/Класс] [--stats] [--out каталог]");
  process.exit(2);
}
const u8 = new Uint8Array(fs.readFileSync(file));

E.openArchive(u8, path.basename(file)).then(async (arc) => {
  const list = arc.classes && arc.classes.length ? arc.classes : arc.entries.filter((e) => /\.class$/i.test(e.name));
  const want = opt("class");
  if (want) {
    const key = want.replace(/\.class$/, "");
    const e = list.filter((x) => x.name === key || x.name === key + ".class" || x.name.endsWith("/" + key))[0];
    if (!e) { console.error("нет класса " + want + " в " + path.basename(file)); process.exit(1); }
    const cls = E.parseClass(await e.bytes());
    if (!cls.ok) { console.error("класс не разобран: " + cls.error); process.exit(1); }
    process.stdout.write(D.decompile(cls, { source: path.basename(file), lineNumbers: !!opt("lines") }).text);
    return;
  }
  const outDir = path.resolve(opt("out", "out"));
  const stats = { classes: 0, fail: 0, methods: 0, loops: 0, tries: 0, switches: 0, gotos: 0, notes: 0, unbalanced: 0 };
  if (!opt("stats")) fs.mkdirSync(path.join(outDir, "src"), { recursive: true });
  for (const e of list) {
    try {
      const cls = E.parseClass(await e.bytes());
      if (!cls.ok) { stats.fail++; console.error("не разобран " + e.name + ": " + cls.error); continue; }
      const r = D.decompile(cls, { source: path.basename(file) });
      stats.classes++;
      stats.methods += cls.methods.length;
      ["loops", "tries", "switches", "gotos"].forEach((k) => { stats[k] += r.stats[k] || 0; });
      stats.notes += r.notes.length;
      const open = (r.text.match(/\{/g) || []).length, close = (r.text.match(/\}/g) || []).length;
      if (open !== close) stats.unbalanced++;
      if (!opt("stats")) fs.writeFileSync(path.join(outDir, "src", e.name.replace(/\.class$/i, "").replace(/\$/g, "_") + ".java"), r.text);
    } catch (err) {
      stats.fail++;
      console.error("ошибка на " + e.name + ": " + err.message);
    }
  }
  console.log(JSON.stringify(stats));
  if (!opt("stats")) console.log("исходники: " + path.join(outDir, "src"));
  process.exitCode = stats.fail || stats.unbalanced ? 1 : 0;
}).catch((err) => {
  console.error("не читается: " + (err && err.message || err));
  process.exitCode = 1;
});
