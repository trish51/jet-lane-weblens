// fairness.mjs — checks the course generator for unfair spots, over many seeds and every vehicle.
//   npm run preview:single && node scripts/fairness.mjs
// The car drives with no input (on the road, off every ramp). Two kinds of trouble are counted:
//  - a sky obstacle in the "hop lane" over a road hazard: anything lower than 7.5 m from 11 m before
//    to 9 m after it, where the car is when it hops over (you'd have to thread the needle)
//  - a sky obstacle in a ramp jump's natural flight path (the jump would throw you into it)
// and any sky obstacle too low to drive under for the current vehicle.
import { chromium } from "playwright";
const b = await chromium.launch();
const p = await b.newPage();
await p.goto("file://" + process.cwd() + "/dist-preview/index.html?fresh&noface");
await p.waitForFunction(() => window.__jl?.ready);
const r = await p.evaluate(() => {
  const { World, vehicle } = window.__jl;
  const SKY = new Set(["bird", "drone", "balloon"]);
  const ROAD = new Set(["cone", "pothole", "works", "traffic"]);
  const out = { skySeen: 0, metres: 0, hopLane: 0, rampPath: 0, tooLow: 0, roadHazards: 0, ramps: 0, examples: [] };
  for (const id of ["hero", "scooter", "icecream", "lorry", "minibus"]) {
    for (let seed = 1; seed <= 12; seed++) {
      const w = new World(vehicle(id), seed);
      w.ceiling = 28;
      w.god = true;
      const seenHaz = new Set(), seenRamp = new Set(), seenLow = new Set();
      let rampFlight = null;
      for (let i = 0; i < 120 * 150 && w.dist < 2500; i++) {
        w.hold = false;
        w.step(1 / 120);
        const car = w.carBox();
        // passing over a road hazard: what's in the hop lane right now?
        for (const e of w.ents) {
          if (!ROAD.has(e.kind) || seenHaz.has(e)) continue;
          if (e.x < car.x1 && e.x + e.w > car.x0) {
            seenHaz.add(e);
            out.roadHazards++;
            for (const s of w.ents) {
              if (!SKY.has(s.kind)) continue;
              const lo = Math.min(...World.hitBoxes(s).map((h) => h.y0));
              if (s.x < e.x + e.w + 9 && s.x + s.w > e.x - 11 && lo < 7.5) {
                out.hopLane++;
                if (out.examples.length < 6) out.examples.push(`${id} seed ${seed} @${Math.round(w.dist)} m: ${s.kind} at ${lo.toFixed(1)} m over a ${e.kind}`);
                break;
              }
            }
          }
          if (e.kind === "ramp" && !seenRamp.has(e)) { /* counted below */ }
        }
        // ramp flights: does the no-input arc touch a sky obstacle?
        if (!w.onGround && w.airTime < 0.02 && !rampFlight) rampFlight = { hit: false };
        if (rampFlight && !w.onGround) {
          for (const s of w.ents) {
            if (!SKY.has(s.kind)) continue;
            for (const h of World.hitBoxes(s)) {
              const m = 0.6;
              if (car.x1 > h.x0 - m && car.x0 < h.x1 + m && car.y1 > h.y0 - m && car.y0 < h.y1 + m) rampFlight.hit = true;
            }
          }
        }
        if (rampFlight && w.onGround) {
          out.ramps++;
          if (rampFlight.hit) {
            out.rampPath++;
            if (out.examples.length < 10) out.examples.push(`${id} seed ${seed} @${Math.round(w.dist)} m: ramp jump runs into the sky`);
          }
          rampFlight = null;
        }
        // too low to drive under, right where the car is
        for (const s of w.ents) {
          if (!SKY.has(s.kind) || seenLow.has(s)) continue;
          if (s.x < car.x1 && s.x + s.w > car.x0) {
            seenLow.add(s);
            out.skySeen++;
            const lo = Math.min(...World.hitBoxes(s).map((h) => h.y0));
            if (lo < w.veh.height + 0.5) out.tooLow++;
          }
        }
      }
      out.metres += Math.round(w.dist);
    }
  }
  return { ...out, skyPerKm: +(out.skySeen / (out.metres / 1000)).toFixed(1), ...window.__jl.laneStats };
});
console.log(JSON.stringify(r, null, 1));

// ramps: touching down anywhere on a ramp, right up to the lip, must still launch
const lip = await p.evaluate(() => {
  const { World, vehicle } = window.__jl;
  const res = [];
  for (const id of ["hero", "scooter", "icecream", "lorry", "minibus"]) for (const at of [1, 4, 6.5, 6.9]) {
    const w = new World(vehicle(id), 3);
    w.ceiling = 28; w.god = true; w.x = 200; w.nextX = 1e9; w.skyX = 1e9; w.ents = [];
    const rx = 220;
    w.ents.push({ kind: "ramp", x: rx, y: 0, w: 7, h: 2.2, vx: 0, v: 0, phase: 0, baseY: 0, bob: 0 });
    w.onGround = false; w.speed = 16; w.vy = -6; w.x = rx + at - 0.3; w.alt = (at / 7) * 2.2 + 0.12;
    let launched = false;
    for (let i = 0; i < 240; i++) { w.hold = false; w.step(1 / 120); if (w.events.some((e) => e.t === "launch")) launched = true; w.events.length = 0; }
    res.push(launched);
  }
  return res;
});
console.log(`ramp landings that launch: ${lip.filter(Boolean).length}/${lip.length}`);
await b.close();
