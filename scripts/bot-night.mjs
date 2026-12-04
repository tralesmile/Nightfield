// Bot game for balancing: one farmer with a full carrot plot against the bot raiders for one night.
// The farmer stands guard by the plot and chases any raider it can see. Prints what was stolen and caught.
//   FAST=1 DAY_S=25 NIGHT_S=40 START_COINS=300 node dist/server/index.js   then   node scripts/bot-night.mjs

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter, plotRect, SHOP, CATCH_RANGE, STEAL_CAP_SHARE, inLantern } from "../public/js/shared/config.js";

const ROOM = "BOTS" + Math.floor(Math.random() * 1000);
const f = client("Guard", ROOM);
await f.ready;
await waitFor(() => f.state, 3000, "state");
await f.moveTo(SHOP.x, SHOP.y + 30, 10);
for (let i = 0; i < 3; i++) { f.send({ t: "buy", item: "seed:0", n: 5 }); await sleep(120); }
await sleep(200);
const plot = f.me().plot;
for (let t = 0; t < 15; t++) {
  const p = tileCenter(plot, t);
  await f.moveTo(p.x, p.y);
  f.send({ t: "act" });
  await sleep(120);
}
const mine = () => f.state.crops.filter((c) => c[0] === plot);
check(mine().length === 15, "planted a full plot of carrots");
log("waiting for night...");
await waitFor(() => f.state.phase === "night", 60000, "night");
const ripe = mine().filter((c) => c[3] >= 100).length;
const cap = Math.max(1, Math.ceil(ripe * STEAL_CAP_SHARE));
const bots = f.state.players.filter((p) => p.bot).length;
log(`night: ${ripe} ripe crops, steal cap ${cap}, ${bots} bot raiders`);

// guard: walk toward the nearest raider in view; catch when lit and close
const r = plotRect(plot);
const home = { x: r.x + r.w / 2, y: r.y + r.h + 20 };
while (f.state.phase === "night") {
  const me = f.me();
  const raiders = f.state.players.filter((p) => p.role === "raider" && !p.caught);
  const seen = raiders
    .filter((p) => (!p.disguise || inLantern(me, p)) && Math.hypot(p.x - me.x, p.y - me.y) < 320)
    .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
  const to = seen ?? home;
  const dx = to.x - me.x;
  const dy = to.y - me.y;
  const d = Math.hypot(dx, dy);
  if (seen && d < CATCH_RANGE) f.send({ t: "act" });
  if (d > 8) f.send({ t: "input", dx: dx / d, dy: dy / d });
  else f.send({ t: "input", dx: 0, dy: -0.05 }); // face the plot
  await sleep(120);
}
await sleep(300);
const lost = ripe - mine().filter((c) => c[3] >= 100).length;
const caughtLines = f.events.filter((e) => e.startsWith("Guard caught"));
log(`result: ${lost} of ${ripe} ripe crops stolen (cap ${cap}), ${caughtLines.length} bots caught, coins ${f.state.me.coins}`);
check(lost <= cap, "raiders never take more than the steal cap");
finish([f]);
