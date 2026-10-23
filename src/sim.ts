// sim.ts — the game world in metres and seconds. No DOM, no canvas: render.ts draws it, main.ts
// feeds it input, scripts/test.mjs can drive it headless.
import { maxShields, type Vehicle } from "./vehicles";
import { spawnAhead } from "./spawn";

/** Hero-car tuning. Vehicles scale these (vehicles.ts). */
export const BASE = {
  g: 25, // m/s² down
  thrust: 41, // m/s² up while the jet fires
  maxUp: 12.5,
  maxDown: -21,
  tank: 3.4, // seconds of jet on a full tank
  recharge: 0.5, // tanks per second while driving on the road
  glide: 0.06, // tanks per second while gliding (in the air, jets off), times the vehicle's glide stat
  glideCap: 0.5, // gliding only refills up to half a tank: the road is where you fill up
  fuelPickup: 0.5, // tanks per canister
  v0: 12.5, // starting speed, m/s
  vMax: 26, // speed it approaches far down the road
  vRamp: 2400, // metres to get most of the way there
  hardLand: -15.5, // vy (m/s) below which a landing is hard
  rollTime: 0.62, // seconds per barrel roll
  rollMinAlt: 1.1, // metres off the road before a double-tap rolls
  doubleTap: 0.33, // seconds between the two taps
  cleanLand: 0.92, // radians: a landing flatter than this after a roll is clean
  crashLand: 1.2, // radians: steeper than this after a roll is a crash (barely reachable: mostly a speed loss)
  maxMult: 6,
};

export type Kind =
  | "traffic" | "cone" | "pothole" | "works" // road
  | "bird" | "drone" | "balloon" // sky
  | "fuel" | "coin" | "shieldup" | "ramp" // pickups / launch
  | "farcar"; // far-lane traffic (scenery only)

export interface Ent {
  kind: Kind;
  x: number; // left edge, metres along the road
  y: number; // bottom, metres above the road
  w: number;
  h: number;
  vx: number; // own speed (m/s, + = with traffic)
  /** per-entity variety: colour index, animation phase, bob amplitude */
  v: number;
  phase: number;
  baseY: number;
  bob: number;
  dead?: boolean;
  near?: boolean; // near-miss already counted
  magnet?: boolean; // being pulled in by the coin magnet
}

export type Ev =
  | { t: "liftoff" } | { t: "land"; hard: boolean } | { t: "fuel"; x: number; y: number }
  | { t: "crash"; x: number; y: number; kind: Kind } | { t: "shield"; x: number; y: number }
  | { t: "near"; x: number; y: number; bonus: number } | { t: "shieldup"; x: number; y: number; n: number } | { t: "empty" } | { t: "coin"; x: number; y: number; n: number }
  | { t: "launch" } | { t: "roll"; rolls: number; mult: number; bonus: number } | { t: "rollLost" }
  | { t: "style"; rolls: number; mult: number; bonus: number } | { t: "sloppy"; rolls: number };

export interface Box { x0: number; x1: number; y0: number; y1: number }

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class World {
  readonly rand: () => number;
  time = 0;
  /** car: x = centre of the car along the road, alt = wheels above the road */
  x = 0;
  alt = 0;
  vy = 0;
  speed = BASE.v0;
  onGround = true;
  hold = false;
  thrusting = false;
  fuel = 1; // 0..1 of the tank
  shields: number;
  invuln = 0; // seconds of grace after a shield pops
  coins = 0;
  crashed = false;
  crashTime = 0;
  spin = 0; // crash tumble (rad/s)
  crashRot = 0;
  airTime = 0;
  /** barrel roll: angle runs 0 -> rollTarget (a multiple of 2π) */
  roll = 0;
  rollTarget = 0;
  rollsThisAir = 0;
  lastTap = -9;
  mult = 1;
  styleCoins = 0;
  bestCombo = 0;
  groundPitch = 0;
  onRamp = false;
  ceiling = 26; // metres; main.ts sets it from the layout
  ents: Ent[] = [];
  events: Ev[] = [];
  /** spawn bookkeeping (spawn.ts) */
  nextX = 34;
  skyX = 45;
  firstRamp = false;
  lastShieldX = 0;
  roadFreeX = 0;
  lastFuelX = 0;
  startX = 0;
  god = false;
  /** home-screen attract world: no sky hazards, the car can't crash */
  demo = false;

  constructor(readonly veh: Vehicle, seed: number) {
    this.rand = rng(seed);
    this.shields = veh.shields;
  }

  get dist(): number {
    return Math.max(0, this.x - this.startX);
  }

  /** Cruise speed for the distance covered so far. */
  cruise(): number {
    const k = 1 - Math.exp(-this.dist / BASE.vRamp);
    return (BASE.v0 + (BASE.vMax - BASE.v0) * k) * this.veh.speed;
  }

  carBox(): Box {
    const v = this.veh;
    const inset = Math.min(0.45, v.len * 0.12); // forgiving: hitboxes a bit smaller than the art
    return { x0: this.x - v.len / 2 + inset, x1: this.x + v.len / 2 - inset, y0: this.alt + 0.18, y1: this.alt + v.height * 0.82 };
  }

  step(dt: number): void {
    this.time += dt;
    const v = this.veh;
    if (this.crashed) {
      this.speed *= Math.pow(0.18, dt);
      this.x += this.speed * dt;
      this.vy -= BASE.g * dt;
      this.alt += this.vy * dt;
      this.crashRot += this.spin * dt;
      if (this.alt <= 0) {
        this.alt = 0;
        this.vy = Math.abs(this.vy) > 4 ? -this.vy * 0.35 : 0;
        this.spin *= Math.pow(0.03, dt);
        // settle on the wheels or the roof, whichever is nearer
        const flat = Math.round(this.crashRot / Math.PI) * Math.PI;
        this.crashRot += (flat - this.crashRot) * Math.min(1, dt * 4);
      }
      this.crashTime += dt;
      this.moveEnts(dt);
      return;
    }

    // speed eases toward cruise (and recovers after a hard landing)
    const target = this.cruise();
    this.speed += (target - this.speed) * Math.min(1, dt * (this.speed < target ? 0.9 : 3));
    this.x += this.speed * dt;
    if (this.invuln > 0) this.invuln -= dt;

    // jet
    const wantJet = this.hold;
    const canJet = this.fuel > 0;
    const was = this.thrusting;
    this.thrusting = wantJet && canJet;
    if (wantJet && !canJet && was) this.events.push({ t: "empty" });
    if (this.thrusting) {
      this.fuel = Math.max(0, this.fuel - dt / (BASE.tank * v.tank));
      this.vy += BASE.thrust * v.thrust * dt;
      if (this.onGround) {
        this.onGround = false;
        this.onRamp = false;
        this.airTime = 0;
        this.rollsThisAir = 0;
        this.events.push({ t: "liftoff" });
      }
    }
    if (!this.onGround) {
      this.vy -= BASE.g * v.gravity * dt;
      this.vy = Math.max(BASE.maxDown * Math.sqrt(v.gravity), Math.min(BASE.maxUp, this.vy));
      this.alt += this.vy * dt;
      this.airTime += dt;
      if (!this.thrusting && this.fuel < BASE.glideCap) this.fuel = Math.min(BASE.glideCap, this.fuel + dt * BASE.glide * v.glide);
      const top = this.ceiling - v.height;
      if (this.alt > top) {
        this.alt = top;
        if (this.vy > 0) this.vy = 0;
      }
      // the roll
      if (this.roll < this.rollTarget) this.roll = Math.min(this.rollTarget, this.roll + (dt * Math.PI * 2) / BASE.rollTime);
      // touchdown: the body rests on whichever axle meets the surface first (road or ramp)
      const [gr, gf] = this.axles();
      const g = Math.max(gr, gf);
      if (this.alt <= g) {
        this.alt = g;
        this.land();
        if (this.crashed) return;
        this.onRamp = g > 0.001;
        if (this.onRamp) this.alt = (gr + gf) / 2; // landed on a ramp: ride it (and launch off its lip)
        this.groundPitch = this.onRamp ? Math.max(0, Math.atan2(gf - gr, this.axleSpan() * 2)) : 0;
      }
    } else {
      // on the road, or riding up a ramp on both axles
      const [gr, gf] = this.axles();
      if (this.onRamp && gf < gr - 0.02) {
        // the front axle has gone over the lip: launch
        this.onRamp = false;
        this.onGround = false;
        this.airTime = 0;
        this.rollsThisAir = 0;
        this.vy = Math.min(BASE.maxUp + 2, 10 + this.speed * 0.3);
        this.groundPitch = 0;
        this.events.push({ t: "launch" });
      } else {
        const g = Math.max(gr, gf);
        this.onRamp = g > 0.001;
        this.alt = (gr + gf) / 2; // the body sits between its axles; the pitch tilts it onto both
        this.vy = 0;
        this.groundPitch = this.onRamp ? Math.max(0, Math.atan2(gf - gr, this.axleSpan() * 2)) : 0;
        this.fuel = Math.min(1, this.fuel + dt * BASE.recharge * v.recharge);
      }
    }
    if (!this.onGround) this.groundPitch = 0;

    this.moveEnts(dt);
    spawnAhead(this);
    this.collide();
  }

  /** Height of the surface under x: 0, or a ramp's slope. */
  groundAt(x: number): number {
    for (const e of this.ents) if (e.kind === "ramp" && x >= e.x && x < e.x + e.w) return ((x - e.x) / e.w) * e.h;
    return 0;
  }

  /** Half the distance between the axles (metres), for the two-point ground contact. */
  private axleSpan(): number {
    return this.veh.len * 0.34;
  }

  /** Surface height under the rear and front axles. */
  axles(): [number, number] {
    const s = this.axleSpan();
    return [this.groundAt(this.x - s), this.groundAt(this.x + s)];
  }

  /** Called on every press (main.ts). Two presses close together in the air start a barrel roll. */
  tap(): void {
    if (this.crashed) return;
    const t = this.time;
    if (!this.onGround && this.alt > BASE.rollMinAlt && t - this.lastTap < BASE.doubleTap) {
      this.rollTarget += Math.PI * 2;
      this.rollsThisAir++;
      this.lastTap = -9; // a third tap doesn't chain off the same pair
      this.events.push({ t: "roll", ...this.pending()! });
      return;
    }
    this.lastTap = t;
  }

  /** What a clean landing right now would pay (null when there's no roll to bank). */
  pending(): { rolls: number; mult: number; bonus: number } | null {
    const rolls = this.rollsThisAir;
    if (rolls <= 0) return null;
    const mult = Math.min(BASE.maxMult, this.mult + rolls);
    return { rolls, mult, bonus: Math.round(3 * rolls * mult * this.veh.coinMult) };
  }

  /** How steeply the car is coming down (radians, 0 = level; negative while climbing). */
  get descent(): number {
    return Math.atan2(-this.vy, this.speed);
  }

  get rolling(): boolean {
    return this.roll < this.rollTarget;
  }

  private land(): void {
    const v = this.veh;
    const angle = Math.atan2(-this.vy, this.speed); // how steeply we come down
    const rolls = this.rollsThisAir;
    const left = this.rollTarget - this.roll;
    const vy = this.vy;
    this.vy = 0;
    this.onGround = true;
    if (rolls > 0) {
      // nearly round: let it finish (forgiving); otherwise we land on the side or roof
      if (left > Math.PI * 2 * 0.14 && !this.god) {
        this.crash(null);
        return;
      }
      if (angle > BASE.crashLand && !this.god) {
        this.crash(null);
        return;
      }
      if (angle <= BASE.cleanLand) {
        const p = this.pending()!;
        this.mult = p.mult;
        const bonus = p.bonus;
        this.coins += bonus;
        this.styleCoins += bonus;
        this.bestCombo = Math.max(this.bestCombo, this.mult);
        this.roll = this.rollTarget = 0;
        this.rollsThisAir = 0;
        this.events.push({ t: "style", rolls, mult: this.mult, bonus });
        this.events.push({ t: "land", hard: false });
      } else {
        this.roll = this.rollTarget = 0;
        this.rollsThisAir = 0;
        this.speed *= 0.72;
        this.mult = 1;
        this.events.push({ t: "sloppy", rolls });
      }
      return;
    }
    this.roll = this.rollTarget = 0;
    const hard = vy < BASE.hardLand;
    if (hard) this.speed *= 0.85;
    this.events.push({ t: "land", hard });
  }

  private moveEnts(dt: number): void {
    const behind = this.x - 40;
    if (this.veh.perk === "magnet" && !this.crashed) {
      // coins within reach drift in toward the cab
      const cx = this.x, cy = this.alt + this.veh.height / 2;
      for (const e of this.ents) {
        if (e.kind !== "coin") continue;
        const dx = cx - (e.x + e.w / 2), dy = cy - (e.y + e.h / 2);
        const d = Math.hypot(dx, dy);
        if (d > 6.5 || d < 0.01) continue;
        const sp = (22 + this.speed) * dt;
        const k = Math.min(1, sp / d);
        e.x += dx * k;
        e.baseY += dy * k;
        e.y += dy * k;
        e.bob = 0;
        e.magnet = true;
      }
    }
    for (const e of this.ents) {
      e.x += e.vx * dt;
      e.phase += dt;
      if (e.bob) e.y = e.baseY + Math.sin(e.phase * (e.kind === "balloon" ? 0.7 : 1.8) + e.v * 6) * e.bob;
      if (e.x + e.w < behind) e.dead = true;
    }
    this.ents = this.ents.filter((e) => !e.dead);
  }

  /** Collision shape(s) for an entity (metres), already shrunk to be fair. */
  static hitBoxes(e: Ent): Box[] {
    const b = (x0: number, x1: number, y0: number, y1: number): Box => ({ x0: e.x + x0, x1: e.x + x1, y0: e.y + y0, y1: e.y + y1 });
    switch (e.kind) {
      case "traffic": return [b(0.25, e.w - 0.2, 0.1, e.h * 0.55), b(e.w * 0.25, e.w * 0.8, 0.1, e.h * 0.92)];
      case "cone": return [b(0.12, e.w - 0.12, 0, e.h * 0.9)];
      case "pothole": return [b(0.35, e.w - 0.35, -0.2, 0.06)];
      case "works": return [b(0.15, e.w - 0.15, 0, e.h * 0.92)];
      case "bird": return [b(e.w * 0.2, e.w * 0.8, e.h * 0.2, e.h * 0.8)];
      case "drone": return [b(0.15, e.w - 0.15, 0.1, e.h * 0.85)];
      case "balloon": {
        // envelope (two boxes approximating the bulb) + basket
        const w = e.w;
        return [b(w * 0.12, w * 0.88, e.h * 0.42, e.h * 0.92), b(w * 0.28, w * 0.72, e.h * 0.3, e.h * 0.99), b(w * 0.4, w * 0.6, 0, e.h * 0.14)];
      }
      case "fuel": case "coin": case "shieldup": return [b(-0.15, e.w + 0.15, -0.15, e.h + 0.15)]; // generous pickups
      default: return [];
    }
  }

  private collide(): void {
    const c = this.carBox();
    for (const e of this.ents) {
      if (e.dead || e.kind === "farcar" || e.kind === "ramp") continue;
      if (e.x > c.x1 + 2 || e.x + e.w < c.x0 - 2) continue;
      const boxes = World.hitBoxes(e);
      let hit = false;
      for (const h of boxes) {
        if (e.kind === "pothole") {
          // only bites when a wheel drops into it
          if (this.onGround && this.alt < 0.05 && c.x1 > h.x0 && c.x0 < h.x1) hit = true;
        } else if (c.x1 > h.x0 && c.x0 < h.x1 && c.y1 > h.y0 && c.y0 < h.y1) hit = true;
      }
      if (e.kind === "fuel") {
        if (hit) {
          e.dead = true;
          this.fuel = Math.min(1, this.fuel + BASE.fuelPickup);
          this.events.push({ t: "fuel", x: e.x + e.w / 2, y: e.y + e.h / 2 });
        }
        continue;
      }
      if (e.kind === "shieldup") {
        if (hit) {
          e.dead = true;
          const full = this.shields >= maxShields(this.veh);
          if (full) this.coins += 10; // already full: it pays out instead
          else this.shields++;
          this.events.push({ t: "shieldup", x: e.x + e.w / 2, y: e.y + e.h / 2, n: full ? -10 : this.shields });
        }
        continue;
      }
      if (e.kind === "coin") {
        if (hit) {
          e.dead = true;
          const n = Math.max(1, Math.round(this.mult * this.veh.coinMult));
          this.coins += n;
          this.events.push({ t: "coin", x: e.x + e.w / 2, y: e.y + e.h / 2, n });
        }
        continue;
      }
      if (hit) {
        if (this.god || this.invuln > 0) continue;
        if (this.shields > 0) {
          this.shields--;
          this.invuln = 1.2;
          e.dead = true;
          this.speed *= 0.75;
          this.mult = 1;
          this.events.push({ t: "shield", x: e.x + e.w / 2, y: e.y + e.h / 2 });
          continue;
        }
        this.crash(e);
        return;
      }
      // near miss: a sky obstacle or a traffic car passing within a whisker of the car
      if (!e.near && e.kind !== "pothole" && e.x + e.w < c.x0 + 0.2) {
        e.near = true;
        const m = 0.9;
        const close = boxes.some((h) => c.x1 > h.x0 - m && c.x0 < h.x1 + m && c.y1 > h.y0 - m && c.y0 < h.y1 + m);
        if (close) {
          const bonus = this.veh.perk === "closeCalls" ? 3 : 0;
          this.coins += bonus;
          this.events.push({ t: "near", x: e.x + e.w / 2, y: e.y + e.h / 2, bonus });
        }
      }
    }
  }

  crash(e: Ent | null): void {
    if (this.rollsThisAir > 0) this.events.push({ t: "rollLost" });
    this.rollsThisAir = 0;
    this.crashed = true;
    this.thrusting = false;
    this.crashTime = 0;
    this.crashRot = 0;
    this.spin = (this.onGround ? 7 : 11) * (this.rand() < 0.5 ? -1 : 1);
    this.vy = Math.max(this.vy, 0) + 6.5;
    this.onGround = false;
    const kind = e?.kind ?? "cone";
    this.events.push({ t: "crash", x: e ? e.x + e.w / 2 : this.x, y: e ? e.y + e.h / 2 : this.alt, kind });
  }
}

/** Where an entity will be `t` seconds from now (its own motion and bob). */
function entAt(e: Ent, t: number): Ent {
  const y = e.bob ? e.baseY + Math.sin((e.phase + t) * (e.kind === "balloon" ? 0.7 : 1.8) + e.v * 6) * e.bob : e.y;
  return { ...e, x: e.x + e.vx * t, y };
}

/**
 * Dev autopilot (attract mode, recordings, soak tests). Tries "hold for k × 0.1 s, then let go"
 * for k = 0..12, simulating 1.5 s ahead, and takes the first plan that hits nothing.
 */
export function autopilot(w: World): boolean {
  const v = w.veh;
  const hz = 1.5, dt = 1 / 30;
  const threats = w.ents.filter((e) => e.kind !== "fuel" && e.kind !== "coin" && e.kind !== "shieldup" && e.kind !== "farcar" && e.kind !== "ramp" && e.x < w.x + w.speed * hz + 8 && e.x + e.w > w.x - v.len);
  const ramps = w.ents.filter((e) => e.kind === "ramp");
  const ground = (x: number) => {
    for (const r of ramps) if (x >= r.x && x < r.x + r.w) return ((x - r.x) / r.w) * r.h;
    return 0;
  };
  const score = (k: number): number => {
    let x = w.x, alt = w.alt, vy = w.vy, fuel = w.fuel, onG = w.onGround;
    for (let t = 0; t < hz; t += dt) {
      const holding = t < k * 0.1 && fuel > 0;
      if (holding) {
        fuel -= dt / (BASE.tank * v.tank);
        vy += BASE.thrust * v.thrust * dt;
        onG = false;
      }
      if (!onG) {
        vy = Math.max(BASE.maxDown, Math.min(BASE.maxUp, vy - BASE.g * v.gravity * dt));
        alt = Math.min(w.ceiling - v.height, alt + vy * dt);
        if (alt <= ground(x)) {
          alt = ground(x);
          onG = true;
          vy = 0;
        }
      } else alt = ground(x);
      x += w.speed * dt;
      const c = { x0: x - v.len / 2 + 0.2, x1: x + v.len / 2 - 0.2, y0: alt, y1: alt + v.height };
      for (const e0 of threats) {
        const e = entAt(e0, t);
        for (const h of World.hitBoxes(e)) {
          const m = 0.35;
          if (e.kind === "pothole") {
            if (onG && c.x1 > h.x0 && c.x0 < h.x1) return t;
          } else if (c.x1 > h.x0 - m && c.x0 < h.x1 + m && c.y1 > h.y0 - m && c.y0 < h.y1 + m) return t;
        }
      }
    }
    return 99;
  };
  let bestK = 0, bestT = -1;
  for (let k = 0; k <= 12; k++) {
    const t = score(k);
    if (t === 99) return k > 0;
    if (t > bestT) { bestT = t; bestK = k; }
  }
  return bestK > 0;
}
