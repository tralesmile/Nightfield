// Economy table from the shared config: profit per minute per tile, mutation value, shop odds.
//   node scripts/balance.mjs

import { CROPS, MUTATIONS, rollStock, PHASE_SECONDS, CATCH_BOUNTY, STEAL_CAP_SHARE, MOONLIGHT_BONUS } from "../public/js/shared/config.js";

const mutEV = MUTATIONS.reduce((s, m, i) => s + (i ? m.chance * m.mult : 0), 0) +
  (1 - MUTATIONS.slice(1).reduce((s, m) => s + m.chance, 0));
const N = 20000;
const seen = CROPS.map(() => 0);
for (let i = 0; i < N; i++) for (const c of rollStock()) seen[c]++;
const dayCycle = PHASE_SECONDS.day + PHASE_SECONDS.night + PHASE_SECONDS.dawn;

console.log(`Mutation value multiplier on average: x${mutEV.toFixed(2)}`);
console.log(`Day ${PHASE_SECONDS.day}s, night ${PHASE_SECONDS.night}s; steal cap ${STEAL_CAP_SHARE * 100}%; bounty ${CATCH_BOUNTY}; moonlight x${MOONLIGHT_BONUS}\n`);
console.log("crop        cost  grow  value  profit/min/tile  with mutations  in shop");
for (const [i, c] of CROPS.entries()) {
  const ppm = ((c.value - c.cost) / c.grow) * 60;
  const ppmMut = ((c.value * mutEV - c.cost) / c.grow) * 60;
  console.log(
    `${c.name.padEnd(11)} ${String(c.cost).padStart(4)} ${String(c.grow).padStart(5)} ${String(c.value).padStart(6)}` +
    ` ${ppm.toFixed(1).padStart(16)} ${ppmMut.toFixed(1).padStart(15)} ${((seen[i] / N) * 100).toFixed(0).padStart(7)}%`,
  );
}
const harvestsPerDay = (c) => Math.floor(PHASE_SECONDS.day / c.grow) + 1;
console.log(`\nA full 15-tile plot per day/night cycle (${dayCycle}s), replanting whenever ripe by day:`);
for (const c of CROPS) console.log(`  ${c.name.padEnd(10)} ~${harvestsPerDay(c)} harvests per tile, ~${Math.round(15 * harvestsPerDay(c) * (c.value * mutEV - c.cost))} coins`);
