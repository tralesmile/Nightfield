// Copies the built web client into a folder for an app wrapper and points it at your game server.
//   NIGHTFIELD_SERVER=https://nightfield.fly.dev node scripts/build-app.mjs mobile/www    (Capacitor)
//   NIGHTFIELD_SERVER=https://nightfield.fly.dev node scripts/build-app.mjs desktop/www   (Electron)
// Run `npm run build` first. The app pages are loaded from local files, so they need the full
// https:// address of the server that runs the villages (see "Hosting it online" in the README).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const out = process.argv[2] ?? "mobile/www";
const server = (process.env.NIGHTFIELD_SERVER ?? "").trim().replace(/\/+$/, "");
if (!/^https?:\/\/[^/]+/.test(server)) {
  console.error("Set NIGHTFIELD_SERVER to your game server, for example NIGHTFIELD_SERVER=https://nightfield.fly.dev");
  process.exit(1);
}
if (!existsSync("public/js/client/main.js")) {
  console.error("Build the client first: npm run build");
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
// everything the page needs, minus the web-only bits (Discord entry page, service worker)
cpSync("public", out, { recursive: true, filter: (src) => !/(discord\.html|sw\.js)$/.test(src) });
const html = readFileSync(`${out}/index.html`, "utf8").replace(
  "<title>Nightfield</title>",
  `<title>Nightfield</title>\n  <meta name="nightfield-server" content="${server}" />`,
);
writeFileSync(`${out}/index.html`, html);
console.log(`App files in ${out}/ (server ${server})`);
