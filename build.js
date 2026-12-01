/*
 * build.js — собирает Ruin-DE.html: index.html + девять скриптов + картинки иконки в один файл.
 * Назначение: приложение можно просто открыть двойным кликом, без сервера и без node_modules.
 * Запуск: node build.js  (перед сборкой иконки — powershell -File app\make-icon.ps1)
 */
"use strict";
const fs = require("fs");
const path = require("path");

const root = __dirname;
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const scripts = ["src/engine.js", "src/decompile.js", "src/project.js", "src/gradient.js", "src/audit.js", "src/quality.js", "src/cursor.js", "src/helper.js", "src/app.js"];
// Картинки, которые в index.html пишутся как url(app/файл) и ссылкой на файл: в сборке становятся data: URI.
const assets = [
  { rel: "app/logo-mark.png", mime: "image/png" },
  { rel: "app/logo-full.jpg", mime: "image/jpeg" },
];

let out = html;
let missing = [];
scripts.forEach((rel) => {
  const file = path.join(root, rel);
  if (!fs.existsSync(file)) { missing.push(rel); return; }
  let code = fs.readFileSync(file, "utf8");
  // </script> внутри строки сломал бы инлайнинг — экранируем.
  code = code.replace(/<\/script>/gi, "<\\/script>");
  const tag = new RegExp('<script src="' + rel.replace(/[.]/g, "\\$&") + '"></script>');
  if (!tag.test(out)) throw new Error("в index.html не найден тег <script src=\"" + rel + '">');
  out = out.replace(tag, () => "<script>\n" + code + "\n</script>");
});
assets.forEach((a) => {
  const file = path.join(root, a.rel);
  if (!fs.existsSync(file)) { missing.push(a.rel); return; }
  const data = "data:" + a.mime + ";base64," + fs.readFileSync(file).toString("base64");
  const before = out.length;
  out = out.split(a.rel).join(data);
  if (out.length === before) throw new Error("в index.html нет ссылки на " + a.rel);
});
if (missing.length) throw new Error("нет файлов: " + missing.join(", ") + " — сначала прогони powershell -File app\\make-icon.ps1");

// Никаких внешних ссылок быть не должно — проверяем теги script/link (data: URI не считается).
const refs = (out.match(/<script[^>]+src=|<link[^>]+href=(?!["']data:)/g) || []);
if (refs.length) throw new Error("остались внешние ссылки: " + refs.join(", "));
const dest = path.join(root, "Ruin-DE.html");
fs.writeFileSync(dest, out);
const kb = (Buffer.byteLength(out) / 1024).toFixed(0);
console.log("готово: " + dest + " · " + kb + " КБ · скриптов " + scripts.length + " · картинок " + assets.length);
