// Draws the app icons (pixel art from a letter grid) and writes them as PNG files with only Node's zlib.
// Run: node scripts/make-icons.mjs   -> public/icons/*.png
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";

// 24 x 24 grid. Night sky, crescent moon, stars, a ripe pumpkin lit by a lantern glow.
const GRID = [
  "........................",
  "...............MMMM.....",
  "..s...........MMMMMM....",
  "..............MMM..MM...",
  ".............MMM........",
  "......s......MMM........",
  ".............MMM........",
  "..............MMM..MM...",
  "...............MMMMMM.s.",
  "................MMMM....",
  "........................",
  "...........gg...........",
  "..........gGg...........",
  "......ooooOGOoooo.......",
  ".....oOOOOOoOOOOOo......",
  "....oOOyOOOoOOOyOOo.....",
  "....oOyyyOOoOOyyyOo.....",
  "....oOOOOOOoOOOOOOo.....",
  "....oOOyyyyyyyyyOOo.....",
  "....oOOOyOyOyOyOOOo.....",
  ".....oOOOOOoOOOOOo......",
  "......ooooooooooo.......",
  "dddddddddddddddddddddddd",
  "DDDDDDDDDDDDDDDDDDDDDDDD",
];
const PAL = {
  M: [244, 226, 160], s: [200, 214, 255], g: [92, 168, 72], G: [60, 120, 52],
  o: [150, 62, 18], O: [236, 128, 36], y: [255, 222, 92], d: [60, 98, 48], D: [40, 66, 34],
};

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = r; raw[i + 1] = g; raw[i + 2] = b; raw[i + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** inset: fraction of the icon left as background on each side (maskable icons need a safe zone). */
function icon(size, inset, round) {
  const art = size * (1 - inset * 2);
  const cell = art / 24;
  const off = size * inset;
  return png(size, (x, y) => {
    // rounded-square mask for the plain icons
    if (round) {
      const r = size * 0.2;
      const cx = Math.min(Math.max(x + 0.5, r), size - r);
      const cy = Math.min(Math.max(y + 0.5, r), size - r);
      if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) > r) return [0, 0, 0, 0];
    }
    // sky gradient with a warm lantern glow behind the pumpkin
    const t = y / size;
    let bg = [18 + 14 * t, 24 + 18 * t, 46 + 10 * t];
    const gx = size * 0.45, gy = size * 0.72;
    const glow = Math.max(0, 1 - Math.hypot(x - gx, y - gy) / (size * 0.42));
    bg = bg.map((c, i) => c + glow * glow * [120, 80, 10][i]);
    const gxp = Math.floor((x - off) / cell), gyp = Math.floor((y - off) / cell);
    let ch = ".";
    if (gxp >= 0 && gxp < 24 && gyp >= 0 && gyp < 24) ch = GRID[gyp][gxp];
    else if (y - off >= art * 22 / 24) ch = gyp >= 23 || y - off >= art ? "D" : "d"; // grass runs to the edge
    const c = PAL[ch] ?? bg;
    return [Math.round(c[0]), Math.round(c[1]), Math.round(c[2]), 255];
  });
}

const dir = new URL("../public/icons/", import.meta.url);
mkdirSync(dir, { recursive: true });
const out = {
  "icon-192.png": icon(192, 0.06, true),
  "icon-512.png": icon(512, 0.06, true),
  "maskable-512.png": icon(512, 0.14, false),
  "apple-touch-icon.png": icon(180, 0.06, false),
};
for (const [name, buf] of Object.entries(out)) {
  writeFileSync(new URL(name, dir), buf);
  console.log(`public/icons/${name}  ${buf.length} bytes`);
}
