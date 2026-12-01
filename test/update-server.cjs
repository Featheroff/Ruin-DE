/*
 * Фейковый GitHub Releases для живой проверки канала обновлений.
 *
 * Нужен потому, что релиза Ruin DE на GitHub может ещё не быть (и не должно быть до
 * слова пользователя): проверять «скачай, докачай и подмени exe» на несуществующем
 * релизе нельзя. Сервер отдаёт ровно те поля, что отдаёт api.github.com (проверено
 * живым запросом к cli/cli): tag_name, name, body, published_at, prerelease, draft,
 * assets[].{name,size,digest,browser_download_url}. Контрольную сумму считаем sha256
 * от настоящего файла.
 *
 *   node test/update-server.cjs --exe dist-test/Ruin-DE.exe --zip out/zip/Ruin-DE-9.9.9.zip
 *
 * Каналы — каждый это отдельный случай, который надо проверить. Отвечаем и на
 * /releases (список — так делает Updater.cs), и на /releases/latest (для старых тестов).
 *   /api/exe     свежий релиз + бета новее текущей + старый релиз, asset = один exe,
 *                digest есть           → available → ready
 *   /api/zip     asset = zip с папкой программы                            → ready через robocopy
 *   /api/bad     digest в манифесте не совпадает с файлом                  → error, кусок удалён
 *   /api/old     только релиз старше текущей версии                        → latest
 *   /api/none    репозитория нет                                           → 404 как у GitHub
 *   /api/empty   репозиторий есть, релизов нет                             → error со словами про релизы
 *   /api/limit   403 и X-RateLimit-Remaining: 0                            → внятный текст про лимит
 *   /api/sidecar digest пустой, рядом лежит asset.sha256                   → shaMode=sidecar
 *   /api/nosha   ни digest, ни .sha256                                     → shaMode=none, shaChecked=false
 *   /api/cut     обрывает поток на трети файла                             → докачка по Range
 *   /api/pre     самый свежий релиз — prerelease                           → без --update-beta это latest
 *
 * Служебное:
 *   /stat        счётцы запросов по каналам — тем и доказываем, что кэш реально работал
 *   /reset       обнулить счётцы
 *   /asset/exe?kbps=8000&cut=40  скорость и обрыв по процентам или байтам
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
const OLD = arg("--old", "0.0.9");
const PRE = arg("--pre", "9.8.0");
const PORT = parseInt(arg("--port", "8787"), 10);
const KBPS = parseInt(arg("--kbps", "8000"), 10) || 0;
const HOST = "127.0.0.1";

const hits = {};
function hit(name) { hits[name] = (hits[name] || 0) + 1; }

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function urlFor(kind, q) {
  return "http://" + HOST + ":" + PORT + "/asset/" + kind + (q || "");
}

/** asset в формате GitHub: digest вида «sha256:<hex>», как у настоящего API. */
function asset(kind, tag, opts) {
  const o = opts || {};
  const file = kind === "zip" ? ZIP : EXE;
  const name = kind === "zip" ? "Ruin-DE-" + tag + "-win-x64.zip" : "Ruin-DE.exe";
  const q = (KBPS ? "?kbps=" + KBPS : "") + (o.cut ? (KBPS ? "&" : "?") + "cut=" + o.cut : "");
  const digest = o.noDigest ? "" : (o.badDigest ? "sha256:" + "0".repeat(64) : "sha256:" + sha256(file));
  return {
    name: name,
    size: fs.statSync(file).size,
    digest: digest,
    browser_download_url: urlFor(kind, q),
    content_type: kind === "zip" ? "application/zip" : "application/x-msdownload",
  };
}

/** Дополнительный asset-Ruin-DE.exe.sha256 — так выкладывают суммы те, у кого digest не ведётся. */
function sidecarAsset(kind, tag) {
  const a = asset(kind, tag, { noDigest: true });
  return {
    name: a.name + ".sha256",
    size: 80,
    digest: "",
    browser_download_url: "http://" + HOST + ":" + PORT + "/sidecar/" + kind,
    content_type: "text/plain",
  };
}

function release(tag, kind, opts) {
  const o = opts || {};
  const a = o.sidecar
    ? [asset(kind, tag, { noDigest: true }), sidecarAsset(kind, tag)]
    : [asset(kind, tag, o)];
  return {
    tag_name: tag,
    name: (o.namePrefix || "Ruin DE ") + tag,
    body: o.body || "Живая проверка канала обновлений.\n\n- панель эксплорера переехала на левый край\n- окно «Обновления» с прогрессом\n- подмена только по кнопке, старый exe остаётся как `Ruin-DE.exe.old`",
    html_url: "http://" + HOST + ":" + PORT + "/release/" + tag,
    published_at: o.published || (tag === OLD ? "2026-10-01T09:00:00Z" : "2026-11-27T09:00:00Z"),
    prerelease: !!o.prerelease,
    draft: !!o.draft,
    assets: a,
  };
}

/** Список релизов канала — ровно то, что отдаёт GET /repos/x/y/releases?per_page=25. */
function channel(name) {
  switch (name) {
    case "exe":
      // prerelease заведомо новее текущей версии программы: иначе «бета есть» в снимке
      // не загорится, а hasBeta по смыслу — «есть бета, которую можно включить».
      return [release(TAG, "exe"), release(PRE, "exe", { prerelease: true }), release(OLD, "exe")];
    case "zip":
      return [release(TAG, "zip"), release(OLD, "exe")];
    case "bad":
      return [release(TAG, "exe", { badDigest: true })];
    case "old":
      return [release(OLD, "exe")];
    case "none":
      return null;            // 404, как у несуществующего репозитория
    case "empty":
      return [];              // репозиторий без релизов
    case "limit":
      return "limit";         // 403 с текстом про rate limit
    case "sidecar":
      return [release(TAG, "exe", { sidecar: true }), release(OLD, "exe", { sidecar: true })];
    case "nosha":
      return [release(TAG, "exe", { noDigest: true })];
    case "cut":
      // Обрыв на трети файла: ровно тот случай, ради которого нужен Range.
      return [release(TAG, "exe", { cut: Math.round(fs.statSync(EXE).size * 0.33) }),
      release(OLD, "exe")];
    case "pre":
      return [release(TAG, "exe", { prerelease: true }), release(OLD, "exe")];
    default:
      return [release(TAG, "exe")];
  }
}

function send(res, code, body, headers) {
  const h = Object.assign({ "Content-Type": "application/json; charset=utf-8" }, headers || {});
  res.writeHead(code, h);
  res.end(body);
}

/** Ответ со списком: ETag + If-None-Match → 304, как у GitHub. */
function listReply(res, name, req) {
  hit(name);
  const list = channel(name);
  if (list === null) {
    return send(res, 404, JSON.stringify({
      message: "Not Found",
      documentation_url: "https://docs.github.com/rest/releases/releases#list-releases",
      status: "404",
    }));
  }
  if (list === "limit") {
    return send(res, 403, JSON.stringify({
      message: "API rate limit exceeded for 127.0.0.1. (But here's the good news: Authenticated requests get a higher rate limit.)",
      documentation_url: "https://docs.github.com/rest/overview/resources-in-the-rest-api#rate-limiting",
    }), {
      "X-RateLimit-Limit": "60",
      "X-RateLimit-Remaining": "0",
      "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + 3600),
    });
  }
  const body = JSON.stringify(list);
  const etag = 'W/"' + crypto.createHash("sha1").update(body).digest("hex").slice(0, 20) + '"';
  if ((req.headers["if-none-match"] || "").indexOf(etag) >= 0) {
    res.writeHead(304, { "ETag": etag });
    return res.end();
  }
  return send(res, 200, body, { "ETag": etag, "X-RateLimit-Remaining": "59" });
}

function stream(res, file, kbps, cut, from) {
  const buf = fs.readFileSync(file);
  const total = buf.length;
  let start = 0, code = 200;
  if (typeof from === "number") {
    if (from >= total) {
      res.writeHead(416, { "Content-Range": "bytes */" + total });
      return res.end();
    }
    start = from;
    code = 206;
  }
  const head = {
    "Content-Type": "application/octet-stream",
    "Content-Length": String(total - start),
    "Accept-Ranges": "bytes",
  };
  if (code === 206) head["Content-Range"] = "bytes " + start + "-" + (total - 1) + "/" + total;
  res.writeHead(code, head);
  if (kbps) {
    const chunk = Math.max(4096, Math.round(kbps * 1024 / 8));
    const step = Math.max(20, Math.round(chunk / (kbps * 1024 / 8) * 1000));
    let at = start;
    (function push() {
      if (at >= total) { res.end(); return; }
      const part = buf.subarray(at, Math.min(total, at + chunk));
      at += part.length;
      const stop = cut > 0 && at >= Math.min(total, cut);
      res.write(part, function () {
        if (stop) { res.destroy(); return; }          // обрыв посреди тела, как в реальной сети
        if (at >= total) { res.end(); return; }
        setTimeout(push, step);
      });
    })();
    return;
  }
  if (cut > 0 && cut < total) {
    res.end(buf.subarray(start, Math.min(total, start + cut)));
    setTimeout(function () { res.destroy(); }, 30);
    return;
  }
  res.end(buf.subarray(start));
}

function parseRange(req, total) {
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || "");
  if (!m) return null;              // без Range — обычный 200 со всего файла
  return parseInt(m[1], 10);        // может быть >= total — тогда ответим 416, как GitHub
}

const server = http.createServer(function (req, res) {
  const u = new URL(req.url, "http://" + HOST);
  const q = u.searchParams;
  const p = u.pathname.replace(/\/+$/, "");

  if (p === "/stat") return send(res, 200, JSON.stringify(hits));
  if (p === "/reset") { Object.keys(hits).forEach(function (k) { delete hits[k]; }); return send(res, 200, "{}"); }

  // /api/<канал>/releases?per_page=25  и  /api/<канал>/releases/latest
  let m = /^\/api\/([a-z]+)\/releases(?:\/latest)?$/.exec(p);
  if (m) {
    const name = m[1];
    if (p.endsWith("/latest")) {
      const list = channel(name);
      hit(name + ":latest");
      if (list === null || list === "limit" || !list || !list.length) {
        return send(res, 404, JSON.stringify({ message: "Not Found", status: "404" }));
      }
      return send(res, 200, JSON.stringify(list[0]));
    }
    return listReply(res, name, req);
  }

  if (p === "/asset/exe") {
    const total = fs.statSync(EXE).length;
    const cutRaw = q.get("cut") || "";
    const cut = cutRaw.indexOf("%") > 0
      ? Math.round(total * parseInt(cutRaw, 10) / 100)
      : parseInt(cutRaw, 10) || 0;
    return stream(res, EXE, parseInt(q.get("kbps") || "0", 10) || KBPS, cut, parseRange(req, total));
  }
  if (p === "/asset/zip") return stream(res, ZIP, parseInt(q.get("kbps") || "0", 10) || KBPS, 0, parseRange(req, fs.statSync(ZIP).length));
  if (p === "/sidecar/exe") return send(res, 200, sha256(EXE) + "  Ruin-DE.exe\n", { "Content-Type": "text/plain" });
  if (p === "/sidecar/zip") return send(res, 200, sha256(ZIP) + "  Ruin-DE.zip\n", { "Content-Type": "text/plain" });
  if (p.startsWith("/release/")) return send(res, 200, JSON.stringify({ page: p }));

  return send(res, 404, JSON.stringify({ message: "no route: " + p, status: "404" }));
});

server.listen(PORT, HOST, function () {
  if (!fs.existsSync(EXE)) { console.log("нет файла exe: " + EXE); process.exit(2); }
  if (!fs.existsSync(ZIP)) { console.log("нет файла zip: " + ZIP); process.exit(2); }
  console.log("ready " + PORT + " exe=" + fs.statSync(EXE).size + " zip=" + fs.statSync(ZIP).size);
});
