// Haunted Harvest end-to-end check, against a server forced into that mode:
//   FAST=1 DAY_S=12 NIGHT_S=16 VOTE_S=10 BOTS=0 NIGHT_MODE=haunted node dist/server/index.js
//   node scripts/haunted-test.mjs
// Three players plant, one becomes the secret ghost, withers a crop, and the dawn vote catches them.
// The next night the ghost is not caught and is paid for the withered crop.

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter } from "../public/js/shared/config.js";

const ROOM = "HAUNT" + Math.floor(Math.random() * 1000);
const ps = [client("Ann", ROOM), client("Ben", ROOM), client("Cat", ROOM)];
await Promise.all(ps.map((c) => c.ready));
await waitFor(() => ps.every((c) => c.state), 3000, "state");

async function plantAll() {
  await Promise.all(ps.map(async (c) => {
    const plot = c.me().plot;
    for (let t = 0; t < 3; t++) {
      const p = tileCenter(plot, t);
      await c.moveTo(p.x, p.y);
      c.send({ t: "act" });
      await sleep(150);
    }
  }));
}

/** One haunted night: the ghost withers a crop on the next farm over; returns the ghost and its victim. */
async function hauntedNight(n) {
  await waitFor(() => ps[0].state.phase === "night", 30000, "night");
  await sleep(400);
  check(ps[0].state.mode === "haunted", `night ${n} is a Haunted Harvest`);
  const ghost = ps.find((c) => c.me().role === "ghost");
  check(!!ghost, `night ${n}: exactly one player is told they are the ghost`);
  const others = ps.filter((c) => c !== ghost);
  check(others.every((c) => c.state.players.find((p) => p.id === ghost.id).role === "farmer"), "everyone else sees the ghost as a farmer");
  check(ps.every((c) => !c.state.players.some((p) => p.bot)) && ps[0].state.villagers.length === 0, "no bots and no sleepwalkers on a haunted night");
  check(ghost.state.me.haunt?.left === 6, "the ghost has 6 withers");

  const victim = others[0];
  const vplot = victim.me().plot;
  const target = tileCenter(vplot, 0);
  // the victim stands next to their farm, watching (their lantern faces the crop)
  await victim.moveTo(target.x, target.y + 80);
  victim.send({ t: "input", dx: 0, dy: -1 });
  await sleep(80);
  victim.send({ t: "input", dx: 0, dy: 0 });
  await ghost.moveTo(target.x, target.y + 2, 6);
  ghost.send({ t: "act" });
  await sleep(300);
  const crop = ps[0].state.crops.find(([pl, ti]) => pl === vplot && ti === 0);
  check(crop && crop[3] === -1, `night ${n}: the ghost withered a crop on ${victim.name}'s farm`);
  check(victim.events.some((e) => e.includes("withered your")), "the farm's owner is told");
  check(ps[0].fx.some((f) => f.kind === "wither"), "everyone sees the wither puff");
  const glow = victim.state.players.find((p) => p.id === ghost.id);
  check(glow.ecto === 1, "the ghost glows green in the lantern of a farmer looking at them");
  const far = others[1].state.players.find((p) => p.id === ghost.id);
  check(!far.ecto, "but not for a farmer looking elsewhere");
  // a 3-crop farm can lose only one crop a night
  const t1 = tileCenter(vplot, 1);
  await sleep(2000);
  await ghost.moveTo(t1.x, t1.y + 2, 6);
  ghost.send({ t: "act" });
  await sleep(300);
  check(ps[0].state.crops.find(([pl, ti]) => pl === vplot && ti === 1)[3] !== -1, "the per-farm cap stops a second wither on the same farm");
  return { ghost, victim, others };
}

log("room", ROOM, "day 1: planting");
await plantAll();

// ---- night 1: the village votes the ghost out
const n1 = await hauntedNight(1);
await waitFor(() => ps[0].state.phase === "dawn", 30000, "dawn");
await sleep(300);
check(ps[0].state.votes && Object.keys(ps[0].state.votes).length === 0, "dawn opens the vote");
const coins1 = n1.others.map((c) => c.state.me.coins);
for (const c of n1.others) c.send({ t: "vote", id: n1.ghost.id });
n1.ghost.send({ t: "vote", id: n1.victim.id });
await sleep(300);
check(ps[0].state.votes[n1.ghost.id] === 2, "votes are counted live");
check(n1.ghost.state.me.vote === n1.victim.id, "each player sees their own vote");
await waitFor(() => ps[0].state.phase === "day", 6000, "early end of the vote");
await sleep(300);
check(ps[0].events.some((e) => e.includes(`exorcised ${n1.ghost.name}`)), "everyone voted, so the vote ends early and exorcises the ghost");
const vcrop = ps[0].state.crops.find(([pl, ti]) => pl === n1.victim.me().plot && ti === 0);
check(vcrop && vcrop[3] >= 0, "catching the ghost lifts the curse: the withered crop grows back");
check(n1.others.every((c, i) => c.state.me.coins === coins1[i] + 40), "farmers who voted for the ghost get 40 coins");

// ---- night 2: a different ghost (longest waiting first), and the vote is split
const n2 = await hauntedNight(2);
check(n2.ghost !== n1.ghost, "the ghost changes from night to night");
await waitFor(() => ps[0].state.phase === "dawn", 30000, "dawn");
const ghostCoins = n2.ghost.state.me.coins;
n2.others[0].send({ t: "vote", id: n2.others[1].id });
n2.others[1].send({ t: "vote", id: n2.ghost.id });
await waitFor(() => ps[0].state.phase === "day", 15000, "day");
await sleep(300);
check(ps[0].events.some((e) => e.includes("could not agree") && e.includes(`The ghost was ${n2.ghost.name}`)), "a split vote lets the ghost escape, and they are revealed");
check(n2.ghost.state.me.coins === ghostCoins + 20, `the ghost is paid 20 coins per withered crop (${ghostCoins} -> ${n2.ghost.state.me.coins})`);
const left = ps[0].state.crops.find(([pl, ti]) => pl === n2.victim.me().plot && ti === 0);
check(left && left[3] === -1, "an escaped ghost's withered crops stay withered");
// the owner clears it by day
const owner = n2.victim;
const tc = tileCenter(owner.me().plot, 0);
await owner.moveTo(tc.x, tc.y);
owner.send({ t: "act" });
await sleep(300);
check(!ps[0].state.crops.some(([pl, ti]) => pl === owner.me().plot && ti === 0), "the owner clears the withered crop by day");

finish(ps);
