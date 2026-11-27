// Прогон декомпилятора по всем классам соседних release-jar'ов: ищем исключения,
// несбалансированные скобки и методы с неразвёрнутыми goto.
const fs = require("node:fs");
const path = require("node:path");
const E = require("../src/engine.js");
const D = require("../src/decompile.js");
const ROOT = path.resolve(__dirname, "..", "..");
const JARS = ["FeatherPunish/release/FeatherPunish-1.0.0.jar", "Ruin-RegenZone/release/Ruin-RegenZone-1.1.0.jar", "Ruin-Watch/release/Ruin-Watch-1.0.0.jar"]
  .map((p) => path.join(ROOT, p)).filter((p) => fs.existsSync(p));
const only = process.argv[2]; // подстрока имени класса — тогда печатаем его код
(async () => {
  const total = { classes: 0, fail: 0, unbalanced: 0, methods: 0, gotos: 0, notes: 0, loops: 0, tries: 0, switches: 0 };
  const fails = [], weird = [];
  for (const file of JARS) {
    const arc = await E.openArchive(new Uint8Array(fs.readFileSync(file)), path.basename(file));
    for (const e of arc.entries) {
      if (!/\.class$/.test(e.name)) continue;
      const cls = E.parseClass(await e.bytes());
      total.classes++;
      let r;
      try { r = D.decompile(cls, { source: path.basename(file) }); }
      catch (err) { total.fail++; fails.push(e.name + ": " + err.stack.split("\n").slice(0, 2).join(" | ")); continue; }
      if (only && e.name.includes(only)) { console.log("=== " + e.name); console.log(r.text); continue; }
      const stripped = r.text.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "");
      const open = (stripped.match(/\{/g) || []).length, close = (stripped.match(/\}/g) || []).length;
      if (open !== close) { total.unbalanced++; weird.push(e.name + " скобки " + open + "/" + close); }
      total.methods += cls.methods.length; total.gotos += r.stats.gotos; total.notes += r.notes.length;
      total.loops += r.stats.loops; total.tries += r.stats.tries; total.switches += r.stats.switches;
      if (r.notes.length) weird.push(e.name + ": " + r.notes.slice(0, 2).join("; "));
    }
  }
  console.log(JSON.stringify(total));
  fails.slice(0, 15).forEach((f) => console.log("FAIL " + f));
  weird.slice(0, 25).forEach((w) => console.log("WEIRD " + w));
})();
