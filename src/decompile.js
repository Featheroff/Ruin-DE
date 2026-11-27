/*
 * Ruin DE — восстановление Java-кода из байткода.
 *
 * Это эвристика, а не полный декомпилятор: метод проходится по стеку операндов, выражения
 * собираются в строки, а переходы сворачиваются в if/else, while/do-while, try/catch,
 * switch и synchronized. То, что свернуть не удалось, печатается честными комментариями —
 * читаемо, но не обязано компилироваться. stats.gotos > 0 и notes — признак «смотри глазами».
 *
 * UMD: браузер получает RuinDE.decompile, Node — require("./decompile.js").
 */
(function (root, factory) {
  var api = factory(typeof module === "object" && module.exports ? require("./engine.js") : root.RuinDE);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) { root.RuinDE = root.RuinDE || {}; root.RuinDE.decompile = api.decompile; root.RuinDE.quoteJava = api.quoteJava; }
})(typeof globalThis !== "undefined" ? globalThis : this, function (E) {
  "use strict";

  /* ---------------------------------------------------------- именование */

  /** Классы, реально упомянутые в коде → импорты и правила сокращения имён. */
  function namer(cls) {
    var refs = Object.create(null);
    function add(name) {
      if (!name || !/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)+$/.test(name)) return;
      refs[name] = (refs[name] || 0) + 1;
    }
    function addText(type) {
      if (typeof type !== "string") return;
      String(type).replace(/[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+/g, function (s) { add(s); return s; });
    }
    add(cls.superName);
    cls.interfaces.forEach(add);
    if (cls.signature) { var cs = E.signature(cls.signature, false); if (!cs.error) { addText(cs.super); cs.interfaces.forEach(addText); } }
    function walkMember(m) {
      (m.throws || []).forEach(add);
      if (m.signature) { var ms = E.signature(m.signature, true); if (!ms.error) { ms.params.forEach(addText); addText(ms.ret); (ms.throws || []).forEach(add); } }
      if (!m.code) return;
      m.code.handlers.forEach(function (h) { add(h.catchType); });
      m.code.ins.forEach(function (ins) {
        var r = ins.ref;
        if (!r) return;
        if (r.owner && r.kind === "member") add(E.objName(r.owner));
        if (r.kind === "class") add(E.objName(r.text));
        if (r.kind === "indy" || r.kind === "dynamic") {
          var bsm = cls.bootstrap && cls.bootstrap[r.bsm];
          if (bsm) (bsm.args || []).forEach(function (a) { if (a.kind === "mh" && a.owner) add(E.objName(a.owner)); else if (a.kind === "class") add(E.objName(a.text)); });
        }
      });
    }
    cls.fields.forEach(function (f) {
      if (f.signature) { var fs = E.signature(f.signature, true); if (!fs.error) addText(fs.ret); }
      walkMember(f);
    });
    cls.methods.forEach(walkMember);

    // Пакет — сегменты с маленькой буквы, класс начинается с большой: Outer.Inner импортируется как Outer.
    function topLevel(fqn) {
      var parts = fqn.split("."), pkg = [];
      while (pkg.length < parts.length - 1 && /^[a-z]/.test(parts[pkg.length])) pkg.push(parts[pkg.length]);
      var top = parts.slice(0, pkg.length + 1).join(".");
      return { top: top, display: fqn.slice(top.length + 1) || parts[parts.length - 1] };
    }
    var byTop = Object.create(null), imports = [], rules = [];
    Object.keys(refs).forEach(function (fqn) { var t = topLevel(fqn); (byTop[t.top] = byTop[t.top] || []).push(fqn); });
    Object.keys(byTop).forEach(function (top) {
      var list = byTop[top], simple = top.split(".").pop();
      if (Object.keys(byTop).filter(function (k) { return k.split(".").pop() === simple; }).length > 1) return; // одноимённые — оставляем полностью
      if (top.indexOf("java.lang.") === 0 && top.split(".").length === 3) {
        list.forEach(function (fqn) { // java.lang импортировать не надо, но и писать целиком — не по-джавовски
          rules.push([new RegExp("(^|[^\\w.$])" + fqn.replace(/\$/g, "\\$") + "(?![\\w$])", "g"), "$1" + topLevel(fqn).display]);
        });
        return;
      }
      if (cls.pkg && top.indexOf(cls.pkg + ".") === 0 && top.split(".").length === cls.pkg.split(".").length + 1) {
        // Класс из того же пакета: import не нужен, но и целиком его писать не надо.
        list.forEach(function (fqn) {
          rules.push([new RegExp("(^|[^\\w.$])" + fqn.replace(/\$/g, "\\$") + "(?![\\w$])", "g"), "$1" + topLevel(fqn).display]);
        });
        return;
      }
      imports.push(top);
      list.forEach(function (fqn) {
        rules.push([new RegExp("(^|[^\\w.$])" + fqn.replace(/\$/g, "\\$") + "(?![\\w$])", "g"), "$1" + topLevel(fqn).display]);
      });
    });
    rules.sort(function (a, b) { return b[0].source.length - a[0].source.length; });
    imports.sort();
    return {
      imports: imports,
      short: function (type) {
        var s = String(type == null ? "" : type);
        for (var i = 0; i < rules.length; i++) s = s.replace(rules[i][0], rules[i][1]);
        return s;
      },
    };
  }

  function quoteJava(s) {
    var out = '"';
    for (var i = 0; i < s.length; i++) {
      var c = s[i], code = s.charCodeAt(i);
      if (c === '"') out += '\\"';
      else if (c === "\\") out += "\\\\";
      else if (c === "\n") out += "\\n";
      else if (c === "\r") out += "\\r";
      else if (c === "\t") out += "\\t";
      else if (c === "\b") out += "\\b";
      else if (c === "\f") out += "\\f";
      else if (code < 0x20 || (code >= 0x7f && code < 0xa0)) out += "\\u" + ("0000" + code.toString(16)).slice(-4);
      else out += c;
    }
    return out + '"';
  }

  /* --------------------------------------------------- метод: стек → операторы */

  function X(text, props) { var o = { text: text }; if (props) for (var k in props) o[k] = props[k]; return o; }
  var CMP_FN = { 0x94: "Long.compare", 0x95: "Float.compare", 0x96: "Float.compare", 0x97: "Double.compare", 0x98: "Double.compare" };

  /** Плоский проход по инструкциям [from, to) с заданным состоянием стека. */
  function simulate(list, from, to, st, ctx, m, cls, sub) {
    var short = ctx.short, notes = ctx.notes, lvt = (m.code && m.code.locals) || [];
    var handlerPc = {};
    if (!sub && m.code) m.code.handlers.forEach(function (h) { handlerPc[h.handler] = true; });
    var paramSlot = {};
    m.params.forEach(function (p) { paramSlot[p.slot] = p.name; });
    function varAt(slot, pc) {
      var best = null;
      for (var i = 0; i < lvt.length; i++) {
        var v = lvt[i];
        if (v.index === slot && v.start <= pc && pc < v.start + v.len && (!best || v.start > best.start)) best = v;
      }
      return best;
    }
    function localName(slot, pc, store) {
      if (slot === 0 && !m.static) return "this";
      var v = varAt(slot, pc) || (store ? varAt(slot, pc + 1) || varAt(slot, pc + 2) || varAt(slot, pc + 3) : null);
      return (v && v.name) || paramSlot[slot] || "var" + slot;
    }
    function localType(slot, pc, store) {
      var v = varAt(slot, pc) || (store ? varAt(slot, pc + 1) || varAt(slot, pc + 2) || varAt(slot, pc + 3) : null);
      return v ? E.typeOf(v.desc) : null;
    }
    function isBool(x) {
      if (!x) return false;
      if (x.bool) return true;
      for (var i = 0; i < lvt.length; i++) if (lvt[i].name === x.text && lvt[i].desc === "Z") return true;
      return false;
    }
    function pop() {
      if (st.stack.length) { var v = st.stack.pop(); if (v.at != null && v.at < st.minAt) st.minAt = v.at; return v; }
      st.bad++; return X("/*?*/", { unknown: true });
    }
    function peek(n) { return st.stack[st.stack.length - 1 - (n || 0)] || X("/*?*/", { unknown: true }); }
    function push(t) {
      var o = typeof t === "string" ? X(t) : t;
      if (o.at == null) o.at = st.minAt;
      st.stack.push(o);
    }
    function argsOf(desc) {
      var n = E.methodOf(desc).args.length, out = [];
      for (var i = 0; i < n; i++) out.unshift(pop().text);
      return out.join(", ");
    }
    function isVoid(desc) { return E.methodOf(desc).ret === "void"; }
    function ownerOf(r) { return E.objName(r.owner); }
    function fieldText(r) { var o = ownerOf(r); return o === cls.name ? r.name : short(o) + "." + r.name; }
    function stmt(text, pc) { st.S.push({ t: "stmt", text: text, pc: pc, start: st.minAt }); }
    function discard(x, pc) {
      // Результат вызова, который выбросили: вызов всё равно что-то делает — печатаем.
      if (!x || x.dup || x.unknown || x.literal || x.local || x.cmp || x.ex) return;
      if (/[A-Za-z_$)\]]\s*\(/.test(x.text) || /^new /.test(x.text)) stmt(x.text + ";", pc);
    }
    function cmpCond(x, op) { return "(" + x.a + " " + op + " " + x.b + ")"; }
    function wrapBool(text) {
      if (/\)\s*$/.test(text) && !/ [+\-*/%<>=&|^] /.test(text.slice(1, -1))) return text; // вызов или уже взятое в скобки выражение
      if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(text)) return text;
      return "(" + text + ")";
    }
    function condText(x, op) {
      if (x.cmp) return cmpCond(x, E.IF_COND[op]);
      if (op === 0xc6 || op === 0xc7) return "(" + x.text + " " + E.IF_COND[op] + " null)";
      if (isBool(x)) return op === 0x99 ? "!" + wrapBool(x.text) : op === 0x9a ? wrapBool(x.text) : "(" + x.text + " " + E.IF_COND[op] + " 0)";
      return "(" + x.text + " " + E.IF_COND[op] + " 0)";
    }
    function boolify(expr, type) {
      if (type !== "boolean") return expr;
      if (/^[01]$/.test(expr)) return expr === "1" ? "true" : "false";
      return expr.replace(/ \? 1 : 0\)/g, " ? true : false)").replace(/ \? 0 : 1\)/g, " ? false : true)");
    }
    function arrText(arr) {
      var n = arr.elems.length, parts = [];
      for (var i = 0; i < n; i++) { if (arr.elems[i] == null) return null; parts.push(arr.elems[i]); }
      return (arr.type ? "new " + arr.type + "[] " : "") + "{ " + parts.join(", ") + " }";
    }
    function refreshArr(arr) {
      var t = arrText(arr);
      if (t == null) return false;
      for (var i = 0; i < st.stack.length; i++) if (st.stack[i].arr === arr) st.stack[i].text = t;
      return true;
    }

    for (var k = from; k < to; k++) {
      var i = list[k], pc = i.off, op = i.op, r = i.ref;
      st.minAt = pc;
      if (handlerPc[pc]) st.stack = [X("/*exception*/", { unknown: true, ex: true, at: pc })];
      if (i.ternary) { // a ? b : c, собранный из ifgoto + двух значений
        var tx = pop(), tc = negate(condText(tx, i.op0)), a = i.ternary.a, b = i.ternary.b;
        var TRUE = { true: 1, 1: 1 }, FALSE = { false: 1, 0: 1 };
        if (TRUE[a] && FALSE[b]) push(tc);
        else if (FALSE[a] && TRUE[b]) push("!(" + tc + ")");
        else push("(" + tc + " ? " + a + " : " + b + ")");
        continue;
      }
      if (op === 0xc4) { // wide: тот же смысл, только индекс локала не влез в байт
        if (/load$/.test(i.sub)) push(X(localName(i.local, pc), { local: true }));
        else if (/store$/.test(i.sub)) { var wv = pop(); st.S.push({ t: "store", local: i.local, name: localName(i.local, pc, true), type: localType(i.local, pc, true), expr: wv.text, ex: !!wv.ex, pc: pc, start: st.minAt }); }
        else if (i.sub === "iinc") stmt(localName(i.local, pc) + (i.c >= 0 ? " += " + i.c : " -= " + (-i.c)) + ";", pc);
        else st.S.push({ t: "comment", text: "/* wide " + i.sub + " */", pc: pc, start: pc });
        continue;
      }
      switch (true) {
        case op === 0x00: break;
        case op === 0x01: push(X("null", { literal: true })); break;
        case (op >= 0x02 && op <= 0x08): push(X(String(op - 3), { literal: true })); break;
        case op === 0x09: push(X("0L", { literal: true })); break;
        case op === 0x0a: push(X("1L", { literal: true })); break;
        case (op >= 0x0b && op <= 0x0d): push(X((op - 0x0b) + ".0F", { literal: true })); break;
        case op === 0x0e: push(X("0.0D", { literal: true })); break;
        case op === 0x0f: push(X("1.0D", { literal: true })); break;
        case op === 0x10: case op === 0x11: push(X(String(i.c), { literal: true })); break;
        case (op >= 0x12 && op <= 0x14): push(X(literalOf(r, short), { literal: r.kind !== "class", bool: r.kind === "int" && false })); break;
        case (op >= 0x15 && op <= 0x2d): push(X(localName(i.local, pc), { local: true })); break;
        case (op >= 0x2e && op <= 0x35): { var ai = pop(), ao = pop(); push(ao.text + "[" + ai.text + "]"); break; }
        case (op >= 0x36 && op <= 0x4e): {
          var v = pop(), vt = localType(i.local, pc, true);
          st.S.push({ t: "store", local: i.local, name: localName(i.local, pc, true), type: vt, expr: boolify(v.text, vt), ex: !!v.ex, pc: pc, start: st.minAt });
          break;
        }
        case (op >= 0x4f && op <= 0x56): {
          var av = pop(), aidx = pop(), aarr = pop();
          if (aarr.arr && aarr.dup && /^\d+$/.test(aidx.text) && aarr.arr.elems) {
            aarr.arr.elems[Number(aidx.text)] = av.text;
            if (refreshArr(aarr.arr)) break;
          }
          stmt(aarr.text + "[" + aidx.text + "] = " + av.text + ";", pc);
          break;
        }
        case op === 0x57: discard(pop(), pc); break;
        case op === 0x58: discard(pop(), pc); discard(pop(), pc); break;
        case op === 0x59: { var d0 = peek(); push(X(d0.text, Object.assign({}, d0, { dup: true }))); break; }
        case op === 0x5a: { var a1 = pop(), b1 = pop(); push(b1); push(X(a1.text, Object.assign({}, a1, { dup: true }))); push(b1); break; }
        case op === 0x5b: { var a2 = pop(), b2 = pop(), c2 = pop(); push(c2); push(b2); push(X(a2.text, Object.assign({}, a2, { dup: true }))); push(c2); push(b2); break; }
        case op === 0x5c: { var p1 = peek(0), p2 = peek(1); push(p2); push(p1); break; }
        case op === 0x5d: { var q1 = pop(), q2 = pop(), q3 = pop(); push(q3); push(q2); push(X(q1.text, Object.assign({}, q1, { dup: true }))); push(q3); push(q2); break; }
        case op === 0x5e: { var w1 = pop(), w2 = pop(), w3 = pop(), w4 = pop(); push(w4); push(w3); push(X(w2.text, Object.assign({}, w2, { dup: true }))); push(X(w1.text, Object.assign({}, w1, { dup: true }))); push(w4); push(w3); break; }
        case op === 0x5f: { var s1 = pop(), s2 = pop(); push(X(s1.text, Object.assign({}, s1, { dup: true }))); push(X(s2.text, Object.assign({}, s2, { dup: true }))); break; }
        case E.BINARY[op] != null: { var rb = pop(), ra = pop(); push(X("(" + ra.text + " " + E.BINARY[op] + " " + rb.text + ")", { bool: op === 0x78 || op === 0x7a || op === 0x7c || op === 0x7e || op === 0x80 || op === 0x82 })); break; }
        case E.NEG[op] != null: { var rn = pop(); push("(-" + rn.text + ")"); break; }
        case E.CAST[op] != null: { var rc = pop(); push(X("(" + short(E.CAST[op]) + ") (" + rc.text + ")", {})); break; }
        case op === 0x84: stmt(localName(i.local, pc) + (i.c >= 0 ? " += " + i.c : " -= " + (-i.c)) + ";", pc); break;
        case CMP_FN[op] != null: { var cb = pop(), ca = pop(); push(X(CMP_FN[op] + "(" + ca.text + ", " + cb.text + ")", { cmp: true, a: ca.text, b: cb.text })); break; }
        case E.IF_COND[op] != null: {
          var x1 = pop(), br = condText(x1, op);
          st.S.push({ t: "ifgoto", branch: br, cond: negate(br), target: i.branch, pc: pc, start: st.minAt });
          break;
        }
        case E.CMP_COND[op] != null: {
          var b3 = pop(), a3 = pop(), cond3 = a3.cmp ? cmpCond(a3, E.CMP_COND[op]) : "(" + a3.text + " " + E.CMP_COND[op] + " " + b3.text + ")";
          st.S.push({ t: "ifgoto", branch: cond3, cond: negate(cond3), target: i.branch, pc: pc, start: st.minAt });
          break;
        }
        case op === 0xa7 || op === 0xc8: st.S.push({ t: "goto", target: i.branch, pc: pc, start: pc }); st.stack = []; break;
        case op === 0xa8 || op === 0xc9 || op === 0xa9: st.S.push({ t: "comment", text: "/* jsr/ret — устаревший стиль */", pc: pc, start: pc }); st.stack = []; break;
        case op === 0xaa || op === 0xab: {
          var sv = pop(), cases = [];
          var pairs = i.targets ? i.targets.map(function (t, n) { return { key: i.lo + n, target: t }; }) : (i.pairs || []);
          pairs.forEach(function (p) { cases.push({ key: p.key, target: p.target }); });
          st.S.push({ t: "switch", expr: sv.text, cases: cases, dflt: i.dflt, pc: pc, start: st.minAt });
          break;
        }
        case (op >= 0xac && op <= 0xb0): { var rv = pop(); st.S.push({ t: "return", expr: boolify(rv.text, m.ret), pc: pc, start: st.minAt }); st.stack = []; break; }
        case op === 0xb1: st.S.push({ t: "return", expr: null, pc: pc, start: pc }); st.stack = []; break;
        case op === 0xb2: push(X(fieldText(r), { bool: r.desc === "Z" })); break;
        case op === 0xb3: { var pv = pop(); stmt(fieldText(r) + " = " + boolify(pv.text, r.desc === "Z" ? "boolean" : "") + ";", pc); break; }
        case op === 0xb4: { var po = pop(); push(X(po.text + "." + r.name, { bool: r.desc === "Z" })); break; }
        case op === 0xb5: { var pf = pop(), po2 = pop(); stmt(po2.text + "." + r.name + " = " + boolify(pf.text, r.desc === "Z" ? "boolean" : "") + ";", pc); break; }
        case op === 0xb6 || op === 0xb9: {
          var cargs = argsOf(r.desc), obj = pop(), call = obj.text + "." + r.name + "(" + cargs + ")";
          if (isVoid(r.desc)) stmt(call + ";", pc); else push(X(call, { bool: /\)Z$/.test(r.desc) }));
          break;
        }
        case op === 0xb8: {
          var so = ownerOf(r), sargs = argsOf(r.desc), call2 = (so === cls.name ? "" : short(so) + ".") + r.name + "(" + sargs + ")";
          if (isVoid(r.desc)) stmt(call2 + ";", pc); else push(X(call2, { bool: /\)Z$/.test(r.desc) }));
          break;
        }
        case op === 0xb7: {
          var spO = ownerOf(r), spArgs = argsOf(r.desc), top = pop(), below = st.stack[st.stack.length - 1];
          if (r.name === "<init>" && top.uninit && top.uninit === spO) {
            var made = X("new " + short(spO) + "(" + spArgs + ")", { constructed: true });
            if (top.dup && below && below.uninit === spO) st.stack[st.stack.length - 1] = made; else push(made);
          } else if (r.name === "<init>") {
            if (spO === "java.lang.Object") { /* неявный super() */ }
            else if (spO === cls.name && top.text === "this") stmt("this(" + spArgs + ");", pc);
            else if (spO === cls.superName && top.text === "this") stmt("super(" + spArgs + ");", pc);
            else stmt("/* invokespecial */ " + top.text + ".<init>(" + spArgs + ");", pc);
          } else if (spO === cls.superName && top.text === "this") push(X("super." + r.name + "(" + spArgs + ")", {}));
          else if (spO === cls.name && top.text === "this") push(X(r.name + "(" + spArgs + ")", {}));
          else push(X(top.text + "." + r.name + "(" + spArgs + ")", {}));
          break;
        }
        case op === 0xba: push(X(indyText(cls, i, argsOf(r.desc), short, notes), {})); break;
        case op === 0xbb: push(X("new " + short(E.objName(r.text)), { uninit: E.objName(r.text) })); break;
        case op === 0xbc: { var n1 = pop(); push(X("new " + i.atype + "[" + n1.text + "]", { arr: { elems: [], type: i.atype } })); break; }
        case op === 0xbd: { var n2 = pop(); push(X("new " + short(E.objName(r.text)) + "[" + n2.text + "]", { arr: { elems: [], type: short(E.objName(r.text)) } })); break; }
        case op === 0xbe: { var n3 = pop(); push(n3.text + ".length"); break; }
        case op === 0xbf: { var tv = pop(); st.S.push({ t: "throw", expr: tv.text, pc: pc, start: st.minAt }); st.stack = []; break; }
        case op === 0xc0: { var cc = pop(); push(X("(" + short(E.objName(r.text)) + ") (" + cc.text + ")", {})); break; }
        case op === 0xc1: { var io = pop(); push(X("(" + io.text + " instanceof " + short(E.objName(r.text)) + ")", { bool: true })); break; }
        case op === 0xc2: st.S.push({ t: "monitor", enter: true, expr: pop().text, pc: pc, start: st.minAt }); break;
        case op === 0xc3: st.S.push({ t: "monitor", enter: false, expr: pop().text, pc: pc, start: st.minAt }); break;
        case op === 0xc5: { var dims = []; for (var q = 0; q < i.dim; q++) dims.unshift("[" + pop().text + "]"); push("new " + short(E.objName(r.text)) + dims.join("")); break; }
        default:
          st.S.push({ t: "comment", text: "/* " + E.insText(i) + " */", pc: pc, start: pc });
          notes.push("не разобрано: " + E.insText(i) + " в " + m.name);
      }
    }
  }

  // Троичный оператор: if → значение; goto K; else-значение; K. Обе ветки — только вычисления.
  function barrier(i) {
    if (i.ternary) return false;
    return (i.op >= 0x99 && i.op <= 0xae) || i.op === 0xbf || i.op === 0xc2 || i.op === 0xc3;
  }
  function evalPush(list, a, b, ctx, m, cls) {
    var st = { stack: [], S: [], bad: 0, minAt: 0 };
    simulate(list, a, b, st, ctx, m, cls, true);
    if (st.bad || st.stack.length !== 1 || st.S.some(function (x) { return x.t !== "store"; })) return null;
    return st.stack[0].text;
  }
  function findTernaries(work, ctx, m, cls) {
    for (var f = work.length - 1; f >= 0; f--) {
      var ins = work[f];
      if (E.IF_COND[ins.op] == null && E.CMP_COND[ins.op] == null) continue;
      var J = ins.branch;
      if (!(J > ins.off)) continue;
      var g = f + 1;
      while (g < work.length && !barrier(work[g])) g++;
      if (g >= work.length || !(work[g].op === 0xa7 || work[g].op === 0xc8)) continue;
      var K = work[g].branch;
      if (g + 1 >= work.length || work[g + 1].off !== J) continue;
      var k = g + 1;
      while (k < work.length && work[k].off < K && !barrier(work[k])) k++;
      if (k >= work.length || work[k].off !== K) continue;
      var a = evalPush(work, f + 1, g, ctx, m, cls), b = evalPush(work, g + 1, k, ctx, m, cls);
      if (!a || !b) continue;
      work.splice(f, k - f, { off: ins.off, op: -1, name: "ternary", ternary: { a: a, b: b }, op0: ins.op, len: work[k - 1].off + work[k - 1].len - ins.off });
    }
  }

  function methodBody(cls, m, ctx) {
    var work = m.code.ins.slice();
    findTernaries(work, ctx, m, cls);
    var st = { stack: [], S: [], bad: 0, minAt: 0 };
    simulate(work, 0, work.length, st, ctx, m, cls, false);
    if (st.bad) ctx.notes.push("стек ушёл в минус " + st.bad + " раз(а) в " + m.name + " — здесь нужны глаза");
    if (ctx.lines) {
      var lines = m.code.lines || [];
      st.S.forEach(function (s) {
        var ln = null;
        for (var n = 0; n < lines.length; n++) { if (lines[n].pc <= s.pc) ln = lines[n].line; else break; }
        s.line = ln;
      });
    }
    return st.S;
  }

  var NEG_OP = { "==": "!=", "!=": "==", "<": ">=", ">=": "<", ">": "<=", "<=": ">" };
  /** Отрицание условия для «if (cond) { … }»: ветка — переход при branch, тело — при её отрицании. */
  function negate(cond) {
    var m = /^\((.+?) (==|!=|<=|>=|<|>) (.+)\)$/s.exec(cond);
    if (m) return "(" + m[1] + " " + NEG_OP[m[2]] + " " + m[3] + ")";
    if (cond[0] === "!") return cond.slice(1);
    if (/^[A-Za-z_$][\w$]*$/.test(cond)) return "!" + cond;
    return "!(" + cond + ")";
  }

  function literalOf(r, short) {
    switch (r.kind) {
      case "string": return quoteJava(r.text);
      case "int": case "float": case "long": case "double": return r.text;
      case "class": return short(E.objName(r.text)) + ".class";
      case "mt": case "mh": case "dynamic": return "/* " + r.text + " */";
      default: return r.text != null ? String(r.text) : "/* " + (r.name || "?") + " */";
    }
  }

  /** invokedynamic: конкатенация строк → `"a" + x + "b"`, лямбда → `x -> Owner.impl(x)`. */
  function indyText(cls, ins, args, short, notes) {
    var r = ins.ref, bsm = cls.bootstrap && cls.bootstrap[r.bsm], parts = args ? splitArgs(args) : [];
    var recipeArg = bsm && (bsm.args || []).find(function (a) { return a.kind === "string"; });
    if (bsm && /StringConcatFactory/.test((bsm.ref && bsm.ref.owner) || "") && recipeArg) {
      var recipe = String(recipeArg.text).split("\u0001"), out = [];
      recipe.forEach(function (piece, k) {
        if (piece) out.push(quoteJava(piece));
        if (k < parts.length) out.push(wrapArg(parts[k]));
      });
      if (!out.length) return '""';
      return out.length === 1 ? out[0] : "(" + out.join(" + ") + ")";
    }
    var mh = bsm && (bsm.args || []).find(function (a) { return a.kind === "mh" && a.owner; });
    if (mh) {
      var n = E.methodOf(r.desc).args.length, names = [];
      for (var k = 0; k < n; k++) names.push("x" + k);
      var ps = n === 1 ? names[0] : "(" + names.join(", ") + ")", all = parts.concat(names), mo = E.objName(mh.owner), call;
      if (mh.kindName === "newInvokeSpecial") call = "new " + short(mo) + "(" + all.join(", ") + ")";
      else if (mh.kindName === "invokeStatic") call = (mo === cls.name ? "" : short(mo) + ".") + mh.name + "(" + all.join(", ") + ")";
      else { var recv = all.shift(); call = recv + "." + mh.name + "(" + all.join(", ") + ")"; }
      return "(" + ps + " -> " + call + "  /* " + short(mo) + "::" + mh.name + " */)";
    }
    notes.push("invokedynamic без разбора: " + r.text);
    return "/* " + r.name + ":" + r.desc + " */";
  }
  // Аргументы уже склеены в строку; развязываем по верхней запятой (внутри скобок/кавычек запятые не считаются).
  function splitArgs(s) {
    var out = [], depth = 0, q = null, cur = "";
    for (var i = 0; i < s.length; i++) {
      var c = s[i];
      if (q) { cur += c; if (c === "\\") { cur += s[++i]; continue; } if (c === q) q = null; continue; }
      if (c === '"' || c === "'") { q = c; cur += c; continue; }
      if (c === "(" || c === "[") depth++;
      if (c === ")" || c === "]") depth--;
      if (c === "," && depth === 0) { out.push(cur.trim()); cur = ""; continue; }
      cur += c;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  function wrapArg(text) {
    if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(text)) return text;
    if (/^-?\d+(\.\d+)?[LFD]?$|^".*"$/.test(text)) return text;
    if (/^\([^()*\/%-]*\)$/.test(text) && !/ [+\-] /.test(text.slice(1, -1))) return text;
    return "(" + text + ")";
  }

  /* ----------------------------------------------------------- структурирование */

  /** Индекс первого оператора с pc ≥ нужного (для меток переходов) или start ≥ нужного (для диапазонов try). */
  function idxAt(S, pc) { for (var i = 0; i < S.length; i++) if (S[i].pc >= pc) return i; return S.length; }
  function idxStart(S, pc) { for (var i = 0; i < S.length; i++) if ((S[i].start != null ? S[i].start : S[i].pc) >= pc) return i; return S.length; }
  function noFall(s) { return s && (s.t === "goto" || s.t === "return" || s.t === "throw" || (s.t === "loop" && s.cond == null)); }
  function terminal(s) { return s && /^(return|throw|break|continue)$/.test(s.t); }
  /** Ведёт ли какой-нибудь переход извне [lo,hi] в диапазон индексов [from,to). */
  function jumpsIn(S, from, to, lo, hi) {
    var a = S[from] ? S[from].pc : Infinity, b = S[to] ? S[to].pc : (S[S.length - 1].pc + 1);
    for (var k = 0; k < S.length; k++) {
      var t = S[k].target;
      if (t == null || t < a || t >= b) continue;
      if (k < lo || k > hi) return true;
    }
    return false;
  }
  function hasNextCond(c, name) { // "!it.hasNext()", "it.hasNext()", "!java.lang.Boolean.valueOf(it.hasNext())"
    var t = cd(c);
    if (t.charAt(0) === "!") t = cd(t.slice(1));
    return t === name + ".hasNext()" || t === "java.lang.Boolean.valueOf(" + name + ".hasNext())" || t === "Boolean.valueOf(" + name + ".hasNext())";
  }
  function cd(t) { // лишние внешние скобки: "((a) && (b))" → "(a) && (b)"
    var s = String(t == null ? "" : t).trim(), guard = 0;
    while (guard++ < 8 && s.length > 1 && s.charAt(0) === "(") {
      var d = 0, whole = false;
      for (var i = 0; i < s.length; i++) {
        var ch = s.charAt(i);
        if (ch === "(") d++;
        else if (ch === ")" && !--d) { whole = i === s.length - 1; break; }
      }
      if (!whole) break;
      s = s.slice(1, -1).trim();
    }
    return s;
  }

  /** Тип локальной переменной, когда LocalVariableTable нет (класс собран без -g). */
  function inferType(expr) {
    var t = String(expr == null ? "" : expr).trim(), m;
    if (!t || t.charAt(0) === "/" || /^(this|super)$/.test(t)) return null;
    if (/^"/.test(t)) return "String";
    if (/^(true|false)$/.test(t)) return "boolean";
    if (/^-?\d+$/.test(t)) return "int";
    if (/^-?[\d.]+[fF]$/.test(t)) return "float";
    if (/^-?\d+[dD]$/.test(t) || /^-?\d*\.\d+$/.test(t)) return "double";
    if (/^-?\d+[lL]$/.test(t)) return "long";
    if (/^-?[A-Z_]+$/.test(t)) return null;
    if ((m = /^new ([\w$.]+)\(/.exec(t))) return m[1];
    if ((m = /^new ([\w$.]+)\[\] \{/.exec(t))) return m[1] + "[]";
    if ((m = /^new ([\w$.]+)\[/.exec(t))) return m[1] + "[]";
    return null;
  }

  function renameAll(node, from, to) {
    if (!node) return node;
    if (Array.isArray(node)) { node.forEach(function (n) { renameAll(n, from, to); }); return node; }
    var re = new RegExp("(^|[^\\w$.])" + from + "(?![\\w$])", "g");
    ["text", "expr", "cond", "branch"].forEach(function (k) { if (typeof node[k] === "string") node[k] = node[k].replace(re, "$1" + to); });
    ["then", "els", "body", "catches", "blocks"].forEach(function (k) { if (node[k]) renameAll(node[k], from, to); });
    return node;
  }

  /**
   * Плоский список операторов → дерево. breakable = «мы внутри цикла или switch»: только тогда
   * переход вперёд за пределы массива — это break, а не непонятный goto.
   */
  function structure(S, ctx, m, breakable, loopTail) {
    if (!S.length) return S;

    // try/catch (и synchronized): внутренние диапазоны первыми, чтобы внешние уже видели готовый узел.
    if (m.code && m.code.handlers.length) {
      ctx.consumed = ctx.consumed || {};
      var groups = {};
      m.code.handlers.forEach(function (h) { var key = h.start + ":" + h.end; (groups[key] = groups[key] || []).push(h); });
      Object.keys(groups).sort(function (a, b) { var pa = a.split(":"), pb = b.split(":"); return pa[0] - pb[0] || Number(pa[1]) - Number(pb[1]); }).forEach(function (key) {
        if ((ctx.consumed || {})[key]) return; // этот диапазон уже свернулся вложенным structure()
        var hs = groups[key], h = hs[0];
        var iStart = idxStart(S, h.start), iEnd = idxStart(S, h.end);
        // Тело есть, а обработчика в этом срезе нет (или тело целиком в чужом срезе) — молча пропускаем.
        if (iStart >= iEnd || iEnd > S.length || iStart >= S.length) return;
        var catches = [], after = iEnd, ok = true;
        hs.forEach(function (hh) {
          var ih = idxAt(S, hh.handler);
          if (ih >= S.length) { ok = null; return; }
          if (ih < iEnd) { ok = false; return; }
          // Сразу после тела стоит переход на «после try»: пустой обработчик лежит между ними.
          var limit = S.length, exitGoto = S[iEnd];
          if (exitGoto.t === "goto" && exitGoto.target > exitGoto.pc) { var join = idxAt(S, exitGoto.target); if (join > iEnd && ih < join) limit = join; }
          var j = ih, g = -1, body;
          while (j < limit && S[j].t !== "return" && S[j].t !== "throw" &&
                 !(S[j].t === "goto" && !isJoin(S, hh.handler, j))) j++;
          if (j >= limit && limit < S.length) { body = S.slice(ih, limit); after = Math.max(after, limit); }
          else if (j >= S.length) { ok = false; return; }
          else {
            var absorb = false;
            if (S[j].t === "goto") {
              g = idxAt(S, S[j].target);
              if (g < iEnd) { ok = false; return; }
              // «после try» = следующая инструкция; если в зазоре есть код, куда ведут переходы снаружи, try не тянется до него.
              absorb = g <= j + 1 || !jumpsIn(S, j + 1, g, iStart, j);
            }
            body = S.slice(ih, S[j].t === "goto" ? j : j + 1);
            after = Math.max(after, absorb && g > j ? g : (S[j].t === "goto" ? j : j + 1));
          }
          var raw = S.slice(ih, ih + body.length);
          if (!body.length) body = [{ t: "comment", text: "/* пусто */", pc: hh.handler, start: hh.handler }];
          // synchronized (x) { … }: обработчик «любое исключение» = monitorexit + athrow.
          var stripped = raw.filter(function (s) { return s.t !== "store" && s.t !== "comment"; });
          if (hs.length === 1 && !hh.catchType && S[iStart].t === "monitor" && S[iStart].enter && stripped.length === 2 &&
              stripped[0].t === "monitor" && !stripped[0].enter && stripped[0].expr === S[iStart].expr && stripped[1].t === "throw") {
            var lock = S[iStart].expr;
            ctx.consumed[key] = true; // вложенный try больше не разбирать
            S.splice(iStart, after - iStart, { t: "sync", expr: lock, body: structure(S.slice(iStart + 1, iEnd), ctx, m, breakable, loopTail), pc: S[iStart].pc, start: S[iStart].start });
            ok = null;
            return;
          }
          var exName = null;
          for (var q = 0; q < body.length; q++) if (body[q].t === "store" && body[q].ex) { exName = body[q].name; body.splice(q, 1); break; }
          var cbody = structure(body, ctx, m, breakable, loopTail);
          var param = exName && !/^var\d+$/.test(exName) ? exName : "e" + (ctx.catchN++);
          if (param !== exName && exName) renameAll(cbody, exName, param);
          catches.push({ type: hh.catchType, param: param, body: cbody });
        });
        if (ok === null) return;
        if (!ok) { ctx.notes.push("try/catch в " + m.name + " не свёрнут (обработчики переплетены)"); return; }
        ctx.consumed[key] = true; // вложенный try больше не разбирать
        S.splice(iStart, after - iStart, { t: "try", body: structure(S.slice(iStart, iEnd), ctx, m, breakable, loopTail), catches: catches, pc: S[iStart].pc, start: S[iStart].start });
      });
    }

    // Циклы — с последнего обратного перехода, чтобы continue внутри не приняли за конец цикла.
    for (var guard = 0; guard < 2000; guard++) {
      var best = -1;
      for (var i2 = 0; i2 < S.length; i2++) if ((S[i2].t === "goto" || S[i2].t === "ifgoto") && S[i2].target < S[i2].pc) best = i2;
      if (best < 0) break;
      var bt = idxAt(S, S[best].target), node;
      if (bt >= best) { ctx.notes.push("обратный переход за пределы тела в " + m.name); S[best] = { t: "comment", text: "/* → L" + S[best].target + " */", pc: S[best].pc, start: S[best].pc }; continue; }
      if (S[best].t === "goto") {
        var cond = null, bodyFrom = bt;
        if (S[bt].t === "ifgoto" && S[bt].target > S[bt].pc && idxAt(S, S[bt].target) === best + 1) { cond = S[bt].cond; bodyFrom = bt + 1; }
        var lbody = structure(S.slice(bodyFrom, best), ctx, m, true, { pc: S[best].pc, target: S[best].target, head: S[bt].pc });
        var tail = lbody[lbody.length - 1];
        if (cond == null && tail && tail.t === "ifbreak") node = { t: "dowhile", cond: negate(tail.cond), body: lbody.slice(0, -1), pc: S[bt].pc, start: S[bt].start };
        else node = { t: "loop", cond: cond, body: lbody, pc: S[bt].pc, start: S[bt].start };
      } else {
        node = { t: "dowhile", cond: S[best].branch, body: structure(S.slice(bt, best), ctx, m, true, { pc: S[best].pc, target: S[best].target, head: S[bt].pc }), pc: S[bt].pc, start: S[bt].start };
      }
      S.splice(bt, best - bt + 1, node);
    }

    // if/else, break/continue и всё, что осталось.
    var out = [], i3 = 0;
    while (i3 < S.length) {
      var s = S[i3];
      if (s.t === "ifgoto") {
        if (s.target < s.pc) { out.push({ t: "ifcontinue", cond: s.cond, pc: s.pc, start: s.start }); i3++; continue; }
        var tIdx = idxAt(S, s.target), beyond = tIdx >= S.length, next = S[i3 + 1];
        var then = S.slice(i3 + 1, tIdx), last = then[then.length - 1];
        if (loopTail && !then.length && s.target === loopTail.pc) { // «if (cond) continue;» — тело пустое, переход прямо в хвост цикла
          out.push({ t: "ifcontinue", cond: s.branch, pc: s.pc, start: s.start }); i3++; continue;
        }
        if (beyond && loopTail && s.target === loopTail.pc) { // ветка уходит в хвост цикла — это просто конец if-блока
          out.push({ t: "if", cond: s.cond, then: structure(then, ctx, m, breakable, loopTail), els: null, pc: s.pc, start: s.start });
          i3 += 1 + then.length;
          continue;
        }
        // if (a && b) → два условных перехода на одну метку
        if (then.length === 1 && then[0].t === "ifgoto" && then[0].target === s.target) {
          S[i3] = { t: "ifgoto", branch: "(" + s.branch + " || " + then[0].branch + ")", cond: "(" + s.cond + " && " + then[0].cond + ")", target: s.target, pc: s.pc, start: s.start };
          S.splice(i3 + 1, 1);
          continue;
        }
        if (beyond && next && next.t === "goto" && idxAt(S, next.target) >= S.length) {
          if (breakable) out.push({ t: "ifbreak", cond: s.branch, pc: s.pc, start: s.start });
          else { out.push({ t: "comment", text: "/* if (" + s.branch + ") → L" + s.target + " */", pc: s.pc, start: s.start }); out.push({ t: "goto", target: next.target, pc: next.pc, start: next.pc }); ctx.stats.gotos++; }
          i3 += 2; continue;
        }
        if (beyond && (!next || next.t !== "goto") && breakable) { out.push({ t: "ifbreak", cond: s.branch, pc: s.pc, start: s.start }); i3++; continue; }
        if (then.length === 1 && last.t === "goto" && loopTail && last.target === loopTail.pc) {
          out.push({ t: "ifcontinue", cond: s.branch, pc: s.pc, start: s.start }); i3 = tIdx; continue;
        }
        if (then.length === 1 && last.t === "goto" && idxAt(S, last.target) >= S.length && breakable) {
          out.push({ t: "ifbreak", cond: s.branch, pc: s.pc, start: s.start }); i3 = tIdx; continue;
        }
        if (last && last.t === "goto" && last.target > last.pc) {
          var g2 = idxAt(S, last.target);
          if (g2 >= tIdx) {
            out.push({ t: "if", cond: s.cond, then: structure(then.slice(0, -1), ctx, m, breakable, loopTail), els: structure(S.slice(tIdx, g2), ctx, m, breakable, loopTail), pc: s.pc, start: s.start });
            i3 = g2;
            continue;
          }
        }
        out.push({ t: "if", cond: s.cond, then: structure(then, ctx, m, breakable, loopTail), els: null, pc: s.pc, start: s.start });
        i3 = Math.max(tIdx, i3 + 1);
        continue;
      }
      if (s.t === "goto") {
        var gi = idxAt(S, s.target);
        if (s.target < s.pc || (loopTail && s.target === loopTail.pc)) out.push({ t: "continue", pc: s.pc, start: s.start });
        else if (gi === i3 + 1) { /* переход на следующую строку */ }
        else if (gi >= S.length && breakable) out.push({ t: "break", pc: s.pc, start: s.start });
        else if (gi < S.length) { S[gi].label = true; out.push({ t: "goto", target: s.target, pc: s.pc, start: s.start }); ctx.stats.gotos++; }
        else { out.push({ t: "goto", target: s.target, pc: s.pc, start: s.start }); ctx.stats.gotos++; }
        i3++;
        continue;
      }
      if (s.t === "switch") {
        var sw = structureSwitch(S, i3, s, ctx, m, breakable, loopTail);
        if (sw) { out.push(sw.node); i3 = sw.next; continue; }
        ctx.stats.gotos++;
      }
      if (s.t === "monitor" && !s.enter) { out.push({ t: "comment", text: "/* monitorexit — путь исключения */", pc: s.pc, start: s.start }); i3++; continue; }
      out.push(s);
      i3++;
    }
    return out;
  }

  /** Точка, куда входит условный переход изнутри диапазона, — это стык веток, а не конец блока. */
  function isJoin(S, from, upto) {
    var g = idxAt(S, S[upto].target);
    for (var i = from; i < upto; i++) if (S[i].t === "ifgoto" && idxAt(S, S[i].target) === g) return true;
    return false;
  }

  /** switch: тела case идут следом за инструкцией и заканчиваются переходом на общий выход. */
  function structureSwitch(S, at, s, ctx, m, breakable, loopTail) {
    var order = [], map = {};
    s.cases.forEach(function (c) { if (map[c.target] == null) { map[c.target] = 1; order.push(c.target); } });
    if (map[s.dflt] == null) { map[s.dflt] = 1; order.push(s.dflt); }
    order.sort(function (a, b) { return a - b; });
    var starts = order.map(function (t) { return idxAt(S, t); });
    if (Math.min.apply(null, starts) <= at) return null;
    for (var c0 = at + 1; c0 < Math.min.apply(null, starts); c0++) if (S[c0].t !== "comment") return null;
    var first = Math.min.apply(null, starts), last = starts[starts.length - 1], e = -1;
    for (var cand = last + 1; cand <= S.length; cand++) {
      if (!noFall(S[cand - 1])) continue;
      if (cand < S.length && isJoin(S, first, cand)) continue;
      var jumpPast = false;
      for (var i = first; i < cand; i++) if ((S[i].t === "goto" || S[i].t === "ifgoto") && idxAt(S, S[i].target) > cand) { jumpPast = true; break; }
      if (!jumpPast) { e = cand; break; }
    }
    if (e < 0) return null;
    var exitPc = e < S.length ? S[e].pc : Infinity;
    var blocks = [];
    for (var k = 0; k < order.length; k++) {
      var a = starts[k], b = k + 1 < order.length ? starts[k + 1] : e;
      var body = structure(S.slice(a, b), ctx, m, true, loopTail);
      // Завершающий break на общий выход — нормальный конец case.
      if (body.length && body[body.length - 1].t === "goto" && body[body.length - 1].target >= exitPc) body[body.length - 1] = { t: "break", pc: body[body.length - 1].pc, start: body[body.length - 1].start };
      blocks.push({ target: order[k], body: body });
    }
    return { node: { t: "switch2", expr: s.expr, cases: s.cases, dflt: s.dflt, blocks: blocks, pc: s.pc, start: s.start }, next: e };
  }

  /* ------------------------------------------------------------- печать */

  function render(S, ctx, ind, out) {
    var pad = new Array(ind + 1).join("    ");
    S.forEach(function (s) {
      var c = ctx.lines && s.line != null ? "  // строка " + s.line : "";
      if (s.label) out.push(pad + "L" + s.pc + ":");
      switch (s.t) {
        case "stmt": out.push(pad + s.text + c); break;
        case "comment": out.push(pad + s.text); break;
        case "store": {
          var ty = s.type || inferType(s.expr);
          var declare = s.forceDecl || (!ctx.declared[s.name] && ty && s.name !== "this" && !/^e\d+$/.test(s.name));
          if (declare) {
            ctx.declared[s.name] = true;
            var tn = ctx.short(ty), ex = s.expr;
            if (/\[\]$/.test(tn)) ex = ex.replace(/^new [\w$.<>\[\]]+\[\]\s+/, ""); // String[] a = { "x" }
            out.push(pad + tn + " " + s.name + " = " + ex + ";" + c);
          } else out.push(pad + s.name + " = " + s.expr + ";" + c);
          break;
        }
        case "foreach": {
          var v0 = s.body[0];
          out.push(pad + "for (" + ctx.short(v0.type || "Object") + " " + v0.name + " : " + s.expr + ") {" + c);
          render(s.body.slice(1), ctx, ind + 1, out);
          out.push(pad + "}");
          ctx.stats.loops++;
          break;
        }
        case "return": out.push(pad + (s.expr == null ? "return;" : "return " + s.expr + ";") + c); break;
        case "throw": out.push(pad + "throw " + s.expr + ";" + c); break;
        case "break": out.push(pad + "break;" + c); break;
        case "continue": out.push(pad + "continue;" + c); break;
        case "ifbreak": out.push(pad + "if (" + cd(s.cond) + ") break;" + c); break;
        case "ifcontinue": out.push(pad + "if (" + cd(s.cond) + ") continue;" + c); break;
        case "if": {
          if (!s.then.length && !(s.els && s.els.length)) { // ветка пуста: значение уже вобрало в себя условие ниже
            out.push(pad + "if (" + cd(s.cond) + ") { /* пусто: условие вошло в выражение */ }" + c);
            break;
          }
          out.push(pad + "if (" + cd(s.cond) + ") {" + c);
          render(s.then, ctx, ind + 1, out);
          if (s.els && s.els.length) {
            if (s.els.length === 1 && s.els[0].t === "if") { // else if
              var tmp = [];
              render(s.els, ctx, ind, tmp);
              out.push(pad + "} else " + tmp[0].slice(pad.length));
              for (var ti = 1; ti < tmp.length - 1; ti++) out.push(tmp[ti]); // последнюю "}" закроет наш if
            } else { out.push(pad + "} else {"); render(s.els, ctx, ind + 1, out); }
          }
          out.push(pad + "}");
          break;
        }
        case "loop": out.push(pad + "while (" + cd(s.cond || "true") + ") {" + c); render(s.body, ctx, ind + 1, out); out.push(pad + "}"); ctx.stats.loops++; break;
        case "dowhile": out.push(pad + "do {" + c); render(s.body, ctx, ind + 1, out); out.push(pad + "} while (" + cd(s.cond) + ");"); ctx.stats.loops++; break;
        case "try": {
          out.push(pad + "try {" + c);
          render(s.body, ctx, ind + 1, out);
          s.catches.forEach(function (cc) {
            out.push(pad + "} catch (" + (cc.type ? ctx.short(cc.type) : "Throwable") + " " + cc.param + ") {");
            render(cc.body, ctx, ind + 1, out);
          });
          out.push(pad + "}");
          ctx.stats.tries++;
          break;
        }
        case "sync": out.push(pad + "synchronized (" + s.expr + ") {"); render(s.body, ctx, ind + 1, out); out.push(pad + "}"); break;
        case "switch2": {
          out.push(pad + "switch (" + s.expr + ") {" + c);
          var previousFall = false;
          s.blocks.forEach(function (b) {
            var keys = s.cases.filter(function (cc) { return cc.target === b.target; }).map(function (cc) { return "case " + cc.key + ":"; });
            if (b.target === s.dflt) keys.push("default:");
            if (previousFall && keys.length) out.push(pad + "    // fall through");
            out.push(pad + "    " + keys.join(" "));
            render(b.body, ctx, ind + 2, out);
            previousFall = !b.body.length || !terminal(b.body[b.body.length - 1]);
          });
          out.push(pad + "}");
          ctx.stats.switches++;
          break;
        }
        case "switch": out.push(pad + "switch (" + s.expr + ") { /* ветки → метки */ }"); break;
        case "monitor": out.push(pad + "/* monitor " + (s.enter ? "enter" : "exit") + " " + s.expr + " */"); break;
        case "goto": out.push(pad + "/* → L" + s.target + " */"); break;
        default: out.push(pad + "/* " + s.t + " */");
      }
    });
  }

  /* ------------------------------------------------------------- класс целиком */

  function cleanMods(access) {
    return String(access || "").replace(/\/\*[^*]*\*\//g, "").replace(/\s+/g, " ").trim();
  }

  function decompile(cls, options) {
    var opt = options || {}, notes = [];
    var nm = namer(cls);
    var ctx = { short: nm.short, notes: notes, declared: {}, catchN: 0, lines: !!opt.lineNumbers, stats: { loops: 0, tries: 0, switches: 0, gotos: 0 } };
    var out = [];
    out.push("// " + (opt.brand || "Ruin DE " + E.version) + " — эвристическое восстановление: для чтения, не для компиляции.");
    if (opt.source) out.push("// источник: " + opt.source);
    out.push("// " + cls.name + " · Java " + cls.java + " (class " + cls.major + "." + cls.minor + ") · " + cls.bytes + " байт" + (cls.sourceFile ? " · из " + cls.sourceFile : ""));
    out.push("");
    if (cls.pkg) { out.push("package " + cls.pkg + ";"); out.push(""); }
    if (nm.imports.length) { out.push(nm.imports.map(function (i) { return "import " + i + ";"; }).join("\n")); out.push(""); }
    out.push(classHeader(cls, ctx));
    var body = [];
    var enumConsts = cls.fields.filter(function (f) { return f.flags & 0x4000; });
    var fields = cls.fields.filter(function (f) { return !(f.flags & 0x4000) && !f.synthetic; });
    if (enumConsts.length) { body.push("    " + enumConsts.map(function (f) { return f.name; }).join(", ") + ";"); body.push(""); }
    fields.forEach(function (f) { body.push("    " + fieldDecl(f, ctx)); });
    if (fields.length) body.push("");
    var refs = referencedNames(cls);
    var methods = cls.methods.filter(function (m) { return (!m.synthetic || refs[m.name]) && !(cls.isEnum && (m.name === "<clinit>" || m.name === "values" || m.name === "valueOf")); });
    methods.forEach(function (m) { body.push(methodDecl(cls, m, ctx)); body.push(""); });
    var text = out.join("\n") + "\n" + body.join("\n").replace(/\n{3,}/g, "\n\n").replace(/\n+$/, "\n") + "}";
    if (notes.length) text += "\n// --- заметки декомпилятора ---\n" + notes.map(function (n) { return "// " + n; }).join("\n");
    return { text: text + "\n", notes: notes, stats: ctx.stats, imports: nm.imports };
  }

  function classHeader(cls, ctx) {
    var ann = cls.annotations.map(function (a) { return ctx.short(E.annotationText(a)); });
    if (cls.deprecated) ann.unshift("@Deprecated");
    var sig = cls.signature ? E.signature(cls.signature, false) : null;
    if (sig && sig.error) sig = null;
    var tp = sig ? String(sig.typeParams || "").trim() : "";
    var kind = cls.isAnnotationType ? "@interface" : cls.isInterface ? "interface" : cls.isEnum ? "enum" : "class";
    var mods = cleanMods(cls.access).replace(/\b(class|interface|@interface|enum)\b/g, "").replace(/\s+/g, " ").trim();
    var head = ann.map(function (a) { return a + "\n"; }).join("");
    if (cls.record) {
      var comps = (cls.record.components || []).map(function (c) { return ctx.short(E.typeOf(c.desc)) + " " + c.name; });
      head += (mods ? mods + " " : "") + "record " + cls.simple + "(" + comps.join(", ") + ")";
    } else head += (mods ? mods + " " : "") + kind + " " + cls.simple + (tp ? " " + tp : "");
    var ext = sig ? sig.super : cls.superName;
    if (!cls.record && ext && ext !== "java.lang.Object" && !cls.isEnum && !cls.isAnnotationType && !cls.isInterface) head += " extends " + ctx.short(ext);
    var ifaces = sig ? sig.interfaces : cls.interfaces;
    if (ifaces.length && !cls.isEnum && !cls.isAnnotationType) head += (cls.isInterface ? " extends " : " implements ") + ifaces.map(function (i) { return ctx.short(i); }).join(", ");
    return head + " {";
  }

  function fieldDecl(f, ctx) {
    var ann = (f.annotations || []).map(function (a) { return ctx.short(E.annotationText(a)); });
    if (f.deprecated) ann.push("@Deprecated");
    var sig = f.signature ? E.signature(f.signature, true) : null;
    var type = sig && !sig.error && sig.ret ? sig.ret : f.type;
    var line = (ann.length ? ann.join(" ") + " " : "") + cleanMods(f.access) + " " + ctx.short(type) + " " + f.name;
    if (f.constant) line += " = " + (f.constant.kind === "string" ? quoteJava(f.constant.text) : f.constant.kind === "class" ? ctx.short(E.objName(f.constant.text)) + ".class" : f.constant.text);
    return line + ";";
  }

  function methodDecl(cls, m, ctx) {
    var ann = (m.annotations || []).map(function (a) { return ctx.short(E.annotationText(a)); });
    if (m.deprecated) ann.push("@Deprecated");
    var sig = m.signature ? E.signature(m.signature, true) : null;
    if (sig && sig.error) sig = null;
    var mods = cleanMods(m.access);
    var params = m.params.map(function (p, k) {
      var pa = ((m.parameterAnnotations || [])[k] || []).map(function (a) { return ctx.short(E.annotationText(a)) + " "; }).join("");
      var type = sig && sig.params[k] != null ? sig.params[k] : p.type;
      var arr = "";
      if (m.flags & 0x0080 && k === m.params.length - 1 && /\[\]$/.test(type)) { type = type.slice(0, -2); arr = "..."; }
      return pa + ctx.short(type) + arr + " " + p.name;
    });
    var ret = sig ? sig.ret : m.ret;
    var tp = sig && sig.typeParams ? String(sig.typeParams).trim() + " " : "";
    var isCtor = m.name === "<init>", isStatic = m.name === "<clinit>";
    var head = ann.map(function (a) { return "    " + a + "\n"; }).join("");
    head += "    " + (isStatic ? "static" : (mods ? mods + " " : "") + tp + (isCtor ? "" : ctx.short(ret) + " ") + (isCtor ? cls.simple : m.name)) + "(" + (isStatic ? "" : params.join(", ")) + ")";
    var thr = sig && sig.throws && sig.throws.length ? sig.throws : (m.throws || []);
    if (thr.length && !isStatic) head += " throws " + thr.map(ctx.short).join(", ");
    if (!m.code) return head + ";" + (m.defaultValue ? " // default " + (m.defaultValue.text != null ? m.defaultValue.text : "") : "");
    ctx.declared = {};
    ctx.consumed = {};
    m.params.forEach(function (p) { ctx.declared[p.name] = true; });
    var tree = foreachPass(structure(methodBody(cls, m, ctx), ctx, m, false));
    if (tree.length && tree[tree.length - 1].t === "return" && tree[tree.length - 1].expr == null) tree.pop(); // неявный return в конце
    var lines = [];
    render(tree, ctx, 2, lines);
    return head + " {\n" + (lines.length ? lines.join("\n") + "\n" : "") + "    }";
  }

  var NEXT_RE = /^(?:\(([^()]+)\) )?\(?([\w$.]+)\.(next|hasNext)\(\)\)?$/;
  /** while по итератору или по индексу → for (T x : коллекция). */
  function foreachPass(nodes) {
    if (!nodes) return nodes;
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      ["then", "els", "body"].forEach(function (k) { if (n[k]) n[k] = foreachPass(n[k]); });
      if (n.catches) n.catches.forEach(function (c) { c.body = foreachPass(c.body); });
      if (n.blocks) n.blocks.forEach(function (b) { b.body = foreachPass(b.body); });
    }
    for (i = 0; i < nodes.length; i++) {
      n = nodes[i];
      if (n.t !== "loop" || !n.body.length) continue;
      var it = nodes[i - 1], first = n.body[0];
      if (it && it.t === "store" && /\.iterator\(\)$/.test(it.expr) && hasNextCond(n.cond, it.name) && first.t === "store" && first.expr.indexOf(it.name + ".next()") >= 0) {
        var mm = NEXT_RE.exec(first.expr);
        if (mm) {
          first.forceDecl = true;
          if (!first.type && mm[1]) first.type = mm[1];
          nodes.splice(i - 1, 2, { t: "foreach", expr: it.expr.replace(/\.iterator\(\)$/, ""), body: n.body, pc: n.pc, start: it.start });
          i--;
          continue;
        }
      }
      var s1 = nodes[i - 3], s2 = nodes[i - 2], s3 = nodes[i - 1], lastS = n.body[n.body.length - 1];
      if (s1 && s1.t === "store" && s2 && s2.t === "store" && s3 && s3.t === "store" && s2.expr === s1.name + ".length" && s3.expr === "0" &&
          n.cond === "(" + s3.name + " < " + s2.name + ")" && first.t === "store" && lastS.t === "stmt" && lastS.text === s3.name + " += 1;") {
        var ma = /^(?:\(([^()]+)\) )?\(?([\w$.]+)\[(\w+)\]\)?$/.exec(first.expr);
        if (ma && ma[2] === s1.name && ma[3] === s3.name) {
          first.forceDecl = true;
          if (!first.type && ma[1]) first.type = ma[1];
          nodes.splice(i - 3, 4, { t: "foreach", expr: s1.expr, body: n.body.slice(0, -1), pc: n.pc, start: s1.start });
          i -= 3;
        }
      }
    }
    return nodes;
  }

  function referencedNames(cls) {
    var map = {};
    cls.methods.forEach(function (m) {
      if (!m.code) return;
      m.code.ins.forEach(function (ins) {
        if (ins.ref && ins.ref.owner === cls.internal && ins.ref.name) map[ins.ref.name] = 1;
        if (ins.ref && ins.ref.kind === "indy") {
          var bsm = cls.bootstrap && cls.bootstrap[ins.ref.bsm];
          if (bsm && bsm.args[0] && bsm.args[0].owner && E.objName(bsm.args[0].owner) === cls.name && bsm.args[0].name) map[bsm.args[0].name] = 1;
        }
      });
    });
    return map;
  }

  return { decompile: decompile, namer: namer, quoteJava: quoteJava, _dbg: { methodBody: methodBody, structure: structure } };
});
