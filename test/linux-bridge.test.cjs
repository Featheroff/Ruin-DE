// Контракт Linux-моста: Ruin DE для Linux обязан говорить с той же страницей, что и Windows-exe.
//
// Проверка статическая, потому что запустить linux-бинарь на этой машине нечем (WSL не
// установлен): here сверяются наборы сообщений, имена методов и версии. Живая часть —
// --selftest на самой Linux-машине; она проверяет то, что здесь проверить невозможно.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const boot = read("app-linux/linuxboot.js");
const linux = read("app-linux/Program.cs");
const win = read("app/Program.cs");
const app = read("src/app.js");
const csLinux = read("app-linux/RuinDe.Linux.csproj");
const csWin = read("app/RuinDe.csproj");

// ------------------------------------------------------------------ экстракторы

/** Ключи объекта api в бутстрапе: «var api = { name: function … } ». */
function apiMethods(js) {
  const start = js.indexOf("var api = {");
  assert.ok(start >= 0, "в бутстрапе не найден объект api");
  const block = js.slice(start, js.indexOf("\n  };", start));
  return new Set([...block.matchAll(/^\s{4}([A-Za-z]\w*):/gm)].map((m) => m[1]));
}

/** Типы исходящих из JS сообщений: send({t:'x'}) и ask('x', …). */
function sentTypes(js) {
  const set = new Set();
  for (const m of codeOnly(js).matchAll(/\bsend\(\s*\{\s*t:\s*['"](\w+)['"]/g)) set.add(m[1]);
  for (const m of codeOnly(js).matchAll(/\bask\(['"](\w+)['"]/g)) set.add(m[1]);
  return set;
}

/** Строки кода: комментарии (//, ///, блоки « * ») выбрасываются, чтобы упоминание
 *  «ExecuteScriptAsync нет» не выглядело как вызов, а пример в doc-шапке — как сообщение. */
function codeOnly(src) {
  return src.split(/\r?\n/).filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join("\n");
}

/** Разбирает switch/if по строке поля t в C#: { t == "x", op == "x", case "x" }. */
function handledTypes(cs, re) {
  return new Set([...codeOnly(cs).matchAll(re)].map((m) => m[1]));
}

/** Типы, которые C# кладёт в исходящее сообщение: new { t = "x" … }. */
function csSentTypes(cs) {
  return new Set([...codeOnly(cs).matchAll(/\{\s*t\s*=\s*"(\w+)"/g)].map((m) => m[1]));
}

// Windows-бутстрап лежит в Program.cs как verbatim-строка: начинается с BootJs = @" и
// заканчивается строкой "; в нулевой колонке. Linux-бутстрап — отдельный файл.
const bootStart = win.indexOf('BootJs = @"');
assert.ok(bootStart >= 0, "в app/Program.cs не найден BootJs");
const winApi = apiMethods(win.slice(bootStart, win.indexOf('\n";', bootStart)));
const linApi = apiMethods(boot);

// ------------------------------------------------------------------ методы api

test("страница находит в Linux-мосту всё, что находит в Windows-мосту", () => {
  assert.ok(winApi.size >= 10, "не разобрал surface Windows-бутстрапа: " + [...winApi]);
  const missing = [...winApi].filter((m) => m !== "clip" && !linApi.has(m));
  assert.deepEqual(missing, [], "страница вызовет их на Linux и получит undefined");
});

test("clip есть только в Windows-мосту — на Linux буфер отдаёт WebKit", () => {
  assert.ok(winApi.has("clip"), "на Windows clip должен быть");
  assert.ok(!linApi.has("clip"), "на Linux нативной дороги в буфер нет — объявлять clip значит врать про копирование");
  assert.match(app, /window\.RUIN && window\.RUIN\.clip/, "страница обязана спрашивать clip перед вызовом");
});

test("все window.RUIN.<метод>, которых касается страница, объявлены в Linux-мосту", () => {
  const used = new Set([...app.matchAll(/window\.RUIN\.([A-Za-z]\w*)/g)].map((m) => m[1]));
  assert.ok(used.size >= 5, "в app.js не нашёл обращений к мосту: " + [...used]);
  const gap = [...used].filter((u) => u !== "clip" && !linApi.has(u));
  assert.deepEqual(gap, [], "нет в linuxboot.js: " + gap.join(", "));
});

// ---------------------------------------------------------------------- протокол

test("каждое сообщение страницы Linux-оболочка разбирает — и наоборот", () => {
  const sent = sentTypes(boot);
  const handled = handledTypes(linux, /(?<![\w.])t == "(\w+)"/g);
  assert.ok(sent.size >= 8, "разобрал слишком мало типов из бутстрапа: " + [...sent]);
  const deaf = [...sent].filter((t) => !handled.has(t));
  assert.deepEqual(deaf, [], "оболочка молчит на: " + deaf.join(", ") + " — промис страницы никогда не закроется");
  const dead = [...handled].filter((t) => !sent.has(t));
  assert.deepEqual(dead, [], "оболочка слушает то, чего страница не шлёт: " + dead.join(", "));
});

test("набор сообщений совпадает с Windows-оболочкой кроме clip", () => {
  const winHandled = handledTypes(win, /(?<![\w.])t == "(\w+)"/g);
  const linHandled = handledTypes(linux, /(?<![\w.])t == "(\w+)"/g);
  const lost = [...winHandled].filter((t) => t !== "clip" && t !== "ready" && !linHandled.has(t));
  assert.deepEqual(lost, [], "Linux не понимает того, что понимает Windows: " + lost.join(", "));
  assert.ok(linHandled.has("ready"), "без ready оболочка не узнает, что можно отдавать jar и самопроверку");
});

test("ответы оболочки лежат в тех же типах, которые бутстрап умеет принимать", () => {
  const sent = csSentTypes(linux);
  const known = handledTypes(boot, /msg\.t === '(\w+)'/g);
  // api.onMessage принимает reply/proc/saved; loadBytes и selftest разбирает deliver.
  for (const t of ["reply", "proc", "saved", "loadBytes", "selftest"]) known.add(t);
  assert.ok(sent.has("reply"), "нет конверта ответов");
  const ghost = [...sent].filter((t) => !known.has(t));
  assert.deepEqual(ghost, [], "страница выбросит сообщение t=" + ghost.join(", "));
});

test("fs-операции и разрешённые команды — те же, что в Windows-оболочке", () => {
  const winFs = handledTypes(win, /case "(\w+)":/g);
  const linFs = handledTypes(linux, /case "(\w+)":/g);
  for (const op of ["granted", "which", "exists", "open", "list", "read", "write", "mkdir"]) {
    assert.ok(linFs.has(op), "нет fs-операции " + op + " — вкладка «Проект» на Linux работать не будет");
  }
  for (const special of ["pickFolder", "toolchain"]) {
    assert.match(linux, new RegExp('op == "' + special + '"'), "не разобран запрос " + special);
    assert.match(win, new RegExp('op == "' + special + '"'));
  }
  const bare = (set) => new Set([...set].map((s) => s.replace(/\.(exe|cmd|bat)$/i, "")).filter((s) => /^[a-z]+$/.test(s)));
  const winAllowed = bare(handledTypes(win, /"(mvn[^"]*|java[^"]*|jar[^"]*|javap[^"]*|git[^"]*)"/g));
  const linAllowed = bare(handledTypes(linux, /"(mvn|java|jar|javap|git)"/g));
  assert.ok(linAllowed.size >= 5, "список команд пуст — сборка projects не запустится");
  for (const c of linAllowed) assert.ok(winAllowed.has(c), "Linux разрешает " + c + ", которого нет в Windows-списке");
});

test("Linux-оболочка не притворяется WebView2", () => {
  assert.ok(!/ExecuteScriptAsync/.test(codeOnly(linux)), "у Photino нет аналога — сбор бы упал в рантайме");
  assert.ok(!/CoreWebView2/.test(codeOnly(linux)), "в Linux-проекте не должно быть типов WebView2");
  assert.match(boot, /window\.external\.sendMessage/, "канал страница→оболочка");
  assert.match(boot, /window\.external\.receiveMessage/, "канал оболочка→страница");
  assert.match(boot, /__RUIN_LISTEN/, "без признака подписки самопроверка не увидит глухую страницу");
  assert.match(boot, /window\.chrome && window\.chrome\.webview/, "если WebView2 вдруг окажется — мост обязан его увидеть");
});

test("бутстрап вшивается до скриптов страницы, а настройки приходят в RUIN_ENV", () => {
  assert.match(linux, /window\.RUIN_ENV=/, "страница не узнает версию приложения и папку данных");
  assert.match(linux, /window\.RUIN_STATE=/, "настройки прошлого сеанса не передаются");
  assert.match(linux, /IndexOf\("<head",|IndexOf\("<head"/, "вставка обязана быть после открывающего head");
  assert.match(boot, /window\.RUIN_ENV/, "самопроверка читает env");
});

test("команда самопроверки несёт те поля, которые бутстрап ждёт", () => {
  for (const key of ["started", "jar", "root", "outDir"]) {
    assert.match(boot, new RegExp("cmd\\." + key), "бутстрап не читает cmd." + key);
  }
  const send = linux.slice(linux.indexOf('t = "selftest"') - 60, linux.indexOf('t = "selftest"') + 320);
  for (const key of ["started", "jar", "root", "outDir"]) {
    assert.match(send, new RegExp(key + "\\s*[,=)]"), "оболочка не шлёт " + key);
  }
});

test("версия сборки одинаковая в обоих проектах и на странице", () => {
  const v = (cs) => (cs.match(/<InformationalVersion>([^<]+)</) || [])[1];
  assert.equal(v(csLinux), v(csWin), "версия Linux-оболочки разошлась с Windows");
  // С rev Alpha ревизия — не только число: ядро (0.1.1 → 0.2.1), стадия словом
  // (Alpha/Beta/RC/Ready) или прежний счётчик revN. Оба варианта канал обновлений умеет сравнивать.
  assert.match(v(csWin), /^\d+\.\d+\.\d+ rev[\s._-]?(?:\d+|[A-Za-z]+)$/, "формат версии: ядро + ревизия (число или стадия)");
  const chip = (read("index.html").match(/id="verChip">([^<]+)</) || [])[1];
  assert.equal(chip, v(csWin), "чип в шапке и версия exe расходятся");
  // Установщик — ещё одно место версии: в «Установке и удалении программ» и в свойствах
  // файла не должно быть другой строки, чем в чипе приложения.
  const iss = read("installer/Ruin-DE.iss");
  assert.equal((iss.match(/^#define MyAppVersion\s+"(.+)"$/m) || [])[1], v(csWin),
    "MyAppVersion в установщике отстала от версии exe");
  // Стадия словом обязана быть той, которую Updater знает: незнакомое слово StageNum считает
  // самой ранней сборкой (-4), и тогда свежий релиз не предложил бы себя как обновление.
  const stage = (v(csWin).match(/rev[\s._-]*([A-Za-z]+)$/) || [])[1];
  if (stage) {
    assert.ok(read("app/Updater.cs").includes('case "' + stage.toLowerCase() + '":'),
      "стадия «" + stage + "» не описана в Updater.StageNum — канал обновлений посчитает её самой ранней сборкой");
  }
  const [core, tail] = v(csWin).split(" ");
  // Модули пишут ревизию слитно: «0.1.1 rev10» → 0.1.1-rev10, «0.2.1 rev Ready» → 0.2.1-revReady.
  const want = core.replace(/\./g, "\\.") + "-rev" + tail.replace(/^rev\s*/i, "");
  for (const f of ["src/engine.js", "src/gradient.js", "src/project.js", "src/audit.js", "src/quality.js", "src/cursor.js", "src/helper.js"]) {
    assert.match(read(f), new RegExp(want), f + ": версия модуля отстала");
  }
});

test("права на папки: запись возможна только внутри выбранных каталогов", () => {
  assert.match(linux, /GrantedAny\(root\)/, "fs без проверки grants читал бы весь диск");
  assert.match(linux, /вне папки проекта/, "нет отсечки по выходу за root");
  assert.match(linux, /не найдена в PATH|не найден в PATH/, "which обязан честно сообщать об отсутствии утилиты");
  assert.match(linux, /GetUnixFileMode|UserExecute/, "на Unix файл без бита выполнения не запустится — проверять права нужно");
});

test("обновления на Linux не обещают того, чего не делают", () => {
  assert.match(linux, /Updater\.CheckAsync/, "проверка канала общая с Windows");
  assert.match(linux, /авто-установка на Linux не настроена|подмена файла/, "apply должен отвечать честно, а не запускать cmd-подменщик");
  assert.match(linux, /нет файла для Linux/, "download без linux-ассета обязан отказаться, а не качать .exe");
  assert.ok(!/Updater\.ApplyAsync/.test(linux), "ApplyAsync пишет cmd.exe — на Linux его вызывать нельзя");
});
