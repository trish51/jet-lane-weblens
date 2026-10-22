// scene.ts — the world behind and under the car: sky gradient, sun, three cloud layers,
// distant mountains, a city skyline, green hills, the road with lane markings, and the verge.
// Every parallax layer is a seamless tile pre-rendered at device resolution on resize.
import { rng } from "../sim";

export interface Layout {
  W: number; // CSS px
  H: number;
  dpr: number;
  ppm: number; // CSS px per metre
  roadY: number; // near-lane contact line, CSS px
  carX: number; // car centre on screen, CSS px
  topY: number; // ceiling line, CSS px
  horizonY: number;
  safeTop: number;
}

/** Road geometry relative to roadY, in metres (positive = down the screen). */
export const ROAD = { far: -2.15, center: -1.05, farLane: -1.5, near: 0.72, kerb: 0.3 };

interface Tile { cv: HTMLCanvasElement; w: number; h: number; y: number; k: number }
interface CloudSpot { x: number; y: number; s: number; v: number }
interface CloudLayer { k: number; period: number; spots: CloudSpot[]; alpha: number }

function canvas(w: number, h: number, dpr: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement("canvas");
  cv.width = Math.ceil(w * dpr);
  cv.height = Math.ceil(h * dpr);
  const c = cv.getContext("2d")!;
  c.scale(dpr, dpr);
  return [cv, c];
}

/** Periodic ridge height (0..1) built from integer-frequency sines, so it tiles seamlessly. */
function ridge(r: () => number, n: number): (u: number) => number {
  const terms = Array.from({ length: n }, (_, i) => ({ f: i + 1 + Math.floor(r() * 2), a: 1 / (i + 1.3), p: r() * Math.PI * 2 }));
  const norm = terms.reduce((s, t) => s + t.a, 0);
  return (u) => 0.5 + terms.reduce((s, t) => s + t.a * Math.sin(u * Math.PI * 2 * t.f + t.p), 0) / (2 * norm);
}

export class Scene {
  L!: Layout;
  private mountains!: Tile;
  private city!: Tile;
  private hills!: Tile;
  private verge!: Tile;
  private rail!: Tile;
  private clouds: HTMLCanvasElement[] = [];
  private cloudLayers: CloudLayer[] = [];

  build(L: Layout): void {
    this.L = L;
    const r = rng(7);
    const TW = Math.max(700, Math.round(L.W * 2));
    const { dpr } = L;
    const farEdge = L.roadY + ROAD.far * L.ppm;

    // ---- mountains: pale blue, hazy
    {
      const h = L.H * 0.2;
      const [cv, c] = canvas(TW, h, dpr);
      const f = ridge(r, 5);
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#a9c8ea");
      g.addColorStop(1, "#cfe3f6");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= TW; x += 4) c.lineTo(x, h * (0.08 + 0.75 * (1 - f(x / TW))));
      c.lineTo(TW, h);
      c.fill();
      // snow caps on the tallest peaks: a band under the ridge line, only where it's high
      c.save();
      c.clip();
      c.fillStyle = "rgba(255,255,255,0.8)";
      c.beginPath();
      const snowLine = h * 0.34;
      for (let x = 0; x <= TW; x += 3) c.lineTo(x, Math.min(snowLine, h * (0.08 + 0.75 * (1 - f(x / TW)))));
      for (let x = TW; x >= 0; x -= 3) {
        const y = h * (0.08 + 0.75 * (1 - f(x / TW)));
        c.lineTo(x, Math.min(snowLine, y + Math.max(0, snowLine - y) * 0.45 + Math.sin(x * 0.15) * 2));
      }
      c.closePath();
      c.fill();
      c.restore();
      this.mountains = { cv, w: TW, h, y: farEdge - L.ppm * 4.2 - h * 0.85, k: 0.05 };
    }

    // ---- city skyline: soft blue-grey towers with window rows
    {
      const h = L.H * 0.17;
      const [cv, c] = canvas(TW, h, dpr);
      let x = 0;
      const towers: [number, number, number][] = [];
      while (x < TW) {
        let w = 18 + r() * 34;
        if (TW - (x + w) < 18) w = TW - x;
        const th = h * (0.25 + r() * 0.7);
        towers.push([x, w, th]);
        x += w + (r() < 0.3 ? 4 + r() * 10 : 0);
      }
      for (const [tx, tw, th] of towers) {
        const tint = r();
        const g = c.createLinearGradient(0, h - th, 0, h);
        g.addColorStop(0, tint < 0.5 ? "#9fb8d6" : "#b2c4dc");
        g.addColorStop(1, "#c7d8ec");
        c.fillStyle = g;
        c.fillRect(tx, h - th, tw - 2, th);
        c.fillStyle = "rgba(255,255,255,0.35)";
        c.fillRect(tx, h - th, 3, th);
        c.fillStyle = "rgba(90,120,160,0.22)";
        for (let wy = h - th + 6; wy < h - 6; wy += 7) for (let wx = tx + 5; wx < tx + tw - 6; wx += 6) if (r() < 0.75) c.fillRect(wx, wy, 3, 3);
        if (r() < 0.25) {
          c.fillStyle = "#9fb8d6";
          c.fillRect(tx + tw / 2 - 1, h - th - 10, 2, 10);
        }
      }
      this.city = { cv, w: TW, h, y: farEdge - L.ppm * 2.2 - h * 0.92, k: 0.12 };
    }

    // ---- green hills with round trees
    {
      const h = L.H * 0.12;
      const [cv, c] = canvas(TW, h, dpr);
      const f = ridge(r, 4);
      const top = (x: number) => h * (0.3 + 0.5 * (1 - f(x / TW)));
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#8fd16a");
      g.addColorStop(1, "#5daa4a");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, h);
      for (let x = 0; x <= TW; x += 4) c.lineTo(x, top(x));
      c.lineTo(TW, h);
      c.fill();
      // light rim
      c.strokeStyle = "rgba(230,255,190,0.6)";
      c.lineWidth = 2;
      c.beginPath();
      for (let x = 0; x <= TW; x += 4) (x ? c.lineTo(x, top(x) + 1) : c.moveTo(x, top(x) + 1));
      c.stroke();
      // trees (skip near the seam so nothing gets cut in half)
      for (let x = 14; x < TW - 14; x += 10 + r() * 30) {
        const y = top(x) + 2;
        const s = 5 + r() * 6;
        c.fillStyle = "#6b4b2b";
        c.fillRect(x - 1, y - s * 0.6, 2, s * 0.8);
        c.fillStyle = r() < 0.5 ? "#4f9e43" : "#5fb24d";
        c.beginPath();
        c.arc(x, y - s * 1.1, s * 0.75, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = "rgba(255,255,255,0.18)";
        c.beginPath();
        c.arc(x - s * 0.25, y - s * 1.35, s * 0.32, 0, Math.PI * 2);
        c.fill();
      }
      this.hills = { cv, w: TW, h, y: farEdge - h + 2, k: 0.3 };
    }

    // ---- far guardrail (moves with the road)
    {
      const seg = L.ppm * 4; // one post every 4 m
      const w = Math.round(seg * Math.max(1, Math.round(TW / seg)));
      const h = L.ppm * 0.9;
      const [cv, c] = canvas(w, h, dpr);
      for (let x = 0; x < w; x += seg) {
        c.fillStyle = "#8b95a3";
        c.fillRect(x + seg * 0.45, h * 0.3, Math.max(2, L.ppm * 0.12), h * 0.7);
      }
      const g = c.createLinearGradient(0, h * 0.18, 0, h * 0.5);
      g.addColorStop(0, "#f2f5f9");
      g.addColorStop(1, "#a6b0bd");
      c.fillStyle = g;
      c.fillRect(0, h * 0.18, w, h * 0.3);
      this.rail = { cv, w, h, y: farEdge - h * 0.85, k: 1 };
    }

    // ---- near verge: grass, flowers, tufts (moves a little faster than the road: depth)
    {
      const y0 = L.roadY + (ROAD.near + ROAD.kerb) * L.ppm;
      const h = Math.max(20, L.H - y0);
      const [cv, c] = canvas(TW, h, dpr);
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, "#7cc95a");
      g.addColorStop(1, "#4f9a3e");
      c.fillStyle = g;
      c.fillRect(0, 0, TW, h);
      for (let i = 0; i < TW / 3; i++) {
        const x = r() * TW, y = 4 + r() * (h - 4);
        c.strokeStyle = r() < 0.5 ? "rgba(40,110,40,0.55)" : "rgba(180,240,140,0.5)";
        c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 4, y - 4 - r() * 5); c.stroke();
      }
      const flower = ["#ffffff", "#ffd23f", "#ff7aa8"];
      for (let i = 0; i < TW / 40; i++) {
        const x = 8 + r() * (TW - 16), y = 8 + r() * (h - 12);
        c.fillStyle = flower[i % 3];
        c.beginPath(); c.arc(x, y, 1.8, 0, Math.PI * 2); c.fill();
      }
      this.verge = { cv, w: TW, h, y: y0, k: 1.15 };
    }

    // ---- clouds: soft puffs, white top fading to blue-grey underside
    const r2 = rng(11);
    this.clouds = [];
    for (let i = 0; i < 6; i++) {
      const w = 160, h = 80;
      const [cv, c] = canvas(w, h, dpr);
      const puffs: [number, number, number][] = [];
      const n = 5 + Math.floor(r2() * 4);
      for (let k = 0; k < n; k++) {
        const t = k / (n - 1);
        const pr = 14 + Math.sin(t * Math.PI) * (12 + r2() * 12);
        puffs.push([24 + t * (w - 48), h - 18 - pr * 0.55 + (r2() - 0.5) * 6, pr]);
      }
      c.shadowColor = "rgba(255,255,255,0.9)";
      c.shadowBlur = 8;
      c.fillStyle = "#fff";
      c.beginPath();
      for (const [x, y, pr] of puffs) { c.moveTo(x + pr, y); c.arc(x, y, pr, 0, Math.PI * 2); }
      c.roundRect(20, h - 30, w - 40, 16, 8);
      c.fill();
      c.shadowBlur = 0;
      c.globalCompositeOperation = "source-atop";
      const g = c.createLinearGradient(0, 10, 0, h - 12);
      g.addColorStop(0, "rgba(255,255,255,0)");
      g.addColorStop(0.55, "rgba(255,255,255,0)");
      g.addColorStop(1, "rgba(170,200,232,0.75)");
      c.fillStyle = g;
      c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "source-over";
      this.clouds.push(cv);
    }
    const layer = (k: number, n: number, y0: number, y1: number, s0: number, s1: number, alpha: number): CloudLayer => {
      const period = L.W * 2.2;
      const spots: CloudSpot[] = [];
      for (let i = 0; i < n; i++) spots.push({ x: (i + r2() * 0.6) * (period / n), y: y0 + r2() * (y1 - y0), s: s0 + r2() * (s1 - s0), v: Math.floor(r2() * 6) });
      return { k, period, spots, alpha };
    };
    const skyH = farEdge;
    this.cloudLayers = [
      layer(0.03, 5, skyH * 0.45, skyH * 0.72, 0.45, 0.7, 0.75),
      layer(0.1, 4, skyH * 0.15, skyH * 0.6, 0.7, 1.1, 0.9),
      layer(0.32, 3, skyH * 0.05, skyH * 0.5, 1.2, 1.7, 0.92),
    ];
  }

  private tile(c: CanvasRenderingContext2D, t: Tile, camPx: number): void {
    let off = -((camPx * t.k) % t.w);
    if (off > 0) off -= t.w;
    for (let x = off; x < this.L.W; x += t.w) c.drawImage(t.cv, x, t.y, t.w, t.h);
  }

  /** Everything behind the road. camPx = camera x in CSS px (metres * ppm). */
  drawBack(c: CanvasRenderingContext2D, camPx: number, time: number): void {
    const { W, H } = this.L;
    const farEdge = this.L.roadY + ROAD.far * this.L.ppm;
    const sky = c.createLinearGradient(0, 0, 0, farEdge);
    sky.addColorStop(0, "#2f86e6");
    sky.addColorStop(0.45, "#68b4f5");
    sky.addColorStop(0.8, "#b4defc");
    sky.addColorStop(1, "#e4f5ff");
    c.fillStyle = sky;
    c.fillRect(0, 0, W, farEdge + 2);

    // sun glow
    const sx = W * 0.8, sy = H * 0.16, sr = Math.min(W, H) * 0.45;
    const sun = c.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sun.addColorStop(0, "rgba(255,252,225,0.95)");
    sun.addColorStop(0.08, "rgba(255,248,210,0.8)");
    sun.addColorStop(0.25, "rgba(255,244,200,0.22)");
    sun.addColorStop(1, "rgba(255,244,200,0)");
    c.fillStyle = sun;
    c.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);

    this.drawClouds(c, camPx, time, 0);
    this.tile(c, this.mountains, camPx);
    this.drawClouds(c, camPx, time, 1);
    this.tile(c, this.city, camPx);
    this.drawBirds(c, camPx, time);
    this.tile(c, this.hills, camPx);
    this.tile(c, this.rail, camPx);
  }

  /** The nearest cloud layer drifts over everything else in the sky. */
  drawFrontClouds(c: CanvasRenderingContext2D, camPx: number, time: number): void {
    this.drawClouds(c, camPx, time, 2);
  }

  private drawClouds(c: CanvasRenderingContext2D, camPx: number, time: number, i: number): void {
    const l = this.cloudLayers[i];
    if (!l) return;
    c.globalAlpha = l.alpha;
    for (const s of l.spots) {
      const w = 160 * s.s, h = 80 * s.s;
      let x = (s.x - camPx * l.k - time * 6 * (i + 1)) % l.period;
      if (x < -w) x += l.period;
      for (; x < this.L.W; x += l.period) c.drawImage(this.clouds[s.v], x, s.y - h, w, h);
    }
    c.globalAlpha = 1;
  }

  /** A few distant birds gliding over the city (scenery, not obstacles). */
  private drawBirds(c: CanvasRenderingContext2D, camPx: number, time: number): void {
    const { W } = this.L;
    const period = W * 1.6;
    c.strokeStyle = "rgba(60,80,110,0.55)";
    c.lineWidth = 1.4;
    for (let i = 0; i < 5; i++) {
      let x = (i * 0.21 * period - camPx * 0.18 + time * 14) % period;
      if (x < 0) x += period;
      const y = this.L.H * (0.32 + ((i * 37) % 17) / 100) + Math.sin(time * 0.8 + i) * 6;
      const f = Math.sin(time * 7 + i * 2) * 3;
      c.beginPath();
      c.moveTo(x - 5, y - f);
      c.quadraticCurveTo(x - 2, y - 2, x, y);
      c.quadraticCurveTo(x + 2, y - 2, x + 5, y - f);
      c.stroke();
    }
  }

  drawRoad(c: CanvasRenderingContext2D, camPx: number): void {
    const { W, H, ppm, roadY } = this.L;
    const yFar = roadY + ROAD.far * ppm;
    const yNear = roadY + ROAD.near * ppm;
    const g = c.createLinearGradient(0, yFar, 0, yNear);
    g.addColorStop(0, "#666c78");
    g.addColorStop(0.5, "#545a66");
    g.addColorStop(1, "#474c57");
    c.fillStyle = g;
    c.fillRect(0, yFar, W, yNear - yFar);

    const camM = camPx / ppm;
    // tar seams every 9 m
    c.fillStyle = "rgba(30,32,38,0.22)";
    for (let m = Math.floor(camM / 9) * 9; m < camM + W / ppm + 9; m += 9) {
      const x = (m - camM) * ppm;
      c.fillRect(x, yFar, 1.5, yNear - yFar);
    }
    // edge lines + centre dashes
    c.fillStyle = "rgba(255,255,255,0.9)";
    c.fillRect(0, yFar + ppm * 0.14, W, Math.max(1.5, ppm * 0.08));
    c.fillRect(0, yNear - ppm * 0.2, W, Math.max(1.5, ppm * 0.08));
    const yc = roadY + ROAD.center * ppm;
    const dash = 3, gap = 3.5;
    c.fillStyle = "#fff";
    for (let m = Math.floor(camM / (dash + gap)) * (dash + gap); m < camM + W / ppm + 8; m += dash + gap) {
      c.fillRect((m - camM) * ppm, yc - ppm * 0.05, dash * ppm, Math.max(2, ppm * 0.11));
    }
    // near kerb: red and white blocks
    const ky = yNear, kh = ROAD.kerb * ppm, blk = 1.5;
    for (let m = Math.floor(camM / blk) * blk; m < camM + W / ppm + blk; m += blk) {
      c.fillStyle = Math.round(m / blk) % 2 ? "#f4f4f4" : "#e53935";
      c.fillRect((m - camM) * ppm, ky, blk * ppm + 0.5, kh);
    }
    c.fillStyle = "rgba(0,0,0,0.18)";
    c.fillRect(0, ky + kh - 2, W, 2);
    // far kerb: a thin light strip
    c.fillStyle = "#c7ccd4";
    c.fillRect(0, yFar - ppm * 0.12, W, ppm * 0.12);
    this.tile(c, this.verge, camPx);
    if (this.verge.y + this.verge.h < H) {
      c.fillStyle = "#4f9a3e";
      c.fillRect(0, this.verge.y + this.verge.h, W, H);
    }
  }
}
