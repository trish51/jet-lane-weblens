// art.ts — code-drawn art, pre-rendered once per scale into offscreen canvases.
// Vehicles: a side face (no wheels; wheels spin separately), a roof face and an underside face,
// which the barrel roll stacks like a turning box (see drawVehicle in render.ts).
// Coordinates inside the draw functions are metres, y up, origin at the rear wheel contact line.
import type { Vehicle, VehicleId } from "../vehicles";
import { IMG, SPRITE_META } from "../sprites";

export interface Pt { x: number; y: number }
export interface VehArt {
  side: HTMLCanvasElement | HTMLImageElement;
  roof: HTMLCanvasElement;
  under: HTMLCanvasElement;
  /** side canvas placement, metres: the canvas covers [ox, ox+cw] x [oy, oy+ch] (y up) */
  ox: number; oy: number; cw: number; ch: number;
  wheels: { x: number; y: number; r: number }[];
  wheelArt: HTMLCanvasElement;
  nozzles: Pt[];
  sprite: boolean;
}

export type Draw = (c: CanvasRenderingContext2D) => void;

/** Canvas covering w x h metres at `ppm` px per metre, drawn with y up, origin at (padX, padY). */
export function mk(w: number, h: number, ppm: number, padX: number, padY: number, draw: Draw): HTMLCanvasElement {
  const cv = document.createElement("canvas");
  cv.width = Math.max(2, Math.ceil(w * ppm));
  cv.height = Math.max(2, Math.ceil(h * ppm));
  const c = cv.getContext("2d")!;
  c.setTransform(ppm, 0, 0, -ppm, padX * ppm, cv.height - padY * ppm);
  c.lineJoin = "round";
  c.lineCap = "round";
  draw(c);
  return cv;
}

export function shade(hex: string, k: number): string {
  // k < 0 darker, k > 0 lighter
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (k >= 0) { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
  else { r *= 1 + k; g *= 1 + k; b *= 1 + k; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

function poly(c: CanvasRenderingContext2D, pts: number[], close = true): void {
  c.beginPath();
  c.moveTo(pts[0], pts[1]);
  for (let i = 2; i < pts.length; i += 2) c.lineTo(pts[i], pts[i + 1]);
  if (close) c.closePath();
}

/** Smooth closed shape through points (quadratic midpoints). */
function smooth(c: CanvasRenderingContext2D, pts: number[]): void {
  const n = pts.length / 2;
  const mx = (i: number) => (pts[(i % n) * 2] + pts[((i + 1) % n) * 2]) / 2;
  const my = (i: number) => (pts[(i % n) * 2 + 1] + pts[((i + 1) % n) * 2 + 1]) / 2;
  c.beginPath();
  c.moveTo(mx(0), my(0));
  for (let i = 1; i <= n; i++) c.quadraticCurveTo(pts[(i % n) * 2], pts[(i % n) * 2 + 1], mx(i), my(i));
  c.closePath();
}

function bodyGrad(c: CanvasRenderingContext2D, col: string, y0: number, y1: number): CanvasGradient {
  const g = c.createLinearGradient(0, y1, 0, y0);
  g.addColorStop(0, shade(col, 0.32));
  g.addColorStop(0.35, col);
  g.addColorStop(0.8, shade(col, -0.18));
  g.addColorStop(1, shade(col, -0.42));
  return g;
}

function glass(c: CanvasRenderingContext2D, y0: number, y1: number): CanvasGradient {
  const g = c.createLinearGradient(0, y1, 0, y0);
  g.addColorStop(0, "#bfe6ff");
  g.addColorStop(0.45, "#4d86b8");
  g.addColorStop(1, "#1d3550");
  return g;
}

function arch(c: CanvasRenderingContext2D, x: number, r: number, y: number): void {
  c.fillStyle = "#1a1d24";
  c.beginPath();
  c.arc(x, y, r * 1.18, 0, Math.PI);
  c.fill();
}

/** Thruster pod: metal can with a dark nozzle pointing back-down. Returns the nozzle tip. */
function thruster(c: CanvasRenderingContext2D, x: number, y: number, s: number, accent: string): Pt {
  c.save();
  c.translate(x, y);
  c.rotate(0.55); // nozzle aims back and down
  const g = c.createLinearGradient(0, s * 0.32, 0, -s * 0.32);
  g.addColorStop(0, "#f4f7fb");
  g.addColorStop(0.5, "#9aa6b5");
  g.addColorStop(1, "#4b5563");
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(-s * 0.2, -s * 0.3, s * 1.0, s * 0.6, s * 0.28);
  c.fill();
  c.fillStyle = accent;
  c.fillRect(s * 0.42, -s * 0.3, s * 0.12, s * 0.6);
  // bell
  c.fillStyle = "#2b2f38";
  poly(c, [-s * 0.18, -s * 0.24, -s * 0.5, -s * 0.36, -s * 0.5, s * 0.36, -s * 0.18, s * 0.24]);
  c.fill();
  c.fillStyle = "#ff9d3c";
  c.fillRect(-s * 0.52, -s * 0.26, s * 0.06, s * 0.52);
  c.restore();
  return { x: x - Math.cos(0.55) * s * 0.5, y: y - Math.sin(0.55) * s * 0.5 };
}

interface SideSpec {
  len: number; height: number;
  wheels: { x: number; y: number; r: number }[];
  draw: (c: CanvasRenderingContext2D, v: Vehicle) => Pt[]; // returns nozzle tips
}

const SIDES: Record<VehicleId, SideSpec> = {
  hero: {
    len: 4.4, height: 1.25,
    wheels: [{ x: 0.95, y: 0.35, r: 0.35 }, { x: 3.5, y: 0.33, r: 0.33 }],
    draw(c, v) {
      // rear wing (behind the body)
      c.fillStyle = "#23262e";
      poly(c, [0.32, 0.9, 0.42, 1.18, 0.5, 1.18, 0.5, 0.9]); c.fill();
      const noz = [thruster(c, 0.18, 0.62, 0.62, v.accent)];
      // body
      const outline = [0.12, 0.3, 0.06, 0.5, 0.1, 0.86, 0.75, 0.97, 1.5, 1.2, 2.15, 1.25, 2.55, 1.13, 2.95, 0.94, 3.75, 0.76, 4.32, 0.56, 4.4, 0.4, 4.3, 0.28, 0.2, 0.25];
      c.fillStyle = bodyGrad(c, v.body, 0.25, 1.25);
      smooth(c, outline); c.fill();
      // lower sill (darker) and side intake
      c.fillStyle = shade(v.body, -0.45);
      poly(c, [0.5, 0.28, 4.0, 0.28, 3.9, 0.42, 0.6, 0.45]); c.fill();
      c.fillStyle = "#16181e";
      smooth(c, [1.55, 0.62, 2.1, 0.86, 2.3, 0.6, 1.9, 0.5]); c.fill();
      // shoulder highlight
      c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 0.05;
      c.beginPath(); c.moveTo(0.5, 0.86); c.quadraticCurveTo(2.2, 0.98, 4.0, 0.68); c.stroke();
      // glass
      c.fillStyle = glass(c, 0.9, 1.22);
      smooth(c, [1.38, 1.0, 1.62, 1.16, 2.15, 1.21, 2.55, 1.1, 2.88, 0.93, 2.2, 0.92]); c.fill();
      c.strokeStyle = shade(v.body, -0.35); c.lineWidth = 0.05;
      c.beginPath(); c.moveTo(2.15, 1.2); c.lineTo(2.18, 0.93); c.stroke();
      c.fillStyle = "rgba(255,255,255,0.6)";
      poly(c, [2.3, 1.15, 2.42, 1.12, 2.2, 0.96, 2.1, 0.97]); c.fill();
      // door line + handle
      c.strokeStyle = "rgba(60,0,0,0.35)"; c.lineWidth = 0.025;
      c.beginPath(); c.moveTo(2.95, 0.9); c.lineTo(2.85, 0.45); c.moveTo(1.5, 0.95); c.lineTo(1.5, 0.48); c.stroke();
      // accent stripe
      c.fillStyle = v.accent;
      poly(c, [0.3, 0.72, 4.15, 0.6, 4.2, 0.55, 0.3, 0.66]); c.fill();
      // lights
      c.fillStyle = "#fff6c9"; smooth(c, [4.05, 0.66, 4.33, 0.56, 4.3, 0.5, 4.02, 0.6]); c.fill();
      c.fillStyle = "#ff3b3b"; c.fillRect(0.06, 0.7, 0.1, 0.12);
      // arches
      for (const w of SIDES.hero.wheels) arch(c, w.x, w.r, w.y - 0.02);
      return noz;
    },
  },
  scooter: {
    len: 2.1, height: 1.55,
    wheels: [{ x: 0.35, y: 0.28, r: 0.28 }, { x: 1.78, y: 0.28, r: 0.28 }],
    draw(c, v) {
      const noz = [thruster(c, 0.12, 0.72, 0.5, v.accent)];
      // body shell
      c.fillStyle = bodyGrad(c, v.body, 0.3, 1.0);
      smooth(c, [0.05, 0.45, 0.1, 0.85, 0.6, 0.92, 1.1, 0.62, 1.55, 0.62, 1.7, 1.2, 1.9, 1.25, 1.95, 0.55, 1.8, 0.35, 0.3, 0.32]); c.fill();
      // seat + rider shape (helmeted, original)
      c.fillStyle = "#2b2f38"; c.beginPath(); c.roundRect(0.35, 0.9, 0.7, 0.14, 0.06); c.fill();
      c.fillStyle = "#394150"; smooth(c, [0.55, 1.0, 0.75, 1.36, 1.05, 1.3, 1.25, 1.05, 1.0, 0.95]); c.fill();
      c.fillStyle = v.accent; c.beginPath(); c.arc(0.88, 1.47, 0.17, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#1d3550"; c.beginPath(); c.arc(0.96, 1.47, 0.1, -1.2, 1.2); c.fill();
      // handlebar column
      c.strokeStyle = "#5a6372"; c.lineWidth = 0.07;
      c.beginPath(); c.moveTo(1.75, 1.2); c.lineTo(1.6, 1.42); c.lineTo(1.45, 1.42); c.stroke();
      c.fillStyle = "#fff6c9"; c.beginPath(); c.ellipse(1.92, 1.0, 0.06, 0.1, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = "rgba(255,255,255,0.5)"; c.fillRect(0.2, 0.75, 0.5, 0.04);
      return noz;
    },
  },
  minibus: {
    len: 5.0, height: 2.3,
    wheels: [{ x: 0.95, y: 0.36, r: 0.36 }, { x: 4.0, y: 0.36, r: 0.36 }],
    draw(c, v) {
      const noz = [thruster(c, 0.12, 0.65, 0.7, v.accent), thruster(c, 0.2, 1.75, 0.55, v.accent)];
      c.fillStyle = bodyGrad(c, v.body, 0.28, 2.3);
      c.beginPath(); c.roundRect(0.05, 0.28, 4.8, 2.0, 0.35); c.fill();
      c.beginPath(); c.roundRect(3.9, 0.28, 1.08, 1.25, 0.3); c.fill();
      c.fillStyle = "#f4f4f4"; c.fillRect(0.05, 0.95, 4.92, 0.12);
      c.fillStyle = v.accent; c.fillRect(0.05, 0.82, 4.92, 0.12);
      c.fillStyle = glass(c, 1.25, 2.1);
      for (let i = 0; i < 4; i++) { c.beginPath(); c.roundRect(0.35 + i * 0.85, 1.3, 0.7, 0.72, 0.12); c.fill(); }
      smooth(c, [3.95, 1.3, 3.95, 2.05, 4.5, 2.05, 4.85, 1.35]); c.fill();
      c.fillStyle = "rgba(255,255,255,0.45)";
      for (let i = 0; i < 4; i++) c.fillRect(0.42 + i * 0.85, 1.85, 0.25, 0.08);
      c.fillStyle = "#fff6c9"; c.fillRect(4.9, 0.6, 0.08, 0.2);
      c.fillStyle = "#ff3b3b"; c.fillRect(0.02, 0.5, 0.08, 0.25);
      for (const w of SIDES.minibus.wheels) arch(c, w.x, w.r, w.y - 0.02);
      return noz;
    },
  },
  icecream: {
    len: 4.8, height: 2.45,
    wheels: [{ x: 0.95, y: 0.35, r: 0.35 }, { x: 3.85, y: 0.35, r: 0.35 }],
    draw(c, v) {
      const noz = [thruster(c, 0.12, 0.65, 0.7, v.accent)];
      c.fillStyle = bodyGrad(c, v.body, 0.28, 2.2);
      c.beginPath(); c.roundRect(0.05, 0.28, 3.55, 1.95, 0.25); c.fill();
      c.beginPath(); c.roundRect(3.4, 0.28, 1.35, 1.4, 0.35); c.fill();
      // scalloped awning band
      c.fillStyle = v.bodyDark;
      for (let i = 0; i < 7; i++) { c.beginPath(); c.arc(0.3 + i * 0.5, 1.62, 0.25, Math.PI, 0); c.fill(); }
      c.fillRect(0.05, 1.62, 3.5, 0.18);
      // serving window
      c.fillStyle = "#3a2618"; c.beginPath(); c.roundRect(0.6, 0.95, 2.1, 0.62, 0.08); c.fill();
      c.fillStyle = "#ffe08a"; c.fillRect(0.6, 0.95, 2.1, 0.08);
      // giant cone on the roof (an original prop): wafer cone, two scoops, a cherry
      c.fillStyle = "#d9a066";
      poly(c, [1.58, 2.58, 2.02, 2.58, 1.8, 2.2]); c.fill();
      c.strokeStyle = "#b07a3e"; c.lineWidth = 0.03;
      c.beginPath(); c.moveTo(1.68, 2.56); c.lineTo(1.86, 2.3); c.moveTo(1.92, 2.56); c.lineTo(1.74, 2.3); c.stroke();
      c.fillStyle = "#f6a6c8"; c.beginPath(); c.arc(1.8, 2.66, 0.2, 0, Math.PI * 2); c.fill();
      c.fillStyle = v.accent; c.beginPath(); c.arc(1.8, 2.86, 0.16, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#e8262f"; c.beginPath(); c.arc(1.84, 3.04, 0.06, 0, Math.PI * 2); c.fill();
      c.fillStyle = glass(c, 1.0, 1.6);
      smooth(c, [3.5, 1.0, 3.5, 1.55, 4.15, 1.55, 4.65, 1.05]); c.fill();
      c.fillStyle = "#fff6c9"; c.fillRect(4.68, 0.6, 0.08, 0.2);
      c.fillStyle = "#ff3b3b"; c.fillRect(0.02, 0.5, 0.08, 0.25);
      // sprinkles
      const cols = ["#ff5d8f", "#3ad1ff", "#ffd23f", "#7ce36b"];
      for (let i = 0; i < 14; i++) { c.fillStyle = cols[i % 4]; c.fillRect(0.3 + ((i * 0.83) % 3.0), 0.45 + ((i * 0.37) % 0.4), 0.08, 0.03); }
      for (const w of SIDES.icecream.wheels) arch(c, w.x, w.r, w.y - 0.02);
      return noz;
    },
  },
  lorry: {
    len: 6.2, height: 2.6,
    wheels: [{ x: 0.9, y: 0.4, r: 0.4 }, { x: 1.85, y: 0.4, r: 0.4 }, { x: 5.25, y: 0.4, r: 0.4 }],
    draw(c, v) {
      const noz = [thruster(c, 0.1, 0.75, 0.8, "#ffd23f"), thruster(c, 0.12, 2.0, 0.65, "#ffd23f")];
      // cargo box
      c.fillStyle = bodyGrad(c, v.accent, 0.5, 2.6);
      c.beginPath(); c.roundRect(0.05, 0.62, 4.2, 1.98, 0.12); c.fill();
      c.strokeStyle = "rgba(0,0,0,0.12)"; c.lineWidth = 0.04;
      for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(0.05 + i * 0.7, 0.66); c.lineTo(0.05 + i * 0.7, 2.56); c.stroke(); }
      c.fillStyle = v.body; c.fillRect(0.05, 1.45, 4.2, 0.3);
      // chassis
      c.fillStyle = "#2b2f38"; c.fillRect(0.2, 0.42, 5.8, 0.22);
      // cab
      c.fillStyle = bodyGrad(c, v.body, 0.4, 2.4);
      smooth(c, [4.35, 0.42, 4.35, 2.35, 5.4, 2.38, 6.0, 1.7, 6.15, 1.1, 6.15, 0.45]); c.fill();
      c.fillStyle = glass(c, 1.55, 2.25);
      smooth(c, [4.6, 1.55, 4.6, 2.2, 5.35, 2.2, 5.9, 1.6]); c.fill();
      c.fillStyle = "#c9d2df"; c.fillRect(5.9, 0.62, 0.25, 0.35);
      c.fillStyle = "#fff6c9"; c.fillRect(6.06, 1.05, 0.1, 0.22);
      c.fillStyle = "#ff3b3b"; c.fillRect(0.02, 0.7, 0.08, 0.3);
      for (const w of SIDES.lorry.wheels) arch(c, w.x, w.r, w.y - 0.02);
      return noz;
    },
  },
};

function drawWheel(c: CanvasRenderingContext2D, r: number): void {
  c.fillStyle = "#15171c";
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#2e323b"; c.lineWidth = r * 0.12;
  c.beginPath(); c.arc(0, 0, r * 0.86, 0, Math.PI * 2); c.stroke();
  const g = c.createRadialGradient(-r * 0.15, r * 0.15, 0, 0, 0, r * 0.62);
  g.addColorStop(0, "#f6f8fb"); g.addColorStop(1, "#8d96a3");
  c.fillStyle = g;
  c.beginPath(); c.arc(0, 0, r * 0.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#3b414c";
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    c.beginPath();
    c.ellipse(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36, r * 0.14, r * 0.08, a, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = "#c62828"; c.beginPath(); c.arc(0, 0, r * 0.12, 0, Math.PI * 2); c.fill();
}

/** Plan views for the roll: roof (seen from above) and underside. len along x, depth along y. */
function roofFace(c: CanvasRenderingContext2D, v: Vehicle, len: number, depth: number): void {
  const d = depth;
  c.fillStyle = bodyGrad(c, v.body, 0, d);
  c.beginPath(); c.roundRect(0.05, 0.02, len - 0.1, d - 0.04, Math.min(0.45, d * 0.3)); c.fill();
  c.fillStyle = shade(v.body, 0.25); c.fillRect(0.1, d * 0.42, len - 0.25, d * 0.16);
  c.fillStyle = glass(c, d * 0.15, d * 0.85);
  c.beginPath(); c.roundRect(len * 0.42, d * 0.18, len * 0.2, d * 0.64, 0.12); c.fill();
  c.fillStyle = v.accent; c.fillRect(len * 0.08, d * 0.47, len * 0.84, d * 0.06);
  c.fillStyle = "#23262e"; c.fillRect(0.06, 0.05, 0.16, d - 0.1);
}

function underFace(c: CanvasRenderingContext2D, v: Vehicle, len: number, depth: number, wheels: { x: number; r: number }[]): void {
  const d = depth;
  c.fillStyle = "#3a3f4a";
  c.beginPath(); c.roundRect(0.05, 0.05, len - 0.1, d - 0.1, Math.min(0.35, d * 0.25)); c.fill();
  c.fillStyle = "#2a2e36"; c.fillRect(0.3, d * 0.3, len - 0.6, d * 0.4);
  // exhaust / jet feed pipes
  c.strokeStyle = "#b8c2cf"; c.lineWidth = Math.min(0.1, d * 0.06);
  c.beginPath(); c.moveTo(0.1, d * 0.38); c.lineTo(len * 0.7, d * 0.38); c.moveTo(0.1, d * 0.62); c.lineTo(len * 0.7, d * 0.62); c.stroke();
  c.fillStyle = v.accent; c.fillRect(len * 0.45, d * 0.44, len * 0.1, d * 0.12);
  // tyres at the four corners
  c.fillStyle = "#15171c";
  for (const w of wheels) {
    c.beginPath(); c.roundRect(w.x - w.r, 0, w.r * 2, d * 0.2, 0.06); c.fill();
    c.beginPath(); c.roundRect(w.x - w.r, d * 0.8, w.r * 2, d * 0.2, 0.06); c.fill();
  }
  c.fillStyle = shade(v.body, -0.3);
  c.fillRect(0.05, 0.05, len - 0.1, 0.06);
  c.fillRect(0.05, d - 0.11, len - 0.1, 0.06);
}

const artCache = new Map<string, VehArt>();

export function vehicleArt(v: Vehicle, ppm: number): VehArt {
  const key = v.id + "@" + ppm.toFixed(2);
  const hit = artCache.get(key);
  if (hit) return hit;
  const spec = SIDES[v.id];
  const pad = 0.7;
  let nozzles: Pt[] = [];
  const sideCv = mk(spec.len + pad * 2, spec.height + pad * 2, ppm, pad, pad, (c) => { nozzles = spec.draw(c, v); });
  const rmax = Math.max(...spec.wheels.map((w) => w.r));
  const wheelArt = mk(rmax * 2 + 0.1, rmax * 2 + 0.1, ppm, rmax + 0.05, rmax + 0.05, (c) => drawWheel(c, rmax));
  const roof = mk(spec.len, v.depth, ppm, 0, 0, (c) => roofFace(c, v, spec.len, v.depth));
  const under = mk(spec.len, v.depth, ppm, 0, 0, (c) => underFace(c, v, spec.len, v.depth, spec.wheels));

  // a sprite from scripts/build_assets.py replaces the side face (wheels are part of the art)
  const img = IMG["veh_" + v.id];
  const meta = SPRITE_META[`veh_${v.id}`];
  let art: VehArt;
  if (img && meta) {
    const w = v.len, h = (v.len * meta.h) / meta.w;
    art = {
      side: img, roof, under, ox: 0, oy: 0, cw: w, ch: h, wheels: [], wheelArt, sprite: true,
      nozzles: [meta.nozzle ? { x: meta.nozzle[0] * w, y: meta.nozzle[1] * h } : { x: 0.05, y: Math.min(0.7, h * 0.35) }],
    };
  } else {
    art = {
      side: sideCv, roof, under, ox: -pad, oy: -pad, cw: spec.len + pad * 2, ch: spec.height + pad * 2,
      wheels: spec.wheels, wheelArt, nozzles, sprite: false,
    };
  }
  artCache.set(key, art);
  return art;
}

// ---------------------------------------------------------------- traffic & balloons

export const TRAFFIC_COLS = ["#3a86ff", "#7bd389", "#f4f1ea", "#ffbe0b", "#8e7dff", "#ff8c42"];

const trafficCache = new Map<string, HTMLCanvasElement>();
/** A generic hatchback (original design), facing right. Canvas covers [-0.3, 4.6] x [-0.3, 1.9]. */
export function trafficArt(col: string, ppm: number, facingLeft = false): HTMLCanvasElement {
  const key = col + ppm.toFixed(2) + facingLeft;
  const hit = trafficCache.get(key);
  if (hit) return hit;
  const cv = mk(4.9, 2.2, ppm, 0.3, 0.3, (c) => {
    if (facingLeft) { c.translate(4.3, 0); c.scale(-1, 1); }
    c.fillStyle = bodyGrad(c, col, 0.25, 1.55);
    smooth(c, [0.05, 0.3, 0.02, 0.9, 0.35, 1.45, 1.0, 1.55, 2.6, 1.52, 3.2, 1.0, 4.15, 0.88, 4.3, 0.55, 4.2, 0.28, 0.2, 0.26]);
    c.fill();
    c.fillStyle = glass(c, 0.95, 1.45);
    smooth(c, [0.4, 0.98, 0.55, 1.36, 1.1, 1.44, 2.5, 1.42, 3.0, 0.98]); c.fill();
    c.strokeStyle = shade(col, -0.35); c.lineWidth = 0.06;
    c.beginPath(); c.moveTo(1.75, 1.44); c.lineTo(1.75, 0.95); c.stroke();
    c.fillStyle = shade(col, -0.4); c.fillRect(0.3, 0.27, 3.8, 0.12);
    c.fillStyle = "#fff6c9"; c.fillRect(4.15, 0.68, 0.14, 0.12);
    c.fillStyle = "#ff3b3b"; c.fillRect(0.02, 0.8, 0.1, 0.16);
    c.strokeStyle = "rgba(255,255,255,0.5)"; c.lineWidth = 0.04;
    c.beginPath(); c.moveTo(0.3, 0.92); c.lineTo(4.0, 0.84); c.stroke();
    for (const x of [0.85, 3.45]) {
      arch(c, x, 0.33, 0.31);
      c.save(); c.translate(x, 0.33); drawWheel(c, 0.33); c.restore();
    }
  });
  trafficCache.set(key, cv);
  return cv;
}

const BALLOON = [
  ["#ff5d5d", "#ffd23f"], ["#3ad1ff", "#ffffff"], ["#8e7dff", "#ff9ed2"], ["#7ce36b", "#ffe66d"],
];
const balloonCache = new Map<string, HTMLCanvasElement>();
/** Hot-air balloon, 5.6 x 8.6 m. Canvas covers [-0.2, 5.8] x [-0.2, 8.8]. */
export function balloonArt(i: number, ppm: number): HTMLCanvasElement {
  const [a, b] = BALLOON[i % BALLOON.length];
  const key = i % BALLOON.length + "@" + ppm.toFixed(2);
  const hit = balloonCache.get(key);
  if (hit) return hit;
  const cv = mk(6, 9, ppm, 0.2, 0.2, (c) => {
    const cx = 2.8, cy = 5.6, R = 2.8;
    // ropes
    c.strokeStyle = "#7a5a3a"; c.lineWidth = 0.05;
    c.beginPath(); c.moveTo(2.25, 0.85); c.lineTo(1.75, 3.2); c.moveTo(3.35, 0.85); c.lineTo(3.85, 3.2); c.stroke();
    // basket
    const bg = c.createLinearGradient(0, 0, 0, 0.9);
    bg.addColorStop(0, "#8a5a2b"); bg.addColorStop(1, "#c98b4a");
    c.fillStyle = bg; c.beginPath(); c.roundRect(2.05, 0, 1.5, 0.9, 0.1); c.fill();
    c.strokeStyle = "rgba(60,30,10,0.45)"; c.lineWidth = 0.04;
    for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(2.05, k * 0.22); c.lineTo(3.55, k * 0.22); c.stroke(); }
    // envelope: clip, then stripes
    c.save();
    c.beginPath();
    c.moveTo(cx, cy + R);
    c.bezierCurveTo(cx + R * 1.35, cy + R, cx + R * 1.1, cy - R * 0.6, cx + 0.55, cy - R * 0.95);
    c.lineTo(cx - 0.55, cy - R * 0.95);
    c.bezierCurveTo(cx - R * 1.1, cy - R * 0.6, cx - R * 1.35, cy + R, cx, cy + R);
    c.closePath();
    c.clip();
    c.fillStyle = a; c.fillRect(0, 2, 6, 7);
    c.fillStyle = b;
    for (let k = -3; k <= 3; k += 2) {
      c.beginPath();
      c.ellipse(cx + k * 0.62, cy, Math.abs(k) * 0.25 + 0.35, R * 1.2, 0, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = a;
    c.beginPath(); c.ellipse(cx, cy, 0.42, R * 1.2, 0, 0, Math.PI * 2); c.fill();
    // shading: light from top-left
    const sh = c.createRadialGradient(cx - 1.0, cy + 1.2, 0.2, cx, cy, R * 1.5);
    sh.addColorStop(0, "rgba(255,255,255,0.45)");
    sh.addColorStop(0.5, "rgba(255,255,255,0)");
    sh.addColorStop(1, "rgba(30,20,60,0.35)");
    c.fillStyle = sh; c.fillRect(0, 2, 6, 7);
    c.restore();
    c.fillStyle = "#6b4b2b"; c.fillRect(cx - 0.6, cy - R * 0.98, 1.2, 0.18);
  });
  balloonCache.set(key, cv);
  return cv;
}

export function clearArtCaches(): void {
  artCache.clear();
  trafficCache.clear();
  balloonCache.clear();
}
