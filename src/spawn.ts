// spawn.ts — lays the course out ahead of the car, one pattern at a time. Each pattern has its own
// stretch of road, so hazards never stack into something unfair; difficulty (0..1) grows with
// distance: shorter gaps, more birds per flock, more drones.
// clearLanes() then keeps the sky out of the way of every road hazard's hop and every ramp's jump.
import { World, BASE, type Ent, type Kind } from "./sim";
import { SHIELD_TEST } from "./config";

const AHEAD = 70; // metres past the car that are always populated

export const SIZES: Record<Kind, [number, number]> = {
  traffic: [4.3, 1.55],
  cone: [0.6, 0.85],
  pothole: [1.9, 0.12],
  works: [2.8, 1.3],
  bird: [1.55, 1.0],
  drone: [1.9, 0.7],
  balloon: [5.6, 8.6],
  fuel: [0.85, 1.05],
  shieldup: [1.5, 1.5],
  coin: [0.7, 0.7],
  ramp: [7, 2.2],
  farcar: [4.3, 1.55],
};

function add(w: World, kind: Kind, x: number, y: number, extra: Partial<Ent> = {}): Ent {
  const [ew, eh] = SIZES[kind];
  const e: Ent = { kind, x, y, w: ew, h: eh, vx: 0, v: w.rand(), phase: w.rand() * 10, baseY: y, bob: 0, ...extra };
  if (extra.y === undefined) e.baseY = y;
  w.ents.push(e);
  return e;
}

const between = (w: World, a: number, b: number) => a + (b - a) * w.rand();
let skyFloor = 2.5;

type Pattern = (w: World, x: number, d: number) => number; // returns the length used

const road: Record<string, Pattern> = {
  cones(w, x, d) {
    const n = 2 + (d > 0.35 ? 1 : 0) + (d > 0.75 && w.rand() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) add(w, "cone", x + i * 1.35, 0);
    return n * 1.35;
  },
  pothole(w, x, d) {
    add(w, "pothole", x, 0);
    if (d > 0.3 && w.rand() < 0.5) {
      add(w, "pothole", x + 4.2, 0);
      return 6.1;
    }
    return 1.9;
  },
  works(w, x) {
    add(w, "cone", x, 0);
    add(w, "cone", x + 1.5, 0);
    add(w, "works", x + 3.0, 0);
    add(w, "cone", x + 6.2, 0);
    return 6.8;
  },
  traffic(w, x) {
    const vx = between(w, 4.5, 7.5);
    add(w, "traffic", x, 0, { vx, v: w.rand() });
    // it keeps driving away from us: keep the road clear to where we'll catch it
    const eta = (x - w.x) / Math.max(3, w.speed - vx);
    w.roadFreeX = x + 4.3 + vx * eta + 8;
    return 4.3;
  },
};

/** A row of coins along a curve: f(t) for t in 0..1 gives [x, y]. */
function coinPath(w: World, n: number, f: (t: number) => [number, number]): void {
  for (let i = 0; i < n; i++) {
    const [x, y] = f(n === 1 ? 0.5 : i / (n - 1));
    add(w, "coin", x - 0.35, Math.max(0.25, Math.min(w.ceiling - 1.2, y)));
  }
}

/** An arc of coins hopping over a stretch of road (x0..x1), peaking at `peak` metres. */
function coinArc(w: World, x0: number, x1: number, peak: number): void {
  const n = Math.max(4, Math.round((x1 - x0) / 1.4));
  coinPath(w, n, (t) => [x0 + (x1 - x0) * t, 0.6 + peak * 4 * t * (1 - t)]);
}

/** Stunt ramp: coins trace the jump, and sometimes there's something to clear underneath. */
function ramp(w: World, x: number, d: number): number {
  const r = add(w, "ramp", x, 0);
  // predicted flight (cruise speed at that point, no jets)
  const sp = w.speed;
  const vy = Math.min(BASE.maxUp + 2, 10 + sp * 0.3);
  const g = BASE.g * w.veh.gravity;
  const tAir = (vy + Math.sqrt(vy * vy + 2 * g * r.h)) / g;
  const x0 = x + r.w;
  const range = sp * tAir;
  coinPath(w, Math.round(tAir * 9), (t) => {
    const tt = t * tAir * 0.92;
    return [x0 + sp * tt + 1.2, r.h + 0.4 + vy * tt - 0.5 * g * tt * tt];
  });
  if (w.rand() < 0.35 + d * 0.5) {
    // hazards under the jump
    const k = w.rand();
    if (k < 0.4) for (let i = 0; i < 3; i++) add(w, "cone", x0 + range * 0.35 + i * 1.4, 0);
    else if (k < 0.7) add(w, "pothole", x0 + range * 0.4, 0);
    else add(w, "works", x0 + range * 0.4, 0);
  }
  return r.w + range + 4;
}

const sky: Record<string, Pattern> = {
  birds(w, x, d) {
    const n = 3 + Math.floor(w.rand() * (1 + d * 4));
    const a = between(w, Math.max(3, skyFloor + 1), w.ceiling - 4);
    const dir = w.rand() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const row = Math.ceil(i / 2) * (i % 2 ? 1 : -1); // V formation
      const y = Math.max(skyFloor, Math.min(w.ceiling - 2, a + row * 0.8 * dir));
      add(w, "bird", x + Math.abs(row) * 1.5, y, { vx: -2.6, bob: 0.35 });
    }
    return 2 + n * 0.8;
  },
  drones(w, x, d) {
    const n = 1 + Math.floor(d * 2.6 + w.rand() * 0.8);
    const gap = 5.5 - d * 1;
    // pick altitudes leaving a gap somewhere
    const used: number[] = [];
    for (let i = 0; i < n; i++) {
      let a = 0;
      for (let k = 0; k < 12; k++) {
        a = between(w, skyFloor, w.ceiling - 2.5);
        if (used.every((u) => Math.abs(u - a) > gap)) break;
      }
      used.push(a);
      add(w, "drone", x + i * 3.2, a, { bob: 0.9 });
    }
    return n * 3.2;
  },
  coins(w, x) {
    const a = between(w, Math.max(2, skyFloor), w.ceiling - 3);
    const k = w.rand();
    if (k < 0.35) {
      const n = 6 + Math.floor(w.rand() * 5);
      coinPath(w, n, (t) => [x + t * (n - 1) * 1.3, a]);
      return n * 1.3;
    }
    if (k < 0.7) {
      // a wave
      coinPath(w, 10, (t) => [x + t * 14, a + Math.sin(t * Math.PI * 2) * 2]);
      return 14;
    }
    // a staircase up: lures you into the sky
    const lo = Math.max(1, skyFloor - 1);
    coinPath(w, 9, (t) => [x + t * 13, lo + t * Math.min(9, w.ceiling - 4 - lo)]);
    return 13;
  },
  balloon(w, x) {
    const a = between(w, skyFloor, Math.max(skyFloor + 0.5, w.ceiling - 10));
    add(w, "balloon", x, a, { vx: 0.35, bob: 0.7 });
    return 6.5;
  },
};

function pick<T>(w: World, items: [T, number][]): T {
  let sum = 0;
  for (const [, p] of items) sum += p;
  let r = w.rand() * sum;
  for (const [it, p] of items) {
    r -= p;
    if (r <= 0) return it;
  }
  return items[0][0];
}

const ROADISH = new Set<Kind>(["cone", "pothole", "works", "traffic"]);
/** Lowest altitude a sky pattern may use around x (keeps it clear of road hazards below). */
function floorAt(w: World, x0: number, x1: number): number {
  for (const e of w.ents) {
    const tail = e.kind === "ramp" ? 20 : 0; // keep the jump's flight path clear too
    if ((ROADISH.has(e.kind) || e.kind === "ramp") && e.x < x1 + 7 && e.x + e.w + tail > x0 - 7) return 6.5;
  }
  return x1 + 7 > w.nextX ? 6 : 2.5; // the road track may still drop something here
}

// ------------------------------------------------------------------ fair lanes
// Road hazards and sky hazards are laid out on separate tracks, and some of them move (traffic
// drives away, birds fly toward you). So "is the sky clear over this cone?" has to be asked where
// the car will actually MEET each thing, not where it spawned. For every road hazard we keep a hop
// lane clear (from where you take off to where you land, up to well above a hop), and for every
// ramp the whole no-input flight path plus headroom. A sky obstacle in a lane is lifted above it,
// or removed if it can't fit. Everything here happens far ahead, off screen.

const SKY = new Set<Kind>(["bird", "drone", "balloon"]);
const HOP_BEFORE = 11; // metres before a road hazard where you take off
const HOP_AFTER = 9; // and after it, where you come down
const HOP_TOP = 8; // metres above the road kept clear (car on top of a hop + a margin)

interface Lane { x0: number; x1: number; top: number }

/** Where along the road the car meets an entity (its left edge), given the car's speed. */
function meetX(w: World, e: Ent, v: number): number {
  const closing = Math.max(3, v - e.vx);
  const t = Math.max(0, (e.x - w.x) / closing);
  return e.x + e.vx * t;
}

function lanes(w: World, v: number): Lane[] {
  const out: Lane[] = [];
  const veh = w.veh;
  for (const e of w.ents) {
    if (e.dead) continue;
    if (e.kind === "ramp") {
      const x = meetX(w, e, v);
      const vy = Math.min(BASE.maxUp + 2, 10 + v * 0.3);
      const g = BASE.g * veh.gravity;
      const tAir = (vy + Math.sqrt(vy * vy + 2 * g * e.h)) / g;
      const peak = e.h + (vy * vy) / (2 * g);
      out.push({ x0: x - 4, x1: x + e.w + v * tAir + veh.len + 6, top: peak + veh.height + 2.5 });
    } else if (e.kind === "cone" || e.kind === "works" || e.kind === "traffic" || e.kind === "pothole") {
      const x = meetX(w, e, v);
      out.push({ x0: x - HOP_BEFORE - veh.len / 2, x1: x + e.w + HOP_AFTER + veh.len / 2, top: HOP_TOP + Math.max(0, veh.height - 1.2) });
    }
  }
  return out;
}

/** Lowest point of an entity's hitboxes over its whole bob, and its highest. */
function vspan(e: Ent): [number, number] {
  const save = e.y;
  e.y = e.baseY - e.bob;
  const lo = Math.min(...World.hitBoxes(e).map((h) => h.y0));
  e.y = e.baseY + e.bob;
  const hi = Math.max(...World.hitBoxes(e).map((h) => h.y1));
  e.y = save;
  return [lo, hi];
}

/** counters for scripts/fairness.mjs */
export const laneStats = { lifted: 0, removed: 0 };

export function clearLanes(w: World): void {
  const v = Math.max(w.speed, w.cruise());
  const ls = lanes(w, v);
  const driveUnder = w.veh.height + 0.9; // a sky obstacle out in the open: high enough to drive under
  for (const e of w.ents) {
    if (e.dead || !SKY.has(e.kind) || e.x < w.x + 24) continue; // never touch what's already on screen
    const x = meetX(w, e, v);
    const [lo, hi] = vspan(e);
    let need = driveUnder;
    for (const l of ls) if (x < l.x1 && x + e.w > l.x0) need = Math.max(need, l.top);
    if (lo >= need) continue;
    const lift = need + 0.3 - lo;
    if (hi + lift < w.ceiling - 1.5) {
      e.baseY += lift;
      e.y += lift;
      laneStats.lifted++;
    } else {
      e.dead = true; // no room above the lane: leave the sky empty there
      laneStats.removed++;
    }
  }
  w.ents = w.ents.filter((e) => !e.dead);
}

/** Two tracks: road hazards and sky hazards are spaced independently, so the sky stays busy. */
export function spawnAhead(w: World): void {
  const before = w.ents.length;
  spawnTracks(w);
  if (w.ents.length !== before && !w.demo) clearLanes(w);
}

function spawnTracks(w: World): void {
  while (w.nextX < w.x + AHEAD) {
    const x = w.nextX;
    const dist = x - w.startX;
    const d = Math.min(1, dist / 3200);
    let len: number;
    if (x < w.roadFreeX) {
      len = 0;
      w.nextX = w.roadFreeX;
      continue;
    }
    if (dist < 60) len = road.cones(w, x, 0); // the first thing you meet: a gentle hop
    else if (!w.firstRamp) {
      w.firstRamp = true; // every run gets a ramp early: the place to practise a barrel roll
      len = ramp(w, x, 0);
    }
    else {
      const choices: [Pattern, number][] = [[road.cones, 1.2], [road.pothole, 0.9], [road.works, 0.6 + d * 0.4], [road.traffic, 1], [ramp, 0.75]];
      const pat = pick(w, choices);
      len = pat(w, x, d);
      if (pat !== road.traffic && pat !== ramp && w.rand() < 0.55) coinArc(w, x - 2.5, x + len + 2.5, 2.4 + len * 0.12);
    }
    w.nextX = x + len + (20 - 8 * d) + w.rand() * (12 - 4 * d);
  }

  while (w.skyX < w.x + AHEAD) {
    const x = w.skyX;
    const dist = x - w.startX;
    const d = Math.min(1, dist / 3200);
    if (dist < 45) {
      w.skyX = 45 + w.startX;
      continue;
    }
    // a fuel canister every couple of hundred metres, up in the air
    if (dist - w.lastFuelX > 160 + w.rand() * 110 && dist > 110) {
      w.lastFuelX = dist;
      add(w, "fuel", x, between(w, 4, w.ceiling - 4), { bob: 0.25 });
      w.skyX = x + 8;
      continue;
    }
    // a shield, rarely: never before 400 m, then a small chance per stretch of sky,
    // at least 700 m apart (about one in a good run)
    const shieldOk = SHIELD_TEST ? dist > 60 && dist - w.lastShieldX > 80 : dist > 400 && dist - w.lastShieldX > 700 && w.rand() < 0.035;
    if (!w.demo && shieldOk) {
      w.lastShieldX = dist;
      add(w, "shieldup", x, between(w, 5, w.ceiling - 4), { bob: 0.35 });
      w.skyX = x + 10;
      continue;
    }
    skyFloor = floorAt(w, x, x + 10);
    const choices: [Pattern, number][] = w.demo ? [[sky.coins, 1]] : [[sky.birds, 1.3], [sky.drones, 0.7 + d], [sky.balloon, 0.55], [sky.coins, 1.3]];
    const len = pick(w, choices)(w, x, d);
    w.skyX = x + len + (15 - 6 * d) + w.rand() * (10 - 3 * d);
  }

  // oncoming far-lane traffic: scenery, adds life to the road
  const far = w.ents.reduce((m, e) => (e.kind === "farcar" ? Math.max(m, e.x) : m), -Infinity);
  if (far < w.x + AHEAD - 30 && w.rand() < 0.02) add(w, "farcar", w.x + AHEAD + 30, 0, { vx: -between(w, 9, 14) });
}
