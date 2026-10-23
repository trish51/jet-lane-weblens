// vehicles.ts — the garage. Every vehicle is an original design; stats are multipliers on the
// hero car so tuning stays in one place (sim.ts BASE).

export type VehicleId = "hero" | "scooter" | "minibus" | "icecream" | "lorry";

export interface Vehicle {
  id: VehicleId;
  name: string;
  blurb: string;
  price: number;
  /** body length and height in metres (wheel bottom to roof), depth = width seen in a roll */
  len: number;
  height: number;
  depth: number;
  /** handling, all relative to the hero (1 = same) */
  speed: number; // cruise speed
  thrust: number; // jet push
  gravity: number; // how fast it falls
  tank: number; // seconds of jet
  recharge: number; // tank refill on the road
  glide: number; // slow refill while gliding (×BASE.glide)
  coinMult: number;
  shields: number; // hits it survives
  /** paint, used by the code-drawn art and the roll's roof/underside faces */
  body: string;
  bodyDark: string;
  accent: string;
}

export const VEHICLES: Vehicle[] = [
  {
    id: "hero", name: "Rosso Jet", blurb: "Balanced. The all-rounder.", price: 0,
    len: 4.6, height: 1.16, depth: 1.98,
    speed: 1, thrust: 1, gravity: 1, tank: 1, recharge: 1, glide: 1, coinMult: 1, shields: 0,
    body: "#d4141c", bodyDark: "#8c0a10", accent: "#262a33",
  },
  {
    id: "scooter", name: "Zip Scoot", blurb: "Light and quick to recharge. Small tank.", price: 150,
    len: 2.0, height: 1.62, depth: 0.8,
    speed: 1.04, thrust: 1.12, gravity: 1.05, tank: 0.62, recharge: 2.1, glide: 1.5, coinMult: 1, shields: 0,
    body: "#7fcfc0", bodyDark: "#3f9c8c", accent: "#f2efe6",
  },
  {
    id: "icecream", name: "Choc Top", blurb: "Slow, but every coin counts ×1.5.", price: 400,
    len: 4.8, height: 2.45, depth: 2.0,
    speed: 0.9, thrust: 0.95, gravity: 0.95, tank: 1.1, recharge: 1, glide: 0.9, coinMult: 1.5, shields: 0,
    body: "#ffe3ef", bodyDark: "#f28ab2", accent: "#7b4b2a",
  },
  {
    id: "lorry", name: "Big Haul", blurb: "Heavy. Shrugs off one hit.", price: 800,
    len: 6.2, height: 2.6, depth: 2.3,
    speed: 0.97, thrust: 0.92, gravity: 1.12, tank: 1.25, recharge: 0.9, glide: 0.8, coinMult: 1, shields: 1,
    body: "#3a86ff", bodyDark: "#1f4fa8", accent: "#e9eef5",
  },
  {
    id: "minibus", name: "Sky Shuttle", blurb: "Floats down slowly. Huge tank. The top prize.", price: 1500,
    len: 5.0, height: 2.3, depth: 2.0,
    speed: 0.95, thrust: 0.9, gravity: 0.78, tank: 1.4, recharge: 0.85, glide: 0.5, coinMult: 1, shields: 0,
    body: "#ffb000", bodyDark: "#c27c00", accent: "#3a86ff",
  },
];

export const vehicle = (id: string): Vehicle => VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
