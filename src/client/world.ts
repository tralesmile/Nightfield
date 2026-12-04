// The village background: grass, the path, the village square, a pond, cottages, trees and other
// decorations. Everything here is static and drawn once into one offscreen canvas. The ground is
// painted at half resolution (one ground pixel = 2 world px) so it matches the pixel-art sprites.

import { FOREST_W, MARKET, MAX_PLAYERS, PENS, SHOP, WORLD_H, WORLD_W, plotRect } from "../shared/config.js";
import { shade, treeSprite } from "./sprites.js";

const HW = WORLD_W / 2;
const HH = WORLD_H / 2;

/** The pond, the well, cottages and lamps: also used for night lights and by the server-free decor. */
export const POND = { x: 330, y: 650, rx: 78, ry: 40 };
export const WELL = { x: 800, y: 616 };
export const COTTAGES = [380, 700, 1020, 1340].map((x, i) => ({ x, y: 990, roof: ["#b5523b", "#4f6fb0", "#6c8f3a", "#8a5aa8"][i] }));
export const LAMPS = [{ x: 545, y: 600 }, { x: 1055, y: 600 }, { x: 545, y: 445 }, { x: 1055, y: 445 }];
const SQUARE = { x0: 540, x1: 1060, y0: 446, y1: 594 };

// ---------- deterministic noise ----------

function hash(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function noise(x: number, y: number, s = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y);
  const fx = x - xi, fy = y - yi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
const fbm = (x: number, y: number, s = 0) => noise(x, y, s) * 0.6 + noise(x * 2.1, y * 2.1, s + 1) * 0.3 + noise(x * 4.3, y * 4.3, s + 2) * 0.1;

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------- ground (half resolution) ----------

/** True where the ground is covered by something drawn later (plots, pens), so no decor goes there. */
function covered(wx: number, wy: number, pad = 0): boolean {
  for (let p = 0; p < MAX_PLAYERS; p++) {
    const r = plotRect(p);
    if (wx > r.x - 30 - pad && wx < r.x + r.w + 30 + pad && wy > r.y - 34 - pad && wy < r.y + r.h + 26 + pad) return true;
  }
  for (const r of PENS) if (wx > r.x - 16 - pad && wx < r.x + r.w + 16 + pad && wy > r.y - 20 - pad && wy < r.y + r.h + 16 + pad) return true;
  return false;
}
const inPond = (wx: number, wy: number, grow = 0) => ((wx - POND.x) / (POND.rx + grow)) ** 2 + ((wy - POND.y) / (POND.ry + grow)) ** 2 < 1;
const pathEdge = (wx: number, top: boolean) => (top ? 470 : 570) + (noise(wx / 26, top ? 3 : 9, 5) - 0.5) * 8;
const onPath = (wx: number, wy: number) => wx >= FOREST_W && wy > pathEdge(wx, true) && wy < pathEdge(wx, false);
function inSquare(wx: number, wy: number): boolean {
  const r = 26;
  const cx = Math.max(SQUARE.x0 + r, Math.min(SQUARE.x1 - r, wx));
  const cy = Math.max(SQUARE.y0 + r, Math.min(SQUARE.y1 - r, wy));
  return Math.hypot(wx - cx, wy - cy) < r;
}

function paintGround(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = HW;
  c.height = HH;
  const g = c.getContext("2d")!;
  const img = g.createImageData(HW, HH);
  const px = img.data;
  const grass = ["#4a8a3c", "#529444", "#5a9d4b", "#63a653", "#6caf5b"].map(rgb);
  const pathC = ["#b99f6c", "#c4ab76", "#cdb581", "#d6bf8c"].map(rgb);
  const stone = ["#b3a891", "#a59a83", "#bfb59f", "#ab9f87"].map(rgb);
  const mortar = rgb("#857a65");
  const water = ["#2f6f9e", "#3a7fae", "#4a90bd"].map(rgb);
  const set = (x: number, y: number, col: [number, number, number]) => {
    if (x < 0 || y < 0 || x >= HW || y >= HH) return;
    const i = (y * HW + x) * 4;
    px[i] = col[0]; px[i + 1] = col[1]; px[i + 2] = col[2]; px[i + 3] = 255;
  };
  for (let y = 0; y < HH; y++) {
    for (let x = 0; x < HW; x++) {
      const wx = x * 2 + 1, wy = y * 2 + 1;
      // large soft patches of lighter and darker grass, dithered at the borders
      const n = fbm(wx / 170, wy / 170) + (hash(x, y, 3) - 0.5) * 0.12;
      let col = grass[Math.max(0, Math.min(4, Math.floor(n * 5.4 - 0.4)))];
      if (inSquare(wx, wy)) {
        // cobbles: offset rows of stones with mortar lines
        const row = Math.floor(y / 4);
        const bx = Math.floor((x + (row % 2) * 3) / 6);
        const edge = y % 4 === 0 || (x + (row % 2) * 3) % 6 === 0;
        col = edge ? mortar : stone[Math.floor(hash(bx, row, 7) * 4)];
        if (!edge && (x + y) % 6 === 1 && hash(x, y, 8) < 0.3) col = rgb(shade(`#${col.map((v) => v.toString(16).padStart(2, "0")).join("")}`, 1.08));
      } else if (onPath(wx, wy)) {
        const k = fbm(wx / 60, wy / 30, 4) + (hash(x, y, 5) - 0.5) * 0.25;
        col = pathC[Math.max(0, Math.min(3, Math.floor(k * 4.4 - 0.2)))];
        if (hash(x, y, 6) < 0.025) col = rgb("#9c8458"); // pebbles
        if (wy < pathEdge(wx, true) + 3 || wy > pathEdge(wx, false) - 3) col = rgb("#a38a5c"); // worn edge
      } else if (inPond(wx, wy, 8)) {
        if (inPond(wx, wy)) {
          const depth = 1 - (((wx - POND.x) / POND.rx) ** 2 + ((wy - POND.y) / POND.ry) ** 2);
          col = water[depth > 0.55 ? 0 : depth > 0.2 ? 1 : 2];
        } else col = hash(x, y, 9) < 0.5 ? rgb("#9b9384") : rgb("#c9b27e"); // stones and sand around the edge
      }
      set(x, y, col);
    }
  }
  g.putImageData(img, 0, 0);

  // small things painted on top of the grass, in ground pixels
  const dot = (x: number, y: number, col: string, w = 1, h = 1) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), w, h); };
  const free = (x: number, y: number) => {
    const wx = x * 2, wy = y * 2;
    return wx > FOREST_W + 6 && !onPath(wx, wy) && !inSquare(wx, wy) && !inPond(wx, wy, 14) && !covered(wx, wy);
  };
  // grass tufts and blades
  for (let i = 0; i < 2600; i++) {
    const x = hash(i, 1, 11) * HW, y = hash(i, 2, 11) * HH;
    if (!free(x, y)) continue;
    const dark = hash(i, 3, 11) < 0.6;
    const col = dark ? "#3e7533" : "#7dbb66";
    dot(x, y, col, 1, 2); dot(x + 2, y, col, 1, 2); dot(x + 1, y - 1, col, 1, 3);
  }
  // flowers, in loose clusters where the noise says so
  const petals = ["#ffffff", "#ffe066", "#ff9ccf", "#9ec5ff", "#ffb36b"];
  for (let i = 0; i < 1500; i++) {
    const x = hash(i, 4, 12) * HW, y = hash(i, 5, 12) * HH;
    if (noise(x / 30, y / 30, 13) < 0.58 || !free(x, y)) continue;
    const p = petals[Math.floor(noise(x / 50, y / 50, 14) * 5)];
    dot(x - 1, y, p); dot(x + 1, y, p); dot(x, y - 1, p); dot(x, y + 1, p); dot(x, y, "#f6c445");
    dot(x, y + 2, "#3e7533");
  }
  // dirt spots
  for (let i = 0; i < 60; i++) {
    const x = hash(i, 6, 15) * HW, y = hash(i, 7, 15) * HH;
    if (!free(x, y) || !free(x + 6, y + 3)) continue;
    g.fillStyle = "#7a6a45";
    g.beginPath(); g.ellipse(Math.round(x), Math.round(y), 4 + hash(i, 8, 15) * 3, 2 + hash(i, 9, 15) * 1.5, 0, 0, Math.PI * 2); g.fill();
    dot(x - 1, y, "#8f7d54", 2, 1);
  }
  // grass hanging over the path edges
  for (let x = FOREST_W / 2; x < HW; x += 1) {
    if (hash(x, 1, 16) < 0.45) continue;
    const wx = x * 2;
    if (inSquare(wx, pathEdge(wx, true) + 2) || inSquare(wx, pathEdge(wx, false) - 2)) continue;
    dot(x, pathEdge(wx, true) / 2, "#4f8e40", 1, 1 + Math.floor(hash(x, 2, 16) * 2));
    dot(x, pathEdge(wx, false) / 2 - 1, "#4f8e40", 1, 1 + Math.floor(hash(x, 3, 16) * 2));
  }
  // lily pads and pond glints
  for (const [dx, dy] of [[-30, -6], [18, 8], [38, -10], [-8, 14]]) {
    const x = (POND.x + dx) / 2, y = (POND.y + dy) / 2;
    g.fillStyle = "#3f8a3a"; g.beginPath(); g.arc(x, y, 3, 0.4, Math.PI * 2); g.lineTo(x, y); g.fill();
    dot(x - 1, y - 1, "#67b356");
  }
  dot((POND.x + 4) / 2, (POND.y - 4) / 2, "#f5a3c8", 2, 2);
  return c;
}

// ---------- decoration sprites (drawn with rectangles, in sprite pixels) ----------

type Pen = (x: number, y: number, w: number, h: number, col: string) => void;
function pixelCanvas(w: number, h: number, draw: (p: Pen) => void): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const g = c.getContext("2d")!;
  draw((x, y, ww, hh, col) => { g.fillStyle = col; g.fillRect(x, y, ww, hh); });
  return c;
}

function cottage(roof: string): HTMLCanvasElement {
  return pixelCanvas(34, 30, (p) => {
    const o = "#2b1d14", wall = "#ecdcb4", wallS = "#d2bf95", beam = "#6b4528";
    // chimney
    p(24, 1, 5, 8, o); p(25, 2, 3, 7, "#9a5a44"); p(25, 2, 3, 1, "#b8735a");
    // walls with timber beams
    p(3, 13, 28, 16, o); p(4, 14, 26, 14, wall); p(4, 25, 26, 3, wallS);
    for (const x of [4, 16, 28]) p(x, 14, 2, 14, beam);
    p(4, 14, 26, 1, beam);
    // roof: a trapezoid of shingle rows, darker every third row
    for (let y = 0; y < 13; y++) {
      const x0 = 7 - Math.floor(y / 2), x1 = 27 + Math.floor(y / 2);
      p(x0 - 1, y + 3, x1 - x0 + 2, 1, o);
      p(x0, y + 3, x1 - x0, 1, y % 3 === 2 ? shade(roof, 0.72) : y === 0 ? shade(roof, 1.25) : roof);
    }
    p(1, 15, 32, 1, o);
    // door with a step and knob
    p(14, 19, 7, 10, o); p(15, 20, 5, 9, "#7a4a26"); p(15, 20, 5, 1, "#93603a"); p(18, 24, 1, 1, "#f4d35e"); p(13, 29, 9, 1, "#8a8070");
    // windows: frame, glass, cross bar, and a flower box
    for (const wx of [6, 23]) {
      p(wx, 18, 6, 6, o); p(wx + 1, 19, 4, 4, "#9fd0ea"); p(wx + 1, 19, 2, 2, "#c9ecfa"); p(wx + 3, 19, 1, 4, o); p(wx + 1, 21, 4, 1, o);
      p(wx - 1, 24, 8, 2, "#7a4a26"); p(wx, 23, 1, 1, "#ff7aa8"); p(wx + 2, 23, 1, 1, "#ffe066"); p(wx + 4, 23, 1, 1, "#ff7aa8"); p(wx + 6, 23, 1, 1, "#ffe066");
    }
  });
}

function well(): HTMLCanvasElement {
  return pixelCanvas(18, 22, (p) => {
    const o = "#2b1d14";
    p(1, 3, 16, 4, o); p(2, 4, 14, 2, "#a8463a"); p(2, 3, 14, 1, "#c95b4c");
    p(3, 7, 2, 8, o); p(13, 7, 2, 8, o); p(3, 7, 1, 8, "#7a4a26"); p(14, 7, 1, 8, "#7a4a26");
    p(5, 9, 8, 1, "#7a4a26"); p(8, 10, 2, 3, "#6e6e72");
    p(1, 13, 16, 8, o); p(2, 14, 14, 6, "#9a9aa2");
    for (let y = 14; y < 20; y += 2) for (let x = 2 + ((y / 2) % 2) * 2; x < 16; x += 4) p(x, y, 3, 1, "#b8b8c0");
    p(3, 13, 12, 2, "#2a4a6a");
  });
}

function lamp(): HTMLCanvasElement {
  return pixelCanvas(8, 26, (p) => {
    const o = "#1f1a18";
    p(1, 0, 6, 7, o); p(2, 1, 4, 5, "#ffe9a0"); p(2, 1, 4, 1, "#fff6cf"); p(0, 0, 8, 1, o);
    p(3, 7, 2, 17, o); p(2, 23, 4, 3, o); p(3, 8, 1, 15, "#4a4440");
  });
}

function bush(v: number): HTMLCanvasElement {
  return pixelCanvas(16, 11, (p) => {
    const o = "#1c3a17", D = "#2f6427", L = "#4c9440", H = "#6fb85a";
    p(3, 0, 10, 11, o); p(1, 2, 14, 8, o); p(0, 4, 16, 5, o);
    p(4, 1, 8, 9, D); p(2, 3, 12, 6, D); p(1, 5, 14, 3, D);
    p(4, 2, 5, 3, L); p(2, 4, 4, 3, L); p(10, 3, 3, 2, L); p(5, 2, 2, 1, H); p(3, 4, 1, 1, H);
    const berry = v === 1 ? "#d9433a" : v === 2 ? "#ffffff" : "";
    if (berry) for (const [x, y] of [[5, 6], [9, 4], [12, 7], [3, 7], [8, 8]]) p(x, y, 1, 1, berry);
  });
}

function rock(): HTMLCanvasElement {
  return pixelCanvas(10, 7, (p) => {
    p(2, 0, 6, 7, "#3c3c44"); p(0, 2, 10, 5, "#3c3c44");
    p(2, 1, 6, 5, "#8c8c96"); p(1, 3, 8, 3, "#8c8c96"); p(3, 1, 3, 2, "#b0b0ba"); p(1, 5, 8, 1, "#6c6c76");
  });
}

function stump(): HTMLCanvasElement {
  return pixelCanvas(12, 9, (p) => {
    p(1, 2, 10, 7, "#3a2414"); p(0, 7, 12, 2, "#3a2414");
    p(2, 3, 8, 5, "#7a4e2a"); p(2, 1, 8, 3, "#3a2414"); p(3, 1, 6, 2, "#c9a46a"); p(5, 2, 2, 1, "#a07c4a");
  });
}

function mushrooms(): HTMLCanvasElement {
  return pixelCanvas(9, 6, (p) => {
    p(0, 0, 4, 2, "#c23a3a"); p(1, 0, 1, 1, "#fff"); p(1, 2, 2, 3, "#f1e6cf");
    p(5, 2, 4, 2, "#c23a3a"); p(7, 2, 1, 1, "#fff"); p(6, 4, 2, 2, "#f1e6cf");
  });
}

function flowerBed(): HTMLCanvasElement {
  return pixelCanvas(22, 8, (p) => {
    p(0, 2, 22, 6, "#5a3a1e"); p(1, 3, 20, 4, "#6e4a2c");
    const cols = ["#ff7aa8", "#ffe066", "#ffffff", "#c58cff"];
    for (let i = 0; i < 9; i++) {
      const x = 2 + i * 2 + (i % 2), y = i % 2 ? 1 : 3;
      p(x, y + 1, 1, 2, "#3e7533"); p(x, y, 1, 1, cols[i % 4]);
    }
  });
}

function signpost(): HTMLCanvasElement {
  return pixelCanvas(16, 16, (p) => {
    p(7, 5, 2, 11, "#3a2414"); p(0, 1, 16, 6, "#3a2414"); p(1, 2, 14, 4, "#a8743f"); p(2, 3, 10, 1, "#7a4a26"); p(2, 5, 7, 1, "#7a4a26");
  });
}

// ---------- the background ----------

/** Draws a decoration with its bottom centre at (x, y) in world px, with a soft shadow. */
function place(g: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, scale = 2, shadow = 0.25): void {
  const w = img.width * scale, h = img.height * scale;
  if (shadow > 0) {
    g.fillStyle = `rgba(0,0,0,${shadow})`;
    g.beginPath(); g.ellipse(x, y - 2, w * 0.42, Math.max(4, h * 0.09), 0, 0, Math.PI * 2); g.fill();
  }
  g.drawImage(img, Math.round(x - w / 2), Math.round(y - h), w, h);
}

export function buildBackground(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = WORLD_W;
  c.height = WORLD_H;
  const g = c.getContext("2d")!;
  g.imageSmoothingEnabled = false;
  g.drawImage(paintGround(), 0, 0, WORLD_W, WORLD_H);

  // the forest strip: rows of pixel trees, with a dark understorey along its edge
  g.fillStyle = "#1c3a19";
  g.fillRect(0, 0, FOREST_W, WORLD_H);
  let k = 0;
  for (let y = -10; y < WORLD_H + 20; y += 38) {
    for (let x = 16; x < FOREST_W + 10; x += 40) {
      const img = treeSprite((k++ % 3 === 0 ? 1 : 0) as 0 | 1);
      g.drawImage(img, x + ((y / 38) % 2 ? 14 : 0) - 24, y - 24, 48, 48);
    }
  }
  for (let y = 0; y < WORLD_H; y += 34) place(g, bush(Math.floor(hash(y, 1, 20) * 3)), FOREST_W + 4 + hash(y, 2, 20) * 10, y + 30, 2, 0.2);

  // flat decorations
  for (const cx of COTTAGES) {
    place(g, flowerBed(), cx.x - 52, cx.y + 30, 2, 0);
    place(g, flowerBed(), cx.x + 52, cx.y + 30, 2, 0);
  }
  for (let i = 0; i < 70; i++) {
    const x = FOREST_W + 30 + hash(i, 1, 21) * (WORLD_W - FOREST_W - 60), y = 30 + hash(i, 2, 21) * (WORLD_H - 60);
    if (covered(x, y, 10) || onPath(x, y) || onPath(x, y - 20) || inSquare(x, y) || inPond(x, y, 30) || nearDecor(x, y)) continue;
    const kind = hash(i, 3, 21);
    place(g, kind < 0.4 ? rock() : kind < 0.65 ? mushrooms() : kind < 0.85 ? stump() : bush(Math.floor(hash(i, 4, 21) * 3)), x, y, 2, kind < 0.65 ? 0.15 : 0.22);
  }

  // tall decorations: back (top of the map) to front
  for (let x = FOREST_W + 40; x < WORLD_W; x += 44 + hash(x, 1, 22) * 30) {
    if (hash(x, 2, 22) < 0.35) place(g, bush(Math.floor(hash(x, 3, 22) * 3)), x, 36 + hash(x, 4, 22) * 14);
    else place(g, treeSprite(hash(x, 5, 22) < 0.5 ? 1 : 0), x, 70 + hash(x, 6, 22) * 10, 3, 0.25);
  }
  for (let y = 120; y < WORLD_H - 60; y += 70) place(g, treeSprite(hash(y, 7, 22) < 0.6 ? 1 : 0), WORLD_W - 30 + hash(y, 8, 22) * 10, y + 40, 3, 0.25);
  place(g, signpost(), SQUARE.x0 + 6, SQUARE.y0 + 4, 2);
  for (const l of LAMPS) place(g, lamp(), l.x, l.y, 2, 0.2);
  place(g, well(), WELL.x, WELL.y, 2.4, 0.3);
  for (const cx of COTTAGES) place(g, cottage(cx.roof), cx.x, cx.y + 34, 2.6, 0.3);
  for (const [dx, dy] of [[-70, -10], [70, 6]]) place(g, bush(1), POND.x + dx, POND.y + dy + 16, 2);
  return c;
}

/** Spots kept clear of random decorations: cottages, the well, lamps and the stalls. */
function nearDecor(x: number, y: number): boolean {
  if (COTTAGES.some((c) => Math.abs(x - c.x) < 90 && y > c.y - 60)) return true;
  if (Math.hypot(x - WELL.x, y - WELL.y) < 50) return true;
  if (Math.hypot(x - MARKET.x, y - MARKET.y) < 90 || Math.hypot(x - SHOP.x, y - SHOP.y) < 90) return true;
  return LAMPS.some((l) => Math.hypot(x - l.x, y - l.y) < 30) || y < 100 || x > WORLD_W - 60;
}

/** Warm lights for the night: cottage windows and lamp posts (x, y, radius). */
export const NIGHT_LIGHTS: { x: number; y: number; r: number }[] = [
  ...COTTAGES.flatMap((c) => [{ x: c.x - 21, y: c.y + 10, r: 40 }, { x: c.x + 23, y: c.y + 10, r: 40 }]),
  ...LAMPS.map((l) => ({ x: l.x, y: l.y - 44, r: 70 })),
  { x: WELL.x, y: WELL.y - 20, r: 30 },
];
