/*
 * Фейковый GitHub Releases для живой проверки канала обновлений.
 *
 * Нужен потому, что релиза Ruin DE на GitHub ещё нет (и не должно быть до слова
 * пользователя): проверять «скачай и подмени exe» на несуществующем релизе нельзя.
 * Сервер отдаёт ровно те поля, что отдаёт api.github.com (проверено живым запросом
 * к cli/cli): tag_name, name, body, published_at, assets[].{name,size,digest,
 * browser_download_url}. Контрольную сумму считаем sha256 от настоящего файла.
 *
 *   node test/update-server.cjs --exe dist-test/Ruin-DE.exe --zip out/zip/Ruin-DE-9.9.9.zip
 *
 * Каналы (каждый — отдельный случай, который надо проверить):
 *   /api/exe   релиз новее, asset = один exe            → available → ready
 *   /api/zip   релиз новее, asset = zip с папкой        → available → ready (robocopy)
 *   /api/bad   digest в манифесте не совпадает с файлом → error, файл удалён
 *   /api/old   релиз старше текущей версии              → latest
 *   /api/none в репозитории нет релизов                 → error (404 как у GitHub)
 * Скорость: /asset/exe?kbps=1000 — чтобы прогресс и полоса были видны по-настоящему.
 */

"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const argv = process.argv.slice(2);
function arg(name, dflt) {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : dflt;
}

const EXE = path.resolve(arg("--exe", ""));
const ZIP = path.resolve(arg("--zip", ""));
const TAG = arg("--tag", "9.9.9");
const PORT = parseInt(arg("--port", "8787"), 10);
const KBPS = parseInt(arg("--kbps", "8000"), 10) || 0;
const HOST = "127.0.0.1";

function sha256(file) {
  return "sha256:" + crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function asset(kind) {
  const file = kind === "zip" ? ZIP : EXE;
  const name = kind === "zip" ? "Ruin-DE-" + TAG + "-win-x64.zip" : "Ruin-DE.exe";
  return {
    name: name,
    size: fs.statSync(file).size,
    digest: sha256(file),
    browser_download_url: "http://" + HOST + ":" + PORT + "/asset/" + kind + (KBPS ? "?kbps=" + KBPS : ""),
    content_type: kind === "zip" ? "application/zip" : "application/x-msdownload",
  };
}

function manifest(kind) {
  const a = asset(kind);
  return {
    tag_name: kind === "old" ? "0.0.9" : TAG,
    name: "Ruin DE " + (kind === "old" ? "0.0.9" : TAG),
    body: "Живая проверка канала обновлений.\n\n- панель эксплорера переехала на левый край\n- окно «Обновления» с прогрессом\n- подмена exe после выхода",
    html_url: "http://" + HOST + ":" + PORT + "/release/" + TAG,
    published_at: "2026-11-27T09:00:00Z",
    prerelease: false,
    draft: false,
    assets: [
      { name: "sha512sums.txt", size: 128, digest: "", browser_download_url: "http://" + HOST + ":" + PORT + "/asset/none" },
      a,
    ],
  };
}

function send(res, code, body, headers) {
  const h = Object.assign({ "Content-Type": "application/json; charset=utf-8" }, headers || {});
  res.writeHead(code, h);
  res.end(body);
}

function stream(res, file, kbps) {
  const buf = fs.readFileSync(file);
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    "Content-Length": buf.length,
    "Accept-Ranges": "bytes",
  });
  if (!kbps) { res.end(buf); return; }
  const chunk = Math.max(4096, Math.round(kbps * 1024 / 8));
  let at = 0;
  const step = Math.max(20, Math.round(chunk / (kbps * 1024 / 8) * 1000));
  (function push() {
    if (at >= buf.length) { res.end(); return; }
    const part = buf.subarray(at, Math.min(buf.length, at + chunk));
    at += part.length;
    res.write(part, function () { setTimeout(push, step); });
  })();
}

const server = http.createServer(function (req, res) {
  const u = new URL(req.url, "http://" + HOST);
  const kbps = parseInt(u.searchParams.get("kbps") || "0", 10) || 0;
  const p = u.pathname.replace(/\/+$/, "");

  if (p === "/api/exe/releases/latest") return send(res, 200, JSON.stringify(manifest("exe")));
  if (p === "/api/zip/releases/latest") return send(res, 200, JSON.stringify(manifest("zip")));
  if (p === "/api/old/releases/latest") return send(res, 200, JSON.stringify(manifest("old")));
  if (p === "/api/bad/releases/latest") {
    const m = manifest("exe");
    m.assets[m.assets.length - 1].digest = "sha256:" + "0".repeat(64);
    return send(res, 200, JSON.stringify(m));
  }
  if (p === "/api/none/releases/latest") {
    return send(res, 404, JSON.stringify({
      message: "Not Found",
      documentation_url: "https://docs.github.com/rest/releases/releases#get-the-latest-release",
      status: "404",
    }));
  }
  if (p === "/asset/exe") return stream(res, EXE, kbps);
  if (p === "/asset/zip") return stream(res, ZIP, kbps);
  if (p.startsWith("/release/")) return send(res, 200, JSON.stringify({ page: p }));
  return send(res, 404, JSON.stringify({ message: "no route: " + p, status: "404" }));
});

server.listen(PORT, HOST, function () {
  if (!fs.existsSync(EXE)) { console.log("нет файла exe: " + EXE); process.exit(2); }
  if (!fs.existsSync(ZIP)) { console.log("нет файла zip: " + ZIP); process.exit(2); }
  console.log("ready " + PORT + " exe=" + fs.statSync(EXE).size + " zip=" + fs.statSync(ZIP).size);
});
