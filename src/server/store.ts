// Player profiles: everything a farmer keeps between visits, keyed by their secret token.
// No passwords: the browser makes a random token, keeps it in localStorage and sends it on join.

import { createHash, randomBytes } from "node:crypto";
import type { Item } from "../shared/types.js";

export interface SavedCrop { tile: number; type: number; growth: number; mut: number; bonus: number }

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

const memory = new Map<string, Profile>();

export function loadProfile(token: string): Profile | null {
  return memory.get(profileId(token)) ?? null;
}

export function saveProfile(token: string, profile: Profile): void {
  memory.set(profileId(token), profile);
}
