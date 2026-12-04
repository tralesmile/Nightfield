// Messages between client and server (JSON over WebSocket).

import type { DisguiseKind, PropKind } from "./config.js";

export type Phase = "day" | "night" | "dawn";
export type Role = "none" | "farmer" | "raider";

export interface Item {
  crop: number; // index into CROPS
  value: number;
  mut: boolean;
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
  plot: number; // -1 for bots
  bot: boolean;
}

/** [plot, tile, cropIndex, progress 0-100, mutated 0/1] */
export type CropView = [number, number, number, number, number];

/** [x, y, face*100, moving 0/1] */
export type VillagerView = [number, number, number, number];

export interface PropView { x: number; y: number; kind: PropKind; owner: string | null }

export interface MeView {
  coins: number;
  inv: Item[];
  seed: number;
}

export type ServerMsg =
  | { t: "welcome"; id: string; room: string }
  | { t: "reject"; reason: string }
  | {
      t: "state";
      phase: Phase;
      timeLeft: number;
      night: number;
      players: PlayerView[];
      crops: CropView[];
      props: PropView[];
      villagers: VillagerView[];
      me: MeView;
    }
  | { t: "chat"; from: string; color: string; text: string }
  | { t: "event"; text: string; big?: boolean };

export type ClientMsg =
  | { t: "join"; name: string }
  | { t: "input"; dx: number; dy: number }
  | { t: "act" }
  | { t: "disguise"; kind?: "prop" | "villager" }
  | { t: "seed"; i: number }
  | { t: "bale" }
  | { t: "chat"; text: string };
