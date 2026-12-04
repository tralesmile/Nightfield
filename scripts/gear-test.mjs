// Shop gear check: noise chime, guard dog and shop limits. Needs a server with plenty of coins:
//   FAST=1 DAY_S=15 NIGHT_S=20 BOTS=0 START_COINS=1000 node dist/server/index.js   then   node scripts/gear-test.mjs

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { plotRect, SHOP } from "../public/js/shared/config.js";

const ROOM = "GEAR" + Math.floor(Math.random() * 1000);
const a = client("Ana", ROOM);
const b = client("Boris", ROOM);
await Promise.all([a.ready, b.ready]);
await waitFor(() => a.state && b.state, 3000, "state");
check(a.state.me.coins >= 500, "test server gives plenty of coins (START_COINS)");

const chimeAt = (c) => { const r = plotRect(c.me().plot); return { x: r.x + 20, y: r.y + r.h + 45 }; };
await Promise.all([a, b].map(async (c) => {
  await c.moveTo(SHOP.x + (c === a ? -20 : 20), SHOP.y + 30, 10);
  for (const item of ["dog", "dog", "chime", "chime", "chime", "bale"]) {
    c.send({ t: "buy", item });
    await sleep(150);
  }
  await sleep(200);
  const o = c.state.me.owned;
  check(o.dog === 1, `${c.name}: one guard dog (max 1)`);
  check(o.chime === 2 && c.state.me.pocket.chime === 2, `${c.name}: two chimes in pocket (max 2)`);
  check(o.bale === 1, `${c.name}: bought a hay bale`);
  const at = chimeAt(c);
  await c.moveTo(at.x, at.y, 6);
  c.send({ t: "place", kind: "chime" });
  await sleep(250);
  check(c.state.me.pocket.chime === 1, `${c.name}: chime hung`);
}));
check(a.state.gear.filter((g) => g.k === "dog").length === 2, "everyone sees both guard dogs");
check(a.state.gear.filter((g) => g.k === "chime").length === 2, "chimes are visible to everyone");

log("waiting for night...");
await waitFor(() => a.state.phase === "night", 30000, "night");
await sleep(300);
const raider = [a, b].find((c) => c.me().role === "raider");
const farmer = [a, b].find((c) => c.me().role === "farmer");
check(!!raider && !!farmer, "one raider and one farmer");
const r = plotRect(farmer.me().plot);
await raider.moveTo(r.x + r.w / 2, r.y + r.h / 2, 10, 15000);
await sleep(300);
check(raider.fx.some((f) => f.kind === "bark"), "guard dog barked at the raider (everyone sees it)");
const at = chimeAt(farmer);
await raider.moveTo(at.x + 30, at.y, 10, 8000);
await sleep(300);
check(farmer.fx.some((f) => f.kind === "chime"), "noise chime pinged the plot owner");
check(!raider.fx.some((f) => f.kind === "chime"), "only the owner hears their chime");

finish([a, b]);
