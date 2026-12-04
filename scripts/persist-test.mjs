// Accounts and saved farms, against a running server (same settings as the smoke test):
//   FAST=1 DAY_S=75 NIGHT_S=40 BOTS=0 node dist/server/index.js   then   node scripts/persist-test.mjs
// A farmer plants, leaves and comes back with the same token: same farm, coins, pouch and book.

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter } from "../public/js/shared/config.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const DATA_DIR = process.env.DATA_DIR ?? new URL("../data", import.meta.url).pathname;
const saveFile = (t) => `${DATA_DIR}/players/${createHash("sha256").update(t).digest("hex").slice(0, 32)}.json`;
const readSave = (t) => { try { return JSON.parse(readFileSync(saveFile(t), "utf8")); } catch { return null; } };

const ROOM = "SAVE" + Math.floor(Math.random() * 1000);
const token = "test-" + Math.random().toString(36).slice(2) + Date.now().toString(36);

// a join without a token gets a fresh one from the server
const anon = client("Nobody", ROOM);
await anon.ready;
check(/^[0-9a-f]{32}$/.test(anon.token), `a join without a token is given one (${anon.token})`);

const a = client("Petra", ROOM, token);
await a.ready;
check(a.token === token, "the server keeps the client's token");
await waitFor(() => a.state, 3000, "state");
const plot = a.me().plot;
for (let t = 0; t < 2; t++) {
  const p = tileCenter(plot, t);
  await a.moveTo(p.x, p.y);
  a.send({ t: "act" });
  await sleep(150);
}
await sleep(200);
const before = { coins: a.state.me.coins, seeds: a.state.me.seeds.join(","), crops: a.state.crops.filter((c) => c[0] === plot) };
check(before.crops.length === 2, "Petra planted 2 crops");

// a second tab with the same token takes over the same player
const tab2 = client("Petra", ROOM, token);
await tab2.ready;
await sleep(300);
check(tab2.id === a.id, "a second tab with the same token takes over the same player");
check(a.rejected.includes("another tab"), "the first tab is told it was replaced");
check(tab2.state.players.filter((p) => !p.bot && p.name === "Petra").length === 1, "still only one Petra in the village");
tab2.send({ t: "leave" });
tab2.ws.close();
await sleep(500);
check(!anon.state.players.some((p) => p.name === "Petra"), "Petra left the village");
check(!anon.state.crops.some((c) => c[0] === plot), "her crops left with her");
const file = readSave(token);
check(file && file.coins === before.coins && file.farm.length === 2, `saved to ${saveFile(token).replace(/.*\/data\//, "data/")}`);
check(!JSON.stringify(file).includes(token), "the save file does not contain the secret token");

// back again, into a different village: the farm comes along
log("rejoining");
const back = client("", "SAVE2" + Math.floor(Math.random() * 100), token);
await back.ready;
await waitFor(() => back.state, 3000, "state");
const me = back.state.me;
const plot2 = back.me().plot;
check(back.me().name === "Petra", "an empty name falls back to the saved name");
check(me.coins === before.coins && me.seeds.join(",") === before.seeds, `coins and seed pouch kept (${me.coins}, ${me.seeds})`);
const crops2 = back.state.crops.filter((c) => c[0] === plot2);
check(crops2.length === 2 && crops2.every((c, i) => c[1] === before.crops[i][1] && c[2] === before.crops[i][2]), "the same crops are back on the new plot");
check(back.events.some((e) => e.includes("Welcome back")), "welcomed back");

anon.send({ t: "leave" });
finish([anon, back]);
