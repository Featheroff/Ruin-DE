/*
 * Ruin DE — градиент для Minecraft: два #RRGGBB и текст → строка кодов.
 *
 * Формат взял с rgb.birdflop.com (страница открыта и сверена 27.11.2026): перед КАЖДЫМ
 * знаком ставится `&#` + шесть hex-цифр, без точки с запятой и без '&r'. Их дефолт —
 * #54daf4 → #545eb6, цвета считаются linear-интерполяцией по каналам sRGB, регистр hex
 * по умолчанию заглавный (на странице есть переключатель lowercase). Вывод их примера:
 *   &#54DAF4B&#54C8EBi&#54B7E2r&#54A5D9d&#5493D1f&#5481C8l&#5470BFo&#545EB6p
 * Тот же формат читает Vanilla 1.16+ и Adventure; где `&#` не поддерживается, есть
 * второй вид — &x&r&r&g&g&b&b (bungee), он считается из тех же цветов.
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
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (!n) return [];
    if (n === 1) return [hex(a) || "#000000"];
    var x = rgb(a), y = rgb(b), out = [];
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1);
      out.push(toHex([0, 1, 2].map(function (k) { return x[k] + (y[k] - x[k]) * t; })));
    }
    return out;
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

  // Вход: {text, a, b, lower}. Выход: {ok, out, parts, colors, units, codes, chars, first,
  // last, error}. parts — [{ch, code, color}] для живого превью, out — то, что уходит в буфер.
  function build(o) {
    var opt = o || {};
    var a = hex(opt.a == null ? DEFAULTS.a : opt.a);
    var b = hex(opt.b == null ? DEFAULTS.b : opt.b);
    var miss = [];
    if (!a) miss.push("начальный цвет");
    if (!b) miss.push("конечный цвет");
    var list = units(opt.text == null ? DEFAULTS.text : opt.text);
    var lower = !!opt.lower;
    var colors = steps(a || "#000000", b || "#ffffff", list.length);
    var parts = list.map(function (ch, i) { return { ch: ch, color: colors[i], code: code(colors[i], lower) }; });
    var res = {
      ok: !miss.length,
      a: a, b: b, lower: lower,
      parts: parts, colors: colors,
      units: list.length,
      chars: list.join("").length,
      codes: miss.length ? 0 : parts.length,
      out: miss.length ? "" : parts.map(function (p) { return p.code + p.ch; }).join(""),
      first: colors.length ? colors[0] : null,
      last: colors.length ? colors[colors.length - 1] : null,
    };
    if (miss.length) res.error = "не цвет: " + miss.join(", ");
    return res;
  }

  // Что стоит по умолчанию, когда вкладку открывают впервые: те же два цвета, что на
  // странице-оригинале, чтобы результат был узнаваем, а не серая полоска.
  var DEFAULTS = { a: "#54daf4", b: "#545eb6", text: "Feather Hub", lower: false };

  function clampHex(v, fallback) {
    return hex(v) || fallback;
  }

  return {
    hex: hex, rgb: rgb, toHex: toHex, steps: steps, units: units,
    code: code, bungee: bungee, build: build, clampHex: clampHex, DEFAULTS: DEFAULTS,
    version: "0.1.1-rev7",
  };
});
