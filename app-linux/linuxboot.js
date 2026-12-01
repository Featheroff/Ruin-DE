/*
 * Ruin DE для Linux — бутстрап моста, который оболочка вшивает в страницу.
 *
 * Протокол снят с Windows-оболочки (Bridge.BootJs в app/Program.cs, копия 27.11.2026) и
 * отличается одним: на Linux Photino даёт не window.chrome.webview, а
 * window.external.sendMessage(str) — в оболочку, window.external.receiveMessage(cb) —
 * обратно (это видно по строкам в Photino.Native.so). Наборы сообщений и методы api обязаны
 * совпадать — за этим следит test/linux-bridge.test.cjs.
 *
 * Чего здесь нет нарочно:
 *   clip — на Linux запись в буфер отдаёт сам WebKit (окно включает
 *   SetJavascriptClipboardAccessEnabled). Делать видимость, что положил нативная часть,
 *   и получить «скопировано» без копирования, мы не имеем права.
 *   loadBytes приходит ВХОДЯЩИМ сообщением {t:'loadBytes'}: произвольный JS выполнить
 *   нечем — у Photino нет аналога ExecuteScriptAsync, поэтому вместо вызова функции
 *   страницы мы присылаем байты, а страница сама их забирает, когда будет готова.
 *   Ответы на fs/proc/upd приходят тем же каналом и раскладываются по id в pending.
 */
(function () {
  try { window.__RUIN_BOOT = 1; } catch (e) {}

  var host = null;
  if (window.chrome && window.chrome.webview) host = window.chrome.webview;
  else if (window.external && window.external.sendMessage) {
    host = {
      postMessage: function (m) {
        // Photino принимает только строку: объект приходится сериализовать здесь.
        window.external.sendMessage(typeof m === 'string' ? m : JSON.stringify(m));
      }
    };
  }
  if (!host) { try { window.__RUIN_BOOT = 'no-host'; } catch (e) {} return; }

  function toB64(u8) {
    var CH = 0x8000, parts = [];
    for (var i = 0; i < u8.length; i += CH) {
      parts.push(String.fromCharCode.apply(null, u8.subarray(i, Math.min(u8.length, i + CH))));
    }
    return btoa(parts.join(''));
  }
  function bytes(data) {
    if (data instanceof Blob) return data.arrayBuffer().then(function (b) { return new Uint8Array(b); });
    if (data instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(data));
    if (data instanceof Uint8Array) return Promise.resolve(data);
    return Promise.resolve(new TextEncoder().encode(String(data)));
  }
  function send(m) { try { host.postMessage(m); return true; } catch (e) { return false; } }

  var pending = {}, seq = 0, watchers = [];
  function ask(t, payload, onLine, timeoutMs) {
    return new Promise(function (resolve, reject) {
      var id = 'q' + (++seq);
      payload.t = t; payload.id = id;
      var cb = payload.onId;
      delete payload.onId;
      pending[id] = { resolve: resolve, reject: reject, onLine: onLine };
      if (cb) { try { cb(id); } catch (e) {} }
      if (!send(payload)) { delete pending[id]; reject(new Error('оболочка не приняла сообщение')); return; }
      if (timeoutMs) setTimeout(function () {
        if (!pending[id]) return;
        delete pending[id];
        reject(new Error('оболочка не ответила на ' + t));
      }, timeoutMs);
    });
  }

  var api = {
    isHost: true,
    save: function (name, data, mime) {
      return bytes(data).then(function (u8) {
        send({ t: 'save', n: name, m: mime || '', b: toB64(u8) });
        return true;
      });
    },
    log: function (m) { try { send({ t: 'log', m: String(m) }); } catch (e) {} },
    state: function (json) { try { send({ t: 'state', j: String(json) }); } catch (e) {} },
    fs: function (op, args, timeoutMs) { return ask('fs', { op: op, a: args || {} }, null, timeoutMs === 0 ? 0 : (timeoutMs || 30000)); },
    pickFolder: function () { return ask('fs', { op: 'pickFolder', a: {} }, null, 0); },
    toolchain: function () { return ask('fs', { op: 'toolchain', a: {} }, null, 60000); },
    proc: function (opt, onLine) {
      return ask('proc', {
        onId: opt.onId,
        a: { file: opt.file, args: opt.args || [], root: opt.root || '', timeoutMs: opt.timeoutMs || 0 }
      }, onLine, opt.waitMs || 0);
    },
    kill: function (key) { return ask('proc', { op: 'kill', key: String(key) }, null, 10000); },
    update: function (op, args, timeoutMs) {
      var a = args || {};
      return ask('upd', { op: op, repo: String(a.repo || ''), a: a }, null, timeoutMs === 0 ? 0 : (timeoutMs || 45000));
    },
    open: function (url) { return send({ t: 'open', u: String(url) }); },
    on: function (fn) {
      watchers.push(fn);
      return function () { var i = watchers.indexOf(fn); if (i >= 0) watchers.splice(i, 1); };
    },
    onMessage: function (msg) {
      if (!msg) return;
      try {
        window.__RCV = (window.__RCV || 0) + 1;
        if (msg.t === 'proc') window.__RSTR = (window.__RSTR || 0) + 1;
      } catch (e) {}
      if (msg.t === 'reply' && msg.id && pending[msg.id]) {
        var p = pending[msg.id];
        delete pending[msg.id];
        p.resolve(msg);
        return;
      }
      if (msg.t === 'proc' && msg.id && pending[msg.id] && pending[msg.id].onLine) {
        try { pending[msg.id].onLine(msg); } catch (e) {}
        return;
      }
      if (msg.t === 'saved' && window.RUIN_ON_SAVE) window.RUIN_ON_SAVE(msg.path);
      for (var i = 0; i < watchers.length; i++) { try { watchers[i](msg); } catch (e) {} }
    },
    loadBytes: function (name, b64) {
      var bin = atob(b64), u8 = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
      if (window.RuinApp) window.RuinApp.loadBytes(name, u8);
    }
  };
  try { Object.defineProperty(window, 'RUIN', { value: api, enumerable: false }); } catch (e) { window.RUIN = api; }

  /* --------------------------------------------------------------- входящие сообщения */

  // RuinApp появляется только после скриптов страницы, а байты jar'а оболочка шлёт сразу.
  // Поэтому очередь: ждём движок, а не теряем файл.
  var pendingLoad = [];
  function pumpLoad() {
    while (pendingLoad.length && window.RuinApp && window.RuinApp.loadBytes) {
      var m = pendingLoad.shift();
      try { api.loadBytes(m.n, m.b); send({ t: 'loaded', n: m.n, ok: true }); }
      catch (e) { send({ t: 'loaded', n: m.n, ok: false, err: String(e) }); }
    }
    if (pendingLoad.length) setTimeout(pumpLoad, 120);
  }

  function deliver(raw) {
    var msg = raw;
    if (typeof raw === 'string') { try { msg = JSON.parse(raw); } catch (e) { return; } }
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'loadBytes') { pendingLoad.push(msg); pumpLoad(); return; }
    if (msg.t === 'selftest') { runSelfTest(msg); return; }
    api.onMessage(msg);
  }

  // Шим Photino (window.external.receiveMessage) вводится user-script'ом и обычно уже есть до
  // нашего кода, но гарантировать порядок в WebKit нельзя: без подписки страница глуха к ответам
  // оболочки. Поэтому подписываемся, как только канал появится, и честим себя, если не появился.
  var listening = false, listenTries = 0;
  function listen() {
    if (listening) return;
    if (window.external && window.external.receiveMessage) {
      try {
        window.external.receiveMessage(deliver);
        listening = true;
        window.__RUIN_LISTEN = true;
      } catch (e) { window.__RUIN_LISTEN = false; }
      return;
    }
    if (++listenTries < 200) { setTimeout(listen, 50); return; }
    window.__RUIN_LISTEN = false;
  }
  listen();

  // Ссылки (канал, документация) — в системный браузер. У Photino нет события навигации,
  // поэтому перехватываем клики сами: иначе t.me/feather_official уводил бы приложение со страницы.
  window.addEventListener("click", function (e) {
    try {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.getAttribute('href') || '';
      if (!/^(https?|mailto|tg):/i.test(href)) return;
      e.preventDefault();
      e.stopPropagation();
      api.open(href);
    } catch (err) {}
  }, true);

  // «Страница жива»: оболочка ждёт этого, чтобы отдать jar и, если надо, самопроверку.
  var announced = false;
  function announce() {
    if (announced) return;
    if (!window.RuinApp) { setTimeout(announce, 100); return; }
    announced = true;
    send({ t: 'ready', boot: window.__RUIN_BOOT, ru: typeof window.RUIN, ver: (window.RuinDE || {}).version || "" });
  }
  setTimeout(announce, 60);

  /* ------------------------------------------------------------------ самопроверка */

  function step(rep, name, ok, detail) {
    rep.steps.push({ name: name, ok: !!ok });
    if (!ok) rep.problems.push(name + ": " + (detail === undefined || detail === null ? "" : String(detail)));
  }
  function note(rep, name, value) { rep.notes.push({ name: name, value: value }); }

  async function runSelfTest(cmd) {
    var rep = { started: cmd.started || "", steps: [], problems: [], notes: [], env: window.RUIN_ENV || null };
    try {
      step(rep, "bootstrap", window.__RUIN_BOOT === 1, window.__RUIN_BOOT);
      step(rep, "мост window.RUIN", typeof window.RUIN === "object" && !!window.RUIN.isHost, typeof window.RUIN);
      step(rep, "window.RUIN_ENV", !!(window.RUIN_ENV && window.RUIN_ENV.app), JSON.stringify(window.RUIN_ENV || null));
      step(rep, "окно Photino (window.external)", !!(window.external && window.external.sendMessage), "нет window.external");
      step(rep, "подписка на сообщения оболочки", window.__RUIN_LISTEN === true, "нет window.external.receiveMessage — страница глуха к ответам");
      step(rep, "нет window.clip в Linux-мосту", !window.RUIN.clip, "clip объявлен — копирование нужно проверять нативной записью");

      var errs = (window.RUIN_ERRORS || []);
      step(rep, "консоль страницы без ошибок", errs.length === 0, errs.slice(0, 5).join(" / "));

      var info = window.RuinApp && window.RuinApp.info ? RuinApp.info() : null;
      step(rep, "движок отвечает", !!info, "RuinApp.info() пустой");
      if (info && cmd.jar) {
        step(rep, "jar разобран: " + cmd.jar, info.entries > 0 && info.classes > 0,
          "entries=" + info.entries + " classes=" + info.classes);
      } else note(rep, "jar", "не передан — разбор классов не проверялся");

      // Вкладка «Градиент»: тот же набор проверок, что у Windows-самопроверки.
      var g = RuinApp.shell("grad");
      step(rep, "оболочка градиента включилась", !!(g && g.grad && g.shell === "grad"), JSON.stringify(g));
      var r = RuinApp.gradient({ a: "#22aa66", b: "#ff66aa", text: "Feather Hub" });
      step(rep, "градиент посчитан", !!(r && r.ok), r && r.error);
      step(rep, "экран совпал с движком", !!(r && r.domSync), r && r.out && r.out.slice(0, 40));
      var want = 11 * 8 + 11;
      step(rep, "длина вывода 8 символов на знак", r && r.out && r.out.length === want, r && r.out && r.out.length + " вместо " + want);
      step(rep, "второй формат 14 символов на знак", r && r.alt && r.alt.length === 11 * 14, r && r.alt && r.alt.length);
      // rev9: MiniMessage — третий формат, его просят Paper-серверы. Он не второе поле, а
      // переключатель: тег показывает ТО ЖЕ поле вывода, что и строку кодов. Проверяем тег
      // целиком — порядок цветов, регистр и текст внутри. «Похоже на градиент» тут ничего не значит.
      step(rep, "MiniMessage-тег собран", r && r.mm === "<gradient:#22AA66:#FF66AA>Feather Hub</gradient>", r && r.mm);
      step(rep, "концы равны выбранным цветам", r && r.first === "#22aa66" && r.last === "#ff66aa", r && r.first + "→" + r.last);
      var dom = document.querySelector(".grad .gout");
      step(rep, "поле вывода в DOM", !!dom && dom.value === r.out, dom ? dom.value.slice(0, 40) : "нет .grad .gout");

      // Первый запуск: сохранённых настроек нет, поля обязаны быть заполнены дефолтами. До
      // фикса из PR #1 (OnixNine) пустой CFG.grad давал две пустые строки — «вкладка чистая,
      // градиент не работает». Заходим, сняв CFG.grad, и возвращаем то, что было.
      var was = (RuinApp.settings().cfg || {}).grad;
      RuinApp.setOption("grad", null);
      var fr = RuinApp.gradient(null);
      var fvals = [].map.call(document.querySelectorAll(".grad .hexin"), function (i) { return i.value; }).join(",");
      RuinApp.setOption("grad", was);
      RuinApp.gradient(null);
      step(rep, "первый запуск: поля не пустые", fvals === "#54daf4,#545eb6" && fr.ok && fr.out.length === 11 * 8 + 11,
        fvals + " · " + (fr && fr.out ? fr.out.length : 0));

      step(rep, "переключатель формата в DOM", document.querySelectorAll(".grad .gfmtbtn").length === 2,
        document.querySelectorAll(".grad .gfmtbtn").length + " кнопок формата");

      var fm = RuinApp.gradient({ format: "mini" });
      step(rep, "MiniMessage включился", !!(fm && fm.format === "mini" && fm.out === fm.mm),
        JSON.stringify(fm && { format: fm.format, out: String(fm.out).slice(0, 44) }));
      step(rep, "поле вывода показало тег", !!dom && dom.value === fm.mm, dom ? dom.value.slice(0, 44) : "нет поля");
      step(rep, "посимвольная строка не пропала", fm && fm.hex && fm.hex.length === want,
        fm && fm.hex && fm.hex.length + " вместо " + want);
      var fb = document.querySelector(".grad .gfmtbtn[data-fmt=mini]");
      if (fb) fb.click();
      var fq = RuinApp.gradient(null);
      step(rep, "клик по переключателю меняет формат", !!(fb && fq.format === "mini" && fb.classList.contains("on")),
        JSON.stringify(fq && { format: fq.format }) + (fb ? "" : " · кнопки .gfmtbtn нет"));
      var ew = document.querySelector(".grad .gescape");
      step(rep, "галочка экранирования активна в MiniMessage", !!(ew && !ew.disabled && !ew.checked),
        ew ? "disabled=" + ew.disabled + " checked=" + ew.checked : "нет .grad .gescape");

      // Экранирование — то, за что PR #1 цеплялся сильнее всего: '<' в тексте закрыл бы тег.
      var es = RuinApp.gradient({ text: "a<b\\c" });
      step(rep, "MiniMessage экранирует < и \\", es && es.mm === "<gradient:#22AA66:#FF66AA>a\\<b\\\\c</gradient>",
        es && es.mm);
      if (ew) ew.click();
      var er = RuinApp.gradient(null);
      step(rep, "галочка «не экранировать» выключает его", !!(ew && er.escape === false &&
        er.mm === "<gradient:#22AA66:#FF66AA>a<b\\c</gradient>"), JSON.stringify(er && { escape: er.escape, mm: String(er.mm).slice(0, 44) }));

      var fh = RuinApp.gradient({ format: "hex", escape: true, text: "Feather Hub" });
      var eh = document.querySelector(".grad .gescape");
      step(rep, "в &#RRGGBB галочка не мешает", !!(fh.format === "hex" && eh && eh.disabled),
        JSON.stringify(fh && { format: fh.format }) + (eh ? " disabled=" + eh.disabled : " · нет галочки"));
      var c = RuinApp.gradient("copy");
      note(rep, "копирование", (c && c.proof) + " · copied=" + (c && c.copied));
      step(rep, "копирование не враньё", !!(c && (c.proof === "execCommand" || c.proof === "clipboard" || c.copied === false)),
        JSON.stringify(c && { proof: c.proof, copied: c.copied }));
      // Копирование в MiniMessage — отдельная дорога: человек жмёт кнопку, ожидая тег, а не
      // строку кодов. «скопировано то, что видно в поле» проверяем именно так.
      RuinApp.gradient({ format: "mini" });
      var wantMm = dom ? dom.value : "";
      var cm = RuinApp.gradient("copy");
      note(rep, "копирование MiniMessage", (cm && cm.proof) + " · copied=" + (cm && cm.copied));
      step(rep, "копирование MiniMessage не враньё", !!(cm && (cm.proof === "execCommand" || cm.proof === "clipboard" || cm.copied === false)),
        JSON.stringify(cm && { proof: cm.proof, copied: cm.copied }));
      step(rep, "в буфер ушёл тег, а не коды", !!(cm && cm.format === "mini" && cm.out === cm.mm && cm.out === wantMm &&
        cm.out === "<gradient:#22AA66:#FF66AA>Feather Hub</gradient>"),
        JSON.stringify(cm && { proof: cm.proof, copied: cm.copied, out: String(cm.out).slice(0, 44) }));
      RuinApp.gradient({ format: "hex" });
      var bad = RuinApp.gradient({ a: "не цвет" });
      step(rep, "битый цвет назван ошибкой", !!(bad && !bad.ok && bad.error), JSON.stringify(bad && { ok: bad.ok, error: bad.error }));
      step(rep, "при битом цвете поля вывода пусты", !!(bad && !bad.out && !bad.alt && !bad.mm), bad && bad.out + "|" + bad.alt + "|" + bad.mm);

      // rev8: несколько опорных цветов — проверяем кнопкой, и кнопка «Домой» прямо из вкладки.
      RuinApp.gradient({ stops: ["#54daf4", "#545eb6"], text: "Feather Hub" });
      var ga = document.querySelector(".grad .gadd");
      if (ga) { ga.click(); ga.click(); }
      var m = RuinApp.gradient(null);
      step(rep, "«Добавить Цвета» добавила два цвета", !!(ga && m && m.count === 4),
        JSON.stringify(m && { count: m.count, stops: m.stops }) + (ga ? "" : " · кнопки .gadd нет"));
      step(rep, "поля цвета пересобрались", document.querySelectorAll(".grad .hexin").length === 4,
        document.querySelectorAll(".grad .hexin").length + " полей при 4 цветах");
      step(rep, "длина вывода не зависит от числа цветов", !!(m && m.out.length === 11 * 8 + 11),
        m && m.out.length + " вместо " + (11 * 8 + 11));
      step(rep, "концы равны первому и последнему опорному", !!(m && m.first === "#54daf4" && m.last === "#f4a83d"),
        m && m.first + "→" + m.last);
      step(rep, "тег перечисляет все опорные цвета", !!(m && m.mm === "<gradient:#54DAF4:#545EB6:#F45D9E:#F4A83D>Feather Hub</gradient>"),
        m && String(m.mm).slice(0, 64));
      var gd = document.querySelector(".grad .gdel:not([hidden])");
      if (gd) gd.click();
      var m2 = RuinApp.gradient(null);
      step(rep, "крестик убрал цвет", !!(gd && m2 && m2.count === 3),
        (m2 && m2.count) + " · " + (gd ? "кнопка есть" : "кнопки .gdel нет"));
      step(rep, "крестик убрал цвет и из тега", !!(m2 && (String(m2.mm).match(/#[0-9a-fA-F]{6}/g) || []).length === 3),
        m2 && String(m2.mm).slice(0, 64));
      RuinApp.gradient({ stops: ["#54daf4", "#545eb6"] });
      var hb = document.getElementById("btnHome");
      if (hb) hb.click();
      var hs = RuinApp.shell();
      step(rep, "кнопка «Домой» из градиента ведёт на главную", !!(hs && hs.home && hs.shell === "de" && !hs.grad),
        JSON.stringify(hs) + (hb ? "" : " · кнопки btnHome нет"));
      RuinApp.goHome(false);
      RuinApp.shell("grad");
      var back = RuinApp.shell("de");
      step(rep, "возврат в декомпилятор", !!(back && back.shell === "de" && !back.grad), JSON.stringify(back));

      // Вёрстка. Именно на это жалуются Linux-пользователи («наезд кнопок»), и именно
      // её нельзя увидеть с Windows-машины: здесь другие шрифт и движок, поэтому
      // самопроверка печатает пиксели, а не ждёт скриншот.
      var L = RuinApp.layout();
      note(rep, "окно", L.vw + "×" + L.vh + " · dpr " + L.dpr + " · эталонная строка " + L.fontPx + "px · gap " + L.gap.px + "px (css: " + L.gap.css + ")");
      note(rep, "ряды (декомпилятор)", JSON.stringify(L.rows));
      step(rep, "движок понимает flex-gap", !!L.gap.ok, "gap " + L.gap.px + "px вместо 10px · css " + L.gap.css);
      step(rep, "в доке кнопки не наползают", !L.clash.length, L.clash.slice(0, 6).join(" / "));
      step(rep, "в доке ничего не вылезает за край ряда", !L.spill.length, L.spill.slice(0, 6).join(" / "));
      RuinApp.shell("grad");
      var Lg = RuinApp.layout();
      note(rep, "ряды (градиент)", JSON.stringify(Lg.rows));
      step(rep, "в градиенте кнопки не наползают", !Lg.clash.length, Lg.clash.slice(0, 6).join(" / "));
      step(rep, "в градиенте ничего не вылезает за край ряда", !Lg.spill.length, Lg.spill.slice(0, 6).join(" / "));
      RuinApp.shell("de");

      // Круг по нативной части: fs, toolchain, сохранение файла без диалога.
      if (cmd.root) {
        try {
          var l = await window.RUIN.fs("list", { root: cmd.root, path: "." });
          step(rep, "fs list по папке данных", !!(l && l.ok && l.entries), JSON.stringify(l && { ok: l.ok, err: l.err }));
        } catch (e) { step(rep, "fs list по папке данных", false, String(e)); }
        try {
          var w = await window.RUIN.fs("write", { root: cmd.root, path: "ruin-linux-fs.txt", text: "привет" });
          step(rep, "fs write", !!(w && w.ok), JSON.stringify(w && { ok: w.ok, err: w.err }));
          var rd = await window.RUIN.fs("read", { root: cmd.root, path: "ruin-linux-fs.txt" });
          step(rep, "fs read обратно", !!(rd && rd.ok && rd.text === "привет"), rd && rd.text);
        } catch (e) { step(rep, "fs write/read", false, String(e)); }
      } else note(rep, "fs", "папка не задана — файловый мост не проверялся");

      try {
        var tc = await window.RUIN.toolchain();
        note(rep, "mvn -v", (tc.mvn || "").split("\n")[0]);
        note(rep, "java -version", (tc.java || "").split("\n")[0]);
        step(rep, "toolchain ответил", !!(tc && tc.ok), JSON.stringify(tc && { ok: tc.ok, err: tc.err }));
      } catch (e) { step(rep, "toolchain", false, String(e)); }

      if (cmd.outDir) {
        var saved = "";
        var off = api.on(function (m) { if (m && m.t === "saved") saved = m.path || ""; });
        try {
          await api.save("ruin-linux-selftest.txt", "проверка записи");
          for (var w2 = 0; w2 < 40 && !saved; w2++) await new Promise(function (res) { setTimeout(res, 50); });
          step(rep, "save пишет файл без диалога", !!saved, saved || "оболочка не прислала t=saved");
        } catch (e) { step(rep, "save", false, String(e)); }
        finally { try { off(); } catch (e) {} }
      }

      try {
        var u = await window.RUIN.update("status", {});
        note(rep, "обновления", (u && u.state) + " · " + (u && u.error || ""));
        step(rep, "канал обновлений отвечает", !!(u && typeof u.state === "string"), JSON.stringify(u && { ok: u.ok, err: u.error }));
      } catch (e) { step(rep, "обновления", false, String(e)); }
    } catch (e) {
      rep.problems.push("самопроверка упала: " + (e && e.message ? e.message : String(e)));
    }
    rep.ok = rep.problems.length === 0;
    rep.finished = new Date().toISOString();
    send({ t: "selftest", report: rep });
  }
})();
