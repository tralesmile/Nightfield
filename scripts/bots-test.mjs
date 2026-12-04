// Bots fill small villages: at least two raiders and two farmers each night, gone again by day.
//   FAST=1 DAY_S=6 NIGHT_S=40 NIGHT_MODE=raid PORT=3003 npm start &
//   URL_BASE=ws://localhost:3003 node scripts/bots-test.mjs
import { client, check, finish, log, sleep, waitFor } from "./lib.mjs";

const ROOM = "BOTS" + Math.floor(Math.random() * 1000);
const a = client("Ana", ROOM);
const b = client("Ben", ROOM);
await Promise.all([a.ready, b.ready]);
await waitFor(() => a.state?.phase === "night", 30000, "night");
await sleep(500);
const ps = a.state.players;
const bots = ps.filter((p) => p.name.endsWith("(bot)"));
const raiders = ps.filter((p) => p.role === "raider");
const farmers = ps.filter((p) => p.role === "farmer");
log("night roles:", ps.map((p) => `${p.name}=${p.role}`).join(", "));
check(raiders.length >= 2 && farmers.length >= 2, `two friends get a full night: ${raiders.length} raiders, ${farmers.length} farmers`);
check(bots.some((p) => p.role === "farmer") && bots.some((p) => p.role === "raider"), "bots fill both sides");

// the bot farmer patrols
const bf = bots.find((p) => p.role === "farmer");
await sleep(2500);
const bf2 = a.state.players.find((p) => p.id === bf.id);
check(Math.hypot(bf2.x - bf.x, bf2.y - bf.y) > 20, "the bot farmer walks its rounds");

// a human raider standing in plain sight next to the bot farmer gets caught
const raider = [a, b].find((c) => c.me().role === "raider");
const target = () => raider.state.players.find((p) => p.id === bf.id);
let caught = false;
for (let i = 0; i < 30 && !caught; i++) {
  const t = target();
  await raider.moveTo(t.x + 40, t.y, 14, 1500);
  await sleep(600);
  caught = raider.me().caught;
}
check(caught, "a bot farmer catches a raider it can see");

await waitFor(() => a.state.phase === "day", 60000, "day");
await sleep(300);
check(!a.state.players.some((p) => p.name.endsWith("(bot)")), "bots leave at dawn");
finish([a, b]);
