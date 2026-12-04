// Shared game constants: used by both the server (rules) and the client (drawing).

export const TILE = 40;
export const WORLD_W = 1600;
export const WORLD_H = 1040;

/** Left strip of the map where raiders start and bring stolen crops. */
export const FOREST_W = 120;

export const MAX_PLAYERS = 8;
export const PLOT_COLS = 5;
export const PLOT_ROWS = 3;

export const PLAYER_SPEED = 190; // px per second
export const DISGUISED_SPEED = 90;
export const PLAYER_RADIUS = 14;

export const ACT_RANGE = 34; // how close you must be to a crop tile to use it
export const STATION_RANGE = 70; // market / shop
export const CATCH_RANGE = 50;
export const LANTERN_RANGE = 190;
export const LANTERN_HALF_ANGLE = 0.55; // radians
export const MAX_CARRY = 3;
export const MAX_BALES = 3;
export const BALE_COST = 25;
export const START_COINS = 30;
export const CATCH_BOUNTY = 50;
/** Crop mutations: rolled when planted, shown once ripe. Index 0 is a plain crop. */
export interface Mutation { id: string; name: string; mult: number; chance: number; color: string }
export const MUTATIONS: Mutation[] = [
  { id: "plain", name: "Plain", mult: 1, chance: 0, color: "" },
  { id: "frozen", name: "Frozen", mult: 3, chance: 0.07, color: "#a8e4ff" },
  { id: "glowing", name: "Glowing", mult: 5, chance: 0.04, color: "#a6ff5c" },
  { id: "golden", name: "Golden", mult: 8, chance: 0.03, color: "#ffd700" },
];

/** Picks a mutation index for a newly planted crop. */
export function rollMutation(r = Math.random()): number {
  let acc = 0;
  for (let i = MUTATIONS.length - 1; i > 0; i--) {
    acc += MUTATIONS[i].chance;
    if (r < acc) return i;
  }
  return 0;
}

/** Collection book key for a crop and mutation. */
export const bookKey = (crop: number, mut: number) => `${crop}:${mut}`;
// Farmer level: XP from farming, raiding and catching. Levels unlock seeds and disguises.
export const XP = { plant: 1, harvest: 3, sellPer10: 1, steal: 8, catch: 25 } as const;
/** Total XP needed to reach a level: 2 at 30, 3 at 90, 4 at 180, 5 at 300, 6 at 450... */
export const xpForLevel = (level: number) => 15 * level * (level - 1);
export function levelFromXp(xp: number): number {
  let l = 1;
  while (xpForLevel(l + 1) <= xp) l++;
  return l;
}
/** Level needed to buy each seed (index = crop). */
export const SEED_LEVELS = [1, 1, 2, 3, 5];
/** Level needed for each disguise. */
export const DISGUISE_LEVELS: Record<string, number> = { villager: 1, bale: 1, barrel: 2, pumpkin: 4 };

/** Anti-griefing: a farm whose farmer is under this level cannot be raided by players of this level or more. */
export const SHIELD_LEVEL = 5;
/** Seconds a dropped connection keeps its place (role, position, loot) before the player leaves. */
export const RECONNECT_GRACE = 60;

/** Weather is rolled at the start of each day and night. Rain makes crops grow twice as fast. */
export const RAIN_CHANCE = 0.25;
export const RAIN_GROWTH = 2;

/** Crops keep growing while their farmer is away, for at most this long (real time). */
export const OFFLINE_GROWTH_CAP_H = 8;
export const MOONLIGHT_BONUS = 1.5; // ripe crops that survive the night are worth more
export const STEAL_CAP_SHARE = 0.25; // raiders may take at most 25% of a farm's ripe crops per night

/** Phase lengths in seconds. FAST mode divides them for quick playtests. */
export const PHASE_SECONDS = { day: 300, night: 180, dawn: 8 } as const;
export const FAST_DIVISOR = 6;

export interface CropType {
  id: string;
  name: string;
  cost: number;
  grow: number; // seconds to ripen (normal speed)
  value: number;
  color: string;
}

export const CROPS: CropType[] = [
  { id: "carrot", name: "Carrot", cost: 5, grow: 45, value: 12, color: "#f2902c" },
  { id: "potato", name: "Potato", cost: 10, grow: 80, value: 26, color: "#c9a36b" },
  { id: "corn", name: "Corn", cost: 15, grow: 110, value: 42, color: "#f5d33f" },
  { id: "pumpkin", name: "Pumpkin", cost: 25, grow: 160, value: 75, color: "#e8641d" },
  { id: "moonmelon", name: "Moonmelon", cost: 45, grow: 330, value: 170, color: "#8fd3ff" },
];

// Seed shop: carrots are always stocked, plus 2 more seeds picked by weight (rarer seeds less often).
export const SEED_WEIGHTS = [0, 5, 4, 2, 1]; // per crop; carrot (0) is the staple
export const SEED_SLOTS = 3;
export const RESTOCK_SECONDS = 300; // divided by FAST_DIVISOR in FAST mode
export const START_SEEDS = [3, 0, 0, 0, 0]; // a new farmer's seed pouch
export const MAX_SEED_BUY = 5; // seeds per click

/** Picks the shop's seeds: carrot plus SEED_SLOTS - 1 weighted picks without repeats. */
export function rollStock(rnd = Math.random): number[] {
  const stock = [0];
  const pool = SEED_WEIGHTS.map((w, i) => ({ w, i })).filter((x) => x.w > 0);
  while (stock.length < SEED_SLOTS && pool.length) {
    const total = pool.reduce((s, x) => s + x.w, 0);
    let r = rnd() * total;
    let k = 0;
    while (r >= pool[k].w) { r -= pool[k].w; k++; }
    stock.push(pool[k].i);
    pool.splice(k, 1);
  }
  return stock.sort((a, b) => a - b);
}

export const PLAYER_COLORS = [
  "#e6544f", "#4f8de6", "#58c26b", "#e6c84f", "#b36be6", "#4fd6d0", "#e68a4f", "#e66bb3",
];

export interface Rect { x: number; y: number; w: number; h: number }

/** Eight farm plots: two rows of four, above and below the village square. */
export function plotRect(i: number): Rect {
  const col = i % 4;
  const row = i < 4 ? 0 : 1;
  return {
    x: 280 + col * 320,
    y: row === 0 ? 110 : 790,
    w: PLOT_COLS * TILE,
    h: PLOT_ROWS * TILE,
  };
}

export function tileCenter(plot: number, tile: number): { x: number; y: number } {
  const r = plotRect(plot);
  const cx = tile % PLOT_COLS;
  const cy = Math.floor(tile / PLOT_COLS);
  return { x: r.x + cx * TILE + TILE / 2, y: r.y + cy * TILE + TILE / 2 };
}

// Shop gear, bought by day. Traps and chimes go in your pocket; place them near your plot.
export type GearKind = "trap" | "chime" | "dog";
export interface ShopItem { id: "bale" | GearKind; name: string; cost: number; max: number; desc: string }
export const SHOP_ITEMS: ShopItem[] = [
  { id: "bale", name: "Hay bale", cost: BALE_COST, max: MAX_BALES, desc: "A hiding spot by your plot" },
  { id: "trap", name: "Bear trap", cost: 40, max: 3, desc: "Holds a raider for 3 s. Only you see it" },
  { id: "chime", name: "Noise chime", cost: 30, max: 2, desc: "Pings you when a raider passes" },
  { id: "dog", name: "Guard dog", cost: 120, max: 1, desc: "Barks when a raider moves near your plot" },
];
export const TRAP_STUN = 3; // seconds
export const TRAP_RADIUS = 22;
export const CHIME_RANGE = 80;
export const CHIME_COOLDOWN = 6;
export const DOG_RANGE = 180; // from the middle of your plot
export const DOG_COOLDOWN = 4;
export const GEAR_PLACE_RANGE = 70; // how far from your plot's edge you may place gear

/** Distance from a point to a plot's rectangle (0 when inside). */
export function distToPlot(plot: number, x: number, y: number): number {
  const r = plotRect(plot);
  const dx = Math.max(r.x - x, 0, x - (r.x + r.w));
  const dy = Math.max(r.y - y, 0, y - (r.y + r.h));
  return Math.hypot(dx, dy);
}

/** Where a plot's guard dog sits. */
export function dogSpot(plot: number): { x: number; y: number } {
  const r = plotRect(plot);
  return { x: r.x + r.w + 22, y: r.y + r.h / 2 };
}

export const MARKET = { x: 620, y: 520 };
export const SHOP = { x: 980, y: 520 };

export type PropKind = "bale" | "barrel" | "pumpkin";
export const PROP_KINDS: PropKind[] = ["bale", "barrel", "pumpkin"];
/** Farm animals: they live in the pens; on Pet Chase nights raiders can look like them. */
export type AnimalKind = "chicken" | "pig" | "sheep";
export const ANIMAL_KINDS: AnimalKind[] = ["chicken", "pig", "sheep"];
/** What a raider can look like: a prop, a sleepwalking villager, or (on Pet Chase nights) a farm animal. */
export type DisguiseKind = PropKind | "villager" | AnimalKind;
export const isAnimal = (k: string | null | undefined): k is AnimalKind => k === "chicken" || k === "pig" || k === "sheep";
export const ANIMAL_COUNT = 14;
export const ANIMAL_SPEED = 55; // also the speed of a raider disguised as an animal
export const ANIMALS_LOOSE = 5; // on a Pet Chase night this many get out and wander the fields
/** Two fenced animal pens, between the plots and the village path. */
export const PENS: Rect[] = [
  { x: 150, y: 290, w: 230, h: 140 },
  { x: 1230, y: 590, w: 230, h: 140 },
];
export function inPen(x: number, y: number): number {
  return PENS.findIndex((r) => x > r.x && x < r.x + r.w && y > r.y && y < r.y + r.h);
}

// Sleepwalking villagers wander the village at night; raiders can blend in with them.
export const VILLAGER_COUNT = 12;
export const VILLAGER_SPEED = 60; // also the speed of a raider disguised as a villager
export const WRONG_CATCH_COOLDOWN = 2.5; // seconds a farmer must wait after grabbing a real villager

/** Points villagers walk between: along the village path and in the gaps between plots. */
export function villagerWaypoints(): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let x = 180; x <= 1540; x += 136) {
    pts.push({ x, y: 495 }, { x: x + 60, y: 545 });
  }
  for (const x of [220, 540, 860, 1180, 1520]) {
    for (const y of [140, 230, 330, 700, 820, 920]) pts.push({ x, y });
  }
  for (let x = 380; x <= 1400; x += 320) pts.push({ x, y: 300 }, { x, y: 750 });
  return pts;
}

/**
 * Fixed hiding props, placed where a farm would keep them: hay bales by the pens and plots,
 * barrels by the stalls and cottages, pumpkins in little patches. Raiders disguise as these shapes.
 */
export function staticProps(): { x: number; y: number; kind: PropKind }[] {
  const out: { x: number; y: number; kind: PropKind }[] = [];
  const add = (kind: PropKind, pts: number[][]) => { for (const [x, y] of pts) out.push({ x, y, kind }); };
  const [p1, p2] = PENS;
  add("bale", [
    [p1.x + p1.w + 24, p1.y + 14], [p1.x + p1.w + 24, p1.y + 52], [p1.x + 40, p1.y - 30], [p1.x + 82, p1.y - 28],
    [p2.x - 24, p2.y + 20], [p2.x - 24, p2.y + 58], [p2.x + 60, p2.y + p2.h + 30], [p2.x + 160, p2.y + p2.h + 28],
    [560, 330], [1180, 400], [300, 760], [1180, 740],
  ]);
  for (let i = 0; i < MAX_PLAYERS; i++) {
    const r = plotRect(i);
    add("bale", [[r.x + r.w + 26, i < 4 ? r.y + r.h + 26 : r.y + r.h - 6]]);
  }
  add("barrel", [[548, 500], [548, 546], [692, 552], [1052, 500], [1052, 546], [908, 552], [462, 996], [782, 996], [1102, 996], [1422, 996]]);
  add("pumpkin", [
    [700, 360], [730, 374], [712, 396], [1060, 690], [1090, 702], [1070, 724],
    [470, 640], [500, 656], [482, 678], [1400, 330], [1430, 346], [1410, 368], [850, 960], [880, 976], [862, 998],
  ]);
  return out;
}

/** True if `target` stands inside `farmer`'s lantern cone. The server and the client use the same rule. */
export function inLantern(
  farmer: { x: number; y: number; face: number },
  target: { x: number; y: number },
): boolean {
  const dx = target.x - farmer.x;
  const dy = target.y - farmer.y;
  const d = Math.hypot(dx, dy);
  if (d > LANTERN_RANGE) return false;
  if (d < 26) return true;
  let diff = Math.atan2(dy, dx) - farmer.face;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff) <= LANTERN_HALF_ANGLE;
}

// Cosmetics: bought with coins at the shop, purely for looks (nothing that wins a night).
export type CosmeticKind = "hat" | "outfit" | "fence";
export interface Cosmetic { id: string; kind: CosmeticKind; name: string; cost: number; color: string }
export const COSMETICS: Cosmetic[] = [
  { id: "hat:cap", kind: "hat", name: "Red cap", cost: 60, color: "#d9433a" },
  { id: "hat:beanie", kind: "hat", name: "Beanie", cost: 60, color: "#4f8de6" },
  { id: "hat:flowers", kind: "hat", name: "Flower crown", cost: 90, color: "#ff8fc8" },
  { id: "hat:tophat", kind: "hat", name: "Top hat", cost: 150, color: "#2b2b33" },
  { id: "hat:crown", kind: "hat", name: "Golden crown", cost: 400, color: "#ffd700" },
  { id: "outfit:forest", kind: "outfit", name: "Forest green", cost: 40, color: "#3f7a3a" },
  { id: "outfit:navy", kind: "outfit", name: "Navy blue", cost: 40, color: "#2f4a8a" },
  { id: "outfit:plum", kind: "outfit", name: "Plum", cost: 40, color: "#7a3f7a" },
  { id: "outfit:sun", kind: "outfit", name: "Sunflower", cost: 40, color: "#e6b82e" },
  { id: "outfit:snow", kind: "outfit", name: "Snow white", cost: 60, color: "#e8e8ee" },
  { id: "outfit:night", kind: "outfit", name: "Midnight", cost: 60, color: "#26262e" },
  { id: "fence:picket", kind: "fence", name: "White picket fence", cost: 80, color: "#f2efe6" },
  { id: "fence:hedge", kind: "fence", name: "Hedge", cost: 100, color: "#2f6e2a" },
  { id: "fence:stone", kind: "fence", name: "Stone wall", cost: 140, color: "#9a9aa2" },
];

// ---------- night modes ----------
// Most nights are raids. Every third night is a special mode: Haunted Harvest, then Pet Chase, in turn.
export type NightMode = "raid" | "haunted" | "pets";
export const NIGHT_MODES: Record<NightMode, { name: string; blurb: string }> = {
  raid: { name: "Raid night", blurb: "Raiders disguise themselves and steal ripe crops" },
  haunted: { name: "Haunted Harvest", blurb: "One of you is secretly a ghost who withers crops. Vote them out at dawn!" },
  pets: { name: "Pet Chase", blurb: "Raiders hide as farm animals among the real ones in the pens" },
};
/** The mode for a night (1, 2, 3...). Haunted Harvest needs HAUNTED_MIN_PLAYERS connected humans. */
export function nightModeFor(night: number): NightMode {
  if (night % 3 !== 0) return "raid";
  return (night / 3) % 2 === 1 ? "haunted" : "pets";
}
export const HAUNTED_MIN_PLAYERS = 3;
export const HAUNT_COOLDOWN = 10; // seconds between withers (divided in FAST mode)
export const HAUNT_MAX = 6; // withers per night
export const HAUNT_REWARD = 20; // coins per withered crop for a ghost who is not voted out
export const VOTE_BOUNTY = 40; // coins for each farmer who voted for the ghost
export const VOTE_SECONDS = 30; // the dawn vote after a haunted night (20 in FAST mode)
export const ECTO_SECONDS = 4; // after withering, the ghost glows green in lantern light this long
