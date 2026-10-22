// icon.ts — draws the 512x512 Lens icon (no text): the hero car blasting up through a bright sky.
// Test builds only (scripts/make_icon.mjs calls it through the dev hook); not in the Lens build.
import { vehicleArt, mk } from "./render/art";
import { vehicle } from "./vehicles";

export function drawIcon(cv: HTMLCanvasElement): void {
  const S = 512;
  cv.width = cv.height = S;
  const c = cv.getContext("2d")!;
  // sky
  const g = c.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, "#1f74d6");
  g.addColorStop(0.55, "#5fb0f5");
  g.addColorStop(1, "#c9ecff");
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const sun = c.createRadialGradient(400, 110, 0, 400, 110, 260);
  sun.addColorStop(0, "rgba(255,250,220,1)");
  sun.addColorStop(0.12, "rgba(255,246,205,0.85)");
  sun.addColorStop(0.4, "rgba(255,240,200,0.18)");
  sun.addColorStop(1, "rgba(255,240,200,0)");
  c.fillStyle = sun;
  c.fillRect(0, 0, S, S);
  // speed streaks
  c.strokeStyle = "rgba(255,255,255,0.55)";
  c.lineCap = "round";
  for (const [x, y, l, w] of [[30, 220, 110, 6], [20, 300, 80, 5], [330, 330, 90, 4]]) {
    c.lineWidth = w;
    c.beginPath();
    c.moveTo(x, y + l * 0.3);
    c.lineTo(x + l, y);
    c.stroke();
  }
  // clouds below
  const puff = (x: number, y: number, r: number, a: number) => {
    c.fillStyle = `rgba(255,255,255,${a})`;
    c.beginPath();
    for (const [dx, dy, rr] of [[0, 0, 1], [0.9, 0.15, 0.8], [-0.9, 0.2, 0.75], [1.7, 0.4, 0.55], [-1.7, 0.45, 0.5]]) {
      c.moveTo(x + dx * r + rr * r, y + dy * r);
      c.arc(x + dx * r, y + dy * r, rr * r, 0, Math.PI * 2);
    }
    c.fill();
  };
  puff(110, 470, 70, 0.95);
  puff(420, 490, 80, 0.95);
  puff(270, 520, 90, 1);
  // the car: big, nose up, flames trailing
  const v = vehicle("hero");
  const ppm = 80;
  const art = vehicleArt(v, ppm);
  c.save();
  c.translate(276, 262);
  c.rotate(-0.38);
  c.translate((-v.len / 2) * ppm, (v.height / 2) * ppm);
  // flames
  for (const n of art.nozzles) {
    c.save();
    c.translate(n.x * ppm, -n.y * ppm);
    c.rotate(Math.PI - 0.55 + 0.35);
    const L = 1.35 * ppm, Wd = 0.2 * ppm;
    const og = c.createLinearGradient(0, 0, L * 1.2, 0);
    og.addColorStop(0, "rgba(255,120,30,0.85)");
    og.addColorStop(1, "rgba(255,80,20,0)");
    c.fillStyle = og;
    c.beginPath();
    c.moveTo(0, -Wd * 1.5);
    c.quadraticCurveTo(L * 0.25, -Wd * 2.1, L * 1.2, 0);
    c.quadraticCurveTo(L * 0.25, Wd * 2.1, 0, Wd * 1.5);
    c.fill();
    const fg = c.createLinearGradient(0, 0, L, 0);
    fg.addColorStop(0, "rgba(255,255,240,1)");
    fg.addColorStop(0.25, "rgba(255,225,90,1)");
    fg.addColorStop(0.65, "rgba(255,120,30,0.85)");
    fg.addColorStop(1, "rgba(255,70,20,0)");
    c.fillStyle = fg;
    c.beginPath();
    c.moveTo(0, -Wd);
    c.quadraticCurveTo(L * 0.22, -Wd * 1.35, L, 0);
    c.quadraticCurveTo(L * 0.22, Wd * 1.35, 0, Wd);
    c.fill();
    c.restore();
  }
  c.drawImage(art.side, art.ox * ppm, -(art.oy + art.ch) * ppm, art.cw * ppm, art.ch * ppm);
  const ws = (art.wheels[0].r * 2 + 0.1) * ppm;
  for (const w of art.wheels) c.drawImage(art.wheelArt, w.x * ppm - ws / 2, -w.y * ppm - ws / 2, ws, ws);
  c.restore();
  // coins
  const coin = mk(1, 1, 60, 0.5, 0.5, (k) => {
    k.fillStyle = "#c98a00";
    k.beginPath(); k.arc(0, 0, 0.42, 0, Math.PI * 2); k.fill();
    k.fillStyle = "#ffd23f";
    k.beginPath(); k.arc(0, 0, 0.34, 0, Math.PI * 2); k.fill();
    k.fillStyle = "#fff3a0";
    k.beginPath(); k.arc(-0.1, 0.1, 0.12, 0, Math.PI * 2); k.fill();
  });
  for (const [x, y, s] of [[150, 118, 50], [214, 86, 44], [276, 66, 38]]) c.drawImage(coin, x - s / 2, y - s / 2, s, s);
}
