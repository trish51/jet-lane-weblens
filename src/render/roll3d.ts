// roll3d.ts — the barrel roll, drawn as a real 3D roll of an extruded vehicle.
//
// Each vehicle is treated as its side outline pushed out to its width (v.depth): two side faces
// (the art) and a skin around the outline (the roof on top, the underside below). Rolling around
// the long axis (x) by θ, with y up and z toward the viewer:
//     y' = y·cosθ − z·sinθ          (orthographic: x stays x)
// so a side face is the art squashed by cosθ and shifted by ∓(w/2)·sinθ, and the skin at height
// y(x) spans y(x)·cosθ ± (w/2)·sinθ. Drawing the skin slice by slice along the outline makes the
// roof bend over the bonnet, cabin and boot like a real body, and lighting each face by its
// normal sells the turn.
import type { Vehicle } from "../vehicles";
import type { VehArt } from "./art";

const LIGHT = { x: -0.3, y: 0.8, z: 0.52 }; // from up, front, a little behind: unit length
const AMB = 0.42;
const lit = (nx: number, ny: number, nz: number) => AMB + (1 - AMB) * Math.max(0, nx * LIGHT.x + ny * LIGHT.y + nz * LIGHT.z);
const SIDE_REF = lit(0, 0, 1); // an upright side face: drawn as is

let faceCv: HTMLCanvasElement | null = null;

/** The side face with its wheels at their current spin, on an offscreen canvas (device px). */
function sideFrame(art: VehArt, v: Vehicle, ppmPx: number, wheelRot: number, dark: number, light: number): HTMLCanvasElement {
  const W = Math.ceil(art.cw * ppmPx), H = Math.ceil(art.ch * ppmPx);
  if (!faceCv) faceCv = document.createElement("canvas");
  if (faceCv.width !== W || faceCv.height !== H) {
    faceCv.width = W;
    faceCv.height = H;
  }
  const c = faceCv.getContext("2d")!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = "source-over";
  c.clearRect(0, 0, W, H);
  c.drawImage(art.side, 0, 0, W, H);
  for (const wh of art.wheels) {
    const s = (wh.r * 2 + 0.1) * ppmPx;
    c.save();
    c.translate((wh.x - art.ox) * ppmPx, (art.oy + art.ch - wh.y) * ppmPx);
    c.rotate(wheelRot / wh.r);
    c.drawImage(art.wheelArt, -s / 2, -s / 2, s, s);
    c.restore();
  }
  // shade the whole face by how much it faces the light
  c.globalCompositeOperation = "source-atop";
  if (dark > 0.01) {
    c.fillStyle = `rgba(8,12,24,${dark.toFixed(3)})`;
    c.fillRect(0, 0, W, H);
  }
  if (light > 0.01) {
    c.fillStyle = `rgba(255,255,255,${light.toFixed(3)})`;
    c.fillRect(0, 0, W, H);
  }
  c.globalCompositeOperation = "source-over";
  return faceCv;
}

/**
 * Draws the vehicle rolled by `roll` radians. The canvas is already translated to the vehicle's
 * centre (and pitched); 1 metre = ppm px, y down on the canvas. `flames` draws the jet flames
 * given a vertical squash factor (they're drawn first, behind the body).
 */
export function drawRolled(
  c: CanvasRenderingContext2D, art: VehArt, v: Vehicle, roll: number, ppm: number, dpr: number,
  wheelRot: number, flames: (squash: number) => void,
): void {
  const co = Math.cos(roll), si = Math.sin(roll);
  const d = (v.depth / 2) * 0.72; // a touch slimmer than life: reads better side-on
  const h2 = v.height / 2;
  const len = v.len;
  const P = art.profile;
  // y-up metres around the centre -> canvas px
  const X = (x: number) => (x - len / 2) * ppm;
  const Y = (y: number) => -y * ppm;

  flames(co);

  // ---- the skin (roof when si > 0, underside when si < 0)
  const top = si > 0;
  const tex = top ? art.roof : art.under;
  const prof = top ? P.top : P.bot;
  const sgn = top ? 1 : -1;
  if (Math.abs(si) > 0.01) {
    const n = P.xs.length;
    const tw = tex.width;
    let prevY = NaN;
    for (let i = 0; i < n - 1; i++) {
      const y0 = prof[i], y1 = prof[i + 1];
      if (Number.isNaN(y0) || Number.isNaN(y1)) continue;
      const x0 = P.xs[i], x1 = P.xs[i + 1];
      const ym = (y0 + y1) / 2 - h2;
      // centre line of this slice of skin, and its half-thickness on screen
      const cy = ym * co;
      const half = d * Math.abs(si);
      const sx = X(x0) - 0.4, sw = X(x1) - X(x0) + 0.8;
      c.drawImage(tex, (x0 / len) * tw, 0, Math.max(1, ((x1 - x0) / len) * tw), tex.height, sx, Y(cy + half), sw, half * 2 * ppm);
      // light it by the slope of the outline here (bonnet, windscreen, roof, boot all differ)
      const slope = (y1 - y0) / (x1 - x0);
      const k = 1 / Math.hypot(slope, 1);
      const nx = -slope * k * sgn, ny0 = k * sgn;
      const b = lit(nx, ny0 * co, ny0 * si);
      const ref = lit(0, 1, 0.0001) * 0.92;
      const dark = Math.max(0, (ref - b) / ref) * 0.75;
      if (dark > 0.02) {
        c.fillStyle = `rgba(8,12,24,${dark.toFixed(3)})`;
        c.fillRect(sx, Y(cy + half), sw, half * 2 * ppm);
      }
      prevY = cy;
    }
    void prevY;
  }

  // ---- the side face that's turned toward us (right side when co > 0, left side when co < 0)
  if (Math.abs(co) > 0.015) {
    const nz = Math.abs(co); // its normal's z (toward the viewer)
    const ny = co > 0 ? -si : si; // and y
    const b = lit(0, ny, nz);
    const dark = Math.max(0, (SIDE_REF - b) / SIDE_REF) * 0.85;
    const light = Math.max(0, (b - SIDE_REF) / (1 - SIDE_REF)) * 0.25;
    const face = sideFrame(art, v, ppm * dpr, wheelRot, dark, light);
    const zFace = co > 0 ? d : -d;
    c.save();
    c.translate(0, Y(-zFace * si));
    c.scale(1, co);
    c.drawImage(face, X(art.ox), Y(art.oy + art.ch - h2), art.cw * ppm, art.ch * ppm);
    c.restore();
    // a crisp crease where the face meets the skin
    if (Math.abs(si) > 0.05) {
      c.strokeStyle = "rgba(10,12,20,0.35)";
      c.lineWidth = 1;
      c.beginPath();
      let started = false;
      for (let i = 0; i < P.xs.length; i++) {
        const y = prof[i];
        if (Number.isNaN(y)) { started = false; continue; }
        const yy = (y - h2) * co - zFace * si;
        if (!started) { c.moveTo(X(P.xs[i]), Y(yy)); started = true; } else c.lineTo(X(P.xs[i]), Y(yy));
      }
      c.stroke();
    }
  }
}
