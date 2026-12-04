// Builds public/fonts/nightfield-pixel.ttf, a small pixel font, from hand-drawn 5x7 glyphs.
// No font tools or downloads: the TrueType tables are written by hand below.
//   node scripts/make-font.mjs
// One font pixel is 128 units and the em is 1024 units (8 pixels), so the font looks sharpest at
// 8, 16 or 24 px. Characters missing here (emoji, accents) fall back to the next font in the CSS.
import { mkdirSync, writeFileSync } from "node:fs";

// Rows top to bottom: rows 0-6 sit on the baseline (row 6 is the bottom of a capital), rows 7-8 hang below.
const G = {
  " ": ["...", "...", "...", "...", "...", "...", "..."],
  A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  B: ["####.", "#...#", "#...#", "####.", "#...#", "#...#", "####."],
  C: [".###.", "#...#", "#....", "#....", "#....", "#...#", ".###."],
  D: ["####.", "#...#", "#...#", "#...#", "#...#", "#...#", "####."],
  E: ["#####", "#....", "#....", "####.", "#....", "#....", "#####"],
  F: ["#####", "#....", "#....", "####.", "#....", "#....", "#...."],
  G: [".###.", "#...#", "#....", "#.###", "#...#", "#...#", ".####"],
  H: ["#...#", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
  I: ["###", ".#.", ".#.", ".#.", ".#.", ".#.", "###"],
  J: ["..###", "...#.", "...#.", "...#.", "#..#.", "#..#.", ".##.."],
  K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
  L: ["#....", "#....", "#....", "#....", "#....", "#....", "#####"],
  M: ["#...#", "##.##", "#.#.#", "#.#.#", "#...#", "#...#", "#...#"],
  N: ["#...#", "#...#", "##..#", "#.#.#", "#..##", "#...#", "#...#"],
  O: [".###.", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  P: ["####.", "#...#", "#...#", "####.", "#....", "#....", "#...."],
  Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
  R: ["####.", "#...#", "#...#", "####.", "#.#..", "#..#.", "#...#"],
  S: [".####", "#....", "#....", ".###.", "....#", "....#", "####."],
  T: ["#####", "..#..", "..#..", "..#..", "..#..", "..#..", "..#.."],
  U: ["#...#", "#...#", "#...#", "#...#", "#...#", "#...#", ".###."],
  V: ["#...#", "#...#", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  W: ["#...#", "#...#", "#...#", "#.#.#", "#.#.#", "#.#.#", ".#.#."],
  X: ["#...#", "#...#", ".#.#.", "..#..", ".#.#.", "#...#", "#...#"],
  Y: ["#...#", "#...#", ".#.#.", "..#..", "..#..", "..#..", "..#.."],
  Z: ["#####", "....#", "...#.", "..#..", ".#...", "#....", "#####"],
  a: [".....", ".....", ".###.", "....#", ".####", "#...#", ".####"],
  b: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "####."],
  c: ["....", "....", ".###", "#...", "#...", "#...", ".###"],
  d: ["....#", "....#", ".####", "#...#", "#...#", "#...#", ".####"],
  e: [".....", ".....", ".###.", "#...#", "#####", "#....", ".###."],
  f: ["..##", ".#..", ".#..", "###.", ".#..", ".#..", ".#.."],
  g: [".....", ".....", ".####", "#...#", "#...#", "#...#", ".####", "....#", ".###."],
  h: ["#....", "#....", "####.", "#...#", "#...#", "#...#", "#...#"],
  i: ["#", ".", "#", "#", "#", "#", "#"],
  j: ["..#", "...", "..#", "..#", "..#", "..#", "..#", "#.#", ".#."],
  k: ["#...", "#...", "#..#", "#.#.", "##..", "#.#.", "#..#"],
  l: ["#.", "#.", "#.", "#.", "#.", "#.", ".#"],
  m: [".....", ".....", "##.#.", "#.#.#", "#.#.#", "#.#.#", "#.#.#"],
  n: [".....", ".....", "####.", "#...#", "#...#", "#...#", "#...#"],
  o: [".....", ".....", ".###.", "#...#", "#...#", "#...#", ".###."],
  p: [".....", ".....", "####.", "#...#", "#...#", "#...#", "####.", "#....", "#...."],
  q: [".....", ".....", ".####", "#...#", "#...#", "#...#", ".####", "....#", "....#"],
  r: ["....", "....", "#.##", "##..", "#...", "#...", "#..."],
  s: [".....", ".....", ".####", "#....", ".###.", "....#", "####."],
  t: [".#..", ".#..", "###.", ".#..", ".#..", ".#..", "..##"],
  u: [".....", ".....", "#...#", "#...#", "#...#", "#...#", ".####"],
  v: [".....", ".....", "#...#", "#...#", "#...#", ".#.#.", "..#.."],
  w: [".....", ".....", "#...#", "#...#", "#.#.#", "#.#.#", ".#.#."],
  x: [".....", ".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"],
  y: [".....", ".....", "#...#", "#...#", "#...#", "#...#", ".####", "....#", ".###."],
  z: [".....", ".....", "#####", "...#.", "..#..", ".#...", "#####"],
  0: [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
  1: [".#.", "##.", ".#.", ".#.", ".#.", ".#.", "###"],
  2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
  3: ["#####", "...#.", "..#..", "...#.", "....#", "#...#", ".###."],
  4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
  5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
  6: ["..##.", ".#...", "#....", "####.", "#...#", "#...#", ".###."],
  7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
  8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
  9: [".###.", "#...#", "#...#", ".####", "....#", "...#.", ".##.."],
  "!": ["#", "#", "#", "#", "#", ".", "#"],
  '"': ["#.#", "#.#"],
  "#": [".#.#.", ".#.#.", "#####", ".#.#.", "#####", ".#.#.", ".#.#."],
  $: ["..#..", ".####", "#.#..", ".###.", "..#.#", "####.", "..#.."],
  "%": ["##...", "##..#", "...#.", "..#..", ".#...", "#..##", "...##"],
  "&": [".##..", "#..#.", "#.#..", ".#...", "#.#.#", "#..#.", ".##.#"],
  "'": ["#", "#"],
  "(": [".#", "#.", "#.", "#.", "#.", "#.", ".#"],
  ")": ["#.", ".#", ".#", ".#", ".#", ".#", "#."],
  "*": [".....", "..#..", "#.#.#", ".###.", "#.#.#", "..#.."],
  "+": [".....", "..#..", "..#..", "#####", "..#..", "..#.."],
  ",": ["..", "..", "..", "..", "..", ".#", ".#", "#."],
  "-": ["....", "....", "....", "####"],
  ".": [".", ".", ".", ".", ".", ".", "#"],
  "/": ["....#", "....#", "...#.", "..#..", ".#...", "#....", "#...."],
  ":": [".", ".", "#", ".", ".", "#", "."],
  ";": ["..", "..", ".#", "..", "..", ".#", ".#", "#."],
  "<": ["...#", "..#.", ".#..", "#...", ".#..", "..#.", "...#"],
  "=": [".....", ".....", "#####", ".....", "#####"],
  ">": ["#...", ".#..", "..#.", "...#", "..#.", ".#..", "#..."],
  "?": [".###.", "#...#", "....#", "...#.", "..#..", ".....", "..#.."],
  "@": [".###.", "#...#", "#.###", "#.#.#", "#.###", "#....", ".###."],
  "[": ["##", "#.", "#.", "#.", "#.", "#.", "##"],
  "\\": ["#....", "#....", ".#...", "..#..", "...#.", "....#", "....#"],
  "]": ["##", ".#", ".#", ".#", ".#", ".#", "##"],
  "^": ["..#..", ".#.#.", "#...#"],
  _: [".....", ".....", ".....", ".....", ".....", ".....", ".....", "#####"],
  "`": ["#.", ".#"],
  "{": ["..#", ".#.", ".#.", "#..", ".#.", ".#.", "..#"],
  "|": ["#", "#", "#", "#", "#", "#", "#", "#"],
  "}": ["#..", ".#.", ".#.", "..#", ".#.", ".#.", "#.."],
  "~": [".....", ".....", ".##.#", "#..#."],
  "·": [".", ".", ".", "#"], // middle dot
  "×": [".....", "#...#", ".#.#.", "..#..", ".#.#.", "#...#"], // multiplication sign
  "…": [".....", ".....", ".....", ".....", ".....", ".....", "#.#.#"], // ellipsis
  "▸": ["...", "#..", "##.", "###", "##.", "#.."], // small right triangle
  "◂": ["...", "..#", ".##", "###", ".##", "..#"], // small left triangle
  "—": [".......", ".......", ".......", "#######"], // em dash
};

const P = 128; // units per font pixel
const EM = 1024;
const ASC = 8 * P;
const DESC = 2 * P;

// ---------- glyph outlines: one rectangle per horizontal run of pixels (clockwise) ----------

const chars = Object.keys(G).sort((a, b) => a.codePointAt(0) - b.codePointAt(0));
const glyphs = [{ contours: [], adv: 4 * P }]; // glyph 0: .notdef (empty)
for (const ch of chars) {
  const rows = G[ch];
  const w = Math.max(...rows.map((r) => r.length));
  const contours = [];
  rows.forEach((row, r) => {
    const yTop = (7 - r) * P, yBot = (6 - r) * P;
    for (let x = 0; x < row.length; ) {
      if (row[x] !== "#") { x++; continue; }
      let e = x;
      while (e < row.length && row[e] === "#") e++;
      // clockwise in y-up coordinates: top-left, top-right, bottom-right, bottom-left
      contours.push([[x * P, yTop], [e * P, yTop], [e * P, yBot], [x * P, yBot]]);
      x = e;
    }
  });
  glyphs.push({ contours, adv: (w + 1) * P, ch });
}

function encodeGlyph(g) {
  if (!g.contours.length) return Buffer.alloc(0);
  const pts = g.contours.flat();
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const parts = [];
  const head = Buffer.alloc(10);
  head.writeInt16BE(g.contours.length, 0);
  head.writeInt16BE(Math.min(...xs), 2); head.writeInt16BE(Math.min(...ys), 4);
  head.writeInt16BE(Math.max(...xs), 6); head.writeInt16BE(Math.max(...ys), 8);
  parts.push(head);
  const ends = Buffer.alloc(2 * g.contours.length);
  let n = -1;
  g.contours.forEach((c, i) => { n += c.length; ends.writeUInt16BE(n, i * 2); });
  parts.push(ends, Buffer.from([0, 0])); // no instructions
  parts.push(Buffer.alloc(pts.length, 0x01)); // every point on the curve, 16-bit deltas
  const coords = (arr) => { const b = Buffer.alloc(arr.length * 2); let prev = 0; arr.forEach((v, i) => { b.writeInt16BE(v - prev, i * 2); prev = v; }); return b; };
  parts.push(coords(xs), coords(ys));
  let buf = Buffer.concat(parts);
  if (buf.length % 2) buf = Buffer.concat([buf, Buffer.alloc(1)]);
  return buf;
}

// ---------- tables ----------

const glyfParts = glyphs.map(encodeGlyph);
const glyf = Buffer.concat(glyfParts);
const loca = Buffer.alloc((glyphs.length + 1) * 4);
let off = 0;
glyfParts.forEach((b, i) => { loca.writeUInt32BE(off, i * 4); off += b.length; });
loca.writeUInt32BE(off, glyphs.length * 4);

const allX = glyphs.flatMap((g) => g.contours.flat().map((p) => p[0]));
const allY = glyphs.flatMap((g) => g.contours.flat().map((p) => p[1]));
const maxAdv = Math.max(...glyphs.map((g) => g.adv));
const maxPts = Math.max(...glyphs.map((g) => g.contours.flat().length));
const maxCont = Math.max(...glyphs.map((g) => g.contours.length));

const head = Buffer.alloc(54);
head.writeUInt32BE(0x00010000, 0); head.writeUInt32BE(0x00010000, 4); // version, fontRevision 1.0
head.writeUInt32BE(0, 8); head.writeUInt32BE(0x5f0f3cf5, 12); // checksum adjustment (later), magic
head.writeUInt16BE(0b1011, 16); head.writeUInt16BE(EM, 18); // flags: baseline at 0, integer ppem, lsb at 0
head.writeBigInt64BE(0n, 20); head.writeBigInt64BE(0n, 28); // created, modified
head.writeInt16BE(Math.min(0, ...allX), 36); head.writeInt16BE(Math.min(...allY), 38);
head.writeInt16BE(Math.max(...allX), 40); head.writeInt16BE(Math.max(...allY), 42);
head.writeUInt16BE(0, 44); head.writeUInt16BE(8, 46); head.writeInt16BE(2, 48); // macStyle, lowestRecPPEM, fontDirectionHint
head.writeInt16BE(1, 50); head.writeInt16BE(0, 52); // long loca, glyphDataFormat

const hhea = Buffer.alloc(36);
hhea.writeUInt32BE(0x00010000, 0);
hhea.writeInt16BE(ASC, 4); hhea.writeInt16BE(-DESC, 6); hhea.writeInt16BE(0, 8);
hhea.writeUInt16BE(maxAdv, 10); hhea.writeInt16BE(0, 12); hhea.writeInt16BE(0, 14);
hhea.writeInt16BE(Math.max(...allX), 16); hhea.writeInt16BE(1, 18); hhea.writeInt16BE(0, 20);
hhea.writeUInt16BE(glyphs.length, 34);

const hmtx = Buffer.alloc(glyphs.length * 4);
glyphs.forEach((g, i) => { hmtx.writeUInt16BE(g.adv, i * 4); hmtx.writeInt16BE(0, i * 4 + 2); });

const maxp = Buffer.alloc(32);
maxp.writeUInt32BE(0x00010000, 0); maxp.writeUInt16BE(glyphs.length, 4);
maxp.writeUInt16BE(maxPts, 6); maxp.writeUInt16BE(maxCont, 8);
maxp.writeUInt16BE(1, 14); // maxZones
for (const o of [16, 18, 20, 22, 24, 26, 28, 30]) maxp.writeUInt16BE(0, o);

// cmap format 4: one segment per run of consecutive code points
const codes = glyphs.slice(1).map((g, i) => ({ cp: g.ch.codePointAt(0), gid: i + 1 }));
const segs = [];
for (const c of codes) {
  const last = segs[segs.length - 1];
  if (last && c.cp === last.end + 1 && c.gid === last.gid0 + (c.cp - last.start)) last.end = c.cp;
  else segs.push({ start: c.cp, end: c.cp, gid0: c.gid });
}
segs.push({ start: 0xffff, end: 0xffff, gid0: 1 }); // the required final segment maps to glyph 0
const segX2 = segs.length * 2;
const sub = Buffer.alloc(16 + segs.length * 8);
sub.writeUInt16BE(4, 0); sub.writeUInt16BE(sub.length, 2); sub.writeUInt16BE(0, 4);
sub.writeUInt16BE(segX2, 6);
const sr = 2 * 2 ** Math.floor(Math.log2(segs.length));
sub.writeUInt16BE(sr, 8); sub.writeUInt16BE(Math.log2(sr / 2), 10); sub.writeUInt16BE(segX2 - sr, 12);
segs.forEach((s, i) => {
  sub.writeUInt16BE(s.end, 14 + i * 2);
  sub.writeUInt16BE(s.start, 16 + segX2 + i * 2);
  const delta = s.start === 0xffff ? 1 : s.gid0 - s.start;
  sub.writeInt16BE(((delta + 32768) & 0xffff) - 32768, 16 + segX2 * 2 + i * 2);
  sub.writeUInt16BE(0, 16 + segX2 * 3 + i * 2);
});
const cmap = Buffer.concat([Buffer.from([0, 0, 0, 1, 0, 3, 0, 1, 0, 0, 0, 12]), sub]);

const names = { 0: "No copyright: drawn for Nightfield", 1: "Nightfield Pixel", 2: "Regular", 3: "Nightfield Pixel Regular 1.0", 4: "Nightfield Pixel", 5: "Version 1.0", 6: "NightfieldPixel-Regular" };
const recs = Object.entries(names).map(([id, s]) => ({ id: Number(id), data: Buffer.from(s, "utf16le").swap16() }));
const nameHead = Buffer.alloc(6 + recs.length * 12);
nameHead.writeUInt16BE(0, 0); nameHead.writeUInt16BE(recs.length, 2); nameHead.writeUInt16BE(nameHead.length, 4);
let so = 0;
recs.forEach((r, i) => {
  const o = 6 + i * 12;
  nameHead.writeUInt16BE(3, o); nameHead.writeUInt16BE(1, o + 2); nameHead.writeUInt16BE(0x409, o + 4);
  nameHead.writeUInt16BE(r.id, o + 6); nameHead.writeUInt16BE(r.data.length, o + 8); nameHead.writeUInt16BE(so, o + 10);
  so += r.data.length;
});
const name = Buffer.concat([nameHead, ...recs.map((r) => r.data)]);

const os2 = Buffer.alloc(96);
const avg = Math.round(glyphs.reduce((a, g) => a + g.adv, 0) / glyphs.length);
os2.writeUInt16BE(4, 0); os2.writeInt16BE(avg, 2); os2.writeUInt16BE(400, 4); os2.writeUInt16BE(5, 6);
os2.writeUInt16BE(0, 8); // fsType: installable
for (const [o, v] of [[10, 650], [12, 700], [14, 0], [16, 140], [18, 650], [20, 700], [22, 0], [24, 480], [26, 50], [28, 300]]) os2.writeInt16BE(v, o);
os2.writeInt16BE(0, 30); // family class
os2.writeUInt32BE(1, 42); // unicode range: Basic Latin + Latin-1
os2.write("NFLD", 58, "latin1");
os2.writeUInt16BE(0x40, 62); // regular
os2.writeUInt16BE(Math.min(...codes.map((c) => c.cp)), 64); os2.writeUInt16BE(Math.min(0xffff, Math.max(...codes.map((c) => c.cp))), 66);
os2.writeInt16BE(ASC, 68); os2.writeInt16BE(-DESC, 70); os2.writeInt16BE(0, 72);
os2.writeUInt16BE(ASC, 74); os2.writeUInt16BE(DESC, 76);
os2.writeUInt32BE(1, 78); // code page: Latin 1
os2.writeInt16BE(5 * P, 86); os2.writeInt16BE(7 * P, 88); os2.writeUInt16BE(0, 90); os2.writeUInt16BE(32, 92); os2.writeUInt16BE(1, 94);

const post = Buffer.alloc(32);
post.writeUInt32BE(0x00030000, 0); post.writeInt16BE(-P, 8); post.writeInt16BE(P, 10); post.writeUInt32BE(0, 12); // not monospaced

// ---------- the font file ----------

const tables = { "OS/2": os2, cmap, glyf, head, hhea, hmtx, loca, maxp, name, post };
const tags = Object.keys(tables).sort();
const checksum = (b) => {
  const p = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  let s = 0;
  for (let i = 0; i < p.length; i += 4) s = (s + p.readUInt32BE(i)) >>> 0;
  return s;
};
const n = tags.length;
const dir = Buffer.alloc(12 + n * 16);
const es = 2 ** Math.floor(Math.log2(n));
dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(n, 4); dir.writeUInt16BE(es * 16, 6);
dir.writeUInt16BE(Math.log2(es), 8); dir.writeUInt16BE(n * 16 - es * 16, 10);
let pos = dir.length;
const body = [];
tags.forEach((t, i) => {
  const b = tables[t];
  const o = 12 + i * 16;
  dir.write(t, o, "latin1");
  dir.writeUInt32BE(checksum(b), o + 4); dir.writeUInt32BE(pos, o + 8); dir.writeUInt32BE(b.length, o + 12);
  const padded = Buffer.concat([b, Buffer.alloc((4 - (b.length % 4)) % 4)]);
  body.push(padded);
  pos += padded.length;
});
const font = Buffer.concat([dir, ...body]);
const headPos = dir.readUInt32BE(12 + tags.indexOf("head") * 16 + 8);
font.writeUInt32BE((0xb1b0afba - checksum(font)) >>> 0, headPos + 8);

mkdirSync("public/fonts", { recursive: true });
writeFileSync("public/fonts/nightfield-pixel.ttf", font);
console.log(`public/fonts/nightfield-pixel.ttf: ${glyphs.length} glyphs, ${font.length} bytes`);
