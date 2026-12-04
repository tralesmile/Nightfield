// First-game tutorial: a few short steps on the first day, and a role card before the first night.
// Progress is kept in localStorage, so it only shows for new players (and Skip ends it for good).

import { MARKET, SHOP, plotRect } from "../shared/config.js";
import type { PlayerView, ServerMsg } from "../shared/types.js";

type State = Extract<ServerMsg, { t: "state" }>;

const KEY = "nf-tutorial";
interface Progress { step: number; night: boolean; done: boolean }
function load(): Progress {
  try { return { step: 0, night: false, done: false, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { return { step: 0, night: false, done: false }; }
}
function save(p: Progress): void {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* private mode */ }
}

const prog = load();
let lastCoins = -1;
let lastSeeds = -1;

const act = () => (matchMedia("(hover: none)").matches ? "tap Act" : "press E");
const near = (me: PlayerView, x: number, y: number, r: number) => Math.hypot(me.x - x, me.y - y) < r;

/** The day steps: text and a test that says when the step is done. */
const STEPS: { text: () => string; done: (s: State, me: PlayerView) => boolean }[] = [
  {
    text: () => "Welcome, farmer! Walk to your plot: the soil with your name on the sign.",
    done: (_s, me) => { const r = plotRect(me.plot); return me.x > r.x - 10 && me.x < r.x + r.w + 10 && me.y > r.y - 10 && me.y < r.y + r.h + 10; },
  },
  { text: () => `Stand on the soil and ${act()} to plant a carrot seed.`, done: (s, me) => s.crops.some((c) => c[0] === me.plot) },
  { text: () => `Crops grow by themselves. When one is ripe, ${act()} on it to harvest.`, done: (s) => s.me.inv.length > 0 || s.me.book.length > 0 },
  { text: () => `Take your basket to the MARKET on the village square and ${act()} to sell.`, done: (s) => s.me.inv.length === 0 && s.me.coins > lastCoins && lastCoins >= 0 },
  { text: () => "Buy more seeds at the SHOP next to the market. Rarer seeds sell for more.", done: (s) => s.me.seeds.reduce((a, b) => a + b, 0) > lastSeeds && lastSeeds >= 0 },
];

const NIGHT_TEXT: Record<string, string> = {
  farmer:
    "Night has come. Some players are now raiders, hiding as hay bales, barrels, pumpkins or sleepwalking villagers. " +
    "Your lantern lights the way you walk: a hidden raider caught in its beam shows a red ring. Get close and catch them!",
  raider:
    "You are a raider tonight! Press Q (or Prop) to hide as a prop, V (or Villager) to walk like a sleepwalker. " +
    "Sneak to ripe crops on other farms, steal them, then run into the forest on the left. Stay out of lantern beams!",
  ghost: "You are the ghost tonight. Wither crops on other farms, then blend in before the dawn vote.",
};

let box: HTMLElement | null = null;
let card: HTMLElement | null = null;

function ui(): void {
  if (box) return;
  box = document.createElement("div");
  box.id = "tutorial";
  box.className = "card";
  box.innerHTML = `<div class="step"></div><p></p><button class="skip">Skip tutorial</button>`;
  box.querySelector(".skip")!.addEventListener("click", () => { prog.done = true; prog.night = true; save(prog); box!.hidden = true; });
  document.getElementById("hud")!.appendChild(box);
  card = document.createElement("div");
  card.id = "nightcard";
  card.className = "card";
  card.hidden = true;
  card.innerHTML = `<h3>How to play the night</h3><p></p><button>Got it</button>`;
  card.querySelector("button")!.addEventListener("click", () => { card!.hidden = true; });
  document.getElementById("hud")!.appendChild(card);
}

/** Called with every state update. */
export function updateTutorial(s: State, myId: string): void {
  if (prog.done && prog.night) return;
  const me = s.players.find((p) => p.id === myId);
  if (!me) return;
  ui();
  if (!prog.done && s.phase === "day" && me.plot >= 0) {
    while (prog.step < STEPS.length && STEPS[prog.step].done(s, me)) { prog.step++; save(prog); }
    if (prog.step >= STEPS.length) { prog.done = true; save(prog); }
  }
  lastCoins = s.me.coins;
  lastSeeds = s.me.seeds.reduce((a, b) => a + b, 0);
  const show = !prog.done && s.phase === "day";
  box!.hidden = !show;
  if (show) {
    box!.querySelector(".step")!.textContent = `Tutorial ${prog.step + 1}/${STEPS.length}`;
    box!.querySelector("p")!.textContent = STEPS[prog.step].text();
    box!.classList.toggle("near", near(me, MARKET.x, MARKET.y, 200) || near(me, SHOP.x, SHOP.y, 200));
  }
  if (s.phase === "night" && !prog.night && (me.role === "farmer" || me.role === "raider" || me.role === "ghost")) {
    prog.night = true;
    save(prog);
    card!.querySelector("p")!.textContent = NIGHT_TEXT[me.role];
    card!.hidden = false;
    window.setTimeout(() => { if (card) card.hidden = true; }, 20000);
  }
}
