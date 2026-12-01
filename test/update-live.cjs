/*
 * Живая проверка канала обновлений целиком: сервер-дубль GitHub + настоящий exe.
 *
 *   node test/update-live.cjs
 *
 * Что доказывается (список = маршруты сервера test/update-server.cjs):
 *   1) манифест новее       → available → ready, SHA-256 из digest, прогресс потоком;
 *   2) список релизов      → история не из одного «latest»: теги, беты, «эта версия»;
 *   3) битый digest        → error, скачанный кусок удалён, «готово» не наступило;
 *   4) релиз старше        → latest — кнопки «скачать» быть не должно;
 *   5) репозиторий без релизов и без репо → error с человеческим текстом;
 *   6) zip-asset           → ready, внутри staging лежит Ruin-DE.exe и файлы архива;
 *   7) выбор версии        → --update-pick берёт конкретный тег, а не самый свежий;
 *   8) бета-канал          → prerelease без флага не предлагается, с флагом — предлагается;
 *   9) кэш и ETag          → повторная проверка в сутки сеть не трогает, а с If-None-Match
 *                            получает 304 и не разбирает список заново;
 *  10) sidecar .sha256     → digest пустой, сумма всё равно сверена;
 *  11) ни digest, ни файла → shaMode=none: «не сверялась», а не «совпала»;
 *  12) 403 rate-limit      → текст про лимит GitHub, а не «нет связи»;
 *  13) обрыв потока       → докачка по Range: attempts>1, resumed>0, файл в итоге правильный;
 *  14) api.github.com     → настоящим запросом (cli/cli): TLS, User-Agent, разбор;
 *  15) --update-apply     → подмена в копии папки: .old, UPDATE.txt, перезапуск, метка подмены;
 *  16) метка подмены      → --update-pending читает pending.json, «с X на Y» и одноразовость;
 *  17) --update-rollback  → возврат .old на место и снова перезапуск.
 *
 * Никакого dist\Ruin-DE.exe и %LOCALAPPDATA%\RuinDE: всё происходит в %TEMP%
 * и в отдельном dist-test, чтобы не трогать запущенное у пользователя приложение.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const cp = require("child_process");
const http = require("http");

const ROOT = path.resolve(__dirname, "..");
const SRC_EXE = path.join(ROOT, "dist-test", "Ruin-DE.exe");
const WORK = path.join(process.env.TEMP || "C:\\Temp", "ruin-de-upd-test");
const PORT = parseInt(process.env.RUIN_UPD_PORT || "8787", 10);
const BASE = "http://127.0.0.1:" + PORT;
const API = BASE + "/api";
const TAG = "9.9.9";
const OLD = "0.0.9";
const PRE = "9.8.0";
const KBPS = "8000";

const results = [];
let server = null;
let fail = 0;

function ok(name, cond, detail) {
  results.push({ name: name, pass: !!cond, detail: detail === undefined ? "" : String(detail) });
  if (!cond) fail++;
  console.log((cond ? "ok   " : "FAIL ") + name + (detail ? "  · " + detail : ""));
}

function rmrf(p) {
  try { if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true }); } catch (e) { }
}

function sh(cmd, args) {
  return cp.spawnSync(cmd, args, { encoding: "utf8", windowsHide: true });
}

function ps(script) {
  return sh("powershell", ["-NoProfile", "-Command", script]);
}

function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function get(urlPath) {
  return new Promise(function (resolve) {
    http.get(BASE + urlPath, function (res) {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", function (d) { body += d; });
      res.on("end", function () { resolve({ code: res.statusCode, headers: res.headers, body: body }); });
    }).on("error", function (e) { resolve({ code: 0, body: String(e) }); });
  });
}

async function stat() {
  try { return JSON.parse((await get("/stat")).body || "{}"); } catch (e) { return {}; }
}

async function reset() { await get("/reset"); }

function runExe(exe, args, env) {
  return new Promise(function (resolve) {
    const p = cp.spawn(exe, args, { windowsHide: true, env: Object.assign({}, process.env, env || {}) });
    let out = "", err = "";
    p.stdout.on("data", function (d) { out += d; });
    p.stderr.on("data", function (d) { err += d; });
    const killer = setTimeout(function () { try { p.kill(); } catch (e) { } }, 180000);
    p.on("exit", function (code) {
      clearTimeout(killer);
      resolve({ code: code, out: out, err: err });
    });
    p.on("error", function (e) { clearTimeout(killer); resolve({ code: -1, out: out, err: String(e) }); });
  });
}

function readReport(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return { __err: String(e) }; }
}

function sizeOf(p) { try { return fs.statSync(p).size; } catch (e) { return -1; } }

/** Ждём не появления файла (он создаётся пустым за миг до строки «старт:»), а самой строки. */
async function waitLog(log, re, tries) {
  let txt = "";
  for (let i = 0; i < (tries || 90); i++) {
    await wait(500);
    txt = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    if (re.test(txt)) break;
  }
  return txt;
}

function startServer() {
  return new Promise(function (resolve, reject) {
    server = cp.spawn(process.execPath, [
      path.join(ROOT, "test", "update-server.cjs"),
      "--exe", SRC_EXE, "--zip", path.join(WORK, "Ruin-DE-" + TAG + ".zip"),
      "--port", String(PORT), "--tag", TAG, "--old", OLD, "--kbps", KBPS,
    ], { windowsHide: true });
    let buf = "";
    const to = setTimeout(function () { reject(new Error("сервер не сказал ready: " + buf)); }, 15000);
    server.stdout.on("data", function (d) {
      buf += d;
      if (buf.indexOf("ready") >= 0) { clearTimeout(to); resolve(buf.trim().split("\n")[0]); }
    });
    server.stderr.on("data", function (d) { buf += d; });
    server.on("exit", function (code) { clearTimeout(to); reject(new Error("сервер вышел с кодом " + code + ": " + buf)); });
  });
}

async function main() {
  if (!fs.existsSync(SRC_EXE)) {
    console.log("нет " + SRC_EXE + " — сначала: dotnet publish app/RuinDe.csproj -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o dist-test");
    process.exit(2);
  }

  rmrf(WORK);
  fs.mkdirSync(WORK, { recursive: true });
  // Оставшийся от прошлого прогоны dist-test экземпляр держит Ruin-DE.exe — сборка тогда
  // падает на GenerateBundle. Снимаем только процессы из тестовой папки сборки.
  ps("Get-Process Ruin-DE -ErrorAction SilentlyContinue | Where-Object Path -like '" +
    path.join(ROOT, "dist-test") + "\\*' | Stop-Process -Force");

  // 1) zip для zip-канала: копия настоящего exe плюс маркер, который должен долететь до папки программы
  const zipsrc = path.join(WORK, "zipsrc");
  fs.mkdirSync(zipsrc, { recursive: true });
  fs.copyFileSync(SRC_EXE, path.join(zipsrc, "Ruin-DE.exe"));
  fs.writeFileSync(path.join(zipsrc, "UPDATE.txt"), "обновление " + TAG + " применено\n");
  const zipPath = path.join(WORK, "Ruin-DE-" + TAG + ".zip");
  const z = ps("Compress-Archive -Path '" + zipsrc + "\\*' -DestinationPath '" + zipPath + "' -Force");
  if (z.status !== 0 || !fs.existsSync(zipPath)) {
    console.log("Compress-Archive не сделал zip: " + (z.stderr || z.stdout));
    process.exit(2);
  }
  ok("zip собран", sizeOf(zipPath) > 100000, sizeOf(zipPath) + " Б");

  await startServer();
  console.log("сервер: " + PORT);

  const common = ["--hidden"];

  async function step(name, reportFile, args, env) {
    const r = path.join(WORK, reportFile);
    await runExe(SRC_EXE, common.concat(args, ["--out", r]), env);
    return readReport(r);
  }

  // 2) available + скачивание одного exe
  const data = path.join(WORK, "data");
  let rep = await step("exe", "r-exe.json",
    ["--update", "--api", API + "/exe", "--expect", "ready", "--data", data]);
  ok("exe: состояние ready", rep.state === "ready", JSON.stringify({ state: rep.state, tag: rep.tag, err: rep.error }));
  ok("exe: тег из манифеста", rep.tag === TAG, rep.tag);
  ok("exe: размер прочитан", rep.size > 100000, rep.size);
  ok("exe: SHA-256 совпала", rep.shaOk === true);
  ok("exe: файл на месте", rep.stagedExe && fs.existsSync(rep.stagedExe), rep.stagedExe);
  ok("exe: прогресс шёл потоком", rep.progressEvents >= 2, rep.progressEvents + " событий");
  ok("exe: байты досчитаны", rep.got === rep.size, rep.got + "/" + rep.size);
  ok("exe: попытки были", rep.attempts >= 1, rep.attempts);
  ok("exe: отчёт без замечаний", rep.bad && rep.bad.length === 0, JSON.stringify(rep.bad));

  // 3) история релизов: не один «latest», а список — и видно, какой из них чей
  ok("история: релизов больше одного", rep.releases >= 3, rep.releases + " · " + JSON.stringify(rep.tags));
  ok("история: есть свежий и старый тег", (rep.tags || []).indexOf(TAG) >= 0 && (rep.tags || []).indexOf(OLD) >= 0, JSON.stringify(rep.tags));
  ok("история: бета помечена", rep.hasBeta === true, rep.hasBeta);
  ok("история: ETag получен", !!rep.etag, rep.etag);
  ok("история: кэш записан", rep.cached === true && fs.existsSync(path.join(data, "update", "check.json")), rep.cached);

  // 4) битая контрольная сумма
  const dataBad = path.join(WORK, "data-bad");
  rep = await step("bad", "r-bad.json", ["--update", "--api", API + "/bad", "--expect", "error", "--data", dataBad]);
  ok("битый digest: error", rep.state === "error", rep.error);
  ok("битый digest: текст про сумму", /SHA-256/i.test(rep.error || ""), rep.error);
  const updDir = path.join(dataBad, "update");
  // check.json — кэш манифеста, он легально живёт в той же папке; проверяем только тело загрузки.
  const leftovers = fs.existsSync(updDir)
    ? fs.readdirSync(updDir).filter(function (f) { return !/^(check|pending)\.json$/.test(f); })
    : [];
  ok("битый digest: ничего не осталось в update", leftovers.length === 0, JSON.stringify(leftovers));

  // 5) релиз старше текущего
  rep = await step("old", "r-old.json",
    ["--update-check", "--api", API + "/old", "--expect", "latest", "--data", path.join(WORK, "data-old")]);
  ok("старый релиз: latest", rep.state === "latest", JSON.stringify({ state: rep.state, tag: rep.tag }));
  ok("старый релиз: hasUpdate лож", rep.hasUpdate === false);

  // 6) репозиторий без релизов
  rep = await step("none", "r-none.json",
    ["--update-check", "--api", API + "/none", "--expect", "error", "--data", path.join(WORK, "data-none")]);
  ok("без репо: error", rep.state === "error", rep.error);
  ok("без репо: объяснение", /нет опубликованных релизов/.test(rep.error || ""), rep.error);

  rep = await step("empty", "r-empty.json",
    ["--update-check", "--api", API + "/empty", "--expect", "error", "--data", path.join(WORK, "data-empty")]);
  ok("пустой список: error", rep.state === "error", rep.error);

  // 7) zip-asset
  const dataZip = path.join(WORK, "data-zip");
  rep = await step("zip", "r-zip.json", ["--update", "--api", API + "/zip", "--expect", "ready", "--data", dataZip]);
  ok("zip: ready", rep.state === "ready", rep.error);
  ok("zip: распакован в staged", rep.stagedExe && rep.stagedExe.indexOf("staged") > 0 && fs.existsSync(rep.stagedExe), rep.stagedExe);
  ok("zip: маркер рядом", !!rep.stagedExe && fs.existsSync(path.join(path.dirname(rep.stagedExe), "UPDATE.txt")));

  // 8) выбор конкретной версии из списка
  rep = await step("pick", "r-pick.json",
    ["--update-check", "--update-pick", OLD, "--api", API + "/exe", "--expect", "available", "--data", path.join(WORK, "data-pick")]);
  ok("выбор: тег взят из списка", rep.tag === OLD, rep.tag + " против " + OLD);
  ok("выбор: choice зафиксирован", rep.choice === OLD, rep.choice);
  ok("выбор: сказано, что это откат", /откат/.test(rep.note || ""), rep.note);

  // 9) бета-канал
  rep = await step("pre-off", "r-pre-off.json",
    ["--update-check", "--api", API + "/pre", "--expect", "latest", "--data", path.join(WORK, "data-pre-off")]);
  ok("бета без флага: не предложена", rep.state === "latest", JSON.stringify({ state: rep.state, tag: rep.tag }));
  ok("бета без флага: о ней сказано", rep.hasBeta === true, rep.hasBeta);
  rep = await step("pre-on", "r-pre-on.json",
    ["--update-check", "--update-beta", "--api", API + "/pre", "--expect", "available", "--data", path.join(WORK, "data-pre-on")]);
  ok("бета с флагом: предложена", rep.state === "available" && rep.tag === TAG, JSON.stringify({ state: rep.state, tag: rep.tag }));

  // 10) кэш: сутки — без сети; с ETag — 304 и без разбора
  const dataCache = path.join(WORK, "data-cache");
  rep = await step("cache-1", "r-cache1.json",
    ["--update-check", "--maxage", "24", "--api", API + "/exe", "--expect", "available", "--data", dataCache]);
  ok("кэш: первая проверка в сеть", rep.fromCache === false && !!rep.etag, JSON.stringify({ fromCache: rep.fromCache, etag: rep.etag }));
  await reset();
  rep = await step("cache-2", "r-cache2.json",
    ["--update-check", "--maxage", "24", "--api", API + "/exe", "--expect", "available", "--data", dataCache]);
  const hits1 = await stat();
  ok("кэш: повтор без сети", rep.fromCache === true, rep.note);
  ok("кэш: сервер не трогали", !hits1.exe, JSON.stringify(hits1));
  await reset();
  rep = await step("cache-3", "r-cache3.json",
    ["--update-check", "--maxage", "0", "--api", API + "/exe", "--expect", "available", "--data", dataCache]);
  const hits2 = await stat();
  ok("кэш: с maxage 0 запрос был", (hits2.exe || 0) === 1, JSON.stringify(hits2));
  ok("кэш: 304 без разбора", /не менялся/.test(rep.note || "") || rep.fromCache === true, rep.note);

  // 11) sidecar .sha256 вместо digest
  rep = await step("sidecar", "r-side.json",
    ["--update", "--api", API + "/sidecar", "--expect", "ready", "--data", path.join(WORK, "data-side")]);
  ok("sidecar: ready", rep.state === "ready", rep.error);
  ok("sidecar: сумма сверена", rep.shaChecked === true && rep.shaOk === true, JSON.stringify({ c: rep.shaChecked, ok: rep.shaOk, m: rep.shaMode }));
  ok("sidecar: режим помечен", rep.shaMode === "sidecar", rep.shaMode);
  ok("sidecar: локальная sha показана", (rep.localSha || "").length === 64, rep.localSha);

  // 12) ни digest, ни .sha256 — честно «не сверялась»
  rep = await step("nosha", "r-nosha.json",
    ["--update", "--api", API + "/nosha", "--expect", "ready", "--data", path.join(WORK, "data-nosha")]);
  ok("без суммы: ready", rep.state === "ready", rep.error);
  ok("без суммы: not checked", rep.shaChecked === false && rep.shaMode === "none", JSON.stringify({ c: rep.shaChecked, m: rep.shaMode }));
  ok("без суммы: сказано словами", /сверить было нечем/.test(rep.note || ""), rep.note);
  ok("без суммы: sha посчитана", (rep.localSha || "").length === 64, rep.localSha);

  // 13) 403 rate-limit
  rep = await step("limit", "r-limit.json",
    ["--update-check", "--api", API + "/limit", "--expect", "error", "--data", path.join(WORK, "data-limit")]);
  ok("лимит: error", rep.state === "error", rep.error);
  ok("лимит: текст про GitHub", /ограничил запросы|60 в час/.test(rep.error || ""), rep.error);

  // 14) обрыв посреди файла → докачка по Range
  const dataCut = path.join(WORK, "data-cut");
  rep = await step("cut", "r-cut.json", ["--update", "--api", API + "/cut", "--expect", "ready", "--data", dataCut]);
  ok("обрыв: ready со второго захода", rep.state === "ready", rep.error);
  ok("обрыв: попыток больше одной", rep.attempts >= 2, rep.attempts);
  ok("обрыв: продолжил с куска", rep.resumed > 0, rep.resumed);
  ok("обрыв: файл в итоге правильный", rep.shaOk === true && rep.got === rep.size, rep.got + "/" + rep.size);
  ok("обрыв: .part убран", !fs.readdirSync(path.join(dataCut, "update")).some(function (f) { return /\.part$/.test(f); }),
    fs.existsSync(path.join(dataCut, "update")) ? fs.readdirSync(path.join(dataCut, "update")).join(",") : "нет папки");

  // 15) настоящий api.github.com — TLS, User-Agent, разбор живого ответа
  rep = await step("real", "r-real.json",
    ["--update-check", "--repo", "cli/cli", "--expect", "available", "--data", path.join(WORK, "data-real")]);
  ok("github: проверка живая", rep.state === "available", JSON.stringify({ state: rep.state, tag: rep.tag, err: rep.error }));
  ok("github: asset подобран под окно",
    /\.exe$/i.test(rep.asset || "") || (/win/i.test(rep.asset || "") && /\.zip$/i.test(rep.asset || "")),
    rep.asset + " · kind=" + rep.assetKind);
  ok("github: размер из ответа", rep.size > 1000000, rep.size);
  ok("github: история тоже живая", (rep.releases || 0) >= 2, rep.releases + " релизов");

  // 16) реальная подмена файлов в копии папки + перезапуск
  const app = path.join(WORK, "app");
  fs.mkdirSync(app, { recursive: true });
  fs.copyFileSync(SRC_EXE, path.join(app, "Ruin-DE.exe"));
  const beforeApply = sizeOf(path.join(app, "Ruin-DE.exe"));
  const dataApp = path.join(WORK, "data-app");
  // Перезапуск идём в ТОЙ ЖЕ папке данных: метка подмены лежит в <data>/update, и в
  // другой папке второй экземпляр её просто не увидел бы — как в жизни и задумано.
  const restartArgs = "--hidden --data \"" + dataApp + "\"";
  rep = await runExe(path.join(app, "Ruin-DE.exe"),
    ["--update-apply", "--api", API + "/zip", "--expect", "applied",
    "--out", path.join(WORK, "r-apply.json"), "--data", dataApp, "--restart", restartArgs]).then(function () {
      return readReport(path.join(WORK, "r-apply.json"));
    });
  ok("apply: скрипт записан", rep.scriptWritten === true, rep.state);
  ok("apply: состояние applied", rep.state === "applied", rep.error);

  const old = path.join(app, "Ruin-DE.exe.old");
  const marker = path.join(app, "UPDATE.txt");
  const log = path.join(dataApp, "log.txt");
  // Ждём второго «старт»: первый оставил процесс, который подменял exe.
  let logTxt = await waitLog(log, /старт:[\s\S]*старт:/);
  const starts = (logTxt.match(/старт:/g) || []).length;
  ok("apply: старый exe сохранён как .old", fs.existsSync(old));
  ok("apply: UPDATE.txt из zip лег в папку программы", fs.existsSync(marker));
  ok("apply: exe того же размера, что в zip", sizeOf(path.join(app, "Ruin-DE.exe")) === sizeOf(path.join(zipsrc, "Ruin-DE.exe")),
    sizeOf(path.join(app, "Ruin-DE.exe")));
  ok("apply: приложение перезапустилось", starts >= 2, "строк «старт»: " + starts + " · " +
    (logTxt.split("\n").filter(function (l) { return l.indexOf("старт") >= 0; }).slice(-1)[0] || "пусто").slice(0, 160));
  ok("apply: метка подмены лежит рядом", fs.existsSync(path.join(dataApp, "update", "pending.json")));

  // «Обновлено с X на Y — откатить?» рождается из pending.json. Скрытое окно страницу не
  // грузит (InitAsync висит на Shown), поэтому метку читаем напрямую: тем же кодом, каким
  // её читает страница, только без окна.
  rep = await step("pending", "r-pending.json",
    ["--update-pending", "--expect", "pending", "--data", dataApp]);
  ok("метка: прочитана", rep.state === "pending", JSON.stringify({ state: rep.state, err: rep.error }));
  ok("метка: сказано, с чего на что", (rep.pendingFrom || "").length > 0 && rep.pendingTo === TAG,
    rep.pendingFrom + " → " + rep.pendingTo);
  ok("метка: файл одноразовый", rep.pendingFile === false &&
    !fs.existsSync(path.join(dataApp, "update", "pending.json")), rep.pendingFile);
  ok("метка: второй заход её не видит", (await step("pending2", "r-pending2.json",
    ["--update-pending", "--expect", "nopending", "--data", dataApp])).state === "nopending");

  // 17) откат: .old возвращается на место, программа снова та, что была до подмены.
  // Сначала снимаем экземпляр, который подменщик сам перезапустил: пока он держит
  // Ruin-DE.exe открытым, move /y не сработает — и это как раз то, что проверяем.
  ps("Get-Process Ruin-DE -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '" + app + "\\Ruin-DE.exe' } | Stop-Process -Force");
  await wait(2000);
  const dataBack = path.join(WORK, "data-back");
  const backArgs = "--hidden --data \"" + dataBack + "\"";
  const logBack = path.join(dataBack, "log.txt");
  await runExe(path.join(app, "Ruin-DE.exe"),
    ["--update-rollback", "--expect", "applied", "--out", path.join(WORK, "r-rb.json"),
    "--data", path.join(WORK, "data-rb"), "--restart", backArgs]);
  rep = readReport(path.join(WORK, "r-rb.json"));
  ok("откат: скрипт записан", rep.scriptWritten === true, rep.state);
  ok("откат: состояние applied", rep.state === "applied", rep.error);
  let logB = await waitLog(logBack, /старт:/);
  ok("откат: .old двигнут обратно", !fs.existsSync(old) && sizeOf(path.join(app, "Ruin-DE.exe")) === beforeApply,
    "exe " + sizeOf(path.join(app, "Ruin-DE.exe")) + " было " + beforeApply);
  ok("откат: файлы архива остались (так и задумано)", fs.existsSync(path.join(app, "Ruin-DE.exe")));
  ok("откат: приложение снова запустилось", /старт:/.test(logB),
    (logB.split("\n").filter(function (l) { return l.indexOf("старт") >= 0; })[0] || "в логе нет строки старт").slice(0, 160));

  // убиваем только те процессы, что были перезапущены из копии в %TEMP%
  const kill = ps("$ErrorActionPreference='SilentlyContinue';" +
    "Get-Process Ruin-DE -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '" + WORK + "\\*' } | Stop-Process -Force; 'done'");
  ok("стенд: тестовые процессы сняты", /done/.test(kill.stdout || ""), (kill.stderr || "").slice(0, 120));

  if (server) { try { server.kill(); } catch (e) { } }

  const passed = results.filter(function (x) { return x.pass; }).length;
  console.log("\nитог: " + passed + "/" + results.length + " проверок прошло, код " + (fail ? 1 : 0));
  fs.writeFileSync(path.join(WORK, "verdict.json"), JSON.stringify({ pass: !fail, results: results }, null, 2));
  process.exit(fail ? 1 : 0);
}

main().catch(function (e) {
  console.log("упало: " + (e && e.stack || e));
  if (server) { try { server.kill(); } catch (x) { } }
  process.exit(1);
});
