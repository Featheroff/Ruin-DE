// Помощник: чтобы он не врал про интерфейс и не молчал там, где видно поломку.
//
// Глазом этот экран проверить нельзя: читаешь текст и он «нормальный». Опасность ровно в
// двух вещах: кнопка, которой в программе нет, и клавиша, которую придумали. Поэтому тут
// сверяется каждая подпись в кавычках и каждый Ctrl+/Alt+ с настоящим кодом страницы,
// а правила состояния прогоняются на состояниях, которые реально возможны.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const H = require("../src/helper.js");

const ROOT = path.resolve(__dirname, "..");
const app = fs.readFileSync(path.join(ROOT, "src", "app.js"), "utf8");
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const CODE = app + "\n" + html;

test("структура базы знаний целая: id уникальны, группы есть, кнопок без дороги нет", () => {
  assert.deepEqual(H.problems(), [], "темы обязаны быть полными");
  assert.ok(H.TOPICS.length >= 20, "слишком тонкая база: " + H.TOPICS.length);
  assert.equal(H.GROUPS.length, 6);
  for (const g of H.GROUPS) {
    assert.ok(H.ofGroup(g.id).length >= 2, "в группе «" + g.name + "» меньше двух тем");
  }
  for (const t of H.TOPICS) {
    assert.ok(t.steps.length >= 2, t.id + ": два шага минимум, иначе это не совет");
    for (const s of t.steps) assert.ok(s.length > 20, t.id + ": шаг-обрубок «" + s + "»");
  }
});

test("поиск: точное попадание, пустой запрос и отсутствие мусора", () => {
  assert.equal(H.find("курсор")[0].id, "cursor", "слово в заголовке должно бить первым");
  assert.ok(H.find("maven").map((t) => t.id).includes("projfail"), "про Maven обязаны помнить и в неполадках");
  assert.ok(H.find("вредоносный")[0].id === "audit" || H.find("вредоносный").map((t) => t.id).includes("audit"));
  assert.deepEqual(H.find("кварц-агломерат"), [], "несуществующее слово не должно «находить» что-то");
  assert.equal(H.find("").length, H.TOPICS.length, "пустой запрос = весь список");
  assert.equal(H.find("   ").length, H.TOPICS.length);
  assert.deepEqual(H.words("Ctrl+O, открыть jar"), ["ctrl+o", "открыть", "jar"], "клавиша не распадается на две");
  assert.ok(H.find("курсор", 1).length === 1, "лимит обязано соблюдать");
});

// ------------------------------------------------------------- честность текстов

test("каждая подпись в кавычках существует в программе", () => {
  const missing = [];
  for (const t of H.TOPICS) {
    const text = t.steps.join(" ") + " " + (t.note || "");
    for (const m of text.matchAll(/«([^»\n]+)»/g)) {
      const label = m[1];
      // Латиница в кавычках — это сообщение системы («SSL connection…»), а не кнопка.
      if (!/[а-яё]/i.test(label)) continue;
      // Кавычки ловят и связки: «О программе» → «Открыть окно» сверяем по первому слову.
      const probe = label.split(/[\s→.,]/).filter(Boolean)[0];
      if (!CODE.toLowerCase().includes(label.toLowerCase()) &&
        !CODE.toLowerCase().includes(probe.toLowerCase())) missing.push(t.id + ": «" + label + "»");
    }
  }
  assert.deepEqual(missing, [], "помощник обещает то, чего в интерфейсе нет");
});

test("каждая клавиша из текста реально обрабатывается страницей", () => {
  const used = new Set();
  for (const t of H.TOPICS) {
    const text = t.steps.join(" ") + " " + (t.note || "");
    for (const m of text.matchAll(/(?:Ctrl|Alt|Shift)\+\S+/g)) {
      used.add(m[0].replace(/[.,;:)]+$/, ""));
    }
    for (const m of text.matchAll(/\bF\d\b/g)) used.add(m[0]);
  }
  assert.ok(used.size >= 12, "разобрал слишком мало клавиш: " + [...used]);
  const missing = [...used].filter((k) => !app.includes(k));
  assert.deepEqual(missing, [], "в тексте есть " + missing.join(", ") + ", а в обработчике нет");
});

test("кнопки-переходы ведут на настоящую дорогу, а не в никуда", () => {
  const ops = new Set();
  for (const t of H.TOPICS) (t.acts || []).forEach((a) => ops.add(a.op));
  for (const op of ops) assert.ok(H.ACTIONS.includes(op), "op " + op + " не объявлен в ACTIONS");
  // Каждая op обязана иметь ветку в обработчике помощника, иначе кнопка мертва.
  for (const op of ops) {
    assert.match(app, new RegExp('case "' + op + '"'), "helpAct не умеет " + op);
  }
  assert.ok(ops.size >= 8, "мало переходов: " + [...ops]);
});

// ------------------------------------------------------------------- состояние

const OK = (st) => H.checklist(st);

test("пустое состояние не пугает и ведёт к открытию архива", () => {
  const c = OK({});
  assert.equal(c[0].lvl, "info");
  assert.equal(c[0].topic, "open");
  assert.equal(H.first({}), "open");
  assert.ok(!c.some((x) => x.lvl === "bad"), "пока ничего не сломано, «плохо» ставить нельзя");
});

test("разобранный архив без правок — «всё хорошо»", () => {
  const c = OK({ arc: true, sel: "a/B.class", entries: 40, classes: 30 });
  assert.equal(c[0].lvl, "ok", JSON.stringify(c));
  assert.equal(H.first({ arc: true, sel: "a/B.class" }), "open", "без проблемы первой темы нет — остаётся стартовая");
});

test("несохранённые правки видны сразу", () => {
  const c = OK({ arc: true, sel: "a/B.class", edits: 3 });
  const hit = c.find((x) => x.topic === "save");
  assert.ok(hit, "правка обязана быть замечена");
  assert.equal(hit.lvl, "warn");
  assert.match(hit.text, /3/);
});

test("проект без оболочки — честно «плохо», а не серая подсказка", () => {
  const c = OK({ shell: "proj", host: false });
  assert.equal(c[0].lvl, "bad");
  assert.equal(c[0].topic, "newproj");
  assert.equal(H.first({ shell: "proj", host: false }), "newproj");
  const withHost = OK({ shell: "proj", host: true, proj: { root: false } });
  assert.equal(withHost[0].lvl, "info");
  const built = OK({ shell: "proj", host: true, proj: { root: true, problems: 4 } });
  assert.equal(built[0].lvl, "warn");
  assert.match(built[0].text, /4/);
});

test("курсор без картинки предупреждает, а не молчит", () => {
  const c = OK({ arc: true, sel: "x", cursor: "img", cursorImg: false });
  assert.ok(c.some((x) => x.topic === "cursor" && x.lvl === "warn"));
  assert.ok(!OK({ arc: true, sel: "x", cursor: "img", cursorImg: true }).some((x) => x.topic === "cursor"));
  assert.ok(!OK({ arc: true, sel: "x", cursor: "thin" }).some((x) => x.topic === "cursor"));
});

test("обновления: каждая ветка состояния названа своим словом", () => {
  const err = OK({ arc: true, sel: "x", upd: { state: "error", note: "GitHub ответил 404" } });
  assert.equal(err.find((x) => x.topic === "upderr").lvl, "warn");
  assert.match(err.find((x) => x.topic === "upderr").text, /404/);
  const avail = OK({ arc: true, sel: "x", upd: { hasUpdate: true, tag: "v1.2.0" } });
  assert.match(avail.find((x) => x.topic === "updates").text, /v1\.2\.0/);
  const nosum = OK({ arc: true, sel: "x", upd: { state: "ready", shaOk: false } });
  assert.equal(nosum.find((x) => x.topic === "verify").lvl, "warn");
  // shaOk:true — ругаться не на что; undefined тоже не считается провалом.
  assert.ok(!OK({ arc: true, sel: "x", upd: { state: "ready", shaOk: true } }).some((x) => x.topic === "verify"));
  const pend = OK({ arc: true, sel: "x", pending: true });
  assert.equal(pend.find((x) => x.topic === "rollback").lvl, "info");
});

test("ни одно правило не ссылается на несуществующую тему", () => {
  const states = [
    {}, { arc: true }, { arc: true, sel: "x" }, { arc: true, sel: "x", edits: 2 },
    { shell: "proj" }, { shell: "proj", host: true, proj: { root: true } },
    { shell: "audit" }, { shell: "audit", audit: true }, { shell: "grad" },
    { cursor: "img" }, { upd: { state: "error" } }, { upd: { hasUpdate: true } },
    { upd: { state: "ready", shaOk: false } }, { pending: true },
  ];
  for (const st of states) {
    for (const it of H.checklist(st)) {
      assert.ok(["ok", "info", "warn", "bad"].includes(it.lvl), "уровень " + it.lvl);
      if (it.topic) assert.ok(H.byId(it.topic), "тема " + it.topic + " не найдена");
      assert.ok(it.text.length > 20, "слишком короткий совет: " + it.text);
    }
  }
});

test("статистика сходится с содержимым", () => {
  const s = H.stats();
  assert.equal(s.topics, H.TOPICS.length);
  assert.equal(s.groups, H.GROUPS.length);
  assert.equal(s.steps, H.TOPICS.reduce((n, t) => n + t.steps.length, 0));
  assert.ok(s.topics >= 20 && s.steps >= s.topics * 2);
  assert.equal(H.title("cursor"), "Свой курсор");
  assert.equal(H.title("нет-такой"), "");
});

test("версия модуля пишется слитно, как у остальных движков", () => {
  assert.match(H.version, /^\d+\.\d+\.\d+-rev\w+$/);
});
