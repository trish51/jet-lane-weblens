// garage.ts — the garage screen: browse the five vehicles (swipe or arrows), see their handling,
// buy with coins, pick one. The preview canvas shows the vehicle hovering on its jets.
import { VEHICLES, type Vehicle } from "./vehicles";
import { vehicleArt } from "./render/art";
import { save } from "./save";

const STATS: { key: string; label: string; val: (v: Vehicle) => number }[] = [
  { key: "speed", label: "Speed", val: (v) => (v.speed - 0.8) / 0.3 },
  { key: "jet", label: "Jet power", val: (v) => (v.thrust - 0.75) / 0.45 },
  { key: "tank", label: "Tank", val: (v) => v.tank / 1.6 },
  { key: "recharge", label: "Recharge", val: (v) => v.recharge / 2.2 },
  { key: "float", label: "Float", val: (v) => (1 / v.gravity - 0.7) / 0.8 },
];

// Locked vehicles show as a dark silhouette (canvas filters aren't available on iOS).
const sil = new WeakMap<CanvasImageSource, HTMLCanvasElement>();
function silhouette(img: HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement {
  const hit = sil.get(img);
  if (hit) return hit;
  const cv = document.createElement("canvas");
  cv.width = img.width;
  cv.height = img.height;
  const c = cv.getContext("2d")!;
  c.drawImage(img, 0, 0);
  c.globalCompositeOperation = "source-atop";
  c.fillStyle = "rgba(24,44,84,0.88)";
  c.fillRect(0, 0, cv.width, cv.height);
  sil.set(img, cv);
  return cv;
}

export class Garage {
  idx = 0;
  private c: CanvasRenderingContext2D;
  private t = 0;
  private flick = 0;
  onChange: () => void = () => {};

  constructor(private cv: HTMLCanvasElement, private ui: {
    name: HTMLElement; blurb: HTMLElement; stats: HTMLElement; perks: HTMLElement;
    action: HTMLButtonElement; dots: HTMLElement; coins: HTMLElement; lock: HTMLElement;
  }) {
    this.c = cv.getContext("2d")!;
    ui.stats.innerHTML = STATS.map((s) => `<div class="stat"><span>${s.label}</span><div class="stat-bar"><i data-k="${s.key}"></i></div></div>`).join("");
    ui.dots.innerHTML = VEHICLES.map((_, i) => `<i data-i="${i}"></i>`).join("");
    // swipe
    let x0 = 0, down = false;
    cv.addEventListener("pointerdown", (e) => { down = true; x0 = e.clientX; });
    cv.addEventListener("pointerup", (e) => {
      if (!down) return;
      down = false;
      const dx = e.clientX - x0;
      if (Math.abs(dx) > 30) this.go(dx < 0 ? 1 : -1);
    });
  }

  get current(): Vehicle {
    return VEHICLES[this.idx];
  }

  open(): void {
    this.idx = Math.max(0, VEHICLES.findIndex((v) => v.id === save.selected));
    this.refresh();
  }

  go(d: number): void {
    this.idx = (this.idx + d + VEHICLES.length) % VEHICLES.length;
    this.t = 0;
    this.refresh();
    this.onChange();
  }

  refresh(): void {
    const v = this.current;
    const owned = save.unlocked.includes(v.id);
    const sel = save.selected === v.id;
    this.ui.name.textContent = v.name;
    this.ui.blurb.textContent = v.blurb;
    for (const s of STATS) {
      const el = this.ui.stats.querySelector(`[data-k="${s.key}"]`) as HTMLElement;
      el.style.transform = `scaleX(${Math.max(0.08, Math.min(1, s.val(v))).toFixed(3)})`;
    }
    const perks: string[] = [];
    if (v.coinMult > 1) perks.push(`Coins ×${v.coinMult}`);
    if (v.shields > 0) perks.push(`Survives ${v.shields} hit`);
    if (v.recharge > 1.5) perks.push("Fast recharge");
    if (v.gravity < 0.8) perks.push("Slow fall");
    this.ui.perks.innerHTML = perks.map((p) => `<span class="perk">${p}</span>`).join("");
    this.ui.dots.querySelectorAll("i").forEach((d, i) => {
      d.classList.toggle("on", i === this.idx);
      d.classList.toggle("owned", save.unlocked.includes(VEHICLES[i].id));
    });
    this.ui.coins.textContent = String(save.coins);
    this.ui.lock.classList.toggle("hidden", owned);
    const a = this.ui.action;
    a.disabled = false;
    a.className = "btn";
    if (sel) {
      a.textContent = "Selected ✓";
      a.classList.add("alt");
      a.disabled = true;
    } else if (owned) {
      a.textContent = "Drive this one";
    } else if (save.coins >= v.price) {
      a.innerHTML = `Unlock · <i class="coin-ico"></i> ${v.price}`;
      a.classList.add("sun");
    } else {
      a.innerHTML = `<i class="coin-ico"></i> ${save.coins} / ${v.price}`;
      a.disabled = true;
    }
  }

  /** Buy or select the current vehicle. Returns what happened. */
  act(): "bought" | "selected" | null {
    const v = this.current;
    if (save.unlocked.includes(v.id)) {
      if (save.selected === v.id) return null;
      save.selected = v.id;
      this.refresh();
      return "selected";
    }
    if (save.coins < v.price) return null;
    save.coins -= v.price;
    save.unlocked.push(v.id);
    save.selected = v.id;
    this.refresh();
    return "bought";
  }

  celebrate(): void {
    this.flick = 1;
  }

  draw(dt: number): void {
    const cv = this.cv;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W || !H) return;
    if (cv.width !== Math.round(W * dpr)) {
      cv.width = Math.round(W * dpr);
      cv.height = Math.round(H * dpr);
    }
    this.t += dt;
    this.flick = Math.max(0, this.flick - dt);
    const c = this.c;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const v = this.current;
    const owned = save.unlocked.includes(v.id);
    // the biggest vehicle (the lorry) sets the scale, so sizes compare honestly
    const ppm = Math.min((W * 0.66) / 6.6, (H * 0.6) / 3.1);
    const cx = W / 2, floor = H * 0.84;
    // spotlight + podium
    const g = c.createRadialGradient(cx, floor, 4, cx, floor, W * 0.5);
    g.addColorStop(0, "rgba(255,255,255,0.75)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);
    c.fillStyle = "rgba(10,40,90,0.18)";
    c.beginPath();
    c.ellipse(cx, floor + 6, W * 0.38, 12, 0, 0, Math.PI * 2);
    c.fill();
    const hover = 10 + Math.sin(this.t * 2.4) * 5 + this.flick * 20;
    const art = vehicleArt(v, ppm * dpr);
    const x0 = cx - (v.len / 2) * ppm;
    const yb = floor - hover;
    c.save();
    // flames from the nozzles
    if (owned) {
      for (const n of art.nozzles) {
        const nx = x0 + n.x * ppm, ny = yb - n.y * ppm;
        const L = (0.9 + Math.random() * 0.2 + this.flick) * ppm;
        c.save();
        c.translate(nx, ny);
        c.rotate(Math.PI - 0.55);
        c.globalCompositeOperation = "lighter";
        const fg = c.createLinearGradient(0, 0, L, 0);
        fg.addColorStop(0, "rgba(255,255,255,1)");
        fg.addColorStop(0.3, "rgba(255,230,140,0.9)");
        fg.addColorStop(1, "rgba(255,90,20,0)");
        c.fillStyle = fg;
        c.beginPath();
        c.moveTo(0, -0.18 * ppm);
        c.quadraticCurveTo(L * 0.22, -0.26 * ppm, L, 0);
        c.quadraticCurveTo(L * 0.22, 0.26 * ppm, 0, 0.18 * ppm);
        c.fill();
        c.restore();
      }
    }
    c.drawImage(owned ? art.side : silhouette(art.side), x0 + art.ox * ppm, yb - (art.oy + art.ch) * ppm, art.cw * ppm, art.ch * ppm);
    for (const wh of art.wheels) {
      if (!owned) break;
      const s = (wh.r * 2 + 0.1) * ppm;
      c.save();
      c.translate(x0 + wh.x * ppm, yb - wh.y * ppm);
      c.rotate(this.t * 3);
      c.drawImage(art.wheelArt, -s / 2, -s / 2, s, s);
      c.restore();
    }
    c.restore();
  }
}
