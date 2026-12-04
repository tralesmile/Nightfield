// End-to-end check against a running server in FAST mode:
//   FAST=1 node dist/server/index.js   then   node scripts/smoke-test.mjs
// Two simulated players plant, harvest, sell, then play one night (steal + catch).

import { tileCenter, MARKET, FOREST_W } from "../public/js/shared/config.js";

const URL_BASE = process.env.URL_BASE ?? "ws://localhost:3000";
const ROOM = "TEST" + Math.floor(Math.random() * 1000);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(14, 19), ...a);
let failed = false;
const check = (ok, what) => { console.log(ok ? "  PASS" : "  FAIL", what); if (!ok) failed = true; };

function client(name) {
  const c = { name, id: "", state: null, events: [] };
  c.ws = new WebSocket(`${URL_BASE}/ws?room=${ROOM}`);
  c.send = (m) => c.ws.send(JSON.stringify(m));
  c.ready = new Promise((res) => {
    c.ws.onopen = () => c.send({ t: "join", name });
    c.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === "welcome") { c.id = m.id; res(); }
      if (m.t === "state") c.state = m;
      if (m.t === "event") { c.events.push(m.text); }
    };
  });
  c.me = () => c.state?.players.find((p) => p.id === c.id);
  c.moveTo = async (x, y, tol = 8, maxMs = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      const me = c.me();
      if (me) {
        const dx = x - me.x, dy = y - me.y, d = Math.hypot(dx, dy);
        if (d < tol) { c.send({ t: "input", dx: 0, dy: 0 }); return true; }
        c.send({ t: "input", dx: dx / d, dy: dy / d });
      }
      await sleep(60);
    }
    c.send({ t: "input", dx: 0, dy: 0 });
    return false;
  };
  return c;
}

async function waitFor(fn, ms, what) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(100); }
  log("timeout waiting for", what);
  return false;
}

const a = client("Ana");
const b = client("Boris");
await Promise.all([a.ready, b.ready]);
await waitFor(() => a.state && b.state, 3000, "state");
log("joined room", ROOM, "plots", a.me().plot, b.me().plot);
check(a.me().plot !== b.me().plot, "players get different plots");

// Day: both plant carrots on 4 tiles
for (const c of [a, b]) {
  const plot = c.me().plot;
  for (let t = 0; t < 4; t++) {
    const p = tileCenter(plot, t);
    await c.moveTo(p.x, p.y);
    c.send({ t: "act" });
    await sleep(150);
  }
}
check(a.state.crops.filter((x) => x[0] === a.me().plot).length === 4, "Ana planted 4 crops");
check(a.state.me.coins === 10, `Ana paid 20 coins for seeds (has ${a.state.me.coins})`);

await waitFor(() => a.state.crops.filter((x) => x[0] === a.me().plot && x[3] >= 100).length === 4, 15000, "ripe");
log("crops ripe");
// Ana harvests 2 and sells
for (let t = 0; t < 2; t++) {
  const p = tileCenter(a.me().plot, t);
  await a.moveTo(p.x, p.y);
  a.send({ t: "act" });
  await sleep(150);
}
check(a.state.me.inv.length === 2, "Ana harvested 2 crops");
await a.moveTo(MARKET.x, MARKET.y + 30, 10);
const before = a.state.me.coins;
a.send({ t: "act" });
await sleep(300);
check(a.state.me.coins > before, `selling earned coins (${before} -> ${a.state.me.coins})`);

// Night
log("waiting for night...");
await waitFor(() => a.state.phase === "night", 100000, "night");
await sleep(300);
const roles = [a, b].map((c) => `${c.name}=${c.me().role}`).join(" ");
log("night roles:", roles, "| bots:", a.state.players.filter((p) => p.bot).length);
const raider = [a, b].find((c) => c.me().role === "raider");
const farmer = [a, b].find((c) => c.me().role === "farmer");
check(!!raider && !!farmer, "one raider and one farmer among 2 humans");
check(raider.me().x < FOREST_W, "raider starts in the forest");
check(a.state.villagers.length === 12, `12 sleepwalking villagers at night (${a.state.villagers.length})`);
const v0 = JSON.stringify(a.state.villagers);
await sleep(1200);
check(JSON.stringify(a.state.villagers) !== v0, "villagers wander");

// raider steals one ripe crop from the farmer
const victimPlot = farmer.me().plot;
const ripe = raider.state.crops.find((x) => x[0] === victimPlot && x[3] >= 100);
check(!!ripe, "farmer has a ripe crop to steal");
const ct = tileCenter(ripe[0], ripe[1]);
await raider.moveTo(ct.x, ct.y, 10, 20000);
raider.send({ t: "act" });
await sleep(300);
check(raider.me().carrying === 1, "raider is carrying a stolen crop");

// villager disguise, then switch to a prop disguise
raider.send({ t: "disguise", kind: "villager" });
await sleep(250);
check(raider.me().disguise === "villager", "raider can act like a sleepwalking villager");
raider.send({ t: "disguise", kind: "prop" });
await sleep(250);
check(raider.me().disguise !== null, `raider disguised as a ${raider.me().disguise}`);
// The farmer must light the disguised raider with the lantern before the catch works.

// farmer walks over and catches (lantern faces the raider while walking toward it)
const rp = raider.me();
await farmer.moveTo(rp.x, rp.y, 30, 15000);
// face the raider: a tiny step toward them
const fm = farmer.me();
farmer.send({ t: "input", dx: Math.sign(rp.x - fm.x) * 0.2, dy: Math.sign(rp.y - fm.y) * 0.2 });
await sleep(120);
farmer.send({ t: "input", dx: 0, dy: 0 });
farmer.send({ t: "act" });
await sleep(400);
check(raider.me().caught === true, "farmer caught the raider");
check(raider.me().carrying === 0, "caught raider dropped the crop");
check(farmer.events.some((e) => e.includes("caught")), "catch was announced");

a.ws.close();
b.ws.close();
console.log(failed ? "\nSOME CHECKS FAILED" : "\nALL CHECKS PASSED");
process.exit(failed ? 1 : 0);
