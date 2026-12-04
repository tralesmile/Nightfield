// HTTP server: serves the client from /public and opens game connections on /ws?room=CODE.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Room } from "./room.js";
import { MAX_PLAYERS } from "../shared/config.js";
import { acceptUpgrade } from "./ws.js";
import { cleanToken, DATA_DIR } from "./store.js";

const PORT = Number(process.env.PORT ?? 3000);
const PUBLIC_DIR = resolve(fileURLToPath(new URL("../../public", import.meta.url)));
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ttf": "font/ttf",
  ".json": "application/json",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
};

const rooms = new Map<string, Room>();

function roomCode(raw: string | null): string {
  const code = (raw ?? "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, 10);
  return code || quickPlayCode();
}

/** Public villages are the ones named PUBLIC-<n>; every other code is private (not listed). */
const isPublic = (code: string) => /^PUBLIC-\d+$/.test(code);

function publicRooms(): { code: string; players: number; max: number; phase: string }[] {
  const list = [...rooms.values()]
    .filter((r) => isPublic(r.code))
    .map((r) => ({ code: r.code, players: r.humanCount, max: MAX_PLAYERS, phase: r.phaseName }));
  // there is always at least one public village with room in it
  if (!list.some((r) => r.players < MAX_PLAYERS)) list.push({ code: quickPlayCode(), players: 0, max: MAX_PLAYERS, phase: "day" });
  return list.sort((a, b) => Number(a.code.slice(7)) - Number(b.code.slice(7)));
}

/** Quick play: the lowest-numbered public village with a free place (PUBLIC-1, PUBLIC-2, ...). */
function quickPlayCode(): string {
  for (let n = 1; ; n++) {
    const r = rooms.get(`PUBLIC-${n}`);
    if (!r || r.humanCount < MAX_PLAYERS) return `PUBLIC-${n}`;
  }
}

function json(res: import("node:http").ServerResponse, body: unknown): void {
  // the village list is public, and the phone and desktop apps load the page from local files,
  // so any origin may read it (no cookies or credentials are involved)
  res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") return json(res, { ok: true, rooms: rooms.size });
  if (url.pathname === "/api/rooms") return json(res, { rooms: publicRooms() });
  if (url.pathname === "/api/quickplay") return json(res, { code: quickPlayCode() });
  const rel = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(file);
    res.writeHead(200, {
      "content-type": TYPES[extname(file)] ?? "application/octet-stream",
      "cache-control": "no-cache",
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" }).end("Not found");
  }
});

server.on("upgrade", (req, sock) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname !== "/ws") {
    sock.destroy();
    return;
  }
  const socket = acceptUpgrade(req, sock);
  if (!socket) return;
  const code = roomCode(url.searchParams.get("room"));
  // The first message must be a join; the room decides the rest.
  socket.onMessage = (text) => {
    let name = "";
    let token = "";
    try {
      const msg = JSON.parse(text) as { t?: string; name?: string; token?: string };
      if (msg.t !== "join") return;
      name = String(msg.name ?? "");
      token = cleanToken(msg.token);
    } catch {
      return;
    }
    // one account plays in one village at a time
    for (const [c, r] of rooms) if (c !== code) r.kick(token);
    let room = rooms.get(code);
    if (!room) {
      room = new Room(code, () => rooms.delete(code));
      rooms.set(code, room);
    }
    room.join(socket, name, token);
  };
});

// save every farm before the server stops (Ctrl+C, or the host restarting it)
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    for (const room of rooms.values()) room.saveAll();
    process.exit(0);
  });
}

server.listen(PORT, () => {
  console.log(`Nightfield running on http://localhost:${PORT}${process.env.FAST === "1" ? " (FAST mode)" : ""}, saving to ${DATA_DIR}`);
});
