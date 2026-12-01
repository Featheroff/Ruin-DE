// Свой курсор: размер холста, остриё и потолки.
//
// В окне всё это выглядит «работающим курсором» при любом значении: остриё не в том углу
// человек заметит только когда промахнётся по кнопке, а 300-килобайтная картинка в
// настройках не видна вообще. Поэтому проверяем числа, а не кадр.

const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../src/cursor.js");

test("формат по имени: картинки берём, текст и exe — нет", () => {
  for (const ok of ["arrow.png", "CUR.GIF", "cursor.ICO", "weird.cur", "a.jpeg", "x.webp", "Y.BMP"])
    assert.ok(C.accepts(ok), ok + " обязан подойти");
  for (const bad of ["readme.txt", "plugin.jar", "theme.css", "cursor", "", null, undefined])
    assert.equal(C.accepts(bad), false, bad + " обязан отвергаться");
});

test("fit: длинная сторона режется потолком, вторая — пропорционально", () => {
  assert.deepEqual(C.fit(24, 24), { w: 24, h: 24, k: 1 }, "маленькую картинку не растягиваем");
  assert.deepEqual(C.fit(512, 512), { w: 96, h: 96, k: 96 / 512 });
  assert.deepEqual(C.fit(200, 100), { w: 96, h: 48, k: 96 / 200 }, "пропорция обязана остаться");
  assert.deepEqual(C.fit(100, 400), { w: 24, h: 96, k: 24 / 100 }, "вертикальная картинка тоже");
  assert.equal(C.fit(0, 32), null, "ноль по стороне — не картинка");
  assert.equal(C.fit(-8, 8), null);
  assert.equal(C.fit("abc", 10), null, "мусор вместо размера обязан молчать, а не давать NaN");
  assert.deepEqual(C.fit(300, 300, 32), { w: 32, h: 32, k: 32 / 300 }, "потолок можно задать");
});

test("scale: ползунок 80…240 % живёт в своих границах", () => {
  assert.equal(C.scale(110), 1.1);
  assert.equal(C.scale(80), .8);
  assert.equal(C.scale(240), 2.4);
  assert.equal(C.scale(10), .8, "меньше 80 % окно не покажет");
  assert.equal(C.scale(900), 2.4, "и больше 240 % тоже");
  assert.equal(C.scale(0), 1, "ноль в настройках = обычный размер, а не невидимый курсор");
  assert.equal(C.scale("abc"), 1);
});

test("target: итоговый холст под ползунок, с потолком в 128 px", () => {
  assert.deepEqual(C.target(24, 24, 200), { w: 48, h: 48, k: 2 });
  assert.deepEqual(C.target(24, 24, 80), { w: 19, h: 19, k: .8 }, "округление до целых пикселей");
  assert.equal(C.target(96, 96, 240).w, 128, "дальше браузер рисует неаккуратно — потолок");
  assert.equal(C.target(0, 0, 100), null);
});

test("остриё: доли превращаются в пиксели и не вылезают за картинку", () => {
  assert.deepEqual(C.hotspot(0, 0, 32, 32), { x: 0, y: 0 });
  assert.deepEqual(C.hotspot(.5, .5, 32, 32), { x: 16, y: 16 });
  assert.deepEqual(C.hotspot(1, 1, 32, 32), { x: 31, y: 31 }, "последний пиксель, а не 32");
  assert.deepEqual(C.hotspot(5, -3, 20, 10), { x: 19, y: 0 }, "доли за пределами режутся");
  assert.deepEqual(C.hotspot("x", undefined, 10, 10), { x: 0, y: 0 }, "мусор = верхний левый угол");
  assert.equal(C.hotspot(.5, .5, 0, 0), null);
  // Остриё обязано остаться в центре, когда картинку растянули ползунком: доли для того и нужны.
  assert.deepEqual(C.hotspot(.5, .5, 24, 24), { x: 12, y: 12 });
  assert.deepEqual(C.hotspot(.5, .5, 48, 48), { x: 24, y: 24 });
});

test("привязки: девять точек и ближайшая по долям", () => {
  assert.equal(C.ANCHORS.length, 9);
  assert.equal(C.anchor("cc").name, "центр");
  assert.equal(C.anchor("неттаког").id, "tl", "неизвестный id не должен ронять окно");
  assert.equal(C.anchorNear(0, 0).id, "tl");
  assert.equal(C.anchorNear(.5, .5).id, "cc");
  assert.equal(C.anchorNear(1, 1).id, "br");
  assert.equal(C.anchorNear(.47, .02).id, "tc", "почти верхний центр — это он, а не угол");
});

test("css: значение переменной с остриём и запасным курсором", () => {
  assert.equal(C.css("data:image/png;base64,AAA", 1, 2, "auto"), "url(data:image/png;base64,AAA) 1 2, auto");
  assert.equal(C.css("u", 0, 0).endsWith(", auto"), true, "без запасного курсора окно осталось бы без указателя");
});

test("check: почему картинку не пускаем в настройки", () => {
  assert.equal(C.check(""), "пусто");
  assert.equal(C.check("http://example/a.png"), "не картинка");
  assert.equal(C.check("data:text/plain;base64,AAA"), "не картинка");
  assert.equal(C.check("data:image/png;base64,AAAA"), null);
  const huge = "data:image/png;base64," + "A".repeat(C.MAX_LEN);
  assert.match(C.check(huge), /слишком большая.*96/, "сообщение обязано называть потолок");
});

test("потолки согласованы: самая плохая картинка разрешённого размера влезает", () => {
  assert.equal(C.MAXD, 96);
  assert.ok(C.MIND === 8 && C.MAX_OUT >= C.MAXD);
  // Худший случай — 96×96 непрозрачного шума: PNG почти не сожмёт его, плюс base64 (+33 %).
  // Если потолок строки меньше, обещание «сторона до 96 px» в окне было бы ложью.
  const worst = Math.ceil(C.MAXD * C.MAXD * 4 * 1.34);
  assert.ok(C.MAX_LEN > worst, "нормализованная картинка обязана сохраняться: " + worst + " > " + C.MAX_LEN);
  // А вот исходный файл больше 2 МБ человек принести не может — он отсекается до декодирования.
  assert.ok(C.MAX_BYTES < 4 * 1024 * 1024);
});

test("версия модуля пишется слитно, как у остальных движков", () => {
  assert.match(C.version, /^\d+\.\d+\.\d+-rev\w+$/);
});
