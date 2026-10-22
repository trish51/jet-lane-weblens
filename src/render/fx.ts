// fx.ts — particles (jet flames, smoke, sparks, coin glints, debris), floating text, screen shake.
// Positions are world metres (y up); render.ts converts.

export type PKind = "smoke" | "ember" | "spark" | "puff" | "glint" | "debris" | "dust" | "ring";

export interface P {
  kind: PKind;
  x: number; y: number;
  vx: number; vy: number;
  life: number; max: number;
  size: number; grow: number;
  col: string;
  rot: number; vr: number;
  g: number; // gravity
}

/** x is relative to the car (texts ride along with it) unless `abs`; y is world metres. */
export interface FloatText { abs: boolean; x: number; y: number; text: string; col: string; life: number; max: number; big: boolean }

const MAX = 420;

export class Fx {
  ps: P[] = [];
  texts: FloatText[] = [];
  shake = 0;
  flash = 0; // white flash (crash)

  add(p: Partial<P> & { kind: PKind; x: number; y: number }): void {
    if (this.ps.length >= MAX) this.ps.shift();
    this.ps.push({ vx: 0, vy: 0, life: 0, max: 0.6, size: 0.3, grow: 0, col: "#fff", rot: 0, vr: 0, g: 0, ...p });
  }

  text(x: number, y: number, text: string, col = "#fff", big = false, abs = false): void {
    this.texts.push({ abs, x, y, text, col, life: 0, max: big ? 1.3 : abs ? 0.6 : 0.9, big });
  }

  burst(x: number, y: number, kind: PKind, n: number, speed: number, col: string, size = 0.2, life = 0.6, g = 0): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      this.add({ kind, x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, size: size * (0.6 + Math.random() * 0.8), max: life * (0.6 + Math.random() * 0.6), col, g, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14 });
    }
  }

  kick(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  step(dt: number): void {
    for (const p of this.ps) {
      p.life += dt;
      p.vy -= p.g * dt;
      if (p.kind === "smoke" || p.kind === "puff" || p.kind === "dust") {
        p.vx *= Math.pow(0.25, dt);
        p.vy *= Math.pow(0.3, dt);
        p.vy += 0.6 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.size += p.grow * dt;
      p.rot += p.vr * dt;
    }
    this.ps = this.ps.filter((p) => p.life < p.max);
    for (const t of this.texts) {
      t.life += dt;
      t.y += dt * 1.6;
    }
    this.texts = this.texts.filter((t) => t.life < t.max);
    this.shake = Math.max(0, this.shake - dt * 2.6);
    this.flash = Math.max(0, this.flash - dt * 3);
  }

  clear(): void {
    this.ps = [];
    this.texts = [];
    this.shake = 0;
    this.flash = 0;
  }
}
