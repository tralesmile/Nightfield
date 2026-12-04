# Nightfield

**Farm by day. Raid by night.** An online multiplayer 2D game for 2 to 8 players in the browser.

By day you plant, harvest and sell crops on your own plot. At night about a third of the players become raiders who disguise themselves as hay bales, barrels and pumpkins and try to steal ripe crops. Everyone else is a farmer with a lantern: light up a disguised raider, then catch them.

Every third night is a special mode: **Haunted Harvest** (a secret ghost withers crops and the village votes at dawn) or **Pet Chase** (raiders hide among the farm animals). It plays in any browser, installs to a phone's home screen, and has wrappers for Android, iOS (Capacitor) and desktop (Electron). Every item on the [roadmap](ROADMAP.md) is done.

## Run it

Needs Node.js 20 or newer.

```bash
npm install
npm run dev        # normal speed: 5 min day, 3 min night
npm run fast       # 6x faster phases and crop growth, for playtesting
```

Open http://localhost:3000. The home screen has **Quick play** (puts you in the first public village with a free place: PUBLIC-1, then PUBLIC-2 once that has 8 players, and so on), and lets you join a **public village** from the list (with player counts and whether it is day or night), **join by code**, or **create a private village** with a random code. Share the link (the **Invite** button copies it) so friends join the same village. Private villages are never listed. On your local network, friends can open `http://<your-ip>:3000/?room=CODE`.

**Install it like an app:** Nightfield is an installable web app (PWA). On Android and desktop Chrome or Edge, the home screen shows **Install on this device**; on iPhone and iPad tap Share, then Add to Home Screen. It opens full screen with its own icon. Installing needs HTTPS (or localhost). The icons are pixel art drawn by `node scripts/make-icons.mjs` (no image tools needed), and the pixel font in `public/fonts/` is built from hand-drawn 5x7 glyphs by `node scripts/make-font.mjs` (no font tools or downloads). On phones the game works in portrait and landscape: a floating joystick on the left, big action buttons on the right, and the layout keeps clear of notches.

Test settings (environment variables): `PORT`, `FAST=1`, `DAY_S` and `NIGHT_S` (phase seconds), `BOTS=0` (no bots).

```bash
FAST=1 DAY_S=75 NIGHT_S=40 BOTS=0 npm start &
node scripts/smoke-test.mjs   # two simulated players: plant, harvest, sell, trap, steal, catch, chat limit

node scripts/persist-test.mjs # accounts: same token, same farm (run against the same server)

# shop gear (chime, guard dog, limits) needs a rich test village:
FAST=1 DAY_S=15 NIGHT_S=20 BOTS=0 START_COINS=1000 npm start &
node scripts/gear-test.mjs
node scripts/shield-test.mjs   # beginner shield, over two nights (same server as gear-test)

# Haunted Harvest (three players, two haunted nights with dawn votes):
FAST=1 DAY_S=12 NIGHT_S=16 VOTE_S=10 BOTS=0 NIGHT_MODE=haunted PORT=3001 npm start &
URL_BASE=ws://localhost:3001 node scripts/haunted-test.mjs

# Pet Chase (two players: animal disguises, pens, a real animal grabbed by mistake, a catch):
FAST=1 DAY_S=14 NIGHT_S=40 BOTS=0 NIGHT_MODE=pets PORT=3002 npm start &
URL_BASE=ws://localhost:3002 node scripts/pets-test.mjs

# Bots fill small villages (two friends, a bot raider and a bot farmer):
FAST=1 DAY_S=6 NIGHT_S=40 NIGHT_MODE=raid PORT=3003 npm start &
URL_BASE=ws://localhost:3003 node scripts/bots-test.mjs
```

`NIGHT_MODE=raid|haunted|pets` plays that night mode every night instead of the rotation, and `VOTE_S` sets the length of the dawn vote (test settings).

`START_COINS` sets each new player's coins (a test setting).

**Saves:** profiles are stored as one JSON file per player in `data/players/` (gitignored; set `DATA_DIR` to put them elsewhere, for example on a mounted disk when hosting). A profile is saved when the player leaves, every minute while they play, and for everyone when the server is stopped with Ctrl+C or SIGTERM. Files are named by a hash of the account token, so they do not contain the secret itself. Back up the folder to keep your players' farms.

## Hosting it online

**New to hosting?** [docs/HOSTING.md](docs/HOSTING.md) walks through putting the game online on Render step by step, no command line needed.

The server is one Node process with no runtime dependencies: it serves the page, the WebSocket and the saves. Villages live in memory, so run **one instance** (not several behind a load balancer) and keep it running. Player saves go in `DATA_DIR` (default `data/`): put that on a persistent disk or the farms reset on each deploy. The server listens on `PORT` and saves everyone on SIGTERM, so restarts and deploys keep farms.

**Docker (anywhere):**

```bash
docker build -t nightfield .
docker run -p 3000:3000 -v nightfield-data:/data nightfield
```

**Render** (`render.yaml`): in the Render dashboard choose New > Blueprint and pick this repository. The blueprint uses the Starter plan (about $7 a month) because a persistent disk needs a paid plan. On the free plan, delete the `disk` block: the game works, but saves reset on every deploy and the service sleeps after 15 minutes without visitors.

**Fly.io** (`fly.toml`): install `flyctl`, then

```bash
fly launch --copy-config --no-deploy   # pick a unique app name and a region near your players
fly volumes create nightfield_data --size 1
fly deploy
```

One small shared machine (256 MB) is plenty for a few villages and costs a few dollars a month. The config keeps one machine running, because stopping it would end every game in progress.

**A home computer or a cheap VPS:** `npm install && npm run build`, then `PORT=3000 DATA_DIR=/var/lib/nightfield node dist/server/index.js` under a process manager (systemd, pm2), behind a reverse proxy with HTTPS (Caddy does it in two lines). Browsers need `wss://` (HTTPS) when the page is served over HTTPS; the client picks it automatically.

Health check: `GET /health` returns `{"ok":true,"rooms":N}`.

**Discord Activity:** the game also runs inside Discord voice channels (one shared village per activity). Setup steps, the entry page (`public/discord.html`) and how to add Discord's SDK for usernames are in [docs/DISCORD.md](docs/DISCORD.md).

## Phone apps (Android and iOS with Capacitor)

`capacitor.config.json` wraps the game as a native app with [Capacitor](https://capacitorjs.com). The app holds the page and art on the phone and plays in the villages on **your hosted server**, so host the game first (see Hosting it online) and use its https address. No store account is needed to build and run on your own phone; you need one only to publish.

You need Node 20+, plus **Android Studio** for Android, or a Mac with **Xcode** for iOS.

```bash
npm install
npm install --save-dev @capacitor/cli @capacitor/core @capacitor/android @capacitor/ios
NIGHTFIELD_SERVER=https://your-game.example.com npm run build:mobile   # copies the client to mobile/www and points it at your server
npx cap add android        # once: creates the android/ project (commit it)
npx cap add ios            # once, on a Mac: creates the ios/ project (commit it)
npx cap sync               # after every change to the game: copies mobile/www into the native projects
npx cap open android       # build and run from Android Studio (or: npx cap run android)
npx cap open ios           # build and run from Xcode
```

- App icons: use `public/icons/icon-512.png` (or the maskable one for Android) with Android Studio's Image Asset tool or Xcode's AppIcon set, or run `npx @capacitor/assets generate` with it copied to `assets/icon.png`.
- The app id is `io.github.tralesmile.nightfield`; change `appId` in `capacitor.config.json` to your own reverse domain before publishing.
- The server must be https (the app refuses plain http). For a quick test on your local network, set `NIGHTFIELD_SERVER=http://<your-ip>:3000` and add `"cleartext": true` under `server` in the config, and remove it again afterwards.
- Invite links from the app point at the web version of the same village (`https://your-game.example.com/?room=CODE`), so friends without the app can join from a browser.
- Publishing needs a Google Play developer account (one-off $25) or an Apple Developer Program membership ($99 a year).

## Desktop app (Electron, for Steam or itch.io)

`desktop/` holds an [Electron](https://www.electronjs.org) wrapper: `desktop/main.js` opens a 1280×760 window with no menu bar (F11 or Alt+Enter for full screen) and serves the game's page from `desktop/www` over a private `app://` scheme, so it works exactly like the web version and keeps the player's farm token. Like the phone apps, it plays in the villages on your hosted server.

```bash
npm install
NIGHTFIELD_SERVER=https://your-game.example.com npm run build:desktop   # copies the client to desktop/www
cd desktop
npm install                 # Electron and electron-builder (dev tools only)
npm start                   # play it in a window
npm run dist                # unpacked app in desktop/dist/ (dist:win, dist:mac, dist:linux for installers)
```

**Steam:** join Steamworks (a one-off $100 app fee), create the app, and upload the unpacked build (`desktop/dist/win-unpacked`, `mac`, `linux-unpacked`) as depots with SteamPipe (`steamcmd` + an `app_build.vdf`, see Steamworks' "Uploading to Steam" guide). Set the launch option to `Nightfield.exe` (Windows), `Nightfield.app` (macOS) or `nightfield` (Linux). Steam achievements and the overlay need the Steamworks SDK through a native module such as `steamworks.js`, which is not included. **itch.io:** zip the unpacked folder and upload it, or push it with `butler`.

## Controls

| Action | Keyboard | Phone |
| --- | --- | --- |
| Move | WASD or arrows | Drag the joystick (left half of the screen), or tap where to go |
| Plant / harvest / sell / steal / catch | E or Space | Act button |
| Choose seed | 1 to 5 | Seed buttons |
| Buy seeds | +1 / +5 in the shop list | Tap +1 / +5 |
| Hay bale where you stand (25 coins, max 3) | B | Bale button |
| Buy gear | Click an item in the shop list (walk to the shop by day) | Tap the item |
| Set a bear trap / hang a chime (by day, next to your plot) | T / C | Set trap / Hang chime buttons |
| Prop disguise (raiders, at night; an animal on Pet Chase nights) | Q | Prop / Animal button |
| Villager disguise (raiders, at night) | V | Villager button |
| Collection book | K | Book button |
| Sound on/off | M | 🔊 button |
| Chat (one message a second) | Enter | |
| Show or hide the keyboard help (it fades after a minute) | H | |

## Rules in this version

- **Spectating:** a caught raider follows the other players until dawn instead of waiting; ◂ ▸ (arrow keys, E or the Act button) switch who you watch.
- **First-game tutorial:** new players get five short steps on their first day (go to your plot, plant, harvest, sell, buy seeds) and a card explaining their role when the first night starts. Progress is kept in the browser; "Skip tutorial" ends it.
- **Accounts without passwords:** the browser makes a random secret token, keeps it in localStorage and sends it when joining. Come back with the same browser and you get your farm back: crops, coins, seed pouch, basket, gear, hay bales and collection book, even in a different village (on a new plot there). One account plays in one village at a time; a second tab takes over from the first. Clearing site data or switching browsers starts a new farmer.
- **Farmer level:** you earn XP for planting (1), harvesting (3), selling (1 per 10 coins), getting stolen crops back to the forest (8 each) and catching a raider (25). Level 2 needs 30 XP, then 90, 180, 300, 450 (15 × L × (L−1) in total). Levels unlock seeds (potato 1, corn 2, pumpkin 3, moonmelon 5) and prop disguises (hay bale and villager 1, barrel 2, pumpkin 4). Your level shows in the top bar (with an XP bar) and on your plot sign, and it is saved with your farm.
- **Beginner shield:** a farm whose farmer is under level 5 (🛡 on the plot sign) cannot be raided by a raider of level 5 or more. Beginners can still raid each other and veterans, and bots can raid anyone, so a village of new friends still has a night game.
- **Reconnecting:** if your connection drops, your place (role, position, loot, crops) is kept for 60 seconds and the game reconnects by itself. Closing the page on purpose leaves at once and saves your farm. A dropped player is never picked as a raider.
- **Offline growth:** crops keep growing while you are away, for up to 8 hours of real time (sped up 6x in FAST mode, like the clock). When you come back you are told how many ripened.

- **Seeds** come from the shop and go in your seed pouch (new farmers get 3 carrot seeds). The shop sells 3 of the 5 seeds at a time: carrots always, plus two picked at random where rarer seeds turn up less often (weights potato 5, corn 4, pumpkin 2, moonmelon 1). It restocks every 5 minutes (50 s in FAST mode).
- Crops: carrot, potato, corn, pumpkin, moonmelon. Some crops ripen **mutated**: Frozen (7%, x3 value), Glowing (4%, x5) or Golden (3%, x8). Mutations show once ripe; golden and glowing crops shine at night, which draws raiders.
- The **collection book** (Book button or K) tracks every crop and mutation you have harvested or stolen: 20 entries.
- Ripe crops left in the field overnight gain a **moonlight bonus** (x1.5) if nobody steals them: the risk-and-reward of the night.
- Raiders carry up to 3 crops and must run back to the forest on the left. Grabbing a crop breaks your disguise; moving while disguised makes you wobble.
- At night 12 **sleepwalking villagers** wander the path and the gaps between plots. Raiders can disguise as a villager (V) to shuffle around at villager speed without wobbling. A farmer who grabs a real villager loses 2.5 seconds apologising.
- Farmers can only catch a disguised raider who is inside their lantern cone. A catch returns the stolen crops and pays a 50-coin bounty.
- A farm can lose at most 25% of its ripe crops per night (at least 1).
- **Shop gear** (by day): bear trap (40 coins, max 3) holds a raider in place for 3 seconds and is invisible to other players until it snaps; noise chime (30, max 2) pings your screen when a raider passes within 80 px; guard dog (120, max 1) sits beside your plot and barks (a ripple everyone sees) when a raider *moves* within 180 px of it. Sprung traps are cleared at dawn. Gear goes in your pocket and must be placed within 70 px of your own plot.
- **Bots fill small villages:** with fewer than 6 players, bots join each raid or Pet Chase night so there are always at least two raiders and two farmers. Bot raiders sneak and steal; bot farmers ("Old Tom (bot)" and friends) patrol the farms, sweep their lanterns and chase raiders they spot. Bots leave at dawn, and as more people join, fewer bots come the next night.
- **Night modes:** nights 1 and 2 are raids; every third night is special, taking turns: **Haunted Harvest** (night 3, 9, 15...) and **Pet Chase** (night 6, 12...). Haunted Harvest needs 3 connected players; with fewer it becomes a Pet Chase. The top bar names the mode.
- **Haunted Harvest:** no raiders and no bots. One player (whoever has waited longest) is secretly the **ghost**: everyone else sees a normal farmer. The ghost acts next to crops on other farms to **wither** them (6 a night, one every 10 seconds, the same per-farm cap of 25% of its crops, and the beginner shield applies). Everyone sees the green puff and hears the wail, and the owner is told. Just after a wither the ghost **glows green** for 4 seconds, but only to farmers whose lantern is on them. Dawn becomes a 30-second **vote** (20 in FAST mode): the player with the most votes (at least 2, no tie) is exorcised. If that is the ghost, the curse lifts and every withered crop grows back, and each farmer who voted for the ghost gets 40 coins and 25 XP. Otherwise the ghost is revealed and slips away with 20 coins per withered crop. Withered crops grow no more and are worth nothing; their owner clears them by day.
- **Pet Chase:** chickens, pigs and sheep live in two fenced pens (one left of the village, one right). On a Pet Chase night 5 of the 14 animals get out and wander the fields, there are no sleepwalkers, and raiders start inside a pen already **disguised as an animal** (Q or the Animal button takes it off or puts a random one on). Disguised raiders move at animal speed (55) without wobbling. Stolen crops count as soon as the raider gets back into **either pen** (or the forest). Farmers catch as usual with the lantern, and grabbing a real animal costs 2.5 seconds. At dawn the animals walk home.
- Dawn shows the best steal and the best catch.
- **Day and night:** the last 25 seconds of the day fade to an orange dusk, night darkness deepens over its first seconds and lifts before dawn, and dawn fades from blue to warm light. Fireflies drift over the fields at night.
- **Weather:** at the start of each day and each night there is a 25% chance of rain until the next phase (🌧 in the top bar). Rain makes crops grow twice as fast. Test setting: `RAIN=1` always rains, `RAIN=0` never.
- **Cosmetics** (the shop's **Style ▸** button): hats (red cap 60, beanie 60, flower crown 90, top hat 150, golden crown 400), outfit colours (40 to 60) and plot fences (white picket 80, hedge 100, stone wall 140). Bought with coins at the shop by day, worn or taken off at any time, saved with your profile. They change looks only, nothing that wins a night, and raiders wear their mask instead of a hat.
- **Pixel art:** every sprite (farmers with walk frames and hats or masks, crops at three growth stages and ripe, props, market stalls, trees, sleepwalkers, the guard dog, grass, path and soil tiles) is drawn in code from small letter grids onto offscreen canvases and scaled up without smoothing. No image files.
- Sound effects are made in the browser with the Web Audio API (no audio files): plant, harvest, buy, sell, steal, catch, bark, chime, trap snap, nightfall and a dawn jingle. Barks and catches are quieter the farther away they are. Background music is composed on the fly the same way: a bouncy tune by day, slow minor pads and bells at night, crossfading at dusk and dawn. The mute button (M) silences both, and the choice is remembered.

## Balance

Numbers from the balance pass (`node scripts/balance.mjs` prints this table from the config; `scripts/bot-night.mjs` plays one night of a guarding farmer against the bots). Normal speed: 5 min day, 3 min night, 8 s dawn.

| Crop | Seed cost | Grows in | Sells for | Profit / min / tile | With mutations (avg x1.51) | In the shop |
| --- | --- | --- | --- | --- | --- | --- |
| Carrot | 5 | 45 s | 12 | 9.3 | 17.5 | always |
| Potato | 10 | 80 s | 26 | 12.0 | 21.9 | 75% of restocks |
| Corn | 15 | 110 s | 42 | 14.7 | 26.4 | 67% |
| Pumpkin | 25 | 160 s | 75 | 18.8 | 33.1 | 38% |
| Moonmelon | 45 | 330 s | 170 | 22.7 | 38.5 | 20% |

- Moonmelon was slowed from 260 s to 330 s (value 160 to 170): it out-earned pumpkins 2 to 1 per cycle. Now it is the "plant at dusk, harvest at dawn with the moonlight bonus" crop.
- Night: steal cap raised from 20% to 25% and the catch bounty from 40 to 50, because traps, chimes and dogs now help farmers.
- Lantern: 190 px reach, 63° cone (unchanged). Raiders carry 3 crops; disguised speed 90, villager speed 60, normal 190.
- Gear: hay bale 25, chime 30, bear trap 40, guard dog 120 (about one day of carrots on a full plot).
- Bot games: bots now pick crops far from farmers, freeze as props when a farmer is close, and run when lit or carrying loot. Against a guard that never leaves its plot they steal 0 to 2 of 15 crops and usually get caught; they are filler for small villages, not a challenge for a watchful farmer.

## Code layout

`Dockerfile`, `render.yaml` and `fly.toml` are the deployment files (see Hosting). `capacitor.config.json` and `scripts/build-app.mjs` make the phone apps, and `desktop/` the Electron desktop app.


```
src/shared/   config.ts (constants, map, crop list, lantern rule) and types.ts (messages)
src/server/   index.ts (HTTP + rooms), room.ts (all game rules, server-authoritative), ws.ts (WebSocket)
src/client/   main.ts (input, canvas drawing, HUD), sound.ts (Web Audio sound effects), music.ts (day and night music),
              sprites.ts (pixel-art sprites drawn in code from letter grids, with walk frames),
              tutorial.ts (first-game steps and the first-night card), world.ts (the village background: grass, path, square, pond, cottages, trees),
              touch.ts (virtual joystick)
public/       index.html, style.css, manifest.webmanifest, sw.js (service worker), icons/ (compiled JS goes to public/js)
src/server/   store.ts (player profiles keyed by a hash of the account token)
scripts/      smoke-test.mjs, persist-test.mjs, gear-test.mjs, shield-test.mjs, haunted-test.mjs, pets-test.mjs, bots-test.mjs, bot-night.mjs, balance.mjs, lib.mjs (simulated players)
```

The prototype has **no runtime dependencies**: a small built-in WebSocket server and Canvas 2D drawing. The plan is to move to Phaser (client) and Colyseus (server) once the loop is proven fun; the message format and the server-authoritative rules are designed to carry over.

## Next

- Every roadmap item is done. The move to Phaser (client) and Colyseus (server) was skipped because the build environment could not install npm packages; it can be done where `npm install` works.
