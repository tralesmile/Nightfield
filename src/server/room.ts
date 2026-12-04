// One village: up to 8 players, the day/night/dawn cycle and every game rule.
// The server is authoritative: clients only send inputs.

import {
  ACT_RANGE, BALE_COST, CATCH_BOUNTY, CATCH_RANGE, CROPS, DISGUISED_SPEED, FAST_DIVISOR, FOREST_W,
  MARKET, inLantern, MAX_BALES, MAX_CARRY, MAX_PLAYERS, MOONLIGHT_BONUS,
  MUTATIONS, rollMutation, bookKey, PHASE_SECONDS, PLAYER_COLORS, PLAYER_RADIUS, PLAYER_SPEED,
  PLOT_COLS, PLOT_ROWS, PROP_KINDS, SHOP, START_COINS, STATION_RANGE, STEAL_CAP_SHARE, WORLD_H,
  WORLD_W, plotRect, staticProps, tileCenter, VILLAGER_COUNT, VILLAGER_SPEED, villagerWaypoints,
  WRONG_CATCH_COOLDOWN, OFFLINE_GROWTH_CAP_H, XP, levelFromXp, SEED_LEVELS, DISGUISE_LEVELS, SHIELD_LEVEL, RECONNECT_GRACE, RAIN_CHANCE, RAIN_GROWTH, COSMETICS, rollStock, RESTOCK_SECONDS, START_SEEDS, MAX_SEED_BUY, type DisguiseKind, SHOP_ITEMS, TRAP_STUN, TRAP_RADIUS, CHIME_RANGE,
  CHIME_COOLDOWN, DOG_RANGE, DOG_COOLDOWN, GEAR_PLACE_RANGE, distToPlot, dogSpot,
  type NightMode, NIGHT_MODES, nightModeFor, HAUNTED_MIN_PLAYERS, HAUNT_COOLDOWN, HAUNT_MAX, HAUNT_REWARD, VOTE_BOUNTY,
  VOTE_SECONDS, ECTO_SECONDS, ANIMAL_KINDS, ANIMAL_COUNT, ANIMAL_SPEED, ANIMALS_LOOSE, PENS, inPen, isAnimal,
} from "../shared/config.js";
import type {
  AnimalView, ClientMsg, CropView, FxKind, GearView, Item, Phase, PlayerView, PropView, Role, ServerMsg, VillagerView, Weather,
} from "../shared/types.js";
import type { Socket } from "./ws.js";
import { loadProfile, saveProfile, type Profile } from "./store.js";

const FAST = process.env.FAST === "1";
const TIME_SCALE = FAST ? FAST_DIVISOR : 1;
// Optional overrides for playtests and automated tests (seconds).
const DAY_SECONDS = Number(process.env.DAY_S) || PHASE_SECONDS.day / TIME_SCALE;
const NIGHT_SECONDS = Number(process.env.NIGHT_S) || PHASE_SECONDS.night / TIME_SCALE;
const BOTS = process.env.BOTS !== "0";
/** Villages with fewer humans than this get bots at night (at least two raiders and two farmers). */
const BOT_FILL_UNTIL = 6;
const BOT_FARMER_SIGHT = 170;
const FIRST_COINS = Number(process.env.START_COINS) || START_COINS; // test setting
const RAIN_SETTING = process.env.RAIN; // test setting: "1" always rains, "0" never
const TICK_MS = 50;
const SEND_EVERY = 2; // send state every 2 ticks (10 per second)
const SAVE_EVERY = 60; // seconds between profile saves
// test setting: NIGHT_MODE=raid|haunted|pets plays that mode every night (default: the rotation)
const FORCED_MODE = (["raid", "haunted", "pets"] as const).find((m) => m === process.env.NIGHT_MODE);
const VOTE_LEN = Number(process.env.VOTE_S) || (FAST ? 20 : VOTE_SECONDS);

/** Minimum time between two chat messages from one player. */
const CHAT_GAP_MS = 1000;

interface Player {
  id: string;
  chatAt?: number; // when this player last chatted (ms), for the chat rate limit
  token: string; // secret account token ("" for bots)
  name: string;
  color: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  face: number;
  role: Role;
  disguise: DisguiseKind | null;
  carrying: Item[];
  caught: boolean;
  coins: number;
  inv: Item[];
  seed: number;
  seeds: number[];
  plot: number;
  bot: boolean;
  socket: Socket | null;
  lastRaidNight: number;
  nightStolen: number;
  nightCatches: number;
  botThink: number;
  botStyle: "prop" | "villager";
  botFlee: number;
  botGoal: { x: number; y: number } | null;
  catchCooldown: number;
  stuck: number; // seconds left in a bear trap
  pocket: { trap: number; chime: number };
  dog: boolean;
  dogCooldown: number;
  book: Set<string>;
  xp: number;
  away: number; // seconds since the connection dropped (only counts while socket is null)
  wardrobe: Set<string>;
  wearing: { hat: string; outfit: string; fence: string };
}

interface Gear {
  kind: "trap" | "chime";
  owner: string;
  plot: number;
  x: number;
  y: number;
  sprung: boolean;
  cooldown: number;
}

interface Villager {
  x: number;
  y: number;
  face: number;
  target: { x: number; y: number };
  pause: number;
}

interface Animal {
  x: number;
  y: number;
  face: number;
  target: { x: number; y: number };
  pause: number;
  kind: number; // index into ANIMAL_KINDS
  home: number; // its pen
  loose: boolean; // out wandering the fields (Pet Chase nights)
}

/** A random spot inside a pen, away from the fence. */
function penSpot(i: number): { x: number; y: number } {
  const r = PENS[i];
  return { x: r.x + 18 + Math.random() * (r.w - 36), y: r.y + 18 + Math.random() * (r.h - 36) };
}

const WAYPOINTS = villagerWaypoints();
const randomWaypoint = () => WAYPOINTS[Math.floor(Math.random() * WAYPOINTS.length)];

interface Crop {
  type: number;
  growth: number; // seconds grown
  mut: number;
  bonus: number; // multiplier from surviving nights
  withered?: boolean; // Haunted Harvest: the ghost withered it (worth nothing; clear it by "harvesting")
}

interface Prop extends PropView {}

let nextId = 1;

export class Room {
  readonly players = new Map<string, Player>();
  private crops = new Map<string, Crop>(); // key "plot:tile"
  private props: Prop[] = staticProps().map((p) => ({ ...p, owner: null }));
  private phase: Phase = "day";
  private timeLeft = DAY_SECONDS;
  private phaseLen = DAY_SECONDS;
  private weather: Weather = "clear";
  private night = 0;
  private stealLeft = new Map<number, number>();
  private villagers: Villager[] = [];
  private animals: Animal[] = Array.from({ length: ANIMAL_COUNT }, (_, i) => {
    const home = i % PENS.length;
    const at = penSpot(home);
    return { ...at, face: Math.random() * 6.28, target: penSpot(home), pause: Math.random() * 3, kind: i % ANIMAL_KINDS.length, home, loose: false };
  });
  private gear: Gear[] = [];
  private timer: NodeJS.Timeout;
  private tickCount = 0;
  private stock = rollStock();
  private restockLeft = RESTOCK_SECONDS / TIME_SCALE;
  private saveLeft = SAVE_EVERY;
  // night modes
  private mode: NightMode = "raid";
  private ghostId = "";
  private hauntCd = 0;
  private hauntsLeft = 0;
  private witheredTonight = 0;
  private ecto = 0; // seconds the ghost still glows after a wither
  private votes = new Map<string, string>(); // voter id -> suspect id

  constructor(readonly code: string, private onEmpty: () => void) {
    this.timer = setInterval(() => this.tick(TICK_MS / 1000), TICK_MS);
    this.rollWeather();
  }

  get phaseName(): Phase {
    return this.phase;
  }

  get humanCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (!p.bot) n++;
    return n;
  }

  // ---------- joining and leaving ----------

  /** The player with this account token, if they are in this village. */
  playerByToken(token: string): Player | undefined {
    for (const p of this.players.values()) if (!p.bot && p.token === token) return p;
    return undefined;
  }

  join(socket: Socket, rawName: string, token: string): void {
    const again = this.playerByToken(token);
    if (again) return this.reattach(again, socket);
    const used = new Set([...this.players.values()].map((p) => p.plot));
    let plot = -1;
    for (let i = 0; i < MAX_PLAYERS; i++) if (!used.has(i)) { plot = i; break; }
    if (plot < 0) {
      send(socket, { t: "reject", reason: "This village is full (8 players)." });
      socket.close();
      return;
    }
    const saved = loadProfile(token);
    const name = cleanText(rawName, 16) || saved?.name || `Farmer ${plot + 1}`;
    const id = `p${nextId++}`;
    const r = plotRect(plot);
    const p: Player = {
      id, token, name, color: PLAYER_COLORS[plot], x: r.x + r.w / 2, y: r.y + r.h + 26, dx: 0, dy: 0,
      face: Math.PI / 2, role: this.phase === "night" ? "farmer" : "none", disguise: null,
      carrying: [], caught: false, coins: FIRST_COINS, inv: [], seed: 0, seeds: [...START_SEEDS], plot, bot: false, socket,
      lastRaidNight: this.night, nightStolen: 0, nightCatches: 0, botThink: 0, botStyle: "prop",
      catchCooldown: 0, stuck: 0, pocket: { trap: 0, chime: 0 }, dog: false, dogCooldown: 0, book: new Set(), botFlee: 0, botGoal: null,
      xp: 0, away: 0, wardrobe: new Set(), wearing: { hat: "", outfit: "", fence: "" },
    };
    const awayNote = saved ? this.restore(p, saved) : "";
    this.players.set(id, p);
    send(socket, { t: "welcome", id, room: this.code, token });
    this.broadcast({ t: "event", text: saved ? `${name} is back in the village` : `${name} joined the village` });
    if (saved) this.tell(p, `Welcome back, ${name}! Your farm, coins and book are as you left them.`);
    if (awayNote) this.tell(p, awayNote);
    this.listen(p, socket);
  }

  /** The same account joined again (a second tab, or a reconnect): the new connection takes over. */
  private reattach(p: Player, socket: Socket): void {
    const old = p.socket;
    p.socket = socket;
    p.away = 0;
    if (old) {
      old.onClose = () => {};
      send(old, { t: "reject", reason: "You joined from another tab or device." });
      old.close();
    } else this.broadcast({ t: "event", text: `${p.name} reconnected` });
    send(socket, { t: "welcome", id: p.id, room: this.code, token: p.token });
    this.tell(p, "Reconnected: you kept your place.");
    this.listen(p, socket);
  }

  private listen(p: Player, socket: Socket): void {
    socket.onMessage = (text) => this.handle(p, text);
    socket.onClose = () => this.dropped(p, socket);
  }

  /** Puts a saved profile back on a player and their plot. */
  private restore(p: Player, s: Profile): string {
    p.coins = s.coins;
    p.seeds = CROPS.map((_, i) => Math.max(0, Math.floor(s.seeds?.[i] ?? 0)));
    p.seed = s.seed >= 0 && s.seed < CROPS.length ? s.seed : 0;
    p.inv = Array.isArray(s.inv) ? s.inv : [];
    p.book = new Set(s.book ?? []);
    p.pocket = { trap: s.pocket?.trap ?? 0, chime: s.pocket?.chime ?? 0 };
    p.dog = !!s.dog;
    p.xp = Math.max(0, Math.floor(s.xp || 0));
    p.wardrobe = new Set((s.wardrobe ?? []).filter((id) => COSMETICS.some((c) => c.id === id)));
    const wear = (id: string | undefined) => (id && p.wardrobe.has(id) ? id : "");
    p.wearing = { hat: wear(s.wearing?.hat), outfit: wear(s.wearing?.outfit), fence: wear(s.wearing?.fence) };
    // offline growth: crops kept growing while you were away (capped; sped up in FAST mode like the clock)
    const awayS = Math.max(0, Math.min(Date.now() - (s.savedAt || Date.now()), OFFLINE_GROWTH_CAP_H * 3600e3)) / 1000;
    let ripened = 0;
    for (const c of s.farm ?? []) {
      if (!(c.tile >= 0 && c.tile < PLOT_COLS * PLOT_ROWS && CROPS[c.type])) continue;
      const max = CROPS[c.type].grow;
      const growth = Math.min(max, (c.growth || 0) + awayS * TIME_SCALE);
      if (growth >= max && c.growth < max) ripened++;
      this.crops.set(`${p.plot}:${c.tile}`, { type: c.type, growth, mut: c.mut || 0, bonus: c.bonus || 1, ...(c.withered ? { withered: true } : {}) });
    }
    const r = plotRect(p.plot);
    for (let i = 0; i < Math.min(MAX_BALES, s.bales ?? 0); i++) {
      this.props.push({ x: Math.round(r.x - 26), y: Math.round(r.y + 20 + i * 40), kind: "bale", owner: p.id });
    }
    return ripened ? `While you were away (${fmtAway(awayS)}), ${ripened} crop${ripened > 1 ? "s" : ""} ripened.` : "";
  }

  /** Everything this player keeps between visits. */
  private snapshot(p: Player): Profile {
    const farm = [];
    for (let t = 0; t < PLOT_COLS * PLOT_ROWS; t++) {
      const c = this.crops.get(`${p.plot}:${t}`);
      if (c) farm.push({ tile: t, type: c.type, growth: c.growth, mut: c.mut, bonus: c.bonus, ...(c.withered ? { withered: true } : {}) });
    }
    // gear set around the plot goes back in the pocket; crops being carried home by a raider are lost
    const placed = (k: "trap" | "chime") => this.gear.filter((g) => g.owner === p.id && g.kind === k && !g.sprung).length;
    return {
      v: 1, name: p.name, coins: p.coins, seeds: [...p.seeds], seed: p.seed, inv: [...p.inv],
      book: [...p.book], pocket: { trap: p.pocket.trap + placed("trap"), chime: p.pocket.chime + placed("chime") },
      dog: p.dog, bales: this.props.filter((pr) => pr.owner === p.id).length, farm, xp: p.xp,
      wardrobe: [...p.wardrobe], wearing: { ...p.wearing }, savedAt: Date.now(),
    };
  }

  /** Saves every human player's profile (called every minute and when the server stops). */
  saveAll(): void {
    for (const p of this.players.values()) if (!p.bot) saveProfile(p.token, this.snapshot(p));
  }

  /** The connection dropped without a goodbye: keep their place for RECONNECT_GRACE seconds. */
  private dropped(p: Player, socket: Socket): void {
    if (p.socket !== socket || !this.players.has(p.id)) return;
    p.socket = null;
    p.away = 0;
    p.dx = p.dy = 0;
    saveProfile(p.token, this.snapshot(p));
    this.broadcast({ t: "event", text: `${p.name} lost connection. Their place is kept for ${RECONNECT_GRACE} s.` });
  }

  /** Removes this account from the village (it joined somewhere else). */
  kick(token: string): void {
    const p = this.playerByToken(token);
    if (!p) return;
    if (p.socket) { p.socket.onClose = () => {}; p.socket.close(); }
    this.leave(p);
  }

  private leave(p: Player): void {
    if (!this.players.has(p.id)) return;
    saveProfile(p.token, this.snapshot(p));
    this.players.delete(p.id);
    for (const key of [...this.crops.keys()]) if (key.startsWith(`${p.plot}:`)) this.crops.delete(key);
    this.props = this.props.filter((pr) => pr.owner !== p.id);
    this.gear = this.gear.filter((g) => g.owner !== p.id);
    this.votes.delete(p.id);
    for (const [voter, suspect] of this.votes) if (suspect === p.id) this.votes.delete(voter);
    this.broadcast({ t: "event", text: p.id === this.ghostId && this.phase === "night" ? `${p.name} left... and the haunting stopped.` : `${p.name} left` });
    if (this.humanCount === 0) {
      clearInterval(this.timer);
      this.onEmpty();
    }
  }

  // ---------- input ----------

  private handle(p: Player, text: string): void {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(text) as ClientMsg;
    } catch {
      return;
    }
    switch (msg.t) {
      case "input": {
        const dx = Number(msg.dx) || 0;
        const dy = Number(msg.dy) || 0;
        const len = Math.hypot(dx, dy);
        p.dx = len > 1 ? dx / len : dx;
        p.dy = len > 1 ? dy / len : dy;
        if (len > 0.1) p.face = Math.atan2(dy, dx);
        break;
      }
      case "act":
        this.act(p);
        break;
      case "disguise":
        if (this.phase === "night" && p.role === "raider" && !p.caught && this.mode === "pets") {
          // Pet Chase: every disguise is a farm animal
          p.disguise = isAnimal(p.disguise) ? null : ANIMAL_KINDS[Math.floor(Math.random() * ANIMAL_KINDS.length)];
        } else if (this.phase === "night" && p.role === "raider" && !p.caught) {
          const want = msg.kind === "villager" ? "villager" : "prop";
          const has = p.disguise === "villager" ? "villager" : p.disguise ? "prop" : null;
          if (has === want) p.disguise = null;
          else if (want === "villager") p.disguise = "villager";
          else {
            // only the prop shapes your level has unlocked
            const kinds = PROP_KINDS.filter((k) => this.level(p) >= DISGUISE_LEVELS[k]);
            p.disguise = kinds[Math.floor(Math.random() * kinds.length)];
          }
        }
        break;
      case "seed":
        if (Number.isInteger(msg.i) && msg.i >= 0 && msg.i < CROPS.length) p.seed = msg.i;
        break;
      case "bale":
        this.placeBale(p);
        break;
      case "buy":
        this.buy(p, String(msg.item), Number(msg.n));
        break;
      case "place":
        if (msg.kind === "trap" || msg.kind === "chime") this.placeGear(p, msg.kind);
        break;
      case "cosmetic":
        this.cosmetic(p, String(msg.id));
        break;
      case "leave":
        if (p.socket) { p.socket.onClose = () => {}; p.socket.close(); }
        this.leave(p);
        break;
      case "vote":
        this.vote(p, String(msg.id ?? ""));
        break;
      case "chat": {
        const t = cleanText(String(msg.text ?? ""), 120);
        if (!t) break;
        const now = Date.now();
        if (now - (p.chatAt ?? 0) < CHAT_GAP_MS) return this.tell(p, "Slow down: one chat message a second");
        p.chatAt = now;
        this.broadcast({ t: "chat", from: p.name, color: p.color, text: t });
        break;
      }
    }
  }

  private act(p: Player): void {
    if (this.phase === "day") return this.dayAct(p);
    if (this.phase === "night" && !p.caught) {
      if (p.role === "raider") this.steal(p);
      else if (p.role === "ghost") this.haunt(p);
      else if (p.role === "farmer" && this.mode === "haunted") this.tell(p, "No raiders tonight. Watch for the ghost's green glow and vote at dawn.");
      else if (p.role === "farmer") this.tryCatch(p);
    }
  }

  private dayAct(p: Player): void {
    if (Math.hypot(p.x - MARKET.x, p.y - MARKET.y) < STATION_RANGE) {
      if (p.inv.length === 0) return this.tell(p, "Nothing to sell. Harvest ripe crops first.");
      const total = p.inv.reduce((s, it) => s + it.value, 0);
      p.coins += total;
      this.fx(p, "sell");
      this.tell(p, `Sold ${p.inv.length} crops for ${total} coins`);
      p.inv = [];
      this.addXp(p, Math.floor(total / 10) * XP.sellPer10);
      return;
    }
    if (Math.hypot(p.x - SHOP.x, p.y - SHOP.y) < STATION_RANGE) {
      return this.tell(p, "Pick something from the shop list.");
    }
    const tile = this.nearestTile(p, p.plot);
    if (tile < 0) return this.tell(p, "Walk onto your plot to plant or harvest.");
    const key = `${p.plot}:${tile}`;
    const crop = this.crops.get(key);
    if (!crop) {
      const type = CROPS[p.seed];
      if (p.seeds[p.seed] <= 0) return this.tell(p, `No ${type.name} seeds left. Buy seeds at the shop.`);
      p.seeds[p.seed]--;
      this.crops.set(key, { type: p.seed, growth: 0, mut: rollMutation(), bonus: 1 });
      this.fx(p, "plant");
      this.addXp(p, XP.plant);
      return;
    }
    if (crop.withered) {
      this.crops.delete(key);
      return this.tell(p, `You cleared away the withered ${CROPS[crop.type].name}.`);
    }
    if (crop.growth >= CROPS[crop.type].grow) {
      this.crops.delete(key);
      p.inv.push(this.itemFrom(crop, p.name));
      this.fx(p, "harvest");
      this.addXp(p, XP.harvest);
      if (crop.mut) {
        this.broadcast({ t: "event", text: `${p.name} harvested a ${MUTATIONS[crop.mut].name.toUpperCase()} ${CROPS[crop.type].name}!` });
      }
      this.addToBook(p, crop.type, crop.mut);
    }
  }

  private placeBale(p: Player, fromShop = false): void {
    if (this.phase !== "day") return this.tell(p, "Hay bales can only be placed by day");
    const mine = this.props.filter((pr) => pr.owner === p.id).length;
    if (mine >= MAX_BALES) return this.tell(p, `You already have ${MAX_BALES} hay bales`);
    if (p.coins < BALE_COST) return this.tell(p, `A hay bale costs ${BALE_COST} coins`);
    p.coins -= BALE_COST;
    // From the shop, the bale is dropped beside your plot; otherwise where you stand.
    const r = plotRect(p.plot);
    const at = fromShop
      ? { x: r.x - 26, y: r.y + 20 + mine * 40 }
      : { x: p.x, y: p.y };
    this.props.push({ x: Math.round(at.x), y: Math.round(at.y), kind: "bale", owner: p.id });
    this.tell(p, "Hay bale placed: raiders hide in these, but so can you spot them");
  }

  private buySeeds(p: Player, crop: number, n: number): void {
    if (!this.stock.includes(crop)) return this.tell(p, "The shop has none of those seeds right now");
    const type = CROPS[crop];
    if (this.level(p) < SEED_LEVELS[crop]) return this.tell(p, `${type.name} seeds unlock at level ${SEED_LEVELS[crop]}`);
    const count = Math.min(n, Math.floor(p.coins / type.cost));
    if (count <= 0) return this.tell(p, `${type.name} seeds cost ${type.cost} coins`);
    p.coins -= count * type.cost;
    p.seeds[crop] += count;
    this.fx(p, "buy");
    p.seed = crop;
    this.tell(p, `Bought ${count} ${type.name} seed${count > 1 ? "s" : ""}`);
  }

  private buy(p: Player, id: string, rawN = 1): void {
    const item = SHOP_ITEMS.find((it) => it.id === id);
    const n = Math.max(1, Math.min(MAX_SEED_BUY, Math.floor(Number(rawN)) || 1));
    if (this.phase !== "day") return this.tell(p, "The shop is closed at night");
    if (Math.hypot(p.x - SHOP.x, p.y - SHOP.y) >= STATION_RANGE) return this.tell(p, "Walk to the shop first");
    if (id.startsWith("seed:")) return this.buySeeds(p, Number(id.slice(5)), n);
    if (!item) return;
    if (item.id === "bale") return this.placeBale(p, true);
    if (this.ownedCount(p, item.id) >= item.max) return this.tell(p, `You can own at most ${item.max} of those`);
    if (p.coins < item.cost) return this.tell(p, `${item.name} costs ${item.cost} coins`);
    p.coins -= item.cost;
    this.fx(p, "buy");
    if (item.id === "dog") {
      p.dog = true;
      return this.tell(p, "A guard dog now watches your plot. It barks when raiders move close.");
    }
    p.pocket[item.id]++;
    this.tell(p, `${item.name} in your pocket. Stand by your plot and use ${item.id === "trap" ? "Set trap (T)" : "Hang chime (C)"}.`);
  }

  private level(p: Player): number {
    return levelFromXp(p.xp);
  }

  private addXp(p: Player, n: number): void {
    if (p.bot || n <= 0) return;
    const before = this.level(p);
    p.xp += n;
    const now = this.level(p);
    if (now === before) return;
    const unlocks = [
      ...CROPS.filter((_, i) => SEED_LEVELS[i] > before && SEED_LEVELS[i] <= now).map((c) => `${c.name} seeds`),
      ...Object.entries(DISGUISE_LEVELS).filter(([, l]) => l > before && l <= now).map(([k]) => `${k} disguise`),
    ];
    this.tell(p, `Level ${now}!${unlocks.length ? ` Unlocked: ${unlocks.join(", ")}.` : ""}`, true);
    this.fx(p, "level");
    this.broadcast({ t: "event", text: `${p.name} reached level ${now}` });
  }

  /** Buys a cosmetic (at the shop, by day), or wears / takes off one you own. */
  private cosmetic(p: Player, id: string): void {
    const c = COSMETICS.find((x) => x.id === id);
    if (!c || p.bot) return;
    if (!p.wardrobe.has(id)) {
      if (this.phase !== "day") return this.tell(p, "The shop is closed at night");
      if (Math.hypot(p.x - SHOP.x, p.y - SHOP.y) >= STATION_RANGE) return this.tell(p, "Walk to the shop first");
      if (p.coins < c.cost) return this.tell(p, `${c.name} costs ${c.cost} coins`);
      p.coins -= c.cost;
      p.wardrobe.add(id);
      this.fx(p, "buy");
      this.tell(p, `Bought: ${c.name}. Looking good!`);
      p.wearing[c.kind] = id;
      return;
    }
    p.wearing[c.kind] = p.wearing[c.kind] === id ? "" : id;
  }

  private addToBook(p: Player, crop: number, mut: number): void {
    const key = bookKey(crop, mut);
    if (p.bot || p.book.has(key)) return;
    p.book.add(key);
    const name = `${mut ? MUTATIONS[mut].name + " " : ""}${CROPS[crop].name}`;
    this.tell(p, `New in your collection book: ${name} (${p.book.size}/${CROPS.length * MUTATIONS.length})`);
  }

  private ownedCount(p: Player, id: string): number {
    if (id === "bale") return this.props.filter((pr) => pr.owner === p.id).length;
    if (id === "dog") return p.dog ? 1 : 0;
    if (id === "trap" || id === "chime") {
      return p.pocket[id] + this.gear.filter((g) => g.owner === p.id && g.kind === id).length;
    }
    return 0;
  }

  private placeGear(p: Player, kind: "trap" | "chime"): void {
    if (this.phase !== "day") return this.tell(p, "Set traps and chimes by day");
    if (p.pocket[kind] <= 0) return this.tell(p, `No ${kind === "trap" ? "bear traps" : "chimes"} in your pocket. Buy them at the shop.`);
    if (p.plot < 0 || distToPlot(p.plot, p.x, p.y) > GEAR_PLACE_RANGE) return this.tell(p, "Stand on or next to your own plot to place it");
    if (this.gear.some((g) => Math.hypot(g.x - p.x, g.y - p.y) < 24)) return this.tell(p, "Too close to other gear");
    p.pocket[kind]--;
    this.gear.push({ kind, owner: p.id, plot: p.plot, x: Math.round(p.x), y: Math.round(p.y), sprung: false, cooldown: 0 });
    this.tell(p, kind === "trap" ? "Bear trap set. Raiders cannot see it." : "Noise chime hung. You will hear raiders pass.");
  }

  /** Traps, chimes and dogs react to raiders at night. */
  private updateGear(dt: number): void {
    const raiders = [...this.players.values()].filter((o) => o.role === "raider" && !o.caught);
    for (const g of this.gear) {
      if (g.cooldown > 0) g.cooldown -= dt;
      if (g.sprung) continue;
      for (const r of raiders) {
        if (r.id === g.owner) continue;
        const d = Math.hypot(r.x - g.x, r.y - g.y);
        if (g.kind === "trap" && d < TRAP_RADIUS && r.stuck <= 0) {
          g.sprung = true;
          r.stuck = TRAP_STUN;
          r.dx = r.dy = 0;
          this.tell(r, "SNAP! A bear trap holds you for 3 seconds.", true);
          const owner = this.players.get(g.owner);
          if (owner) this.tell(owner, `Your bear trap caught ${r.name}!`);
          this.broadcast({ t: "fx", kind: "trap", x: g.x, y: g.y });
          break;
        }
        if (g.kind === "chime" && d < CHIME_RANGE && g.cooldown <= 0) {
          g.cooldown = CHIME_COOLDOWN;
          const owner = this.players.get(g.owner);
          if (owner?.socket) {
            send(owner.socket, { t: "fx", kind: "chime", x: g.x, y: g.y });
            this.tell(owner, "Ding! Your noise chime rang: a raider is near your plot.");
          }
          break;
        }
      }
    }
    for (const p of this.players.values()) {
      if (!p.dog) continue;
      if (p.dogCooldown > 0) { p.dogCooldown -= dt; continue; }
      const spot = dogSpot(p.plot);
      const r = plotRect(p.plot);
      const moving = raiders.some((o) => o.id !== p.id && (o.dx !== 0 || o.dy !== 0) && o.stuck <= 0 &&
        Math.hypot(o.x - (r.x + r.w / 2), o.y - (r.y + r.h / 2)) < DOG_RANGE);
      if (moving) {
        p.dogCooldown = DOG_COOLDOWN;
        this.broadcast({ t: "fx", kind: "bark", x: spot.x, y: spot.y });
      }
    }
  }

  private steal(p: Player): void {
    if (p.carrying.length >= MAX_CARRY) return this.tell(p, "Hands full! Run back to the forest.");
    let best: { key: string; plot: number; d: number } | null = null;
    for (const [key, crop] of this.crops) {
      const [plotS, tileS] = key.split(":");
      const plot = Number(plotS);
      const owner = this.ownerOf(plot);
      if (!owner || owner.id === p.id) continue;
      if (crop.growth < CROPS[crop.type].grow || crop.withered) continue;
      const c = tileCenter(plot, Number(tileS));
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < ACT_RANGE && (!best || d < best.d)) best = { key, plot, d };
    }
    if (!best) return;
    const left = this.stealLeft.get(best.plot) ?? 0;
    if (left <= 0) return this.tell(p, "This farm has lost enough tonight. Try another.");
    const owner = this.ownerOf(best.plot)!;
    if (!p.bot && this.level(p) >= SHIELD_LEVEL && this.level(owner) < SHIELD_LEVEL) {
      return this.tell(p, `${owner.name} is a beginner (under level ${SHIELD_LEVEL}): veterans cannot raid their farm.`);
    }
    const crop = this.crops.get(best.key)!;
    this.crops.delete(best.key);
    this.stealLeft.set(best.plot, left - 1);
    p.carrying.push(this.itemFrom(crop, owner.name));
    this.fx(p, "steal");
    p.disguise = null; // grabbing a crop breaks your disguise
  }

  private tryCatch(p: Player): void {
    if (p.catchCooldown > 0) return this.tell(p, "Still apologising to that villager...");
    let best: Player | null = null;
    let bestD = Infinity;
    for (const o of this.players.values()) {
      if (o.role !== "raider" || o.caught) continue;
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d > CATCH_RANGE || d >= bestD) continue;
      if (o.disguise && !inLantern(p, o)) continue; // a disguised raider must be lit up first
      best = o;
      bestD = d;
    }
    // grabbing a real sleepwalker by mistake costs time
    for (const v of this.villagers) {
      const d = Math.hypot(v.x - p.x, v.y - p.y);
      if (d < CATCH_RANGE && d < bestD && inLantern(p, v)) {
        p.catchCooldown = WRONG_CATCH_COOLDOWN;
        v.pause = 1.5;
        return this.tell(p, "Just a sleepwalking villager! They wake up grumpy. Wait a moment.");
      }
    }
    for (const a of this.animals) {
      const d = Math.hypot(a.x - p.x, a.y - p.y);
      if (d < CATCH_RANGE && d < bestD && inLantern(p, a)) {
        p.catchCooldown = WRONG_CATCH_COOLDOWN;
        a.pause = 1.5;
        return this.tell(p, `Just a real ${ANIMAL_KINDS[a.kind]}! It runs off squealing. Wait a moment.`);
      }
    }
    if (!best) return;
    best.caught = true;
    best.disguise = null;
    best.dx = best.dy = 0;
    for (const it of best.carrying) {
      const owner = [...this.players.values()].find((o) => o.name === it.grower && !o.bot);
      if (owner) owner.inv.push(it);
    }
    best.carrying = [];
    p.coins += CATCH_BOUNTY;
    p.nightCatches++;
    this.addXp(p, XP.catch);
    this.broadcast({ t: "event", text: `${p.name} caught ${best.name}!`, big: true });
    this.broadcast({ t: "fx", kind: "catch", x: Math.round(best.x), y: Math.round(best.y) });
  }

  // ---------- simulation ----------

  private tick(dt: number): void {
    this.tickCount++;
    this.timeLeft -= dt;
    if (this.timeLeft <= 0) this.nextPhase();
    this.restockLeft -= dt;
    if (this.restockLeft <= 0) {
      this.restockLeft = RESTOCK_SECONDS / TIME_SCALE;
      this.stock = rollStock();
      this.broadcast({ t: "event", text: `The seed shop restocked: ${this.stock.map((i) => CROPS[i].name).join(", ")}` });
    }

    // crops grow in every phase; FAST mode speeds growth up as much as the clock
    for (const crop of this.crops.values()) {
      const max = CROPS[crop.type].grow;
      if (crop.growth < max && !crop.withered) crop.growth = Math.min(max, crop.growth + dt * TIME_SCALE * (this.weather === "rain" ? RAIN_GROWTH : 1));
    }

    this.moveAnimals(dt);
    if (this.phase === "night") {
      this.moveVillagers(dt);
      this.updateGear(dt);
      if (this.hauntCd > 0) this.hauntCd -= dt;
      if (this.ecto > 0) this.ecto -= dt;
    }

    for (const p of [...this.players.values()]) {
      if (!p.bot && !p.socket) {
        p.away += dt;
        if (p.away >= RECONNECT_GRACE) { this.leave(p); continue; }
      }
      if (p.catchCooldown > 0) p.catchCooldown -= dt;
      if (p.stuck > 0) p.stuck -= dt;
      if (p.bot) this.thinkBot(p, dt);
      this.move(p, dt);
      const home = p.x < FOREST_W || (this.mode === "pets" && inPen(p.x, p.y) >= 0);
      if (this.phase === "night" && p.role === "raider" && !p.caught && home && p.carrying.length) {
        const value = p.carrying.reduce((s, it) => s + it.value, 0);
        p.nightStolen += value;
        if (!p.bot) {
          p.inv.push(...p.carrying);
          for (const it of p.carrying) this.addToBook(p, it.crop, it.mut);
          this.addXp(p, XP.steal * p.carrying.length);
        }
        this.broadcast({ t: "event", text: `${p.name} ${p.x < FOREST_W ? "escaped" : "hid in the pen"} with ${p.carrying.length} crops (${value} coins)` });
        p.carrying = [];
      }
    }

    if (this.tickCount % SEND_EVERY === 0) this.sendState();
    this.saveLeft -= dt;
    if (this.saveLeft <= 0) {
      this.saveLeft = SAVE_EVERY;
      this.saveAll();
    }
  }

  private move(p: Player, dt: number): void {
    if (p.caught || p.stuck > 0) return;
    const speed = p.disguise === "villager" ? VILLAGER_SPEED : isAnimal(p.disguise) ? ANIMAL_SPEED : p.disguise ? DISGUISED_SPEED : PLAYER_SPEED;
    p.x = clamp(p.x + p.dx * speed * dt, PLAYER_RADIUS, WORLD_W - PLAYER_RADIUS);
    p.y = clamp(p.y + p.dy * speed * dt, PLAYER_RADIUS, WORLD_H - PLAYER_RADIUS);
  }

  private moveVillagers(dt: number): void {
    for (const v of this.villagers) {
      if (v.pause > 0) { v.pause -= dt; continue; }
      const dx = v.target.x - v.x;
      const dy = v.target.y - v.y;
      const d = Math.hypot(dx, dy);
      if (d < 4) {
        v.target = randomWaypoint();
        v.pause = 0.5 + Math.random() * 3;
        continue;
      }
      v.face = Math.atan2(dy, dx);
      const step = Math.min(d, VILLAGER_SPEED * dt);
      v.x += (dx / d) * step;
      v.y += (dy / d) * step;
    }
  }

  /** Pen animals potter about their pen; loose ones (Pet Chase) wander the village. */
  private moveAnimals(dt: number): void {
    for (const a of this.animals) {
      if (a.pause > 0) { a.pause -= dt; continue; }
      const dx = a.target.x - a.x;
      const dy = a.target.y - a.y;
      const d = Math.hypot(dx, dy);
      if (d < 4) {
        a.target = a.loose ? randomWaypoint() : penSpot(a.home);
        a.pause = 1 + Math.random() * 4;
        continue;
      }
      a.face = Math.atan2(dy, dx);
      const step = Math.min(d, ANIMAL_SPEED * dt);
      a.x += (dx / d) * step;
      a.y += (dy / d) * step;
    }
  }

  private nextPhase(): void {
    if (this.phase === "day") this.startNight();
    else if (this.phase === "night") this.startDawn();
    else {
      if (this.mode === "haunted") this.resolveVote();
      this.startDay();
    }
  }

  private startNight(): void {
    this.phase = "night";
    this.night++;
    this.timeLeft = this.phaseLen = NIGHT_SECONDS;
    this.rollWeather();
    const humans = [...this.players.values()].filter((p) => !p.bot);
    // players whose connection dropped stay farmers (they cannot sneak while away)
    const order = humans.filter((p) => p.socket).sort((a, b) => a.lastRaidNight - b.lastRaidNight || Math.random() - 0.5);

    // tonight's mode: Haunted Harvest needs enough people to hold a vote, otherwise it is a Pet Chase
    let mode = FORCED_MODE ?? nightModeFor(this.night);
    if (mode === "haunted" && order.length < HAUNTED_MIN_PLAYERS) mode = FORCED_MODE === "haunted" ? "raid" : "pets";
    this.mode = mode;
    this.ghostId = "";
    this.votes.clear();
    this.witheredTonight = 0;
    this.ecto = 0;
    this.hauntCd = 0;
    this.hauntsLeft = HAUNT_MAX;

    let raiders = new Set<string>();
    if (mode === "haunted") {
      // one secret ghost among the farmers, and no bots
      this.ghostId = order[0].id;
    } else {
      // raiders: about a third of the humans, longest-waiting first
      const raiderCount = humans.length >= 3 ? Math.floor(humans.length / 3) : humans.length === 2 ? 1 : 0;
      raiders = new Set(order.slice(0, raiderCount).map((p) => p.id));
      // small villages are filled with bots so every night has at least two raiders and two farmers
      if (BOTS && humans.length < BOT_FILL_UNTIL) {
        for (let i = raiderCount; i < 2; i++) this.addBot("raider");
        for (let i = humans.length - raiderCount; i < 2; i++) this.addBot("farmer");
      }
    }

    // Pet Chase: no sleepwalkers, but some animals get out of their pens
    this.animals.forEach((a, i) => {
      a.loose = mode === "pets" && i < ANIMALS_LOOSE;
      if (a.loose) { a.target = randomWaypoint(); a.pause = 0; }
    });
    this.villagers = mode !== "raid" ? [] : Array.from({ length: VILLAGER_COUNT }, () => {
      const at = randomWaypoint();
      return { x: at.x, y: at.y, face: Math.random() * 6.28, target: randomWaypoint(), pause: Math.random() * 2 };
    });

    if (mode !== "raid") this.broadcast({ t: "event", text: `${NIGHT_MODES[mode].name}! ${NIGHT_MODES[mode].blurb}`, big: true });
    for (const p of this.players.values()) {
      p.nightStolen = 0;
      p.nightCatches = 0;
      p.caught = false;
      p.disguise = null;
      p.carrying = [];
      p.catchCooldown = 0;
      p.stuck = 0;
      p.botStyle = Math.random() < 0.5 ? "villager" : "prop";
      if (p.bot && p.role === "farmer") {
        // a bot farmer starts its patrol next to a random farm
        const r = plotRect(Math.floor(Math.random() * MAX_PLAYERS));
        p.x = r.x + Math.random() * r.w;
        p.y = r.y + r.h + 30;
        p.botGoal = null;
        continue;
      }
      if (p.bot || raiders.has(p.id)) {
        p.role = "raider";
        p.lastRaidNight = this.night;
        if (mode === "pets") {
          // raiders start in a pen, already looking like one of the animals
          const at = penSpot(Math.floor(Math.random() * PENS.length));
          p.x = at.x;
          p.y = at.y;
          p.disguise = ANIMAL_KINDS[Math.floor(Math.random() * ANIMAL_KINDS.length)];
        } else {
          p.x = 40 + Math.random() * (FOREST_W - 60);
          p.y = 80 + Math.random() * (WORLD_H - 160);
        }
      } else {
        p.role = p.id === this.ghostId ? "ghost" : "farmer";
        if (p.role === "ghost") p.lastRaidNight = this.night;
        const r = plotRect(p.plot);
        p.x = r.x + r.w / 2;
        p.y = r.y + r.h + 26;
      }
      if (p.bot) continue;
      if (p.role === "ghost") {
        this.tell(p, `You are the GHOST. Nobody knows. Act next to crops on other farms to wither them (${HAUNT_MAX} at most), then blend in and survive the dawn vote.`, true);
      } else if (mode === "haunted") {
        this.tell(p, "A ghost hides among the farmers tonight. Watch who lingers where crops wither: the ghost glows green in your lantern just after. Vote at dawn.", true);
      } else if (mode === "pets") {
        this.tell(p, p.role === "raider"
          ? "You are a RAIDER disguised as a farm animal (Q to drop or change it). Steal ripe crops and bring them back to a pen or the forest."
          : "You are a FARMER. Raiders hide among the farm animals tonight: light them up and catch them.", true);
      } else {
        this.tell(p, p.role === "raider"
          ? "You are a RAIDER. Hide as a prop (Q) or walk like a sleepwalker (V), steal ripe crops, run to the forest."
          : "You are a FARMER. Use your lantern to spot raiders and catch them.", mode === "raid");
      }
    }

    // each farm can lose at most 25% of its ripe crops (at least one); the ghost counts every crop
    this.stealLeft.clear();
    for (const p of humans) {
      let n = 0;
      for (const [key, crop] of this.crops) {
        if (!key.startsWith(`${p.plot}:`) || crop.withered) continue;
        if (mode === "haunted" || crop.growth >= CROPS[crop.type].grow) n++;
      }
      this.stealLeft.set(p.plot, Math.max(1, Math.ceil(n * STEAL_CAP_SHARE)));
    }
  }

  /** Haunted Harvest: the ghost withers the nearest crop on someone else's farm. */
  private haunt(p: Player): void {
    if (this.hauntsLeft <= 0) return this.tell(p, "You have no strength left to haunt tonight. Blend in!");
    if (this.hauntCd > 0) return this.tell(p, `Gathering strength... ${Math.ceil(this.hauntCd)} s`);
    let best: { key: string; plot: number; d: number } | null = null;
    for (const [key, crop] of this.crops) {
      if (crop.withered) continue;
      const [plot, tile] = key.split(":").map(Number);
      if (plot === p.plot || !this.ownerOf(plot)) continue;
      const c = tileCenter(plot, tile);
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < ACT_RANGE && (!best || d < best.d)) best = { key, plot, d };
    }
    if (!best) return this.tell(p, "Stand next to a crop on someone else's farm to wither it.");
    const owner = this.ownerOf(best.plot)!;
    if (this.level(p) >= SHIELD_LEVEL && this.level(owner) < SHIELD_LEVEL) {
      return this.tell(p, `${owner.name} is a beginner (under level ${SHIELD_LEVEL}): veterans cannot haunt their farm.`);
    }
    const left = this.stealLeft.get(best.plot) ?? 0;
    if (left <= 0) return this.tell(p, "This farm has suffered enough tonight. Try another.");
    const crop = this.crops.get(best.key)!;
    crop.withered = true;
    this.stealLeft.set(best.plot, left - 1);
    this.hauntsLeft--;
    this.hauntCd = HAUNT_COOLDOWN / TIME_SCALE;
    this.ecto = ECTO_SECONDS;
    this.witheredTonight++;
    const [plot, tile] = best.key.split(":").map(Number);
    const c = tileCenter(plot, tile);
    this.broadcast({ t: "fx", kind: "wither", x: Math.round(c.x), y: Math.round(c.y) });
    this.tell(owner, `Something withered your ${CROPS[crop.type].name}!`);
    this.broadcast({ t: "event", text: `A ${CROPS[crop.type].name} withered on ${owner.name}'s farm...` });
  }

  /** Haunted Harvest dawn: a vote for who the ghost is ("" takes it back). */
  private vote(p: Player, id: string): void {
    if (this.phase !== "dawn" || this.mode !== "haunted" || p.bot) return;
    if (!id) { this.votes.delete(p.id); return; }
    const suspect = this.players.get(id);
    if (!suspect || suspect.bot || suspect.id === p.id) return;
    this.votes.set(p.id, id);
    // everyone has voted: count them in a moment
    const voters = [...this.players.values()].filter((o) => !o.bot && o.socket);
    if (voters.every((o) => this.votes.has(o.id))) this.timeLeft = Math.min(this.timeLeft, 2);
  }

  /** The most votes (at least 2, no tie) exorcises that player. Catching the ghost lifts the curse. */
  private resolveVote(): void {
    const ghost = this.players.get(this.ghostId);
    this.mode = "raid";
    this.ghostId = "";
    if (!ghost) { this.votes.clear(); return; }
    const tally = new Map<string, number>();
    for (const s of this.votes.values()) tally.set(s, (tally.get(s) ?? 0) + 1);
    const ranked = [...tally.entries()].sort((a, b) => b[1] - a[1]);
    const top = ranked[0];
    const picked = top && top[1] >= 2 && (!ranked[1] || ranked[1][1] < top[1]) ? this.players.get(top[0]) : undefined;
    if (picked?.id === ghost.id) {
      let revived = 0;
      for (const crop of this.crops.values()) if (crop.withered) { crop.withered = false; revived++; }
      const winners = [...this.votes.entries()].filter(([, s]) => s === ghost.id).map(([v]) => this.players.get(v)).filter((v): v is Player => !!v);
      for (const w of winners) {
        w.coins += VOTE_BOUNTY;
        this.addXp(w, XP.catch);
      }
      this.broadcast({ t: "event", text: `The village exorcised ${ghost.name}: they were the ghost! The curse lifts${revived ? ` and ${revived} withered crop${revived > 1 ? "s" : ""} grow back` : ""}. ${winners.length} farmer${winners.length === 1 ? "" : "s"} got ${VOTE_BOUNTY} coins.`, big: true });
      this.broadcast({ t: "fx", kind: "exorcise", x: Math.round(ghost.x), y: Math.round(ghost.y) });
    } else {
      const reward = this.witheredTonight * HAUNT_REWARD;
      ghost.coins += reward;
      this.addXp(ghost, this.witheredTonight * XP.steal);
      const wrong = picked ? `${picked.name} was not the ghost! ` : "The village could not agree. ";
      this.broadcast({ t: "event", text: `${wrong}The ghost was ${ghost.name}, who slips away with ${reward} coins.`, big: true });
    }
    this.votes.clear();
  }

  private startDawn(): void {
    this.phase = "dawn";
    // dawn is short, except after a haunted night: then the village votes
    this.timeLeft = this.phaseLen = this.mode === "haunted" ? VOTE_LEN : PHASE_SECONDS.dawn;
    this.villagers = [];
    for (const a of this.animals) if (a.loose) { a.loose = false; a.target = penSpot(a.home); a.pause = 0; }
    this.gear = this.gear.filter((g) => !g.sprung);
    const all = [...this.players.values()];
    const thief = all.reduce<Player | null>((b, p) => (p.nightStolen > (b?.nightStolen ?? 0) ? p : b), null);
    const catcher = all.reduce<Player | null>((b, p) => (p.nightCatches > (b?.nightCatches ?? 0) ? p : b), null);
    const lines = [`Dawn of day ${this.night + 1}.`];
    if (this.mode === "haunted") {
      lines.push(`${this.witheredTonight} crop${this.witheredTonight === 1 ? "" : "s"} withered in the night.`);
      lines.push(this.players.has(this.ghostId) ? "Vote: who is the ghost?" : "The ghost has fled.");
    } else {
      lines.push(thief ? `Best steal: ${thief.name} (${thief.nightStolen} coins)` : "Nothing was stolen!");
      lines.push(catcher ? `Best catch: ${catcher.name} (${catcher.nightCatches})` : "No raiders were caught.");
    }
    this.broadcast({ t: "event", text: lines.join("  ·  "), big: true });

    // crops left in the field overnight get the moonlight bonus
    for (const crop of this.crops.values()) {
      if (crop.growth >= CROPS[crop.type].grow && !crop.withered) crop.bonus *= MOONLIGHT_BONUS;
    }
    for (const p of all) {
      if (p.bot) this.players.delete(p.id);
      else {
        p.role = "none";
        p.caught = false;
        p.disguise = null;
        p.carrying = [];
      }
    }
  }

  private startDay(): void {
    this.phase = "day";
    this.timeLeft = this.phaseLen = DAY_SECONDS;
    this.broadcast({ t: "event", text: "A new day. Plant, harvest, sell, and get ready for tonight.", big: true });
    this.rollWeather();
  }

  /** Rain or clear skies until the next day or night; rain doubles crop growth. */
  private rollWeather(): void {
    const was = this.weather;
    const rain = RAIN_SETTING === "1" || (RAIN_SETTING !== "0" && Math.random() < RAIN_CHANCE);
    this.weather = rain ? "rain" : "clear";
    if (rain && was !== "rain") this.broadcast({ t: "event", text: `It's raining! Crops grow ${RAIN_GROWTH}x as fast.` });
    else if (!rain && was === "rain") this.broadcast({ t: "event", text: "The rain has stopped." });
  }

  // ---------- bots (fill nights when few humans play) ----------

  private addBot(role: "raider" | "farmer" = "raider"): void {
    const names = role === "raider" ? ["Crow", "Fox", "Weasel", "Badger", "Magpie", "Rat"] : ["Old Tom", "Granny Mae", "Uncle Bo", "Aunt Ivy", "Farmer Jo"];
    const taken = new Set([...this.players.values()].map((p) => p.name));
    const name = names.map((n) => `${n} (bot)`).find((n) => !taken.has(n)) ?? `${names[0]} ${nextId} (bot)`;
    const id = `b${nextId++}`;
    const bot: Player = {
      id, token: "", name, color: role === "raider" ? "#6b6b6b" : "#8a6a3a",
      x: 60, y: 200, dx: 0, dy: 0, face: 0, role, disguise: null, carrying: [], caught: false,
      coins: 0, inv: [], seed: 0, seeds: [0, 0, 0, 0, 0], plot: -1, bot: true, socket: null, lastRaidNight: 0, nightStolen: 0,
      nightCatches: 0, botThink: 0, botStyle: Math.random() < 0.5 ? "villager" : "prop", catchCooldown: 0,
      stuck: 0, pocket: { trap: 0, chime: 0 }, dog: false, dogCooldown: 0, book: new Set(), botFlee: 0, botGoal: null,
      xp: 0, away: 0, wardrobe: new Set(), wearing: { hat: "", outfit: "", fence: "" },
    };
    this.players.set(id, bot);
  }

  /** A bot farmer patrols the farms, sweeping its lantern, and chases raiders it spots. */
  private thinkBotFarmer(b: Player, dt: number): void {
    b.botThink -= dt;
    const steer = (tx: number, ty: number, speed: number) => {
      const dx = tx - b.x, dy = ty - b.y, len = Math.hypot(dx, dy) || 1;
      b.dx = (dx / len) * speed;
      b.dy = (dy / len) * speed;
      b.face = Math.atan2(dy, dx);
    };
    // a raider is spotted if it shows itself, carries loot, or stands in the lantern beam
    let prey: Player | null = null;
    let pd = BOT_FARMER_SIGHT;
    for (const o of this.players.values()) {
      if (o.role !== "raider" || o.caught) continue;
      const d = Math.hypot(o.x - b.x, o.y - b.y);
      const seen = inLantern(b, o) || (!o.disguise && d < BOT_FARMER_SIGHT * 0.7) || (o.carrying.length > 0 && d < BOT_FARMER_SIGHT);
      if (seen && d < pd) { pd = d; prey = o; }
    }
    if (prey) {
      b.botGoal = { x: prey.x, y: prey.y };
      b.botFlee = 2.5; // keep looking where the raider was for a while
      if (pd < CATCH_RANGE - 10) {
        b.face = Math.atan2(prey.y - b.y, prey.x - b.x);
        b.dx = b.dy = 0;
        if (b.botThink <= 0) { b.botThink = 0.5; this.tryCatch(b); }
        return;
      }
      return steer(prey.x, prey.y, 0.78);
    }
    if (b.botFlee > 0) b.botFlee -= dt;
    // patrol: walk to a spot by a farm with ripe crops (or anywhere), then stop and sweep the lantern
    if (!b.botGoal || Math.hypot(b.botGoal.x - b.x, b.botGoal.y - b.y) < 12) {
      if (b.botFlee <= 0 && b.botGoal) {
        b.botFlee = 1.5 + Math.random() * 2; // pause here
        b.dx = b.dy = 0;
      }
      if (b.botFlee > 0) {
        b.dx = b.dy = 0;
        b.face += dt * 1.6;
        return;
      }
      const ripe = [...this.crops.entries()].filter(([, c]) => c.growth >= CROPS[c.type].grow && !c.withered);
      if (ripe.length && Math.random() < 0.7) {
        const [key] = ripe[Math.floor(Math.random() * ripe.length)];
        const [plotS, tileS] = key.split(":");
        const c = tileCenter(Number(plotS), Number(tileS));
        b.botGoal = { x: c.x + (Math.random() - 0.5) * 120, y: c.y + (Math.random() < 0.5 ? -90 : 90) };
      } else b.botGoal = randomWaypoint();
    }
    steer(b.botGoal.x, b.botGoal.y, 0.55);
  }

  private thinkBot(b: Player, dt: number): void {
    if (this.phase !== "night" || b.caught) { b.dx = b.dy = 0; return; }
    if (b.role === "farmer") return this.thinkBotFarmer(b, dt);
    const farmers = [...this.players.values()].filter((o) => o.role === "farmer");
    let foe: Player | null = null;
    let fd = Infinity;
    for (const f of farmers) {
      const d = Math.hypot(f.x - b.x, f.y - b.y);
      if (d < fd) { fd = d; foe = f; }
    }
    const lit = farmers.some((f) => inLantern(f, b));
    const steer = (tx: number, ty: number) => {
      const dx = tx - b.x;
      const dy = ty - b.y;
      const len = Math.hypot(dx, dy) || 1;
      b.dx = dx / len;
      b.dy = dy / len;
      b.face = Math.atan2(dy, dx);
    };
    const flee = () => {
      // away from the farmer, leaning toward the forest
      const ax = foe ? b.x - foe.x : 0;
      let ay = foe ? b.y - foe.y : 0;
      const al = Math.hypot(ax, ay) || 1;
      // do not get cornered against the top or bottom edge
      if ((b.y < 70 && ay < 0) || (b.y > WORLD_H - 70 && ay > 0)) ay = 0;
      steer(b.x + (ax / al) * 100 - 80, b.y + (ay / al) * 100);
    };

    // spotted up close, or carrying loot with a farmer nearby: drop the act and run
    if (b.botFlee > 0) { b.botFlee -= dt; b.disguise = null; flee(); return; }
    if ((lit && fd < 150) || (b.carrying.length > 0 && fd < 170)) {
      b.botFlee = 1.2 + Math.random();
      b.disguise = null;
      flee();
      return;
    }
    if (b.carrying.length === 0 && this.mode === "pets") {
      // amble along like one of the animals
      if (!isAnimal(b.disguise)) b.disguise = ANIMAL_KINDS[Math.floor(Math.random() * ANIMAL_KINDS.length)];
    } else if (b.carrying.length === 0) {
      if (b.botStyle === "villager") b.disguise = "villager"; // shuffle along like a sleepwalker
      else if (fd < 140) {
        // freeze as a prop until the farmer looks away
        if (!b.disguise) b.disguise = PROP_KINDS[Math.floor(Math.random() * PROP_KINDS.length)];
        b.dx = b.dy = 0;
        return;
      } else b.disguise = null;
    } else b.disguise = null;

    if (b.carrying.length >= 2 || (b.carrying.length > 0 && this.timeLeft < 20)) return steer(30, b.y);
    // pick the ripe crop that is close to us and far from any farmer
    let target: { x: number; y: number } | null = null;
    let best = Infinity;
    let bestD = Infinity;
    for (const [key, crop] of this.crops) {
      if (crop.growth < CROPS[crop.type].grow || crop.withered) continue;
      const [plotS, tileS] = key.split(":");
      if ((this.stealLeft.get(Number(plotS)) ?? 0) <= 0) continue;
      const c = tileCenter(Number(plotS), Number(tileS));
      const d = Math.hypot(c.x - b.x, c.y - b.y);
      const guard = farmers.reduce((m, f) => Math.min(m, Math.hypot(f.x - c.x, f.y - c.y)), 400);
      const score = d - 0.8 * guard - CROPS[crop.type].value * (crop.mut ? 1 : 0.2);
      if (score < best) { best = score; bestD = d; target = c; }
    }
    if (target && bestD < ACT_RANGE - 6) { this.steal(b); return; }
    if (!target) {
      if (b.carrying.length) return steer(30, b.y);
      b.botThink -= dt;
      if (b.botThink <= 0 || !b.botGoal) {
        b.botGoal = randomWaypoint();
        b.botThink = 4 + Math.random() * 4;
      }
      target = b.botGoal;
    }
    steer(target.x, target.y);
  }

  // ---------- helpers ----------

  private ownerOf(plot: number): Player | undefined {
    for (const p of this.players.values()) if (p.plot === plot && !p.bot) return p;
    return undefined;
  }

  private nearestTile(p: Player, plot: number): number {
    if (plot < 0) return -1;
    let best = -1;
    let bestD = ACT_RANGE;
    for (let t = 0; t < PLOT_COLS * PLOT_ROWS; t++) {
      const c = tileCenter(plot, t);
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      if (d < bestD) { bestD = d; best = t; }
    }
    return best;
  }

  private itemFrom(crop: Crop, grower: string): Item {
    const type = CROPS[crop.type];
    return {
      crop: crop.type,
      value: Math.round(type.value * MUTATIONS[crop.mut].mult * crop.bonus),
      mut: crop.mut,
      grower,
    };
  }

  private sendState(): void {
    const players: PlayerView[] = [...this.players.values()].map((p) => ({
      id: p.id, name: p.name, color: p.color, x: Math.round(p.x), y: Math.round(p.y),
      // the ghost is a farmer to everyone else
      face: Math.round(p.face * 100) / 100, role: p.role === "ghost" ? "farmer" : p.role, disguise: p.disguise,
      moving: p.dx !== 0 || p.dy !== 0, carrying: p.carrying.length, caught: p.caught,
      stuck: p.stuck > 0, plot: p.plot,
      bot: p.bot, level: this.level(p), hat: p.wearing.hat, outfit: p.wearing.outfit, fence: p.wearing.fence, ...(!p.bot && !p.socket ? { away: 1 as const } : {}),
    }));
    const crops: CropView[] = [];
    for (const [key, crop] of this.crops) {
      const [plot, tile] = key.split(":").map(Number);
      const progress = Math.floor((crop.growth / CROPS[crop.type].grow) * 100);
      // a mutation only shows once the crop is ripe
      crops.push(crop.withered ? [plot, tile, crop.type, -1, 0] : [plot, tile, crop.type, progress, progress >= 100 ? crop.mut : 0]);
    }
    const villagers: VillagerView[] = this.villagers.map((v) => [
      Math.round(v.x), Math.round(v.y), Math.round(v.face * 100), v.pause > 0 ? 0 : 1,
    ]);
    const animals: AnimalView[] = this.animals.map((a) => [
      Math.round(a.x), Math.round(a.y), Math.round(a.face * 100), a.pause > 0 ? 0 : 1, a.kind,
    ]);
    const base = {
      t: "state" as const, phase: this.phase, timeLeft: Math.max(0, Math.ceil(this.timeLeft)),
      phaseLen: Math.round(this.phaseLen), weather: this.weather,
      night: this.night, players, crops, props: this.props, villagers, animals,
      shop: { stock: this.stock, restock: Math.ceil(this.restockLeft) }, mode: this.mode,
      ...(this.phase === "dawn" && this.mode === "haunted" ? { votes: this.tally() } : {}),
    };
    const ghost = this.players.get(this.ghostId);
    const dogs: GearView[] = [];
    for (const p of this.players.values()) if (p.dog) dogs.push({ k: "dog", ...dogSpot(p.plot), plot: p.plot });
    for (const p of this.players.values()) {
      if (!p.socket) continue;
      const gear: GearView[] = [...dogs];
      for (const g of this.gear) {
        const mine = g.owner === p.id;
        if (g.kind === "trap" && !mine && !g.sprung) continue; // hidden traps
        gear.push({ k: g.kind, x: g.x, y: g.y, plot: g.plot, ...(mine ? { mine: 1 as const } : {}), ...(g.sprung ? { sprung: 1 as const } : {}) });
      }
      const owned: Record<string, number> = {};
      for (const it of SHOP_ITEMS) owned[it.id] = this.ownedCount(p, it.id);
      // Haunted Harvest: you see your own true role, and the ghost's green glow only in your own lantern
      let view = base.players;
      if (ghost && (p.role === "ghost" || (this.ecto > 0 && this.phase === "night" && p.role === "farmer" && inLantern(p, ghost)))) {
        view = base.players.map((v) => v.id !== ghost.id ? v : { ...v, ...(p.id === ghost.id ? { role: "ghost" as const } : {}), ...(this.ecto > 0 ? { ecto: 1 as const } : {}) });
      }
      const me = { coins: p.coins, inv: p.inv, seed: p.seed, seeds: p.seeds, pocket: p.pocket, owned, book: [...p.book], xp: p.xp, wardrobe: [...p.wardrobe] };
      send(p.socket, {
        ...base, players: view, gear,
        me: {
          ...me,
          ...(p.role === "ghost" ? { haunt: { cd: Math.max(0, Math.ceil(this.hauntCd)), left: this.hauntsLeft } } : {}),
          ...(base.votes ? { vote: this.votes.get(p.id) ?? "" } : {}),
        },
      });
    }
  }

  private tally(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const s of this.votes.values()) out[s] = (out[s] ?? 0) + 1;
    return out;
  }

  private broadcast(msg: ServerMsg): void {
    const text = JSON.stringify(msg);
    for (const p of this.players.values()) p.socket?.send(text);
  }

  /** A sound for one player, at their position. */
  private fx(p: Player, kind: FxKind): void {
    if (p.socket) send(p.socket, { t: "fx", kind, x: Math.round(p.x), y: Math.round(p.y) });
  }

  private tell(p: Player, text: string, big = false): void {
    if (p.socket) send(p.socket, { t: "event", text, big });
  }
}

function send(socket: Socket, msg: ServerMsg): void {
  socket.send(JSON.stringify(msg));
}

function fmtAway(s: number): string {
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  if (s >= 60) return `${Math.floor(s / 60)} min`;
  return `${Math.round(s)} s`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function cleanText(s: string, max: number): string {
  return s.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);
}
