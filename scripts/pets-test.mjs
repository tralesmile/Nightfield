// Pet Chase end-to-end check, against a server forced into that mode:
//   FAST=1 DAY_S=14 NIGHT_S=40 BOTS=0 NIGHT_MODE=pets PORT=3002 node dist/server/index.js
//   URL_BASE=ws://localhost:3002 node scripts/pets-test.mjs
// Two players: the raider starts in a pen as an animal, steals a crop, hides it in a pen,
// the farmer grabs a real animal by mistake, then catches the raider.

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter, PENS, inPen, isAnimal, ANIMAL_COUNT, ANIMALS_LOOSE, CATCH_RANGE } from "../public/js/shared/config.js";

const ROOM = "PETS" + Math.floor(Math.random() * 1000);
const a = client("Ana", ROOM);
const b = client("Bo", ROOM);
await Promise.all([a.ready, b.ready]);
await waitFor(() => a.state && b.state, 3000, "state");
check(a.state.animals.length === ANIMAL_COUNT && a.state.animals.every(([x, y]) => inPen(x, y) >= 0), "by day the farm animals stay in their pens");

// day: both plant carrots
await Promise.all([a, b].map(async (c) => {
  for (let t = 0; t < 3; t++) {
    const p = tileCenter(c.me().plot, t);
    await c.moveTo(p.x, p.y);
    c.send({ t: "act" });
    await sleep(150);
  }
}));

await waitFor(() => a.state.phase === "night", 30000, "night");
await sleep(400);
check(a.state.mode === "pets", "the night is a Pet Chase");
const raider = [a, b].find((c) => c.me().role === "raider");
const farmer = raider === a ? b : a;
check(!!raider && farmer.me().role === "farmer", "one raider, one farmer");
const r0 = raider.me();
check(inPen(r0.x, r0.y) >= 0 && isAnimal(r0.disguise), `the raider starts in a pen, disguised as a ${r0.disguise}`);
check(farmer.state.villagers.length === 0, "no sleepwalkers on a Pet Chase night");
await sleep(3500);
const loose = farmer.state.animals.filter(([x, y]) => inPen(x, y) < 0).length;
check(loose >= ANIMALS_LOOSE - 1, `some animals got out of their pens (${loose})`);

// moving as an animal is animal speed
raider.send({ t: "input", dx: 1, dy: 0 });
const x0 = raider.me().x;
await sleep(1000);
raider.send({ t: "input", dx: 0, dy: 0 });
await sleep(150);
const speed = raider.me().x - x0;
check(speed > 35 && speed < 80, `a raider dressed as an animal moves at animal speed (${speed} px/s)`);
raider.send({ t: "disguise", kind: "villager" });
await sleep(150);
check(raider.me().disguise === null, "Q / V drops the animal disguise");
raider.send({ t: "disguise", kind: "prop" });
await sleep(150);
check(isAnimal(raider.me().disguise), "and puts a (random) animal one back on");

// the farmer grabs a real animal by mistake
let fooled = false;
for (let i = 0; i < 40 && !fooled; i++) {
  const me = farmer.me();
  const near = farmer.state.animals.map(([x, y]) => ({ x, y, d: Math.hypot(x - me.x, y - me.y) })).sort((p, q) => p.d - q.d)[0];
  const rme = raider.me();
  const dx = near.x - me.x, dy = near.y - me.y;
  if (near.d < CATCH_RANGE - 15 && Math.hypot(rme.x - me.x, rme.y - me.y) > near.d + 20) {
    farmer.send({ t: "input", dx: dx / near.d * 0.2, dy: dy / near.d * 0.2 });
    await sleep(60);
    farmer.send({ t: "input", dx: 0, dy: 0 });
    await sleep(60);
    farmer.send({ t: "act" });
    await sleep(200);
    fooled = farmer.events.some((e) => e.startsWith("Just a real"));
  } else {
    await farmer.moveTo(near.x, near.y, 25, 1500);
  }
}
check(fooled, "grabbing a real animal in your lantern costs the farmer a moment");

// the raider steals a ripe crop and hides it in the nearest pen
const tile = tileCenter(farmer.me().plot, 2);
raider.send({ t: "disguise", kind: "prop" }); // run there undisguised (animals are slow)...
await sleep(100);
await raider.moveTo(tile.x, tile.y, 6);
raider.send({ t: "disguise", kind: "prop" }); // ...and blend in as an animal before grabbing
await sleep(150);
raider.send({ t: "act" });
await sleep(250);
check(raider.me().carrying === 1 && raider.me().disguise === null, "stealing a crop breaks the animal disguise");
const pen = PENS.map((r) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 })).sort((p, q) => Math.hypot(p.x - tile.x, p.y - tile.y) - Math.hypot(q.x - tile.x, q.y - tile.y))[0];
await raider.moveTo(pen.x, pen.y, 30);
await sleep(300);
check(raider.me().carrying === 0 && raider.state.me.inv.length === 1, "bringing loot into a pen counts as getting away");
check(farmer.events.some((e) => e.includes("hid in the pen")), "the village hears about it");

// then the farmer lights up the raider (back in animal disguise) and catches them
raider.send({ t: "disguise", kind: "prop" });
await sleep(2600); // the farmer's apology cooldown
for (let i = 0; i < 30 && !raider.me().caught; i++) {
  const rme = raider.me();
  const me = farmer.me();
  const d = Math.hypot(rme.x - me.x, rme.y - me.y);
  if (d < CATCH_RANGE - 15) {
    farmer.send({ t: "input", dx: (rme.x - me.x) / d * 0.2, dy: (rme.y - me.y) / d * 0.2 });
    await sleep(60);
    farmer.send({ t: "input", dx: 0, dy: 0 });
    await sleep(60);
    farmer.send({ t: "act" });
    await sleep(200);
  } else await farmer.moveTo(rme.x, rme.y, 25, 1500);
}
check(raider.me().caught, "a farmer catches a raider hiding as an animal");

await waitFor(() => a.state.phase === "dawn", 40000, "dawn");
await sleep(500);
// every animal still outside walks toward a pen (its home)
// (close to a pen, the spot it aims for can be off-centre, so only far animals are checked)
const outside = a.state.animals.filter(([x, y, , moving]) => moving && PENS.every((r) => Math.hypot(x - r.x - r.w / 2, y - r.y - r.h / 2) > 250));
const homeward = outside.filter(([x, y, face]) => PENS.some((r) => {
  let diff = Math.atan2(r.y + r.h / 2 - y, r.x + r.w / 2 - x) - face / 100;
  while (diff > Math.PI) diff -= 2 * Math.PI;
  while (diff < -Math.PI) diff += 2 * Math.PI;
  return Math.abs(diff) < 0.5;
}));
check(homeward.length === outside.length, `at dawn the loose animals head home (${homeward.length}/${outside.length})`);
finish([a, b]);
