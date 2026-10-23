// garage.ts — the garage screen: browse the five vehicles (swipe or arrows), see their handling,
// buy with coins, pick one. The preview canvas shows the vehicle hovering on its jets.
import { VEHICLES, perkLines, type Vehicle } from "./vehicles";
import { vehicleArt, drawFlame } from "./render/art";
import { bubbleArt, drawBubble } from "./render/bubble";
import { save } from "./save";

/** Three ratings, 1–5 pips each. Speed = cruise speed; Jet = how long you can stay up (tank,
 *  plus a little for recharge); Lift = how hard the jets push against how fast it falls. */
const STATS: { key: string; label: string; val: (v: Vehicle) => number }[] = [
  { key: "speed", label: "Speed", val: (v) => (v.speed - 0.86) / 0.2 },
  { key: "jet", label: "Jet", val: (v) => (v.tank + 0.25 * (v.recharge - 1) - 0.6) / 0.8 },
  { key: "lift", label: "Lift", val: (v) => (v.thrust / v.gravity - 0.7) / 0.5 },
];
const pips = (x: number) => Math.max(1, Math.min(5, Math.round(x * 5)));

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
  c.fillStyle = "rgba(58,64,78,0.96)";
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
    name: HTMLElement; state: HTMLElement; blurb: HTMLElement; stats: HTMLElement; perks: HTMLElement;
    action: HTMLButtonElement; play: HTMLButtonElement; dots: HTMLElement; coins: HTMLElement; lock: HTMLElement;
  }) {
    this.c = cv.getContext("2d")!;
    ui.stats.innerHTML = STATS.map((s) => `<div class="stat-row"><span>${s.label}</span><div class="stat-bar" data-k="${s.key}">${"<i></i>".repeat(5)}</div></div>`).join("");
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
    const st = this.ui.state;
    st.className = "veh-state " + (sel ? "sel" : owned ? "owned" : "locked");
    st.innerHTML = sel ? "DRIVING" : owned ? "OWNED" : `<i class="coin-ico"></i>${v.price}`;
    this.ui.blurb.textContent = v.blurb;
    for (const s of STATS) {
      const n = pips(s.val(v));
      this.ui.stats.querySelectorAll(`[data-k="${s.key}"] i`).forEach((el, i) => el.classList.toggle("on", i < n));
    }
    const perks = perkLines(v);
    this.ui.perks.innerHTML = perks.map((p) => `<span class="perk">${p}</span>`).join("");
    this.ui.dots.querySelectorAll("i").forEach((d, i) => {
      d.classList.toggle("on", i === this.idx);
      d.classList.toggle("owned", save.unlocked.includes(VEHICLES[i].id));
    });
    this.ui.coins.textContent = String(save.coins);
    this.ui.lock.classList.toggle("hidden", owned);
    const a = this.ui.action;
    a.disabled = false;
    a.className = "btn secondary";
    if (sel) {
      a.innerHTML = "<span>Selected ✓</span>";
      a.disabled = true;
    } else if (owned) {
      a.innerHTML = "<span>Select</span>";
    } else if (save.coins >= v.price) {
      a.innerHTML = `<i class="coin-ico"></i><span>Unlock ${v.price}</span>`;
      a.className = "btn primary";
    } else {
      a.innerHTML = `<span>Need ${v.price - save.coins} more</span><i class="coin-ico"></i>`;
      a.disabled = true;
    }
    // PLAY only when the vehicle on show is the one you'll drive
    this.ui.play.disabled = !sel;
    this.ui.play.classList.toggle("hidden", !owned);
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
    // spotlight cone from above, a lit floor disc, the shadow
    const cone = c.createLinearGradient(0, 0, 0, floor);
    cone.addColorStop(0, "rgba(255,255,255,0.0)");
    cone.addColorStop(1, "rgba(255,255,255,0.13)");
    c.fillStyle = cone;
    c.beginPath();
    c.moveTo(cx - W * 0.08, 0);
    c.lineTo(cx + W * 0.08, 0);
    c.lineTo(cx + W * 0.46, floor);
    c.lineTo(cx - W * 0.46, floor);
    c.fill();
    const g = c.createRadialGradient(cx, floor, 4, cx, floor, W * 0.46);
    g.addColorStop(0, "rgba(255,255,255,0.28)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(cx, floor, W * 0.46, 26, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = "rgba(0,0,0,0.45)";
    c.beginPath();
    c.ellipse(cx, floor + 4, W * 0.3, 9, 0, 0, Math.PI * 2);
    c.fill();
    const hover = ppm * 1.0 + Math.sin(this.t * 2.4) * 5 + this.flick * 20;
    const art = vehicleArt(v, ppm * dpr);
    const x0 = cx - (v.len / 2) * ppm;
    const yb = floor - hover;
    c.save();
    // flames from the nozzles
    if (owned) {
      for (const n of art.nozzles) {
        const L = (0.85 + Math.random() * 0.15 + this.flick) * ppm * Math.min(1.1, 0.5 + n.s);
        drawFlame(c, x0 + n.x * ppm, yb - n.y * ppm, n.a, L, 0.17 * ppm * Math.min(1.2, n.s / 0.5));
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
    if (owned && v.shields > 0) {
      // the Big Haul shows off its shield
      c.save();
      c.translate(cx, yb - (v.height / 2) * ppm);
      drawBubble(c, art, bubbleArt(art, ppm * dpr), v.len, v.height, ppm, this.t, 1, 1, 1, false);
      c.restore();
    }
    c.restore();
  }
}
