// record.mjs — records scripted playthroughs of the preview build as 720x1280, 30 fps MP4s.
//   npm run preview:single && node scripts/record.mjs
// Writes art/video/jet-lane-gameplay.mp4 (~32 s, for GitHub), jet-lane-preview.mp4 (~8 s, the
// Snapchat Lens preview: starts straight in gameplay) and docs/preview.gif. Frames come from
// Chrome's screencast (exact timestamps), then ffmpeg makes a constant 30 fps H.264 file.
// The game flies itself (?autopilot); a ring shows where the script taps, and a glowing thumb
// at the bottom shows when the jets are held.
import { chromium } from "playwright";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const OUT = "art/video";
const PORT = 4186;
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync("docs", { recursive: true });
const server = spawn("node_modules/.bin/vite", ["preview", "--outDir", "dist-preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
process.on("exit", () => server.kill());
await new Promise((r) => server.stdout.on("data", (d) => String(d).includes(String(PORT)) && r()));
const browser = await chromium.launch();

const OVERLAY_JS = `(() => {
  const css = document.createElement('style');
  css.textContent = '.rec-tap{position:fixed;z-index:9999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;pointer-events:none;background:rgba(255,255,255,.55);box-shadow:0 0 0 3px rgba(20,49,92,.75);animation:rectap .45s ease-out forwards}@keyframes rectap{from{transform:scale(.6);opacity:1}to{transform:scale(1.35);opacity:0}}'
    + '.rec-hold{position:fixed;z-index:9998;left:50%;bottom:7%;width:56px;height:56px;margin-left:-28px;border-radius:50%;pointer-events:none;background:rgba(255,255,255,.5);box-shadow:0 0 0 3px rgba(20,49,92,.6),0 0 22px rgba(255,210,63,.9);opacity:0;transition:opacity .08s,transform .08s;transform:scale(.8)}.rec-hold.on{opacity:1;transform:scale(1)}';
  document.head.appendChild(css);
  window.__recTap = (x, y) => { const d = document.createElement('div'); d.className = 'rec-tap'; d.style.left = x + 'px'; d.style.top = y + 'px'; document.body.appendChild(d); setTimeout(() => d.remove(), 500); };
  const h = document.createElement('div'); h.className = 'rec-hold'; document.body.appendChild(h);
  const loop = () => { const j = window.__jl; h.classList.toggle('on', !!(j && j.state === 'play' && j.world.hold && !j.world.crashed)); requestAnimationFrame(loop); };
  loop();
})()`;

async function record(name, url, script) {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const dir = path.join(OUT, "frames-" + name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  await page.goto(`http://localhost:${PORT}/${url}`);
  await page.waitForFunction(() => window.__jl?.ready === true);
  // a returning player: no how-to card or one-time hints in the footage
  await page.evaluate(() => { const st = window.__jl.save.settings; st.seenHelp = true; st.coached = true; st.hints = ["roll", "flat", "banked", "steep", "shield"]; });
  await page.evaluate(OVERLAY_JS);
  await page.waitForTimeout(600);

  const cdp = await ctx.newCDPSession(page);
  const frames = [];
  cdp.on("Page.screencastFrame", async (f) => {
    const file = path.join(dir, String(frames.length).padStart(5, "0") + ".jpg");
    fs.writeFileSync(file, Buffer.from(f.data, "base64"));
    frames.push({ file, t: f.metadata.timestamp });
    await cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
  });
  const t0 = Date.now();
  const at = async (ms) => { const w = t0 + ms - Date.now(); if (w > 0) await page.waitForTimeout(w); };
  const tap = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    if (!b) throw new Error("not visible: " + sel);
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await page.evaluate(([x, y]) => window.__recTap(x, y), [x, y]);
    await page.mouse.click(x, y);
  };
  /** Clear the road ahead and put a ramp there (so every recording gets a jump and a roll). */
  /** A shield pickup up ahead, at the car's height (to show the bubble). */
  const shield = (ahead) => page.evaluate((ahead) => {
    const w = window.__jl.world;
    const y = Math.max(3, w.alt + 0.5);
    w.ents = w.ents.filter((e) => !(e.x > w.x + ahead - 6 && e.x < w.x + ahead + 6 && e.y > y - 4 && e.y < y + 4 && e.kind !== "coin"));
    const e = { kind: "shieldup", x: w.x + ahead, y, w: 1.5, h: 1.5, vx: 0, v: 0, phase: 0, baseY: y, bob: 0 };
    w.ents.push(e);
    // it drifts to the car's height so the run picks it up (the footage is about the bubble)
    const id = setInterval(() => {
      const W = window.__jl.world;
      if (e.dead || W !== w) return clearInterval(id);
      const ty = W.alt + 0.1;
      e.baseY += (ty - e.baseY) * 0.25;
      e.y = e.baseY;
    }, 30);
  }, ahead);
  const ramp = (ahead) => page.evaluate((ahead) => {
    const w = window.__jl.world;
    const x = w.x + ahead;
    w.ents = w.ents.filter((e) => !(e.x > x - 12 && e.x < x + 34 && (e.y < 7 || e.kind === "balloon")));
    w.ents.push({ kind: "ramp", x, y: 0, w: 7, h: 2.2, vx: 0, v: 0, phase: 0, baseY: 0, bob: 0 });
    // coins along the jump
    for (let i = 0; i < 8; i++) {
      const t = i * 0.12, sp = w.speed, vy = Math.min(14.5, 10 + sp * 0.3);
      w.ents.push({ kind: "coin", x: x + 7 + sp * t + 1.2, y: 2.6 + vy * t - 12.5 * t * t, w: 0.7, h: 0.7, vx: 0, v: 0, phase: 0, baseY: 0, bob: 0 });
    }
  }, ahead);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: 720, maxHeight: 1280, everyNthFrame: 1 });
  await script({ page, at, tap, ramp, shield });
  await cdp.send("Page.stopScreencast");
  await ctx.close();

  const list = frames.map((f, i) => `file '${path.resolve(f.file)}'\nduration ${(i + 1 < frames.length ? frames[i + 1].t - f.t : 0.5).toFixed(4)}`).join("\n");
  fs.writeFileSync(path.join(dir, "list.txt"), "ffconcat version 1.0\n" + list + `\nfile '${path.resolve(frames[frames.length - 1].file)}'\n`);
  const out = path.join(OUT, `jet-lane-${name}.mp4`);
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "list.txt"),
    "-vf", "fps=30,scale=720:1280:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-movflags", "+faststart", "-an", out]);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(`${out}: ${frames.length} frames, ${(frames[frames.length - 1].t - frames[0].t).toFixed(1)} s`);
  return out;
}

// ~32 s: home, PLAY, a run with two ramps and rolls, the crash and game-over card, then the garage
const gameplay = await record("gameplay", "?fresh&autopilot&noface&seed=11&coins=160", async ({ page, at, tap, ramp, shield }) => {
  await at(1800); await tap("#playBtn");
  await at(2300); await page.evaluate(() => window.__jl.press()); // the first hold clears the coach
  await at(5500); await ramp(45);
  await at(10500); await shield(30);
  await at(13000); await ramp(45);
  await page.evaluate(() => { window.__jl.world.god = true; }); // keep the middle of the run clean
  await at(16500);
  await page.evaluate(() => { window.__jl.world.god = false; window.__jl.autopilot(false); }); // hands off: the next hazard ends it
  await page.waitForFunction(() => window.__jl.state === "over", null, { timeout: 15000 });
  await page.waitForTimeout(2300);
  await tap("#overGarageBtn");
  await page.waitForTimeout(1300); await tap("#garageNext");
  await page.waitForTimeout(1300); await tap("#garageAction");
  await page.waitForTimeout(2200);
});

// ~8 s Lens preview: straight into gameplay, a ramp and a barrel roll, coins, a near miss or two
const preview = await record("preview", "?fresh&autopilot&noface&god&seed=21", async ({ page, at, ramp, shield }) => {
  await page.evaluate(() => { window.__jl.start(); window.__jl.press(); });
  await page.evaluate(() => { const w = window.__jl.world; w.x += 140; w.startX = 0; w.nextX = w.x + 20; w.skyX = w.x + 14; w.ents = []; });
  await at(500); await ramp(26);
  await at(4300); await shield(24);
  await at(7600);
});

// README gif: the first ~12 s of the gameplay video, small
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", "1.5", "-t", "11", "-i", gameplay, "-vf",
  "fps=12,scale=240:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4", "docs/preview.gif"]);
fs.copyFileSync(gameplay, "docs/preview.mp4");
console.log("docs/preview.gif, docs/preview.mp4", preview ? "" : "");
await browser.close();
process.exit(0);
