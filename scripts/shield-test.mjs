// Beginner shield: a level 5+ raider cannot raid a farmer under level 5, but a beginner can raid a veteran.
// Uses the gear-test server (short phases):
//   FAST=1 DAY_S=15 NIGHT_S=20 BOTS=0 START_COINS=1000 node dist/server/index.js   then   node scripts/shield-test.mjs
// Both farmers start from saved profiles with ripe crops; over two nights each gets a turn as the raider.

import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";
import { tileCenter } from "../public/js/shared/config.js";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";

const DATA_DIR = process.env.DATA_DIR ?? new URL("../data", import.meta.url).pathname;
const ROOM = "SHLD" + Math.floor(Math.random() * 1000);
const tok = (n) => `${n}-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
const farm = Array.from({ length: 8 }, (_, tile) => ({ tile, type: 0, growth: 45, mut: 0, bonus: 1 }));
function profile(token, name, xp) {
  mkdirSync(`${DATA_DIR}/players`, { recursive: true });
  const id = createHash("sha256").update(token).digest("hex").slice(0, 32);
  writeFileSync(`${DATA_DIR}/players/${id}.json`, JSON.stringify({
    v: 1, name, coins: 50, seeds: [0, 0, 0, 0, 0], seed: 0, inv: [], book: [], pocket: { trap: 0, chime: 0 },
    dog: false, bales: 0, farm, xp, savedAt: Date.now(),
  }));
}
const vt = tok("vet"), nt = tok("new");
profile(vt, "Vera", 450); // level 6
profile(nt, "Nils", 0); // level 1
const vera = client("Vera", ROOM, vt);
const nils = client("Nils", ROOM, nt);
await Promise.all([vera.ready, nils.ready]);
await waitFor(() => vera.state && nils.state && vera.me() && nils.me(), 3000, "state");
check(vera.me().level === 6 && nils.me().level === 1, `levels from the saved profiles (Vera ${vera.me().level}, Nils ${nils.me().level})`);

const tried = new Set();
for (let night = 1; night <= 2; night++) {
  log(`waiting for night ${night}...`);
  await waitFor(() => vera.state.phase === "night" && vera.state.night === night, 60000, "night");
  await sleep(300);
  const raider = [vera, nils].find((c) => c.me().role === "raider");
  const farmer = raider === vera ? nils : vera;
  tried.add(raider.name);
  const target = raider.state.crops.find((c) => c[0] === farmer.me().plot && c[3] >= 100);
  const at = tileCenter(target[0], target[1]);
  await raider.moveTo(at.x, at.y, 10, 15000);
  raider.send({ t: "act" });
  await sleep(400);
  if (raider === vera) {
    check(raider.me().carrying === 0 && raider.events.some((e) => e.includes("beginner")), "a level 6 raider cannot raid a level 1 farm");
  } else {
    check(raider.me().carrying === 1, "a level 1 raider can raid a veteran's farm");
  }
}
check(tried.size === 2, "both took a turn as raider");
finish([vera, nils]);
