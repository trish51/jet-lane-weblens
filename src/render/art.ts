// art.ts — code-drawn art, pre-rendered once per scale into offscreen canvases.
// Vehicles: a side face (no wheels; wheels spin separately), a roof face and an underside face,
// which the barrel roll stacks like a turning box (see drawVehicle in render.ts).
// Coordinates inside the draw functions are metres, y up, origin at the rear wheel contact line.
import type { Vehicle, VehicleId } from "../vehicles";
import { IMG, SPRITE_META } from "../sprites";

export interface Pt { x: number; y: number }
/** A jet nozzle: where the flame starts (metres, y up) and which way it points (radians, y up). */
export interface Nozzle extends Pt { a: number; s: number }
export interface VehArt {
  side: HTMLCanvasElement | HTMLImageElement;
  roof: HTMLCanvasElement;
  under: HTMLCanvasElement;
  /** side canvas placement, metres: the canvas covers [ox, ox+cw] x [oy, oy+ch] (y up) */
  ox: number; oy: number; cw: number; ch: number;
  wheels: { x: number; y: number; r: number }[];
  wheelArt: HTMLCanvasElement;
  nozzles: Nozzle[];
  sprite: boolean;
  /** the side outline, sampled along the length (metres, vehicle coords): for the 3D roll */
  profile: Profile;
}
export interface Profile { xs: number[]; top: number[]; bot: number[] }

export type Draw = (c: CanvasRenderingContext2D) => void;

/**
 * A jet flame in screen space: starts at (x, y) and points along `a` (y-up radians, so it is drawn
 * at -a on the y-down canvas). L = length, W = half-width at the nozzle, both in px.
 */
export function drawFlame(c: CanvasRenderingContext2D, x: number, y: number, a: number, L: number, W: number, additive = true): void {
  c.save();
  c.translate(x, y);
  c.rotate(-a);
  if (additive) c.globalCompositeOperation = "lighter";
  const og = c.createLinearGradient(0, 0, L * 1.3, 0);
  og.addColorStop(0, "rgba(255,140,40,0.55)");
  og.addColorStop(1, "rgba(255,80,20,0)");
  c.fillStyle = og;
  c.beginPath();
  c.moveTo(0, -W * 1.6);
  c.quadraticCurveTo(L * 0.25, -W * 2.1, L * 1.3, 0);
  c.quadraticCurveTo(L * 0.25, W * 2.1, 0, W * 1.6);
  c.fill();
  const g = c.createLinearGradient(0, 0, L, 0);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.25, "rgba(255,240,150,0.95)");
  g.addColorStop(0.6, "rgba(255,150,40,0.8)");
  g.addColorStop(1, "rgba(255,70,20,0)");
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, -W);
  c.quadraticCurveTo(L * 0.22, -W * 1.35, L, 0);
  c.quadraticCurveTo(L * 0.22, W * 1.35, 0, W);
  c.fill();
  c.restore();
}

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

/** Down-blowing lift jets: flames point mostly down (they lift the vehicle) and a little back. */
export const DOWN = Math.PI * 1.5 - 0.35; // 70° below horizontal, leaning back

/** Thruster pod: metal can with a dark bell, nozzle pointing along `a` (y-up radians). */
// (kept for sprite art that wants a visible pod)
export function thruster(c: CanvasRenderingContext2D, x: number, y: number, s: number, accent: string, a = DOWN): Nozzle {
  const th = a - Math.PI; // the pod's bell faces -x before rotating
  c.save();
  c.translate(x, y);
  c.rotate(th);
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
  c.fillStyle = "#2b2f38";
  poly(c, [-s * 0.18, -s * 0.24, -s * 0.5, -s * 0.36, -s * 0.5, s * 0.36, -s * 0.18, s * 0.24]);
  c.fill();
  c.fillStyle = "#ff9d3c";
  c.fillRect(-s * 0.52, -s * 0.26, s * 0.06, s * 0.52);
  c.restore();
  return { x: x + Math.cos(a) * s * 0.5, y: y + Math.sin(a) * s * 0.5, a, s: s * 0.8 };
}

/** A flush jet port in the bodywork: a dark slot with a hot rim, blowing along `a`. */
function port(c: CanvasRenderingContext2D, x: number, y: number, w: number, a = DOWN): Nozzle {
  c.fillStyle = "#14161b";
  c.beginPath(); c.ellipse(x, y, w / 2, w * 0.16, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#ff8a3c"; c.lineWidth = w * 0.07;
  c.beginPath(); c.ellipse(x, y, w / 2 - w * 0.05, w * 0.12, 0, Math.PI, Math.PI * 2); c.stroke();
  return { x, y: y - w * 0.1, a, s: w * 0.9 };
}

interface SideSpec {
  len: number; height: number;
  wheels: { x: number; y: number; r: number }[];
  draw: (c: CanvasRenderingContext2D, v: Vehicle) => Nozzle[]; // returns the jet nozzles
  rim?: "sport" | "classic";
}

const SIDES: Record<VehicleId, SideSpec> = {
  hero: {
    // a sleek, low, mid-engine supercar (original design): long wedge nose, cab pushed forward,
    // scooped side intake, short clipped tail. Lift jets blow down from ports in the side skirt.
    len: 4.6, height: 1.16,
    rim: "sport",
    wheels: [{ x: 1.0, y: 0.36, r: 0.36 }, { x: 3.68, y: 0.35, r: 0.35 }],
    draw(c, v) {
      const red = v.body;
      // body silhouette
      c.beginPath();
      c.moveTo(0.2, 0.24);
      c.lineTo(0.1, 0.36);
      c.quadraticCurveTo(0.04, 0.5, 0.06, 0.64); // tail face, tucked under
      c.lineTo(0.1, 0.72); // ducktail lip
      c.quadraticCurveTo(0.7, 0.8, 1.2, 0.86); // rear deck over the haunch
      c.quadraticCurveTo(1.45, 0.9, 1.6, 0.98); // engine cover
      c.quadraticCurveTo(1.9, 1.14, 2.35, 1.16); // roof
      c.quadraticCurveTo(2.62, 1.16, 2.8, 1.06);
      c.quadraticCurveTo(3.15, 0.86, 3.45, 0.78); // windscreen into the bonnet
      c.quadraticCurveTo(4.05, 0.66, 4.45, 0.5); // long bonnet
      c.quadraticCurveTo(4.6, 0.44, 4.58, 0.36); // nose
      c.lineTo(4.5, 0.22);
      c.lineTo(0.18, 0.22);
      c.closePath();
      const g = c.createLinearGradient(0, 1.16, 0, 0.22);
      g.addColorStop(0, shade(red, 0.38));
      g.addColorStop(0.28, shade(red, 0.08));
      g.addColorStop(0.62, red);
      g.addColorStop(1, shade(red, -0.5));
      c.fillStyle = g;
      c.fill();
      // long reflection along the shoulder
      c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 0.035;
      c.beginPath(); c.moveTo(0.3, 0.72); c.quadraticCurveTo(2.2, 0.84, 4.3, 0.55); c.stroke();
      // muscular rear haunch catching the light
      c.fillStyle = "rgba(255,255,255,0.12)";
      c.beginPath(); c.ellipse(1.0, 0.7, 0.62, 0.12, -0.04, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "rgba(255,255,255,0.22)"; c.lineWidth = 0.09;
      c.beginPath(); c.moveTo(1.7, 1.02); c.quadraticCurveTo(2.3, 1.12, 2.75, 1.03); c.stroke();
      // side intake scoop ahead of the rear wheel
      c.fillStyle = shade(red, -0.55);
      c.beginPath();
      c.moveTo(1.48, 0.84);
      c.quadraticCurveTo(2.2, 0.82, 2.55, 0.6);
      c.quadraticCurveTo(2.1, 0.66, 1.62, 0.5);
      c.quadraticCurveTo(1.5, 0.66, 1.48, 0.84);
      c.fill();
      c.fillStyle = "#121318";
      c.beginPath();
      c.moveTo(1.56, 0.78);
      c.quadraticCurveTo(1.6, 0.64, 1.68, 0.56);
      c.quadraticCurveTo(1.95, 0.64, 2.2, 0.66);
      c.quadraticCurveTo(1.85, 0.74, 1.56, 0.78);
      c.fill();
      // glass: one dark canopy with a sharp highlight
      c.beginPath();
      c.moveTo(1.72, 0.98);
      c.quadraticCurveTo(1.98, 1.1, 2.36, 1.11);
      c.quadraticCurveTo(2.6, 1.11, 2.74, 1.03);
      c.quadraticCurveTo(3.0, 0.88, 3.22, 0.82);
      c.quadraticCurveTo(2.5, 0.84, 1.72, 0.98);
      const gl = c.createLinearGradient(0, 1.11, 0, 0.82);
      gl.addColorStop(0, "#6f8fae");
      gl.addColorStop(0.4, "#24364c");
      gl.addColorStop(1, "#0d1622");
      c.fillStyle = gl;
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.5)";
      poly(c, [2.42, 1.08, 2.56, 1.07, 2.34, 0.88, 2.22, 0.89]); c.fill();
      // B-pillar and mirror
      c.strokeStyle = shade(red, -0.45); c.lineWidth = 0.035;
      c.beginPath(); c.moveTo(2.28, 1.1); c.lineTo(2.22, 0.88); c.stroke();
      c.fillStyle = shade(red, -0.2);
      c.beginPath(); c.ellipse(3.08, 0.9, 0.11, 0.05, -0.2, 0, Math.PI * 2); c.fill();
      // door seam
      c.strokeStyle = "rgba(40,0,0,0.35)"; c.lineWidth = 0.02;
      c.beginPath(); c.moveTo(2.95, 0.82); c.quadraticCurveTo(2.9, 0.55, 2.98, 0.32); c.stroke();
      // black lower body: side skirt, splitter, diffuser
      c.fillStyle = "#1b1d23";
      poly(c, [1.36, 0.22, 3.3, 0.22, 3.28, 0.32, 1.38, 0.33]); c.fill();
      poly(c, [4.0, 0.22, 4.52, 0.22, 4.6, 0.26, 4.05, 0.28]); c.fill();
      poly(c, [0.2, 0.22, 0.6, 0.22, 0.6, 0.3, 0.12, 0.36]); c.fill();
      c.strokeStyle = "#3a3e47"; c.lineWidth = 0.02;
      c.beginPath(); for (const x of [0.28, 0.38, 0.48]) { c.moveTo(x, 0.23); c.lineTo(x, 0.32); } c.stroke();
      // lights: slim LED headlight, thin tail light bar
      c.fillStyle = "#eaf6ff";
      poly(c, [4.08, 0.6, 4.42, 0.5, 4.46, 0.47, 4.12, 0.56]); c.fill();
      c.fillStyle = "#ff2d2d";
      poly(c, [0.06, 0.6, 0.22, 0.66, 0.22, 0.69, 0.07, 0.66]); c.fill();
      // arches
      for (const w of SIDES.hero.wheels) arch(c, w.x, w.r, w.y - 0.02);
      // lift jets in the side skirt, either side of the middle
      return [port(c, 1.62, 0.23, 0.34), port(c, 3.08, 0.23, 0.3)];
    },
  },
  scooter: {
    // a classic Italian-style step-through scooter (original design): round rear cowl hiding the
    // back wheel, low floorboard, wide curved leg shield, fender over the front wheel.
    len: 2.0, height: 1.62,
    rim: "classic",
    wheels: [{ x: 1.66, y: 0.22, r: 0.22 }], // the back wheel sits under the cowl (drawn in place)
    draw(c, v) {
      const body = v.body;
      const g = bodyGrad(c, body, 0.25, 1.2);
      // back wheel, mostly hidden by the cowl
      c.save(); c.translate(0.46, 0.22); drawWheel(c, 0.22, "classic"); c.restore();
      // rear cowl: the round bulge over the engine and back wheel
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0.14, 0.3);
      c.bezierCurveTo(-0.02, 0.5, 0.06, 0.88, 0.46, 0.9);
      c.lineTo(0.94, 0.88);
      c.bezierCurveTo(1.04, 0.72, 1.0, 0.42, 0.86, 0.3);
      c.bezierCurveTo(0.76, 0.28, 0.64, 0.27, 0.46, 0.27);
      c.bezierCurveTo(0.3, 0.27, 0.2, 0.28, 0.14, 0.3);
      c.fill();
      c.strokeStyle = "rgba(255,255,255,0.6)"; c.lineWidth = 0.025;
      c.beginPath(); c.moveTo(0.18, 0.66); c.quadraticCurveTo(0.5, 0.72, 0.92, 0.66); c.stroke();
      c.fillStyle = "rgba(255,255,255,0.16)";
      c.beginPath(); c.ellipse(0.42, 0.74, 0.28, 0.08, -0.1, 0, Math.PI * 2); c.fill();
      // floorboard
      c.fillStyle = shade(body, -0.25);
      c.beginPath(); c.roundRect(0.8, 0.28, 0.74, 0.1, 0.04); c.fill();
      c.fillStyle = "#2b2f38"; c.fillRect(0.84, 0.37, 0.64, 0.025);
      // wide leg shield sweeping up to the headset
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(1.42, 0.3);
      c.bezierCurveTo(1.5, 0.6, 1.5, 0.95, 1.5, 1.18);
      c.lineTo(1.74, 1.18);
      c.bezierCurveTo(1.76, 0.86, 1.72, 0.52, 1.6, 0.3);
      c.closePath();
      c.fill();
      c.fillStyle = "rgba(255,255,255,0.2)";
      c.beginPath(); c.moveTo(1.68, 1.12); c.quadraticCurveTo(1.7, 0.7, 1.6, 0.4); c.lineTo(1.64, 0.4); c.quadraticCurveTo(1.74, 0.7, 1.72, 1.12); c.fill();
      // front fender over the wheel
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(1.4, 0.34);
      c.bezierCurveTo(1.44, 0.58, 1.9, 0.58, 1.94, 0.34);
      c.lineTo(1.86, 0.34);
      c.bezierCurveTo(1.82, 0.48, 1.5, 0.48, 1.48, 0.34);
      c.closePath();
      c.fill();
      // headset with a round headlight, bars, mirror
      c.fillStyle = shade(body, 0.12);
      c.beginPath(); c.roundRect(1.48, 1.14, 0.32, 0.17, 0.08); c.fill();
      c.fillStyle = "#e9eef5"; c.beginPath(); c.arc(1.79, 1.22, 0.075, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#fff6c9"; c.beginPath(); c.arc(1.8, 1.22, 0.048, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "#5a6372"; c.lineWidth = 0.035;
      c.beginPath(); c.moveTo(1.52, 1.28); c.lineTo(1.38, 1.31); c.moveTo(1.6, 1.3); c.lineTo(1.64, 1.45); c.stroke();
      c.fillStyle = "#c9d2df"; c.beginPath(); c.ellipse(1.65, 1.47, 0.045, 0.03, 0, 0, Math.PI * 2); c.fill();
      // seat
      c.fillStyle = "#6b3f26";
      c.beginPath(); c.roundRect(0.26, 0.88, 0.62, 0.1, 0.05); c.fill();
      c.fillStyle = "rgba(255,255,255,0.18)"; c.fillRect(0.32, 0.95, 0.5, 0.02);
      c.fillStyle = "#ff3b3b"; c.beginPath(); c.ellipse(0.06, 0.58, 0.03, 0.06, 0, 0, Math.PI * 2); c.fill();
      // rider: jeans to the floorboard, navy jacket, arm to the bars, cream open-face helmet + goggles
      c.lineCap = "round";
      c.strokeStyle = "#3b5b8a"; c.lineWidth = 0.15;
      c.beginPath(); c.moveTo(0.64, 1.0); c.lineTo(1.08, 0.9); c.lineTo(1.12, 0.44); c.stroke();
      c.fillStyle = "#1f2430"; c.beginPath(); c.roundRect(1.06, 0.36, 0.22, 0.08, 0.03); c.fill();
      c.fillStyle = "#2f3a52";
      c.beginPath();
      c.moveTo(0.5, 0.96); c.lineTo(0.86, 0.96); c.lineTo(0.98, 1.3); c.quadraticCurveTo(0.78, 1.42, 0.62, 1.32);
      c.closePath(); c.fill();
      c.strokeStyle = "#3a4762"; c.lineWidth = 0.1;
      c.beginPath(); c.moveTo(0.88, 1.27); c.lineTo(1.16, 1.18); c.lineTo(1.38, 1.29); c.stroke();
      c.fillStyle = "#f2c9a0"; c.beginPath(); c.arc(1.38, 1.29, 0.04, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#f2c9a0"; c.beginPath(); c.arc(0.88, 1.46, 0.12, 0, Math.PI * 2); c.fill();
      c.fillStyle = v.accent;
      c.beginPath(); c.arc(0.84, 1.49, 0.15, -0.25, Math.PI * 1.15); c.closePath(); c.fill();
      c.fillStyle = shade(v.accent, -0.15); c.fillRect(0.7, 1.47, 0.24, 0.025);
      c.fillStyle = "#3b414c"; c.beginPath(); c.roundRect(0.9, 1.48, 0.13, 0.065, 0.02); c.fill();
      c.fillStyle = "#9fd8ff"; c.fillRect(0.94, 1.49, 0.07, 0.045);
      // lift jet under the floorboard
      return [port(c, 1.12, 0.27, 0.3)];
    },
  },
  minibus: {
    len: 5.0, height: 2.3,
    wheels: [{ x: 0.95, y: 0.36, r: 0.36 }, { x: 4.0, y: 0.36, r: 0.36 }],
    draw(c, v) {
      const noz: Nozzle[] = [];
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
      // lift jets between the axles, under the floor
      noz.push(port(c, 1.75, 0.29, 0.46), port(c, 3.2, 0.29, 0.46));
      return noz;
    },
  },
  icecream: {
    len: 4.8, height: 2.45,
    wheels: [{ x: 0.95, y: 0.35, r: 0.35 }, { x: 3.85, y: 0.35, r: 0.35 }],
    draw(c, v) {
      const noz: Nozzle[] = [];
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
      // lift jets between the axles, under the floor
      noz.push(port(c, 1.75, 0.29, 0.44), port(c, 3.05, 0.29, 0.44));
      return noz;
    },
  },
  lorry: {
    len: 6.2, height: 2.6,
    wheels: [{ x: 0.9, y: 0.4, r: 0.4 }, { x: 1.85, y: 0.4, r: 0.4 }, { x: 5.25, y: 0.4, r: 0.4 }],
    draw(c, v) {
      const noz: Nozzle[] = [];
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
      // three lift jets along the chassis: under the trailer and behind the cab
      noz.push(port(c, 2.85, 0.43, 0.48), port(c, 3.75, 0.43, 0.48), port(c, 4.6, 0.43, 0.44));
      return noz;
    },
  },
};

function drawWheel(c: CanvasRenderingContext2D, r: number, rim: "plain" | "sport" | "classic" = "plain"): void {
  c.fillStyle = "#15171c";
  c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  if (rim === "sport") {
    // low-profile tyre, big dark multi-spoke rim, red brake caliper
    c.fillStyle = "#2a2d34";
    c.beginPath(); c.arc(0, 0, r * 0.8, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#d32f2f";
    c.beginPath(); c.arc(0, 0, r * 0.58, Math.PI * 0.6, Math.PI * 1.05); c.arc(0, 0, r * 0.42, Math.PI * 1.05, Math.PI * 0.6, true); c.fill();
    c.strokeStyle = "#9aa3b0"; c.lineWidth = r * 0.07;
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      c.beginPath(); c.moveTo(Math.cos(a) * r * 0.16, Math.sin(a) * r * 0.16); c.lineTo(Math.cos(a + 0.12) * r * 0.76, Math.sin(a + 0.12) * r * 0.76); c.stroke();
    }
    c.strokeStyle = "#c3cad4"; c.lineWidth = r * 0.05;
    c.beginPath(); c.arc(0, 0, r * 0.79, 0, Math.PI * 2); c.stroke();
    c.fillStyle = "#3b414c"; c.beginPath(); c.arc(0, 0, r * 0.15, 0, Math.PI * 2); c.fill();
    return;
  }
  if (rim === "classic") {
    // small split rim, cream hub
    c.fillStyle = "#d9dde4";
    c.beginPath(); c.arc(0, 0, r * 0.62, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f4efe2";
    c.beginPath(); c.arc(0, 0, r * 0.4, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#8d96a3";
    for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; c.beginPath(); c.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, r * 0.05, 0, Math.PI * 2); c.fill(); }
    c.fillStyle = "#5a6372"; c.beginPath(); c.arc(0, 0, r * 0.1, 0, Math.PI * 2); c.fill();
    return;
  }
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

/** Plan views for the roll: roof (seen from above) and underside. len along x, depth along y.
 *  Anything left transparent shows the vehicle as narrower there (noses, the scooter's rider). */
type PlanFn = (c: CanvasRenderingContext2D, v: Vehicle, len: number, d: number) => void;

function planGrad(c: CanvasRenderingContext2D, col: string, d: number): CanvasGradient {
  // across the width: darker at both edges, a highlight along the spine
  const g = c.createLinearGradient(0, 0, 0, d);
  g.addColorStop(0, shade(col, -0.35));
  g.addColorStop(0.3, col);
  g.addColorStop(0.5, shade(col, 0.22));
  g.addColorStop(0.7, col);
  g.addColorStop(1, shade(col, -0.35));
  return g;
}

const ROOFS: Partial<Record<VehicleId, PlanFn>> = {
  hero(c, v, len, d) {
    // wedge plan: full width at the rear, tapering to a rounded nose
    c.fillStyle = planGrad(c, v.body, d);
    c.beginPath();
    c.moveTo(0.08, d * 0.1);
    c.quadraticCurveTo(0.02, d * 0.5, 0.08, d * 0.9);
    c.lineTo(3.4, d * 0.97);
    c.quadraticCurveTo(4.5, d * 0.9, 4.58, d * 0.5);
    c.quadraticCurveTo(4.5, d * 0.1, 3.4, d * 0.03);
    c.closePath();
    c.fill();
    // engine cover louvres
    c.fillStyle = "rgba(10,10,14,0.8)";
    for (let i = 0; i < 6; i++) c.fillRect(0.45 + i * 0.17, d * 0.3, 0.07, d * 0.4);
    // canopy
    const g = c.createLinearGradient(1.7, 0, 3.25, 0);
    g.addColorStop(0, "#1a2433"); g.addColorStop(0.7, "#2c4766"); g.addColorStop(1, "#8fb3d6");
    c.fillStyle = g;
    c.beginPath(); c.roundRect(1.7, d * 0.2, 1.55, d * 0.6, d * 0.22); c.fill();
    c.fillStyle = "rgba(255,255,255,0.35)"; c.fillRect(2.7, d * 0.28, 0.12, d * 0.44);
    // mirrors, lights
    c.fillStyle = shade(v.body, -0.2);
    c.beginPath(); c.ellipse(3.05, d * 0.06, 0.12, 0.06, 0, 0, Math.PI * 2); c.ellipse(3.05, d * 0.94, 0.12, 0.06, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#eaf6ff"; c.fillRect(4.15, d * 0.14, 0.25, 0.08); c.fillRect(4.15, d * 0.86 - 0.08, 0.25, 0.08);
    c.fillStyle = "#ff2d2d"; c.fillRect(0.07, d * 0.12, 0.06, d * 0.76);
  },
  scooter(c, v, len, d) {
    const g = planGrad(c, v.body, d);
    c.fillStyle = g;
    c.beginPath(); c.ellipse(0.5, d / 2, 0.46, d * 0.45, 0, 0, Math.PI * 2); c.fill(); // rear cowl
    c.fillRect(0.8, d * 0.3, 0.7, d * 0.4); // floorboard
    c.beginPath(); c.roundRect(1.45, d * 0.22, 0.3, d * 0.56, 0.1); c.fill(); // leg shield
    c.beginPath(); c.roundRect(1.4, d * 0.38, 0.55, d * 0.24, 0.08); c.fill(); // front fender
    c.fillStyle = "#6b3f26"; c.beginPath(); c.roundRect(0.28, d * 0.32, 0.6, d * 0.36, 0.08); c.fill(); // seat
    c.strokeStyle = "#5a6372"; c.lineWidth = 0.05; c.beginPath(); c.moveTo(1.55, d * 0.06); c.lineTo(1.55, d * 0.94); c.stroke(); // bars
    c.fillStyle = "#2f3a52"; c.beginPath(); c.ellipse(0.75, d / 2, 0.16, d * 0.36, 0, 0, Math.PI * 2); c.fill(); // shoulders
    c.strokeStyle = "#3a4762"; c.lineWidth = 0.09; c.beginPath(); c.moveTo(0.8, d * 0.22); c.lineTo(1.5, d * 0.12); c.moveTo(0.8, d * 0.78); c.lineTo(1.5, d * 0.88); c.stroke();
    c.fillStyle = v.accent; c.beginPath(); c.arc(0.84, d / 2, 0.15, 0, Math.PI * 2); c.fill(); // helmet
    c.fillStyle = "#3b414c"; c.fillRect(0.96, d / 2 - 0.12, 0.05, 0.24);
  },
  icecream(c, v, len, d) {
    c.fillStyle = planGrad(c, v.body, d);
    c.beginPath(); c.roundRect(0.05, 0.03, len - 0.1, d - 0.06, 0.3); c.fill();
    c.fillStyle = v.bodyDark;
    for (let i = 0; i < 7; i++) { c.beginPath(); c.arc(0.3 + i * 0.5, 0.08, 0.2, 0, Math.PI); c.fill(); c.beginPath(); c.arc(0.3 + i * 0.5, d - 0.08, 0.2, Math.PI, 0); c.fill(); }
    c.fillStyle = glass(c, d * 0.2, d * 0.8); c.beginPath(); c.roundRect(3.75, d * 0.18, 0.55, d * 0.64, 0.12); c.fill();
    c.fillStyle = "#d9a066"; c.beginPath(); c.arc(1.8, d / 2, 0.3, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#f6a6c8"; c.beginPath(); c.arc(1.8, d / 2, 0.22, 0, Math.PI * 2); c.fill();
    c.fillStyle = v.accent; c.beginPath(); c.arc(1.82, d / 2, 0.14, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#e8262f"; c.beginPath(); c.arc(1.84, d / 2, 0.06, 0, Math.PI * 2); c.fill();
  },
  lorry(c, v, len, d) {
    c.fillStyle = planGrad(c, v.accent, d);
    c.beginPath(); c.roundRect(0.05, 0.03, 4.2, d - 0.06, 0.12); c.fill();
    c.strokeStyle = "rgba(0,0,0,0.14)"; c.lineWidth = 0.05;
    for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(0.05 + i * 0.7, 0.1); c.lineTo(0.05 + i * 0.7, d - 0.1); c.stroke(); }
    c.fillStyle = planGrad(c, v.body, d);
    c.beginPath(); c.roundRect(4.35, 0.08, 1.8, d - 0.16, 0.35); c.fill();
    c.fillStyle = glass(c, d * 0.2, d * 0.8); c.beginPath(); c.roundRect(5.55, d * 0.16, 0.45, d * 0.68, 0.12); c.fill();
    c.fillStyle = "#ffd23f"; c.fillRect(4.6, d * 0.4, 0.5, d * 0.2);
  },
  minibus(c, v, len, d) {
    c.fillStyle = planGrad(c, v.body, d);
    c.beginPath(); c.roundRect(0.05, 0.03, len - 0.1, d - 0.06, 0.4); c.fill();
    c.fillStyle = shade(v.body, 0.35); c.beginPath(); c.roundRect(0.3, d * 0.18, 3.6, d * 0.64, 0.2); c.fill();
    c.fillStyle = "rgba(0,0,0,0.25)"; c.fillRect(1.0, d * 0.35, 0.5, d * 0.3); c.fillRect(2.4, d * 0.35, 0.5, d * 0.3);
    c.fillStyle = glass(c, d * 0.2, d * 0.8); c.beginPath(); c.roundRect(4.1, d * 0.14, 0.6, d * 0.72, 0.15); c.fill();
  },
};

function roofFace(c: CanvasRenderingContext2D, v: Vehicle, len: number, depth: number): void {
  const custom = ROOFS[v.id];
  if (custom) return custom(c, v, len, depth);
  const d = depth;
  c.fillStyle = planGrad(c, v.body, d);
  c.beginPath(); c.roundRect(0.05, 0.02, len - 0.1, d - 0.04, Math.min(0.45, d * 0.3)); c.fill();
  c.fillStyle = glass(c, d * 0.15, d * 0.85);
  c.beginPath(); c.roundRect(len * 0.42, d * 0.18, len * 0.2, d * 0.64, 0.12); c.fill();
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

/** Samples the side art's outline: for each slice along the length, the top and bottom of the body. */
function sampleProfile(img: HTMLCanvasElement | HTMLImageElement, ox: number, oy: number, cw: number, ch: number, len: number): Profile {
  const W = img.width, H = img.height;
  let data: Uint8ClampedArray;
  try {
    const cv = document.createElement("canvas");
    cv.width = W;
    cv.height = H;
    const k = cv.getContext("2d", { willReadFrequently: true })!;
    k.drawImage(img, 0, 0);
    data = k.getImageData(0, 0, W, H).data;
  } catch {
    return { xs: [0, len], top: [1, 1], bot: [0.2, 0.2] };
  }
  const n = Math.max(24, Math.round(len * 14));
  const xs: number[] = [], top: number[] = [], bot: number[] = [];
  for (let i = 0; i <= n; i++) {
    const x = (i / n) * len;
    const px = Math.min(W - 1, Math.max(0, Math.round(((x - ox) / cw) * W)));
    let t = -1, b = -1;
    for (let r = 0; r < H; r++) if (data[(r * W + px) * 4 + 3] > 140) { t = r; break; }
    for (let r = H - 1; r >= 0; r--) if (data[(r * W + px) * 4 + 3] > 140) { b = r; break; }
    xs.push(x);
    top.push(t < 0 ? NaN : oy + ch - (t / H) * ch);
    bot.push(b < 0 ? NaN : oy + ch - ((b + 1) / H) * ch);
  }
  return { xs, top, bot };
}

export function vehicleArt(v: Vehicle, ppm: number): VehArt {
  const key = v.id + "@" + ppm.toFixed(2);
  const hit = artCache.get(key);
  if (hit) return hit;
  const spec = SIDES[v.id];
  const pad = 0.7;
  let nozzles: Nozzle[] = [];
  const sideCv = mk(spec.len + pad * 2, spec.height + pad * 2, ppm, pad, pad, (c) => { nozzles = spec.draw(c, v); });
  const rmax = Math.max(...spec.wheels.map((w) => w.r));
  const wheelArt = mk(rmax * 2 + 0.1, rmax * 2 + 0.1, ppm, rmax + 0.05, rmax + 0.05, (c) => drawWheel(c, rmax, spec.rim));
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
      profile: sampleProfile(img, 0, 0, w, h, v.len),
      nozzles: [meta.nozzle ? { x: meta.nozzle[0] * w, y: meta.nozzle[1] * h, a: DOWN, s: 0.45 } : { x: w * 0.3, y: 0.15, a: DOWN, s: 0.45 }],
    };
  } else {
    art = {
      side: sideCv, roof, under, ox: -pad, oy: -pad, cw: spec.len + pad * 2, ch: spec.height + pad * 2,
      wheels: spec.wheels, wheelArt, nozzles, sprite: false,
      profile: sampleProfile(sideCv, -pad, -pad, spec.len + pad * 2, spec.height + pad * 2, spec.len),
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
