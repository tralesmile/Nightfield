// Accounts and saved farms, against a running server (same settings as the smoke test):
//   FAST=1 DAY_S=75 NIGHT_S=40 BOTS=0 node dist/server/index.js   then   node scripts/persist-test.mjs
// A farmer plants, leaves and comes back with the same token: same farm, coins, pouch and book.

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter, SHOP, SEED_LEVELS } from "../public/js/shared/config.js";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";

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
check(a.state.me.xp === 2 && a.me().level === 1, `planting earns XP (${a.state.me.xp} XP, level ${a.me().level})`);

// a second tab with the same token takes over the same player
const tab2 = client("Petra", ROOM, token);
await tab2.ready;
await sleep(300);
check(tab2.id === a.id, "a second tab with the same token takes over the same player");
check(a.rejected.includes("another tab"), "the first tab is told it was replaced");
check(tab2.state.players.filter((p) => !p.bot && p.name === "Petra").length === 1, "still only one Petra in the village");
const progressAtLeave = tab2.state.crops.filter((c) => c[0] === plot).map((c) => c[3]);
tab2.send({ t: "leave" });
tab2.ws.close();
await sleep(500);
check(!anon.state.players.some((p) => p.name === "Petra"), "Petra left the village");
check(!anon.state.crops.some((c) => c[0] === plot), "her crops left with her");
const file = readSave(token);
check(file && file.coins === before.coins && file.farm.length === 2, `saved to ${saveFile(token).replace(/.*\/data\//, "data/")}`);
check(!JSON.stringify(file).includes(token), "the save file does not contain the secret token");

// back again after 2 s (12 s of growth in FAST mode), into a different village: the farm comes along
await sleep(1500);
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
const grown = crops2.map((c, i) => c[3] - progressAtLeave[i]);
check(grown.every((g) => g >= 20), `offline growth: crops grew while away (+${grown.join("%, +")}%)`);
check(back.state.me.xp === 2, "XP is saved");

// level gates: the shop always stocks a seed above level 1 (only potato of the four rarer seeds is level 1)
const locked = back.state.shop.stock.find((ci) => SEED_LEVELS[ci] > 1);
await back.moveTo(SHOP.x, SHOP.y + 30, 10);
back.send({ t: "buy", item: `seed:${locked}`, n: 1 });
await sleep(300);
check(back.state.me.seeds[locked] === 0 && back.events.some((e) => e.includes("unlock at level")), `level 1 cannot buy level-${SEED_LEVELS[locked]} seeds`);

// a farm saved an hour ago comes back ripe (offline growth), with its level-free extras intact
const oldToken = "old-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
mkdirSync(`${DATA_DIR}/players`, { recursive: true });
writeFileSync(saveFile(oldToken), JSON.stringify({
  v: 1, name: "Oldtimer", coins: 77, seeds: [0, 2, 0, 0, 0], seed: 1, inv: [], book: ["0:0"],
  pocket: { trap: 1, chime: 0 }, dog: true, bales: 1, xp: 29, savedAt: Date.now() - 3600e3,
  farm: [{ tile: 0, type: 4, growth: 0, mut: 0, bonus: 1 }, { tile: 3, type: 0, growth: 10, mut: 0, bonus: 1 }],
}));
const old = client("", ROOM, oldToken);
await old.ready;
await waitFor(() => old.state && old.me(), 3000, "state");
const op = old.me().plot;
const oc = old.state.crops.filter((c) => c[0] === op);
check(old.me().name === "Oldtimer" && old.state.me.coins === 77 && old.state.me.owned.dog === 1 && old.state.me.pocket.trap === 1, "a profile on disk is loaded on join");
check(oc.length === 2 && oc.every((c) => c[3] >= 100), `an hour away: even the moonmelon is ripe (${oc.map((c) => c[3])})`);
check(old.events.some((e) => e.includes("While you were away")), "told what ripened while away");
check(old.state.props.some((pr) => pr.owner === old.id), "hay bale is back beside the plot");
// one more XP point (planting) reaches level 2 and unlocks corn
const t1 = tileCenter(op, 1);
await old.moveTo(t1.x, t1.y);
old.send({ t: "act" });
await sleep(300);
check(old.me().level === 2 && old.state.me.xp === 30, `level up at 30 XP (level ${old.me().level})`);
check(old.events.some((e) => e.includes("Level 2!") && e.includes("Corn")), "level-up names what it unlocked");
check(old.fx.some((f) => f.kind === "level"), "level-up sound");
// cosmetics: buy an outfit colour at the shop, take it off, put it back on; a crown is too dear
await old.moveTo(SHOP.x - 10, SHOP.y + 30, 10);
const coins0 = old.state.me.coins;
old.send({ t: "cosmetic", id: "outfit:forest" });
await sleep(300);
check(old.state.me.wardrobe.includes("outfit:forest") && old.me().outfit === "outfit:forest" && old.state.me.coins === coins0 - 40, "bought and wearing a Forest green outfit (40 coins)");
old.send({ t: "cosmetic", id: "outfit:forest" });
await sleep(250);
check(old.me().outfit === "", "took it off");
old.send({ t: "cosmetic", id: "outfit:forest" });
old.send({ t: "cosmetic", id: "hat:crown" });
await sleep(300);
check(old.me().outfit === "outfit:forest" && old.me().hat === "" && old.state.me.coins === coins0 - 40, "wearing it again for free; the 400-coin crown is refused");
old.send({ t: "leave" });
await sleep(300);
check(readSave(oldToken)?.wearing?.outfit === "outfit:forest", "cosmetics are saved");

// home screen: the public village list (private codes like this test's are not listed)
const http = (process.env.URL_BASE ?? "ws://localhost:3000").replace(/^ws/, "http");
const pubs = (await (await fetch(`${http}/api/rooms`)).json()).rooms;
check(pubs.some((r) => r.code === "PUBLIC-1" && r.max === 8) && !pubs.some((r) => r.code === ROOM), `public villages listed, private ones not (${pubs.map((r) => r.code + " " + r.players).join(", ")})`);

// public villages fill up: with PUBLIC-1 full, quick play sends players to PUBLIC-2
const q1 = (await (await fetch(`${http}/api/quickplay`)).json()).code;
const crowd = [];
for (let i = crowd.length; i < 8; i++) crowd.push(client(`Crowd${i}`, q1));
await Promise.all(crowd.map((c) => c.ready));
const q2 = (await (await fetch(`${http}/api/quickplay`)).json()).code;
check(q1 !== q2 && Number(q2.slice(7)) === Number(q1.slice(7)) + 1, `with ${q1} full, quick play picks ${q2}`);
const extra = client("Ninth", q1);
await sleep(500);
check(extra.rejected.includes("full"), "a ninth player is turned away from a full public village");
const list2 = (await (await fetch(`${http}/api/rooms`)).json()).rooms;
check(list2.some((r) => r.code === q1 && r.players === 8) && list2.some((r) => r.code === q2 && r.players < 8), "the list shows the full village and one with room");
for (const c of crowd) c.send({ t: "leave" });

anon.send({ t: "leave" });
finish([anon, back, ...crowd, extra]);
