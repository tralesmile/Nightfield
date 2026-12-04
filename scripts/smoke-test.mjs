// End-to-end check against a running server in FAST mode:
//   FAST=1 node dist/server/index.js   then   node scripts/smoke-test.mjs
// Two simulated players plant, harvest, sell, then play one night (steal + catch).

import net from "node:net";
import { client, check, finish, log, sleep, waitFor, URL_BASE } from "./lib.mjs";
import { tileCenter, plotRect, MARKET, SHOP, FOREST_W } from "../public/js/shared/config.js";

const ROOM = "TEST" + Math.floor(Math.random() * 1000);

// the phone and desktop apps load the page from local files and read the village list cross-origin
const HTTP = URL_BASE.replace(/^ws/, "http");
const roomsRes = await fetch(`${HTTP}/api/rooms`);
check(roomsRes.headers.get("access-control-allow-origin") === "*", "the village list can be read by the app builds (CORS)");
const mf = await fetch(`${HTTP}/manifest.webmanifest`);
check(mf.ok && mf.headers.get("content-type").includes("manifest") && (await mf.json()).icons.length >= 3, "the web app manifest is served with its icons");

const a = client("Ana", ROOM);
const b = client("Boris", ROOM);
await Promise.all([a.ready, b.ready]);
await waitFor(() => a.state && b.state, 3000, "state");
log("joined room", ROOM, "plots", a.me().plot, b.me().plot);
check(a.me().plot !== b.me().plot, "players get different plots");
check(["clear", "rain"].includes(a.state.weather) && a.state.phaseLen === 75, `weather (${a.state.weather}) and phase length are sent`);

// Seed shop: 3 seeds on sale (carrots always), a starter pouch of 3 carrot seeds
check(a.state.shop.stock.length === 3 && a.state.shop.stock.includes(0), `shop stocks 3 seeds incl. carrot (${a.state.shop.stock})`);
check(a.state.me.seeds[0] === 3, "new farmers start with 3 carrot seeds");
await Promise.all([a, b].map(async (c) => {
  await c.moveTo(SHOP.x + (c === a ? -20 : 20), SHOP.y + 30, 10);
  c.send({ t: "buy", item: "seed:0", n: 1 });
  await sleep(250);
}));
check(a.state.me.seeds[0] === 4 && a.state.me.coins === 25, `bought a carrot seed for 5 coins (${a.state.me.seeds[0]} seeds, ${a.state.me.coins} coins)`);

// Day: both plant carrots on 4 tiles, then try a 5th with an empty pouch
for (const c of [a, b]) {
  const plot = c.me().plot;
  for (let t = 0; t < 5; t++) {
    const p = tileCenter(plot, t);
    await c.moveTo(p.x, p.y);
    c.send({ t: "act" });
    await sleep(150);
  }
}
check(a.state.crops.filter((x) => x[0] === a.me().plot).length === 4, "Ana planted 4 crops, the 5th needs seeds");
check(a.state.me.seeds[0] === 0, "planting used up the seed pouch");

await waitFor(() => a.state.crops.filter((x) => x[3] >= 100).length === 8, 20000, "ripe");
log("crops ripe");
// Both harvest everything and sell (in parallel to save day time)
await Promise.all([a, b].map(async (c) => {
  for (let t = 0; t < 4; t++) {
    const p = tileCenter(c.me().plot, t);
    await c.moveTo(p.x, p.y);
    c.send({ t: "act" });
    await sleep(150);
  }
}));
check(a.state.me.inv.length === 4, "Ana harvested 4 crops");
check(a.state.me.book.some((k) => k.startsWith("0:")), `harvested carrots are in the collection book (${a.state.me.book})`);
check(a.state.me.inv.every((it) => typeof it.mut === "number"), "items carry a mutation index");
await Promise.all([a, b].map(async (c) => {
  await c.moveTo(MARKET.x + (c === a ? -20 : 20), MARKET.y + 30, 10);
  const before = c.state.me.coins;
  c.send({ t: "act" });
  await sleep(300);
  check(c.state.me.coins > before, `${c.name}: selling earned coins (${before} -> ${c.state.me.coins})`);
}));

// Shop: each buys a bear trap, sets it beside their plot, and replants two carrots
const trapAt = (c) => { const r = plotRect(c.me().plot); return { x: r.x + r.w / 2, y: r.y - 30 }; };
await Promise.all([a, b].map(async (c) => {
  await c.moveTo(SHOP.x + (c === a ? -20 : 20), SHOP.y + 30, 10);
  c.send({ t: "buy", item: "seed:0", n: 2 });
  c.send({ t: "buy", item: "trap" });
  await sleep(250);
  check(c.state.me.pocket.trap === 1, `${c.name}: bought a bear trap`);
  if (c.state.me.coins < 120) {
    c.send({ t: "buy", item: "dog" });
    await sleep(200);
    check(c.state.me.owned.dog === 0, `${c.name}: cannot buy a guard dog without 120 coins`);
  }
  c.send({ t: "place", kind: "trap" });
  await sleep(200);
  check(c.state.me.pocket.trap === 1, `${c.name}: cannot place a trap away from their plot`);
  const at = trapAt(c);
  await c.moveTo(at.x, at.y, 6);
  c.send({ t: "place", kind: "trap" });
  await sleep(250);
  check(c.state.me.pocket.trap === 0 && c.state.gear.some((g) => g.k === "trap" && g.mine), `${c.name}: trap placed`);
  for (let t = 5; t < 7; t++) {
    const p = tileCenter(c.me().plot, t);
    await c.moveTo(p.x, p.y);
    c.send({ t: "act" });
    await sleep(150);
  }
}));
check(!a.state.gear.some((g) => g.k === "trap" && !g.mine), "other players' traps are hidden");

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

// raider walks into the farmer's bear trap
const tp = trapAt(farmer);
await raider.moveTo(tp.x, tp.y + 200, 10, 20000); // approach from below so the path misses the trap
await raider.moveTo(tp.x, tp.y, 6, 3000);
await sleep(200);
check(raider.me().stuck === true, "bear trap holds the raider");
check(raider.state.gear.some((g) => g.k === "trap" && g.sprung && !g.mine), "sprung trap is visible to everyone");
await sleep(3200);
check(raider.me().stuck === false, "raider is free after 3 seconds");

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

const farmerXp = farmer.state.me.xp;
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
check(farmer.state.me.xp - farmerXp === 25, `a catch earns 25 XP (${farmerXp} -> ${farmer.state.me.xp})`);

const kinds = (c) => new Set(c.fx.map((f) => f.kind));
for (const k of ["buy", "plant", "harvest", "sell"]) check(kinds(a).has(k), `sound effect sent: ${k}`);
check(kinds(raider).has("steal"), "sound effect sent: steal");
check(kinds(farmer).has("catch") && kinds(raider).has("catch"), "sound effect sent to everyone: catch");
check(kinds(raider).has("trap"), "sound effect sent: trap");
check(a.events.some((e) => e.includes("restocked")), "the seed shop restocked during the test (every 50 s in FAST mode)");

// the caught raider's connection drops mid-night: their place is kept, and they come back to it
const rid = raider.id;
const rpos = raider.me();
raider.ws.close();
await sleep(600);
const ghost = farmer.state.players.find((p) => p.id === rid);
check(ghost && ghost.away === 1, "a dropped player stays in the village, marked away");
const again = client(raider.name, ROOM, raider.token);
await again.ready;
await waitFor(() => again.state && again.me(), 3000, "state");
const back = again.me();
check(again.id === rid && back.role === "raider" && back.caught === true, "reconnecting at night keeps your place (same player, still a caught raider)");
check(Math.hypot(back.x - rpos.x, back.y - rpos.y) < 5 && !back.away, "and the same spot");
check(farmer.events.some((e) => e.includes("reconnected")), "the village is told they reconnected");

// Chat is rate limited: a burst of messages from one player is cut down to one a second.
const chats = [];
again.ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.t === "chat") chats.push(m.text); });
for (let i = 0; i < 5; i++) again.send({ t: "chat", text: "spam " + i });
await sleep(500);
check(chats.length === 1 && again.events.some((e) => e.includes("Slow down")), `chat flood is limited (${chats.length} of 5 sent)`);

// A message split into many small WebSocket fragments may not grow past the 64 KB limit.
const closedEarly = await new Promise((res) => {
  const u = new URL(URL_BASE);
  const sock = net.connect(Number(u.port || 80), u.hostname, () => {
    sock.write(`GET /ws?room=${ROOM} HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    const chunk = Buffer.alloc(60000, 0x61);
    const head = (op) => Buffer.from([op, 0x80 | 126, chunk.length >> 8, chunk.length & 255, 0, 0, 0, 0]);
    setTimeout(() => { for (let i = 0; i < 4; i++) if (!sock.destroyed) sock.write(Buffer.concat([head(i === 0 ? 0x01 : 0x00), chunk])); }, 200);
  });
  sock.on("error", () => {});
  sock.resume(); // read (and drop) what the server sends, so its close is seen
  sock.on("close", () => res(true));
  setTimeout(() => { sock.destroy(); res(false); }, 3000);
});
check(closedEarly, "an oversized fragmented message closes the connection");

finish([a, b, again]);
