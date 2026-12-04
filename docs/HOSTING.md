# Put Nightfield online: step by step

This guide gets the game running at a public web address that you can send to friends. It takes
about 15 minutes and needs no command line. It uses **Render**, which builds the game straight from
this GitHub repository. For other hosts (Fly.io, Docker, a home server) see "Hosting it online" in
the [README](../README.md#hosting-it-online).

## What you need

- A GitHub account that can see this repository (you have one).
- A Render account. It is free to create. A paid plan is only needed if farms must survive updates.

## 1. Create a Render account

1. Go to [render.com](https://render.com) and choose **Get Started**.
2. Sign up with **GitHub**. When GitHub asks which repositories Render may see, pick
   **Only select repositories** and choose `Nightfield` (it is private, so Render needs this).

## 2. Choose free or paid

| | Free | Starter (about $7 a month) |
|---|---|---|
| Players can join | yes | yes |
| Farms and coins saved | only until the next update or restart | yes, on a 1 GB disk |
| Always awake | no: it sleeps after 15 minutes alone and takes about a minute to wake | yes |

Start free to try it with friends. Move to Starter when people want to keep their farms.

## 3a. Free: create a web service

1. In the Render dashboard choose **New > Web Service**.
2. Pick the `Nightfield` repository and the `main` branch.
3. Fill in:
   - **Name:** `nightfield` (this becomes part of the address)
   - **Language / Runtime:** `Docker` (Render finds the `Dockerfile` by itself)
   - **Instance type:** `Free`
4. Open **Advanced** and set **Health Check Path** to `/health`.
5. Choose **Deploy Web Service**.

## 3b. Starter: use the blueprint (saves survive)

1. In the Render dashboard choose **New > Blueprint**.
2. Pick the `Nightfield` repository. Render reads `render.yaml`: one web service on the Starter plan
   with a 1 GB disk mounted at `/data`, where the player saves go.
3. Choose **Apply**, and confirm the plan when asked.

## 4. Wait for the first build

The first build takes 3 to 6 minutes. The log ends with
`Nightfield running on http://localhost:3000`. The address of your game is shown at the top of the
page, for example `https://nightfield-ab12.onrender.com`.

Check it: open the address and add `/health` at the end. It should show `{"ok":true,"rooms":0}`.

## 5. Play and invite

- Open the address, type a name and choose **Quick play**, or **Create a private village** and use
  the **Invite** button to copy a link for your friends.
- On phones, the home screen offers **Install on this device** (Android) or Share > Add to Home
  Screen (iPhone), so the game opens like an app.

## 6. Updates

Render redeploys by itself whenever the `main` branch changes. The hourly build task pushes to
`main`, so every finished roadmap item goes live a few minutes later. Turn off **Auto-Deploy** in the
service settings if you would rather deploy by hand with **Manual Deploy**.

A redeploy restarts the server: games in progress end and everyone reconnects to a new village.
On Starter the farms come back; on Free they reset.

## 7. Optional extras

- **Your own domain:** service **Settings > Custom Domains**, then add the DNS record Render shows.
- **Phone and desktop apps:** the apps need this server's address. Build them with
  `NIGHTFIELD_SERVER=https://<your address> npm run build:mobile` (see the README sections on
  Capacitor and Electron).
- **Discord Activity:** see [DISCORD.md](DISCORD.md); its URL mapping points at this address.

## If something goes wrong

- **The build fails at `npm install`:** open the log; a network hiccup on Render's side usually
  clears with **Manual Deploy > Clear build cache & deploy**.
- **The page loads but says it cannot connect:** make sure you opened the `https://` address. The
  game connects back over a secure WebSocket on the same address, which Render supports out of the
  box.
- **Players lose their farms after an update:** that is the Free plan. Switch to Starter (3b) so the
  saves live on the disk.
- **The first visit takes a minute:** the Free plan was asleep. Starter stays awake.
