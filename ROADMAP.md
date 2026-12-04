# Nightfield roadmap

The hourly build task works through this list from the top. Each run completes as many items as it can, tests them, ticks them here, and pushes to `dev` then `main`.

Rules for every item: keep `npm run build` passing, keep `node scripts/smoke-test.mjs` passing (extend it for new rules), look at the game in a browser screenshot after visual changes, and keep the server authoritative (clients only send inputs).

## Milestone 2: make it fun

- [x] Villager NPCs: 10 to 14 sleepwalking villagers at night (wandering along the path and between plots) that raiders can blend in with; raiders get an "act like a villager" disguise option
- [x] Traps bought at the shop by day: bear trap (stops a raider 3 seconds), noise chime (pings the plot owner's screen when a raider passes)
- [x] Guard dog item: barks (on-screen ripple + sound) when a raider comes within range of your plot
- [x] Crop mutations: add Frozen (x3) and Glowing (x5) alongside Golden, with a collection book panel listing every crop and mutation found
- [x] Seed shop restock: shop offers a random 3 of the 5 seeds, restocking every 5 minutes (scaled in FAST mode), rarer seeds appear less often
- [x] Sound effects with the Web Audio API (no files needed): plant, harvest, sell, steal, catch, bark, dawn jingle; a mute button
- [x] Balance pass: tune crop values, steal cap and lantern size from the smoke test and bot games; write the numbers in README

## Milestone 3: persistence

- [x] Player accounts without passwords: a random secret token stored in localStorage, sent on join, so the same player gets the same farm back
- [x] Save farms, coins, basket, collection book and level to a JSON file store on the server (data/ folder, gitignored), loaded on join and saved every minute and on leave
- [x] Offline growth: crops keep growing while the player is away, capped at 8 hours
- [x] Farmer level and XP (harvest, sell, steal, catch); levels unlock seeds and disguises
- [x] Anti-griefing: players under level 5 cannot be raided; reconnecting within 60 seconds keeps your place in the night (shield applies to raiders of level 5+, so new players can still raid each other and bots still raid everyone; otherwise a fresh village would have no night game)

## Milestone 4: look and launch

- [x] Pixel-art style: draw every sprite (players, crops, props, stations, trees, villagers) as small pixel-art images generated in code onto offscreen canvases, with walk animation frames
- [x] Day/night transitions: dusk and dawn colour fades, fireflies at night, simple weather (rain doubles growth)
- [x] Home screen: create village, join by code, list public villages with player counts
- [x] Public servers: rooms named PUBLIC-1, PUBLIC-2... auto-fill up to 8 players
- [x] Cosmetics shop (hats, outfit colours, plot fences) bought with coins; nothing that wins a night
- [x] Deployment files: Dockerfile, render.yaml or fly.toml, and a README section on hosting it online for free or cheap (partly: the Docker image was not built here because no Docker daemon was available; the production file layout was tested by running the built server from a copy. Needs the user to pick a host and deploy)
- [x] Discord Activity build notes and an embedded-app entry page (no secrets committed) (partly: needs user to create the Discord application, set the URL mapping and test it in a voice channel; the optional SDK login needs npm installs and a bundler)

## Milestone 5: platforms and modes

- [x] Mobile polish: virtual joystick, larger buttons, portrait and landscape layouts, PWA manifest and icons so it installs to the home screen
- [x] Capacitor config for Android and iOS (config files and README steps; no store accounts needed) (partly: the native android/ and ios/ projects need the user to run `npx cap add` with npm installs, Android Studio or Xcode; the app build was tested by serving mobile/www from another origin against the game server)
- [x] Electron wrapper for a Steam/desktop build (main.js, README steps) (partly: Electron itself could not be installed here, so the window was not opened; the app:// file server was tested with a stub. Needs the user to run `npm install` in desktop/ and, for Steam, a Steamworks account)
- [x] Haunted Harvest night mode: one secret ghost sabotages crops, the village votes at dawn
- [x] Pet Chase night mode: raiders hide as farm animals among real animals in pens
- [x] Move client to Phaser and server to Colyseus if npm installs are available in the build environment; otherwise skip this item and note why (skipped: npm installs are blocked in the build environment, so the game stays dependency-free on Canvas 2D and the built-in WebSocket server. The message format and server-authoritative rules are kept ready for the move: run `npm install phaser colyseus` where the registry is reachable)

## Milestone 6: look and feel

- [x] Layout fixes: keyboard help bar fades out after the first minute; phone seed list folds into one row of seed icons; the same toast never stacks twice; no stray mark before the level badge
- [x] Living world: grass with tile variants, flowers, tufts and dirt spots (no checkerboard); decorations (cottages, a pond, a well, flower beds, rocks, fence lines, trees between plots, a village square); hiding props placed where they make sense (bales by pens and plots, barrels by stalls, pumpkins in patches)
- [x] Plots and crops: raised soil rows with shading, wooden border and shadow; four growth stages (seed, sprout, leafy, ripe) with a small pop when a crop changes stage
- [x] Characters: bigger, clearer farmer sprites, idle bob, a tool swing when planting or harvesting, hats and outfits that read at a glance
- [x] Night lighting: a light map with soft warm lantern beams, pools of light from ripe crops and market lamps, a blue moonlit colour grade, and rain splashes on the ground
- [x] Juice: floating +coins and +XP numbers, a burst when harvesting, screen shake and flash on a catch, dust when running
- [x] Pixel font for the HUD and buttons, generated in code (no font downloads)
- [x] First-game tutorial: short steps for the first day and an explanation before the first night
- [x] Background music for day and night, generated with Web Audio, following the mute button
- [x] Spectator view for caught raiders: follow other players until dawn instead of waiting
- [x] Bots fill small villages so two friends still get a full night (bots leave when real players join)
- [x] Hosting walkthrough: a step-by-step guide to put the game online (partly: docs/HOSTING.md is written; needs the user to create the Render account and deploy)

## Final polish

- [x] Final bug-fix pass: every test script passes, desktop and phone screenshots checked by day, by night and with the book open; chat is limited to one message a second per player, and a WebSocket message split into many fragments can no longer grow past the 64 KB limit (both covered by the smoke test)
