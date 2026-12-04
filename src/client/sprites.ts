// Pixel-art sprites drawn in code: each sprite is a grid of palette letters, rendered once onto a
// small offscreen canvas and then drawn scaled up with smoothing off. No image files needed.

type Palette = Record<string, string>;
type Grid = string[];

const cache = new Map<string, HTMLCanvasElement>();

/** Renders a letter grid to a canvas, one canvas pixel per letter ("." is transparent). */
function render(grid: Grid, pal: Palette): HTMLCanvasElement {
  const h = grid.length;
  const w = Math.max(...grid.map((r) => r.length));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < grid[y].length; x++) {
      const col = pal[grid[y][x]];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

function sprite(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    c = make();
    cache.set(key, c);
  }
  return c;
}

/** Darkens (f < 1) or lightens (f > 1) a #rrggbb colour. */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(f < 1 ? v * f : v + (255 - v) * (f - 1))));
  const r = ch((n >> 16) & 255), g = ch((n >> 8) & 255), b = ch(n & 255);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, "0")}`;
}

/** Draws a sprite centred on (x, y) at `scale` world pixels per sprite pixel; flip mirrors it. */
export function blit(ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, scale: number, flip = false): void {
  const w = img.width * scale;
  const h = img.height * scale;
  if (flip) {
    ctx.save();
    ctx.translate(Math.round(x), 0);
    ctx.scale(-1, 1);
    ctx.drawImage(img, Math.round(-w / 2), Math.round(y - h / 2), w, h);
    ctx.restore();
  } else ctx.drawImage(img, Math.round(x - w / 2), Math.round(y - h / 2), w, h);
}

const OUT = "#2b1d14";
const SKIN = "#ffd2a1";

// ---------- people ----------

const HEAD: Grid = [
  "....oooo....",
  "...oHHhho...",
  "..ohHhhhho..",
  "..ohhssesso.",
  "..ohsssssso.",
  "...ossssso..",
];
const HAT: Grid = [
  "....oooo....",
  "...oyyyyo...",
  ".ooyYYYYyoo.",
  "oyyyyyyyyyyo",
  "..ohssseso..",
  "...ossssso..",
];
const MASK: Grid = [
  "....oooo....",
  "...ohhhho...",
  "..ohhhhhho..",
  "..ommmmwmmo.",
  "..ohsssssso.",
  "...ossssso..",
];
const TORSO: Grid = [
  "...occccoo..",
  "..oCccccco..",
  ".soCcCcccos.",
  ".soCcCcccos.",
  "..okkkkkko..",
];
const TORSO_SWING: Grid = [
  "...occccoo..",
  "..oCccccco..",
  "..oCcCccccss",
  ".soCcCcccoo.",
  ".s.okkkkko..",
];
const LEGS_STAND: Grid = [
  "...oppppo...",
  "...opppppo..",
  "...op..po...",
  "...op..po...",
  "...bb..bb...",
];
const LEGS_STRIDE: Grid = [
  "...oppppo...",
  "..opppoppo..",
  "..opo..opo..",
  ".obo....opo.",
  ".bb......bb.",
];

export type Look = "none" | "farmer" | "raider";

/** Cosmetic hats: three rows that replace the top of the head. */
const HATS: Record<string, { rows: Grid; pal: Palette }> = {
  "hat:cap": { rows: ["...oooooo...", "..orrrrrro..", "..orrrrrRRRo"], pal: { r: "#d9433a", R: "#a32a22" } },
  "hat:beanie": { rows: ["....oBo.....", "...oBBBBo...", "..oBbBbBbo.."], pal: { B: "#4f8de6", b: "#2f5fb0" } },
  "hat:flowers": { rows: ["....oooo....", "...ohhhho...", "..FhYhFhYFo."], pal: { F: "#ff8fc8", Y: "#ffe066" } },
  "hat:tophat": { rows: ["...oKKKKo...", "...oKRRKo...", ".ooKKKKKKoo."], pal: { K: "#2b2b33", R: "#c23a3a" } },
  "hat:crown": { rows: ["..o.o..o.o..", "..oGoGGoGo..", "..oGGRGGGo.."], pal: { G: "#ffd700", R: "#d9433a" } },
};

/**
 * A player sprite (12x16), facing right. Frames 0-3 make the walk cycle (0 and 2 stand).
 * `outfit` is the shirt colour; `hatColor` overrides the farmer's straw hat.
 */
export function playerSprite(outfit: string, look: Look, frame: number, hat = ""): HTMLCanvasElement {
  const f = frame === 4 ? 4 : frame % 4; // frame 4: standing with the arm out (tool swing)
  const cosmetic = look !== "raider" ? HATS[hat] : undefined; // raiders hide behind a mask, no hats
  return sprite(`p:${outfit}:${look}:${f}:${cosmetic ? hat : ""}`, () => {
    let head = look === "farmer" ? HAT : look === "raider" ? MASK : HEAD;
    if (cosmetic) head = [...cosmetic.rows, ...HEAD.slice(3)];
    const torso = f === 3 || f === 4 ? TORSO_SWING : TORSO;
    const legs = f === 1 || f === 3 ? LEGS_STRIDE : LEGS_STAND;
    return render([...head, ...torso, ...legs], {
      o: OUT, h: "#6b4226", H: "#8a5a34", k: "#4a3020", s: SKIN, e: "#1a1a1a", c: outfit, C: shade(outfit, 0.72),
      p: "#3d4b6e", b: "#2b1d14", y: "#ecd27a", Y: "#b8963c", m: "#1a1a1a", w: "#ffffff",
      ...(cosmetic?.pal ?? {}),
    });
  });
}

const VILLAGER: Grid = [
  ".........nN.",
  "......nnn...",
  "....onnnno..",
  "...onnnnnno.",
  "..onnnnnnnno",
  "..ossssssso.",
  "..ossl-ls.o.",
  "...ossssso..",
  "..ogggggo...",
  ".ogggggggsss",
  ".ogGgggggo..",
  ".ogGggggggss",
  ".ogGgggggo..",
  "ogggGggggo..",
  "ogggGgggggo.",
  ".ooooooooo..",
];

/** A sleepwalker in a nightgown and nightcap, arms out ahead. Two bobbing frames. */
export function villagerSprite(frame: number): HTMLCanvasElement {
  const f = frame % 2;
  return sprite(`v:${f}`, () => {
    const g = [...VILLAGER];
    if (f === 1) {
      // feet shuffle: the hem shifts a pixel
      g[14] = ".ogggGggggo.";
      g[15] = "..ooooooooo.";
    }
    return render(g, {
      o: "#3b3550", n: "#6f7fd6", N: "#ffffff", s: SKIN, l: "#3a2a20", "-": SKIN,
      g: "#ddd8f4", G: "#bdb6e0",
    });
  });
}

// ---------- props ----------

const BALE: Grid = [
  "..oooooooooooo..",
  ".oyyyYyyyyyYyyo.",
  "oyyyyYyyyyyYyyyo",
  "oyYyyYyyYyyYyyyo",
  "oyyyyYyyyyyYyYyo",
  "oyyyyBbbbbbBbyyo",
  "oyyYyYyyyyyYyyyo",
  "oyyyyYyyYyyYyyyo",
  "oyYyyYyyyyyYyYyo",
  "oyyyyYyyyyyYyyyo",
  ".oYYYYYYYYYYYYo.",
  "..oooooooooooo..",
];
const BARREL: Grid = [
  "..oooooooo..",
  ".obbbbbbbbo.",
  "oBwwwwwwwwBo",
  "obbBbbbBbbbo",
  "obbBbbbBbbbo",
  "oiiiiiiiiiio",
  "obbBbbbBbbbo",
  "obbBbbbBbbbo",
  "obbBbbbBbbbo",
  "oiiiiiiiiiio",
  "obbBbbbBbbbo",
  "obbBbbbBbbbo",
  ".obbbbbbbbo.",
  "..oooooooo..",
];
const PUMPKIN: Grid = [
  "......gg......",
  ".....gg.......",
  "...oooggooo...",
  "..oPPpPPpPPo..",
  ".oPPPpPPpPPPo.",
  "oPPPPpPPpPPPPo",
  "oPPPPpPPpPPPPo",
  "oPPPPpPPpPPPPo",
  "oPPPPpPPpPPPPo",
  ".oPPPpPPpPPPo.",
  "..oPPpPPpPPo..",
  "...oooooooo...",
];

export function propSprite(kind: string): HTMLCanvasElement {
  return sprite(`prop:${kind}`, () => {
    if (kind === "bale") return render(BALE, { o: "#7a5a1e", y: "#e8c65c", Y: "#c79f38", B: "#8a6a2a", b: "#a07c34" });
    if (kind === "barrel") return render(BARREL, { o: "#3a2414", b: "#8f5c2c", B: "#6e4420", w: "#a7743f", i: "#5b5f66" });
    return render(PUMPKIN, { o: "#7a3a0e", P: "#e8761d", p: "#c25a10", g: "#3f7a2a" });
  });
}

// ---------- crops ----------

const SPROUTS: Grid[] = [
  [
    "..........",
    "..........",
    "..........",
    "..........",
    "..........",
    "...g..g...",
    "....gg....",
    "....g.....",
    "...dddd...",
    "..........",
  ],
  [
    "..........",
    "..........",
    "..........",
    "..g....g..",
    "..gg..gg..",
    "...gggg...",
    "....gg....",
    "....g.....",
    "...dddd...",
    "..........",
  ],
  [
    "..........",
    "....GG....",
    ".g..GG..g.",
    ".gg.gg.gg.",
    "..gggggg..",
    "...gggg...",
    "....gg....",
    "....g.....",
    "...dddd...",
    "..........",
  ],
];

const SEED_MOUND: Grid = [
  "..........",
  "..........",
  "..........",
  "..........",
  "..........",
  "..........",
  "....s.....",
  "...dddd...",
  "..dDDDDd..",
  "..........",
];

/** Growth stage of a crop that is not ripe yet: 0 seed, 1 sprout, 2 leafy (ripe is stage 3). */
export const growthStage = (progress: number) => (progress >= 100 ? 3 : progress < 25 ? 0 : progress < 55 ? 1 : 2);

/** A growing crop: a seed mound, a sprout, then a leafy plant. */
export function sproutSprite(progress: number): HTMLCanvasElement {
  const i = growthStage(progress);
  if (i === 0) return sprite("sprout:seed", () => render(SEED_MOUND, { s: "#8fd46a", d: "#5a3a22", D: "#4a2e18" }));
  return sprite(`sprout:${i}`, () => render(SPROUTS[i], { g: "#4fa83a", G: "#8fd46a", d: "#4a2e18" }));
}

/** A crop the ghost withered: the tall sprout in dead browns. */
export function witheredSprite(): HTMLCanvasElement {
  return sprite("withered", () => render(SPROUTS[2], { g: "#a89a72", G: "#d6cba0", d: "#2a1d10" }));
}

const RIPE: Record<string, Grid> = {
  carrot: [
    "..g..g.g..",
    "...g.gg...",
    "....gg....",
    "..oMMMMo..",
    "..oMmMMo..",
    "...oMMMo..",
    "...oMmo...",
    "....oMo...",
    "....oo....",
    "..........",
  ],
  potato: [
    "...g..g...",
    "....gg....",
    "..oooooo..",
    ".oMMMMMMo.",
    "oMMmMMMMMo",
    "oMMMMMmMMo",
    "oMmMMMMMMo",
    ".oMMMMmMo.",
    "..oooooo..",
    "..........",
  ],
  corn: [
    "....oo....",
    "...oMMo...",
    "..goMmog..",
    "..goMMog..",
    ".ggoMmogg.",
    ".ggoMMogg.",
    "..ggMMgg..",
    "...gggg...",
    "....gg....",
    "..........",
  ],
  pumpkin: [
    ".....g....",
    "....gg....",
    "..oooooo..",
    ".oMMmMMmo.",
    "oMMMmMMmMo",
    "oMMMmMMmMo",
    "oMMMmMMmMo",
    ".oMMmMMmo.",
    "..oooooo..",
    "..........",
  ],
  moonmelon: [
    "...oooo...",
    "..oMWMMo..",
    ".oMWmMMmo.",
    "oMMmMMmMMo",
    "oMmMMmMMmo",
    "oMMmMMmMMo",
    "oMmMMmMMmo",
    ".oMMmMMmo.",
    "..oMMMMo..",
    "...oooo...",
  ],
};

/** A ripe crop, coloured by its crop or mutation colour. */
export function ripeSprite(cropId: string, color: string): HTMLCanvasElement {
  return sprite(`ripe:${cropId}:${color}`, () => render(RIPE[cropId] ?? RIPE.carrot, {
    o: shade(color, 0.45), M: color, m: shade(color, 0.75), W: shade(color, 1.6), g: "#4fa83a",
  }));
}

// ---------- scenery ----------

const PINE: Grid = [
  ".......oo.......",
  "......oDDo......",
  ".....oDLDDo.....",
  "....oDLDDDDo....",
  "......oDDo......",
  "....oDLLDDDo....",
  "...oDLDDDDDDo...",
  "..oDLDDDDDDDDo..",
  ".....oDDDDo.....",
  "...oDLLDDDDDo...",
  "..oDLDDDDDDDDo..",
  ".oDLDDDDDDDDDDo.",
  "oDDDDDDDDDDDDDDo",
  ".oooooobboooooo.",
  "......obbo......",
  "......obbo......",
];
const OAK: Grid = [
  ".....oooooo.....",
  "...ooLLLDDDoo...",
  "..oLLLDDDDDDDo..",
  ".oLLDDDDDDDDDDo.",
  ".oLDDDDDDDLDDDo.",
  "oLDDDDDDDLLDDDDo",
  "oDDDLDDDDDDDDDDo",
  "oDDLLDDDDDDDDDDo",
  ".oDDDDDDDDDDDDo.",
  ".oDDDDDDDDDDDdo.",
  "..ooDDDDDDDdoo..",
  "....oooooooo....",
  "......obbo......",
  "......obbo......",
  ".....obbbbo.....",
  "......oooo......",
];

export function treeSprite(kind: 0 | 1): HTMLCanvasElement {
  return sprite(`tree:${kind}`, () => render(kind ? OAK : PINE, {
    o: "#122410", D: "#2f5d27", L: "#4a8a3a", d: "#24481e", b: "#5a3a1e",
  }));
}

const STALL: Grid = [
  "..oooooooooooooooooooooooooooo..",
  ".oAAAAwwwwAAAAwwwwAAAAwwwwAAAAo.",
  "oAAAAwwwwAAAAwwwwAAAAwwwwAAAAwwo",
  "oAAAAwwwwAAAAwwwwAAAAwwwwAAAAwwo",
  "oaaaawwwwaaaawwwwaaaawwwwaaaawwo",
  ".oaao.oaao.oaao.oaao.oaao.oaao..",
  "..pp..........................pp",
  "..pp..........................pp",
  "..pp..........................pp",
  "..pp..........................pp",
  "..pp..........................pp",
  "oooooooooooooooooooooooooooooooo",
  "oWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWo",
  "oWkkkkkkkkkkkkkkkkkkkkkkkkkkkkWo",
  "oWkkkkkkkkkkkkkkkkkkkkkkkkkkkkWo",
  "oWkkkkkkkkkkkkkkkkkkkkkkkkkkkkWo",
  "oWkkkkkkkkkkkkkkkkkkkkkkkkkkkkWo",
  "oWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWo",
  "oooooooooooooooooooooooooooooooo",
];

/** A market stall with a striped awning in the given colour (32x19). */
export function stallSprite(color: string): HTMLCanvasElement {
  return sprite(`stall:${color}`, () => render(STALL, {
    o: "#2b1d14", A: color, a: shade(color, 0.7), w: "#f4efe4", p: "#6b4a2b", W: "#8f6638", k: "#6e4a28",
  }));
}

const DOG: Grid = [
  ".oo...oo......",
  "oBBo.oBBo.....",
  "oBffffffBo....",
  ".offefffo.....",
  ".offffffo...t.",
  "onffffffo..ot.",
  ".oRRRRffo.ot..",
  "..offffffoo...",
  "..offffffffo..",
  "..offfoffffo..",
  "..ofo.ofo.fo..",
  "..oo..oo..oo..",
];

/** The guard dog, sitting. Frame 1 moves the tail. */
export function dogSprite(frame: number): HTMLCanvasElement {
  const f = frame % 2;
  return sprite(`dog:${f}`, () => {
    const g = [...DOG];
    if (f === 1) {
      g[4] = ".offffffo.....";
      g[5] = "onffffffo.....";
      g[6] = ".oRRRRffo.ott.";
    }
    return render(g, { o: "#3a2414", B: "#7a4e2a", f: "#b07840", e: "#111111", n: "#111111", R: "#d9433a", t: "#7a4e2a" });
  });
}

// ---------- ground tiles (20x20, drawn at 2x so one tile is 40 world px) ----------

function noiseTile(key: string, base: string, specks: [string, number][], seed: number, extra?: (g: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  return sprite(key, () => {
    const c = document.createElement("canvas");
    c.width = c.height = 20;
    const g = c.getContext("2d")!;
    g.fillStyle = base;
    g.fillRect(0, 0, 20, 20);
    let s = seed;
    const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
    for (const [col, n] of specks) {
      g.fillStyle = col;
      for (let i = 0; i < n; i++) g.fillRect(Math.floor(rnd() * 20), Math.floor(rnd() * 20), 1, 1);
    }
    extra?.(g);
    return c;
  });
}

export function grassTile(variant: number): HTMLCanvasElement {
  const v = variant % 2;
  return noiseTile(`grass:${v}`, v ? "#62a04e" : "#5a9748", [["#4e8a3e", 16], ["#74b45c", 10]], 11 + v * 7, (g) => {
    // a few blade tufts
    g.fillStyle = "#3f7a33";
    const spots = v ? [[4, 6], [14, 13], [9, 17]] : [[12, 4], [5, 14], [16, 9]];
    for (const [x, y] of spots) { g.fillRect(x, y, 1, 2); g.fillRect(x + 2, y, 1, 2); g.fillRect(x + 1, y - 1, 1, 3); }
  });
}

export function pathTile(variant: number): HTMLCanvasElement {
  const v = variant % 2;
  return noiseTile(`path:${v}`, "#c8b07a", [["#b39a64", 30], ["#dcc590", 16]], 5 + v * 13, (g) => {
    g.fillStyle = "#9a8456";
    const stones = v ? [[3, 4], [13, 15]] : [[15, 5], [6, 12]];
    for (const [x, y] of stones) { g.fillRect(x, y, 2, 1); g.fillRect(x, y + 1, 3, 1); }
  });
}

/** One tile of a raised bed: a mounded soil row with a lit top, a shaded front face and a furrow. */
export function soilTile(owned: boolean): HTMLCanvasElement {
  return sprite(`soil:${owned}`, () => {
    const c = document.createElement("canvas");
    c.width = c.height = 20;
    const g = c.getContext("2d")!;
    const top = owned ? "#7a5232" : "#867259", topL = owned ? "#8d633d" : "#958268", face = owned ? "#5c3b21" : "#6e5d48";
    const furrow = owned ? "#3f2814" : "#584a3a";
    g.fillStyle = furrow; g.fillRect(0, 0, 20, 20);
    g.fillStyle = top; g.fillRect(0, 2, 20, 12);
    g.fillStyle = topL; g.fillRect(0, 2, 20, 2);
    g.fillStyle = face; g.fillRect(0, 14, 20, 3);
    let seed = 5;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = rnd() < 0.5 ? (owned ? "#6a4428" : "#7a6650") : (owned ? "#9a7048" : "#a08d72");
      g.fillRect(Math.floor(rnd() * 20), 4 + Math.floor(rnd() * 10), 1, 1);
    }
    g.fillStyle = owned ? "#4a301a" : "#605040";
    for (let i = 0; i < 6; i++) g.fillRect(Math.floor(rnd() * 19), 15, 2, 1);
    return c;
  });
}

/** A wooden plank border piece for plot frames (8x6), lit on top. */
export function plankSprite(): HTMLCanvasElement {
  return sprite("plank", () => render([
    "oooooooo",
    "WwwwwwWW",
    "wwWwwwww",
    "wwwwwnww",
    "dddddddd",
    "oooooooo",
  ], { o: "#3a2414", W: "#b98a52", w: "#a3743f", d: "#7a5230", n: "#5a3a20" }));
}

// ---------- plot fences (cosmetic) ----------

const FENCES: Record<string, { post: Grid; rail: Grid; pal: Palette }> = {
  "fence:picket": {
    post: ["..o.", ".oWo", ".oWo", ".oWo", ".oWo", ".oWo", ".oWo", ".ooo"],
    rail: ["....", "....", "WWWW", "SSSS", "....", "WWWW", "SSSS", "...."],
    pal: { o: "#8a8676", W: "#f2efe6", S: "#c9c4b4" },
  },
  "fence:hedge": {
    post: [".oo.", "oLDo", "oDLo", "oDDo", "oDLo", "oLDo", "oDDo", ".oo."],
    rail: ["oooo", "LDLD", "DDLD", "DLDD", "LDDL", "DDLD", "DLDD", "oooo"],
    pal: { o: "#1c4419", D: "#2f6e2a", L: "#4f9a3e" },
  },
  "fence:stone": {
    post: ["oooo", "oGgo", "oggo", "oooo", "oGgo", "oggo", "oGgo", "oooo"],
    rail: ["oooo", "Gggo", "gggo", "oooo", "ggGo", "gggo", "oooo", "...."],
    pal: { o: "#5a5a62", G: "#c2c2ca", g: "#9a9aa2" },
  },
};

/** A fence piece (4x8): a post, or a rail segment between posts. */
export function fenceSprite(id: string, part: "post" | "rail"): HTMLCanvasElement | null {
  const f = FENCES[id];
  if (!f) return null;
  return sprite(`fence:${id}:${part}`, () => render(f[part], f.pal));
}

// ---------- farm animals (Pet Chase) ----------
// Facing right; two walk frames that swap the legs.
const ANIMALS: Record<string, { body: Grid; legs: [Grid, Grid]; pal: Palette }> = {
  chicken: {
    body: [
      "......rr..",
      ".....rwwk.",
      ".....wwwwy",
      "t...wwwww.",
      "tw.wwwwww.",
      "twwwwWwww.",
      ".wwwWWwww.",
      "..wwwwww..",
    ],
    legs: [["....y.y...", "...yy.yy.."], [".....yy...", "....yyy..."]],
    pal: { w: "#f6f3ea", W: "#d9d2c0", r: "#e0413a", y: "#f2b33d", k: "#1d1d1d", t: "#d9d2c0" },
  },
  pig: {
    body: [
      "..........PP..",
      "..pppppppPppP.",
      ".pppppppppppkp",
      "tppppppppppppnn",
      ".pppppppppppnn",
      "..ppppppppppp.",
    ],
    legs: [["...ll....ll...", "...ll....ll..."], ["..ll....ll....", "....ll....ll.."]],
    pal: { p: "#f4a9b8", P: "#d97f95", k: "#1d1d1d", n: "#e88aa0", t: "#d97f95", l: "#d97f95" },
  },
  sheep: {
    body: [
      "...wwwwww.....",
      ".wwwwWwwwwKK..",
      "wwWwwwwwwwKkK.",
      "wwwwwwwWwwKKKK",
      ".wwwWwwwwwKK..",
      "..wwwwwwww....",
    ],
    legs: [["..K..K..K.K...", "..K..K..K.K..."], [".K..K..K.K....", "...K..K..K.K.."]],
    pal: { w: "#f4f1e6", W: "#d8d3c2", K: "#3a3333", k: "#ffffff" },
  },
};

export function animalSprite(kind: string, frame: number): HTMLCanvasElement {
  const a = ANIMALS[kind] ?? ANIMALS.chicken;
  const f = frame % 2;
  return sprite(`animal:${kind}:${f}`, () => render([...a.body, ...a.legs[f]], a.pal));
}

// ---------- hand-held things ----------

/** Tools drawn in a farmer's hand: a hoe for planting, a sickle for harvesting, a sack for stealing, a lantern at night. */
export function toolSprite(kind: "hoe" | "sickle" | "sack" | "lantern"): HTMLCanvasElement {
  return sprite(`tool:${kind}`, () => {
    if (kind === "hoe") return render(["ooooo..", "oiiiio.", "ooooobo", ".....bo", ".....bo", ".....bo", ".....bo", ".....bo", ".....oo"], { o: OUT, i: "#a7adb8", b: "#8f5c2c" });
    if (kind === "sickle") return render(["..ooo..", ".oiiio.", "oio.oio", "oo...oi", "......o", "....bo.", "...bo..", "..bo...", "..oo..."], { o: OUT, i: "#c9ced8", b: "#8f5c2c" });
    if (kind === "sack") return render([".oo..", "oBBo.", "oBbBo", "oBBBo", ".ooo."], { o: OUT, B: "#b08a50", b: "#8a6a3a" });
    return render(["..o..", ".ooo.", "oyYyo", "oYWYo", "oyYyo", ".ooo."], { o: OUT, y: "#c79f38", Y: "#ffd76a", W: "#fff6cf" });
  });
}
