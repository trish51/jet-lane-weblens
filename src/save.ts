// save.ts — the player's save, kept with Snapchat's Persistent Storage (snap.ts) and mirrored
// to localStorage. Nothing is written before the first read has answered.
import * as snap from "./snap";
import { VEHICLES, type VehicleId } from "./vehicles";

export interface Save {
  v: 1;
  coins: number;
  unlocked: VehicleId[];
  selected: VehicleId;
  best: number; // metres
  /** a score has reached the Snapchat leaderboard (the Leaderboard buttons unlock) */
  boardSent: boolean;
  stats: { runs: number; metres: number; coinsEarned: number; rolls: number; cleanRolls: number; bestCombo: number; nearMisses: number };
  settings: { muted: boolean; coached: boolean; seenHelp: boolean; hints: string[] };
}

export const fresh = (): Save => ({
  v: 1,
  coins: 0,
  unlocked: ["hero"],
  selected: "hero",
  best: 0,
  boardSent: false,
  stats: { runs: 0, metres: 0, coinsEarned: 0, rolls: 0, cleanRolls: 0, bestCombo: 1, nearMisses: 0 },
  settings: { muted: false, coached: false, seenHelp: false, hints: [] },
});

export let save: Save = fresh();
let ready = false;
let dirty = false;

export const saveReady = (): boolean => ready;

/** Reads the save once (call at boot). A missing or older save is merged onto the defaults. */
export async function loadSave(ignore: boolean): Promise<void> {
  const loaded = ignore ? null : await snap.loadSave<Partial<Save>>();
  if (loaded && loaded.v === 1) {
    const f = fresh();
    save = {
      ...f,
      ...loaded,
      stats: { ...f.stats, ...loaded.stats },
      settings: { ...f.settings, ...loaded.settings },
      unlocked: (loaded.unlocked ?? f.unlocked).filter((id) => VEHICLES.some((v) => v.id === id)),
    } as Save;
    if (!save.unlocked.includes("hero")) save.unlocked.unshift("hero");
    if (!save.unlocked.includes(save.selected)) save.selected = "hero";
  }
  ready = true;
  if (dirty) persist(); // something changed while the read was in flight
}

/** Save now (on every change, and when the Lens is hidden). */
export function persist(): Promise<boolean> {
  if (!ready) {
    dirty = true;
    return Promise.resolve(false);
  }
  dirty = false;
  return snap.writeSave(save);
}
