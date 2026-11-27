/*
 * Живая проверка канала обновлений целиком: сервер-дубль GitHub + настоящий exe.
 *
 *   node test/update-live.cjs
 *
 * Что доказывается:
 *   1) манифест новее  → available, размер и digest прочитаны из ответа;
 *   2) скачивание exe  → ready, SHA-256 совпала, файл на месте, прогресс шёл потоком;
 *   3) битый digest    → error, скачанный кусок удалён, «готово» не наступило;
 *   4) релиз старше    → latest (кнопки «скачать» быть не должно);
 *   5) репозиторий без релизов → error с честным текстом;
 *   6) zip-asset       → ready, внутри staging лежит Ruin-DE.exe;
 *   7) api.github.com  → настоящим запросом (cli/cli): TLS, User-Agent, разбор;
 *   8) --update-apply  → подмена в копии папки: .old, UPDATE.txt из zip и перезапуск.
 *
 * Никакого dist\Ruin-DE.exe и %LOCALAPPDATA%\RuinDE: всё происходит в %TEMP%
 * и в отдельном dist-test, чтобы не трогать запущенное у пользователя приложение.
 */

"use strict";

const fs = require("fs");
const path = require("path");
const cp = require("child_process");

const ROOT = path.resolve(__dirname, "..");
const SRC_EXE = path.join(ROOT, "dist-test", "Ruin-DE.exe");
const WORK = path.join(process.env.TEMP || "C:\\Temp", "ruin-de-upd-test");
const PORT = parseInt(process.env.RUIN_UPD_PORT || "8787", 10);
const API = "http://127.0.0.1:" + PORT + "/api";
const TAG = "9.9.9";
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

function runExe(exe, args, env) {
  return new Promise(function (resolve) {
    const p = cp.spawn(exe, args, { windowsHide: true, env: Object.assign({}, process.env, env || {}) });
    let out = "", err = "";
    p.stdout.on("data", function (d) { out += d; });
    p.stderr.on("data", function (d) { err += d; });
    const killer = setTimeout(function () { try { p.kill(); } catch (e) { } }, 120000);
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

function startServer() {
  return new Promise(function (resolve, reject) {
    server = cp.spawn(process.execPath, [
      path.join(ROOT, "test", "update-server.cjs"),
      "--exe", SRC_EXE, "--zip", path.join(WORK, "Ruin-DE-" + TAG + ".zip"),
      "--port", String(PORT), "--tag", TAG, "--kbps", KBPS,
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
  ok("zip собран", fs.statSync(zipPath).size > 100000, fs.statSync(zipPath).size + " Б");

  await startServer();
  console.log("сервер: " + PORT);

  const data = path.join(WORK, "data");
  const common = ["--hidden"];

  // 2) available + скачивание одного exe
  let r = path.join(WORK, "r-exe.json");
  await runExe(SRC_EXE, common.concat(["--update", "--api", API + "/exe", "--expect", "ready", "--out", r, "--data", data]));
  let rep = readReport(r);
  ok("exe: состояние ready", rep.state === "ready", JSON.stringify({ state: rep.state, tag: rep.tag, err: rep.error }));
  ok("exe: тег из манифеста", rep.tag === TAG, rep.tag);
  ok("exe: размер прочитан", rep.size > 100000, rep.size);
  ok("exe: SHA-256 совпала", rep.shaOk === true);
  ok("exe: файл на месте", rep.stagedExe && fs.existsSync(rep.stagedExe), rep.stagedExe);
  ok("exe: прогресс шёл потоком", rep.progressEvents >= 2, rep.progressEvents + " событий");
  ok("exe: байты досчитаны", rep.got === rep.size, rep.got + "/" + rep.size);
  ok("exe: отчёт без замечаний", rep.bad && rep.bad.length === 0, JSON.stringify(rep.bad));

  // 3) битая контрольная сумма
  r = path.join(WORK, "r-bad.json");
  const dataBad = path.join(WORK, "data-bad");
  await runExe(SRC_EXE, common.concat(["--update", "--api", API + "/bad", "--expect", "error", "--out", r, "--data", dataBad]));
  rep = readReport(r);
  ok("битый digest: error", rep.state === "error", rep.error);
  ok("битый digest: текст про сумму", /SHA-256/i.test(rep.error || ""), rep.error);
  const updDir = path.join(dataBad, "update");
  const leftovers = fs.existsSync(updDir) ? fs.readdirSync(updDir) : [];
  ok("битый digest: ничего не осталось в update", leftovers.length === 0, JSON.stringify(leftovers));

  // 4) релиз старше текущего
  r = path.join(WORK, "r-old.json");
  await runExe(SRC_EXE, common.concat(["--update-check", "--api", API + "/old", "--expect", "latest", "--out", r, "--data", path.join(WORK, "data-old")]));
  rep = readReport(r);
  ok("старый релиз: latest", rep.state === "latest", JSON.stringify({ state: rep.state, tag: rep.tag }));
  ok("старый релиз: hasUpdate лож", rep.hasUpdate === false);

  // 5) репозиторий без релизов
  r = path.join(WORK, "r-none.json");
  await runExe(SRC_EXE, common.concat(["--update-check", "--api", API + "/none", "--expect", "error", "--out", r, "--data", path.join(WORK, "data-none")]));
  rep = readReport(r);
  ok("без релизов: error", rep.state === "error", rep.error);
  ok("без релизов: объяснение", /нет опубликованных релизов/.test(rep.error || ""), rep.error);

  // 6) zip-asset
  r = path.join(WORK, "r-zip.json");
  const dataZip = path.join(WORK, "data-zip");
  await runExe(SRC_EXE, common.concat(["--update", "--api", API + "/zip", "--expect", "ready", "--out", r, "--data", dataZip]));
  rep = readReport(r);
  ok("zip: ready", rep.state === "ready", rep.error);
  ok("zip: распакован в staged", rep.stagedExe && rep.stagedExe.indexOf("staged") > 0 && fs.existsSync(rep.stagedExe), rep.stagedExe);
  ok("zip: маркер рядом", !!rep.stagedExe && fs.existsSync(path.join(path.dirname(rep.stagedExe), "UPDATE.txt")));

  // 7) настоящий api.github.com — TLS, User-Agent, разбор живого ответа
  r = path.join(WORK, "r-real.json");
  await runExe(SRC_EXE, common.concat(["--update-check", "--repo", "cli/cli", "--expect", "available", "--out", r,
    "--data", path.join(WORK, "data-real")]));
  rep = readReport(r);
  ok("github: проверка живая", rep.state === "available", JSON.stringify({ state: rep.state, tag: rep.tag, err: rep.error }));
  ok("github: asset подобран под окно",
    /\.exe$/i.test(rep.asset || "") || (/win/i.test(rep.asset || "") && /\.zip$/i.test(rep.asset || "")),
    rep.asset + " · kind=" + rep.kind);
  ok("github: размер из ответа", rep.size > 1000000, rep.size);

  // 8) реальная подмена файлов в копии папки + перезапуск
  const app = path.join(WORK, "app");
  fs.mkdirSync(app, { recursive: true });
  fs.copyFileSync(SRC_EXE, path.join(app, "Ruin-DE.exe"));
  const dataApp = path.join(WORK, "data-app");
  const dataRestart = path.join(WORK, "data-restart");
  r = path.join(WORK, "r-apply.json");
  await runExe(path.join(app, "Ruin-DE.exe"), ["--update-apply", "--api", API + "/zip",
    "--expect", "applied", "--out", r, "--data", dataApp, "--restart", "--hidden --data \"" + dataRestart + "\""]);
  rep = readReport(r);
  ok("apply: скрипт записан", rep.scriptWritten === true, rep.state);
  ok("apply: состояние applied", rep.state === "applied", rep.error);

  // Ждём не появления файла (он создаётся пустым за миг до строки «старт:»),
  // а самой строки: иначе проверка зависела бы от совпадения по времени.
  const old = path.join(app, "Ruin-DE.exe.old");
  const marker = path.join(app, "UPDATE.txt");
  const log = path.join(dataRestart, "log.txt");
  let logTxt = "";
  for (let i = 0; i < 90; i++) {
    await wait(500);
    logTxt = fs.existsSync(log) ? fs.readFileSync(log, "utf8") : "";
    if (fs.existsSync(old) && fs.existsSync(marker) && /старт:/.test(logTxt)) break;
  }
  ok("apply: старый exe сохранён как .old", fs.existsSync(old));
  ok("apply: UPDATE.txt из zip лег в папку программы", fs.existsSync(marker));
  ok("apply: exe того же размера, что в zip",
    fs.existsSync(path.join(app, "Ruin-DE.exe")) &&
    fs.statSync(path.join(app, "Ruin-DE.exe")).size === fs.statSync(path.join(WORK, "zipsrc", "Ruin-DE.exe")).size,
    fs.existsSync(path.join(app, "Ruin-DE.exe")) ? fs.statSync(path.join(app, "Ruin-DE.exe")).size : "нет файла");
  ok("apply: приложение перезапустилось", /старт:/.test(logTxt),
    (logTxt.split("\n").filter(function (l) { return l.indexOf("старт") >= 0; })[0] || "в логе нет строки старт").slice(0, 160));

  // убиваем только тот процесс, что был перезапущен из копии в %TEMP%
  const kill = ps("$ErrorActionPreference='SilentlyContinue';" +
    "Get-Process Ruin-DE -ErrorAction SilentlyContinue | Where-Object { $_.Path -like '" + WORK + "\\*' } | Stop-Process -Force; 'done'");
  ok("apply: тестовый процесс снят", /done/.test(kill.stdout || ""), (kill.stderr || "").slice(0, 120));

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
