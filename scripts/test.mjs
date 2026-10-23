// test.mjs — headless end-to-end test of the built Lens (dist/), run before every hand-off.
//   npm run build && npm test            (add --shots to also refresh docs/screens)
// Checks: no console errors, no network beyond the local server, home buttons outside Snapchat's
// carousel overlay, the jet (rise, fall, JET meter), a crash and the game-over card, a ramp + barrel
// roll + clean landing, the garage (buy + select), saving, pausing when hidden, and the zip limits.
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import fs from "node:fs";

const SHOTS = process.argv.includes("--shots");
const PORT = 4189;
const BASE = `http://localhost:${PORT}/`;
const server = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "pipe" });
process.on("exit", () => server.kill());
await new Promise((res, rej) => {
  server.stdout.on("data", (d) => String(d).includes(String(PORT)) && res());
  server.on("exit", rej);
  setTimeout(() => rej(new Error("preview server did not start")), 15000);
});

let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? "  ok " : "FAIL "} ${msg}`);
  if (!cond) failures++;
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
const errors = [];
const offsite = [];
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("pageerror", (e) => errors.push(String(e)));
page.on("request", (r) => {
  const u = r.url();
  if (!u.startsWith(BASE) && !u.startsWith("data:") && !u.startsWith("blob:")) offsite.push(u);
});
if (SHOTS) fs.mkdirSync("docs/screens", { recursive: true });
const shot = async (name) => SHOTS && page.screenshot({ path: `docs/screens/${name}.png` });
const wait = (ms) => page.waitForTimeout(ms);
const W = () => page.evaluate(() => {
  const w = window.__jl.world;
  return { alt: w.alt, fuel: w.fuel, crashed: w.crashed, onGround: w.onGround, dist: w.dist, mult: w.mult, coins: w.coins, roll: w.roll };
});

await page.goto(BASE + "?fresh&noface");
await page.waitForFunction(() => window.__jl?.ready === true);
await wait(800);

// ---- safe area: title and buttons outside the carousel overlay ----
const vp = { w: 390, h: 844 };
const box = async (sel) => page.locator(sel).boundingBox();
const inTop = (b) => b.y < vp.h * 0.065;
const inLeft = (b) => b.x < vp.w * 0.13 && b.y < vp.h * 0.33;
const inBottom = (b) => b.y + b.height > vp.h * (1 - 0.155);
for (const sel of [".logo .l1", ".logo .l2", "#playBtn", "#garageBtn", "#boardBtn", "#helpBtn", "#muteBtn"]) {
  const b = await box(sel);
  ok(b && !inTop(b) && !inLeft(b) && !inBottom(b), `${sel} outside carousel overlay (${b && [b.x, b.y, b.width, b.height].map(Math.round)})`);
}
await shot("01-home");

ok(await page.locator("#boardBtn").isDisabled(), "Leaderboard is locked before any score has been sent");

// ---- the home-screen car flies (attract mode) ----
let airborne = 0;
for (let i = 0; i < 20; i++) {
  if (await page.evaluate(() => !window.__jl.world.onGround)) airborne++;
  await wait(150);
}
ok(airborne >= 14, `the home-screen car is in the air most of the time (${airborne}/20)`);

// ---- first PLAY opens the game screen, held still, with how-to-play over it ----
await page.locator("#playBtn").click({ force: true });
await wait(400);
ok(await page.locator("#help").isVisible() && await page.locator("#hud").isVisible() && !(await page.locator("#home").isVisible()), "the first PLAY shows how-to-play over the game screen");
const x0 = await page.evaluate(() => window.__jl.world.x);
await wait(300);
ok(await page.evaluate(() => window.__jl.world.x) === x0, "the run waits while how-to-play is up");
ok((await page.locator("#helpClose").textContent()).includes("Let's go"), "its button says Let's go!");
await shot("02-how-to-play");
await page.locator("#helpClose").click();
await page.waitForFunction(() => window.__jl.state === "play");
ok(await page.evaluate(() => window.__jl.save.settings.seenHelp), "how-to-play is remembered");
ok(await page.locator("#coach").isVisible(), "first run shows the HOLD coach");
await page.evaluate(() => { window.__jl.world.god = true; }); // jet checks shouldn't die on a cone
await wait(300);
await page.evaluate(() => window.__jl.press());
await wait(600);
let s = await W();
ok(s.alt > 1.5 && s.fuel < 1, `holding flies up (alt ${s.alt.toFixed(1)} m, jet ${s.fuel.toFixed(2)})`);
ok(!(await page.locator("#coach").isVisible()), "the coach goes away on the first hold");
await shot("03-flying");
await page.evaluate(() => window.__jl.setHold(false));
await wait(1600);
s = await W();
ok(s.onGround, "releasing falls back to the road");
await page.evaluate(() => { window.__jl.world.fuel = 0.4; });
await wait(600);
ok((await W()).fuel > 0.5, "the JET meter recharges on the road");
await page.evaluate(() => { window.__jl.press(); });
await wait(250);
await page.evaluate(() => { window.__jl.setHold(false); window.__jl.world.fuel = 0.3; });
await wait(200);
const glide = await W();
ok(!glide.onGround && glide.fuel > 0.3 && glide.fuel < 0.33, `the JET meter refills slowly while gliding (${glide.fuel.toFixed(3)})`);
await page.evaluate(() => { window.__jl.world.fuel = 0.49; window.__jl.world.vy = 6; });
await wait(400);
ok((await W()).fuel <= 0.5, "gliding only refills up to half a tank");
await page.waitForFunction(() => window.__jl.world.onGround, null, { timeout: 5000 });

// ---- ramp + barrel roll + clean landing ----
await page.evaluate(() => {
  const w = window.__jl.world;
  w.ents = w.ents.filter((e) => e.x > w.x + 45);
  w.ents.push({ kind: "ramp", x: w.x + 6, y: 0, w: 7, h: 2.2, vx: 0, v: 0, phase: 0, baseY: 0, bob: 0 });
});
await page.waitForFunction(() => { const w = window.__jl.world; return !w.onGround && w.alt > 2.2; }, null, { timeout: 5000 });
await page.evaluate(() => { window.__jl.press(); window.__jl.setHold(false); window.__jl.press(); window.__jl.setHold(false); });
await wait(250);
await shot("04-barrel-roll");
s = await W();
ok(s.roll > 0, "double-tap in the air starts a barrel roll");
ok(await page.locator("#trick").isVisible(), "the roll chip shows the pending bonus");
ok((await page.locator("#trickBonus").textContent()) === "+6 ×2", "pending bonus +6 at ×2 (3 × 1 roll × 2)");
ok(await page.locator("#tip").isVisible(), "a one-time hint explains landing flat");
await page.waitForFunction(() => window.__jl.world.onGround, null, { timeout: 5000 });
s = await W();
ok(s.mult === 2 && s.coins >= 6, `clean landing after a roll: ×${s.mult}, ${s.coins} coins`);
ok(await page.locator("#multChip").isVisible(), "the multiplier shows next to the coins");
ok(await page.locator("#trick.banked").count() === 1, "the roll chip banks");

// ---- shield pickup: one shield on a normal vehicle; a second one pays coins ----
const pick = () => page.evaluate(() => {
  const w = window.__jl.world;
  w.ents.push({ kind: "shieldup", x: w.x - 0.5, y: w.alt + 0.2, w: 1.5, h: 1.5, vx: 0, v: 0, phase: 0, baseY: w.alt + 0.2, bob: 0 });
});
await pick();
await wait(120);
ok(await page.evaluate(() => window.__jl.world.shields) === 1 && await page.locator("#shieldChip").isVisible(), "a shield pickup gives a shield (and shows it)");
const c0 = await page.evaluate(() => window.__jl.world.coins);
await pick();
await wait(120);
ok(await page.evaluate(() => window.__jl.world.shields) === 1 && (await page.evaluate(() => window.__jl.world.coins)) >= c0 + 10, "a second shield doesn't stack on the Rosso Jet: +10 coins instead");
// a hit pops the shield instead of crashing
await page.evaluate(() => { const w = window.__jl.world; w.god = false; w.invuln = 0; w.ents.push({ kind: "cone", x: w.x - 0.3, y: w.alt, w: 0.6, h: 0.85, vx: 0, v: 0, phase: 0, baseY: w.alt, bob: 0 }); });
await wait(150);
ok(await page.evaluate(() => !window.__jl.world.crashed && window.__jl.world.shields === 0), "a hit pops the shield instead of crashing");
await page.evaluate(() => { const w = window.__jl.world; w.god = true; w.shields = 0; });
await wait(400);

// ---- low jet: the pilot cam worries ----
await page.evaluate(() => { window.__jl.world.fuel = 0.1; });
await wait(150);
ok(await page.locator("#pilotCam.worry").count() === 1, "pilot cam looks worried when the JET meter is low");

// ---- pause when hidden ----
await page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  document.dispatchEvent(new Event("visibilitychange"));
});
await wait(200);
ok(await page.evaluate(() => window.__jl.state) === "paused", "hiding the Lens pauses the run");
await shot("05-paused");
await page.evaluate(() => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  document.dispatchEvent(new Event("visibilitychange"));
});
await page.locator("#resumeBtn").click();

// ---- crash -> game over ----
await page.evaluate(() => { const w = window.__jl.world; w.god = false; w.crash(null); });
await page.waitForFunction(() => window.__jl.state === "over", null, { timeout: 5000 });
await wait(900);
const sv = await page.evaluate(() => window.__jl.save);
ok(sv.best > 0 && sv.stats.runs === 1 && sv.coins >= 6 && sv.stats.cleanRolls === 1, `game over saves best ${sv.best} m, coins ${sv.coins}, runs ${sv.stats.runs}`);
ok((await page.locator("#overDist").textContent()) === String(sv.best), "the card shows the distance");
ok(await page.locator("#nextUnlock").isVisible(), "the card names the next vehicle");
ok(sv.settings.hints.includes("flat") && sv.settings.hints.includes("banked"), "shown hints are remembered (they show once)");
const local = await page.evaluate(() => JSON.parse(localStorage.getItem("jetlane.save") || "null"));
ok(local && local.best === sv.best, "the save is written (local mirror)");
ok(!(await page.locator("#overBoardBtn").isDisabled()) && sv.boardSent, "the first score sent unlocks the Leaderboard");
await shot("06-game-over");

// ---- garage: buy + select ----
await page.evaluate(() => { window.__jl.save.coins = 200; });
await page.locator("#overGarageBtn").click();
await wait(400);
ok(await page.locator("#garage").isVisible(), "garage opens");
await shot("07-garage");
const heights = [];
for (let i = 0; i < 5; i++) {
  await page.evaluate((i) => { const g = window.__jl.garage; g.idx = i; g.refresh(); }, i);
  await wait(60);
  heights.push(Math.round((await page.locator(".garage-card").boundingBox()).height));
}
ok(new Set(heights).size === 1, `the garage card is the same height for every vehicle (${heights.join(", ")})`);
await page.evaluate(() => { const g = window.__jl.garage; g.idx = 0; g.refresh(); });
await page.locator("#garageNext").click();
await wait(300);
ok((await page.locator("#vehName").textContent()) === "Zip Scoot", "next vehicle: Zip Scoot");
await page.locator("#garageAction").click();
await wait(300);
const g = await page.evaluate(() => window.__jl.save);
ok(g.unlocked.includes("scooter") && g.selected === "scooter" && g.coins === 50, "buying unlocks, selects and spends 150 coins");
await page.locator("#garageNext").click();
await wait(300);
ok(await page.locator("#garageAction").isDisabled(), "can't buy what you can't afford");
ok(await page.locator("#garagePlay").isDisabled(), "PLAY is off for a vehicle that isn't selected");
await page.locator("#garagePrev").click();
await wait(200);
ok(!(await page.locator("#garagePlay").isDisabled()), "PLAY is on for the selected vehicle");
await shot("08-garage-locked");
await page.locator("#garagePlay").click();
await wait(400);
ok(await page.evaluate(() => window.__jl.state) === "play" && await page.evaluate(() => window.__jl.world.veh.id) === "scooter", "garage PLAY starts a run with the selected vehicle");

// ---- a longer run on autopilot-free input: just survive 4 s holding and releasing ----
for (let i = 0; i < 4; i++) {
  await page.evaluate(() => window.__jl.press());
  await wait(350);
  await page.evaluate(() => window.__jl.setHold(false));
  await wait(650);
}
await shot("09-scooter");

ok(errors.length === 0, `no console errors ${errors.length ? JSON.stringify(errors) : ""}`);
ok(offsite.length === 0, `no network beyond the Lens ${offsite.length ? JSON.stringify(offsite) : ""}`);

// ---- the build itself ----
const html = fs.readFileSync("dist/index.html", "utf8");
ok(!/(src|href)="\//.test(html), "index.html uses relative paths only");
ok(fs.statSync("dist/index.html").size < 1024 * 1024, "index.html under 1 MB");
const total = (function du(d) { return fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(`${d}/${e.name}`) : fs.statSync(`${d}/${e.name}`).size), 0); })("dist");
ok(total < 8 * 1024 * 1024, `dist under 8 MB (${(total / 1024).toFixed(0)} KB)`);

await browser.close();
console.log(failures ? `\n${failures} FAILED` : "\nall passed");
process.exit(failures ? 1 : 0);
