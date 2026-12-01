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
  // Третий аргумент — позиции опор в процентах (их несут шаблоны birdflop). Без него отрезки
  // равные, то есть ровно то поведение, что было до вкладок «Шаблоны».
  function ramp(list, n, pos) {
    n = Math.max(0, Math.floor(Number(n) || 0));
    if (!n) return [];
    var cs = (list || []).map(function (p) { return hex(typeof p === "string" ? parseStop(p).c : p) || "#000000"; });
    if (!cs.length) cs = [hex(DEFAULTS.a) || "#000000"];
    if (n === 1 || cs.length === 1) { var once = []; for (var q = 0; q < n; q++) once.push(cs[0]); return once; }
    var k = cs.length - 1, out = [];
    var ps = posList(cs, pos);
    for (var i = 0; i < n; i++) {
      var t = i / (n - 1), seg, u;
      if (ps) {
        var at = t * 100;
        if (at <= ps[0]) { seg = 0; u = 0; }
        else if (at >= ps[k]) { seg = k - 1; u = 1; }
        else {
          seg = 0;
          while (seg < k - 1 && at > ps[seg + 1]) seg++;
          u = (at - ps[seg]) / ((ps[seg + 1] - ps[seg]) || 1);
        }
      } else {
        seg = Math.min(k - 1, Math.floor(t * k));
        u = t * k - seg;
      }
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
    var have = (list || []).map(function (c) { return hex(parseStop(c).c); });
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
    var cs = (list || []).map(function (c) { return hex(parseStop(c).c); });
    if (!cs.length) return "";
    for (var i = 0; i < cs.length; i++) if (!cs[i]) return "";
    var t = String(text == null ? "" : text);
    if (!t) return "";
    return "<gradient:" + cs.map(function (c) { return lower ? c : c.toUpperCase(); }).join(":") + ">" +
      (escape === false ? t : mmEscape(t)) + "</gradient>";
  }

  // Вход: {text, a, b, stops, pos, lower, escape}. Выход: {ok, out, mm, parts, colors, stops, count,
  // pos, units, codes, chars, first, last, error}. parts — [{ch, code, color}] для живого превью,
  // out — посимвольная строка, mm — компактный MiniMessage. a/b всегда первый и последний
  // опорный: их читает selftest и старые вызовы. Позиции опор действуют только на посимвольный
  // вывод: в MiniMessage интерполирует принимающий движок, и мест для позиций у тега нет.
  function build(o) {
    var opt = o || {};
    var raw = stopList(opt);
    var parsed = raw.map(parseStop);
    var cols = parsed.map(function (p) { return hex(p.c); });
    // Позиции — либо отдельным массивом (его хранит экран, когда выбран шаблон), либо суффиксом
    // "@49" прямо в опоре: ровно в таком виде их отдаёт ссылка birdflop.
    var pos = posList(cols, opt.pos != null ? opt.pos : parsed.map(function (p) { return p.pos; }));
    var miss = [];
    for (var i = 0; i < cols.length; i++) if (!cols[i]) miss.push(stopName(i, cols.length));
    var text = opt.text == null ? DEFAULTS.text : opt.text;
    var list = units(text);
    var lower = !!opt.lower;
    var escape = opt.escape !== false;
    var colors = ramp(cols, list.length, pos);
    var parts = list.map(function (ch, j) { return { ch: ch, color: colors[j], code: code(colors[j], lower) }; });
    var res = {
      ok: !miss.length,
      a: cols[0] || null, b: cols[cols.length - 1] || null, lower: lower, escape: escape,
      stops: cols, count: cols.length, pos: pos,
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
  // Шаблоны — готовые наборы опорных цветов. Данные взяты из галереи пресетов RGBirdflop на
  // birdflop.com: страница /resources/rgb/presets разобрана 01.12.2026 (96 записей первой
  // выборки), из них сюда попали все, что умещаются в наш потолок MAXSTOPS = 8. Авторские
  // названия оставлены как на сайте, цвета — дословно из их ссылок вида
  //   /resources/rgb?...&colors=[{"hex":"#ff9a00","pos":0},{"hex":"#ff5d00","pos":49},…]
  // #Опора пишется как "#rrggbb" или "#rrggbb@pos", где pos — процент позиции вдоль строки: без суффикса
  // отрезки равные (как было в rev8), с суффиксом — ровно там, где их поставил автор шаблона.
  var PRESETS = [
    { n: "Rainbows (Pride Flag)", k: "rainbow", s: ["#ee1b24", "#f3921d", "#ffdd15", "#009348", "#1825d0", "#642d92"] },
    { n: "Winter Wonderland", k: "nature", s: ["#00bfff", "#87ceeb", "#ffffff", "#c0c0c0"] },
    { n: "Halloween Pumpkin", k: "vivid", s: ["#ff6a00", "#ff8c00", "#ff6a00", "#ff8c00"] },
    { n: "Verity", k: "games", s: ["#ffdf1a", "#ffeb70", "#ffffff"] },
    { n: "Earth", k: "nature", s: ["#23b4fa", "#51fa23"] },
    { n: "Blue Sky", k: "nature", s: ["#98b4ff", "#89caff", "#7466ff", "#8854de", "#b7bcff", "#006af4"] },
    { n: "-ezzz", k: "dark", s: ["#5218bd", "#ffffff", "#b550bc"] },
    { n: "Doflamingo", k: "games", s: ["#fe51a2", "#f2c6de", "#fe51a2", "#f8c640", "#fe51a2", "#f2c6de", "#fe51a2"] },
    { n: "Strawberry", k: "food", s: ["#9fcb9c@0.521", "#326e39@40.365", "#bc5656@41.84", "#ec4d4d@86.372"] },
    { n: "Watermelon", k: "food", s: ["#ff0000@0.521", "#be0909@37.326", "#2eb500@50", "#130d03@86.372"] },
    { n: "Aromantic", k: "rainbow", s: ["#3da542", "#a7d379", "#ffffff", "#a9a9a9", "#000000"] },
    { n: "Ace Colors", k: "rainbow", s: ["#000000", "#a3a3a3", "#ffffff", "#800080"] },
    { n: "Aroace", k: "rainbow", s: ["#ef9007", "#f6d317", "#ffffff", "#45bcee", "#1e3f54"] },
    { n: "Chainsaw Man", k: "games", s: ["#a7a7a7@0", "#565656@41.233", "#b86b2f@100"] },
    { n: "Spartan", k: "vivid", s: ["#54daf4", "#545eb6", "#e43f0d", "#f36cc6"] },
    { n: "Amanecer", k: "nature", s: ["#b24aec", "#ff6b6b", "#ffa94d", "#ffe066"] },
    { n: "Pigeon", k: "nature", s: ["#916c6c", "#685180", "#919191", "#b5b5b5", "#d6d6d6"] },
    { n: "Ultra Strawb Monster", k: "games", s: ["#ff98d8", "#ff89ca", "#ff66b3", "#ffffff", "#ffb7d0", "#f4006f"] },
    { n: "Mercedes-AMG PETRONAS", k: "brand", s: ["#c8ccce", "#00a19b", "#c8ccce"] },
    { n: "Green Pear", k: "nature", s: ["#9b9d28", "#a9d25a", "#def6b0", "#eaf6b0"] },
    { n: "Koi", k: "nature", s: ["#000000@0", "#cf5c36@25", "#eee5e9@50"] },
    { n: "Dream", k: "dark", s: ["#241a37", "#3370bf", "#06d2fa", "#241a37"] },
    { n: "Angel Youth", k: "pastel", s: ["#abdfee", "#7bc0c5", "#ceb13b", "#893507"] },
    { n: "Spruce Trees", k: "nature", s: ["#157a6e", "#499f68", "#77b28c", "#c2c5bb", "#b4654a"] },
    { n: "Chocolate", k: "food", s: ["#c4bbaf", "#a5978b", "#5c4742", "#8d5b4c", "#5a2a27"] },
    { n: "Dull Dreams", k: "dark", s: ["#463f3a", "#8a817c", "#bcb8b1", "#f4f3ee", "#e0afa0"] },
    { n: "Coral Reef", k: "nature", s: ["#fe938c", "#e6b89c", "#ead2ac", "#9cafb7", "#4281a4"] },
    { n: "Island Getaway", k: "nature", s: ["#56a3a6", "#484538", "#cad49d", "#d4eac8", "#c0d8e0"] },
    { n: "Gay Flag", k: "rainbow", s: ["#078d70", "#26ceaa", "#98e8c1", "#ffffff", "#7bade2", "#5049cc", "#3d1a78"] },
    { n: "Yellow Pink Blue", k: "vivid", s: ["#ffe385", "#ff4993", "#70faf5"] },
    { n: "Portal", k: "games", s: ["#ff9a00@0", "#ff5d00@49", "#0065ff@51", "#00a2ff@100"] },
    { n: "Calligraphy", k: "dark", s: ["#bd7071", "#5a3870", "#8f3f3f"] },
    { n: "Life is Strange", k: "vivid", s: ["#6179dd", "#7754f4", "#1fa4d7", "#5be3eb"] },
    { n: "Sylveon", k: "games", s: ["#f291a4", "#fbcdd2", "#f9ecde", "#6f82b6", "#97dcfb"] },
    { n: "Eevee", k: "games", s: ["#c5a068", "#60402a", "#d8c5a1"] },
    { n: "Midnight Sun", k: "vivid", s: ["#c84c8c", "#d3fcb7", "#eb6b65", "#c84d8c"] },
    { n: "MACHO", k: "vivid", s: ["#fcd05c", "#faedcb", "#5fe2c5"] },
    { n: "Creeper", k: "games", s: ["#004500", "#609e60", "#89e189", "#0f800f", "#0db50d"] },
    { n: "Think Later", k: "dark", s: ["#292d53", "#ff8600", "#fc8eac"] },
    { n: "Sunrise Boulevard", k: "vivid", s: ["#fc8eac", "#7fffd4", "#ff5c00"] },
    { n: "Cherry Blossom", k: "pastel", s: ["#f97e9c", "#f9f9f9"] },
    { n: "Soft Rainbow", k: "rainbow", s: ["#ff4b4b", "#ff8b2d", "#ffd031", "#dcff39", "#6dff45", "#3bffc7", "#58d0ff", "#5489ff"] },
    { n: "Easterr", k: "pastel", s: ["#ffdef0@0", "#e1d5ff@20", "#bbefff@36.979", "#d0ecd3@56.51", "#faffcd@69.01", "#e7cc9b@83.594", "#a49888@96.528"] },
    { n: "Pear", k: "nature", s: ["#4a9f4e@0", "#cb6d4c@99.085", "#4a9f4e@100"] },
    { n: "Creamy", k: "pastel", s: ["#56c3b7", "#b9b3d9", "#51d0c2", "#c8bee1", "#fefefe", "#a4ccf3"] },
    { n: "Pookies", k: "pastel", s: ["#da9ee2", "#b07ef0", "#fdfdfd", "#f7c3db", "#bc68db", "#efb5e3", "#f7eefa", "#cf76e0"] },
    { n: "Mist Love", k: "pastel", s: ["#691b55", "#e894c2", "#ffffff", "#e894c2", "#691b55"] },
    { n: "Glitchy", k: "dark", s: ["#9f00ff", "#000000", "#b300ff", "#000000"] },
    { n: "Zenith", k: "nature", s: ["#00ffcc", "#26ffb2", "#4dff99", "#73ff80", "#99ff66", "#bfff4d"] },
    { n: "Sleeping", k: "dark", s: ["#3a39a0@0", "#5440b4@18.924", "#4b3481@19.878", "#723757@74.132", "#9e5148@74.826", "#a58759@100"] },
    { n: "Gray and Black", k: "dark", s: ["#000000", "#111111", "#474848", "#242424", "#000000"] },
    { n: "Galaxy", k: "dark", s: ["#e43a96", "#4498db", "#9863e7"] },
    { n: "Galactic", k: "pastel", s: ["#78c2de@0", "#a18cd1@52.561", "#fbc2eb@100"] },
    { n: "Starry", k: "dark", s: ["#8a6eec", "#5257f8", "#8a6eec"] },
    { n: "Spotify", k: "brand", s: ["#38b379", "#7ff5bf", "#3cd67b", "#9bfd6f", "#37ba45"] },
    { n: "Guardian", k: "nature", s: ["#008d7c", "#00ffc1", "#83f5ff"] },
    { n: "Sunset", k: "pastel", s: ["#ffcad4", "#f4acb7", "#fbc4ab", "#ffd6a5", "#fdffb6"] },
    { n: "Peachy Keen", k: "pastel", s: ["#ffe5b4", "#ffd1ba", "#ffc6a5", "#ffb7b2", "#ffdac1"] },
    { n: "Summer Falls", k: "pastel", s: ["#d8f3dc", "#b7e4c7", "#95d5b2", "#a9def9", "#cdb4db"] },
    { n: "Desires", k: "dark", s: ["#680000", "#ff0000", "#5b0000", "#ff0000", "#b60000"] },
    { n: "Sage and White", k: "pastel", s: ["#ffffff@0", "#b3cbba@8.333", "#ffffff@27.865", "#acd2b6@40.017", "#ffffff@56.597", "#b3cfb6@71.094", "#ffffff@79.948", "#b6caba@100"] },
    { n: "Tropics", k: "vivid", s: ["#ffc58b", "#03abc5", "#ffff9e"] },
    { n: "Winter", k: "nature", s: ["#ffffff", "#0097fb"] },
    { n: "Flake", k: "pastel", s: ["#97c8ff@0", "#add7ff@18.924", "#c9e2fd@34.288", "#effbff@50", "#ffffff@66.667", "#f1fdff@83.333", "#ffffff@100"] },
    { n: "Purp Blue", k: "pastel", s: ["#c2ceff", "#a5afff", "#abd3ff", "#b8a5ff", "#a1b3ff", "#c2bcff", "#a1b3ff"] },
    { n: "Green", k: "nature", s: ["#c7ffc2", "#a5ffa8", "#e0ffdc", "#a5ffb6", "#daffd6", "#a9ffac", "#daffe4"] },
    { n: "Omniscient", k: "vivid", s: ["#fcd05c@0", "#c6def1@33.333", "#e062a6@66.667"] },
    { n: "Trauma Team", k: "games", s: ["#cf494a@0", "#306e6d@20.747", "#f6f7fc@77.273"] },
    { n: "Firewater", k: "vivid", s: ["#ff5300@2.17", "#99709d@46.354", "#4498db@68.75"] },
    { n: "Purpled", k: "vivid", s: ["#ff00ee", "#ff0034"] },
    { n: "Glellow", k: "vivid", s: ["#03ff00", "#fff800"] },
    { n: "Sky Blurple", k: "pastel", s: ["#91d7ff", "#c75aff"] },
    { n: "Discord", k: "brand", s: ["#001cff", "#1d5aff"] },
    { n: "Telegram", k: "brand", s: ["#008dff", "#1dc8ff"] },
    { n: "Google", k: "brand", s: ["#4385f5", "#eb4235", "#f9bc04", "#4385f5", "#34a853", "#eb4235"] },
    { n: "Burger", k: "food", s: ["#66b64d", "#e0aa56", "#ab0b0b", "#e0aa56"] },
    { n: "Lovely", k: "pastel", s: ["#ffffff@0.434", "#fcdaff@17.448", "#ffffff@37.24", "#ffdcf6@52.083", "#ffffff@87.413", "#ffd4fa@100"] },
    { n: "Lovely (alt)", k: "pastel", s: ["#ff78e0@0", "#fbceff@28.906", "#ffc0f6@51.649", "#ffa9e4@65.625", "#ea8be5@69.01", "#dbc3f8@87.413", "#ff99f4@100"] },
    { n: "Poison", k: "dark", s: ["#005155@0", "#458066@50"] },
    { n: "Sassy Strawberry", k: "food", s: ["#fe5432", "#d10647", "#640056", "#220032", "#b30321"] },
    { n: "Valentine", k: "vivid", s: ["#d60000@0", "#ff2644@19.737", "#ff257e@39.286", "#ffc5e6@77.444", "#ffffff@100"] },
    { n: "Oxidizing", k: "nature", s: ["#e17f00@21.181", "#04b784@100"] },
    { n: "Northern Lights", k: "nature", s: ["#68f589", "#ac6fff"] },
    { n: "Abyss", k: "dark", s: ["#011b43@0", "#7c1de8@33.333", "#ffffff@100"] },
    { n: "Scorpion (v2)", k: "dark", s: ["#c1a7a7", "#654d67", "#403f5d", "#2f1e4c", "#644362", "#403f5d", "#c1a7a7"] },
    { n: "Scorpion", k: "dark", s: ["#000000", "#a58787", "#7a6868", "#410101", "#290909", "#000000", "#a58787"] },
    { n: "Wood", k: "nature", s: ["#5c3712", "#8a5623", "#9c6125"] },
    { n: "Bloom", k: "pastel", s: ["#e83c91", "#ff8fb7", "#f8f4ec", "#ff8fb7", "#e83c91"] },
    { n: "Summertime", k: "pastel", s: ["#8effff@0", "#ffc3cf@50", "#eb8291@75", "#ffc97f@100"] },
    { n: "Minecraft RGB", k: "games", s: ["#ff5555", "#ffaa00", "#ffff55", "#55ff55", "#55ffff", "#aa00aa", "#ff55ff"] },
    { n: "Nchiri", k: "dark", s: ["#a40059", "#b900b6", "#7e0098", "#8c4ac5"] },
  ];

  // Одна опора из таблицы шаблонов: "#rrggbb" или "#rrggbb@pos". Суффикс живёт только внутри
  // PRESETS: в полях ввода на экране всегда чистый hex, а позиции едут отдельным массивом,
  // иначе input[type=color] и maxLength=9 начали бы их молча терять.
  function parseStop(v) {
    var s = String(v == null ? "" : v).trim(), at = s.indexOf("@");
    if (at < 0) return { c: s, pos: null };
    var p = Number(s.slice(at + 1));
    return { c: s.slice(0, at), pos: isFinite(p) ? clampPct(p) : null };
  }

  function clampPct(v) { return Math.max(0, Math.min(100, v)); }

  // Позиции опор для интерполяции: массив чисел той же длины, что список цветов, иначе null —
  // равные отрезки, ровно как до вкладок «Шаблоны». Убывающий массив отвергается намеренно:
  // он заставил бы цвет идти назад, и предсказать такое нельзя.
  function posList(stops, pos) {
    var n = (stops || []).length;
    if (!Array.isArray(pos) || pos.length !== n || n < 2) return null;
    var out = [];
    for (var i = 0; i < n; i++) {
      if (pos[i] == null || !isFinite(+pos[i])) return null;
      out.push(clampPct(+pos[i]));
    }
    for (var j = 1; j < out.length; j++) if (out[j] < out[j - 1]) return null;
    return out;
  }

  // Тот же набор опор как непрерывный CSS-переход — он нужен только плитке превью в сетке
  // шаблонов. Считается из позиций, а не из ramp(): плитка обязана совпадать с тем, что
  // человек потом увидит в превью строки, а там знаков может быть меньше, чем опор.
  function css(list, pos) {
    var parsed = (list || []).map(parseStop);
    var cs = parsed.map(function (p) { return hex(p.c) || "#000000"; });
    if (!cs.length) return "";
    if (cs.length === 1) return "linear-gradient(90deg," + cs[0] + "," + cs[0] + ")";
    var ps = posList(cs, pos) || posList(cs, parsed.map(function (p) { return p.pos; }));
    var k = cs.length - 1;
    return "linear-gradient(90deg," + cs.map(function (c, i) {
      return c + " " + (ps ? Math.round(ps[i] * 10) / 10 : Math.round(i * 1000 / k) / 10) + "%";
    }).join(",") + ")";
  }

  var PRESET_CACHE = null;

  // Список шаблонов для интерфейса: {i, name, kind, stops, pos, count, css}. В кэш — потому что
  // сетка перерисовывается на каждое поле ввода, а 91 объект с map() на каждый ввод лишний.
  function presets() {
    if (PRESET_CACHE) return PRESET_CACHE;
    PRESET_CACHE = (PRESETS || []).map(function (p, i) {
      var st = [], ps = [], any = false;
      (p.s || []).forEach(function (v) {
        var o = parseStop(v);
        st.push(hex(o.c) || String(o.c));
        ps.push(o.pos);
        if (o.pos != null) any = true;
      });
      return {
        i: i, name: p.n, kind: p.k, stops: st, pos: any ? ps : null, count: st.length,
        css: css(st, ps), bad: st.filter(function (c) { return !hex(c); }).length,
      };
    }).filter(function (p) { return p.count >= 2 && p.count <= MAXSTOPS; });
    return PRESET_CACHE;
  }

  // Найти шаблон по номеру или по имени (регистр и пробелы все равно что не было): по номеру
  // ходит selftest, по имени — человек из поиска.
  function preset(q) {
    var ps = presets();
    if (typeof q === "number") return ps[q < 0 ? q + ps.length : q] || null;
    var s = String(q == null ? "" : q).trim().toLowerCase();
    if (!s) return null;
    var i, part = null;
    for (i = 0; i < ps.length; i++) if (String(ps[i].name).toLowerCase() === s) return ps[i];
    for (i = 0; i < ps.length; i++) if (String(ps[i].name).toLowerCase().indexOf(s) >= 0 && !part) part = ps[i];
    return part;
  }

  var KIND_LABELS = {
    rainbow: "радуги", nature: "природа", food: "еда", brand: "бренды",
    games: "игры и аниме", pastel: "пастель", dark: "тёмные", vivid: "яркие",
  };

  // Группы для чипов над сеткой: только те, что реально есть в таблице, с числом шаблонов.
  function kinds() {
    var have = {}, out = [];
    presets().forEach(function (p) { have[p.kind] = (have[p.kind] || 0) + 1; });
    Object.keys(KIND_LABELS).forEach(function (k) { if (have[k]) out.push({ k: k, label: KIND_LABELS[k], n: have[k] }); });
    Object.keys(have).forEach(function (k) { if (!KIND_LABELS[k]) out.push({ k: k, label: k, n: have[k] }); });
    return out;
  }

  function clampHex(v, fallback) {
    return hex(v) || fallback;
  }

  return {
    hex: hex, rgb: rgb, toHex: toHex, steps: steps, ramp: ramp, units: units,
    stopList: stopList, stopName: stopName, nextStop: nextStop,
    code: code, bungee: bungee, mini: mini, mmEscape: mmEscape, build: build, clampHex: clampHex,
    DEFAULTS: DEFAULTS, PALETTE: PALETTE, MAXSTOPS: MAXSTOPS,
    PRESETS: PRESETS, presets: presets, preset: preset, kinds: kinds, css: css, parseStop: parseStop, posList: posList,
    version: "0.2.1-revReady",
  };
});
