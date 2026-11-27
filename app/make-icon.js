/*
 * app/make-icon.js — собирает app/ruin.ico из PNG, нарисованных make-icon.ps1.
 * Формат: ICONDIR + ICONDIRENTRY[] + PNG-данные (Windows понимает PNG-записи, включая 256).
 * Запуск: powershell -File app\make-icon.ps1 && node app\make-icon.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

const SIZES = [256, 128, 48, 32, 16];
const dir = __dirname;

const blobs = SIZES.map((s) => {
  const p = path.join(dir, "icon-" + s + ".png");
  if (!fs.existsSync(p)) throw new Error("нет " + p + " — сначала прогони make-icon.ps1");
  return { size: s, data: fs.readFileSync(p) };
});

const header = Buffer.alloc(6 + 16 * blobs.length);
header.writeUInt16LE(0, 0);          // резерв
header.writeUInt16LE(1, 2);          // тип: иконка
header.writeUInt16LE(blobs.length, 4);

let off = header.length;
blobs.forEach((b, i) => {
  const at = 6 + 16 * i;
  const dim = b.size >= 256 ? 0 : b.size;
  header.writeUInt8(dim, at);        // ширина
  header.writeUInt8(dim, at + 1);    // высота
  header.writeUInt8(0, at + 2);      // палитра
  header.writeUInt8(0, at + 3);      // резерв
  header.writeUInt16LE(1, at + 4);   // плоскости
  header.writeUInt16LE(32, at + 6);  // бит на пиксель
  header.writeUInt32LE(b.data.length, at + 8);
  header.writeUInt32LE(off, at + 12);
  off += b.data.length;
});

const ico = path.join(dir, "ruin.ico");
fs.writeFileSync(ico, Buffer.concat([header, ...blobs.map((b) => b.data)]));
console.log(
  "иконка: " + ico + " · " + Math.round(fs.statSync(ico).size / 1024 * 10) / 10 + " КБ · " +
  blobs.map((b) => b.size + "px").join(", ")
);
