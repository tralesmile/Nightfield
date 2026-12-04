// HTTP server: serves the client from /public and opens game connections on /ws?room=CODE.

import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Room } from "./room.js";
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
  ".json": "application/json",
  ".ico": "image/x-icon",
};

const rooms = new Map<string, Room>();

function roomCode(raw: string | null): string {
  const code = (raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return code || "PUBLIC";
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  if (url.pathname === "/health") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    return;
  }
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
