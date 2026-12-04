// Messages between client and server (JSON over WebSocket).

import type { DisguiseKind, GearKind, NightMode, PropKind } from "./config.js";

export type Phase = "day" | "night" | "dawn";
export type Weather = "clear" | "rain";
/** "ghost" is only ever sent to the ghost themself: everyone else sees a farmer. */
export type Role = "none" | "farmer" | "raider" | "ghost";

export interface Item {
  crop: number; // index into CROPS
  value: number;
  mut: number; // index into MUTATIONS (0 = plain)
  grower: string; // name of the player who grew it
}

export interface PlayerView {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  face: number; // radians
  role: Role;
  disguise: DisguiseKind | null;
  moving: boolean;
  carrying: number;
  caught: boolean;
  stuck: boolean; // held by a bear trap
  plot: number; // -1 for bots
  bot: boolean;
  level: number;
  /** Cosmetics worn: hat id, shirt colour, fence id ("" for none). */
  hat: string;
  outfit: string;
  fence: string;
  away?: 1; // connection lost: waiting up to 60 s for them to come back
  ecto?: 1; // Haunted Harvest: this farmer glows green in your lantern (they just withered a crop)
}

/** [plot, tile, cropIndex, progress 0-100 (-1 = withered by the ghost), mutation index (0 until ripe)] */
export type CropView = [number, number, number, number, number];

/** [x, y, face*100, moving 0/1] */
export type VillagerView = [number, number, number, number];

/** [x, y, face*100, moving 0/1, index into ANIMAL_KINDS] */
export type AnimalView = [number, number, number, number, number];

export interface PropView { x: number; y: number; kind: PropKind; owner: string | null }

/** Traps are only sent to their owner until they snap shut. */
export interface GearView { k: GearKind; x: number; y: number; plot: number; mine?: 1; sprung?: 1 }

export interface MeView {
  coins: number;
  inv: Item[];
  seed: number;
  seeds: number[]; // seed pouch: how many seeds of each crop you carry
  pocket: { trap: number; chime: number };
  owned: Record<string, number>; // shop item id -> how many you have (placed + in pocket)
  book: string[]; // collection book: "crop:mutation" keys you have found
  xp: number;
  wardrobe: string[]; // cosmetic ids you own
  haunt?: { cd: number; left: number }; // the ghost only: seconds until the next wither, withers left
  vote?: string; // Haunted Harvest dawn: who you voted for ("" = nobody yet)
}

export type ServerMsg =
  | { t: "welcome"; id: string; room: string; token: string }
  | { t: "reject"; reason: string }
  | {
      t: "state";
      phase: Phase;
      timeLeft: number;
      phaseLen: number; // seconds this phase lasts in total (for dusk and dawn fades)
      weather: Weather;
      night: number;
      players: PlayerView[];
      crops: CropView[];
      props: PropView[];
      villagers: VillagerView[];
      animals: AnimalView[];
      gear: GearView[];
      shop: { stock: number[]; restock: number }; // crop indices on sale, seconds to the next restock
      mode: NightMode; // tonight's mode (or the last night's, by day)
      votes?: Record<string, number>; // Haunted Harvest dawn: player id -> votes so far
      me: MeView;
    }
  | { t: "chat"; from: string; color: string; text: string }
  | { t: "event"; text: string; big?: boolean }
  /** A one-off effect: a ripple on screen and a sound. */
  | { t: "fx"; kind: FxKind; x: number; y: number };

/** Effects with a sound; bark, chime and trap also draw a ripple. */
export type FxKind = "bark" | "chime" | "trap" | "plant" | "harvest" | "sell" | "steal" | "catch" | "buy" | "level" | "wither" | "exorcise";

export type ClientMsg =
  | { t: "join"; name: string; token?: string } // token: the secret account token kept in localStorage
  | { t: "input"; dx: number; dy: number }
  | { t: "act" }
  | { t: "disguise"; kind?: "prop" | "villager" }
  | { t: "seed"; i: number }
  | { t: "bale" }
  | { t: "buy"; item: string; n?: number } // item is a shop item id or "seed:<crop index>"
  | { t: "place"; kind: "trap" | "chime" }
  | { t: "cosmetic"; id: string } // buy (at the shop, by day) or wear / take off a cosmetic
  | { t: "leave" } // leaving on purpose (closing the page): save now, no reconnect wait
  | { t: "vote"; id: string } // Haunted Harvest dawn: who you think the ghost is ("" takes your vote back)
  | { t: "chat"; text: string };
