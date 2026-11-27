// Быстрая проверка движка на настоящих jar'ах: читает архив, разбирает каждый класс,
// печатает ошибки разбора. Сверка с javap — в engine.test.js.
const fs = require("node:fs");
const path = require("node:path");
const E = require("../src/engine.js");

const root = path.resolve(__dirname, "..", "..");
const jars = process.argv.slice(2).length ? process.argv.slice(2) : [
  "FeatherPunish/release/FeatherPunish-1.0.0.jar",
  "Ruin-RegenZone/release/Ruin-RegenZone-1.1.0.jar",
  "Ruin-Watch/release/Ruin-Watch-1.0.0.jar",
];

(async () => {
  for (const rel of jars) {
    const file = path.join(root, rel);
    const buf = fs.readFileSync(file);
    const t0 = Date.now();
    const arc = await E.openArchive(new Uint8Array(buf), path.basename(file));
    const t1 = Date.now();
    let classes = 0, bad = 0, errs = [], warns = 0, methods = 0, ins = 0, native = 0;
    for (const e of arc.entries) {
      if (!/\.class$/.test(e.name) || e.dir) continue;
      const bytes = await e.bytes();
      if (bytes.length !== e.size) errs.push(`${e.name}: размер ${bytes.length} ≠ ${e.size}`);
      const c = E.parseClass(bytes);
      classes++;
      if (!c.ok) { bad++; errs.push(e.name + ": " + c.error); continue; }
      if (c.errors.length) errs.push(e.name + ": " + c.errors.join(" | "));
      if (c.warnings.length) { warns++; errs.push(e.name + ": WARN " + c.warnings.join(" | ")); }
      methods += c.methods.length;
      for (const m of c.methods) { ins += m.code ? m.code.ins.length : 0; if (m.name.startsWith("<") && m.code) native++; }
    }
    const t2 = Date.now();
    console.log(`${path.basename(file)}: ${arc.entries.length} записей, ${classes} классов, ${methods} методов, ${ins} инструкций, битых ${bad}, предупреждений ${warns}, zip ${t1 - t0} мс, разбор ${t2 - t1} мс`);
    for (const e of errs.slice(0, 15)) console.log("   ! " + e);
    if (errs.length > 15) console.log(`   … ещё ${errs.length - 15}`);
  }
})();
