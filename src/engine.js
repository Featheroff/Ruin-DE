/*
 * Ruin DE — движок.
 *
 * Всё своё, без чужих декомпиляторов:
 *   openArchive()   — .jar/.war/.zip/.class/.yml как есть (central directory + inflate)
 *   parseClass()    — разбор .class по JVMS: пул констант, поля, методы, атрибуты
 *   disassemble()   — байткод → инструкции с разрешёнными ссылками
 *   typeOf / methodOf / Signature → читаемые Java-типы
 *   parseYaml / parseManifest / zipStore — plugin.yml, MANIFEST.MF, экспорт исходников
 *
 * UMD: один и тот же файл грузится как <script> в браузере и как require() в Node,
 * чтобы движок проверялся автоматом (сверка с javap), а не только глазами.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.RuinDE = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  /* ------------------------------------------------------------------ байты */

  function Buf(u8, pos) { this.u = u8; this.p = pos || 0; }
  Buf.prototype = {
    u1: function () { return this.u[this.p++]; },
    u2: function () { var v = (this.u[this.p] << 8) | this.u[this.p + 1]; this.p += 2; return v; },
    s2: function () { var v = this.u2(); return v > 32767 ? v - 65536 : v; },
    s1: function () { var v = this.u[this.p++]; return v > 127 ? v - 256 : v; },
    u4: function () {
      var v = this.u[this.p] * 16777216 + (this.u[this.p + 1] << 16) + (this.u[this.p + 2] << 8) + this.u[this.p + 3];
      this.p += 4; return v;
    },
    s4: function () { var v = this.u4(); return v > 2147483647 ? v - 4294967296 : v; },
    skip: function (n) { this.p += n; },
    left: function () { return this.u.length - this.p; },
    /** Java «modified UTF-8»: NUL — двумя байтами, supplementary — суррогатной парой по 3 байта. */
    jutf8: function (n) {
      var end = this.p + n, s = "";
      while (this.p < end) {
        var b1 = this.u[this.p++];
        if (b1 < 0x80) s += String.fromCharCode(b1);
        else if (b1 < 0xe0) s += String.fromCharCode(((b1 & 0x1f) << 6) | (this.u[this.p++] & 0x3f));
        else {
          var c2 = this.u[this.p++], c3 = this.u[this.p++];
          var cp = ((b1 & 0x0f) << 12) | ((c2 & 0x3f) << 6) | (c3 & 0x3f);
          if (cp >= 0xd800 && cp <= 0xdbff && this.p + 3 <= end && (this.u[this.p] & 0xf0) === 0xe0) {
            var d1 = this.u[this.p++], d2 = this.u[this.p++], d3 = this.u[this.p++];
            s += String.fromCharCode(cp, ((d1 & 0x0f) << 12) | ((d2 & 0x3f) << 6) | (d3 & 0x3f));
          } else if (cp >= 0xd800 && cp <= 0xdfff) s += "\ufffd"; // одиночный суррогат
          else s += String.fromCharCode(cp);
        }
      }
      return s;
    },
  };

  /* -------------------------------------------------------------- inflate raw
   * Запасной путь, когда в окружении нет DecompressionStream. Тест сверяет его с zlib.
   */
  var LBASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
  var LEXT = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
  var DBASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
  var DEXT = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
  var ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function huff(lengths) {
    var max = 0, i;
    for (i = 0; i < lengths.length; i++) if (lengths[i] > max) max = lengths[i];
    if (!max) return null;
    var count = new Int32Array(max + 1), off = new Int32Array(max + 2), sym = new Int32Array(lengths.length);
    for (i = 0; i < lengths.length; i++) if (lengths[i]) count[lengths[i]]++;
    for (i = 1; i <= max; i++) off[i + 1] = off[i] + count[i];
    for (i = 0; i < lengths.length; i++) if (lengths[i]) sym[off[lengths[i]]++] = i;
    return { count: count, sym: sym, bits: max };
  }

  function inflateRaw(src) {
    var p = 0, bitbuf = 0, bitcnt = 0, out = new Uint8Array(Math.max(1024, src.length * 4)), op = 0;
    function bits(n) {
      while (bitcnt < n) {
        if (p >= src.length) throw new Error("inflate: данные кончились");
        bitbuf |= src[p++] << bitcnt; bitcnt += 8;
      }
      var v = bitbuf & ((1 << n) - 1);
      bitbuf >>>= n; bitcnt -= n;
      return v;
    }
    function grow(n) {
      if (op + n <= out.length) return;
      var size = out.length;
      while (size < op + n) size *= 2;
      var next = new Uint8Array(size); next.set(out.subarray(0, op)); out = next;
    }
    function decode(t) {
      var code = 0, first = 0, index = 0;
      for (var len = 1; len <= t.bits; len++) {
        code |= bits(1);
        var c = t.count[len];
        if (code - first < c) return t.sym[index + (code - first)];
        index += c; first = (first + c) << 1; code <<= 1;
      }
      throw new Error("inflate: битый код Хаффмана");
    }
    var fixedL = null, fixedD = null;
    for (;;) {
      var last = bits(1), type = bits(2), i;
      if (type === 0) {
        // Выравнивание по границе байта: целые байты в буфере возвращаем во вход.
        p -= bitcnt >> 3; bitbuf = 0; bitcnt = 0;
        var len = src[p] | (src[p + 1] << 8);
        if ((src[p + 2] | (src[p + 3] << 8)) !== (~len & 0xffff)) throw new Error("inflate: битый несжатый блок");
        p += 4; grow(len);
        for (i = 0; i < len; i++) out[op++] = src[p++];
      } else if (type === 1 || type === 2) {
        var lit, dist;
        if (type === 1) {
          if (!fixedL) {
            var fl = new Uint8Array(288), fd = new Uint8Array(30);
            for (var a = 0; a < 144; a++) fl[a] = 8;
            for (a = 144; a < 256; a++) fl[a] = 9;
            for (a = 256; a < 280; a++) fl[a] = 7;
            for (a = 280; a < 288; a++) fl[a] = 8;
            fd.fill(5);
            fixedL = huff(fl); fixedD = huff(fd);
          }
          lit = fixedL; dist = fixedD;
        } else {
          var nlen = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
          var lens = new Uint8Array(nlen + ndist), cl = new Uint8Array(19);
          for (i = 0; i < ncode; i++) cl[ORDER[i]] = bits(3);
          var ct = huff(cl);
          if (!ct) throw new Error("inflate: пустое дерево длин кодов");
          var q = 0;
          while (q < nlen + ndist) {
            var s = decode(ct);
            if (s < 16) lens[q++] = s;
            else if (s === 16) {
              if (!q) throw new Error("inflate: повтор до первого символа");
              var pv = lens[q - 1], r = bits(2) + 3;
              for (; r--; q++) lens[q] = pv;
            } else if (s === 17) q += bits(3) + 3;
            else q += bits(7) + 11;
          }
          if (q > nlen + ndist) throw new Error("inflate: перебор длин кодов");
          lit = huff(lens.subarray(0, nlen)); dist = huff(lens.subarray(nlen));
          if (!lit) throw new Error("inflate: пустое дерево литералов");
        }
        for (;;) {
          var sym = decode(lit);
          if (sym < 256) { grow(1); out[op++] = sym; }
          else if (sym === 256) break;
          else {
            sym -= 257;
            if (sym >= 29) throw new Error("inflate: длина вне таблицы");
            var l = LBASE[sym] + bits(LEXT[sym]);
            var ds = decode(dist);
            if (ds >= 30) throw new Error("inflate: расстояние вне таблицы");
            var d = DBASE[ds] + bits(DEXT[ds]);
            if (d > op) throw new Error("inflate: расстояние за пределами окна");
            grow(l);
            for (var k = 0; k < l; k++) out[op + k] = out[op + k - d];
            op += l;
          }
        }
      } else throw new Error("inflate: тип блока 3 зарезервирован");
      if (last) break;
    }
    return out.subarray(0, op);
  }

  /* -------------------------------------------------------------------- ZIP */

  function u16(u, o) { return u[o] | (u[o + 1] << 8); }
  function le32(u, o) { return (u[o] | (u[o + 1] << 8) | (u[o + 2] << 16)) + u[o + 3] * 16777216; }
  function le64(u, o) { return le32(u, o) + le32(u, o + 4) * 4294967296; }

  /**
   * Central directory — единственный надёжный источник размеров: в local header поля
   * бывают нулями (поточная запись с data descriptor), а здесь заполнены всегда.
   */
  function readZipIndex(u8) {
    var i = u8.length - 22, found = -1, floor = Math.max(0, u8.length - 66000);
    for (; i >= floor; i--) {
      if (u8[i] === 0x50 && u8[i + 1] === 0x4b && u8[i + 2] === 0x05 && u8[i + 3] === 0x06) { found = i; break; }
    }
    if (found < 0) throw new Error("это не ZIP: не найден конец центрального каталога");
    var disk = u16(u8, found + 4), cdDisk = u16(u8, found + 6), count = u16(u8, found + 10), cdSize = le32(u8, found + 12), cd = le32(u8, found + 16);
    if ((count === 0xffff || cd === 0xffffffff || cdSize === 0xffffffff) && found >= 20) {
      var loc = -1;
      for (var j = found - 20; j >= Math.max(0, found - 100); j--) {
        if (u8[j] === 0x50 && u8[j + 1] === 0x4b && u8[j + 2] === 0x06 && u8[j + 3] === 0x07) { loc = j; break; }
      }
      if (loc >= 0) {
        var e64 = le64(u8, loc + 8);
        if (e64 + 56 <= u8.length && le32(u8, e64) === 0x06064b50) {
          count = le64(u8, e64 + 32); cdSize = le64(u8, e64 + 40); cd = le64(u8, e64 + 48);
        }
      }
    }
    if (cd + cdSize > u8.length) throw new Error("ZIP: центральный каталог за пределами файла");
    var entries = [], p = cd;
    for (var n = 0; n < count; n++) {
      if (le32(u8, p) !== 0x02014b50) throw new Error("ZIP: битая запись центрального каталога №" + n);
      var flags = u16(u8, p + 8), method = u16(u8, p + 10);
      var crc = le32(u8, p + 16), csize = le32(u8, p + 20), usize = le32(u8, p + 24);
      var nameLen = u16(u8, p + 28), extraLen = u16(u8, p + 30), commentLen = u16(u8, p + 32);
      var lho = le32(u8, p + 42);
      // Имена в jar всегда UTF-8; флаг 0x800 говорит то же самое, cp437 не нужен.
      var name = new TextDecoder("utf-8").decode(u8.subarray(p + 46, p + 46 + nameLen));
      var q = p + 46 + nameLen, eend = q + extraLen;
      while (q + 4 <= eend) {
        var hid = u16(u8, q), hsz = u16(u8, q + 2);
        if (hid === 0x0001 && q + 4 + hsz <= eend) {
          var zo = q + 4;
          if (usize === 0xffffffff && zo + 8 <= eend) { usize = Number(le64(u8, zo)); zo += 8; }
          if (csize === 0xffffffff && zo + 8 <= eend) { csize = Number(le64(u8, zo)); zo += 8; }
          if (lho === 0xffffffff && zo + 8 <= eend) { lho = Number(le64(u8, zo)); zo += 8; }
          break;
        }
        if (hsz === 0 || q + 4 + hsz > eend) break;
        q += 4 + hsz;
      }
      entries.push({
        name: name, method: method, csize: csize, usize: usize, crc: crc, flags: flags, local: lho,
        dir: name.slice(-1) === "/", encrypted: !!(flags & 1),
      });
      p = p + 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  function localDataOffset(u8, e) {
    if (le32(u8, e.local) !== 0x04034b50) throw new Error("ZIP: битый local header у " + e.name);
    return e.local + 30 + u16(u8, e.local + 26) + u16(u8, e.local + 28);
  }

  var hasDS = typeof DecompressionStream === "function";
  function inflateEntry(u8, e) {
    var start = localDataOffset(u8, e), raw = u8.subarray(start, start + e.csize);
    if (e.method === 0 || e.csize === 0) return Promise.resolve(e.method === 0 ? raw : new Uint8Array(0));
    if (e.method !== 8) return Promise.reject(new Error("ZIP: метод сжатия " + e.method + " не поддерживается (" + e.name + ")"));
    if (e.encrypted) return Promise.reject(new Error("ZIP: запись зашифрована (" + e.name + ")"));
    if (hasDS) {
      // Стрим одноразовый — на каждую запись свой.
      // Response есть и в браузере, и в Node 18+: у Blob.stream() в Node нет arrayBuffer().
      return new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer()
        .then(function (b) { return new Uint8Array(b); })
        .catch(function () { return inflateRaw(raw); });
    }
    try { return Promise.resolve(inflateRaw(raw)); } catch (err) { return Promise.reject(err); }
  }

  /* -------------------------------------------------- пул констант, ссылки */

  var TAG = { 1: "Utf8", 3: "Integer", 4: "Float", 5: "Long", 6: "Double", 7: "Class", 8: "String", 9: "Fieldref", 10: "Methodref", 11: "InterfaceMethodref", 12: "NameAndType", 15: "MethodHandle", 16: "MethodType", 17: "Dynamic", 18: "InvokeDynamic", 19: "Module", 20: "Package" };
  var MH_KIND = { 1: "getField", 2: "getStatic", 3: "putField", 4: "putStatic", 5: "invokeVirtual", 6: "invokeStatic", 7: "invokeSpecial", 8: "newInvokeSpecial", 9: "invokeInterface" };

  function utf(pool, i) { var e = pool[i]; return e && e.tag === 1 ? String(e.value) : "?"; }
  function className(pool, i) { var e = pool[i]; return e && e.tag === 7 ? String((pool[e.name_index] || {}).value || "?") : "?"; }

  function readPool(b, count, errors) {
    var pool = new Array(count);
    for (var i = 1; i < count; i++) {
      var slot = i; // Long/Double занимают две ячейки: сам элемент лежит в первой
      var tag = b.u1(), e = { tag: tag, type: TAG[tag] || ("Tag" + tag) };
      switch (tag) {
        case 1: e.value = b.jutf8(b.u2()); break;
        case 3: e.value = b.s4(); break;
        case 4: e.bits = b.u4(); e.value = new DataView(new Uint32Array([e.bits]).buffer).getFloat32(0, true); break;
        case 5: e.hi = b.u4(); e.lo = b.u4(); e.value = e.hi * 4294967296 + e.lo; i++; break; // Long; вторая ячейка не существует
        case 6: e.bits = [b.u4(), b.u4()]; e.value = new DataView(new Uint32Array([e.bits[1], e.bits[0]]).buffer).getFloat64(0, true); i++; break;
        case 7: e.name_index = b.u2(); break;
        case 8: e.string_index = b.u2(); break;
        case 9: case 10: case 11: e.class_index = b.u2(); e.nat_index = b.u2(); break;
        case 12: e.name_index = b.u2(); e.desc_index = b.u2(); break;
        case 15: e.kind = b.u1(); e.ref_index = b.u2(); break;
        case 16: e.desc_index = b.u2(); break;
        case 17: case 18: e.bsm_index = b.u2(); e.nat_index = b.u2(); break;
        case 19: case 20: e.name_index = b.u2(); break;
        default: throw new Error("неизвестный тег " + tag + " у #" + i);
      }
      pool[slot] = e;
    }
    return pool;
  }

  /** Разыменование без исключений: битый класс должен показать «?», а не обвалить панель. */
  function ref(pool, i) {
    var e = pool[i];
    if (!e) return { kind: "unknown", text: "#" + i };
    switch (e.tag) {
      case 1: return { kind: "utf8", text: String(e.value) };
      case 3: return { kind: "int", text: String(e.value), value: e.value };
      case 4: return { kind: "float", text: floatLit(e.value), value: e.value };
      case 5: return { kind: "long", text: longLit(e.hi, e.lo), value: e.value };
      case 6: return { kind: "double", text: doubleLit(e.value), value: e.value };
      case 7: return { kind: "class", text: String((pool[e.name_index] || {}).value || "?") };
      case 8: return { kind: "string", text: utf(pool, e.string_index) };
      case 12: return { kind: "nat", name: utf(pool, e.name_index), desc: utf(pool, e.desc_index), text: utf(pool, e.name_index) + ":" + utf(pool, e.desc_index) };
      case 9: case 10: case 11: {
        var owner = className(pool, e.class_index), nat = pool[e.nat_index] || {};
        var name = utf(pool, nat.name_index), desc = utf(pool, nat.desc_index);
        return { kind: "member", tag: e.tag, owner: owner, name: name, desc: desc, iface: e.tag === 11, text: owner + "." + name + ":" + desc };
      }
      case 15: { var r = ref(pool, e.ref_index); return { kind: "mh", kindName: MH_KIND[e.kind] || ("kind" + e.kind), owner: r.owner, name: r.name, desc: r.desc, text: (MH_KIND[e.kind] || "?") + " " + (r.owner || "") + "." + (r.name || "") + (r.desc ? ":" + r.desc : "") }; }
      case 16: return { kind: "mt", text: "methodtype " + utf(pool, e.desc_index) };
      case 17: case 18: {
        var nat2 = pool[e.nat_index] || {};
        return { kind: e.tag === 18 ? "indy" : "dynamic", bsm: e.bsm_index, name: utf(pool, nat2.name_index), desc: utf(pool, nat2.desc_index), text: (e.tag === 18 ? "invokedynamic " : "dynamic ") + utf(pool, nat2.name_index) + ":" + utf(pool, nat2.desc_index) };
      }
      case 19: return { kind: "module", text: "module " + utf(pool, e.name_index) };
      case 20: return { kind: "package", text: "package " + utf(pool, e.name_index) };
      default: return { kind: "other", text: "?" };
    }
  }

  function floatLit(v) {
    if (Number.isNaN(v)) return "Float.NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Float.POSITIVE_INFINITY" : "Float.NEGATIVE_INFINITY";
    var s = String(v);
    if (Math.abs(v) >= 1e7 || (v !== 0 && Math.abs(v) < 1e-3)) s = v.toExponential();
    if (s.indexOf(".") < 0 && s.indexOf("e") < 0) s += ".0";
    return s + "F";
  }
  function doubleLit(v) {
    if (Number.isNaN(v)) return "Double.NaN";
    if (!Number.isFinite(v)) return v > 0 ? "Double.POSITIVE_INFINITY" : "Double.NEGATIVE_INFINITY";
    var s = String(v);
    if (Math.abs(v) >= 1e7 || (v !== 0 && Math.abs(v) < 1e-3)) s = v.toExponential();
    if (s.indexOf(".") < 0 && s.indexOf("e") < 0) s += ".0";
    return s + "D";
  }
  /** Long из пула: два u4 → точная десятичная запись через BigInt (double теряет точность после 2^53). */
  function longLit(hi, lo) {
    if (typeof BigInt !== "function") return hi * 4294967296 + lo + "L";
    var v = (BigInt(hi >>> 0) << 32n) | BigInt(lo >>> 0);
    if (v >= 0x8000000000000000n) v -= 0x10000000000000000n;
    if (v === 9223372036854775807n) return "Long.MAX_VALUE";
    if (v === -9223372036854775808n) return "Long.MIN_VALUE";
    return v.toString() + "L";
  }

  /* --------------------------------------------------- типы и сигнатуры */

  var BASE = { B: "byte", C: "char", D: "double", F: "float", I: "int", J: "long", S: "short", Z: "boolean", V: "void" };
  function objName(internal) {
    var s = String(internal), dims = 0;
    while (s[0] === "[") { dims++; s = s.slice(1); }
    if (s[0] === "L" && s.slice(-1) === ";") s = s.slice(1, -1);
    // Map$Entry → Map.Entry; Outer$1 (анонимный/локальный класс) остаётся как есть.
    s = BASE[s] || s.replace(/\//g, ".").replace(/\$(?=[A-Za-z_$])/g, ".");
    while (dims--) s += "[]";
    return s;
  }
  function typeOf(desc) { return objName(String(desc || "")); }
  function shortName(t) { var s = String(t), d = s.lastIndexOf("."); return d < 0 ? s : s.slice(d + 1); }
  function methodOf(desc) {
    var s = String(desc || ""), i = s.indexOf("("), j = s.indexOf(")", i);
    if (i < 0 || j < 0) return { args: [], ret: "?", raw: s };
    var args = [], p = i + 1;
    while (p < j) {
      var d = p;
      while (s[d] === "[") d++;
      if (s[d] === "L") { var end = s.indexOf(";", d); d = end < 0 ? j : end + 1; } else d++;
      args.push({ desc: s.slice(p, d), type: typeOf(s.slice(p, d)) });
      p = d;
    }
    return { args: args, ret: typeOf(s.slice(j + 1)), raw: s };
  }
  function isWide(desc) { return desc === "J" || desc === "D"; }

  /** Декларация параметров с именами из LocalVariableTable (нет — p0, p1…). */
  function paramsOf(desc, isStatic, localNames) {
    var m = methodOf(desc), out = [], slot = isStatic ? 0 : 1;
    for (var i = 0; i < m.args.length; i++) {
      var nm = "arg" + i, found = null;
      if (localNames) for (var k = 0; k < localNames.length; k++) if (localNames[k].index === slot) { found = localNames[k].name; break; }
      out.push({ type: m.args[i].type, desc: m.args[i].desc, name: found || nm, slot: slot });
      slot += isWide(m.args[i].desc) ? 2 : 1;
    }
    return out;
  }

  /* Generic Signature (JVMS 4.7.9.1): рекурсивный разбор без regex-акробатики. */
  function Sig(s) { this.s = String(s || ""); this.i = 0; }
  Sig.prototype = {
    peek: function () { return this.s[this.i]; },
    eat: function (c) { if (this.s[this.i] !== c) throw new Error("signature: ожидался '" + c + "' в позиции " + this.i + " (" + this.s + ")"); this.i++; },
    ident: function () { var m = /^[^;<>:,\[\(\/\.]+/.exec(this.s.slice(this.i)); if (!m) return ""; this.i += m[0].length; return m[0]; },
    typeParams: function () {
      if (this.peek() !== "<") return "";
      this.eat("<");
      var out = [];
      while (this.peek() !== ">") {
        var name = this.ident(), bounds = [];
        while (this.peek() === ":") { this.i++; if (this.peek() !== ":") bounds.push(this.type()); else bounds.push("java.lang.Object"); }
        var show = bounds.filter(function (b) { return b !== "java.lang.Object"; });
        out.push(show.length ? name + " extends " + show.join(" & ") : name);
      }
      this.eat(">");
      return "<" + out.join(", ") + "> ";
    },
    typeArgs: function () {
      if (this.peek() !== "<") return "";
      var parts = [];
      this.eat("<");
      while (this.peek() !== ">") {
        var c = this.peek();
        if (c === "*") { this.i++; parts.push("?"); }
        else if (c === "+" || c === "-") { this.i++; parts.push((c === "+" ? "? extends " : "? super ") + this.type()); }
        else parts.push(this.type());
        if (this.peek() === ",") this.i++;
      }
      this.eat(">");
      return "<" + parts.join(", ") + ">";
    },
    type: function () {
      var dims = "";
      while (this.peek() === "[") { this.i++; dims += "[]"; }
      var c = this.peek(), t;
      if (c === "L") { this.i++; t = this.classBody(); }
      else if (c === "T") { this.i++; t = this.ident(); this.eat(";"); }
      else { t = BASE[c] || c; this.i++; }
      return t + dims;
    },
    classBody: function () {
      var parts = [this.ident()];
      for (;;) {
        var t = parts[parts.length - 1] + this.typeArgs();
        parts[parts.length - 1] = t;
        var c = this.peek();
        if (c === "/") { this.i++; parts.push(this.ident()); }
        else if (c === ".") { this.i++; var inner = this.ident(); parts.push(parts.pop() + "." + inner + this.typeArgs()); }
        else break;
      }
      if (this.peek() === ";") this.i++;
      // Map$Entry → Map.Entry, а Outer$1 (анонимный класс) остаётся как в objName.
      return parts.join(".").replace(/\$([A-Za-z_])/g, ".$1");
    },
    throws: function () {
      var out = [];
      while (this.peek() === "^") { this.i++; out.push(this.type()); }
      return out;
    },
  };

  /** Сигнатура класса → {typeParams, super, interfaces}; метода → {typeParams, params, ret, throws}. */
  function signature(text, isMethod) {
    if (!text) return null;
    var s = new Sig(text), out = {};
    try {
      out.typeParams = s.typeParams().trim();
      if (isMethod) {
        s.eat("(");
        out.params = [];
        while (s.peek() !== ")") out.params.push(s.type());
        s.eat(")");
        out.ret = s.type();
        out.throws = s.throws();
      } else {
        out.super = s.type();
        out.interfaces = [];
        while (s.i < s.s.length) out.interfaces.push(s.type());
      }
    } catch (e) { out.error = e.message; }
    return out;
  }

  /* ----------------------------------------------------------- инструкции */

  // kind: 0 без операндов · 1 u1 (локал) · 2 u2 (константа пула) · 3 u2+u1 · 4 u2+u1+u1 · 5 s8 ·
  //       6 ветка s2 · 7 ветка s4 · 8 switch · 9 wide · 10 u1+s8 (iinc) · 11 u1 (тип массива)
  var OP = [];
  function def(op, name, kind) { OP[op] = { name: name, kind: kind || 0 }; }
  (function () {
    def(0x00, "nop"); def(0x01, "aconst_null");
    def(0x02, "iconst_m1"); def(0x03, "iconst_0"); def(0x04, "iconst_1"); def(0x05, "iconst_2"); def(0x06, "iconst_3"); def(0x07, "iconst_4"); def(0x08, "iconst_5");
    def(0x09, "lconst_0"); def(0x0a, "lconst_1"); def(0x0b, "fconst_0"); def(0x0c, "fconst_1"); def(0x0d, "fconst_2"); def(0x0e, "dconst_0"); def(0x0f, "dconst_1");
    def(0x10, "bipush", 5); def(0x11, "sipush", 12); def(0x12, "ldc", 13); def(0x13, "ldc_w", 2); def(0x14, "ldc2_w", 2);
    var loads = ["iload", "lload", "fload", "dload", "aload"], stores = ["istore", "lstore", "fstore", "dstore", "astore"];
    for (var i = 0; i < 5; i++) {
      def(0x15 + i, loads[i], 1);
      def(0x36 + i, stores[i], 1);
      for (var k = 0; k < 4; k++) { def(0x1a + i * 4 + k, loads[i] + "_" + k); def(0x3b + i * 4 + k, stores[i] + "_" + k); }
    }
    var aload = ["iaload", "laload", "faload", "daload", "aaload", "baload", "caload", "saload"];
    var astore = ["iastore", "lastore", "fastore", "dastore", "aastore", "bastore", "castore", "sastore"];
    for (i = 0; i < 8; i++) { def(0x2e + i, aload[i]); def(0x4f + i, astore[i]); }
    def(0x57, "pop"); def(0x58, "pop2"); def(0x59, "dup"); def(0x5a, "dup_x1"); def(0x5b, "dup_x2");
    def(0x5c, "dup2"); def(0x5d, "dup2_x1"); def(0x5e, "dup2_x2"); def(0x5f, "swap");
    var arith = "iadd ladd fadd dadd isub lsub fsub dsub imul lmul fmul dmul idiv ldiv fdiv ddiv irem lrem frem drem ineg lneg fneg dneg".split(" ");
    for (i = 0; i < arith.length; i++) def(0x60 + i, arith[i]);
    def(0x78, "ishl"); def(0x79, "lshl"); def(0x7a, "ishr"); def(0x7b, "lshr"); def(0x7c, "iushr"); def(0x7d, "lushr");
    def(0x7e, "iand"); def(0x7f, "land"); def(0x80, "ior"); def(0x81, "lor"); def(0x82, "ixor"); def(0x83, "lxor");
    def(0x84, "iinc", 10);
    var conv = "i2l i2f i2d l2i l2f l2d f2i f2l f2d d2i d2l d2f i2b i2c i2s".split(" ");
    for (i = 0; i < conv.length; i++) def(0x85 + i, conv[i]);
    def(0x94, "lcmp"); def(0x95, "fcmpl"); def(0x96, "fcmpg"); def(0x97, "dcmpl"); def(0x98, "dcmpg");
    var ifs = "ifeq ifne iflt ifge ifgt ifle".split(" ");
    for (i = 0; i < ifs.length; i++) def(0x99 + i, ifs[i], 6);
    var cmps = "if_icmpeq if_icmpne if_icmplt if_icmpge if_icmpgt if_icmple if_acmpeq if_acmpne".split(" ");
    for (i = 0; i < cmps.length; i++) def(0x9f + i, cmps[i], 6);
    def(0xa7, "goto", 6); def(0xa8, "jsr", 6); def(0xa9, "ret", 1);
    def(0xaa, "tableswitch", 8); def(0xab, "lookupswitch", 8);
    var rets = "ireturn lreturn freturn dreturn areturn return".split(" ");
    for (i = 0; i < rets.length; i++) def(0xac + i, rets[i]);
    def(0xb2, "getstatic", 2); def(0xb3, "putstatic", 2); def(0xb4, "getfield", 2); def(0xb5, "putfield", 2);
    def(0xb6, "invokevirtual", 2); def(0xb7, "invokespecial", 2); def(0xb8, "invokestatic", 2);
    def(0xb9, "invokeinterface", 4); def(0xba, "invokedynamic", 4);
    def(0xbb, "new", 2); def(0xbc, "newarray", 11); def(0xbd, "anewarray", 2); def(0xbe, "arraylength");
    def(0xbf, "athrow"); def(0xc0, "checkcast", 2); def(0xc1, "instanceof", 2);
    def(0xc2, "monitorenter"); def(0xc3, "monitorexit");
    def(0xc4, "wide", 9); def(0xc5, "multianewarray", 3);
    def(0xc6, "ifnull", 6); def(0xc7, "ifnonnull", 6); def(0xc8, "goto_w", 7); def(0xc9, "jsr_w", 7);
  })();
  var OPNAME = {};
  for (var oi = 0; oi < OP.length; oi++) if (OP[oi]) OPNAME[OP[oi].name] = oi;

  var ATYPE = { 4: "boolean", 5: "char", 6: "float", 7: "double", 8: "byte", 9: "short", 10: "int", 11: "long" };
  var IF_COND = { 0x99: "==", 0x9a: "!=", 0x9b: "<", 0x9c: ">=", 0x9d: ">", 0x9e: "<=", 0xc6: "==", 0xc7: "!=" };
  var CMP_COND = { 0x9f: "==", 0xa0: "!=", 0xa1: "<", 0xa2: ">=", 0xa3: ">", 0xa4: "<=", 0xa5: "==", 0xa6: "!=" };
  var BINARY = {
    0x60: "+", 0x61: "+", 0x62: "+", 0x63: "+", 0x64: "-", 0x65: "-", 0x66: "-", 0x67: "-", 0x68: "*", 0x69: "*", 0x6a: "*", 0x6b: "*",
    0x6c: "/", 0x6d: "/", 0x6e: "/", 0x6f: "/", 0x70: "%", 0x71: "%", 0x72: "%", 0x73: "%",
    0x78: "<<", 0x79: "<<", 0x7a: ">>", 0x7b: ">>", 0x7c: ">>>", 0x7d: ">>>", 0x7e: "&", 0x7f: "&", 0x80: "|", 0x81: "|", 0x82: "^", 0x83: "^",
  };
  var NEG = { 0x74: "-", 0x75: "-", 0x76: "-", 0x77: "-" };
  var CAST = { 0x85: "long", 0x86: "float", 0x87: "double", 0x88: "int", 0x89: "float", 0x8a: "double", 0x8b: "int", 0x8c: "long", 0x8d: "double", 0x8e: "int", 0x8f: "long", 0x90: "float", 0x91: "byte", 0x92: "char", 0x93: "short" };

  function s2(bytes, p) { var v = (bytes[p] << 8) | bytes[p + 1]; return v > 32767 ? v - 65536 : v; }
  function s4(bytes, p) { var v = (bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]; return v; }

  /**
   * Байткод → список инструкций со ссылками. Не валится на мусоре: неизвестный
   * opcode — одна запись и шаг на байт. Каждая инструкция знает свой pc (`off`) и длину.
   */
  function disassemble(bytes, pool) {
    var list = [], p = 0, n = bytes.length;
    function rd(p2, k) { return (bytes[p2] << 8) | bytes[p2 + 1]; }
    while (p < n) {
      var at = p, op = bytes[p], meta = OP[op];
      if (!meta || p + 1 >= n && meta.kind) { list.push({ off: at, op: op, name: meta ? meta.name : "reserved_" + op.toString(16), len: 1, bad: !meta }); p++; continue; }
      var ins = { off: at, op: op, name: meta.name };
      p++;
      switch (meta.kind) {
        case 0: break;
        case 1: ins.a = bytes[p]; p += 1; break;
        case 2: ins.idx = rd(p); p += 2; break;
        case 3: ins.idx = rd(p); ins.dim = bytes[p + 2]; p += 3; break;
        case 4: ins.idx = rd(p); ins.count = bytes[p + 2]; p += 4; break;
        case 5: ins.c = bytes[p] > 127 ? bytes[p] - 256 : bytes[p]; p += 1; break;
        case 6: ins.branch = at + s2(bytes, p); p += 2; break;
        case 7: ins.branch = at + s4(bytes, p); p += 4; break;
        case 10: ins.a = bytes[p]; ins.c = bytes[p + 1] > 127 ? bytes[p + 1] - 256 : bytes[p + 1]; p += 2; break;
        case 11: ins.a = bytes[p]; ins.atype = ATYPE[ins.a] || ("atype" + ins.a); p += 1; break;
        case 12: ins.c = s2(bytes, p); p += 2; break;
        case 13: ins.idx = bytes[p]; p += 1; break;
        case 8: {
          while (p % 4) p++; // выравнивание — от начала массива кода
          ins.dflt = at + s4(bytes, p); p += 4;
          var count = s4(bytes, p); p += 4;
          if (op === 0xaa) {
            var hi = s4(bytes, p); p += 4;
            ins.lo = count; ins.hi = hi; ins.targets = [];
            var cnt = Math.max(0, Math.min(hi - count + 1, 8192));
            for (var t = 0; t < cnt; t++) { ins.targets.push(at + s4(bytes, p)); p += 4; }
          } else {
            ins.pairs = [];
            var lim = Math.max(0, Math.min(count, 8192));
            for (var t2 = 0; t2 < lim; t2++) {
              var key = s4(bytes, p); p += 4;
              ins.pairs.push({ key: key, target: at + s4(bytes, p) }); p += 4;
            }
          }
          break;
        }
        case 9: {
          var wop = bytes[p];
          ins.sub = OP[wop] ? OP[wop].name : "op" + wop;
          ins.idx = rd(p + 1); ins.local = ins.idx;
          p += 3;
          if (wop === 0x84) { ins.c = s2(bytes, p); p += 2; }
          break;
        }
      }
      ins.len = p - at;
      decorate(ins, pool);
      list.push(ins);
    }
    return list;
  }

  var LOAD_RE = /^(i|l|f|d|a)load(_[0-3])?$/, STORE_RE = /^(i|l|f|d|a)store(_[0-3])?$/;
  function decorate(ins, pool) {
    var m;
    if ((m = LOAD_RE.exec(ins.name))) ins.local = m[2] ? Number(m[2][1]) : ins.a;
    else if ((m = STORE_RE.exec(ins.name))) ins.local = m[2] ? Number(m[2][1]) : ins.a;
    else if (ins.name === "iinc" || ins.name === "ret") ins.local = ins.a;
    // Опкоды, у которых операнд — индекс в пуле констант (диапазоны JVMS, таблица 6.5).
    if (ins.idx != null && (ins.op === 0x12 || ins.op === 0x13 || ins.op === 0x14 || (ins.op >= 0xb2 && ins.op <= 0xbd) || ins.op === 0xc0 || ins.op === 0xc1 || ins.op === 0xc5)) ins.ref = ref(pool, ins.idx);
    if (ins.name === "newarray" || ins.name === "anewarray" || ins.name === "multianewarray") ins.type = ins.atype || (ins.ref ? objName(ins.ref.text) : "?");
    return ins;
  }

  /** Строка для списка байткода: `12: invokevirtual Foo.bar(Ljava/lang/String;)V`. */
  function insText(ins) {
    var s = ins.name;
    if (ins.ref) s += " " + (ins.ref.text || "") + (ins.dim != null ? " " + ins.dim : "");
    else if (ins.branch != null) s += " " + ins.branch;
    else if (ins.dflt != null) s += " {" + (ins.targets ? ins.lo + ".." + ins.hi : ins.pairs.length + " пар") + " → " + ins.dflt + "}";
    else if (ins.c != null) s += " " + ins.c;
    else if (ins.local != null && !/_[0-3]$/.test(ins.name)) s += " " + ins.local;
    else if (ins.type) s += " " + ins.type;
    return s;
  }

  /* ------------------------------------------------------- атрибуты */

  function elementValue(b, pool, errors) {
    var tag = String.fromCharCode(b.u1());
    if (tag === "[") {
      var cnt = b.u2(), arr = [];
      for (var i = 0; i < cnt; i++) arr.push(elementValue(b, pool, errors));
      return { kind: "array", text: "{" + arr.map(function (x) { return x.text; }).join(", ") + " }", items: arr };
    }
    if (tag === "@") return { kind: "annotation", text: annotationText(readAnnotation(b, pool, errors)), annotation: true };
    var idx = b.u2(), r = ref(pool, idx);
    switch (tag) {
      case "e": return { kind: "enum", text: shortName(objName(r.text)) + "." + utf(pool, b.u2()), owner: objName(r.text) };
      case "c": return { kind: "class", text: shortName(objName(r.text)) + ".class", owner: objName(r.text) };
      case "Z": return { kind: "bool", text: r.text === "1" || r.text === "0" ? (r.text === "1" ? "true" : "false") : r.text };
      case "s": return { kind: "string", text: JSON.stringify(r.text) };
      case "B": case "C": case "S": case "I": return { kind: "num", text: r.text };
      case "J": return { kind: "num", text: r.text + "L" };
      case "F": return { kind: "num", text: r.text };
      case "D": return { kind: "num", text: r.text };
      default: return { kind: "raw", text: "?" + tag + " " + r.text };
    }
  }
  function readAnnotation(b, pool, errors) {
    var typeIdx = b.u2(), n = b.u2(), a = { type: objName(utf(pool, typeIdx)), values: [] };
    for (var k = 0; k < n; k++) {
      var nameIdx = b.u2(), v;
      try { v = elementValue(b, pool, errors); } catch (e) { errors.push("аннотация " + a.type + ": " + e.message); v = { kind: "raw", text: "?" }; break; }
      a.values.push({ name: utf(pool, nameIdx), value: v });
    }
    return a;
  }
  function annotationText(a) {
    if (!a) return "@?";
    if (!a.values.length) return "@" + a.type;
    var simple = a.values.length === 1 && a.values[0].name === "value" ? a.values[0].value.text : a.values.map(function (v) { return v.name + " = " + v.value.text; }).join(", ");
    return "@" + a.type + "(" + simple + ")";
  }

  var verificationTag = ["Top", "Integer", "Float", "Double", "Long", "Null", "UninitializedThis", "Object", "Uninitialized"];

  /**
   * bytes — Uint8Array одного .class, options — {noCode: true} для аудита: пул констант,
   * поля и методы читаются полностью, но байткод не раскладывается в инструкции.
   */
  function parseClass(bytes, options) {
    var errors = [], warnings = [], opt = options || {};
    var b = new Buf(bytes);
    if (b.left() < 10) return { ok: false, error: "файл короче 10 байт", errors: ["слишком короткий файл"] };
    var magic = b.u4();
    if (magic !== 0xcafebabe) return { ok: false, error: "это не .class: магическое число " + magic.toString(16) + " вместо cafebabe", errors: ["не .class"] };
    var minor = b.u2(), major = b.u2(), poolCount = b.u2(), pool;
    try { pool = readPool(b, poolCount, errors); }
    catch (e) { return { ok: false, error: "пул констант: " + e.message, errors: errors, major: major, minor: minor }; }
    var flags = b.u2(), thisIdx = b.u2(), superIdx = b.u2(), ifc = [], ni = b.u2();
    for (var i = 0; i < ni; i++) ifc.push(b.u2());

    function attribute() {
      var start = b.p, name = utf(pool, b.u2()), len = b.u4(), end = start + 6 + len;
      var at = { name: name, len: len };
      try { readAttr(at); } catch (e) { errors.push("атрибут " + name + ": " + e.message); }
      if (b.p !== end) { warnings.push("атрибут " + name + ": прочитано " + (b.p - start - 6) + " из " + len + " байт"); b.p = end; }
      return at;
    }
    function readAttr(at) {
      switch (at.name) {
        case "SourceFile": at.sourceFile = utf(pool, b.u2()); break;
        case "Signature": at.signature = utf(pool, b.u2()); break;
        case "ConstantValue": at.index = b.u2(); at.ref = ref(pool, at.index); break;
        case "Exceptions": {
          var n = b.u2(); at.classes = [];
          for (var i = 0; i < n; i++) at.classes.push(objName(className(pool, b.u2())));
          break;
        }
        case "InnerClasses": {
          var c = b.u2(); at.list = [];
          for (var k = 0; k < c; k++) {
            var inner = b.u2(), outer = b.u2(), iname = b.u2(), iflags = b.u2();
            at.list.push({ inner: className(pool, inner), outer: outer ? className(pool, outer) : null, innerName: iname ? utf(pool, iname) : null, flags: iflags, access: accessText(iflags, "inner") });
          }
          break;
        }
        case "Code": {
          var code = at.code = { maxStack: b.u2(), maxLocals: b.u2(), handlers: [], attrs: [] };
          var clen = b.u4();
          code.bytes = bytes.subarray(b.p, b.p + clen); code.length = clen;
          if (clen > b.left()) throw new Error("поле code длиннее атрибута");
          b.skip(clen);
          var etl = b.u2();
          for (var e = 0; e < etl; e++) {
            var h = { start: b.u2(), end: b.u2(), handler: b.u2(), catchIdx: b.u2() };
            h.catchType = h.catchIdx ? objName(className(pool, h.catchIdx)) : null;
            code.handlers.push(h);
          }
          var ca = b.u2();
          for (var q = 0; q < ca; q++) {
            var sub = attribute();
            code.attrs.push(sub);
            if (sub.name === "LineNumberTable") code.lines = sub.lines;
            if (sub.name === "LocalVariableTable") code.locals = sub.vars;
            if (sub.name === "LocalVariableTypeTable") code.localTypes = sub.vars;
            if (sub.name === "StackMapTable") code.stackMap = sub.summary;
          }
          break;
        }
        case "LineNumberTable": {
          var ln = b.u2(); at.lines = [];
          for (var l = 0; l < ln; l++) at.lines.push({ pc: b.u2(), line: b.u2() });
          break;
        }
        case "LocalVariableTable": case "LocalVariableTypeTable": {
          var vn = b.u2(); at.vars = [];
          for (var v = 0; v < vn; v++) at.vars.push({ start: b.u2(), len: b.u2(), name: utf(pool, b.u2()), desc: utf(pool, b.u2()), index: b.u2() });
          break;
        }
        case "RuntimeVisibleAnnotations": case "RuntimeInvisibleAnnotations":
          at.visible = at.name === "RuntimeVisibleAnnotations"; at.list = readAnnotations(b, pool, b.u2(), errors); break;
        case "RuntimeVisibleParameterAnnotations": case "RuntimeInvisibleParameterAnnotations":
          at.params = [];
          for (var pc = b.u1(), pi = 0; pi < pc; pi++) at.params.push(readAnnotations(b, pool, b.u2(), errors));
          break;
        case "RuntimeVisibleTypeAnnotations": case "RuntimeInvisibleTypeAnnotations":
          at.typeAnnotations = [];
          for (var tc = b.u2(), ti = 0; ti < tc; ti++) { skipTypeAnnotationTarget(b); readAnnotation(b, pool, errors); at.typeAnnotations.push(ti); }
          break;
        case "AnnotationDefault": at.defaultValue = elementValue(b, pool, errors); break;
        case "BootstrapMethods": {
          var bm = b.u2(); at.list = [];
          for (var bi = 0; bi < bm; bi++) {
            var refIdx = b.u2(), argc = b.u2(), args = [];
            for (var ai = 0; ai < argc; ai++) args.push(ref(pool, b.u2()));
            at.list.push({ ref: ref(pool, refIdx), args: args });
          }
          break;
        }
        case "EnclosingMethod": { var ec = b.u2(), em = b.u2(); at.owner = ec ? objName(className(pool, ec)) : null; at.method = em ? ref(pool, em) : null; break; }
        case "NestHost": at.host = objName(className(pool, b.u2())); break;
        case "NestMembers": case "PermittedSubclasses": {
          var nc = b.u2(); at.list = [];
          for (var mi = 0; mi < nc; mi++) at.list.push(objName(className(pool, b.u2())));
          break;
        }
        case "Record": {
          var rc = b.u2(); at.components = [];
          for (var ri = 0; ri < rc; ri++) {
            var comp = { name: utf(pool, b.u2()), desc: utf(pool, b.u2()), attrs: [] };
            for (var ra = b.u2(), rj = 0; rj < ra; rj++) comp.attrs.push(attribute());
            at.components.push(comp);
          }
          break;
        }
        case "Deprecated": at.deprecated = true; break;
        case "Synthetic": at.synthetic = true; break;
        default: b.skip(at.len); // Module и прочие экзотические — только размер
      }
    }
    function readAnnotations(bb, pool2, count, errs) {
      var out = [];
      for (var i = 0; i < count; i++) out.push(readAnnotation(bb, pool2, errs));
      return out;
    }
    function skipTypeAnnotationTarget(bb) {
      var t = bb.u1();
      if (t <= 0x01) bb.skip(1);
      else if (t === 0x02) bb.skip(2);
      else if (t <= 0x08) bb.skip(1);
      else if (t === 0x09 || t === 0x0a) {
        var n = bb.u1();
        for (var j = 0; j < n; j++) {
          var k = bb.u1();
          if (k === 0xff) bb.skip(2); else bb.skip(1);
        }
      } else if (t >= 0x0b && t <= 0x0f) bb.skip(2);
      else if (t === 0x10 || t === 0x11) bb.skip(1);
      else if (t === 0x12 || t === 0x13) bb.skip(3);
      else if (t === 0x14 || t === 0x15) bb.skip(4);
      else if (t === 0x16) bb.skip(2);
      else if (t === 0x17) bb.skip(1);
      else if (t === 0x40 || t === 0x41) bb.skip(2);
      else if (t >= 0x42 && t <= 0x46) bb.skip(2);
      else throw new Error("type annotation target " + t);
    }
    function member(kind) {
      var m = { flags: b.u2(), name: utf(pool, b.u2()), desc: utf(pool, b.u2()), attrs: [] };
      var n = b.u2();
      for (var k = 0; k < n; k++) m.attrs.push(attribute());
      var out = { kind: kind, flags: m.flags, access: accessText(m.flags, kind), name: m.name, desc: m.desc, attrs: m.attrs, static: !!(m.flags & 8), synthetic: !!(m.flags & 0x1000), deprecated: false };
      if (kind === "method") { var mo = methodOf(m.desc); out.ret = mo.ret; out.args = mo.args.map(function (a) { return a.type; }); out.argDescs = mo.args.map(function (a) { return a.desc; }); }
      else out.type = typeOf(m.desc);
      out.annotations = []; out.parameterAnnotations = [];
      for (k = 0; k < m.attrs.length; k++) {
        var x = m.attrs[k];
        if (x.name === "Signature") out.signature = x.signature;
        else if (x.name === "Code") out.code = x.code;
        else if (x.name === "ConstantValue") out.constant = x.ref;
        else if (x.name === "Exceptions") out.throws = x.classes;
        else if (x.name === "AnnotationDefault") out.defaultValue = x.defaultValue;
        else if (x.name === "Deprecated") out.deprecated = true;
        else if (x.name === "Synthetic") out.synthetic = true;
        else if (x.list) out.annotations = out.annotations.concat(x.list);
        else if (x.params) out.parameterAnnotations = x.params;
      }
      if (out.code) {
        // opt.noCode — не разбирать байткод: аудит идёт по пулу констант, а disassemble на
        // всём jar дороже самой разборки пула. Ссылки классов от этого не пропадают.
        out.code.ins = out.code.bytes && !opt.noCode ? disassemble(out.code.bytes, pool) : [];
        out.code.locals = out.code.locals || [];
        out.code.lines = out.code.lines || [];
      }
      out.params = kind === "method" ? paramsOf(m.desc, out.static, opt.noCode ? null : out.code && out.code.locals) : [];
      return out;
    }

    var nf = b.u2(), fields = [];
    for (i = 0; i < nf; i++) fields.push(member("field"));
    var nm = b.u2(), methods = [];
    for (i = 0; i < nm; i++) methods.push(member("method"));
    var na = b.u2(), attrs = [];
    for (i = 0; i < na; i++) {
      var at = attribute();
      attrs.push(at);
      if (at.name === "Signature") var classSig = at.signature;
      else if (at.name === "InnerClasses") var inner = at.list;
      else if (at.name === "SourceFile") var sourceFile = at.sourceFile;
      else if (at.name === "EnclosingMethod") var enclosing = at;
      else if (at.list && /Annotations$/.test(at.name) && !at.typeAnnotations) var annotations = at.list;
      else if (at.name === "BootstrapMethods") var bootstrap = at.list;
      else if (at.name === "NestHost") var nestHost = at.host;
      else if (at.name === "NestMembers") var nestMembers = at.list;
      else if (at.name === "Record") var record = at;
      else if (at.name === "Deprecated") var deprecated = true;
    }

    var strings = [], classes = {};
    for (i = 1; i < pool.length; i++) {
      var e = pool[i];
      if (!e) continue;
      if (e.tag === 8) strings.push(utf(pool, e.string_index));
      if (e.tag === 7) { var cn = objName(String((pool[e.name_index] || {}).value || "?")); classes[cn] = (classes[cn] || 0) + 1; }
    }
    var thisName = objName(className(pool, thisIdx));
    var cls = {
      ok: true, major: major, minor: minor, java: major >= 45 ? major - 44 : null,
      flags: flags, access: accessText(flags, "class"),
      name: thisName, pkg: thisName.indexOf(".") < 0 ? "" : thisName.slice(0, thisName.lastIndexOf(".")),
      simple: shortName(thisName), internal: className(pool, thisIdx),
      superName: superIdx ? objName(className(pool, superIdx)) : null,
      interfaces: ifc.map(function (x) { return objName(className(pool, x)); }),
      fields: fields, methods: methods, attrs: attrs, pool: pool, poolSize: poolCount,
      signature: classSig || null, innerClasses: inner || [], annotations: annotations || [], sourceFile: sourceFile || null,
      enclosing: enclosing || null, bootstrap: bootstrap || [], nestHost: nestHost || null, nestMembers: nestMembers || [],
      record: record || null, deprecated: !!deprecated,
      strings: strings, classes: Object.keys(classes).sort().map(function (k) { return { name: k, uses: classes[k] }; }),
      errors: errors, warnings: warnings, bytes: bytes.length,
      isInterface: !!(flags & 0x0200), isEnum: !!(flags & 0x4000), isAnnotationType: !!(flags & 0x2000), isAbstract: !!(flags & 0x0400),
    };
    return cls;
  }

  /** Модификаторы в порядке Java. Нестандартные флаги — комментарием. */
  function accessText(flags, kind) {
    var out = [];
    function add(s) { if (s && out.indexOf(s) < 0) out.push(s); }
    if (flags & 0x0001) add("public"); else if (flags & 0x0004) add("protected"); else if (flags & 0x0002 && kind !== "class") add("private");
    if (kind === "class" && (flags & 0x0200)) { /* interface ниже */ } else if (flags & 0x0400) add("abstract");
    if (flags & 0x0008) add("static");
    if (kind === "class") {
      // Порядок как в Java: модификаторы, затем «class/interface/enum/@interface».
      if (flags & 0x0010 && !(flags & 0x4000)) add("final");
      if (flags & 0x0200) add("interface");
      else if (flags & 0x2000) add("@interface");
      else if (flags & 0x4000) add("enum");
      else add("class");
    } else {
      if (flags & 0x0010) add("final");
      if (kind === "method") {
        if (flags & 0x0100) add("native"); if (flags & 0x0400) add("abstract"); if (flags & 0x0800) add("synchronized"); if (flags & 0x0040) add("/*bridge*/");
      } else {
        if (flags & 0x0040) add("volatile");
      }
      if (flags & 0x1000) add("/*synthetic*/");
    }
    return out.join(" ");
  }

  /* ----------------------------------------------------------- открыть файл */

  function decodeSmart(u8) {
    var t = new TextDecoder("utf-8", { fatal: false }).decode(u8), bad = 0, len = Math.min(t.length, 4000);
    for (var i = 0; i < len; i++) if (t.charCodeAt(i) === 0xfffd) bad++;
    if (len && bad / len > 0.02) { try { return new TextDecoder("windows-1251").decode(u8); } catch (e) { /* нет такой кодировки */ } }
    return t;
  }

  var TEXT_RE = /\.(ya?ml|json|txt|properties|xml|mf|java|sql|md|html?|cfg|conf|toml|csv|log|js|mjs|ts|kt|gradle|kts|sig|sh|bat|pro)$/i;

  /**
   * ArrayBuffer/Uint8Array → {kind:"zip"|"class"|"text"|"bin", entries:[{name,size,bytes()}], primary}.
   * bytes() читает и распаковывает запись лениво и один раз.
   */
  function openArchive(input, name) {
    var u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    function one(nm, text) {
      var e = { name: nm, size: u8.length, csize: u8.length, method: 0, dir: false, data: u8, text: text, bytes: function () { return Promise.resolve(u8); } };
      return e;
    }
    if (u8.length >= 4 && u8[0] === 0xca && u8[1] === 0xfe && u8[2] === 0xba && u8[3] === 0xbe) {
      var nm = name || "Unnamed.class";
      var e1 = one(nm);
      return Promise.resolve({ kind: "class", sourceName: nm, bytes: u8, entries: [e1], primary: e1 });
    }
    if (u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 3 || u8[2] === 5 || u8[2] === 7)) {
      var list;
      try { list = readZipIndex(u8); } catch (err) { return Promise.reject(err); }
      var entries = list.map(function (ze) {
        var cache;
        return {
          name: ze.name, size: ze.usize, csize: ze.csize, method: ze.method, dir: ze.dir,
          bytes: function () { if (cache) return cache; cache = inflateEntry(u8, ze); return cache; },
        };
      });
      var classes = entries.filter(function (e) { return /\.class$/i.test(e.name) && !e.dir; });
      var primary = classes.filter(function (e) { return !/\$/.test(e.name); })[0] || classes[0]
        || entries.filter(function (e) { return /(^|\/)plugin\.yml$|(^|\/)paper-plugin\.yml$/i.test(e.name); })[0]
        || entries.filter(function (e) { return !e.dir; })[0] || null;
      return Promise.resolve({ kind: "zip", sourceName: name || "archive", bytes: u8, entries: entries, classes: classes, primary: primary, zip: list });
    }
    var nm2 = name || "file.bin", isText = TEXT_RE.test(nm2) || !u8.some(function (x, i) { return i < 1024 && x === 0; });
    var e2 = one(nm2, isText ? decodeSmart(u8) : null);
    return Promise.resolve({ kind: isText ? "text" : "bin", sourceName: nm2, bytes: u8, entries: [e2], primary: e2 });
  }

  /* ----------------------------------------------------- мини-YAML, MANIFEST */

  /**
   * YAML без спецсинтаксиса: карты, списки, скаляры, кавычки, flow-списки `[a, b]`.
   * Строки «- key: value» превращаются в узлы с отступом +2 и пометкой item — тогда список
   * и продолжение его карты («- a: 1» / «  b: 2») разбираются одним и тем же кодом.
   * Порядок ключей сохраняется в ненумеруемом поле __order.
   */
  function parseYaml(text) {
    var nodes = [];
    String(text || "").replace(/\r/g, "").split("\n").forEach(function (raw) {
      var indent = raw.match(/^ */)[0].length, body = raw.trim();
      if (!body || body[0] === "#" || body === "---" || body === "...") return;
      var m = /^-(?:\s+(.*))?$/.exec(body);
      if (m) nodes.push({ indent: indent + 2, body: (m[1] || "").trim(), item: true, empty: !m[1] });
      else nodes.push({ indent: indent, body: body, item: false });
    });
    var n = nodes.length;
    function parseBlock(from, indent) {
      var node = nodes[from];
      if (!node) return { value: null, next: from };
      if (node.item) {
        var list = [];
        while (from < n && nodes[from].item && nodes[from].indent === indent) {
          var first = nodes[from];
          if (first.empty) {
            // «-» без содержимого: элемент — вложенный блок на следующих строках.
            from++;
            if (from < n && (nodes[from].indent > indent || !nodes[from].item)) { var r0 = parseBlock(from, nodes[from].indent); list.push(r0.value); from = r0.next; }
            else list.push(null);
            continue;
          }
          var kv = keyLine(first.body);
          if (!kv) { list.push(scalar(first.body)); from++; continue; }
          var item = {}, order = [];
          item[kv.key] = kv.value; order.push(kv.key);
          from++;
          if (kv.value === null) from = nested(item, kv.key, from, indent);
          // «- a: 1» и следующее «  b: 2» — одна карта: продолжение на том же отступе.
          while (from < n && nodes[from].indent === indent && !nodes[from].item) {
            var kv2 = keyLine(nodes[from].body);
            if (!kv2) break;
            item[kv2.key] = kv2.value; order.push(kv2.key);
            from++;
            if (kv2.value === null) from = nested(item, kv2.key, from, indent);
          }
          setOrder(item, order);
          list.push(item);
        }
        return { value: list, next: from };
      }
      var map = {}, order = [];
      while (from < n && nodes[from].indent === indent && !nodes[from].item) {
        var kv3 = keyLine(nodes[from].body);
        if (!kv3) { from++; continue; }
        map[kv3.key] = kv3.value; order.push(kv3.key);
        from++;
        if (kv3.value === null) from = nested(map, kv3.key, from, indent);
      }
      setOrder(map, order);
      return { value: map, next: from };
    }
    /** Блок под ключом: узлы глубже родителя либо «- » на отступе родителя. */
    function nested(map, key, from, indent) {
      var nx = nodes[from];
      if (!nx || !(nx.indent > indent || (nx.indent === indent && nx.item))) return from;
      var r = parseBlock(from, nx.indent);
      map[key] = r.value;
      return r.next;
    }
    function setOrder(obj, order) { Object.defineProperty(obj, "__order", { value: order, enumerable: false }); }
    /** Одно «key: value»; пустое значение → null, вложенный блок разбирается отдельно. */
    function keyLine(body) {
      var m = /^("[^"]*"|'[^']*'|[^:#\s][^:]*?)\s*:(?:\s+(.*))?$/.exec(body);
      if (!m) return null;
      return { key: scalar(m[1]), value: m[2] != null && m[2].trim() !== "" ? scalar(m[2].trim()) : null };
    }
    function scalar(s) {
      s = String(s).trim();
      if (s[0] === '"') { try { return JSON.parse(s); } catch (e) { return s.slice(1, -1); } }
      if (s[0] === "'") return s.slice(1, -1).replace(/''/g, "'");
      if (s[0] === "[") return splitFlow(s.slice(1, s.lastIndexOf("]"))).map(scalar);
      if (s[0] === "{") { var o = {}; splitFlow(s.slice(1, s.lastIndexOf("}"))).forEach(function (p) { var c = p.indexOf(":"); if (c > 0) o[scalar(p.slice(0, c))] = scalar(p.slice(c + 1)); }); return o; }
      if (/^(true|True|TRUE|yes|on)$/i.test(s) && !/^on$/i.test(s)) return true;
      if (/^(false|False|FALSE|no|off)$/i.test(s)) return false;
      if (/^(null|Null|NULL|~)$/.test(s)) return null;
      if (/^-?\d+$/.test(s)) return Number(s);
      if (/^-?\d+\.\d+([eE][-+]?\d+)?$/.test(s)) return Number(s);
      if (/^-?\d+[smhd]$/i.test(s)) return s;
      return s;
    }
    function splitFlow(s) {
      var out = [], cur = "", q = null;
      for (var k = 0; k < s.length; k++) {
        var c = s[k];
        if (q) { cur += c; if (c === q) q = null; continue; }
        if (c === '"' || c === "'") { q = c; cur += c; continue; }
        if (c === ",") { out.push(cur.trim()); cur = ""; continue; }
        cur += c;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    }
    var root = nodes.length ? parseBlock(0, nodes[0].indent) : { value: null };
    return root.value == null ? {} : root.value;
  }

  function parseManifest(text) {
    var out = {}, order = [], cur = null;
    String(text || "").replace(/\r\n?/g, "\n").split("\n").forEach(function (l) {
      if (l[0] === " " && cur != null) { out[cur] += l.slice(1); return; }
      if (!l.trim()) return;
      var m = /^([^:]+):\s?(.*)$/.exec(l);
      if (!m) return;
      cur = m[1].trim(); out[cur] = m[2]; order.push(cur);
    });
    Object.defineProperty(out, "__order", { value: order, enumerable: false });
    return out;
  }

  /* --------------------------------------------------------------- ZIP-write */

  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  /** Архив без сжатия (store): читается любым распаковщиком, собирается без зависимостей. */
  function zipStore(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    function push(b) { parts.push(b); offset += b.length; }
    function w16(a, v) { a.push(v & 255, (v >>> 8) & 255); }
    function w32(a, v) { a.push(v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255); }
    files.forEach(function (f) {
      var nameB = enc.encode(f.name), data = f.data instanceof Uint8Array ? f.data : enc.encode(String(f.data)), crc = crc32(data);
      var localAt = offset, lh = [];
      w32(lh, 0x04034b50); w16(lh, 20); w16(lh, 0x0800); w16(lh, 0); w16(lh, 0); w16(lh, 0x21); // 1980-01-01
      w32(lh, crc); w32(lh, data.length); w32(lh, data.length); w16(lh, nameB.length); w16(lh, 0);
      push(new Uint8Array(lh)); push(nameB); push(data);
      var ch = [];
      w32(ch, 0x02014b50); w16(ch, 20); w16(ch, 20); w16(ch, 0x0800); w16(ch, 0); w16(ch, 0); w16(ch, 0x21);
      w32(ch, crc); w32(ch, data.length); w32(ch, data.length); w16(ch, nameB.length); w16(ch, 0); w16(ch, 0);
      w16(ch, 0); w16(ch, 0); w32(ch, 0); w32(ch, localAt);
      central.push({ head: new Uint8Array(ch), name: nameB });
    });
    var cdStart = offset;
    central.forEach(function (c) { push(c.head); push(c.name); });
    var end = [];
    w32(end, 0x06054b50); w16(end, 0); w16(end, 0); w16(end, central.length); w16(end, central.length);
    w32(end, offset - cdStart); w32(end, cdStart); w16(end, 0);
    push(new Uint8Array(end));
    var all = new Uint8Array(offset), p = 0;
    parts.forEach(function (b) { all.set(b, p); p += b.length; });
    return all;
  }

  return {
    Buf: Buf, inflateRaw: inflateRaw, readZipIndex: readZipIndex, localDataOffset: localDataOffset, parseClass: parseClass, openArchive: openArchive,
    disassemble: disassemble, insText: insText, ref: ref, className: className, utf: utf,
    accessText: accessText, typeOf: typeOf, objName: objName, shortName: shortName, methodOf: methodOf, paramsOf: paramsOf, signature: signature,
    annotationText: annotationText, floatLit: floatLit, doubleLit: doubleLit, longLit: longLit,
    parseYaml: parseYaml, parseManifest: parseManifest, zipStore: zipStore, crc32: crc32, decodeSmart: decodeSmart,
    OP: OP, OPNAME: OPNAME, ATYPE: ATYPE, IF_COND: IF_COND, CMP_COND: CMP_COND, BINARY: BINARY, NEG: NEG, CAST: CAST, MH_KIND: MH_KIND, TAG: TAG,
    version: "0.2.1-revReady",
  };
});
