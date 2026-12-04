// Nightfield browser client: joins a village, sends inputs, draws the server's state.

import {
  ACT_RANGE, CATCH_RANGE, CROPS, FOREST_W, LANTERN_HALF_ANGLE, LANTERN_RANGE, MARKET, PLOT_COLS,
  PLOT_ROWS, SHOP, STATION_RANGE, TILE, WORLD_H, WORLD_W, inLantern, plotRect, tileCenter,
  type DisguiseKind, NIGHT_MODES, ANIMAL_KINDS, PENS, isAnimal, SHOP_ITEMS, TRAP_RADIUS, MUTATIONS, bookKey, levelFromXp, xpForLevel, SEED_LEVELS, SHIELD_LEVEL, RECONNECT_GRACE, COSMETICS,
} from "../shared/config.js";
import type { ClientMsg, GearView, PlayerView, ServerMsg } from "../shared/types.js";
import { isMuted, play, setMuted, unlockAudio } from "./sound.js";
import { initJoystick, stick } from "./touch.js";
import { buildBackground, NIGHT_LIGHTS } from "./world.js";
import { updateTutorial } from "./tutorial.js";
import { setMusic } from "./music.js";
import {
  blit, dogSprite, fenceSprite, growthStage, plankSprite, toolSprite, grassTile, pathTile, playerSprite, propSprite, ripeSprite, soilTile, sproutSprite,
  stallSprite, treeSprite, villagerSprite, witheredSprite, animalSprite,
} from "./sprites.js";

type State = Extract<ServerMsg, { t: "state" }>;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>("game");
const ctx = canvas.getContext("2d")!;
const dark = document.createElement("canvas");
const dctx = dark.getContext("2d")!;

let ws: WebSocket | null = null;
let myId = "";
let state: State | null = null;
const smooth = new Map<string, { x: number; y: number }>();
const keys = new Set<string>();
let tapTarget: { x: number; y: number } | null = null;
let lastSent = { dx: 0, dy: 0 };
let cam = { x: WORLD_W / 2, y: WORLD_H / 2, scale: 1 };
let dpr = 1;
/** Short-lived ripples from barks, chimes and traps. */
const ripples: { kind: string; x: number; y: number; t0: number }[] = [];

// ---------- server address ----------
// The web build talks to the server it was loaded from. App builds (Capacitor, Electron) load the page
// from local files, so they name the game server in <meta name="nightfield-server" content="https://...">.
const SERVER = (document.querySelector<HTMLMetaElement>('meta[name="nightfield-server"]')?.content ?? "").trim().replace(/\/+$/, "");
const inApp = !!SERVER;
const api = (path: string) => `${SERVER}${path}`;
function wsUrl(room: string): string {
  const base = SERVER ? new URL(SERVER) : location;
  const proto = base.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${base.host}/ws?room=${room}`;
}

// ---------- join screen ----------

const params = new URLSearchParams(location.search);
const roomInput = $<HTMLInputElement>("room");
const nameInput = $<HTMLInputElement>("name");
roomInput.value = (params.get("room") ?? "").toUpperCase();
nameInput.value = loadName();

// Discord Activity: Discord opens the game in an iframe with instance_id / channel_id in the URL.
// Everyone in the same activity instance shares one village, named from a hash of the instance.
const discordId = params.get("instance_id") ?? params.get("channel_id");
const inDiscord = !!discordId && (params.has("frame_id") || params.get("embed") === "discord");
if (inDiscord) {
  let h = 0x811c9dc5;
  for (const ch of discordId!) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  roomInput.value = `DC-${h.toString(36).toUpperCase().padStart(7, "0").slice(0, 7)}`;
  document.body.classList.add("discord");
  $("quick").hidden = true;
  $("create").hidden = true;
  $("share").hidden = true; // invite friends with Discord's own invite instead
  $("play").textContent = "Play";
}
// Installable web app (PWA): a service worker plus an "Install" button where the browser offers one.
// Not inside Discord's iframe, where installing makes no sense.
if (!inDiscord && !inApp && "serviceWorker" in navigator && isSecureContext) {
  navigator.serviceWorker.register("sw.js").catch(() => { /* still playable without it */ });
}
let installPrompt: (Event & { prompt(): Promise<void> }) | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e as typeof installPrompt;
  if (!inDiscord && !inApp) $("install").hidden = false;
});
$("install").addEventListener("click", async () => {
  if (!installPrompt) return;
  await installPrompt.prompt().catch(() => undefined);
  installPrompt = null;
  $("install").hidden = true;
});
window.addEventListener("appinstalled", () => { $("install").hidden = true; });
// iPhone and iPad have no install prompt: explain the Share menu instead
const standalone = matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || (navigator as { standalone?: boolean }).standalone;
if (!inDiscord && !inApp && !standalone && /iPhone|iPad|iPod/.test(navigator.userAgent)) {
  $("install").hidden = false;
  $("install").addEventListener("click", () => { $("error").textContent = "To install: tap Share, then Add to Home Screen."; });
}

const cleanCode = (raw: string) => raw.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 10);
$("play").addEventListener("click", () => {
  quickTries = 0;
  if (!cleanCode(roomInput.value)) { $("error").textContent = "Type a village code, or pick a public village."; return; }
  start(roomInput.value);
});
$("create").addEventListener("click", () => start(randomCode()));
$("quick").addEventListener("click", () => void quickPlay());

/** Asks the server for the first public village with a free place, and joins it. */
let quickTries = 0;
async function quickPlay(): Promise<void> {
  if (joined) return;
  let code = publicPick();
  try {
    code = ((await (await fetch(api("/api/quickplay"), { cache: "no-store" })).json()) as { code: string }).code;
  } catch { /* use the list */ }
  quickTries++;
  start(code);
}
for (const el of [nameInput, roomInput]) {
  el.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    if (cleanCode(roomInput.value)) start(roomInput.value);
    else void quickPlay();
  });
}

// the public village list refreshes every few seconds while the home screen is open
interface PublicRoom { code: string; players: number; max: number; phase: string }
let publics: PublicRoom[] = [];
function publicPick(): string {
  return publics.find((r) => r.players < r.max)?.code ?? "PUBLIC-1";
}
async function refreshPublics(): Promise<void> {
  if (myId) return;
  try {
    const res = await fetch(api("/api/rooms"), { cache: "no-store" });
    publics = ((await res.json()) as { rooms: PublicRoom[] }).rooms;
  } catch {
    $("publics").innerHTML = `<p class="hint">Cannot reach the server.</p>`;
    return;
  }
  const box = $("publics");
  box.innerHTML = "";
  for (const r of publics) {
    const row = document.createElement("div");
    const full = r.players >= r.max;
    row.className = `village${full ? " full" : ""}`;
    row.innerHTML = `<b>${r.code}</b><span class="ph ${r.phase}">${r.phase}</span><span class="count">${r.players}/${r.max}</span>`;
    const b = document.createElement("button");
    b.textContent = full ? "Full" : "Join";
    b.disabled = full;
    b.addEventListener("click", () => { quickTries = 0; start(r.code); });
    row.appendChild(b);
    box.appendChild(row);
  }
}
if (!inDiscord) void refreshPublics();
const publicTimer = window.setInterval(() => { if (myId || inDiscord) clearInterval(publicTimer); else void refreshPublics(); }, 3000);

function randomCode(): string {
  const a = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return Array.from({ length: 4 }, () => a[Math.floor(Math.random() * a.length)]).join("");
}
function loadName(): string {
  try { return localStorage.getItem("nf-name") ?? ""; } catch { return ""; }
}
function saveName(n: string): void {
  try { localStorage.setItem("nf-name", n); } catch { /* private mode */ }
}
/** The secret account token: the same browser gets the same farm back. No passwords. */
function loadToken(): string {
  try {
    let t = localStorage.getItem("nf-token");
    if (!t) {
      const b = new Uint8Array(16);
      crypto.getRandomValues(b);
      t = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("nf-token", t);
    }
    return t;
  } catch { return ""; }
}

let joined: { name: string; room: string } | null = null;
let replaced = false; // another tab took over this account: do not reconnect
let lostAt = 0; // when the connection dropped (ms), 0 while connected
let retryTimer = 0;

function start(code: string): void {
  if (joined) return;
  unlockAudio();
  const name = nameInput.value.trim() || "Farmer";
  const room = cleanCode(code) || randomCode();
  saveName(name);
  if (!inDiscord) history.replaceState(null, "", `?room=${room}`);
  joined = { name, room };
  connect();
  // the keyboard help fades once you have had a minute to read it; H brings it back
  window.setTimeout(() => $("help").classList.add("faded"), 60000);
}

function connect(): void {
  if (!joined) return;
  const { name, room } = joined;
  const sock = new WebSocket(wsUrl(room));
  ws = sock;
  sock.onopen = () => send({ t: "join", name, token: loadToken() });
  sock.onmessage = (e) => onMessage(JSON.parse(String(e.data)) as ServerMsg);
  sock.onclose = () => {
    if (ws !== sock || !myId || replaced) return;
    // the server keeps our place for 60 seconds: keep trying to come back
    if (!lostAt) {
      lostAt = Date.now();
      toast("Connection lost. Reconnecting...", true);
    }
    clearTimeout(retryTimer);
    if (Date.now() - lostAt < RECONNECT_GRACE * 1000) retryTimer = window.setTimeout(connect, 2000);
    else toast("Disconnected. Refresh the page to rejoin.", true);
  };
}

// closing the page on purpose: the server saves the farm right away
window.addEventListener("pagehide", () => send({ t: "leave" }));

function send(msg: ClientMsg): void {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function onMessage(msg: ServerMsg): void {
  switch (msg.t) {
    case "welcome":
      myId = msg.id;
      const rejoin = !!lostAt;
      lostAt = 0;
      try { localStorage.setItem("nf-token", msg.token); } catch { /* private mode */ }
      $("join").hidden = true;
      $("hud").hidden = false;
      buildSeedButtons();
      buildShop();
      toast(rejoin ? "Reconnected!" : inDiscord ? "Joined this activity's village. Invite friends from Discord!" : `Joined village ${msg.room}. Invite friends with the link!`);
      break;
    case "reject":
      $("error").textContent = msg.reason;
      if (myId) { toast(msg.reason, true); replaced = true; }
      else {
        // e.g. the village filled up: quick play tries the next one, otherwise pick from the list
        joined = null;
        if (quickTries > 0 && quickTries < 4) void quickPlay();
        else void refreshPublics();
      }
      break;
    case "state":
      if (state && state.phase !== msg.phase) {
        if (msg.phase === "dawn") play("dawn");
        if (msg.phase === "night") play("night");
      }
      if (state && myId) {
        // floating numbers over your head when coins or XP go up
        const me = msg.players.find((p) => p.id === myId);
        const dc = msg.me.coins - state.me.coins, dx = msg.me.xp - state.me.xp;
        if (me && dc > 0) floats.push({ x: me.x - 10, y: me.y - 50, text: `+${dc}c`, color: "#ffd76a", t0: performance.now() });
        if (me && dx > 0) floats.push({ x: me.x + 16, y: me.y - 38, text: `+${dx} XP`, color: "#8ef08e", t0: performance.now() + 120 });
      }
      state = msg;
      updateHud();
      updateTutorial(msg, myId);
      setMusic(msg.phase);
      break;
    case "chat":
      addChat(msg.from, msg.color, msg.text);
      break;
    case "event":
      toast(msg.text, msg.big);
      break;
    case "fx": {
      burst(msg.kind, msg.x, msg.y);
      if (msg.kind === "plant" || msg.kind === "harvest" || msg.kind === "steal") {
        // whoever stands closest to the sound swings a tool
        let best: PlayerView | null = null, bd = 70;
        for (const p of state?.players ?? []) { const d = Math.hypot(p.x - msg.x, p.y - msg.y); if (d < bd) { bd = d; best = p; } }
        if (best) swings.set(best.id, { at: performance.now(), tool: msg.kind === "plant" ? "hoe" : msg.kind === "harvest" ? "sickle" : "sack" });
      }
      if (msg.kind === "bark" || msg.kind === "chime" || msg.kind === "trap" || msg.kind === "wither" || msg.kind === "exorcise") {
        ripples.push({ kind: msg.kind, x: msg.x, y: msg.y, t0: performance.now() / 1000 });
        if (ripples.length > 20) ripples.shift();
      }
      // farther away sounds quieter (your own chime always rings loud)
      const me = state?.players.find((p) => p.id === myId);
      const d = me && msg.kind !== "chime" && msg.kind !== "exorcise" ? Math.hypot(msg.x - me.x, msg.y - me.y) : 0;
      play(msg.kind, clamp(1 - d / 1000, 0.25, 1));
      break;
    }
  }
}

// ---------- HUD ----------

/** Haunted Harvest dawn: one button per farmer, with the votes so far. */
function renderVote(): void {
  const box = $("vote");
  if (!state?.votes) { box.hidden = true; box.dataset.key = ""; return; }
  box.hidden = false;
  const people = state.players.filter((p) => !p.bot && p.id !== myId);
  const mine = state.me.vote ?? "";
  const key = JSON.stringify([people.map((p) => p.id), state.votes, mine, state.timeLeft]);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const list = $("vote-list");
  list.innerHTML = "";
  for (const p of people) {
    const b = document.createElement("button");
    b.className = mine === p.id ? "on" : "";
    const n = state.votes[p.id] ?? 0;
    b.innerHTML = `<span class="dot" style="background:${p.color}"></span><b></b><span class="n">${"👻".repeat(n)}</span>`;
    b.querySelector("b")!.textContent = p.name;
    b.addEventListener("click", () => send({ t: "vote", id: mine === p.id ? "" : p.id }));
    list.appendChild(b);
  }
  $("vote-time").textContent = `${state.timeLeft} s`;
}

/** Collection book: every crop in every mutation, found ones filled in. */
function renderBook(): void {
  if (!state) return;
  const found = new Set(state.me.book);
  const head = `<tr><th></th>${MUTATIONS.map((m) => `<th>${m.name}<small>x${m.mult}</small></th>`).join("")}</tr>`;
  const rows = CROPS.map((c, ci) => `<tr><th>${c.name}</th>${MUTATIONS.map((m, mi) => {
    const has = found.has(bookKey(ci, mi));
    const color = mi ? m.color : c.color;
    return `<td>${has ? `<span class="dot big" style="background:${color}"></span>` : `<span class="unknown">?</span>`}</td>`;
  }).join("")}</tr>`).join("");
  $("book-grid").innerHTML = `<table>${head}${rows}</table>`;
  $("book-count").textContent = `${found.size} / ${CROPS.length * MUTATIONS.length} found`;
}
function toggleBook(): void {
  $("book").hidden = !$("book").hidden;
  renderBook();
}
$("btn-book").addEventListener("click", toggleBook);
function showMute(): void {
  $("btn-mute").textContent = isMuted() ? "🔇" : "🔊";
  $("btn-mute").title = isMuted() ? "Sound off (M)" : "Sound on (M)";
}
function toggleMute(): void {
  unlockAudio();
  setMuted(!isMuted());
  showMute();
}
$("btn-mute").addEventListener("click", toggleMute);
showMute();
window.addEventListener("pointerdown", unlockAudio);
$("book-close").addEventListener("click", toggleBook);

/** The style panel: buy cosmetics at the shop, and wear or take them off. */
function renderStyle(): void {
  if (!state) return;
  const me = state.players.find((p) => p.id === myId);
  const own = new Set(state.me.wardrobe);
  const atShop = state.phase === "day" && !!me && Math.hypot(me.x - SHOP.x, me.y - SHOP.y) < STATION_RANGE;
  const key = `${[...own].join()}|${me?.hat}|${me?.outfit}|${me?.fence}|${state.me.coins}|${atShop}`;
  const box = $("style-list");
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.innerHTML = "";
  for (const [kind, title] of [["hat", "Hats"], ["outfit", "Outfit colours"], ["fence", "Plot fences"]] as const) {
    const h = document.createElement("h4");
    h.textContent = title;
    box.appendChild(h);
    for (const c of COSMETICS.filter((x) => x.kind === kind)) {
      const row = document.createElement("div");
      row.className = "style-row";
      row.innerHTML = `<span class="sw" style="background:${c.color}"></span><b>${c.name}</b>`;
      const b = document.createElement("button");
      const wearing = me?.[kind] === c.id;
      if (own.has(c.id)) {
        b.textContent = wearing ? "Wearing" : kind === "fence" ? "Use" : "Wear";
        b.className = wearing ? "wearing" : "owned";
      } else {
        b.textContent = `${c.cost}c`;
        b.disabled = !atShop || state.me.coins < c.cost;
        b.title = atShop ? "" : "Buy at the shop by day";
      }
      b.addEventListener("click", () => send({ t: "cosmetic", id: c.id }));
      row.appendChild(b);
      box.appendChild(row);
    }
  }
}
function toggleStyle(): void {
  $("style").hidden = !$("style").hidden;
  renderStyle();
}
$("btn-style").addEventListener("click", toggleStyle);
$("style-close").addEventListener("click", toggleStyle);

function buildShop(): void {
  const box = $("shop-items");
  box.innerHTML = "";
  for (const it of SHOP_ITEMS) {
    const b = document.createElement("button");
    b.dataset.id = it.id;
    b.innerHTML = `<b>${it.name}</b> <span class="cost">${it.cost}c</span> <span class="own"></span><small>${it.desc}</small>`;
    b.addEventListener("click", () => send({ t: "buy", item: it.id }));
    box.appendChild(b);
  }
}

function buildSeedButtons(): void {
  const box = $("seeds");
  box.innerHTML = "";
  CROPS.forEach((c, i) => {
    const b = document.createElement("button");
    b.innerHTML = `<span class="dot" style="background:${c.color}"></span><span class="name">${i + 1} ${c.name}</span> <span class="n"></span>`;
    b.title = c.name;
    b.addEventListener("click", () => send({ t: "seed", i }));
    box.appendChild(b);
  });
}

function updateHud(): void {
  if (!state) return;
  const me = state.players.find((p) => p.id === myId);
  const phase = $("phase");
  phase.className = state.phase;
  const phaseText = (state.phase === "day" ? `Day ${state.night + 1}` : state.phase === "night" ? `Night ${state.night}` : "Dawn") +
    (state.weather === "rain" ? " 🌧" : "");
  const modeText = state.phase === "night" && state.mode !== "raid" ? NIGHT_MODES[state.mode].name : "";
  if (phase.dataset.text !== phaseText + modeText) {
    phase.dataset.text = phaseText + modeText;
    phase.innerHTML = "";
    phase.append(phaseText);
    if (modeText) {
      const tag = document.createElement("span");
      tag.className = "modetag";
      tag.textContent = ` · ${modeText}`;
      phase.append(tag);
    }
  }
  phase.title = state.weather === "rain" ? "Raining: crops grow twice as fast" : "";
  const m = Math.floor(state.timeLeft / 60);
  const s = String(state.timeLeft % 60).padStart(2, "0");
  $("timer").textContent = `${m}:${s}`;
  $("coins").textContent = `${state.me.coins} coins`;
  const lv = levelFromXp(state.me.xp);
  const lo = xpForLevel(lv);
  const pct = Math.round(((state.me.xp - lo) / (xpForLevel(lv + 1) - lo)) * 100);
  const lvEl = $("level");
  lvEl.textContent = `Lv ${lv}`;
  lvEl.style.setProperty("--xp", `${pct}%`);
  lvEl.style.setProperty("--xp-k", String(pct / 100));
  lvEl.title = `Level ${lv}: ${state.me.xp} XP, ${xpForLevel(lv + 1) - state.me.xp} to level ${lv + 1}`;
  const role = $("role");
  if (me?.role === "raider") role.textContent = me.caught ? "Caught! Watch the others until dawn." : `Raider · carrying ${me.carrying}/3${state.mode === "pets" ? " · bring loot to a pen" : ""}`;
  else if (me?.role === "ghost") {
    const h = state.me.haunt;
    role.textContent = `👻 Ghost · ${h && h.left > 0 ? (h.cd > 0 ? `wither in ${h.cd} s` : "wither crops on other farms") : "no strength left"} · ${h?.left ?? 0} left`;
  } else if (me?.role === "farmer" && state.mode === "haunted") role.textContent = "Haunted Harvest · who glows green?";
  else if (me?.role === "farmer" && state.mode === "pets") role.textContent = "Pet Chase · which animal is a raider?";
  else if (me?.role === "farmer") role.textContent = "Farmer · light up raiders, then catch them";
  else if (state.votes) role.textContent = "Vote: who is the ghost?";
  else role.textContent = "";
  $("seeds").querySelectorAll("button").forEach((b, i) => {
    b.classList.toggle("on", i === state!.me.seed);
    b.classList.toggle("empty", state!.me.seeds[i] === 0);
    b.querySelector(".n")!.textContent = `×${state!.me.seeds[i]}`;
  });
  $("seeds").style.display = state.phase === "day" ? "" : "none";
  const inv = state.me.inv;
  if (inv.length === 0) $("inv").textContent = "";
  else {
    const total = inv.reduce((a, it) => a + it.value, 0);
    const rare = inv.filter((it) => it.mut).length;
    $("inv").textContent = `Basket: ${inv.length} crops, worth ${total}c${rare ? ` (${rare} mutated)` : ""}. Sell at the market.`;
  }
  const pets = state.mode === "pets" && state.phase === "night";
  $("btn-disguise").style.display = me?.role === "raider" ? "" : "none";
  $("btn-disguise").textContent = pets ? "Animal" : "Prop";
  $("btn-villager").style.display = me?.role === "raider" && !pets ? "" : "none";
  $("btn-bale").style.display = state.phase === "day" ? "" : "none";
  const day = state.phase === "day";
  const atShop = day && !!me && Math.hypot(me.x - SHOP.x, me.y - SHOP.y) < STATION_RANGE;
  $("shop").hidden = !atShop;
  if (atShop) {
    const stockKey = `${state.shop.stock.join(",")}/${lv}`;
    const box = $("shop-seeds");
    if (box.dataset.stock !== stockKey) {
      box.dataset.stock = stockKey;
      box.innerHTML = "";
      for (const ci of state.shop.stock) {
        const c = CROPS[ci];
        const row = document.createElement("div");
        row.className = "seedrow";
        row.innerHTML = `<span class="dot" style="background:${c.color}"></span><b>${c.name}</b><span class="cost">${c.cost}c</span>`;
        if (lv < SEED_LEVELS[ci]) {
          row.classList.add("locked");
          row.insertAdjacentHTML("beforeend", `<span class="lock">🔒 Level ${SEED_LEVELS[ci]}</span>`);
          box.appendChild(row);
          continue;
        }
        for (const n of [1, 5]) {
          const b = document.createElement("button");
          b.textContent = `+${n}`;
          b.dataset.cost = String(c.cost);
          b.addEventListener("click", () => send({ t: "buy", item: `seed:${ci}`, n }));
          row.appendChild(b);
        }
        box.appendChild(row);
      }
    }
    box.querySelectorAll("button").forEach((b) => {
      (b as HTMLButtonElement).disabled = state!.me.coins < Number((b as HTMLElement).dataset.cost);
    });
    const r = state.shop.restock;
    $("restock").textContent = `restock in ${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
    $("shop-items").querySelectorAll("button").forEach((b) => {
      const it = SHOP_ITEMS.find((x) => x.id === (b as HTMLElement).dataset.id)!;
      const own = state!.me.owned[it.id] ?? 0;
      b.querySelector(".own")!.textContent = `${own}/${it.max}`;
      (b as HTMLButtonElement).disabled = own >= it.max || state!.me.coins < it.cost;
    });
  }
  renderVote();
  if (!$("book").hidden) renderBook();
  if (!$("style").hidden) renderStyle();
  $("btn-book").textContent = `Book ${state.me.book.length}/${CROPS.length * MUTATIONS.length}`;
  const pk = state.me.pocket;
  $("btn-trap").textContent = `Set trap ×${pk.trap}`;
  $("btn-chime").textContent = `Hang chime ×${pk.chime}`;
  $("btn-trap").hidden = !(day && pk.trap > 0);
  $("btn-chime").hidden = !(day && pk.chime > 0);
}

let bannerTimer = 0;
function toast(text: string, big = false): void {
  if (big) {
    const b = $("banner");
    b.textContent = text;
    b.classList.add("show");
    clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => b.classList.remove("show"), 3500);
    return;
  }
  const box = $("toasts");
  // the same message twice in a row replaces the old one instead of stacking
  for (const old of Array.from(box.children)) if (old.textContent === text) old.remove();
  const t = document.createElement("div");
  t.className = "toast";
  t.textContent = text;
  box.appendChild(t);
  while (box.children.length > 4) box.firstChild?.remove();
  setTimeout(() => t.remove(), 4000);
}

function addChat(from: string, color: string, text: string): void {
  const line = document.createElement("div");
  const who = document.createElement("b");
  who.style.color = color;
  who.textContent = `${from}: `;
  line.append(who, document.createTextNode(text));
  const log = $("chatlog");
  log.appendChild(line);
  while (log.children.length > 6) log.firstChild?.remove();
}

$("share").addEventListener("click", async () => {
  // in an app the page lives on the device, so invite friends to the web version of the same village
  const url = inApp && joined ? `${SERVER}/?room=${encodeURIComponent(joined.room)}` : location.href;
  try {
    await navigator.clipboard.writeText(url);
    toast("Invite link copied!");
  } catch {
    toast(url);
  }
});

// ---------- input ----------

const chat = $<HTMLInputElement>("chat");
window.addEventListener("keydown", (e) => {
  if (!myId) return;
  if (document.activeElement === chat) {
    if (e.key === "Enter") {
      if (chat.value.trim()) send({ t: "chat", text: chat.value });
      chat.value = "";
      chat.hidden = true;
      chat.blur();
    } else if (e.key === "Escape") {
      chat.hidden = true;
      chat.blur();
    }
    return;
  }
  const k = e.key.toLowerCase();
  if (k === "enter") {
    chat.hidden = false;
    chat.focus();
    e.preventDefault();
    return;
  }
  if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
    keys.add(k);
    tapTarget = null;
    e.preventDefault();
  }
  if (e.repeat) return;
  if ((k === "e" || k === " " || k === "arrowright" || k === "d") && !$("spectate").hidden) nextSpectate(1);
  else if ((k === "arrowleft" || k === "a") && !$("spectate").hidden) nextSpectate(-1);
  else if (k === "e" || k === " ") send({ t: "act" });
  if (k === "q") send({ t: "disguise", kind: "prop" });
  if (k === "v") send({ t: "disguise", kind: "villager" });
  if (k === "b") send({ t: "bale" });
  if (k === "h") $("help").classList.toggle("faded");
  if (k === "k") toggleBook();
  if (k === "m") toggleMute();
  if (k === "t") send({ t: "place", kind: "trap" });
  if (k === "c") send({ t: "place", kind: "chime" });
  if (k >= "1" && k <= "5") send({ t: "seed", i: Number(k) - 1 });
});
window.addEventListener("keyup", (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener("blur", () => keys.clear());

initJoystick(canvas, (x, y) => { tapTarget = screenToWorld(x, y); }, () => !!myId);
$("btn-act").addEventListener("pointerdown", (e) => { e.stopPropagation(); if (!$("spectate").hidden) nextSpectate(1); else send({ t: "act" }); });
$("spec-prev").addEventListener("click", () => nextSpectate(-1));
$("spec-next").addEventListener("click", () => nextSpectate(1));
$("btn-disguise").addEventListener("pointerdown", (e) => { e.stopPropagation(); send({ t: "disguise", kind: "prop" }); });
$("btn-villager").addEventListener("pointerdown", (e) => { e.stopPropagation(); send({ t: "disguise", kind: "villager" }); });
$("btn-bale").addEventListener("pointerdown", (e) => { e.stopPropagation(); send({ t: "bale" }); });
$("btn-trap").addEventListener("click", () => send({ t: "place", kind: "trap" }));
$("btn-chime").addEventListener("click", () => send({ t: "place", kind: "chime" }));

function screenToWorld(sx: number, sy: number): { x: number; y: number } {
  return {
    x: cam.x + (sx - innerWidth / 2) / cam.scale,
    y: cam.y + (sy - innerHeight / 2) / cam.scale,
  };
}

function pollInput(): void {
  let dx = 0;
  let dy = 0;
  if (keys.has("a") || keys.has("arrowleft")) dx -= 1;
  if (keys.has("d") || keys.has("arrowright")) dx += 1;
  if (keys.has("w") || keys.has("arrowup")) dy -= 1;
  if (keys.has("s") || keys.has("arrowdown")) dy += 1;
  if (stick.active) { dx = stick.dx; dy = stick.dy; tapTarget = null; }
  const me = state?.players.find((p) => p.id === myId);
  if (dx === 0 && dy === 0 && tapTarget && me) {
    const tx = tapTarget.x - me.x;
    const ty = tapTarget.y - me.y;
    const d = Math.hypot(tx, ty);
    if (d < 10) tapTarget = null;
    else { dx = tx / d; dy = ty / d; }
  }
  dx = Math.round(dx * 100) / 100;
  dy = Math.round(dy * 100) / 100;
  if (dx !== lastSent.dx || dy !== lastSent.dy) {
    lastSent = { dx, dy };
    send({ t: "input", dx, dy });
  }
}

// ---------- drawing ----------

function resize(): void {
  dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  dark.width = canvas.width;
  dark.height = canvas.height;
}
window.addEventListener("resize", resize);
resize();

function frame(time: number): void {
  pollInput();
  draw(time / 1000);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

function draw(t: number): void {
  const W = innerWidth;
  const H = innerHeight;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#1d2b1a";
  ctx.fillRect(0, 0, W, H);

  const me = state?.players.find((p) => p.id === myId);
  const viewer = spectating(me);
  lastViewer = viewer;
  const goal = viewer ? lerpPos(viewer) : { x: WORLD_W / 2, y: WORLD_H / 2 };
  // the camera glides when it switches to someone else (spectating), and sticks to you otherwise
  if (viewer && viewer !== me) { camGoal.x += (goal.x - camGoal.x) * 0.12; camGoal.y += (goal.y - camGoal.y) * 0.12; }
  else { camGoal.x = goal.x; camGoal.y = goal.y; }
  const target = camGoal;
  cam.scale = clamp(Math.min(W, H) / 560, 0.62, 1.5);
  const halfW = W / 2 / cam.scale;
  const halfH = H / 2 / cam.scale;
  cam.x = WORLD_W > halfW * 2 ? clamp(target.x, halfW, WORLD_W - halfW) : WORLD_W / 2;
  cam.y = WORLD_H > halfH * 2 ? clamp(target.y, halfH, WORLD_H - halfH) : WORLD_H / 2;

  // a catch nearby shakes the camera for a moment
  const sk = (performance.now() - shake.t0) / 400;
  if (sk < 1) {
    const p = shake.power * (1 - sk);
    cam.x += Math.sin(sk * 60) * p / cam.scale;
    cam.y += Math.cos(sk * 47) * p * 0.6 / cam.scale;
  }

  ctx.save();
  ctx.translate(W / 2, H / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  drawWorld(t);
  ctx.restore();

  drawSky(viewer, t, W, H);
  const fk = (performance.now() - flash.t0) / 220;
  if (fk < 1) {
    ctx.fillStyle = `rgba(${flash.color}, ${0.45 * (1 - fk)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (state && me) drawLabels(me);
}

/** Phase timing smoothed on our own clock, so fades move every frame (the server sends whole seconds). */
let phaseClock = { phase: "", start: 0 };
function phaseElapsed(): number {
  if (!state) return 0;
  const now = performance.now();
  if (phaseClock.phase !== state.phase) phaseClock = { phase: state.phase, start: now - (state.phaseLen - state.timeLeft) * 1000 };
  return (now - phaseClock.start) / 1000;
}

const smoothstep = (x: number) => { const k = clamp(x, 0, 1); return k * k * (3 - 2 * k); };

/** Dusk and dawn colour fades, night darkness, fireflies and rain. */
// ---------- spectating: a caught raider follows other players until dawn ----------

let specId = "";
let lastViewer: PlayerView | undefined;
const camGoal = { x: WORLD_W / 2, y: WORLD_H / 2 };
function specCandidates(): PlayerView[] {
  return (state?.players ?? []).filter((p) => p.id !== myId && !p.caught && !p.away && p.role !== "none");
}
/** Who the camera follows: you, or (when you are a caught raider at night) another player. */
function spectating(me: PlayerView | undefined): PlayerView | undefined {
  const on = !!me && !!state && state.phase === "night" && me.caught;
  $("spectate").hidden = !on;
  if (!on) { specId = ""; return me; }
  const list = specCandidates();
  let target = list.find((p) => p.id === specId);
  if (!target) {
    // start with a fellow raider if there is one
    target = list.find((p) => p.role === me!.role) ?? list[0];
    specId = target?.id ?? "";
  }
  if (!target) return me;
  const who = target.role === "raider" ? "raider" : target.role === "ghost" ? "ghost" : "farmer";
  const label = `👁 Watching ${target.name} (${who})`;
  const el = $("spectate").querySelector("span")!;
  if (el.textContent !== label) el.textContent = label;
  return target;
}
function nextSpectate(dir: number): void {
  const list = specCandidates();
  if (!list.length) return;
  const i = list.findIndex((p) => p.id === specId);
  specId = list[(i + dir + list.length) % list.length].id;
}

function drawSky(me: PlayerView | undefined, t: number, W: number, H: number): void {
  if (!state) return;
  const el = phaseElapsed();
  const left = Math.max(0, state.phaseLen - el);
  if (state.phase === "day") {
    // dusk: the last 25 seconds (or fifth of the day) turn orange, then blue
    const dusk = smoothstep(1 - left / Math.min(25, state.phaseLen * 0.2));
    if (dusk > 0) {
      ctx.fillStyle = `rgba(255, 120, 50, ${0.22 * dusk})`;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = `rgba(10, 14, 50, ${0.45 * dusk * dusk})`;
      ctx.fillRect(0, 0, W, H);
    }
  } else if (state.phase === "night" && me) {
    // darkness deepens over the first seconds and lifts a little before dawn
    const a = 0.5 + 0.38 * smoothstep(el / 5) - 0.18 * smoothstep(1 - left / 6);
    drawDarkness(me, t, a);
    drawFireflies(t);
  } else if (state.phase === "dawn") {
    const k = smoothstep(el / Math.max(1, state.phaseLen));
    ctx.fillStyle = `rgba(10, 14, 50, ${0.6 * (1 - k) * (1 - k)})`;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = `rgba(255, 150, 90, ${0.28 * (1 - k * 0.6)})`;
    ctx.fillRect(0, 0, W, H);
  }
  if (state.weather === "rain") drawRain(t, W, H);
}

/** Fireflies drift over the fields at night, drawn above the darkness. */
function drawFireflies(t: number): void {
  ctx.save();
  ctx.translate(innerWidth / 2, innerHeight / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  ctx.globalCompositeOperation = "lighter";
  for (let i = 0; i < 46; i++) {
    const bx = ((i * 7919) % (WORLD_W - FOREST_W)) + FOREST_W;
    const by = (i * 104729) % WORLD_H;
    const x = bx + Math.sin(t * 0.4 + i) * 40 + Math.sin(t * 1.3 + i * 2) * 8;
    const y = by + Math.cos(t * 0.3 + i * 1.7) * 30;
    const blink = Math.max(0, Math.sin(t * 2 + i * 1.3));
    if (blink < 0.05) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, 9);
    g.addColorStop(0, `rgba(220, 255, 120, ${0.8 * blink})`);
    g.addColorStop(1, "rgba(220, 255, 120, 0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - 9, y - 9, 18, 18);
    ctx.fillStyle = `rgba(255, 255, 200, ${blink})`;
    ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2);
  }
  ctx.restore();
}

/** Rain: a grey veil and falling streaks in screen space. */
function drawRain(t: number, W: number, H: number): void {
  ctx.fillStyle = "rgba(60, 80, 110, 0.16)";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "rgba(200, 220, 255, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  const n = Math.round((W * H) / 9000);
  for (let i = 0; i < n; i++) {
    const sx = (i * 7919) % W;
    const speed = 500 + ((i * 31) % 200);
    const y = ((i * 104729) % H + t * speed) % (H + 40) - 20;
    const x = (sx - t * 60 + W * 4) % W;
    ctx.moveTo(x, y);
    ctx.lineTo(x - 4, y + 14);
  }
  ctx.stroke();
  // splashes: little rings that appear on the ground and spread
  ctx.strokeStyle = "rgba(210, 230, 255, 0.5)";
  ctx.lineWidth = 1;
  const slots = Math.round((W * H) / 14000);
  for (let i = 0; i < slots; i++) {
    const life = 0.35;
    const phase = (t + i * 0.137) / life;
    const gen = Math.floor(phase);
    const k = phase - gen;
    const x = ((i * 7919 + gen * 104729) % 10007) / 10007 * W;
    const y = ((i * 6007 + gen * 7727) % 10009) / 10009 * H;
    ctx.globalAlpha = 1 - k;
    ctx.beginPath();
    ctx.ellipse(x, y, 2 + k * 6, 1 + k * 2.2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function lerpPos(p: { id: string; x: number; y: number }): { x: number; y: number } {
  const s = smooth.get(p.id);
  if (!s) {
    const n = { x: p.x, y: p.y };
    smooth.set(p.id, n);
    return n;
  }
  s.x += (p.x - s.x) * 0.25;
  s.y += (p.y - s.y) * 0.25;
  if (Math.hypot(p.x - s.x, p.y - s.y) > 200) { s.x = p.x; s.y = p.y; }
  return s;
}

/** Grass, the path, the square and the decorations never change: drawn once (see world.ts). */
let background: HTMLCanvasElement | null = null;

function drawWorld(t: number): void {
  background ??= buildBackground();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(background, 0, 0);
  if (!state) return;

  // plots
  const owners = new Map<number, PlayerView>();
  for (const p of state.players) if (p.plot >= 0) owners.set(p.plot, p);
  for (let i = 0; i < 8; i++) {
    const r = plotRect(i);
    const owner = owners.get(i);
    // a soft shadow, a plank frame, then the raised soil rows
    ctx.globalAlpha = owner ? 1 : 0.5;
    ctx.fillStyle = "rgba(0,0,0,0.22)";
    ctx.fillRect(r.x - 4, r.y + r.h + 6, r.w + 14, 6);
    ctx.fillRect(r.x + r.w + 6, r.y + 2, 6, r.h + 6);
    ctx.fillStyle = "#3a2414";
    ctx.fillRect(r.x - 8, r.y - 8, r.w + 16, r.h + 16);
    const plank = plankSprite();
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x - 8, r.y - 8, r.w + 16, r.h + 16); ctx.clip();
    for (let x = r.x - 8; x < r.x + r.w + 8; x += 16) {
      ctx.drawImage(plank, x, r.y - 8, 16, 8);
      ctx.drawImage(plank, x, r.y + r.h, 16, 8);
    }
    for (let y = r.y - 8; y < r.y + r.h + 8; y += 16) {
      ctx.save(); ctx.translate(r.x - 8, y); ctx.rotate(Math.PI / 2); ctx.drawImage(plank, 0, -8, 16, 8); ctx.restore();
      ctx.save(); ctx.translate(r.x + r.w + 8, y); ctx.rotate(Math.PI / 2); ctx.drawImage(plank, 0, 0, 16, 8); ctx.restore();
    }
    ctx.restore();
    for (let cx = 0; cx < PLOT_COLS; cx++) {
      for (let cy = 0; cy < PLOT_ROWS; cy++) ctx.drawImage(soilTile(!!owner), r.x + cx * TILE, r.y + cy * TILE, TILE, TILE);
    }
    ctx.globalAlpha = 1;
    if (owner?.fence) drawFence(owner.fence, r);
    if (owner) {
      // beginners are shielded from veteran raiders
      const shield = owner.level < SHIELD_LEVEL ? "🛡 " : "";
      const sign = `${shield}${owner.name.slice(0, 14)} · Lv ${owner.level}`;
      ctx.font = "bold 12px system-ui";
      const sw = Math.max(100, ctx.measureText(sign).width + 14);
      ctx.fillStyle = owner.color;
      roundRect(r.x + r.w / 2 - sw / 2, r.y - 26, sw, 18, 5);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(sign, r.x + r.w / 2, r.y - 13);
    }
  }

  // animal pens: straw floor, a trough, a wooden fence
  for (const r of PENS) drawPen(r);

  // crops
  for (const [plot, tile, type, progress, mut] of state.crops) {
    const c = tileCenter(plot, tile);
    const crop = CROPS[type];
    const ripe = progress >= 100;
    if (progress < 0) {
      // withered by the ghost: a pale dead stalk on a sickly green smudge
      ctx.fillStyle = "rgba(120, 255, 140, 0.18)";
      ctx.beginPath(); ctx.ellipse(c.x, c.y + 8, 14, 6, 0, 0, Math.PI * 2); ctx.fill();
      blit(ctx, witheredSprite(), c.x, c.y - 2, 3);
      continue;
    }
    const pop = cropPop(plot, tile, growthStage(progress));
    if (!ripe) {
      blitPop(sproutSprite(progress), c.x, c.y - 2, 3, pop);
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(c.x - 14, c.y + 14, 28, 4);
      ctx.fillStyle = "#9be07a";
      ctx.fillRect(c.x - 14, c.y + 14, 28 * (progress / 100), 4);
    } else {
      if (mut === 2) {
        // glowing: a soft green halo
        const g = ctx.createRadialGradient(c.x, c.y, 4, c.x, c.y, 22);
        g.addColorStop(0, `rgba(166, 255, 92, ${0.55 + 0.25 * Math.sin(t * 4)})`);
        g.addColorStop(1, "rgba(166, 255, 92, 0)");
        ctx.fillStyle = g;
        circle(c.x, c.y, 22);
      }
      blitPop(ripeSprite(crop.id, mut ? MUTATIONS[mut].color : crop.color), c.x, c.y, 3, pop);
      if (mut === 1) {
        // frozen: pixel ice glints
        ctx.fillStyle = "#ffffff";
        for (const [dx, dy] of [[-9, -6], [6, 3], [-3, 9]]) { ctx.fillRect(c.x + dx, c.y + dy, 3, 3); }
      } else if (mut === 3) {
        // golden: twinkling sparkles
        ctx.fillStyle = `rgba(255, 255, 255, ${0.5 + 0.5 * Math.sin(t * 6)})`;
        for (const [dx, dy] of [[-13, -10], [11, -4], [-6, 12]]) {
          ctx.fillRect(c.x + dx - 1, c.y + dy - 4, 3, 9);
          ctx.fillRect(c.x + dx - 4, c.y + dy - 1, 9, 3);
        }
      }
    }
  }

  // stations
  station(MARKET.x, MARKET.y, "#d9534f", "MARKET", "sell crops");
  station(SHOP.x, SHOP.y, "#4f7bd9", "SHOP", "seeds & gear");

  // traps, chimes and guard dogs
  for (const g of state.gear) drawGear(g, t);

  // props
  for (const pr of state.props) drawProp(pr.x, pr.y, pr.kind, 0, null);

  // sleepwalking villagers
  state.villagers.forEach(([x, y, face, moving], i) => {
    const pos = lerpPos({ id: `v${i}`, x, y });
    drawVillager(pos.x, pos.y, face / 100, moving === 1, t + i * 0.7, null);
  });

  // farm animals
  state.animals.forEach(([x, y, face, moving, kind], i) => {
    const pos = lerpPos({ id: `a${i}`, x, y });
    drawAnimal(pos.x, pos.y, ANIMAL_KINDS[kind], face / 100, moving === 1, t + i * 0.37, null);
  });

  // players, back to front
  const me = state.players.find((p) => p.id === myId);
  drawDust();
  for (const p of [...state.players].sort((a, b) => a.y - b.y)) drawPlayer(p, me, t);
  drawParticles();
}

// ---------- juice: floating numbers, particle bursts, screen shake ----------

const floats: { x: number; y: number; text: string; color: string; t0: number }[] = [];
const particles: { x: number; y: number; vx: number; vy: number; color: string; t0: number; life: number; size: number }[] = [];
let shake = { t0: 0, power: 0 };
let flash = { t0: 0, color: "255,255,255" };

function burst(kind: string, x: number, y: number): void {
  const now = performance.now();
  const spray = (n: number, colors: string[], speed: number, life: number, size = 3, up = 60) => {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - up, color: colors[i % colors.length], t0: now, life: life * (0.7 + Math.random() * 0.6), size });
    }
  };
  if (kind === "harvest") spray(14, ["#8fd46a", "#4fa83a", "#ffe066", "#ffffff"], 110, 650);
  else if (kind === "plant") spray(8, ["#7a5232", "#5c3b21", "#8d633d"], 70, 420, 3, 40);
  else if (kind === "sell" || kind === "buy") spray(10, ["#ffd76a", "#f4b400", "#fff3b0"], 100, 600);
  else if (kind === "steal") spray(8, ["#c9a46a", "#ffd76a"], 80, 500);
  else if (kind === "level") spray(24, ["#8ef08e", "#ffd76a", "#9ec5ff", "#ffffff"], 160, 900, 4, 90);
  else if (kind === "catch") {
    spray(22, ["#ff5a4d", "#ffd76a", "#ffffff"], 170, 700, 4, 30);
    const me = state?.players.find((p) => p.id === myId);
    const d = me ? Math.hypot(me.x - x, me.y - y) : 0;
    if (d < 500) { shake = { t0: now, power: 9 * (1 - d / 500) + 2 }; flash = { t0: now, color: "255,255,255" }; }
  }
  if (particles.length > 300) particles.splice(0, particles.length - 300);
}

function drawParticles(): void {
  const now = performance.now();
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    const k = (now - p.t0) / p.life;
    if (k >= 1) { particles.splice(i, 1); continue; }
    const s = (now - p.t0) / 1000;
    const x = p.x + p.vx * s, y = p.y + p.vy * s + 260 * s * s;
    ctx.globalAlpha = 1 - k * k;
    ctx.fillStyle = p.color;
    ctx.fillRect(Math.round(x - p.size / 2), Math.round(y - p.size / 2), p.size, p.size);
  }
  ctx.globalAlpha = 1;
}

/** Floating +coins / +XP text, drawn above the darkness. */
function drawFloats(): void {
  const now = performance.now();
  ctx.textAlign = "center";
  ctx.font = "bold 15px system-ui";
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    const k = (now - f.t0) / 1100;
    if (k >= 1) { floats.splice(i, 1); continue; }
    if (k < 0) continue;
    const y = f.y - 34 * (1 - (1 - k) * (1 - k));
    ctx.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(20, 16, 10, 0.85)";
    ctx.strokeText(f.text, f.x, y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, y);
  }
  ctx.globalAlpha = 1;
}

/** Tool swings (after planting, harvesting or stealing) and dust puffs behind runners. */
const swings = new Map<string, { at: number; tool: "hoe" | "sickle" | "sack" }>();
const dust: { x: number; y: number; t0: number }[] = [];
function drawDust(): void {
  const now = performance.now();
  while (dust.length && now - dust[0].t0 > 450) dust.shift();
  if (dust.length > 60) dust.splice(0, dust.length - 60);
  for (const d of dust) {
    const k = (now - d.t0) / 450;
    ctx.fillStyle = `rgba(225, 210, 170, ${0.5 * (1 - k)})`;
    const r = 2 + k * 4;
    ctx.fillRect(Math.round(d.x - r), Math.round(d.y - k * 6 - r / 2), Math.round(r * 2), Math.round(r));
  }
}

/** When a crop reaches a new growth stage it pops: a quick squash-and-stretch bounce. */
const cropStages = new Map<string, { stage: number; at: number }>();
function cropPop(plot: number, tile: number, stage: number): number {
  const key = `${plot}:${tile}`;
  const now = performance.now();
  const s = cropStages.get(key);
  if (!s) { cropStages.set(key, { stage, at: stage === 0 ? now : 0 }); return stage === 0 ? 1 : 0; }
  if (s.stage !== stage) { s.stage = stage; s.at = now; }
  const k = (now - s.at) / 350;
  return k < 1 ? 1 - k : 0;
}
function blitPop(img: HTMLCanvasElement, x: number, y: number, scale: number, pop: number): void {
  if (pop <= 0) { blit(ctx, img, x, y, scale); return; }
  const b = Math.sin(pop * Math.PI) * 0.35;
  const w = img.width * scale * (1 - b * 0.5), h = img.height * scale * (1 + b);
  const bottom = y + (img.height * scale) / 2;
  ctx.drawImage(img, Math.round(x - w / 2), Math.round(bottom - h), w, h);
}

/** A cosmetic fence around a plot: rails along the top and bottom, posts down the sides. */
function drawFence(id: string, r: { x: number; y: number; w: number; h: number }): void {
  const rail = fenceSprite(id, "rail");
  const post = fenceSprite(id, "post");
  if (!rail || !post) return;
  const x0 = r.x - 14;
  const x1 = r.x + r.w + 14;
  for (const y of [r.y - 24, r.y + r.h + 6]) {
    for (let x = x0; x < x1; x += 8) ctx.drawImage(rail, x, y, 8, 16);
    for (let x = x0; x <= x1 - 8; x += 32) ctx.drawImage(post, x, y, 8, 16);
    ctx.drawImage(post, x1 - 8, y, 8, 16);
  }
  for (const x of [x0, x1 - 8]) {
    for (let y = r.y - 12; y < r.y + r.h + 6; y += 12) ctx.drawImage(post, x, y, 8, 16);
  }
}

function station(x: number, y: number, color: string, title: string, sub: string): void {
  blit(ctx, stallSprite(color), x, y - 6, 3);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.font = "bold 13px ui-monospace, monospace";
  ctx.fillText(title, x, y + 25);
  ctx.font = "bold 11px ui-monospace, monospace";
  ctx.fillStyle = "rgba(0,0,0,0.5)";
  const w = ctx.measureText(sub).width + 10;
  ctx.fillRect(x - w / 2, y + 36, w, 15);
  ctx.fillStyle = "#fff";
  ctx.fillText(sub, x, y + 47);
}

function drawGear(g: GearView, t: number): void {
  const { x, y } = g;
  if (g.k === "trap") {
    ctx.globalAlpha = g.sprung ? 1 : 0.85;
    ctx.strokeStyle = "#8d949e";
    ctx.lineWidth = 3;
    ctx.beginPath();
    if (g.sprung) {
      ctx.moveTo(x - 12, y); ctx.lineTo(x + 12, y);
    } else {
      ctx.arc(x, y, TRAP_RADIUS - 8, 0, Math.PI * 2);
    }
    ctx.stroke();
    ctx.fillStyle = "#c9cfd6";
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const r = TRAP_RADIUS - 8;
      if (g.sprung) {
        const tx = x - 11 + i * 3;
        ctx.beginPath(); ctx.moveTo(tx, y); ctx.lineTo(tx + 1.5, y - 4); ctx.lineTo(tx + 3, y); ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        ctx.lineTo(x + Math.cos(a + 0.2) * (r - 6), y + Math.sin(a + 0.2) * (r - 6));
        ctx.lineTo(x + Math.cos(a + 0.4) * r, y + Math.sin(a + 0.4) * r);
        ctx.fill();
      }
    }
    ctx.fillStyle = "#6d737c";
    circle(x, y, 3);
    ctx.globalAlpha = 1;
  } else if (g.k === "chime") {
    ctx.fillStyle = "#6b4a2b";
    ctx.fillRect(x - 2, y - 26, 4, 30);
    ctx.fillRect(x - 2, y - 26, 14, 3);
    const sway = Math.sin(t * 2 + x) * 2;
    ctx.strokeStyle = "#cfd8e6";
    ctx.lineWidth = 1;
    ctx.fillStyle = "#d9b84a";
    for (let i = 0; i < 3; i++) {
      const bx = x + 4 + i * 4 + sway;
      ctx.beginPath(); ctx.moveTo(x + 4 + i * 4, y - 23); ctx.lineTo(bx, y - 14 + i * 2); ctx.stroke();
      ctx.fillRect(bx - 1.5, y - 14 + i * 2, 3, 7);
    }
  } else {
    // guard dog, sitting
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.beginPath(); ctx.ellipse(x, y + 11, 12, 4, 0, 0, Math.PI * 2); ctx.fill();
    blit(ctx, dogSprite(Math.floor(t * 4)), x, y, 2);
  }
}

/** Ripples from barks, chimes and traps: drawn above the darkness so they show at night. */
function drawRipples(now: number): void {
  for (let i = ripples.length - 1; i >= 0; i--) {
    const r = ripples[i];
    const age = now - r.t0;
    if (age > 1.4) { ripples.splice(i, 1); continue; }
    const color = r.kind === "bark" ? "255, 170, 60" : r.kind === "chime" ? "140, 200, 255" : r.kind === "wither" ? "120, 255, 140"
      : r.kind === "exorcise" ? "255, 255, 255" : "255, 80, 80";
    for (let k = 0; k < 3; k++) {
      const a = age - k * 0.18;
      if (a < 0) continue;
      ctx.strokeStyle = `rgba(${color}, ${Math.max(0, 1 - a / 1.2)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(r.x, r.y, 12 + a * 90, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = Math.max(0, 1 - age / 1.4);
    ctx.fillStyle = `rgb(${color})`;
    ctx.font = "bold 16px system-ui";
    ctx.textAlign = "center";
    const word: Record<string, string> = { bark: "WOOF!", chime: "ding!", trap: "SNAP!", wither: "wooOOooo", exorcise: "BEGONE!" };
    ctx.fillText(word[r.kind] ?? "", r.x, r.y - 30 - age * 20);
    ctx.globalAlpha = 1;
  }
}

/** A sleepwalker in a nightgown and nightcap, arms stretched out ahead. */
/** A sleepwalker in a nightgown and nightcap, arms stretched out ahead. */
function drawVillager(x: number, y: number, face: number, moving: boolean, t: number, outline: string | null): void {
  const bob = moving ? Math.round(Math.sin(t * 7)) : 0;
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.ellipse(x, y + 13, 11, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  blit(ctx, villagerSprite(moving ? Math.floor(t * 4) : 0), x, y - 3 + bob, 2, Math.cos(face) < 0);
  // snoring z
  const zt = (t * 0.6) % 1;
  ctx.globalAlpha = 1 - zt;
  ctx.fillStyle = "#e8ecff";
  ctx.font = "bold 10px ui-monospace, monospace";
  ctx.textAlign = "center";
  ctx.fillText("z", x + 12 + zt * 6, y - 26 - zt * 12);
  ctx.globalAlpha = 1;
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y - 2, 22, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawPen(r: { x: number; y: number; w: number; h: number }): void {
  ctx.fillStyle = "rgba(196, 160, 82, 0.55)";
  ctx.fillRect(r.x, r.y, r.w, r.h);
  // straw specks
  ctx.fillStyle = "rgba(240, 214, 130, 0.7)";
  for (let i = 0; i < 40; i++) {
    const sx = r.x + 8 + ((i * 53) % (r.w - 16));
    const sy = r.y + 8 + ((i * 37) % (r.h - 16));
    ctx.fillRect(sx, sy, 6, 2);
  }
  // trough
  ctx.fillStyle = "#6b4a2b";
  ctx.fillRect(r.x + r.w - 58, r.y + 12, 44, 14);
  ctx.fillStyle = "#4a8fc9";
  ctx.fillRect(r.x + r.w - 55, r.y + 15, 38, 7);
  // fence: posts and two rails, with a gap (the gate) in the bottom side
  ctx.fillStyle = "#8a5a2e";
  const gate = r.x + r.w / 2;
  for (const y of [r.y, r.y + r.h]) {
    for (const yy of [y - 8, y - 2]) {
      if (y === r.y) ctx.fillRect(r.x, yy, r.w, 3);
      else { ctx.fillRect(r.x, yy, gate - 22 - r.x, 3); ctx.fillRect(gate + 22, yy, r.x + r.w - gate - 22, 3); }
    }
  }
  for (const x of [r.x, r.x + r.w - 3]) { ctx.fillRect(x, r.y - 8, 3, r.h + 8); }
  ctx.fillStyle = "#5e3c1c";
  for (let x = r.x; x <= r.x + r.w; x += 28) {
    if (Math.abs(x - gate) < 20) continue;
    ctx.fillRect(x - 2, r.y - 12, 5, 14);
    ctx.fillRect(x - 2, r.y + r.h - 12, 5, 14);
  }
}

/** A farm animal (or a raider dressed as one), waddling when it moves. */
function drawAnimal(x: number, y: number, kind: string, face: number, moving: boolean, t: number, outline: string | null): void {
  const bob = moving ? Math.round(Math.sin(t * 10)) : 0;
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  ctx.ellipse(x, y + 10, kind === "chicken" ? 9 : 14, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  blit(ctx, animalSprite(kind, moving ? Math.floor(t * 6) : 0), x, y - 2 + bob, 2, Math.cos(face) < -0.05);
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawProp(x: number, y: number, kind: DisguiseKind, wobble: number, outline: string | null): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(wobble);
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  ctx.beginPath();
  ctx.ellipse(0, 12, 15, 4, 0, 0, Math.PI * 2);
  ctx.fill();
  blit(ctx, propSprite(kind), 0, 0, 2);
  if (outline) {
    ctx.strokeStyle = outline;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, 22, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPlayer(p: PlayerView, me: PlayerView | undefined, t: number): void {
  const pos = lerpPos(p);
  const isMe = p.id === myId;
  const ally = me?.role === "raider" && p.role === "raider";
  if (p.disguise && !p.caught) {
    const wobble = p.moving ? Math.sin(t * 18) * 0.18 : 0;
    let outline: string | null = null;
    if (isMe || ally) outline = "rgba(255,255,255,0.7)";
    else if (me?.role === "farmer" && inLantern(me, p)) outline = "#ff4d4d";
    if (p.disguise === "villager") drawVillager(pos.x, pos.y, p.face, p.moving, t, outline);
    else if (isAnimal(p.disguise)) drawAnimal(pos.x, pos.y, p.disguise, p.face, p.moving, t, outline);
    else drawProp(pos.x, pos.y, p.disguise, wobble, outline);
    return;
  }
  // body: a pixel-art farmer (drawn at 3x), walking when moving, breathing when still, swinging a tool after acting
  ctx.globalAlpha = p.caught ? 0.4 : 1;
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.beginPath();
  ctx.ellipse(pos.x, pos.y + 13, 13, 5, 0, 0, Math.PI * 2);
  ctx.fill();
  if (isMe) {
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + 13, 16, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  const look = p.role === "farmer" || p.role === "ghost" ? "farmer" : p.role === "raider" ? "raider" : "none";
  const sw = swings.get(p.id);
  const swingK = sw ? (performance.now() - sw.at) / 380 : 1;
  const walking = p.moving && !p.stuck && !p.caught;
  const frame = swingK < 1 ? 4 : walking ? Math.floor(t * 9) : 0;
  const shirt = COSMETICS.find((c) => c.id === p.outfit)?.color ?? p.color;
  const left = Math.cos(p.face) < -0.05;
  const dir = left ? -1 : 1;
  const breathe = walking || swingK < 1 ? 0 : Math.sin(t * 2.6 + p.id.length) > 0.6 ? -1 : 0;
  const img = playerSprite(shirt, look, frame, p.hat);
  blit(ctx, img, pos.x, pos.y + 13 - (img.height * 3) / 2 + breathe, 3, left);
  if (walking && Math.random() < 0.2) dust.push({ x: pos.x - dir * 8, y: pos.y + 12, t0: performance.now() });
  // the hand: a swinging tool, or a lantern for farmers at night
  const hx = pos.x + dir * 15, hy = pos.y - 2;
  if (swingK < 1 && sw) {
    ctx.save();
    ctx.translate(hx, hy);
    ctx.scale(dir, 1);
    ctx.rotate(-1.1 + swingK * 1.9);
    blit(ctx, toolSprite(sw.tool), 4, -8, 2.5);
    ctx.restore();
  } else if (state?.phase === "night" && (p.role === "farmer" || p.role === "ghost") && !p.caught) {
    blit(ctx, toolSprite("lantern"), hx, hy + 2 + Math.sin(t * 5) * (walking ? 1.5 : 0.4), 2.5);
  }
  if (p.carrying > 0) {
    // a loot sack per stolen crop
    for (let i = 0; i < p.carrying; i++) {
      const lx = pos.x - 9 + i * 9;
      ctx.fillStyle = "#3a2414";
      ctx.fillRect(lx - 4, pos.y - 44, 8, 7);
      ctx.fillStyle = "#ffd76a";
      ctx.fillRect(lx - 3, pos.y - 43, 6, 5);
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Night lighting. The world is first tinted moonlit blue, then a light map is laid over it: a dark
 * layer with soft holes cut where light falls (lantern beams, your own glow, ripe crops, windows,
 * lamps), and finally warm colour is added inside those lights.
 */
function drawDarkness(me: PlayerView, t: number, alpha = 0.88): void {
  if (!state) return;
  const W = dark.width;
  const H = dark.height;
  const k = cam.scale * dpr;
  const toS = (x: number, y: number) => ({ x: (x - cam.x) * k + W / 2, y: (y - cam.y) * k + H / 2 });
  const lights: { x: number; y: number; r: number; a: number; warm: string }[] = [];
  const cones: { x: number; y: number; face: number; a: number }[] = [];

  const mePos = smooth.get(me.id) ?? me;
  lights.push({ x: mePos.x, y: mePos.y, r: me.role === "raider" ? 110 : 80, a: 0.95, warm: "" });
  for (const p of state.players) {
    const pos = smooth.get(p.id) ?? p;
    if ((p.role === "farmer" || p.role === "ghost") && !p.caught) {
      const hand = { x: pos.x + (Math.cos(p.face) < -0.05 ? -15 : 15), y: pos.y };
      cones.push({ x: hand.x, y: hand.y, face: p.face, a: p.id === myId ? 1 : 0.6 });
      lights.push({ x: hand.x, y: hand.y, r: 46, a: 0.7, warm: "255, 196, 110" });
    }
    if (p.carrying > 0 && !p.caught) lights.push({ x: pos.x, y: pos.y, r: 34, a: 0.8, warm: "255, 215, 106" });
  }
  // ripe crops glow, which is why raiders want them; golden and glowing ones shine far
  for (const [plot, tile, , progress, mut] of state.crops) {
    if (progress < 100) continue;
    const c = tileCenter(plot, tile);
    const big = mut >= 2;
    lights.push({
      x: c.x, y: c.y, r: big ? 38 + Math.sin(t * 4) * 4 : mut === 1 ? 26 : 18, a: big ? 0.9 : mut === 1 ? 0.7 : 0.5,
      warm: mut === 2 ? "166, 255, 92" : mut === 1 ? "170, 220, 255" : "255, 200, 90",
    });
  }
  for (const l of NIGHT_LIGHTS) lights.push({ x: l.x, y: l.y, r: l.r * (1 + Math.sin(t * 7 + l.x) * 0.03), a: 0.75, warm: "255, 190, 100" });
  lights.push({ x: MARKET.x, y: MARKET.y - 30, r: 60, a: 0.6, warm: "255, 170, 90" }, { x: SHOP.x, y: SHOP.y - 30, r: 60, a: 0.6, warm: "255, 170, 90" });

  // lantern beams: layered wedges, a little wider and fainter each layer, for a soft edge
  const beam = (c: (typeof cones)[number], target: CanvasRenderingContext2D, color: (a: number) => string) => {
    const s = toS(c.x, c.y);
    const R = LANTERN_RANGE * k;
    for (const [spread, a] of [[1.32, 0.1], [1.18, 0.15], [1.05, 0.2], [0.92, 0.22], [0.78, 0.18], [0.6, 0.15]] as const) {
      const r = R * (1 + (spread - 1) * 0.25);
      const g = target.createRadialGradient(s.x, s.y, 0, s.x, s.y, r);
      g.addColorStop(0, color(a * c.a));
      g.addColorStop(0.7, color(a * c.a * 0.85));
      g.addColorStop(1, color(0));
      target.fillStyle = g;
      target.beginPath();
      target.moveTo(s.x, s.y);
      target.arc(s.x, s.y, r, c.face - LANTERN_HALF_ANGLE * spread, c.face + LANTERN_HALF_ANGLE * spread);
      target.closePath();
      target.fill();
    }
  };
  // a mask over the screen in one colour, with soft holes where the light falls
  const mask = (fill: string) => {
    dctx.setTransform(1, 0, 0, 1, 0, 0);
    dctx.globalCompositeOperation = "source-over";
    dctx.clearRect(0, 0, W, H);
    dctx.fillStyle = fill;
    dctx.fillRect(0, 0, W, H);
    dctx.globalCompositeOperation = "destination-out";
    for (const l of lights) {
      const s = toS(l.x, l.y);
      const g = dctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, l.r * k);
      g.addColorStop(0, `rgba(0,0,0,${l.a})`);
      g.addColorStop(0.5, `rgba(0,0,0,${l.a * 0.7})`);
      g.addColorStop(1, "rgba(0,0,0,0)");
      dctx.fillStyle = g;
      dctx.fillRect(s.x - l.r * k, s.y - l.r * k, l.r * k * 2, l.r * k * 2);
    }
    for (const c of cones) beam(c, dctx, (a) => `rgba(0,0,0,${a * 1.5})`);
  };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 1. moonlight: a cool blue grade, lifted where light falls
  mask(`rgba(100, 122, 200, ${Math.min(1, alpha * 1.1)})`);
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(dark, 0, 0);
  ctx.globalCompositeOperation = "source-over";
  // 2. darkness, with the same soft holes
  mask(`rgba(4, 8, 30, ${alpha * 0.9})`);
  ctx.drawImage(dark, 0, 0);

  // 3. warm colour inside the lights
  ctx.globalCompositeOperation = "lighter";
  for (const l of lights) {
    if (!l.warm) continue;
    const s = toS(l.x, l.y);
    const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, l.r * k * 0.9);
    g.addColorStop(0, `rgba(${l.warm}, 0.22)`);
    g.addColorStop(1, `rgba(${l.warm}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(s.x - l.r * k, s.y - l.r * k, l.r * k * 2, l.r * k * 2);
  }
  for (const c of cones) beam(c, ctx, (a) => `rgba(255, 200, 120, ${a * 0.16})`);
  ctx.globalCompositeOperation = "source-over";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Names and context hints, drawn above the darkness. */
function drawLabels(me: PlayerView): void {
  if (!state) return;
  ctx.save();
  ctx.translate(innerWidth / 2, innerHeight / 2);
  ctx.scale(cam.scale, cam.scale);
  ctx.translate(-cam.x, -cam.y);
  ctx.textAlign = "center";
  ctx.font = "bold 12px system-ui";
  const night = state.phase === "night";
  const now = performance.now() / 1000;
  for (const p of state.players) {
    if (!p.ecto) continue;
    // Haunted Harvest: the ghost glows green in your lantern just after withering a crop
    const pos = smooth.get(p.id) ?? p;
    const g = ctx.createRadialGradient(pos.x, pos.y - 4, 4, pos.x, pos.y - 4, 34);
    g.addColorStop(0, `rgba(120, 255, 140, ${0.55 + 0.2 * Math.sin(now * 8)})`);
    g.addColorStop(1, "rgba(120, 255, 140, 0)");
    ctx.fillStyle = g;
    circle(pos.x, pos.y - 4, 34);
    ctx.fillStyle = "rgba(170, 255, 180, 0.9)";
    for (let i = 0; i < 5; i++) {
      const a = now * 1.5 + i * 1.26;
      const rise = (now * 0.8 + i * 0.2) % 1;
      ctx.fillRect(pos.x + Math.cos(a) * 14 - 2, pos.y + 8 - rise * 40, 4, 4);
    }
  }
  for (const p of state.players) {
    const pos = smooth.get(p.id) ?? p;
    const isMe = p.id === myId;
    const ally = me.role === p.role && p.role !== "none";
    if (p.disguise && !isMe && !(me.role === "raider" && p.role === "raider")) continue;
    const view = lastViewer ?? me;
    if (night && !isMe && !ally && p.id !== view.id && Math.hypot(pos.x - view.x, pos.y - view.y) > 120) continue;
    const label = p.away ? `${p.name} (reconnecting...)` : p.caught ? `${p.name} (caught)` : p.stuck ? `${p.name} (trapped!)` : p.name;
    ctx.fillStyle = "rgba(0,0,0,0.55)";
    const w = ctx.measureText(label).width + 10;
    roundRect(pos.x - w / 2, pos.y + 20, w, 16, 5);
    ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.fillText(label, pos.x, pos.y + 32);
  }
  drawRipples(performance.now() / 1000);
  drawFloats();
  const hint = contextHint(me);
  const mp = smooth.get(me.id) ?? me;
  if (hint) {
    ctx.font = "bold 13px system-ui";
    const w = ctx.measureText(hint).width + 16;
    ctx.fillStyle = "rgba(244, 211, 94, 0.95)";
    roundRect(mp.x - w / 2, mp.y - 64, w, 20, 6);
    ctx.fill();
    ctx.fillStyle = "#2a2116";
    ctx.fillText(hint, mp.x, mp.y - 49);
  }
  ctx.restore();
}

function contextHint(me: PlayerView): string {
  if (!state) return "";
  const touch = matchMedia("(hover: none)").matches;
  const act = touch ? "Act" : "E";
  if (state.phase === "day") {
    if (Math.hypot(me.x - MARKET.x, me.y - MARKET.y) < STATION_RANGE) return state.me.inv.length ? `${act}: sell basket` : "";
    if (Math.hypot(me.x - SHOP.x, me.y - SHOP.y) < STATION_RANGE) return "";
    if (me.plot >= 0) {
      for (let tIdx = 0; tIdx < PLOT_COLS * PLOT_ROWS; tIdx++) {
        const c = tileCenter(me.plot, tIdx);
        if (Math.hypot(c.x - me.x, c.y - me.y) < ACT_RANGE) {
          const crop = state.crops.find(([pl, ti]) => pl === me.plot && ti === tIdx);
          if (!crop) {
            const n = state.me.seeds[state.me.seed];
            return n > 0 ? `${act}: plant ${CROPS[state.me.seed].name} (${n} left)` : `No ${CROPS[state.me.seed].name} seeds: buy some at the shop`;
          }
          return crop[3] >= 100 ? `${act}: harvest` : "";
        }
      }
    }
    return "";
  }
  if (state.phase === "night" && !me.caught) {
    if (me.role === "raider") {
      if (me.carrying > 0 && me.x < FOREST_W + 200) return "Run into the forest!";
      if (me.carrying > 0 && state.mode === "pets" && PENS.some((r) => Math.hypot(me.x - r.x - r.w / 2, me.y - r.y - r.h / 2) < 220)) return "Into the pen!";
      const near = state.crops.some(([pl, ti, , pr]) => {
        if (pr < 100 || pl === me.plot) return false;
        const c = tileCenter(pl, ti);
        return Math.hypot(c.x - me.x, c.y - me.y) < ACT_RANGE;
      });
      if (near) return `${act}: steal`;
    }
    if (me.role === "ghost") {
      const near = state.crops.some(([pl, ti, , pr]) => {
        if (pr < 0 || pl === me.plot) return false;
        const c = tileCenter(pl, ti);
        return Math.hypot(c.x - me.x, c.y - me.y) < ACT_RANGE;
      });
      if (near) return state.me.haunt?.cd ? `Wither in ${state.me.haunt.cd} s` : `${act}: wither`;
    }
    if (me.role === "farmer") {
      const target = state.players.some((o) => o.role === "raider" && !o.caught &&
        Math.hypot(o.x - me.x, o.y - me.y) < CATCH_RANGE && (!o.disguise || inLantern(me, o)));
      if (target) return `${act}: CATCH!`;
    }
  }
  return "";
}

// ---------- small helpers ----------

function circle(x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}
function roundRect(x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}
