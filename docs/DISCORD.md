# Nightfield as a Discord Activity

Discord Activities are web games that run inside Discord voice channels, in an iframe served through Discord's proxy at `https://<application id>.discordsays.com`. Nightfield already works there: it has no external scripts, uses relative URLs for everything, and turns the activity instance into a shared village.

## How the game behaves inside Discord

- Discord opens the activity with `instance_id`, `channel_id`, `guild_id` and `frame_id` in the URL. The client hashes the instance id into a village code like `DC-15O7ZHE`, so everyone who joins the same activity plays in the same village.
- The home screen hides the public village list, private villages and the Invite button: players invite friends with Discord's own activity invite.
- The entry page is `public/discord.html` (it forwards to the main page with `embed=discord`). The main page `/` also detects `frame_id`, so either entry point works.
- Farms are saved per browser token, as on the web. Discord's desktop and mobile apps keep localStorage per app, so a player keeps their farm between sessions on the same device.

## Set it up (needs a Discord account; nothing secret goes in this repo)

1. Host the game on HTTPS first (see "Hosting it online" in the README), for example `https://nightfield.fly.dev`.
2. Go to https://discord.com/developers/applications, create an application, open **Activities > Getting Started** and enable Activities.
3. In **Activities > URL Mappings**, map the root prefix `/` to your host without `https://` (for example `nightfield.fly.dev`). The WebSocket (`/ws`), the API (`/api/...`) and the page all go through this one mapping.
4. In **Activities > Settings**, set the entry point to `/discord.html` (or leave `/`), and pick the platforms (desktop, mobile).
5. In Discord, turn on Developer Mode (User Settings > Advanced). Join a voice channel in a server where you are allowed to add the app, open the Activity launcher (the rocket button) and start Nightfield. Friends in the voice channel can join the same activity.
6. To publish it for everyone, follow Discord's Activity review (app verification, age rating, privacy policy and terms URLs).

## Optional: the Embedded App SDK (usernames, avatars, Discord's handshake)

The game runs without Discord's SDK, so players type a name. To use Discord names and avatars and complete Discord's recommended `ready()` handshake, add the official SDK once `npm install` works in your build environment:

1. `npm install @discord/embedded-app-sdk` and bundle the client (the SDK is an npm module; the plain `tsc` build in this repo does not bundle packages, so add esbuild or Vite).
2. In the client, when `inDiscord` is true:

   ```ts
   import { DiscordSDK } from "@discord/embedded-app-sdk";
   const sdk = new DiscordSDK(DISCORD_CLIENT_ID); // the public application id, not a secret
   await sdk.ready();
   const { code } = await sdk.commands.authorize({ client_id: DISCORD_CLIENT_ID, response_type: "code", state: "", prompt: "none", scope: ["identify"] });
   const { access_token } = await (await fetch("/api/discord/token", { method: "POST", body: JSON.stringify({ code }) })).json();
   const auth = await sdk.commands.authenticate({ access_token });
   // use auth.user.global_name ?? auth.user.username as the player name, and auth.user.id as a stable account key
   ```

3. On the server, add `POST /api/discord/token` that exchanges the code at `https://discord.com/api/oauth2/token` using `DISCORD_CLIENT_ID` and `DISCORD_CLIENT_SECRET` from environment variables. Copy `.env.example` to `.env` for local runs; `.env` is gitignored. **Never commit the client secret.** On Render or Fly, set it as a secret (`fly secrets set DISCORD_CLIENT_SECRET=...`).
4. Add a URL mapping for any other host the client calls. The game calls none today.
