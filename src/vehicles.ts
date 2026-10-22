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
    len: 4.4, height: 1.25, depth: 1.95,
    speed: 1, thrust: 1, gravity: 1, tank: 1, recharge: 1, coinMult: 1, shields: 0,
    body: "#e8262f", bodyDark: "#9e1219", accent: "#ffd23f",
  },
  {
    id: "scooter", name: "Zip Scoot", blurb: "Light and quick to recharge. Small tank.", price: 150,
    len: 2.1, height: 1.55, depth: 0.8,
    speed: 1.04, thrust: 1.12, gravity: 1.05, tank: 0.62, recharge: 2.1, coinMult: 1, shields: 0,
    body: "#2ec4b6", bodyDark: "#178a80", accent: "#fff3b0",
  },
  {
    id: "minibus", name: "Sky Shuttle", blurb: "Heavy. Floats down slowly. Big tank.", price: 400,
    len: 5.0, height: 2.3, depth: 2.0,
    speed: 0.95, thrust: 0.9, gravity: 0.72, tank: 1.55, recharge: 0.85, coinMult: 1, shields: 0,
    body: "#ffb000", bodyDark: "#c27c00", accent: "#3a86ff",
  },
  {
    id: "icecream", name: "Choc Top", blurb: "Slow, but every coin counts ×1.5.", price: 750,
    len: 4.8, height: 2.45, depth: 2.0,
    speed: 0.9, thrust: 0.95, gravity: 0.95, tank: 1.1, recharge: 1, coinMult: 1.5, shields: 0,
    body: "#ffe3ef", bodyDark: "#f28ab2", accent: "#7b4b2a",
  },
  {
    id: "lorry", name: "Big Haul", blurb: "Heavy. Shrugs off one hit.", price: 1200,
    len: 6.2, height: 2.6, depth: 2.3,
    speed: 0.97, thrust: 0.92, gravity: 1.12, tank: 1.25, recharge: 0.9, coinMult: 1, shields: 1,
    body: "#3a86ff", bodyDark: "#1f4fa8", accent: "#e9eef5",
  },
];

export const vehicle = (id: string): Vehicle => VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
