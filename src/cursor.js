/*
 * Ruin DE — свой курсор: вся математика картинки, которую обязан проверять тест.
 *
 * В окне курсор рисуется canvas'ом (applyCursor в src/app.js). «Свой» курсор — та же
 * дорога, только вместо готового пути на холст кладётся то, что принёс человек. Между
 * «работает» и «бесит» здесь четыре числа: размер холста, остриё и два потолка.
 * Глазом их не проверить: курсор выглядит живым и с остриём не в том углу, и с
 * картинкой в 500 КБ, которая раздувает настройки. Поэтому расчёт вынесен сюда, а в
 * окне остались только DOM-вызовы (test/cursor.test.cjs).
 *
 * Потолки зачем: настройки хранятся одной JSON-строкой — в exe это %LOCALAPPDATA%\RuinDE\
 * settings.json, в браузере localStorage. Картинка 32×32 — около 1 КБ base64; скриншот,
 * притащенный «как курсор», — сотни КБ, читаемые при каждом запуске. Плюс браузер
 * рисует курсоры больше ~128 px неважно, а остриё всё равно должно попадать в пиксель.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinCursor = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Сторона холста под оригинал: меньше — теряется деталь, больше — нет смысла.
  var MAXD = 96;
  var MIND = 8;
  // Итог под ползунок размера: 24 px × 2.4 = 58, потолок на всякий случай.
  var MAX_OUT = 128;
  // data URL: 150 000 символов ≈ 110 КБ картинки — больше в настройки не пускаем.
  var MAX_LEN = 150000;
  // Исходный файл до декодирования: 2 МБ хватает на 96×96 с запасом, а 40-мегабайтное
  // фото выбирать из проводника бессмысленно.
  var MAX_BYTES = 2 * 1024 * 1024;
  // .cur и .ico — это тоже картинка для браузера; своё остриё из них не читается,
  // поэтому человек ставит его сам (об этом подсказка в окне).
  var ACCEPT = /\.(png|gif|bmp|webp|jpe?g|ico|cur)$/i;

  function accepts(name) {
    return ACCEPT.test(String(name || ""));
  }

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  // Размер холста под оригинал: длинная сторона не больше cap, вторая — пропорционально.
  // Дробные пиксели округляются, потому что canvas.width принимает только целые.
  function fit(w, h, cap) {
    w = Math.round(Number(w) || 0);
    h = Math.round(Number(h) || 0);
    if (w < 1 || h < 1) return null;
    cap = Math.round(Number(cap) || MAXD);
    var k = Math.min(1, cap / Math.max(w, h));
    var ow = clamp(Math.max(1, Math.round(w * k)), MIND, MAXD);
    var oh = clamp(Math.max(1, Math.round(h * k)), MIND, MAXD);
    return { w: ow, h: oh, k: ow / w };
  }

  // Ползунок «Размер» живёт в процентах 80…240; окно режет его так же, как для готовых форм.
  function scale(pct) {
    var v = Number(pct);
    if (!isFinite(v) || v <= 0) return 1;
    return clamp(v / 100, .8, 2.4);
  }

  // Что реально нарисовать при текущем ползунке: базовый размер fit() умножается на scale.
  function target(w, h, pct) {
    var f = fit(w, h);
    if (!f) return null;
    var k = scale(pct);
    return {
      w: clamp(Math.max(1, Math.round(f.w * k)), MIND, MAX_OUT),
      h: clamp(Math.max(1, Math.round(f.h * k)), MIND, MAX_OUT),
      k: k,
    };
  }

  // Остриё храним долями (0…1), а не пикселями: картинка перерисовывается под ползунок,
  // и в центре она обязана остаться в центре, а не уехать к левому краю.
  function clampFrac(v) {
    var n = Number(v);
    return isFinite(n) ? clamp(n, 0, 1) : 0;
  }
  function hotspot(fx, fy, w, h) {
    w = Math.round(Number(w) || 0);
    h = Math.round(Number(h) || 0);
    if (w < 1 || h < 1) return null;
    return {
      x: clamp(Math.round(clampFrac(fx) * w), 0, w - 1),
      y: clamp(Math.round(clampFrac(fy) * h), 0, h - 1),
    };
  }

  // Девять точек привязки: человек тычет не в пиксели, а в «уголок» или «центр».
  var ANCHORS = [
    { id: "tl", name: "верх-лево", fx: 0, fy: 0, hint: "стрелка, указатель" },
    { id: "tc", name: "верх-центр", fx: .5, fy: 0, hint: "узкая стрелка вверх" },
    { id: "tr", name: "верх-право", fx: 1, fy: 0, hint: "" },
    { id: "cl", name: "лево-центр", fx: 0, fy: .5, hint: "" },
    { id: "cc", name: "центр", fx: .5, fy: .5, hint: "кольцо, точка, прицел" },
    { id: "cr", name: "право-центр", fx: 1, fy: .5, hint: "" },
    { id: "bl", name: "низ-лево", fx: 0, fy: 1, hint: "" },
    { id: "bc", name: "низ-центр", fx: .5, fy: 1, hint: "" },
    { id: "br", name: "низ-право", fx: 1, fy: 1, hint: "рука, курсор «изменить размер»" },
  ];
  function anchor(id) {
    for (var i = 0; i < ANCHORS.length; i++) if (ANCHORS[i].id === id) return ANCHORS[i];
    return ANCHORS[0];
  }
  // По сохранённым долям найти ближайший пресет — чтобы подпись в окне не врала.
  function anchorNear(fx, fy) {
    var bx = clampFrac(fx), by = clampFrac(fy), best = ANCHORS[0], bd = 1e9;
    for (var i = 0; i < ANCHORS.length; i++) {
      var d = Math.pow(ANCHORS[i].fx - bx, 2) + Math.pow(ANCHORS[i].fy - by, 2);
      if (d < bd) { bd = d; best = ANCHORS[i]; }
    }
    return best;
  }

  // Значение CSS-переменной: «url(...) x y, запасная». Запасная обязательна — если картинка
  // не заведётся, окно не должно остаться вообще без курсора.
  function css(url, x, y, fb) {
    return "url(" + url + ") " + x + " " + y + ", " + (fb || "auto");
  }

  // null — можно сохранять, строка — почему нельзя. Отдельно про форму и про размер,
  // иначе человек с 300-килобайтной PNG слышит бессмысленное «не картинка».
  function check(dataUrl) {
    var s = String(dataUrl || "");
    if (!s) return "пусто";
    if (s.indexOf("data:image/") !== 0) return "не картинка";
    if (s.length > MAX_LEN) return "слишком большая — возьмите картинку до " + MAXD + "×" + MAXD + " px";
    return null;
  }

  return {
    accepts: accepts, fit: fit, scale: scale, target: target,
    hotspot: hotspot, clampFrac: clampFrac, anchor: anchor, anchorNear: anchorNear,
    css: css, check: check,
    ANCHORS: ANCHORS, MAXD: MAXD, MIND: MIND, MAX_OUT: MAX_OUT,
    MAX_LEN: MAX_LEN, MAX_BYTES: MAX_BYTES,
    version: "0.2.1-revReady",
  };
});
