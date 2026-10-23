// bubble.ts — the shield: a soap bubble blown in the shape of the vehicle.
//
// Built once per vehicle and scale from the vehicle's own side art: the outline (body + wheels)
// is grown outward by drawing it around a circle (a cheap dilation that also rounds the corners
// like a bubble), then turned into a faint film plus a rim of soap-film colours. It's drawn in
// the vehicle's own transform, so it tilts, rolls and lands with it, and it wobbles like jelly.
import type { VehArt } from "./art";

export interface BubbleArt {
  film: HTMLCanvasElement; // faint fill inside the bubble
  rimA: HTMLCanvasElement; // the rim in two colour washes, cross-faded for a shimmer
  rimB: HTMLCanvasElement;
}

const cache = new WeakMap<VehArt, Map<number, BubbleArt>>();

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext("2d")!];
}

/** The vehicle's outline (body and wheels) as a solid mask, same frame as art.side. */
function silhouette(art: VehArt, ppmPx: number, W: number, H: number): HTMLCanvasElement {
  const [cv, c] = canvas(W, H);
  c.drawImage(art.side, 0, 0, W, H);
  for (const wh of art.wheels) {
    const s = (wh.r * 2 + 0.1) * ppmPx;
    c.drawImage(art.wheelArt, (wh.x - art.ox) * ppmPx - s / 2, (art.oy + art.ch - wh.y) * ppmPx - s / 2, s, s);
  }
  return cv;
}

/** Grows a mask outward by r px (round corners), solid white. */
function dilate(src: HTMLCanvasElement, r: number): HTMLCanvasElement {
  const [cv, c] = canvas(src.width, src.height);
  const steps = 28;
  for (const k of [0.34, 0.67, 1]) {
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      c.drawImage(src, Math.cos(a) * r * k, Math.sin(a) * r * k);
    }
  }
  c.drawImage(src, 0, 0);
  c.globalCompositeOperation = "source-in";
  c.fillStyle = "#fff";
  c.fillRect(0, 0, cv.width, cv.height);
  return cv;
}

/** Paints a mask with a colour wash (keeps its alpha). */
function wash(mask: HTMLCanvasElement, stops: [number, string][], angle: number): HTMLCanvasElement {
  const [cv, c] = canvas(mask.width, mask.height);
  c.drawImage(mask, 0, 0);
  c.globalCompositeOperation = "source-in";
  const L = Math.hypot(cv.width, cv.height) / 2;
  const cx = cv.width / 2, cy = cv.height / 2;
  const g = c.createLinearGradient(cx - Math.cos(angle) * L, cy - Math.sin(angle) * L, cx + Math.cos(angle) * L, cy + Math.sin(angle) * L);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g;
  c.fillRect(0, 0, cv.width, cv.height);
  return cv;
}

export function bubbleArt(art: VehArt, ppmPx: number): BubbleArt {
  let m = cache.get(art);
  if (!m) cache.set(art, (m = new Map()));
  const key = Math.round(ppmPx * 100);
  const hit = m.get(key);
  if (hit) return hit;
  const W = Math.ceil(art.cw * ppmPx), H = Math.ceil(art.ch * ppmPx);
  const sil = silhouette(art, ppmPx, W, H);
  const grow = 0.34 * ppmPx; // the bubble sits ~34 cm off the bodywork
  const rimW = Math.max(2, 0.085 * ppmPx);
  const outer = dilate(sil, grow);
  const inner = dilate(sil, grow - rimW);
  // rim = outer minus inner
  const [rim, rc] = canvas(W, H);
  rc.drawImage(outer, 0, 0);
  rc.globalCompositeOperation = "destination-out";
  rc.drawImage(inner, 0, 0);
  // a softer inner rim, like the thick bottom of a real bubble
  const [rim2, r2] = canvas(W, H);
  r2.drawImage(inner, 0, 0);
  r2.globalCompositeOperation = "destination-out";
  r2.drawImage(dilate(sil, grow - rimW * 3), 0, 0);
  const [rimMask, rm] = canvas(W, H);
  rm.drawImage(rim, 0, 0);
  rm.globalAlpha = 0.35;
  rm.drawImage(rim2, 0, 0);

  const filmStops: [number, string][] = [[0, "rgba(160,220,255,0.26)"], [0.5, "rgba(200,240,255,0.13)"], [1, "rgba(255,190,240,0.22)"]];
  const film = wash(outer, filmStops, -0.4);
  const rimA = wash(rimMask, [[0, "rgba(140,220,255,0.95)"], [0.3, "rgba(255,255,255,0.95)"], [0.55, "rgba(255,170,230,0.9)"], [0.8, "rgba(170,255,210,0.9)"], [1, "rgba(140,200,255,0.95)"]], 0.3);
  const rimB = wash(rimMask, [[0, "rgba(255,190,235,0.9)"], [0.3, "rgba(170,240,255,0.95)"], [0.6, "rgba(255,255,255,0.95)"], [0.85, "rgba(200,170,255,0.9)"], [1, "rgba(150,255,220,0.9)"]], 1.9);
  const b = { film, rimA, rimB };
  m.set(key, b);
  return b;
}

/**
 * Draws the bubble in the vehicle's frame (the canvas is at the vehicle's centre, pitched).
 * ky squashes it vertically for the roll; `scale` and `alpha` drive the grow and pop animations.
 */
export function drawBubble(
  c: CanvasRenderingContext2D, art: VehArt, b: BubbleArt, len: number, h: number, ppm: number,
  t: number, ky: number, scale: number, alpha: number, double: boolean,
): void {
  const x = (art.ox - len / 2) * ppm, y = -(art.oy + art.ch - h / 2) * ppm;
  const w = art.cw * ppm, hh = art.ch * ppm;
  // jelly wobble: x and y breathe out of step
  const wx = 1 + Math.sin(t * 5.2) * 0.018, wy = 1 + Math.sin(t * 5.2 + 1.9) * 0.03;
  c.save();
  c.scale(scale * wx, scale * wy * ky);
  c.globalAlpha = alpha;
  c.drawImage(b.film, x, y, w, hh);
  const k = 0.5 + 0.5 * Math.sin(t * 2.3);
  c.globalAlpha = alpha * (1 - k);
  c.drawImage(b.rimA, x, y, w, hh);
  c.globalAlpha = alpha * k;
  c.drawImage(b.rimB, x, y, w, hh);
  if (double) {
    // a second, looser skin for the Big Haul's second shield
    c.save();
    c.scale(1.07, 1.14); // about the vehicle's centre
    c.globalAlpha = alpha * 0.5;
    c.drawImage(b.rimB, x, y, w, hh);
    c.restore();
  }
  // the shine: a white streak near the top-left that slides a little
  c.globalAlpha = alpha * 0.85;
  c.fillStyle = "#fff";
  c.beginPath();
  const sx = -len * 0.28 * ppm + Math.sin(t * 1.3) * 0.12 * ppm, sy = -(h / 2 + 0.1) * ppm;
  c.ellipse(sx, sy, 0.42 * ppm, 0.07 * ppm, -0.12, 0, Math.PI * 2);
  c.fill();
  c.globalAlpha = alpha * 0.6;
  c.beginPath();
  c.ellipse(sx + 0.62 * ppm, sy + 0.02 * ppm, 0.09 * ppm, 0.05 * ppm, -0.12, 0, Math.PI * 2);
  c.fill();
  c.restore();
}
