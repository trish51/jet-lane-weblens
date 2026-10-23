// icon.ts — draws the 512x512 Lens icon (no text): the hero car blasting up through a bright sky.
// Test builds only (scripts/make_icon.mjs calls it through the dev hook); not in the Lens build.
import { vehicleArt, mk, drawFlame } from "./render/art";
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
  const ppm = 82;
  const art = vehicleArt(v, ppm);
  c.save();
  c.translate(262, 250);
  c.rotate(-0.3);
  c.translate((-v.len / 2) * ppm, (v.height / 2) * ppm);
  // the lift jets, blowing down under the car
  for (const n of art.nozzles) drawFlame(c, n.x * ppm, -n.y * ppm, n.a, 1.3 * ppm, 0.2 * ppm, false);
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
