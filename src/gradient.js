/*
 * Ruin DE — градиент для Minecraft: цвета и текст → строка кодов.
 *
 * Формат взял с rgb.birdflop.com (страница открыта и сверена 27.11.2026): перед КАЖДЫМ
 * знаком ставится `&#` + шесть hex-цифр, без точки с запятой и без '&r'. Их дефолт —
 * #54daf4 → #545eb6, цвета считаются linear-интерполяцией по каналам sRGB, регистр hex
 * по умолчанию заглавный (на странице есть переключатель lowercase). Вывод их примера:
 *   &#54DAF4B&#54C8EBi&#54B7E2r&#54A5D9d&#5493D1f&#5481C8l&#5470BFo&#545EB6p
 * Тот же формат читает Vanilla 1.16+ и Adventure; где `&#` не поддерживается, есть
 * второй вид — &x&r&r&g&g&b&b (bungee), он считается из тех же цветов.
 *
 * С rev8 опорных цветов может быть больше двух: {stops:["#..","#..","#.."]} — кусочно-линейная
 * интерполяция по отрезкам, и знак, попадающий точно на опорный цвет, остаётся этим цветом.
 * Форма {a,b} читается по-прежнему, это те же stops[0] и stops[last]: экран, selftest и
 * сохранённые настройки старых версий не должны был сломаться из-за новой кнопки.
 *
 * С rev9 у результата три вида: `&#RRGGBB` на знак (Vanilla/Adventure), `&x&…` (BungeeCord)
 * и MiniMessage `<gradient:#rrggbb:#rrggbb>текст</gradient>` — его просят плагины на Paper,
 * где коды на знак не нужны вовсе.
 *
 * Почему это отдельный UMD-файл, а не строки внутри src/app.js: длину вывода, равенство
 * концов выбранным цветам и то, что пробелы и эмодзи не теряются, обязан проверять тест
 * (test/gradient.test.cjs). Глазами в окне этого не видно — строка всё равно «красивая».
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinGradient = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  // Принимает "#abc", "abc", "#AABBCC", "rgb(13, 15, 20)" (его отдаёт getComputedStyle и
  // input[type=color]), приводит к "#rrggbb". Мусор — null: поле остаётся с прежним значением.
  function hex(v) {
    var raw = String(v == null ? "" : v).trim();
    var s = raw.toLowerCase().replace(/^#/, "");
    if (/^[0-9a-f]{3}$/.test(s)) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (/^[0-9a-f]{6}$/.test(s)) return "#" + s;
    var m = /rgba?\(\s*(\d{1,3})[,\s]+(\d{1,3})[,\s]+(\d{1,3})/.exec(raw);
    if (!m) return null;
    return "#" + [1, 2, 3].map(function (i) {
      return ("0" + Math.max(0, Math.min(255, +m[i])).toString(16)).slice(-2);
    }).join("");
  }

  function rgb(h) {
    var c = hex(h) || "#000000";
    return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)];
  }

  function toHex(a) {
    return "#" + a.map(function (v) {
      return ("0" + Math.max(0, Math.min(255, Math.round(v))).toString(16)).slice(-2);
    }).join("");
  }

  // Знаки текста как единицы раскраски. Array.from идёт по кодовым точкам, поэтому
  // эмодзи (суррогатная пара) остаётся одним знаком с одним цветом, а не двумя половинками.
  function units(text) {
    return Array.from(String(text == null ? "" : text));
  }

  // n цветов между a и b включительно. Один знак — цвет a: градиент из одной точки не может
  // «усредняться», иначе первая буква всегда была бы серединой.
  function steps(a, b, n) {
    return ramp([a, b], n);
  }

  // Список опорных цветов как его ввёл человек: {a,b} — старая форма вкладки, {stops:[...]} —
  // когда цветов больше двух. Нормализацией и названиями битых занимается build(), иначе ошибка
  // «не цвет: цвет 3» потерялась бы по дороге.
  function stopList(o) {
    if (o && Array.isArray(o.stops) && o.stops.length) return o.stops.slice();
    return [o && o.a != null ? o.a : DEFAULTS.a, o && o.b != null ? o.b : DEFAULTS.b];
  }

  // Кусочно-линейная интерполяция по списку опорных цветов. Два опорных дают ровно то же, что
  // steps(): t=i/(n-1), отрезок один. При трёх и больше знак, попадающий точно на опорный цвет,
  // обязан быть этим цветом, иначе «цвет 2» на экране ничего не значил бы.
  function ramp(list, n) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (!n) return [];
    var cs = (list || []).map(function (c) { return hex(c) || "#000000"; });
    if (!cs.length) cs = [hex(DEFAULTS.a) || "#000000"];
    if (n === 1 || cs.length === 1) { var once = []; for (var q = 0; q < n; q++) once.push(cs[0]); return once; }
    var k = cs.length - 1, out = [];
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1);
      var seg = Math.min(k - 1, Math.floor(t * k));
      var u = t * k - seg;
      var x = rgb(cs[seg]), y = rgb(cs[seg + 1]);
      out.push(toHex([0, 1, 2].map(function (c) { return x[c] + (y[c] - x[c]) * u; })));
    }
    return out;
  }

  // Как назвать опорный цвет в тексте ошибки. Два — по-старому «начальный/конечный» (их так и
  // подписаны поля), больше — по номеру, чтобы человек понял, какое именно поле развалилось.
  function stopName(i, n) {
    if (n === 2) return i ? "конечный цвет" : "начальный цвет";
    return "цвет " + (i + 1);
  }

  // Цвет для кнопки «Добавить Цвета»: первый из палитры, которого в списке ещё нет. Дубликат
  // last-цвета выглядел бы как неработающая кнопка, а середина между последними слишком часто
  // совпадает с уже имеющимся.
  function nextStop(list) {
    var have = (list || []).map(function (c) { return hex(c); });
    for (var i = 0; i < PALETTE.length; i++) {
      var c = hex(PALETTE[i]);
      if (have.indexOf(c) < 0) return c;
    }
    var a = rgb(have[have.length - 2]), b = rgb(have[have.length - 1]);
    return toHex([0, 1, 2].map(function (k) { return (a[k] + b[k]) / 2; }));
  }

  // Код перед знаком: `&#` + шесть hex-цифр — ровно как на странице-оригинале, без x и
  // без точки с запятой. `lower:true` — строчные, как в поле цвета; по умолчанию заглавные.
  function code(c, lower) {
    var h = (hex(c) || "#000000").substr(1);
    return "&#" + (lower ? h : h.toUpperCase());
  }

  // Тот же цвет в записи BungeeCord/LiteBans: &x&r&r&g&g&b&b — туда, где &# не читают.
  function bungee(c, lower) {
    var h = (hex(c) || "#000000").substr(1);
    if (!lower) h = h.toUpperCase();
    return "&x&" + h.split("").join("&");
  }

  // MiniMessage (Paper/Adventure) — второй, компактный формат: кодов на знак нет вообще, один
  // тег со списком опорных цветов, а интерполирует принимающий движок. Синтаксис сверен со
  // справочником формата: `<gradient:[color1]:[color...]:[phase]>`, аргументы — «a list of 1 to
  // n colors, either hex or named colors» и фаза от -1 до 1. Источник: Adventure MiniMessage
  // «Format» (зеркало в репозитории PaperMC/docs, файл src/content/docs/adventure/minimessage/
  // format.mdx; сверено 28.11.2026 по docs.papermc.io/adventure/minimessage/format) — там же
  // пример `<gradient:#5e4fa2:#f79459>` и правило:
  //   «In plain text, tag open characters (<) can be escaped with a leading backslash (\).
  //    ... the escape character can be escaped in places where it would otherwise be relevant.»
  // Отсюда два шага в правильном порядке: сначала удвоить обратные слэши, потом экранировать '<'.
  // Регистр hex — как в code(): по умолчанию заглавные, с lower:true строчные.
  // escape:false оставляет текст как есть — это нужно, когда человек осознанно вставляет в него
  // свои MiniMessage-теги. Идея и формулировка — из PR #1 (OnixNine), принято в rev9.
  function mmEscape(text) {
    return String(text == null ? "" : text).replace(/\\/g, "\\\\").replace(/</g, "\\<");
  }

  function mini(list, text, lower, escape) {
    var cs = (list || []).map(hex);
    if (!cs.length) return "";
    for (var i = 0; i < cs.length; i++) if (!cs[i]) return "";
    var t = String(text == null ? "" : text);
    if (!t) return "";
    return "<gradient:" + cs.map(function (c) { return lower ? c : c.toUpperCase(); }).join(":") + ">" +
      (escape === false ? t : mmEscape(t)) + "</gradient>";
  }

  // Вход: {text, a, b, stops, lower, escape}. Выход: {ok, out, mm, parts, colors, stops, count,
  // units, codes, chars, first, last, error}. parts — [{ch, code, color}] для живого превью,
  // out — посимвольная строка, mm — компактный MiniMessage. a/b всегда первый и последний
  // опорный: их читает selftest и старые вызовы.
  function build(o) {
    var opt = o || {};
    var raw = stopList(opt);
    var cols = raw.map(hex);
    var miss = [];
    for (var i = 0; i < cols.length; i++) if (!cols[i]) miss.push(stopName(i, cols.length));
    var text = opt.text == null ? DEFAULTS.text : opt.text;
    var list = units(text);
    var lower = !!opt.lower;
    var escape = opt.escape !== false;
    var colors = ramp(cols, list.length);
    var parts = list.map(function (ch, j) { return { ch: ch, color: colors[j], code: code(colors[j], lower) }; });
    var res = {
      ok: !miss.length,
      a: cols[0] || null, b: cols[cols.length - 1] || null, lower: lower, escape: escape,
      stops: cols, count: cols.length,
      parts: parts, colors: colors,
      units: list.length,
      chars: list.join("").length,
      codes: miss.length ? 0 : parts.length,
      out: miss.length ? "" : parts.map(function (p) { return p.code + p.ch; }).join(""),
      mm: miss.length ? "" : mini(cols, text, lower, escape),
      first: colors.length ? colors[0] : null,
      last: colors.length ? colors[colors.length - 1] : null,
    };
    if (miss.length) res.error = "не цвет: " + miss.join(", ");
    return res;
  }

  // Что стоит по умолчанию, когда вкладку открывают впервые: те же два цвета, что на
  // странице-оригинале, чтобы результат был узнаваем, а не серая полоска.
  var DEFAULTS = { a: "#54daf4", b: "#545eb6", text: "Feather Hub", lower: false };

  // Палитра для «Добавить Цвета» и потолок: больше восьми опорных знак не различает, а строка
  // кодов растёт на 8 символов на знак независимо от их числа.
  var PALETTE = ["#54daf4", "#545eb6", "#f45d9e", "#f4a83d", "#3ddc84", "#b06cff", "#ff6b4a", "#5ad1ff"];
  var MAXSTOPS = 8;

  function clampHex(v, fallback) {
    return hex(v) || fallback;
  }

  return {
    hex: hex, rgb: rgb, toHex: toHex, steps: steps, ramp: ramp, units: units,
    stopList: stopList, stopName: stopName, nextStop: nextStop,
    code: code, bungee: bungee, mini: mini, mmEscape: mmEscape, build: build, clampHex: clampHex,
    DEFAULTS: DEFAULTS, PALETTE: PALETTE, MAXSTOPS: MAXSTOPS,
    version: "1.2.0-revAlpha",
  };
});
