// render.ts — draws a World onto the game canvas: scene, obstacles, the car (with its barrel roll),
// jet flames, particles, speed lines, floating text and screen shake.
import { World, type Ent } from "./sim";
import { Scene, ROAD, type Layout } from "./render/scene";
import { Fx } from "./render/fx";
import { drawRolled } from "./render/roll3d";
import { vehicleArt, trafficArt, balloonArt, TRAFFIC_COLS, clearArtCaches, drawFlame, type VehArt } from "./render/art";
import type { Vehicle } from "./vehicles";
import { dev } from "./config";

export type { Layout };

/** What the renderer needs beyond the World: visual-only state owned by main.ts. */
export interface View {
  roll: number; // radians, the barrel roll (0 = upright)
  pitch: number; // radians, nose up positive
  wheelRot: number;
  time: number;
  jetLevel: number; // 0..1 smoothed flame size
  best: number; // the player's best distance (metres): a flag stands there
  /** test builds: show the trick as a back flip (spin in the screen plane) instead of a barrel roll */
  flip: boolean;
}

export class Renderer {
  L!: Layout;
  scene = new Scene();
  /** canvas text font for the current UI style option; "{s}" is replaced by the size in px */
  font = '700 {s}px sans-serif';
  private f(size: number): string {
    return this.font.replace("{s}", String(size));
  }
  private c: CanvasRenderingContext2D;

  constructor(private cv: HTMLCanvasElement, readonly fx: Fx) {
    this.c = cv.getContext("2d", { alpha: false })!;
  }

  resize(W: number, H: number, safeTop: number): Layout {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.width = Math.round(W * dpr);
    this.cv.height = Math.round(H * dpr);
    const ppm = Math.min(W / 20, H / 36);
    const roadY = Math.round(H - Math.max(ppm * 2.6, H * 0.15));
    const topY = safeTop + 118;
    this.L = { W, H, dpr, ppm, roadY, carX: W * 0.26, topY, horizonY: roadY + ROAD.far * ppm, safeTop };
    clearArtCaches();
    this.scene.build(this.L);
    return this.L;
  }

  /** Ceiling (metres above the road) for the current layout. */
  ceiling(): number {
    return (this.L.roadY - this.L.topY) / this.L.ppm;
  }

  draw(w: World, view: View, dt: number): void {
    const { c, L } = this;
    const { ppm, dpr } = L;
    const fx = this.fx;
    const sh = fx.shake;
    const shx = sh ? (Math.random() - 0.5) * sh * 16 : 0;
    const shy = sh ? (Math.random() - 0.5) * sh * 16 : 0;
    const camM = w.x - L.carX / ppm;
    const camPx = camM * ppm;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.save();
    c.translate(shx, shy);

    this.scene.drawBack(c, camPx, view.time);
    this.scene.drawRoad(c, camPx);

    const sx = (x: number) => (x - camM) * ppm;
    const sy = (y: number) => L.roadY - y * ppm;

    // far-lane traffic (scenery), then road-level hazards, then shadows
    this.drawMarkers(w, view, sx);
    for (const e of w.ents) if (e.kind === "farcar") this.drawFarCar(e, sx(e.x));
    for (const e of w.ents) if (e.kind === "pothole") this.drawPothole(e, sx(e.x));
    for (const e of w.ents) if (e.kind === "ramp") this.drawRamp(e, sx(e.x));
    this.drawShadow(w, sx(w.x));
    for (const e of w.ents) {
      if (e.kind === "balloon" || e.kind === "farcar" || e.kind === "pothole") continue;
      if (e.kind === "traffic" || e.kind === "cone" || e.kind === "works") this.drawRoadThing(e, sx(e.x), sy(e.y), view.time);
    }
    for (const e of w.ents) if (e.kind === "balloon") this.drawBalloon(e, sx(e.x), sy(e.y));
    this.scene.drawFrontClouds(c, camPx, view.time);
    for (const e of w.ents) {
      const x = sx(e.x), y = sy(e.y);
      if (x > L.W + 80 || x + e.w * ppm < -80) continue;
      if (e.kind === "bird") this.drawBird(e, x, y);
      else if (e.kind === "drone") this.drawDrone(e, x, y, view.time);
      else if (e.kind === "fuel") this.drawFuel(e, x, y, view.time);
      else if (e.kind === "coin") this.drawCoin(e, x, y, view.time);
      else if (e.kind === "shieldup") this.drawShieldPickup(e, x, y, view.time);
    }

    this.drawParticles(camM, true);
    this.drawCar(w, view, sx(w.x), sy(w.alt), dt);
    this.drawParticles(camM, false);
    this.drawTexts(camM, w.x);
    this.drawSpeedLines(w, view.time);
    if (!w.crashed && !w.god) this.drawWarnings(w, sx, sy, view.time);
    if (dev.hitbox) this.drawHitboxes(w, sx, sy);
    c.restore();
    if (fx.flash > 0) {
      c.fillStyle = `rgba(255,255,255,${Math.min(0.85, fx.flash)})`;
      c.fillRect(0, 0, L.W, L.H);
    }
  }

  // ------------------------------------------------------------------ car

  private drawShadow(w: World, x: number): void {
    const { c, L } = this;
    const v = w.veh;
    const k = Math.max(0, 1 - w.alt / 18);
    c.fillStyle = `rgba(20,25,40,${0.32 * k})`;
    c.beginPath();
    c.ellipse(x, L.roadY + 0.08 * L.ppm, (v.len / 2) * L.ppm * (0.6 + 0.4 * k), 0.22 * L.ppm * (0.5 + 0.5 * k), 0, 0, Math.PI * 2);
    c.fill();
  }

  private drawCar(w: World, view: View, x: number, yBottom: number, dt: number): void {
    const { c, L } = this;
    const v = w.veh;
    const ppm = L.ppm;
    const art = vehicleArt(v, ppm * L.dpr);
    const len = v.len, h = v.height;
    let rot = view.pitch;
    let roll = view.roll;
    if (w.crashed) {
      rot = w.crashRot + view.pitch;
      roll = 0;
    }
    if (w.invuln > 0 || w.crashed) roll = 0;
    if (view.flip) {
      rot += roll; // a back flip: nose up and over
      roll = 0;
    }
    if (w.invuln > 0 && Math.floor(view.time * 16) % 2 === 0) c.globalAlpha = 0.45;

    c.save();
    c.translate(x, yBottom - (h / 2) * ppm);
    c.rotate(-rot);
    const jet = w.thrusting && !w.crashed;
    if (Math.abs(Math.sin(roll)) > 0.01) {
      drawRolled(c, art, v, roll, ppm, L.dpr, view.wheelRot, (squash) => this.drawFlames(art, v, view, jet, squash));
    } else {
      if (Math.cos(roll) < 0) c.scale(1, -1); // exactly upside down
      this.drawSideFace(art, v, view, jet);
    }
    c.restore();
    c.globalAlpha = 1;
    if (w.shields > 0 && !w.crashed) this.drawAura(x, yBottom - (h / 2) * ppm, v, w.shields, view.time);

    // jet smoke & embers from the nozzles (world space; pitch only, close enough)
    if (w.thrusting && !w.crashed) {
      const cx = w.x, cy = w.alt + h / 2;
      const cr = Math.cos(rot), sr = Math.sin(rot);
      const rate = (60 * dt) / art.nozzles.length;
      for (const n0 of art.nozzles) {
        const lx = w.x - len / 2 + n0.x, ly = w.alt + n0.y;
        const nx = cx + (lx - cx) * cr - (ly - cy) * sr, ny = cy + (lx - cx) * sr + (ly - cy) * cr;
        const dx = Math.cos(n0.a + rot), dy = Math.sin(n0.a + rot); // jet direction in the world
        for (let i = 0; i < rate || (i === 0 && Math.random() < rate); i++) {
          const sp = 5 + Math.random() * 3;
          this.fx.add({ kind: "smoke", x: nx + dx * 0.9, y: Math.max(0.2, ny + dy * 0.9), vx: dx * sp - 1.5, vy: dy * sp, size: 0.22, grow: 1.4, max: 0.6 + Math.random() * 0.4, col: "#ffffff" });
          if (Math.random() < 0.5) this.fx.add({ kind: "ember", x: nx + dx * 0.5, y: ny + dy * 0.5, vx: dx * (6 + Math.random() * 4), vy: dy * (6 + Math.random() * 4), size: 0.08, max: 0.28, col: "#ffcf4a", g: 6 });
        }
      }
    }
  }

  /** The shield bubble: a see-through blue egg around the vehicle, a second ring when doubled. */
  private drawAura(cx: number, cy: number, v: Vehicle, n: number, t: number): void {
    const { c } = this;
    const ppm = this.L.ppm;
    const rx = (v.len / 2 + 0.7) * ppm, ry = (Math.max(v.height, 1.3) / 2 + 0.75) * ppm;
    const pulse = 1 + Math.sin(t * 4) * 0.03;
    c.save();
    c.translate(cx, cy);
    c.scale(pulse, pulse);
    const g = c.createRadialGradient(0, 0, Math.min(rx, ry) * 0.4, 0, 0, rx);
    g.addColorStop(0, "rgba(120,200,255,0)");
    g.addColorStop(0.75, "rgba(120,200,255,0.10)");
    g.addColorStop(1, "rgba(150,215,255,0.32)");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 2.5;
    c.strokeStyle = "rgba(190,230,255,0.85)";
    c.stroke();
    if (n > 1) {
      c.lineWidth = 2;
      c.strokeStyle = "rgba(190,230,255,0.6)";
      c.beginPath();
      c.ellipse(0, 0, rx + 6, ry + 6, 0, 0, Math.PI * 2);
      c.stroke();
    }
    // a glint sweeping round the rim
    c.lineWidth = 4;
    c.strokeStyle = "rgba(255,255,255,0.9)";
    c.beginPath();
    const a = (t * 2.2) % (Math.PI * 2);
    c.ellipse(0, 0, rx, ry, 0, a, a + 0.6);
    c.stroke();
    c.restore();
  }

  private drawShieldPickup(e: Ent, x: number, y: number, t: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const r = (e.w / 2) * ppm;
    const cx = x + r, cy = y - r;
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, r * 2.4);
    glow.addColorStop(0, "rgba(140,210,255,0.65)");
    glow.addColorStop(1, "rgba(140,210,255,0)");
    c.fillStyle = glow;
    c.fillRect(cx - r * 2.4, cy - r * 2.4, r * 4.8, r * 4.8);
    // bubble
    c.fillStyle = "rgba(80,160,255,0.35)";
    c.strokeStyle = "rgba(220,240,255,0.95)";
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    c.fill();
    c.stroke();
    // shield badge, gently rocking
    c.save();
    c.translate(cx, cy);
    c.rotate(Math.sin(t * 2.5) * 0.15);
    c.fillStyle = "#3a86ff";
    c.strokeStyle = "#fff";
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(0, -r * 0.75);
    c.lineTo(r * 0.62, -r * 0.48);
    c.quadraticCurveTo(r * 0.6, r * 0.35, 0, r * 0.78);
    c.quadraticCurveTo(-r * 0.6, r * 0.35, -r * 0.62, -r * 0.48);
    c.closePath();
    c.fill();
    c.stroke();
    c.fillStyle = "rgba(255,255,255,0.9)";
    c.fillRect(-r * 0.08, -r * 0.42, r * 0.16, r * 0.8);
    c.fillRect(-r * 0.32, -r * 0.1, r * 0.64, r * 0.16);
    c.restore();
    c.fillStyle = "rgba(255,255,255,0.7)";
    c.beginPath();
    c.ellipse(cx - r * 0.45, cy - r * 0.55, r * 0.22, r * 0.12, -0.6, 0, Math.PI * 2);
    c.fill();
  }

  private drawSideFace(art: VehArt, v: Vehicle, view: View, jet: boolean): void {
    const { c } = this;
    const ppm = this.L.ppm;
    const len = v.len, h = v.height;
    this.drawFlames(art, v, view, jet);
    c.drawImage(art.side, (art.ox - len / 2) * ppm, -(art.oy + art.ch - h / 2) * ppm, art.cw * ppm, art.ch * ppm);
    const ws = art.wheelArt.width / this.L.dpr; // css px at ppm
    for (const wh of art.wheels) {
      c.save();
      c.translate((wh.x - len / 2) * ppm, -(wh.y - h / 2) * ppm);
      c.rotate(view.wheelRot / wh.r);
      const s = (wh.r * 2 + 0.1) * ppm;
      c.drawImage(art.wheelArt, -s / 2, -s / 2, s, s);
      c.restore();
    }
    void ws;
  }

  private drawFlames(art: VehArt, v: Vehicle, view: View, jet: boolean, squash = 1): void {
    const lvl = view.jetLevel;
    if (lvl < 0.03) return;
    const ppm = this.L.ppm;
    const len = v.len, h = v.height;
    for (let i = 0; i < art.nozzles.length; i++) {
      const n = art.nozzles[i];
      const flick = 0.85 + Math.sin(view.time * 53 + i * 2) * 0.1 + Math.random() * 0.15;
      const k = n.s / 0.5; // nozzle size relative to a standard pod
      const L = (1.0 + (jet ? 0.45 : 0)) * lvl * flick * ppm * Math.min(1.2, 0.55 + k * 0.45);
      const W = 0.22 * ppm * (0.7 + lvl * 0.3) * Math.min(1.2, k);
      // rolled: the nozzle and its flame turn with the body (y squashed by cos of the roll)
      const dx = Math.cos(n.a), dy = Math.sin(n.a) * squash;
      const k2 = Math.hypot(dx, dy);
      drawFlame(this.c, (n.x - len / 2) * ppm, -(n.y - h / 2) * squash * ppm, Math.atan2(dy, dx), L * Math.max(0.25, k2), W);
    }
  }

  // ------------------------------------------------------------------ obstacles

  /** Distance boards every 100 m on the far verge, and a flag at the player's best. */
  private drawMarkers(w: World, view: View, sx: (x: number) => number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const yb = L.roadY + ROAD.far * ppm - 0.1 * ppm;
    const m0 = Math.floor((w.x - w.startX - 20) / 100) * 100;
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (let m = Math.max(100, m0); m < m0 + 300; m += 100) {
      const x = sx(w.startX + m);
      if (x < -60 || x > L.W + 60) continue;
      c.fillStyle = "#7d8796";
      c.fillRect(x - 1.5, yb - 1.6 * ppm, 3, 1.6 * ppm);
      c.fillStyle = "#1e7a46";
      c.beginPath();
      c.roundRect(x - 1.1 * ppm, yb - 2.5 * ppm, 2.2 * ppm, 1.0 * ppm, 4);
      c.fill();
      c.strokeStyle = "#fff";
      c.lineWidth = 1.5;
      c.beginPath();
      c.roundRect(x - 1.1 * ppm + 2.5, yb - 2.5 * ppm + 2.5, 2.2 * ppm - 5, 1.0 * ppm - 5, 3);
      c.stroke();
      c.fillStyle = "#fff";
      c.font = this.f(Math.round(ppm * 0.62));
      c.fillText(`${m} m`, x, yb - 2.0 * ppm + 1);
    }
    if (view.best > 0) {
      const x = sx(w.startX + view.best);
      if (x > -80 && x < L.W + 80) {
        const top = L.roadY - 5.2 * ppm;
        c.fillStyle = "#e9eef5";
        c.fillRect(x - 2, top, 4, L.roadY + ROAD.near * ppm - top);
        // chequered banner
        const bw = 2.6 * ppm, bh = 1.3 * ppm, sq = bh / 3;
        const wave = Math.sin(view.time * 4) * 3;
        for (let i = 0; i < Math.ceil(bw / sq); i++) for (let j = 0; j < 3; j++) {
          c.fillStyle = (i + j) % 2 ? "#14315c" : "#ffffff";
          c.fillRect(x + 2 + i * sq, top + j * sq + wave * (i / 6), sq + 0.5, sq + 0.5);
        }
        c.fillStyle = "#ef2b36";
        c.beginPath();
        c.roundRect(x + 2, top + bh + 4 + wave * 0.5, bw, 0.8 * ppm, 4);
        c.fill();
        c.fillStyle = "#fff";
        c.font = this.f(Math.round(ppm * 0.6));
        c.fillText("YOUR BEST", x + 2 + bw / 2, top + bh + 4 + wave * 0.5 + 0.4 * ppm);
      }
    }
  }

  private drawFarCar(e: Ent, x: number): void {
    const { c, L } = this;
    const k = 0.84;
    const art = trafficArt(TRAFFIC_COLS[Math.floor(e.v * TRAFFIC_COLS.length)], L.ppm * k * L.dpr, true);
    const y = L.roadY + ROAD.farLane * L.ppm;
    c.globalAlpha = 0.92;
    c.drawImage(art, x - 0.3 * L.ppm * k, y - 1.9 * L.ppm * k, 4.9 * L.ppm * k, 2.2 * L.ppm * k);
    c.globalAlpha = 1;
  }

  private drawPothole(e: Ent, x: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const cx = x + (e.w / 2) * ppm, cy = L.roadY + 0.05 * ppm;
    c.fillStyle = "#2a2d33";
    c.beginPath();
    c.ellipse(cx, cy, (e.w / 2) * ppm, 0.26 * ppm, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#15171b";
    c.beginPath();
    c.ellipse(cx, cy + 0.04 * ppm, (e.w / 2) * ppm * 0.82, 0.17 * ppm, 0, 0, Math.PI * 2);
    c.fill();
    c.strokeStyle = "rgba(25,27,32,0.8)";
    c.lineWidth = 1.5;
    c.beginPath();
    c.moveTo(cx - (e.w / 2) * ppm, cy);
    c.lineTo(cx - (e.w / 2 + 0.4) * ppm, cy - 0.2 * ppm);
    c.moveTo(cx + (e.w / 2) * ppm, cy);
    c.lineTo(cx + (e.w / 2 + 0.3) * ppm, cy + 0.15 * ppm);
    c.stroke();
    // warning: a little orange marker so it reads from afar
    c.fillStyle = "#ff8a1f";
    c.fillRect(cx - (e.w / 2 + 0.35) * ppm, cy - 0.9 * ppm, 0.12 * ppm, 0.9 * ppm);
    c.fillStyle = "#fff";
    c.fillRect(cx - (e.w / 2 + 0.35) * ppm, cy - 0.65 * ppm, 0.12 * ppm, 0.15 * ppm);
  }

  private drawRamp(e: Ent, x: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const w = e.w * ppm, h = e.h * ppm, y = L.roadY;
    // shadow on the road
    c.fillStyle = "rgba(20,25,40,0.25)";
    c.beginPath();
    c.ellipse(x + w * 0.6, y + 0.1 * ppm, w * 0.55, 0.25 * ppm, 0, 0, Math.PI * 2);
    c.fill();
    // steel frame under the deck
    c.strokeStyle = "#6b7482";
    c.lineWidth = Math.max(2, ppm * 0.12);
    c.beginPath();
    for (let k = 0.35; k <= 1.0; k += 0.22) {
      c.moveTo(x + w * k, y);
      c.lineTo(x + w * k, y - h * k);
    }
    c.moveTo(x + w * 0.35, y);
    c.lineTo(x + w, y - h);
    c.stroke();
    // side panel
    const g = c.createLinearGradient(0, y - h, 0, y);
    g.addColorStop(0, "#4a90e2");
    g.addColorStop(1, "#2f6db5");
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w, y - h);
    c.lineTo(x + w, y - h + 0.45 * ppm);
    c.lineTo(x + w * 0.25, y);
    c.closePath();
    c.fill();
    // deck: yellow/black chevrons along the slope
    c.save();
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + w, y - h);
    c.lineTo(x + w, y - h + 0.22 * ppm);
    c.lineTo(x + 0.6 * ppm, y);
    c.closePath();
    c.clip();
    c.fillStyle = "#ffd23f";
    c.fillRect(x, y - h - 2, w, h + 4);
    c.fillStyle = "#1f2430";
    const step = 0.7 * ppm;
    for (let k = 0; k < w; k += step * 2) {
      c.beginPath();
      c.moveTo(x + k, y + 2);
      c.lineTo(x + k + step, y + 2);
      c.lineTo(x + k + step * 1.5, y - h - 2);
      c.lineTo(x + k + step * 0.5, y - h - 2);
      c.fill();
    }
    c.restore();
    // lip
    c.fillStyle = "#e9eef5";
    c.fillRect(x + w - 0.12 * ppm, y - h - 0.05 * ppm, 0.16 * ppm, h + 0.05 * ppm);
    // arrow board a little before it
    const ax = x - 3.2 * ppm;
    c.fillStyle = "#6b7482";
    c.fillRect(ax - 1.5, y - 1.5 * ppm, 3, 1.5 * ppm);
    c.fillStyle = "#ffd23f";
    c.beginPath();
    c.roundRect(ax - 0.5 * ppm, y - 2.1 * ppm, ppm, 0.7 * ppm, 4);
    c.fill();
    c.fillStyle = "#1f2430";
    c.beginPath();
    c.moveTo(ax - 0.3 * ppm, y - 1.55 * ppm);
    c.lineTo(ax + 0.32 * ppm, y - 1.98 * ppm);
    c.lineTo(ax + 0.32 * ppm, y - 1.55 * ppm);
    c.fill();
  }

  private drawRoadThing(e: Ent, x: number, y: number, t: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    if (e.kind === "traffic") {
      const art = trafficArt(TRAFFIC_COLS[Math.floor(e.v * TRAFFIC_COLS.length)], ppm * L.dpr);
      c.drawImage(art, x - 0.3 * ppm, y - 1.9 * ppm, 4.9 * ppm, 2.2 * ppm);
      return;
    }
    if (e.kind === "cone") {
      const w = e.w * ppm, h = e.h * ppm;
      c.fillStyle = "#3a3d44";
      c.fillRect(x - w * 0.1, y - h * 0.08, w * 1.2, h * 0.08);
      const g = c.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, "#ffb15c");
      g.addColorStop(0.5, "#ff7a1a");
      g.addColorStop(1, "#d9530a");
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x + w * 0.05, y - h * 0.08);
      c.lineTo(x + w * 0.42, y - h);
      c.lineTo(x + w * 0.58, y - h);
      c.lineTo(x + w * 0.95, y - h * 0.08);
      c.fill();
      c.fillStyle = "#fff";
      c.beginPath();
      c.moveTo(x + w * 0.23, y - h * 0.5);
      c.lineTo(x + w * 0.33, y - h * 0.72);
      c.lineTo(x + w * 0.67, y - h * 0.72);
      c.lineTo(x + w * 0.77, y - h * 0.5);
      c.fill();
      return;
    }
    if (e.kind === "works") {
      const w = e.w * ppm, h = e.h * ppm;
      // legs
      c.fillStyle = "#4b5563";
      c.fillRect(x + w * 0.1, y - h * 0.7, w * 0.06, h * 0.7);
      c.fillRect(x + w * 0.84, y - h * 0.7, w * 0.06, h * 0.7);
      c.fillRect(x + w * 0.02, y - h * 0.06, w * 0.22, h * 0.06);
      c.fillRect(x + w * 0.76, y - h * 0.06, w * 0.22, h * 0.06);
      // striped board
      const bx = x, by = y - h * 0.82, bw = w, bh = h * 0.32;
      c.save();
      c.beginPath();
      c.roundRect(bx, by, bw, bh, 3);
      c.clip();
      c.fillStyle = "#fff";
      c.fillRect(bx, by, bw, bh);
      c.fillStyle = "#e53935";
      const s = bh * 1.1;
      for (let k = -2; k < bw / s + 2; k++) {
        c.beginPath();
        c.moveTo(bx + k * s * 2, by + bh);
        c.lineTo(bx + k * s * 2 + s, by + bh);
        c.lineTo(bx + k * s * 2 + s * 2, by);
        c.lineTo(bx + k * s * 2 + s, by);
        c.fill();
      }
      c.restore();
      // blinking lamp
      const on = Math.sin(t * 9 + e.v * 10) > 0;
      c.fillStyle = "#3a3d44";
      c.fillRect(x + w * 0.46, y - h * 0.95, w * 0.08, h * 0.14);
      c.fillStyle = on ? "#ffd23f" : "#a8862a";
      c.beginPath();
      c.arc(x + w * 0.5, y - h * 0.97, h * 0.1, 0, Math.PI * 2);
      c.fill();
      if (on) {
        const g = c.createRadialGradient(x + w * 0.5, y - h * 0.97, 0, x + w * 0.5, y - h * 0.97, h * 0.5);
        g.addColorStop(0, "rgba(255,220,80,0.6)");
        g.addColorStop(1, "rgba(255,220,80,0)");
        c.fillStyle = g;
        c.fillRect(x + w * 0.5 - h * 0.5, y - h * 1.47, h, h);
      }
    }
  }

  private drawBird(e: Ent, x: number, y: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const w = e.w * ppm, h = e.h * ppm;
    const cx = x + w / 2, cy = y - h / 2;
    const flap = Math.sin(e.phase * 11 + e.v * 6);
    const body = e.v < 0.5 ? "#3d5a80" : "#5c4d7d";
    const belly = e.v < 0.5 ? "#e0fbfc" : "#f3e8ff";
    // far wing
    c.fillStyle = "#2b3f5c";
    c.save();
    c.translate(cx + w * 0.05, cy - h * 0.05);
    c.rotate(-flap * 0.9 - 0.2);
    c.beginPath();
    c.ellipse(0, -h * 0.35, w * 0.16, h * 0.42, 0.2, 0, Math.PI * 2);
    c.fill();
    c.restore();
    // body (faces left, toward the car)
    c.fillStyle = body;
    c.beginPath();
    c.ellipse(cx, cy, w * 0.38, h * 0.3, -0.1, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = belly;
    c.beginPath();
    c.ellipse(cx - w * 0.04, cy + h * 0.1, w * 0.26, h * 0.16, -0.1, 0, Math.PI * 2);
    c.fill();
    // tail
    c.fillStyle = body;
    c.beginPath();
    c.moveTo(cx + w * 0.3, cy);
    c.lineTo(cx + w * 0.55, cy - h * 0.18);
    c.lineTo(cx + w * 0.52, cy + h * 0.14);
    c.fill();
    // head, eye, beak
    c.beginPath();
    c.arc(cx - w * 0.3, cy - h * 0.12, h * 0.24, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#ffb703";
    c.beginPath();
    c.moveTo(cx - w * 0.48, cy - h * 0.16);
    c.lineTo(cx - w * 0.64, cy - h * 0.06);
    c.lineTo(cx - w * 0.47, cy - h * 0.02);
    c.fill();
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(cx - w * 0.34, cy - h * 0.18, h * 0.09, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "#111";
    c.beginPath();
    c.arc(cx - w * 0.36, cy - h * 0.18, h * 0.05, 0, Math.PI * 2);
    c.fill();
    // near wing
    c.fillStyle = e.v < 0.5 ? "#4f75a6" : "#7462a0";
    c.save();
    c.translate(cx - w * 0.02, cy - h * 0.02);
    c.rotate(-flap * 1.0);
    c.beginPath();
    c.ellipse(w * 0.05, -h * 0.38, w * 0.18, h * 0.46, 0.35, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  private drawDrone(e: Ent, x: number, y: number, t: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const w = e.w * ppm, h = e.h * ppm;
    const cx = x + w / 2;
    // arms
    c.strokeStyle = "#3b414c";
    c.lineWidth = Math.max(2, h * 0.14);
    c.beginPath();
    c.moveTo(x + w * 0.12, y - h * 0.72);
    c.lineTo(x + w * 0.88, y - h * 0.72);
    c.stroke();
    // body
    const g = c.createLinearGradient(0, y - h * 0.8, 0, y - h * 0.15);
    g.addColorStop(0, "#f3f5f8");
    g.addColorStop(1, "#9aa4b2");
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(cx - w * 0.22, y - h * 0.82, w * 0.44, h * 0.55, h * 0.18);
    c.fill();
    c.fillStyle = "#2b2f38";
    c.beginPath();
    c.arc(cx - w * 0.1, y - h * 0.25, h * 0.14, 0, Math.PI * 2);
    c.fill();
    // legs
    c.strokeStyle = "#3b414c";
    c.lineWidth = Math.max(1.5, h * 0.07);
    c.beginPath();
    c.moveTo(cx - w * 0.15, y - h * 0.3);
    c.lineTo(cx - w * 0.22, y);
    c.moveTo(cx + w * 0.15, y - h * 0.3);
    c.lineTo(cx + w * 0.22, y);
    c.stroke();
    // LED
    const on = Math.sin(t * 8 + e.v * 9) > 0.2;
    c.fillStyle = on ? "#ff2d2d" : "#7a1f1f";
    c.beginPath();
    c.arc(cx + w * 0.12, y - h * 0.55, h * 0.08, 0, Math.PI * 2);
    c.fill();
    // rotors: motion-blurred discs
    for (const rx of [x + w * 0.12, x + w * 0.88]) {
      c.fillStyle = "#3b414c";
      c.fillRect(rx - 1.5, y - h * 0.95, 3, h * 0.25);
      c.fillStyle = "rgba(60,70,85,0.35)";
      c.beginPath();
      c.ellipse(rx, y - h * 0.95, w * 0.2, h * 0.08, 0, 0, Math.PI * 2);
      c.fill();
      const b = Math.sin(t * 60 + rx) * w * 0.18;
      c.strokeStyle = "rgba(40,45,55,0.7)";
      c.lineWidth = 2;
      c.beginPath();
      c.moveTo(rx - b, y - h * 0.95);
      c.lineTo(rx + b, y - h * 0.95);
      c.stroke();
    }
  }

  private drawBalloon(e: Ent, x: number, y: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const art = balloonArt(Math.floor(e.v * 4), ppm * L.dpr);
    c.drawImage(art, x - 0.2 * ppm, y - 8.8 * ppm, 6 * ppm, 9 * ppm);
  }

  private drawFuel(e: Ent, x: number, y: number, t: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const w = e.w * ppm, h = e.h * ppm;
    const cx = x + w / 2, cy = y - h / 2;
    const pulse = 0.5 + 0.5 * Math.sin(t * 5);
    const glow = c.createRadialGradient(cx, cy, 0, cx, cy, h * 1.2);
    glow.addColorStop(0, `rgba(120,255,170,${0.45 + pulse * 0.25})`);
    glow.addColorStop(1, "rgba(120,255,170,0)");
    c.fillStyle = glow;
    c.fillRect(cx - h * 1.2, cy - h * 1.2, h * 2.4, h * 2.4);
    c.save();
    c.translate(cx, cy);
    c.rotate(Math.sin(t * 2 + e.v * 5) * 0.12);
    const g = c.createLinearGradient(-w / 2, 0, w / 2, 0);
    g.addColorStop(0, "#5fe08a");
    g.addColorStop(1, "#1f9e57");
    c.fillStyle = g;
    c.beginPath();
    c.roundRect(-w / 2, -h * 0.38, w, h * 0.88, w * 0.15);
    c.fill();
    c.fillStyle = "#16733f";
    c.fillRect(-w * 0.3, -h * 0.5, w * 0.6, h * 0.16);
    c.fillStyle = "#1f9e57";
    c.fillRect(-w * 0.12, -h * 0.5, w * 0.24, h * 0.06);
    // bolt icon
    c.fillStyle = "#fff8c2";
    c.beginPath();
    c.moveTo(w * 0.08, -h * 0.28);
    c.lineTo(-w * 0.2, h * 0.1);
    c.lineTo(0, h * 0.08);
    c.lineTo(-w * 0.08, h * 0.38);
    c.lineTo(w * 0.22, -h * 0.02);
    c.lineTo(w * 0.02, 0);
    c.closePath();
    c.fill();
    c.restore();
  }

  private drawCoin(e: Ent, x: number, y: number, t: number): void {
    const { c, L } = this;
    const ppm = L.ppm;
    const r = (e.w / 2) * ppm;
    const cx = x + r, cy = y - r;
    const sx = Math.abs(Math.cos(t * 4 + e.x * 0.3));
    c.save();
    c.translate(cx, cy);
    c.scale(Math.max(0.15, sx), 1);
    c.fillStyle = "#c98a00";
    c.beginPath();
    c.arc(0, 0, r, 0, Math.PI * 2);
    c.fill();
    const g = c.createLinearGradient(0, -r, 0, r);
    g.addColorStop(0, "#fff3a0");
    g.addColorStop(0.5, "#ffd23f");
    g.addColorStop(1, "#f0a500");
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, r * 0.82, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(200,130,0,0.85)";
    c.fillRect(-r * 0.12, -r * 0.45, r * 0.24, r * 0.9);
    c.restore();
  }

  // ------------------------------------------------------------------ fx

  private drawParticles(camM: number, behind: boolean): void {
    const { c, L } = this;
    const ppm = L.ppm;
    for (const p of this.fx.ps) {
      const isBehind = p.kind === "smoke" || p.kind === "dust";
      if (isBehind !== behind) continue;
      const k = p.life / p.max;
      const x = (p.x - camM) * ppm, y = L.roadY - p.y * ppm;
      const s = Math.max(0.5, p.size * ppm);
      if (p.kind === "smoke" || p.kind === "puff" || p.kind === "dust") {
        c.globalAlpha = (1 - k) * (p.kind === "smoke" ? 0.45 : 0.7);
        c.fillStyle = p.col;
        c.beginPath();
        c.arc(x, y, s, 0, Math.PI * 2);
        c.fill();
      } else if (p.kind === "ember" || p.kind === "spark") {
        c.globalAlpha = 1 - k;
        c.strokeStyle = p.col;
        c.lineWidth = Math.max(1.5, s * 0.8);
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x - p.vx * 0.025 * ppm, y + p.vy * 0.025 * ppm);
        c.stroke();
      } else if (p.kind === "glint") {
        c.globalAlpha = 1 - k;
        c.fillStyle = p.col;
        c.save();
        c.translate(x, y);
        c.rotate(p.rot);
        c.fillRect(-s, -s * 0.25, s * 2, s * 0.5);
        c.fillRect(-s * 0.25, -s, s * 0.5, s * 2);
        c.restore();
      } else if (p.kind === "debris") {
        c.globalAlpha = 1 - k * k;
        c.fillStyle = p.col;
        c.save();
        c.translate(x, y);
        c.rotate(p.rot);
        c.fillRect(-s / 2, -s / 3, s, s * 0.66);
        c.restore();
      } else if (p.kind === "ring") {
        c.globalAlpha = 1 - k;
        c.strokeStyle = p.col;
        c.lineWidth = 3 * (1 - k) + 1;
        c.beginPath();
        c.arc(x, y, s, 0, Math.PI * 2);
        c.stroke();
      }
    }
    c.globalAlpha = 1;
  }

  private drawTexts(camM: number, carX: number): void {
    const { c, L } = this;
    c.textAlign = "center";
    c.textBaseline = "middle";
    for (const t of this.fx.texts) {
      const k = t.life / t.max;
      const x = (t.x + (t.abs ? 0 : carX) - camM) * L.ppm, y = L.roadY - t.y * L.ppm;
      const pop = k < 0.15 ? 0.6 + (k / 0.15) * 0.5 : 1.1 - Math.min(0.1, (k - 0.15) * 0.3);
      c.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      c.font = this.f(Math.round((t.big ? 30 : 20) * pop));
      const tw = c.measureText(t.text).width;
      const tx = Math.max(tw / 2 + 10, Math.min(L.W - tw / 2 - 10, x));
      c.lineWidth = t.big ? 6 : 4;
      c.strokeStyle = "rgba(20,40,80,0.75)";
      c.strokeText(t.text, tx, y);
      c.fillStyle = t.col;
      c.fillText(t.text, tx, y);
    }
    c.globalAlpha = 1;
  }

  private drawSpeedLines(w: World, t: number): void {
    const s = (w.speed - 16) / 12;
    if (s <= 0 || w.crashed) return;
    const { c, L } = this;
    c.strokeStyle = `rgba(255,255,255,${Math.min(0.5, s * 0.5)})`;
    c.lineWidth = 2;
    const n = 9;
    for (let i = 0; i < n; i++) {
      const hy = ((i * 0.618) % 1) * (L.roadY - L.topY) + L.topY * 0.6;
      const len = 40 + s * 90;
      const period = L.W + len * 2;
      let x = (((i * 0.37) % 1) * period - t * w.speed * L.ppm * 2.2) % period;
      if (x < 0) x += period;
      x -= len;
      c.beginPath();
      c.moveTo(x, hy);
      c.lineTo(x + len, hy);
      c.stroke();
    }
  }

  /** Portrait has little look-ahead: a pulsing marker on the right edge for what's coming next. */
  private drawWarnings(w: World, sx: (x: number) => number, sy: (y: number) => number, t: number): void {
    const { c, L } = this;
    const reach = w.speed * 1.1 * L.ppm;
    for (const e of w.ents) {
      if (e.kind === "fuel" || e.kind === "coin" || e.kind === "shieldup" || e.kind === "farcar" || e.kind === "ramp" || e.kind === "pothole") continue;
      const x = sx(e.x);
      if (x <= L.W || x > L.W + reach) continue;
      const k = 1 - (x - L.W) / reach;
      const y = Math.max(L.topY + 14, Math.min(L.roadY - 14, sy(e.y + e.h / 2)));
      const s = 9 + k * 5 + Math.sin(t * 14) * 1.5;
      c.globalAlpha = 0.35 + k * 0.6;
      c.fillStyle = e.kind === "traffic" || e.kind === "cone" || e.kind === "works" ? "#ff8a1f" : "#ff3b3b";
      c.beginPath();
      c.moveTo(L.W - 6 - s * 1.6, y);
      c.lineTo(L.W - 6, y - s);
      c.lineTo(L.W - 6, y + s);
      c.closePath();
      c.fill();
      c.fillStyle = "#fff";
      c.fillRect(L.W - 6 - s * 0.55, y - s * 0.45, 2.5, s * 0.55);
      c.fillRect(L.W - 6 - s * 0.55, y + s * 0.2, 2.5, 2.5);
    }
    c.globalAlpha = 1;
  }

  private drawHitboxes(w: World, sx: (x: number) => number, sy: (y: number) => number): void {
    const { c } = this;
    c.lineWidth = 1;
    const box = (b: { x0: number; x1: number; y0: number; y1: number }, col: string) => {
      c.strokeStyle = col;
      c.strokeRect(sx(b.x0), sy(b.y1), sx(b.x1) - sx(b.x0), sy(b.y0) - sy(b.y1));
    };
    box(w.carBox(), "#00ff66");
    for (const e of w.ents) for (const b of World.hitBoxes(e)) box(b, "#ff00aa");
    c.strokeStyle = "rgba(255,0,0,0.6)";
    c.beginPath();
    c.moveTo(0, sy(w.ceiling));
    c.lineTo(this.L.W, sy(w.ceiling));
    c.stroke();
  }
}
