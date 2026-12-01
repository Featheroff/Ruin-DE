/*
 * Ruin DE — аудит jar'а: «паспорт плагина», сравнение двух архивов и индекс для поиска.
 *
 * Зачем: декомпилятор показывает, ЧТО делает код, но на вопрос «этот jar подменён?» он не
 * отвечает. Разбор сборки CloudStudio (29.11.2026) упёрся ровно в это: подменённый TAB.jar
 * прятал три лишних класса и дроппер, и чтобы это увидеть, пришлось писать разовые скрипты.
 * Здесь тот же проход — по всему jar сразу: пулы констант всех классов, вложенные jar,
 * ресурсы, нативные dll и хэши.
 *
 * Что важно понимать про метод: это СТАТИКА. Класс скажет «здесь есть Runtime.exec и здесь
 * же лежит base64-строка, которая распаковывается в github.com/.../javaw.exe» — но не скажет,
 * запускается ли это вообще. Поэтому вывод всегда с формулировкой «доказательство» и «этого
 * я не вижу», а не «вирус/не вирус».
 *
 * Никаких зависимостей: sha256 свой, ZIP и .class читаются через src/engine.js.
 * UMD — как остальные модули: в браузере window.RuinAudit, в Node require().
 */
(function (root, factory) {
  var api = factory(function () { return root.RuinDE; });
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinAudit = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (engine) {
  "use strict";

  function R() {
    var e = engine && engine();
    if (!e && typeof globalThis !== "undefined") e = globalThis.RuinDE;
    if (!e) throw new Error("RuinAudit: не загружен движок RuinDE");
    return e;
  }

  /* ------------------------------------------------------------------ sha256 */
  /* Свой, потому что SubtleCrypto асинхронный и не гарантирован в WebView2 с file://,
     а Node-овский require("crypto") в браузере невозможен. Тест сверяет с crypto. */

  var K256 = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }

  /** Uint8Array → 64 hex-символов. */
  function sha256(bytes) {
    var u = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var len = u.length, bitHi = Math.floor(len / 0x20000000), bitLo = (len << 3) >>> 0;
    var total = (((len + 8) >> 6) + 1) << 6;
    var m = new Uint8Array(total);
    m.set(u); m[len] = 0x80;
    m[total - 8] = (bitHi >>> 24) & 255; m[total - 7] = (bitHi >>> 16) & 255; m[total - 6] = (bitHi >>> 8) & 255; m[total - 5] = bitHi & 255;
    m[total - 4] = (bitLo >>> 24) & 255; m[total - 3] = (bitLo >>> 16) & 255; m[total - 2] = (bitLo >>> 8) & 255; m[total - 1] = bitLo & 255;
    var w = new Uint32Array(64);
    for (var off = 0; off < total; off += 64) {
      for (var t = 0; t < 16; t++) w[t] = ((m[off + t * 4] << 24) | (m[off + t * 4 + 1] << 16) | (m[off + t * 4 + 2] << 8) | m[off + t * 4 + 3]) >>> 0;
      for (t = 16; t < 64; t++) {
        var s0 = (rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3)) >>> 0;
        var s1 = (rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10)) >>> 0;
        w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (t = 0; t < 64; t++) {
        var S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
        var ch = ((e & f) ^ (~e & g)) >>> 0;
        var t1 = (h + S1 + ch + K256[t] + w[t]) >>> 0;
        var S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
        var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
        var t2 = (S0 + maj) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
    }
    var out = "";
    for (t = 0; t < 8; t++) out += ("00000000" + H[t].toString(16)).slice(-8);
    return out;
  }

  /** Быстрый отпечаток для diff: порядок байт внутри не важен, список.sort() уже сделан. */
  function fnv(list) {
    var h = 0x811c9dc5;
    for (var i = 0; i < list.length; i++) {
      var s = String(list[i]);
      for (var j = 0; j < s.length; j++) { h ^= s.charCodeAt(j); h = Math.imul(h, 0x01000193) >>> 0; }
      h ^= 0x20; h = Math.imul(h, 0x01000193) >>> 0;
    }
    return ("00000000" + h.toString(16)).slice(-8);
  }

  /* ------------------------------------------------------------------ каталог */
  /* owner — внутренний имя класса из пула («java/lang/Runtime»), name — имя метода.
     Всё, что здесь есть, нашлось в реальной подделке (TAB, limboauth) или в типовых
     схемах RAT: дроп файла из интернета + запуск + отправка данных на webhook. */

  var RISK = [
    {
      key: "exec", title: "Запуск процессов", level: "high",
      why: "плагин может выполнить программу на машине сервера",
      refs: [
        ["java/lang/Runtime", "exec"], ["java/lang/ProcessBuilder", "start"],
        ["java/lang/Process", "pid"], ["java/lang/ProcessBuilder", "command"],
        ["org/apache/commons/exec/Executor", "execute"],
      ],
      owners: ["java/lang/ProcessBuilder", "java/lang/Process", "org/apache/commons/exec/CommandLine"],
      prefixes: ["org/apache/commons/exec"],
    },
    {
      key: "net", title: "Сеть наружу", level: "high",
      why: "соединения с чем угодно вне сервера",
      refs: [
        ["java/net/URL", "openStream"], ["java/net/URL", "openConnection"], ["java/net/URL", "getContent"],
        ["java/net/URLConnection", "getInputStream"], ["java/net/HttpURLConnection", "connect"],
        ["java/net/HttpURLConnection", "setRequestMethod"], ["java/net/Socket", "connect"],
        ["java/net/Socket", "getOutputStream"], ["java/net/ServerSocket", "accept"],
        ["java/net/DatagramSocket", "send"], ["java/net/InetAddress", "getByName"],
        ["java/net/InetAddress", "getAllByName"], ["java/net/NetworkInterface", "getNetworkInterfaces"],
        ["java/net/Proxy", "<init>"], ["java/net/http/HttpClient", "send"],
      ],
      prefixes: ["io/netty/channel", "org/apache/http/impl/client", "okhttp3"],
    },
    {
      key: "fs", title: "Файлы на диске", level: "medium",
      why: "пирает или читает файлы вне папки плагина",
      refs: [
        ["java/nio/file/Files", "copy"], ["java/nio/file/Files", "write"], ["java/nio/file/Files", "newOutputStream"],
        ["java/nio/file/Files", "createDirectories"], ["java/nio/file/Files", "delete"],
        ["java/io/FileOutputStream", "<init>"], ["java/io/File", "delete"], ["java/io/File", "createNewFile"],
      ],
      prefixes: [],
    },
    {
      key: "jni", title: "Нативный код", level: "high",
      why: "таскает dll/so — по байткоду не читается вообще",
      refs: [["java/lang/System", "load"], ["java/lang/System", "loadLibrary"], ["java/lang/Runtime", "loadLibrary"]],
      prefixes: ["com/sun/jna", "org/lwjgl"],
    },
    {
      key: "dyn", title: "Динамический код", level: "medium",
      why: "загружает классы, которых нет в jar, или крутит приватные поля",
      refs: [
        ["java/lang/Class", "forName"], ["java/net/URLClassLoader", "<init>"],
        ["java/lang/invoke/MethodHandles$Lookup", "defineClass"],
        ["javax/script/ScriptEngine", "eval"], ["java/lang/reflect/Proxy", "newProxyInstance"],
        ["java/lang/Thread", "setContextClassLoader"],
      ],
      prefixes: ["javax/script", "groovy/lang", "org/python", "jdk/internal/misc/Unsafe", "sun/misc/Unsafe"],
    },
    {
      key: "native", title: "Нативные методы", level: "high", why: "часть логики уходит за пределы байткода — смотреть dll отдельно", refs: [], prefixes: [], strings: [],
    },
    {
      key: "persist", title: "Закрепление в системе", level: "high", why: "автозапуск — признак RAT, а не плагина", refs: [], prefixes: ["java/util/prefs"],
      strings: ["currentversion\\run", "runonce", "schtasks", "reg add", "crontab", "systemctl", "startup\\", "launchagents", ".bashrc", "authorized_keys"],
    },
    {
      key: "shell", title: "Командная оболочка", level: "high", why: "cmd/sh с аргументами", refs: [], prefixes: [],
      strings: ["cmd.exe", "/c start", "/c set", "command.com", "powershell", "mshta", "wscript", "cscript", " -enc ", "-encodedcommand", "/bin/sh -c", "bash -c", "chmod +x", "nc -e", "certutil -urlcache", "bitsadmin", "regsvr32"],
    },
    {
      key: "steal", title: "Сбор данных машины", level: "medium", why: "имя пользователя, ip, процессы, окружение", refs: [
        ["java/lang/System", "getenv"], ["java/net/InetAddress", "getLocalHost"],
      ], prefixes: [], strings: ["os.name", "os.arch", "user.name", "user.home", "java.io.tmpdir", "computername", "processes", "tasklist", "whoami", "javaw.exe", "cmd.exe"],
    },
  ];

  /* IOC — то, по чему подделку видно даже без разбора байткода. */
  var IOC = [
    { re: /discord(?:app)?\.com\/api\/webhooks\/(\d+)\/[\w-]+/i, tag: "discord-webhook", level: "high", why: "адрес вебхука зашит в код" },
    { re: /@DiscordBot\(\s*(?:url|webhook)/i, tag: "discord-webhook", level: "high", why: "webhook в аннотации" },
    { re: /discord(?:app)?\.com\/api\/(channels|guilds|users)\//i, tag: "discord-api", level: "medium", why: "работает с Discord как бот" },
    { re: /pastebin\.com\/(raw|embed|d)\/[a-z0-9]+/i, tag: "pastebin", level: "high", why: "конфиг или полезная нагрузка с pastebin" },
    { re: /(?:ghostbin|controlc|hastebin|paste\.ee|dpaste|termbin)\.[a-z]+/i, tag: "paste", level: "high", why: "внешний пейтхост" },
    { re: /api\.ipify\.org|ifconfig\.me|icanhazip|api\.ip\.sb|ipinfo\.io|checkip\.amazonaws|myip\.dnsdumpster/i, tag: "public-ip", level: "medium", why: "узнаёт внешний IP машины" },
    { re: /github\.com\/[\w.-]+\/[\w.-]+\/(releases\/download|raw\/)/i, tag: "github-drop", level: "high", why: "качает файл с GitHub" },
    { re: /raw\.githubusercontent\.com/i, tag: "github-drop", level: "high", why: "качает файл с GitHub" },
    { re: /(?:[a-z0-9-]+\.)?(ngrok|duckdns|no-ip|ddns|is-a-geek|servehttp)\.(?:com|net|io|me|org)/i, tag: "tunnel", level: "high", why: "туннель наружу" },
    { re: /webhook\.site|requestbin[a-z.]*|burpcollaborator|dnslog|oastify|interact\.sh|canarytokens/i, tag: "oast", level: "high", why: "явный тестовый канал" },
    { re: /(?:transfer\.sh|file\.io|0x0\.st|catbox\.moe|litterbox|gofile\.io|mega\.nz|anonfiles|dropfile)/i, tag: "file-host", level: "medium", why: "временный файлообменник" },
    { re: /api\.telegram\.org\/bot[\d]+:AW[\w-]+/i, tag: "telegram-token", level: "high", why: "токен Telegram-бота" },
    { re: /\.onion\b/i, tag: "onion", level: "high", why: "луковая адресация" },
    { re: /AKIA[0-9A-Z]{16}/, tag: "aws-key", level: "high", why: "ключ AWS" },
    { re: /gh[pousr]_[A-Za-z0-9]{20,}/, tag: "github-token", level: "high", why: "токен GitHub" },
    { re: /xox[baprs]-[A-Za-z0-9-]{10,}/, tag: "slack-token", level: "high", why: "токен Slack" },
    { re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/, tag: "private-key", level: "high", why: "приватный ключ внутри jar" },
    { re: /Authorization:\s*(?:Basic|Bearer)\s+[A-Za-z0-9+/=._-]{10,}/i, tag: "auth-header", level: "medium", why: "готовая авторизационная строка" },
    { re: /(?:^|\s)(?:shmg|sendwebhook|base64Webhook|webhookUrl|authbypass|getshell|reverse[_-]?shell)(?:$|\s|[/(])/i, tag: "backdoor-marker", level: "high", why: "имена, которые в официальных плагинах не встречаются" },
  ];

  var URLRE = /https?:\/\/[^\s"'`\\)\]}<>,]{4,}/gi;
  var B64RE = /^[A-Za-z0-9+/]{48,}={0,2}$/;
  var TEXT_EXT = /\.(ya?ml|json|properties|txt|cfg|conf|ini|md|html?|js|lua|sql|xml|toml)$/i;
  var NATIVE_EXT = /\.(dll|so|dylib|exe|bin|ocx|node|jar\.bin)$/i;

  /* --------------------------------------------------------------- вспомогательное */

  function entryBytes(u8, e) {
    var at = R().localDataOffset(u8, e);
    var raw = u8.subarray(at, at + e.csize);
    if (!e.csize && !e.usize) return new Uint8Array(0);
    return e.method === 0 ? raw : R().inflateRaw(raw);
  }

  function textOf(bytes) {
    try { return new TextDecoder("utf-8", { fatal: false }).decode(bytes); } catch (e) { return ""; }
  }

  function dotted(name) { return String(name || "").replace(/\//g, "."); }

  /** base64 внутри строк: распадаем и смотрим, не ссылка ли это. */
  function b64Peek(s) {
    if (!B64RE.test(s)) return null;
    var t;
    try {
      if (typeof atob === "function") t = atob(s);
      else t = Buffer.from(s, "base64").toString("utf8");
    } catch (e) { return null; }
    if (!/^[\x20-\x7e]+$/.test(t)) return null;
    return /https?:\/\//i.test(t) ? t : null;
  }

  function urlsOf(text, cap) {
    var out = [], m, re = new RegExp(URLRE.source, "gi");
    while ((m = re.exec(String(text || ""))) && out.length < (cap || 200)) {
      var u = m[0].replace(/[.,;]$/, "");
      if (out.indexOf(u) < 0) out.push(u);
    }
    return out;
  }

  function iocOf(text) {
    var out = [], s = String(text || "");
    IOC.forEach(function (p) {
      var re = new RegExp(p.re.source, p.re.flags.indexOf("i") >= 0 ? "gi" : "g"), m;
      while ((m = re.exec(s)) && m.index < s.length) {
        out.push({ tag: p.tag, level: p.level, why: p.why, hit: s.substr(Math.max(0, m.index - 24), Math.min(120, m[0].length + 48)) });
        if (!re.global) break;
        if (out.length > 40) return;
      }
    });
    return out;
  }

  /* ------------------------------------------------------------- разбор класса */

  function analyzeClass(bytes, name) {
    var cls;
    try { cls = R().parseClass(bytes, { noCode: true }); }
    catch (e) { return { name: name, ok: false, error: String(e && e.message || e) }; }
    if (!cls || !cls.ok) return { name: name, ok: false, error: (cls && cls.error) || "не .class" };

    var flags = {}, refs = [];
    function mark(key, how) {
      (flags[key] || (flags[key] = [])).push(how);
      refs.push(key + " " + how);
    }
    var pool = cls.pool || [];
    for (var i = 1; i < pool.length; i++) {
      if (!pool[i]) continue;
      var r = R().ref(pool, i);
      if (!r || r.kind !== "member" || !r.owner) continue;
      for (var k = 0; k < RISK.length; k++) {
        var g = RISK[k], hitBy = null;
        for (var q = 0; q < (g.refs || []).length; q++) {
          if (g.refs[q][0] === r.owner && (!g.refs[q][1] || g.refs[q][1] === r.name)) { hitBy = dotted(r.owner) + "." + r.name; break; }
        }
        if (!hitBy) {
          for (var o = 0; o < (g.owners || []).length; o++) if (g.owners[o] === r.owner) { hitBy = dotted(r.owner) + "." + r.name; break; }
        }
        if (!hitBy) {
          for (var pr = 0; pr < (g.prefixes || []).length; pr++) if (r.owner.indexOf(g.prefixes[pr]) === 0) { hitBy = dotted(r.owner) + "." + r.name; break; }
        }
        if (hitBy) { mark(g.key, hitBy); break; }
      }
    }
    // нативные методы — отдельный признак: тело вообще отсутствует
    var natives = (cls.methods || []).filter(function (m) { return (m.flags & 0x0100) !== 0; }).map(function (m) { return m.name; });
    if (natives.length) { flags.native = natives.slice(0, 12); refs.push("native " + natives.length); }

    // строки: ссылки, IOC, base64, «свои» ключи конфигов
    var strs = cls.strings || [], urls = [], ioc = [], b64 = [];
    for (i = 0; i < strs.length; i++) {
      var s = String(strs[i] || "");
      if (s.length < 6) continue;
      var u = urlsOf(s, 8);
      if (u.length) urls = urls.concat(u);
      var iv = iocOf(s);
      if (iv.length) ioc = ioc.concat(iv);
      var low = s.toLowerCase();
      RISK.forEach(function (g) {
        if (!(g.strings || []).length) return;
        for (var z = 0; z < g.strings.length; z++) {
          if (low.indexOf(g.strings[z].toLowerCase()) >= 0) { mark(g.key, "строка «" + g.strings[z] + "»"); break; }
        }
      });
      if (s.length >= 48 && s.length <= 2000) {
        var dec = b64Peek(s);
        if (dec) {
          // расшифровали — значит адрес надо проверять так же, как обычный: там и webhook, и дроп с GitHub
          var di = iocOf(dec);
          di.forEach(function (x) { ioc.push({ tag: x.tag, level: x.level, why: "спрятан в base64 — " + x.why, hit: dec.slice(0, 120) }); });
          urlsOf(dec, 4).forEach(function (u) { urls.push(u); });
          b64.push({ b64: s.slice(0, 64), decoded: dec.slice(0, 200), ioc: di.map(function (x) { return x.tag; }) });
        }
      }
    }

    var sig = (cls.methods || []).map(function (m) { return m.name + m.desc; }).sort();
    var fsig = (cls.fields || []).map(function (m) { return m.name + ":" + m.desc; }).sort();
    return {
      name: name, cls: cls, java: cls.java, ok: true, size: bytes.length,
      flags: flags, refs: refs, natives: natives,
      urls: uniq(urls).slice(0, 60), ioc: ioc.slice(0, 40), b64: b64.slice(0, 20),
      methods: sig, fields: fsig, strings: strs.slice(0, 400),
      fingerprint: fnv(sig.concat(fsig, strs.slice(0, 120))),
    };
  }

  function uniq(a) { var seen = Object.create(null), out = []; a.forEach(function (x) { if (!seen[x]) { seen[x] = 1; out.push(x); } }); return out; }

  /* ------------------------------------------------------------------ паспорт */

  /**
   * u8 — байты jar'а целиком. opts: {nested: 0|1|2, classLimit, progress(done,total), pathHint}
   * Возвращает паспорт: хэши, манифесты, флаги по классам, строки, вложенные jar, вердикт.
   */
  function passport(u8, name, opts) {
    opts = opts || {};
    var maxNested = opts.nested == null ? 2 : opts.nested;
    var out = {
      name: name || "jar", size: u8.length, sha256: sha256(u8),
      entries: 0, classes: 0, skipped: 0,
      manifest: {}, plugin: null, velocity: null, bungee: null, signed: null, boot: [],
      libraries: [], flags: {}, byClass: [], urls: [], ioc: [], b64: [], natives: [],
      nested: [], resources: { urls: [], ioc: [] }, errors: [], own: "", orphans: [], parsedWith: (R() || {}).version || "",
    };
    var list;
    try { list = R().readZipIndex(u8); }
    catch (e) { out.errors.push("ZIP: " + e.message); out.verdict = level(0, ["архив не читается — смотреть руками"]); return out; }
    out.entries = list.length;

    var done = 0;
    list.forEach(function (e) {
      done++;
      if (opts.progress && done % 200 === 0) { try { opts.progress(done, list.length); } catch (x) { } }
      if (e.dir) return;
      var bytes;
      try { bytes = entryBytes(u8, e); } catch (err) { out.errors.push(e.name + ": " + err.message); return; }
      var lower = e.name.toLowerCase();

      if (/\.class$/.test(lower)) {
        if (out.classes >= (opts.classLimit || 80000)) { out.skipped++; return; }
        out.classes++;
        var a = analyzeClass(bytes, e.name);
        if (!a.ok) { out.errors.push(e.name + ": " + a.error); return; }
        Object.keys(a.flags).forEach(function (k) {
          var bag = out.flags[k] || (out.flags[k] = []);
          a.flags[k].forEach(function (h) { if (!bag.some(function (x) { return x.at === e.name && x.how === h; })) bag.push({ at: e.name, how: h }); });
        });
        a.urls.forEach(function (u) { out.urls.push({ at: e.name, url: u }); });
        a.ioc.forEach(function (x) { out.ioc.push({ at: e.name, tag: x.tag, level: x.level, why: x.why, hit: x.hit }); });
        a.b64.forEach(function (x) { out.b64.push({ at: e.name, b64: x.b64, decoded: x.decoded }); });
        if (a.natives.length) out.natives.push({ at: e.name, list: a.natives });
        out.byClass.push({
          at: e.name, size: a.size, java: a.java, keys: Object.keys(a.flags), refs: a.refs,
          urls: a.urls, ioc: a.ioc.map(function (x) { return x.tag; }), fingerprint: a.fingerprint,
          methods: a.methods, fields: a.fields, strings: a.strings,
        });
        return;
      }

      if (/\.(jar|war|zip|ear|aar)$/.test(lower)) {
        var item = { at: e.name, size: bytes.length, sha256: sha256(bytes) };
        if (maxNested > 0) {
          var inner = passport(bytes, e.name, { nested: maxNested - 1, classLimit: opts.classLimit, pathHint: e.name });
          item.classes = inner.classes; item.entries = inner.entries;
          item.keys = Object.keys(inner.flags);
          item.ioc = inner.ioc.map(function (x) { return x.tag; });
          item.urls = inner.urls.map(function (x) { return x.url; });
          item.flags = inner.flags; item.boot = inner.boot; item.libraries = inner.libraries;
          item.plugin = inner.plugin; item.verdict = inner.verdict;
          item.nested = inner.nested;
        }
        out.nested.push(item);
        return;
      }

      if (NATIVE_EXT.test(lower)) { out.natives.push({ at: e.name, size: bytes.length, sha256: sha256(bytes), blob: true }); return; }

      if (/^META-INF\/MANIFEST\.MF$/i.test(e.name)) {
        try { out.manifest = R().parseManifest(textOf(bytes)); } catch (x) { }
        if (out.manifest["Main-Class"]) out.boot.push({ what: "Main-Class: " + out.manifest["Main-Class"], why: "исполняемый jar: запускается сам, а не как плагин", level: "medium" });
        if (out.manifest["Class-Path"]) out.boot.push({ what: "Class-Path: " + out.manifest["Class-Path"], why: "грузит классы с указанного пути", level: "medium" });
        return;
      }
      if (/^META-INF\/(.*\.(sf|dsa|rsa|ec))$/i.test(e.name) || /^META-INF\/SIG-/i.test(e.name)) {
        out.signed = out.signed || { blocks: [], version: out.manifest && out.manifest["Signature-Version"] || "" };
        out.signed.blocks.push(e.name);
        return;
      }
      if (/^META-INF\/[^/]*download[^/]*$/i.test(e.name) || /versions\/[^/]+\/.*\.patch$/i.test(e.name)) {
        out.boot.push({ what: e.name, why: "при запуске дотягивает внешний jar (так делают форки Paper — Leaper/Paperclip)", level: "watch" });
        return;
      }
      if (/^plugin\.yml$/i.test(e.name)) {
        try {
          out.plugin = R().parseYaml(textOf(bytes));
          var libs = out.plugin && out.plugin.libraries;
          if (Array.isArray(libs) && libs.length) {
            out.libraries = libs.map(String);
            out.boot.push({ what: "plugin.yml → libraries: " + out.libraries.slice(0, 4).join(", "), why: "при старте тянет артефакты из Maven-репозитория", level: "watch" });
          }
        } catch (x) { out.errors.push("plugin.yml: " + x.message); }
        return;
      }
      if (/^velocity-plugin\.json$/i.test(e.name)) { try { out.velocity = JSON.parse(textOf(bytes)); } catch (x) { } return; }
      if (/^bungee\.yml$/i.test(e.name)) { try { out.bungee = R().parseYaml(textOf(bytes)); } catch (x) { } return; }

      if (TEXT_EXT.test(lower)) {
        var t = textOf(bytes);
        urlsOf(t, 40).forEach(function (u) { out.resources.urls.push({ at: e.name, url: u }); });
        iocOf(t).forEach(function (x) { out.resources.ioc.push({ at: e.name, tag: x.tag, level: x.level, why: x.why, hit: x.hit }); });
        return;
      }
    });

    // пакеты: «своё» пространство имён против чужих островков — так в TAB нашлись net/elytrium
    out.own = ownRoot(out);
    out.orphans = orphanClasses(out);

    // комбо-правила: по отдельности это норма, вместе — схема дроппера
    var f = Object.keys(out.flags);
    if (f.indexOf("net") >= 0 && (f.indexOf("fs") >= 0 || f.indexOf("exec") >= 0)) {
      out.combo = "net + " + (f.indexOf("exec") >= 0 ? "exec" : "запись файла") + " — в одном jar есть и скачивание, и запуск/файл на диске";
    }

    out.verdict = verdict(out);
    out.tally = tally(out);
    return out;
  }

  function tally(rep) {
    var t = {};
    RISK.forEach(function (g) { t[g.key] = (rep.flags[g.key] || []).length; });
    t.classes = rep.classes; t.urls = rep.urls.length + rep.resources.urls.length;
    t.ioc = rep.ioc.length + rep.resources.ioc.length; t.nested = rep.nested.length;
    return t;
  }

  function level(score, reasons, parts) {
    return {
      score: score, level: score >= 100 ? "bad" : score >= 30 ? "watch" : "ok",
      reasons: reasons, caps: (parts || {}).caps || 0, evid: (parts || {}).evid || 0,
    };
  }

  var WEIGHT = { exec: 55, net: 20, fs: 8, jni: 45, dyn: 15, persist: 55, shell: 55, steal: 10, native: 25 };

  /* теги, которые сами по себе означают «откуда-то извне»: качаем, стучим, закрепляемся */
  var DELIVERY = {
    "github-drop": 55, paste: 55, pastebin: 55, tunnel: 50, oast: 60, "file-host": 40,
    "telegram-token": 55, "backdoor-marker": 50, "discord-webhook": 45, "aws-key": 45,
    "github-token": 45, "slack-token": 45, onion: 40, "discord-api": 20, "public-ip": 18,
    "private-key": 22, "auth-header": 20,
  };

  /**
   * Своё пространство имён: первые два сегмента из plugin.yml main (или самый частый префикс).
   * Нужено, чтобы «сокеты в netty» не выглядели так же, как «сокеты в трёх чужих классах».
   */
  function ownRoot(rep) {
    var main = (rep.plugin && rep.plugin.main) || (rep.velocity && rep.velocity.main) || "";
    var m = String(main).split(".");
    if (m.length >= 2 && m[0] && m[1]) return m[0] + "/" + m[1];
    var count = {}, best = "", bn = 0;
    (rep.byClass || []).forEach(function (c) {
      var p = pkg2(c.at);
      count[p] = (count[p] || 0) + 1;
      if (count[p] > bn) { bn = count[p]; best = p; }
    });
    return best;
  }

  function pkg2(at) {
    var s = String(at || "").replace(/^\//, "")
      .replace(/^META-INF\/versions\/[^/]+\//i, "").split("/");
    return s.length >= 2 ? s[0] + "/" + s[1] : (s[0] || "");
  }

  /** Классы в «островках»: пакет не совпадает со своим и классов в нём ≤ 4. */
  function orphanClasses(rep) {
    var by = {}, list = rep.byClass || [];
    list.forEach(function (c) { var p = pkg2(c.at); by[p] = (by[p] || 0) + 1; });
    var outList = [];
    list.forEach(function (c) {
      var p = pkg2(c.at);
      if (rep.own && (p === rep.own || p.indexOf(rep.own + "/") === 0)) return;
      if (by[p] <= 4) outList.push({ at: c.at, pkg: p, inPkg: by[p] });
    });
    return outList;
  }

  /* Затенённая библиотека: чужой код, который лежит ВНУТРИ своего пакета (me/x/tab/libs/com/...)
     или в общеизвестном чужом пространстве. Автор его не писал, и считать его «своим»
     нельзя — иначе официальный jar с bStats или mysql-драйвером выглядит подозрительно. */
  var FOREIGN_ROOT = /^(com|org|net|io|ru|de|fr|jp|cn|uk|me|xyz|top|info|biz|javax|jakarta|kotlin|groovy|sun|oracle|microsoft)$/i;
  var LIB_DIR = /^(libs?|libraries|external|third[-_]?party|shaded|relocated|bundled|dependencies)$/i;

  function isShaded(at) {
    var s = String(at || "").replace(/^\//, "")
      .replace(/^META-INF\/versions\/[^/]+\//i, "").split("/");
    for (var i = 0; i + 2 < s.length; i++) {
      if (LIB_DIR.test(s[i]) && FOREIGN_ROOT.test(s[i + 1])) return true;
    }
    return false;
  }

  /** Где лежит класс: own — своё пространство имён, lib — массовая библиотека, orphan — островок. */
  function where(rep, at) {
    if (isShaded(at)) return "lib";
    var p = pkg2(at);
    if (rep.own && (p === rep.own || p.indexOf(rep.own + "/") === 0)) return "own";
    if (isOrphan(rep, at)) return "orphan";
    return "lib";
  }

  function isOrphan(rep, at) {
    if (!rep.orphans) return false;
    for (var i = 0; i < rep.orphans.length; i++) if (rep.orphans[i].at === at) return true;
    return false;
  }

  /* Балл = «возможности» (потолок 45) + «доказательства» (без потолка). Благодаря потолку
     честный плагин, который просто ходит в сеть и пишет файлы, физически не может получить
     «опасно»: для этого нужна цепочка — адрес извне + запуск/закрепление в своём коде. */
  var CAP = 45;
  var HARD = ["exec", "persist", "shell", "jni"];
  /* Сильные адреса: скачивание и канал. private-key/public-ip сюда не входят — они
     регулярно встречаются в легальных библиотеках. */
  var STRONG = ["github-drop", "paste", "pastebin", "tunnel", "oast", "file-host", "telegram-token", "backdoor-marker"];

  function title(k) {
    var g = RISK.filter(function (x) { return x.key === k; })[0];
    return g ? g.title : k;
  }

  function verdict(rep) {
    var reasons = [], caps = 0, evid = 0, hardReal = [];
    var flags = rep.flags || {};

    Object.keys(flags).forEach(function (k) {
      var hits = flags[k], n = hits.length;
      if (!n) return;
      var at = { own: 0, lib: 0, orphan: 0 };
      hits.forEach(function (h) { at[where(rep, h.at)]++; });
      var real = at.own + at.orphan;
      caps += (WEIGHT[k] == null ? 8 : WEIGHT[k]) * (real ? 1 : 0.3);
      var whereText = at.orphan ? "из них " + at.orphan + " в чужом пакете"
        : at.own ? "в коде самого плагина (" + at.own + pln(at.own) + ")"
        : "только в чужих библиотеках";
      reasons.push(title(k) + ": " + n + pln(n) + ", " + whereText + " — " +
        ((RISK.filter(function (x) { return x.key === k; })[0] || {}).why || ""));
      if (real && HARD.indexOf(k) >= 0) hardReal.push(k);
    });
    caps = Math.min(CAP, Math.round(caps));

    var tags = {};
    uniq2(rep).forEach(function (x) { if (DELIVERY[x.tag]) tags[x.tag] = Math.max(tags[x.tag] || 0, DELIVERY[x.tag]); });
    var iocNames = Object.keys(tags);
    if (iocNames.length) {
      var sum = 0;
      iocNames.forEach(function (t) { sum += Math.min(tags[t], t === "backdoor-marker" ? 80 : 45); });
      evid += Math.min(120, sum);
      reasons.push("адреса и метки извне: " + iocNames.join(", ") + " — " +
        (uniq2(rep).filter(function (x) { return tags[x.tag]; })[0] || {}).why);
    }
    var delivery = iocNames.filter(function (t) { return STRONG.indexOf(t) >= 0; });

    if (delivery.length && hardReal.length) {
      evid += 40;
      reasons.push("цепочка: адрес извне (" + delivery[0] + ") + " + hardReal.map(title).join(" + ") + " в коде самого плагина");
    } else if (delivery.length) {
      var libHard = Object.keys(flags).filter(function (k) { return HARD.indexOf(k) >= 0; });
      if (libHard.length) { evid += 12; reasons.push("адрес извне есть, но запуск файлов — только внутри библиотек: похоже на чужой код, но это не доказательство"); }
      else if (flags.fs) { evid += 15; reasons.push("адрес извне + запись файлов: похоже на скачивание полезной нагрузки"); }
    }

    var orph = rep.orphans || [];
    if (orph.length && orph.length <= 40) {
      evid += Math.min(35, 20 + orph.length);
      reasons.push("классы в чужом пакете " + uniq(orph.map(function (o) { return o.pkg; })).slice(0, 3).join(", ") +
        " (" + orph.length + pln(orph.length) + ", вне основного пространства " + (rep.own || "?") + ") — так выглядят вшитые в чужой jar классы");
    }

    if ((rep.b64 || []).length) {
      evid += 40;
      reasons.push("base64-строка распаковывается в ссылку: " + rep.b64.length + pln(rep.b64.length) + " — так прячут адрес дроппера от глаз");
    }
    (rep.boot || []).forEach(function (b) { evid += b.level === "medium" ? 10 : 4; reasons.push(b.what + " — " + b.why); });
    (rep.nested || []).forEach(function (n) {
      var inner = n.verdict ? n.verdict : { score: 0, evid: 0 };
      if (inner.evid >= 40) {
        evid += Math.min(30, Math.round(inner.evid / 2));
        reasons.push("вложенный " + n.at + " сам по себе содержит цепочку (баллов " + inner.score + ", " + n.sha256.slice(0, 12) + "…)");
      }
    });
    var blobs = (rep.natives || []).filter(function (x) { return x.blob; });
    if (blobs.length) {
      reasons.push("нативные файлы внутри jar: " + blobs.length + pln(blobs.length) + " — байткодом не проверяются, сверяй хэши с первоисточником");
    }
    if (rep.combo) reasons.push(rep.combo);
    if (!flags || !Object.keys(flags).length) reasons.push("зацепиться не за что: ни запуска процессов, ни сетевых клиентов, ни зашитых адресов. Это не гарантия чистоты — это «не вижу».");
    return level(caps + evid, reasons, { caps: caps, evid: evid });
  }

  function uniq2(rep) {
    return (rep.ioc || []).concat((rep.resources || {}).ioc || []);
  }
  function pln(n) { return n === 1 ? "" : n < 5 ? "а" : "ов"; }

  /* -------------------------------------------------------------- diff двух jar */

  /**
   * Структурное сравнение. Вход — два паспорта (или два массива байт: тогда паспорта считаем сами).
   * Отвечает на вопрос «чем именно этот jar отличается от официального», и именно так в
   * CloudStudio нашлись три лишних класса в TAB.
   */
  function diff(a, b, opts) {
    opts = opts || {};
    var repA = a.sha256 ? a : passport(a, "A"), repB = b.sha256 ? b : passport(b, "B");
    var mapA = indexBy(repA.byClass), mapB = indexBy(repB.byClass);
    var added = [], removed = [], changed = [];
    Object.keys(mapB).forEach(function (k) { if (!mapA[k]) added.push({ at: k, size: mapB[k].size, keys: mapB[k].keys, refs: mapB[k].refs, urls: mapB[k].urls, ioc: mapB[k].ioc }); });
    Object.keys(mapA).forEach(function (k) { if (!mapB[k]) removed.push({ at: k, size: mapA[k].size, keys: mapA[k].keys }); });
    Object.keys(mapB).forEach(function (k) {
      var x = mapA[k], y = mapB[k];
      if (!x) return;
      if (x.fingerprint === y.fingerprint && x.size === y.size) return;
      var ma = diffLists(x.methods, y.methods), fa = diffLists(x.fields, y.fields), sa = diffLists(x.strings, y.strings);
      var ka = diffLists(x.keys || [], y.keys || []);
      changed.push({
        at: k, sizeA: x.size, sizeB: y.size, delta: y.size - x.size, same: !ma.added.length && !ma.removed.length && !sa.added.length,
        methods: ma, fields: fa, strings: sa, keys: ka,
        urlsA: x.urls, urlsB: y.urls, iocA: x.ioc, iocB: y.ioc,
      });
    });
    var nestedA = indexByKey(repA.nested), nestedB = indexByKey(repB.nested);
    var nested = Object.keys(nestedB).concat(Object.keys(nestedA).filter(function (k) { return !nestedB[k]; })).map(function (k) {
      var x = nestedA[k], y = nestedB[k];
      if (x && y) return { at: k, status: x.sha256 === y.sha256 ? "same" : "hash", sizeA: x.size, sizeB: y.size, shaA: x.sha256, shaB: y.sha256 };
      return { at: k, status: y ? "added" : "removed", size: (y || x).size, sha: (y || x).sha256 };
    }).filter(function (n) { return n.status !== "same"; });

    var flagsA = Object.keys(repA.flags).sort(), flagsB = Object.keys(repB.flags).sort();
    var newFlags = diffLists(flagsA, flagsB).added;
    var summary = [];
    summary.push(pl2(added.length, "класс только во втором", "класса только во втором", "классов только во втором") + ", " + pl2(removed.length, "класс только в первом", "класса только в первом", "классов только в первом"));
    if (changed.length) summary.push(pl2(changed.length, "класс изменён", "класса изменено", "классов изменено") + " — детали ниже");
    if (newFlags.length) summary.push("новые виды опасностей: " + newFlags.join(", "));
    var hiB = repB.ioc.filter(function (x) { return x.level === "high"; }).length, hiA = repA.ioc.filter(function (x) { return x.level === "high"; }).length;
    if (hiB > hiA) summary.push("во втором появилось IOC высокого уровня на " + (hiB - hiA) + " больше");
    if (repA.sha256 === repB.sha256) summary = ["файлы побайтово одинаковые — сравнивать нечего"];
    return {
      a: { name: repA.name, size: repA.size, sha256: repA.sha256, classes: repA.classes },
      b: { name: repB.name, size: repB.size, sha256: repB.sha256, classes: repB.classes },
      verdictA: repA.verdict.level, verdictB: repB.verdict.level, scoreA: repA.verdict.score, scoreB: repB.verdict.score,
      added: added, removed: removed, changed: changed, nested: nested, newFlags: newFlags,
      summary: summary, identicalBytes: repA.sha256 === repB.sha256,
    };
  }

  function indexBy(list) { var o = Object.create(null); list.forEach(function (x) { o[x.at] = x; }); return o; }
  function indexByKey(list) { var o = Object.create(null); list.forEach(function (x) { o[x.at] = x; }); return o; }
  function diffLists(a, b) {
    var sa = Object.create(null), sb = Object.create(null);
    (a || []).forEach(function (x) { sa[x] = 1; }); (b || []).forEach(function (x) { sb[x] = 1; });
    return {
      added: Object.keys(sb).filter(function (k) { return !sa[k]; }).sort(),
      removed: Object.keys(sa).filter(function (k) { return !sb[k]; }).sort(),
    };
  }
  function pl2(n, one, few, many) { return n + " " + (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many); }

  /* ------------------------------------------------------------------- поиск */

  /**
   * Индекс для глобального поиска: классы, методы, поля, строки пула, имена записей,
   * текст ресурсов, вложенные jar. Каждая запись знает, КУДА вести (at — путь в архиве).
   */
  function index(rep, opts) {
    opts = opts || {};
    var rows = [];
    function push(kind, text, at, extra) {
      if (text == null) return;
      rows.push({ kind: kind, text: String(text), at: at, jar: rep.name, extra: extra || "" });
    }
    push("jar", rep.name, "");
    if (rep.plugin) Object.keys(rep.plugin).forEach(function (k) { push("manifest", k + ": " + String(rep.plugin[k] && rep.plugin[k].toString ? rep.plugin[k].toString() : rep.plugin[k]), "", k); });
    (rep.nested || []).forEach(function (n) {
      push("jar:nested", n.at + " · sha256 " + n.sha256.slice(0, 16), n.at, "классов " + (n.classes || 0));
      if (n.flags && opts.deepNested !== false) Object.keys(n.flags).forEach(function (k) { n.flags[k].forEach(function (h) { push("risk", h.how, n.at + "!" + h.at, k); }); });
    });
    (rep.byClass || []).forEach(function (c) {
      push("class", c.at.replace(/\.class$/i, "").replace(/\//g, "."), c.at, "класс");
      (c.methods || []).forEach(function (m) { push("method", m, c.at, "метод"); });
      (c.fields || []).forEach(function (m) { push("field", m, c.at, "поле"); });
      (c.strings || []).forEach(function (s) { if (s.length > 3 && s.length < 400) push("string", s, c.at, "строка"); });
      (c.refs || []).forEach(function (s) { push("risk", s, c.at, "ссылка"); });
      (c.urls || []).forEach(function (u) { push("url", u, c.at, "ссылка"); });
    });
    (rep.urls || []).forEach(function (u) { push("url", u.url, u.at, "url"); });
    (rep.ioc || []).forEach(function (x) { push("ioc", x.tag + " " + x.hit, x.at, x.level); });
    ((rep.resources || {}).urls || []).forEach(function (u) { push("url", u.url, u.at, "ресурс"); });
    ((rep.resources || {}).ioc || []).forEach(function (x) { push("ioc", x.tag + " " + x.hit, x.at, x.level); });
    (rep.boot || []).forEach(function (b) { push("boot", b.what + " — " + b.why, "", b.level); });
    return rows;
  }

  function search(rows, q, limit) {
    q = String(q || "");
    if (q.length < 2) return { query: q, need: "2 символа", rows: [], total: 0 };
    var re = null, rx = "";
    if (q[0] === "/" && q.length > 2 && /\/[a-z]*$/.test(q)) { rx = q.replace(/^\/|\/[a-z]*$/g, ""); var fl = q.slice(q.lastIndexOf("/") + 1); try { re = new RegExp(rx, "gi" + fl.replace(/[^gimsuy]/g, "")); re = new RegExp(rx, Array.from(new Set(re.flags.split(""))).join("")); } catch (e) { re = null; } }
    var low = q.toLowerCase(), out = [], total = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var ok = re ? re.test(r.text) || re.test(r.at) : (r.text.toLowerCase().indexOf(low) >= 0 || r.at.toLowerCase().indexOf(low) >= 0);
      if (!ok) continue;
      total++;
      if (out.length < (limit || 300)) {
        var pos = re ? (r.text.search(re) < 0 ? 0 : r.text.search(re)) : r.text.toLowerCase().indexOf(low);
        out.push({ kind: r.kind, at: r.at, jar: r.jar, text: r.text, extra: r.extra, mark: r.text.substr(Math.max(0, pos - 20), Math.min(120, r.text.length)) });
      }
    }
    return { query: q, rows: out, total: total, regexp: !!re };
  }

  /* --------------------------------------------------------------- отчёт md */

  function mdEsc(s) { return String(s == null ? "" : s).replace(/\|/g, "\\|").replace(/\r?\n/g, " "); }

  function toMarkdown(rep) {
    var L = [];
    var head = rep.verdict.level === "bad" ? "ОПАСНО" : rep.verdict.level === "watch" ? "ЕСТЬ ВОПРОСЫ" : "ЦЕПОЧЕК НЕ НАЙДЕНО";
    L.push("# Паспорт плагина " + rep.name);
    L.push("");
    L.push("**Вывод:** " + head + " · баллов " + rep.verdict.score + " · классов " + rep.classes + " · записей " + rep.entries + " · вложенных jar " + rep.nested.length);
    L.push("");
    L.push("Разбор статический: читались пулы констант всех классов, манифесты, ресурсы и вложенные архивы. " +
      "Ничего не запускалось. Баллы — это не «вирусность», а сумма цепляющихся признаков.");
    L.push("");
    L.push("- sha256: `" + rep.sha256 + "`");
    L.push("- размер: " + rep.size.toLocaleString("ru-RU") + " Б");
    if (rep.plugin) L.push("- plugin.yml: " + mdEsc(rep.plugin.name) + " " + mdEsc(rep.plugin.version) + ", main = `" + mdEsc(rep.plugin.main) + "`, api-version = " + mdEsc(rep.plugin["api-version"] || "—"));
    if (rep.velocity) L.push("- velocity-plugin.json: " + mdEsc(rep.velocity.name) + " " + mdEsc(rep.velocity.version));
    if (rep.manifest && rep.manifest["Main-Class"]) L.push("- Main-Class: `" + mdEsc(rep.manifest["Main-Class"]) + "`");
    if (rep.signed) L.push("- подпись: " + rep.signed.blocks.length + " блок(ов) " + rep.signed.blocks.slice(0, 3).map(function (b) { return "`" + mdEsc(b) + "`"; }).join(" "));
    L.push("- классов с нативными методами: " + rep.natives.filter(function (x) { return x.list; }).length + ", dll/so внутри: " + rep.natives.filter(function (x) { return x.blob; }).length);
    L.push("");
    L.push("## Почему такой вывод");
    L.push("");
    rep.verdict.reasons.forEach(function (r) { L.push("- " + r); });
    L.push("");
    L.push("## Виды опасностей");
    L.push("");
    L.push("| вид | где | что найдено |");
    L.push("| --- | --- | --- |");
    RISK.forEach(function (g) {
      var n = (rep.flags[g.key] || []);
      if (!n.length) return;
      n.slice(0, 30).forEach(function (x, i) {
        L.push("| " + (i ? "" : g.title) + " | `" + mdEsc(x.at) + "` | " + mdEsc(x.how) + " |");
      });
      if (n.length > 30) L.push("| | | … ещё " + (n.length - 30) + " |");
    });
    if (!L.filter(function (x) { return x.indexOf("| `") >= 0; }).length) L.push("| нет | — | ни одного цепляющегося вызова |");
    L.push("");
    var urls = uniq([].concat(rep.urls.map(function (x) { return x.url; }), rep.resources.urls.map(function (x) { return x.url; })));
    if (urls.length) {
      L.push("## Ссылки");
      L.push("");
      urls.slice(0, 120).forEach(function (u) { L.push("- " + u); });
      L.push("");
    }
    if (rep.b64.length) {
      L.push("## base64, который распаковывается в адрес");
      L.push("");
      rep.b64.slice(0, 20).forEach(function (x) { L.push("- `" + mdEsc(x.b64) + "…` → " + x.decoded + " (в `" + mdEsc(x.at) + "`)"); });
      L.push("");
    }
    if (rep.ioc.length || rep.resources.ioc.length) {
      L.push("## IOC");
      L.push("");
      L.push("| уровень | тег | где | фрагмент |");
      L.push("| --- | --- | --- | --- |");
      rep.ioc.concat(rep.resources.ioc).slice(0, 80).forEach(function (x) { L.push("| " + x.level + " | " + x.tag + " | `" + mdEsc(x.at) + "` | " + mdEsc(x.hit) + " |"); });
      L.push("");
    }
    if (rep.boot.length) {
      L.push("## Что он делает сам при запуске");
      L.push("");
      rep.boot.forEach(function (b) { L.push("- " + mdEsc(b.what) + " — " + b.why); });
      L.push("");
    }
    if (rep.nested.length) {
      L.push("## Вложенные jar");
      L.push("");
      L.push("| путь | размер | sha256 | классов | признаки |");
      L.push("| --- | --- | --- | --- | --- |");
      rep.nested.slice(0, 400).forEach(function (n) {
        L.push("| `" + mdEsc(n.at) + "` | " + (n.size || 0).toLocaleString("ru-RU") + " | `" + String(n.sha256 || "").slice(0, 20) + "…` | " + (n.classes == null ? "—" : n.classes) + " | " + mdEsc((n.keys || []).join(", ")) + " |");
      });
      if (rep.nested.length > 400) L.push("| | | | | … ещё " + (rep.nested.length - 400) + " |");
      L.push("");
    }
    L.push("## Чего я не вижу");
    L.push("");
    L.push("- выполняется ли найденный код или это мёртвая ветка (нужен живой запуск в изоляции);");
    L.push("- что внутри нативных dll — по байткоду не читается, только сверка хэша с первоисточником;");
    L.push("- обфускация: если строки упакованы динамическим base64 или XOR, ссылку здесь не видно;");
    L.push("- нет ли у файла официальной сборки с другим хэшем — сверка хэша делается отдельно и вручную.");
    if (rep.errors.length) {
      L.push("");
      L.push("## Ошибки разбора");
      L.push("");
      rep.errors.slice(0, 40).forEach(function (e) { L.push("- " + mdEsc(e)); });
    }
    L.push("");
    return L.join("\n");
  }

  function diffMarkdown(d) {
    var L = [];
    L.push("# Сравнение jar");
    L.push("");
    L.push("| | A | B |");
    L.push("| --- | --- | --- |");
    L.push("| файл | `" + mdEsc(d.a.name) + "` | `" + mdEsc(d.b.name) + "` |");
    L.push("| размер | " + d.a.size.toLocaleString("ru-RU") + " | " + d.b.size.toLocaleString("ru-RU") + " |");
    L.push("| sha256 | `" + d.a.sha256.slice(0, 32) + "…` | `" + d.b.sha256.slice(0, 32) + "…` |");
    L.push("| классов | " + d.a.classes + " | " + d.b.classes + " |");
    L.push("| вердикт | " + d.verdictA + " (" + d.scoreA + ") | " + d.verdictB + " (" + d.scoreB + ") |");
    L.push("");
    d.summary.forEach(function (s) { L.push("- " + s); });
    L.push("");
    if (d.added.length) {
      L.push("## Только в B (" + d.added.length + ")");
      L.push("");
      L.push("| класс | размер | признаки |");
      L.push("| --- | --- | --- |");
      d.added.slice(0, 300).forEach(function (x) { L.push("| `" + mdEsc(x.at) + "` | " + x.size + " | " + mdEsc((x.keys || []).join(", ")) + " |"); });
      L.push("");
    }
    if (d.removed.length) {
      L.push("## Только в A (" + d.removed.length + ")");
      L.push("");
      d.removed.slice(0, 300).forEach(function (x) { L.push("- `" + mdEsc(x.at) + "`"); });
      L.push("");
    }
    if (d.changed.length) {
      L.push("## Изменены (" + d.changed.length + ")");
      L.push("");
      d.changed.slice(0, 200).forEach(function (c) {
        L.push("### `" + mdEsc(c.at) + "` · " + c.sizeA + " → " + c.sizeB + " Б (" + (c.delta > 0 ? "+" : "") + c.delta + ")");
        if (c.methods.added.length) L.push("- методов стало больше: " + c.methods.added.map(function (x) { return "`" + mdEsc(x) + "`"; }).join(" "));
        if (c.methods.removed.length) L.push("- методов пропало: " + c.methods.removed.map(function (x) { return "`" + mdEsc(x) + "`"; }).join(" "));
        if (c.fields.added.length || c.fields.removed.length) L.push("- поля: +" + c.fields.added.length + " −" + c.fields.removed.length);
        if (c.strings.added.length) L.push("- новых строк: " + c.strings.added.slice(0, 12).map(function (x) { return "«" + mdEsc(x.slice(0, 90)) + "»"; }).join(", ") + (c.strings.added.length > 12 ? " …" : ""));
        if (c.strings.removed.length) L.push("- пропало строк: " + c.strings.removed.length);
        if (c.keys.added.length) L.push("- **новые виды опасностей: " + c.keys.added.join(", ") + "**");
        L.push("");
      });
    }
    if (d.nested.length) {
      L.push("## Вложенные jar (различия)");
      L.push("");
      L.push("| путь | статус | детали |");
      L.push("| --- | --- | --- |");
      d.nested.slice(0, 300).forEach(function (n) {
        L.push("| `" + mdEsc(n.at) + "` | " + n.status + " | " + (n.status === "hash" ? mdEsc(n.shaA.slice(0, 12)) + "… → " + mdEsc(n.shaB.slice(0, 12)) + "…" : (n.size || 0) + " Б") + " |");
      });
      L.push("");
    }
    return L.join("\n");
  }

  return {
    sha256: sha256, fnv: fnv, b64Peek: b64Peek, urlsOf: urlsOf, iocOf: iocOf,
    passport: passport, analyzeClass: analyzeClass, diff: diff, index: index, search: search,
    toMarkdown: toMarkdown, diffMarkdown: diffMarkdown,
    where: where, isShaded: isShaded, ownRoot: ownRoot, verdict: verdict,
    RISK: RISK, IOC: IOC, WEIGHT: WEIGHT, URLRE: URLRE.source,
    version: "0.2.1-revReady",
  };
});
