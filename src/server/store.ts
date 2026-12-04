// Player profiles: everything a farmer keeps between visits, keyed by their secret token.
// No passwords: the browser makes a random token, keeps it in localStorage and sends it on join.

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Item } from "../shared/types.js";

export interface SavedCrop { tile: number; type: number; growth: number; mut: number; bonus: number; withered?: boolean }

export interface Profile {
  v: 1;
  name: string;
  coins: number;
  seeds: number[];
  seed: number;
  inv: Item[];
  book: string[];
  pocket: { trap: number; chime: number };
  dog: boolean;
  bales: number;
  farm: SavedCrop[];
  xp: number;
  wardrobe?: string[]; // cosmetics owned
  wearing?: { hat: string; outfit: string; fence: string };
  savedAt: number; // ms since epoch, for offline growth
}

const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;

/** Returns the client's token if it looks valid, otherwise a fresh one. */
export function cleanToken(raw: unknown): string {
  const t = typeof raw === "string" ? raw : "";
  return TOKEN_RE.test(t) ? t : randomBytes(16).toString("hex");
}

/** The id a profile is stored under: a hash, so the store never holds the secret itself. */
export function profileId(token: string): string {
  return createHash("sha256").update(token).digest("hex").slice(0, 32);
}

/** Profiles live as one JSON file per player in DATA_DIR/players (default: the project's data/ folder). */
export const DATA_DIR = resolve(process.env.DATA_DIR ?? fileURLToPath(new URL("../../data", import.meta.url)));
const PLAYERS_DIR = join(DATA_DIR, "players");
const fileFor = (token: string) => join(PLAYERS_DIR, `${profileId(token)}.json`);

// Fallback: kept in memory (until a restart) if the disk cannot be written.
const memory = new Map<string, Profile>();
let diskOk = true;

export function loadProfile(token: string): Profile | null {
  if (diskOk) {
    try {
      const p = JSON.parse(readFileSync(fileFor(token), "utf8")) as Profile;
      if (p && p.v === 1) return p;
    } catch { /* no save yet, or unreadable */ }
  }
  return memory.get(profileId(token)) ?? null;
}

export function saveProfile(token: string, profile: Profile): void {
  if (!diskOk) { memory.set(profileId(token), profile); return; }
  try {
    mkdirSync(PLAYERS_DIR, { recursive: true });
    const file = fileFor(token);
    // write then rename, so a crash never leaves half a file
    writeFileSync(`${file}.tmp`, JSON.stringify(profile));
    renameSync(`${file}.tmp`, file);
  } catch (e) {
    diskOk = false;
    memory.set(profileId(token), profile);
    console.warn(`Cannot save to ${DATA_DIR}; profiles are kept in memory only.`, (e as Error).message);
  }
}
