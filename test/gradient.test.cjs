// Градиент: два #RRGGBB и текст → строка кодов, как её делает rgb.birdflop.com.
//
// Главный тест здесь — длина вывода и концы градиента. Глазом в окне проверки нет: строка
// выглядит «красивой» и с потерянным пробелом, и с усреднённым первым знаком. Формат
// (`&#` + шесть hex-цифр перед каждым знаком, без ';' и без '&r') сверен со страницей
// 27.11.2026 — её же пример: &#54DAF4B&#54C8EBi&#54B7E2r&#54A5D9d&#5493D1f&#5481C8l&#5470BFo&#545EB6p

const test = require("node:test");
const assert = require("node:assert/strict");
const G = require("../src/gradient.js");

const isHex = (v) => /^#[0-9a-f]{6}$/.test(v);

test("разбор ввода: три формы hex, rgb() из поля цвета и мусор", () => {
  assert.equal(G.hex("#AABBCC"), "#aabbcc");
  assert.equal(G.hex("aabbcc"), "#aabbcc", "без решётки — то же самое");
  assert.equal(G.hex("#f49"), "#ff4499", "короткая форма разворачивается");
  assert.equal(G.hex("rgb(84, 218, 244)"), "#54daf4", "значение из input[type=color] и getComputedStyle");
  assert.equal(G.hex(" rgba(255,255,255,.5) "), "#ffffff");
  for (const bad of ["", "red", "#12", "#gggggg", "54,218,244", null, undefined, 42]) {
    assert.equal(G.hex(bad), null, "не цвет: " + JSON.stringify(bad));
  }
});

test("ступени: концы равны выбранным цветам, середина — среднее арифметическое", () => {
  const s = G.steps("#54daf4", "#545eb6", 8);
  assert.equal(s.length, 8);
  assert.equal(s[0], "#54daf4", "первый знак — ровно начальный цвет");
  assert.equal(s[7], "#545eb6", "последний — ровно конечный");
  assert.ok(isHex(s[3]) && isHex(s[4]), "промежуточные — валидный hex");
  // От чёрного к белому середина обязана быть серой, а не «почти серой».
  const gray = G.steps("#000000", "#ffffff", 3);
  assert.deepEqual(gray, ["#000000", "#808080", "#ffffff"]);
  for (const c of G.steps("#ff00aa", "#00ff11", 20)) assert.ok(isHex(c), c);
});

test("ступени на краях: один знак — начальный цвет, ноль знаков — пусто", () => {
  assert.deepEqual(G.steps("#54daf4", "#545eb6", 1), ["#54daf4"], "усреднять одну точку нельзя");
  assert.deepEqual(G.steps("#54daf4", "#545eb6", 0), []);
  assert.deepEqual(G.steps("#54daf4", "#545eb6", -3), [], "отрицательное число не превращается в список");
  assert.equal(G.steps("не цвет", "#545eb6", 2)[0], "#000000", "битый цвет не роняет вывод");
});

test("вывод: ровно восемь символов кода на знак плюс сам текст", () => {
  const r = G.build({ a: "#54daf4", b: "#545eb6", text: "Birdflop" });
  assert.equal(r.ok, true);
  assert.equal(r.units, 8);
  assert.equal(r.codes, 8, "по коду на каждый знак");
  assert.equal(r.out.length, 8 * 8 + 8);
  // Тот же текст и те же цвета, что на странице-оригинале, — ожидаем её же строку.
  assert.equal(
    r.out,
    "&#54DAF4B&#54C8EBi&#54B7E2r&#54A5D9d&#5493D1f&#5481C8l&#5470BFo&#545EB6p",
    "расхождение с оригиналом = другой формат, в Minecraft это мусор"
  );
});

test("пустой текст, один знак и пробелы не ломают вывод", () => {
  const empty = G.build({ text: "" });
  assert.equal(empty.ok, true, "пустое поле — не ошибка");
  assert.equal(empty.out, "");
  assert.equal(empty.units, 0);
  assert.equal(empty.first, null, "цветов нет, и врать про них нечем");

  const one = G.build({ a: "#ff0000", b: "#0000ff", text: "Я" });
  assert.equal(one.out, "&#FF0000Я", "один знак берёт начальный цвет");

  // Пробел обязан остаться знаком с своим кодом: без него слова склеиваются.
  const sp = G.build({ a: "#000000", b: "#ffffff", text: "a b" });
  assert.equal(sp.units, 3);
  assert.equal(sp.out, "&#000000a&#808080 &#FFFFFFb");
  assert.ok(sp.parts[1].ch === " ", "пробел — отдельная единица раскраски");
});

test("эмодзи и суррогатные пары раскрашиваются целиком", () => {
  const r = G.build({ a: "#ff0000", b: "#00ff00", text: "a😀b" });
  assert.equal(r.units, 3, "😀 — один знак, а не два");
  assert.equal(r.chars, 4, "в UTF-16 он занимает два кодовых блока — это учитываем в длине");
  assert.equal(r.out.length, 3 * 8 + 4);
  assert.equal(r.out, "&#FF0000a&#808000😀&#00FF00b");
  const lone = G.units(r.out).filter((c) => c.length === 1 && c.charCodeAt(0) >= 0xd800 && c.charCodeAt(0) <= 0xdfff);
  assert.deepEqual(lone, [], "половинок суррогатной пары в выводе нет");
});

test("регистр: по умолчанию заглавные, как на странице; lower:true — строчные", () => {
  const up = G.build({ a: "#54daf4", b: "#545eb6", text: "х", lower: false });
  assert.ok(up.out.indexOf("&#54DAF4") === 0, up.out);
  const lo = G.build({ a: "#54daf4", b: "#545eb6", text: "х", lower: true });
  assert.ok(lo.out.indexOf("&#54daf4") === 0, lo.out);
});

test("второй формат (&x&r&r&g&g&b&b) — те же цвета в другой раскладке", () => {
  assert.equal(G.code("#54daf4"), "&#54DAF4");
  assert.equal(G.bungee("#54daf4"), "&x&5&4&D&A&F&4");
  assert.equal(G.bungee("#54daf4", true), "&x&5&4&d&a&f&4");
  assert.equal(G.code("мусор"), "&#000000", "битый цвет не даёт undefined в конфиге");
  for (const c of ["#000000", "#ffffff", "#54daf4"]) {
    assert.equal(G.bungee(c).length, 14);
  }
});

test("битый цвет назван, а не подменён молча", () => {
  const r = G.build({ a: "не цвет", b: "#545eb6", text: "Feather" });
  assert.equal(r.ok, false);
  assert.match(r.error, /начальный цвет/);
  assert.equal(r.out, "", "пустой вывод лучше, чем половина правильная");
  assert.equal(r.codes, 0);
  const both = G.build({ a: "", b: "42" });
  assert.match(both.error, /начальный цвет, конечный цвет/);
});

test("дефолты вкладки: градиент виден сразу, ничего не печатая", () => {
  const r = G.build({});
  assert.equal(r.ok, true);
  assert.equal(r.a, G.DEFAULTS.a);
  assert.equal(r.first, G.DEFAULTS.a, "первый знак = начальный цвет дефолта");
  assert.equal(r.last, G.DEFAULTS.b);
  assert.ok(G.DEFAULTS.text.length, "в поле по умолчанию что-то есть — иначе экран пустой");
  assert.equal(r.mm, "<gradient:#54DAF4:#545EB6>Feather Hub</gradient>", "дефолт собирается и в MiniMessage");
  assert.ok(isHex(G.DEFAULTS.a) && isHex(G.DEFAULTS.b), "дефолты — hex в шесть цифр, их принимает и поле цвета");
  assert.deepEqual([G.DEFAULTS.a, G.DEFAULTS.b], ["#54daf4", "#545eb6"], "те же цвета, что на странице-оригинале");
});

test("несколько опорных цветов: два = ровно steps(), а stop обязан попасть в знак", () => {
  for (const n of [0, 1, 2, 3, 8, 11, 20]) {
    assert.deepEqual(G.ramp(["#54daf4", "#545eb6"], n), G.steps("#54daf4", "#545eb6", n),
      "два цвета не должны вести себя иначе, чем раньше: n=" + n);
  }
  // Интерполяция по отрезкам: когда знаков на отрезок поровну, опорный цвет стоит ровно на своём
  // месте. Если это сломается, «цвет 2» на экране будет просто украшением.
  const three = G.ramp(["#00ff00", "#0000ff", "#ff0000"], 5);
  assert.deepEqual(three, ["#00ff00", "#008080", "#0000ff", "#800080", "#ff0000"]);
  const four = G.ramp(["#000000", "#555555", "#aaaaaa", "#ffffff"], 7);
  assert.equal(four[0], "#000000");
  assert.equal(four[2], "#555555", "каждый опорный должен быть виден в своём знаке");
  assert.equal(four[4], "#aaaaaa");
  assert.equal(four[6], "#ffffff");
  for (const c of four) assert.ok(isHex(c), c);
  assert.deepEqual(G.ramp(["#123456"], 4), ["#123456", "#123456", "#123456", "#123456"], "один опорный — без усреднения");
  assert.deepEqual(G.ramp(["не цвет", "#ffffff"], 2), ["#000000", "#ffffff"], "битый не роняет вывод");
});

test("build со stops: a/b читаются по-старому, count и stops — по-новому", () => {
  const r = G.build({ stops: ["#00ff00", "#0000ff", "#ff0000"], text: "ABCDE" });
  assert.equal(r.ok, true);
  assert.equal(r.count, 3);
  assert.equal(r.a, "#00ff00", "первый опорный = то же поле a");
  assert.equal(r.b, "#ff0000", "последний опорный = то же поле b");
  assert.equal(r.first, "#00ff00");
  assert.equal(r.last, "#ff0000");
  assert.equal(r.out.length, 5 * 8 + 5, "длина вывода не зависит от числа цветов");
  assert.equal(r.out, "&#00FF00A&#008080B&#0000FFC&#800080D&#FF0000E");
  // Тот же набор через {a,b} обязан давать ровно тот же вывод, иначе две кнопки расходятся.
  const two = G.build({ a: "#54daf4", b: "#545eb6", text: "Birdflop" });
  const same = G.build({ stops: ["#54daf4", "#545eb6"], text: "Birdflop" });
  assert.equal(same.out, two.out);
  assert.deepEqual(G.stopList({ a: "#111111", b: "#222222" }), ["#111111", "#222222"], "старая форма жива");
  assert.deepEqual(G.stopList({ stops: ["#111111"] }), ["#111111"], "один опорный не додумываем");
  assert.equal(G.stopList({ stops: [], a: "#abcdef" }).length, 2, "пустой stops = {a,b}, а не молчание");
});

test("битый опорный цвет назван по номеру, а не «начальный/конечный»", () => {
  const mid = G.build({ stops: ["#ffffff", "х", "#000000"], text: "abc" });
  assert.equal(mid.ok, false);
  assert.match(mid.error, /цвет 2/);
  assert.equal(mid.out, "", "пока цвет не выбран, строку в буфер давать нельзя");
  assert.equal(mid.codes, 0);
  const two = G.build({ a: "", b: "42" });
  assert.match(two.error, /начальный цвет, конечный цвет/, "при двух — прежние подписи полей");
  assert.equal(G.stopName(0, 3), "цвет 1");
  assert.equal(G.stopName(2, 3), "цвет 3");
});

test("цвет для «Добавить Цвета» не повторяет уже выбранные", () => {
  assert.equal(G.nextStop(["#54daf4", "#545eb6"]), "#f45d9e", "третий цвет должен быть сразу виден");
  assert.equal(G.nextStop(["#f45d9e"]), "#54daf4", "из списка берутся по порядку, а не по алфавиту");
  const all = G.PALETTE.slice(0, -1);
  assert.ok(isHex(G.nextStop(all)), "когда палитра кончилась — тоже валидный hex");
  assert.ok(G.PALETTE.every(isHex), "палитра — цвета, которые примет поле");
  assert.equal(G.PALETTE.length, G.MAXSTOPS, "палитра ровно на потолок числа цветов");
});

test("units() и build() считаются по одному тексту", () => {
  for (const t of ["Feather Hub", "Привет, мир!", "", "a😀b", "  ", "&cцвет?"]) {
    const r = G.build({ text: t });
    assert.deepEqual(r.parts.map((p) => p.ch).join(""), t, "знаки идут в том же порядке: " + JSON.stringify(t));
    assert.equal(r.units, G.units(t).length);
    assert.ok(r.colors.every(isHex) || !r.colors.length, t + ": все цвета валидны");
  }
});

/* ------------------------------------------------ MiniMessage (rev9) ---- */

test("MiniMessage: компактный градиент на все опорные цвета", () => {
  const two = G.build({ a: "#54daf4", b: "#545eb6", text: "Feather Hub" });
  assert.equal(two.mm, "<gradient:#54DAF4:#545EB6>Feather Hub</gradient>");
  assert.equal(
    G.build({ a: "#54daf4", b: "#545eb6", text: "Feather Hub", lower: true }).mm,
    "<gradient:#54daf4:#545eb6>Feather Hub</gradient>",
    "hex строчными переходит и в MiniMessage"
  );
  // Больше двух опорных — это просто больше аргументов тега, по одному на цвет.
  assert.equal(
    G.build({ stops: ["#00ff00", "#0000ff", "#ff0000"], text: "ABCDE" }).mm,
    "<gradient:#00FF00:#0000FF:#FF0000>ABCDE</gradient>"
  );
  // Эмодзи остаётся в тексте целиком: MiniMessage считает знаки сам.
  assert.equal(
    G.build({ a: "#ff0000", b: "#00ff00", text: "a😀b" }).mm,
    "<gradient:#FF0000:#00FF00>a😀b</gradient>"
  );
  // Старый посимвольный вывод никуда не исчез: им пользуются по умолчанию.
  assert.ok(two.out.startsWith("&#"), two.out);
  assert.equal(two.out.length, 11 * 8 + 11);
});

test("MiniMessage: '<' и обратный слэш экранируются, галочка это отключает", () => {
  const esc = G.build({ a: "#000000", b: "#ffffff", text: "a<b\\c" });
  assert.equal(esc.mm, "<gradient:#000000:#FFFFFF>a\\<b\\\\c</gradient>");
  const raw = G.build({ a: "#000000", b: "#ffffff", text: "a<b\\c", escape: false });
  assert.equal(raw.mm, "<gradient:#000000:#FFFFFF>a<b\\c</gradient>");
  // Закрывающий тег внутри текста не должен закрыть градиент раньше времени.
  assert.equal(
    G.build({ a: "#000000", b: "#ffffff", text: "</gradient>" }).mm,
    "<gradient:#000000:#FFFFFF>\\</gradient></gradient>"
  );
  assert.equal(G.mmEscape("a<b\\c"), "a\\<b\\\\c");
});

test("MiniMessage: пустой текст и битый цвет не дают пустого тега", () => {
  assert.equal(G.build({ text: "" }).mm, "", "пустой текст — пустая строка, а не <gradient>…</gradient>");
  assert.equal(G.build({ a: "не цвет", b: "#545eb6", text: "x" }).mm, "");
  assert.equal(G.mini(["#54daf4", "#545eb6"], "x"), "<gradient:#54DAF4:#545EB6>x</gradient>");
  assert.equal(G.mini(["мусор", "#545eb6"], "x"), "", "битый цвет не превращается в чёрный");
  assert.equal(G.mini([], "x"), "");
});
