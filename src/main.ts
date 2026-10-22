// main.ts — game flow, input, HUD, menus and the frame loop.
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "@fontsource/nunito/900.css";
import "./style.css";
import { World, autopilot, BASE, type Ev } from "./sim";
import { Renderer, type View } from "./render";
import { Fx } from "./render/fx";
import { VEHICLES, vehicle, type Vehicle } from "./vehicles";
import { loadSprites } from "./sprites";
import { dev, debugOn, BUILD, DEV_TOOLS } from "./config";
import { unlockAudio, suspendAudio, resumeAudio, jet as jetSound, engine, sfx, setMuted, isMuted } from "./audio";
import * as snap from "./snap";
import { save, loadSave, persist, saveReady } from "./save";
import { Garage } from "./garage";
import { PilotCam } from "./pilotcam";

const $ = (id: string) => document.getElementById(id)!;
if (dev.inset) document.documentElement.style.setProperty("--dev-inset", dev.inset + "px");
if (dev.carousel) $("carouselOverlay").classList.remove("hidden");

type State = "home" | "garage" | "help" | "play" | "paused" | "over";
let state: State = "home";

const fx = new Fx();
const canvas = $("game") as HTMLCanvasElement;
const R = new Renderer(canvas, fx);
const cam = new PilotCam($("pilotCam"));
cam.attach($("overFace"));
const garage = new Garage($("garageCanvas") as HTMLCanvasElement, {
  name: $("vehName"), blurb: $("vehBlurb"), stats: $("vehStats"), perks: $("vehPerks"),
  action: $("garageAction") as HTMLButtonElement, dots: $("garageDots"), coins: $("garageCoins"), lock: $("garageLock"),
});

let veh: Vehicle = vehicle("hero");
let world = makeWorld(true);
const view: View = { roll: 0, pitch: 0, wheelRot: 0, time: 0, jetLevel: 0, best: 0 };
let bestAnnounced = false;
let apOn = dev.autopilot; // test builds: recordings switch it off to end a run
let crashAt = 0;
let runNear = 0;
let runRolls = 0;

function makeWorld(demo: boolean): World {
  const seed = dev.seed ?? Math.floor(Math.random() * 1e9);
  const w = new World(veh, seed);
  w.ceiling = R.L ? R.ceiling() : 26;
  w.god = demo || dev.god;
  return w;
}

// ------------------------------------------------------------------ layout

function resize(): void {
  R.resize(window.innerWidth, window.innerHeight, $("safeProbe").getBoundingClientRect().height);
  world.ceiling = R.ceiling();
}
window.addEventListener("resize", resize);

// ------------------------------------------------------------------ screens

const SCREENS: Record<State, string[]> = {
  home: ["home"], garage: ["garage"], help: ["home", "help"], play: ["hud"], paused: ["hud", "pause"], over: ["over"],
};
function setState(s: State): void {
  state = s;
  for (const id of ["home", "garage", "help", "hud", "pause", "over"]) $(id).classList.toggle("hidden", !SCREENS[s].includes(id));
  if (s !== "play") jetSound(0);
  if (s !== "play" && s !== "paused") engine(0, false);
}

/** Cheapest vehicle the player doesn't own yet. */
function nextUnlock(): Vehicle | undefined {
  return VEHICLES.filter((v) => !save.unlocked.includes(v.id)).sort((a, b) => a.price - b.price)[0];
}

function renderHome(): void {
  $("homeBestNum").textContent = String(save.best);
  $("homeCoins").textContent = String(save.coins);
  const nu = nextUnlock();
  $("garageBadge").classList.toggle("hidden", !(nu && save.coins >= nu.price));
  $("muteBtn").classList.toggle("off", isMuted());
}

let starting = false;
async function startRun(): Promise<void> {
  unlockAudio();
  if (!saveReady()) {
    // the first storage read hasn't answered yet: wait for it (never play on a save we might overwrite)
    if (starting) return;
    starting = true;
    $("playBtn").classList.add("busy");
    await saveLoad;
    $("playBtn").classList.remove("busy");
    starting = false;
  }
  sfx.start();
  veh = vehicle(save.selected);
  world = makeWorld(false);
  fx.clear();
  view.roll = view.pitch = 0;
  hold = false;
  pointers.clear();
  runNear = runRolls = 0;
  view.best = save.best;
  bestAnnounced = save.best === 0;
  setState("play");
  lastDist = lastCoins = -1;
  updateHud(true);
  popMult();
  cam.mood("calm");
  cam.worried(false);
  $("coach").classList.toggle("hidden", save.settings.coached);
}

function goHome(): void {
  view.best = 0;
  veh = vehicle(save.selected);
  world = makeWorld(true);
  fx.clear();
  setState("home");
  renderHome();
}

function openGarage(): void {
  garage.open();
  setState("garage");
}

function gameOver(): void {
  const dist = Math.floor(world.dist);
  const prevBest = save.best;
  const isBest = dist > prevBest;
  if (isBest) save.best = dist;
  const nuBefore = nextUnlock();
  save.coins += world.coins;
  const s = save.stats;
  s.runs++;
  s.metres += dist;
  s.coinsEarned += world.coins;
  s.rolls += runRolls;
  s.nearMisses += runNear;
  s.bestCombo = Math.max(s.bestCombo, world.bestCombo);
  void persist();
  // leaderboard: the best distance, every game over (the board keeps each player's best-ever)
  if (save.best > 0) void snap.submitBest(save.best).then((r) => boardStatus(r, "overStatus"));

  $("overDist").textContent = String(dist);
  const bestEl = $("overBest");
  bestEl.textContent = isBest ? "NEW BEST!" : `Best ${save.best} m`;
  bestEl.classList.toggle("new", isBest);
  $("overCoins").textContent = "+" + world.coins;
  $("overCombo").textContent = `Best combo ×${world.bestCombo || 1}`;
  $("overTitle").textContent = isBest && prevBest > 0 ? "NEW RECORD!" : "CRASHED!";
  const face = $("overFace");
  cam.mood(isBest ? "party" : "sad", face);
  // progress toward the next vehicle
  const nu = nuBefore;
  const box = $("nextUnlock");
  box.classList.toggle("hidden", !nu);
  if (nu) {
    const ready = save.coins >= nu.price;
    box.classList.toggle("ready", ready);
    $("nuName").textContent = ready ? `${nu.name} is ready to unlock!` : `Next: ${nu.name}`;
    $("nuCount").innerHTML = `${Math.min(save.coins, nu.price)} / ${nu.price}`;
    const fill = $("nuFill");
    fill.style.transform = `scaleX(${Math.min(1, (save.coins - world.coins) / nu.price).toFixed(3)})`;
    requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.transform = `scaleX(${Math.min(1, save.coins / nu.price).toFixed(3)})`; }));
  }
  $("overStatus").classList.add("hidden");
  if (isBest && prevBest > 0) sfx.best();
  setState("over");
}

// ------------------------------------------------------------------ leaderboard

function boardStatus(r: snap.SubmitResult, id: string): void {
  const el = $(id);
  if (debugOn) {
    el.textContent = r.ok ? `Leaderboard: sent ${save.best} m${r.best !== undefined ? ` · best ${r.best}` : ""}` : `Leaderboard: ${r.error}${r.detail ? " · " + r.detail : ""}`;
    el.classList.remove("hidden");
  } else if (r.ok && r.best !== undefined) {
    el.textContent = `On the leaderboard: ${r.best} m`;
    el.classList.remove("hidden");
  }
}

let boardOpening = false;
async function openLeaderboard(btnId: string, statusId: string): Promise<void> {
  if (boardOpening) return;
  if (!snap.has("leaderboards")) {
    const el = $(statusId);
    el.textContent = "The leaderboard opens inside Snapchat.";
    el.classList.remove("hidden");
    return;
  }
  boardOpening = true;
  const btn = $(btnId);
  btn.classList.add("busy");
  try {
    const r = await Promise.race([
      snap.showLeaderboard(save.best),
      new Promise<snap.SubmitResult>((res) => setTimeout(() => res({ ok: false, error: "TIMEOUT" }), 12000)),
    ]);
    if (debugOn || !r.ok) boardStatus(r, statusId);
  } finally {
    boardOpening = false;
    btn.classList.remove("busy");
  }
}

// ------------------------------------------------------------------ input

let hold = false;
const pointers = new Set<number>();
const isUi = (t: EventTarget | null) => t instanceof Element && !!t.closest("button");
window.addEventListener("pointerdown", (e) => {
  unlockAudio();
  if (state !== "play" || isUi(e.target)) return;
  pointers.add(e.pointerId);
  press();
});
const up = (e: PointerEvent) => {
  pointers.delete(e.pointerId);
  if (pointers.size === 0) hold = false;
};
window.addEventListener("pointerup", up);
window.addEventListener("pointercancel", up);
window.addEventListener("contextmenu", (e) => e.preventDefault());
window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" && e.code !== "ArrowUp") return;
  e.preventDefault();
  unlockAudio();
  if (e.repeat) return;
  if (state === "play") press();
  else if (state === "home" || state === "over") void startRun();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp") hold = false;
});

function press(): void {
  hold = true;
  world.tap();
  if (!save.settings.coached) {
    save.settings.coached = true;
    $("coach").classList.add("hidden");
    void persist();
  }
}

// buttons: instant visual press on pointerdown, action on click
document.querySelectorAll("button").forEach((b) => {
  b.addEventListener("pointerdown", () => b.classList.add("pressed"));
  const off = () => b.classList.remove("pressed");
  b.addEventListener("pointerup", off);
  b.addEventListener("pointerleave", off);
  b.addEventListener("pointercancel", off);
});
const onTap = (id: string, fn: () => void) =>
  $(id).addEventListener("click", () => {
    unlockAudio();
    sfx.click();
    fn();
  });
onTap("playBtn", () => void startRun());
onTap("retryBtn", () => void startRun());
onTap("overHomeBtn", goHome);
onTap("garageBtn", openGarage);
onTap("overGarageBtn", openGarage);
onTap("garageBack", goHome);
onTap("garagePrev", () => garage.go(-1));
onTap("garageNext", () => garage.go(1));
onTap("garageAction", () => {
  const r = garage.act();
  if (!r) return;
  if (r === "bought") {
    sfx.unlock();
    garage.celebrate();
  }
  veh = vehicle(save.selected);
  world = makeWorld(true);
  void persist();
});
onTap("boardBtn", () => void openLeaderboard("boardBtn", "homeStatus"));
onTap("overBoardBtn", () => void openLeaderboard("overBoardBtn", "overStatus"));
onTap("helpBtn", () => setState("help"));
onTap("helpClose", () => setState("home"));
onTap("muteBtn", () => {
  setMuted(!isMuted());
  save.settings.muted = isMuted();
  $("muteBtn").classList.toggle("off", isMuted());
  void persist();
});
onTap("pauseBtn", () => pause());
onTap("resumeBtn", () => {
  setState("play");
  last = performance.now();
});
onTap("quitBtn", goHome);

function pause(): void {
  if (state !== "play") return;
  hold = false;
  pointers.clear();
  setState("paused");
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    pause();
    void persist(); // a Lens is closed by a swipe with no teardown: save now
    suspendAudio();
  } else {
    resumeAudio();
    last = performance.now();
  }
});
window.addEventListener("pagehide", () => void persist());

// ------------------------------------------------------------------ events -> fx, sound, pilot cam

let coinChain = 0, lastCoinT = -9;
let rollHintShown = false;

function handle(ev: Ev): void {
  const v = world.veh;
  switch (ev.t) {
    case "liftoff":
      fx.burst(world.x - v.len * 0.3, 0.1, "dust", 6, 3, "#d9dde4", 0.35, 0.5);
      break;
    case "land":
      fx.burst(world.x, 0.1, "dust", ev.hard ? 14 : 6, ev.hard ? 6 : 3, "#e1e5ec", 0.35, 0.6);
      if (ev.hard) {
        fx.burst(world.x + v.len * 0.3, 0.2, "spark", 14, 9, "#ffd23f", 0.12, 0.4, 12);
        fx.kick(0.35);
        fx.text(0, v.height + 1.2, "OOF!", "#ffb3b3");
        sfx.hardLand();
        cam.mood("shake");
      } else sfx.land();
      break;
    case "fuel":
      fx.burst(ev.x, ev.y, "glint", 12, 6, "#9dffc9", 0.35, 0.6);
      fx.add({ kind: "ring", x: ev.x, y: ev.y, size: 0.4, grow: 6, max: 0.4, col: "#9dffc9" });
      fx.text(ev.x - world.x, ev.y + 1.2, "+JET", "#9dffc9");
      restartAnim($("jetMeter"), "fill");
      sfx.fuel();
      break;
    case "coin": {
      fx.burst(ev.x, ev.y, "glint", 4, 4, "#fff3a0", 0.22, 0.35);
      const now = world.time;
      coinChain = now - lastCoinT < 0.45 ? Math.min(coinChain + 1, 10) : 0;
      lastCoinT = now;
      sfx.coin(coinChain);
      if (ev.n > 1) fx.text(ev.x, ev.y + 0.8, "+" + ev.n, "#ffe066", false, true);
      break;
    }
    case "launch":
      if (apOn) setTimeout(() => { world.tap(); world.tap(); }, 140);
      fx.burst(world.x - v.len * 0.4, 1.2, "dust", 8, 4, "#e1e5ec", 0.4, 0.5);
      sfx.near();
      if (!rollHintShown && save.stats.rolls < 3) {
        rollHintShown = true;
        fx.text(2, world.alt + v.height + 3.2, "DOUBLE-TAP TO ROLL!", "#ffffff", true);
      }
      break;
    case "roll":
      runRolls++;
      sfx.roll();
      break;
    case "style": {
      const names = ["", "BARREL ROLL!", "DOUBLE ROLL!", "TRIPLE ROLL!", "QUAD ROLL!"];
      fx.text(1, world.alt + v.height + 2.6, names[Math.min(4, ev.rolls)] || `${ev.rolls}× ROLL!`, "#ffe066", true);
      fx.text(1, world.alt + v.height + 1.2, `+${ev.bonus}  ×${ev.mult}`, "#ffffff");
      fx.burst(world.x, 0.4, "glint", 16, 7, "#ffe066", 0.3, 0.6);
      fx.add({ kind: "ring", x: world.x, y: world.alt + v.height / 2, size: 0.6, grow: 10, max: 0.45, col: "#ffe066" });
      fx.kick(0.15);
      sfx.style(ev.mult);
      popMult();
      cam.mood("bounce");
      break;
    }
    case "sloppy":
      fx.text(1, world.alt + v.height + 2, "SLOPPY LANDING", "#ffb3b3", true);
      fx.burst(world.x + v.len * 0.3, 0.2, "spark", 16, 9, "#ffd23f", 0.12, 0.4, 12);
      fx.burst(world.x, 0.1, "dust", 12, 6, "#e1e5ec", 0.35, 0.6);
      fx.kick(0.4);
      sfx.hardLand();
      popMult();
      cam.mood("shake");
      break;
    case "near":
      runNear++;
      fx.text(1, world.alt + v.height + 1.4, "CLOSE ONE!", "#bfe6ff");
      sfx.near();
      cam.mood("shake");
      cam.alert();
      break;
    case "shield":
      fx.burst(ev.x, ev.y, "spark", 22, 10, "#bfe6ff", 0.14, 0.5, 8);
      fx.kick(0.5);
      fx.text(0, world.alt + v.height + 1.4, "SHIELD!", "#bfe6ff", true);
      sfx.shield();
      cam.mood("shake");
      $("shieldChip").classList.add("hidden");
      break;
    case "empty":
      sfx.empty();
      cam.alert();
      break;
    case "crash":
      fx.burst(ev.x, ev.y, "spark", 30, 13, "#ffd23f", 0.14, 0.6, 10);
      fx.burst(world.x, world.alt + v.height / 2, "puff", 16, 5, "#9aa3b0", 0.6, 1.0);
      fx.burst(world.x, world.alt + v.height / 2, "debris", 10, 9, v.body, 0.25, 1.1, 18);
      fx.burst(world.x, world.alt + v.height / 2, "debris", 6, 8, "#2b2f38", 0.2, 1.1, 18);
      fx.add({ kind: "ring", x: ev.x, y: ev.y, size: 0.5, grow: 14, max: 0.35, col: "#ffffff" });
      fx.kick(1);
      fx.flash = 0.5;
      sfx.crash();
      cam.mood("shake");
      cam.worried(false);
      crashAt = performance.now();
      break;
  }
}

function restartAnim(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function popMult(): void {
  const el = $("multChip");
  el.textContent = "×" + world.mult;
  el.classList.toggle("hidden", world.mult <= 1);
  restartAnim(el, "pop");
}

// ------------------------------------------------------------------ HUD

let lastDist = -1;
let lastCoins = -1;
let wasLow = false;
function updateHud(force = false): void {
  const d = Math.floor(world.dist);
  if (d !== lastDist || force) {
    lastDist = d;
    $("distNum").textContent = String(d);
    const bl = $("bestLine");
    const beat = save.best > 0 && d > save.best;
    if (beat && !bestAnnounced) {
      bestAnnounced = true;
      fx.text(2, world.alt + world.veh.height + 3, "NEW BEST!", "#ffe066", true);
      fx.burst(world.x + 2, world.alt + 2, "glint", 18, 8, "#ffe066", 0.3, 0.7);
      sfx.best();
      cam.mood("bounce");
    }
    bl.textContent = beat ? "NEW BEST!" : `BEST ${save.best} m`;
    bl.classList.toggle("beat", beat);
  }
  if (world.coins !== lastCoins || force) {
    if (!force && world.coins > lastCoins) restartAnim($("coinNum").parentElement!, "pop");
    lastCoins = world.coins;
    $("coinNum").textContent = String(world.coins);
  }
  if (force) $("shieldChip").classList.toggle("hidden", world.shields <= 0);
  ($("jetFill") as HTMLElement).style.transform = `scaleX(${world.fuel.toFixed(3)})`;
  const low = world.fuel < 0.22 && !world.crashed;
  if (low !== wasLow || force) {
    wasLow = low;
    $("jetMeter").classList.toggle("low", low);
    cam.worried(low);
  }
}

// ------------------------------------------------------------------ loop

const STEP = 1 / 120;
let acc = 0;
let last = performance.now();

function frame(now: number): void {
  requestAnimationFrame(frame);
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.1) dt = 0.1;
  if (dt < 0) dt = 0;

  const live = state === "play" || state === "home" || state === "over" || state === "help";
  if (live) {
    world.hold = state === "home" || state === "help" || (apOn && state === "play") ? autopilot(world) : state === "play" && hold;
    acc += dt;
    while (acc >= STEP) {
      world.step(STEP);
      acc -= STEP;
    }
    for (const ev of world.events) if (state === "play") handle(ev);
    world.events.length = 0;
    fx.step(dt);
    view.time += dt;

    const airborne = !world.onGround && !world.crashed;
    const targetPitch = airborne ? Math.max(-0.55, Math.min(0.5, Math.atan2(world.vy, world.speed) * 0.85)) : world.groundPitch;
    view.pitch += (targetPitch - view.pitch) * Math.min(1, dt * 10);
    // ease each turn of the roll (snappy in the middle, settles at the end)
    const turns = world.roll / (Math.PI * 2);
    const k = Math.floor(turns), f = turns - k;
    view.roll = (k + f * f * (3 - 2 * f)) * Math.PI * 2;
    view.wheelRot += world.speed * dt * (world.onGround ? 1 : 0.6);
    view.jetLevel += ((world.thrusting ? 1 : 0) - view.jetLevel) * Math.min(1, dt * (world.thrusting ? 18 : 8));

    if (state === "play") {
      updateHud();
      jetSound(world.thrusting ? 1 : 0);
      engine((world.speed - BASE.v0) / (BASE.vMax - BASE.v0), !world.crashed);
      if (world.crashed && performance.now() - crashAt > 1300) gameOver();
    }
  }
  if (state !== "garage") R.draw(world, view, live ? dt : 0);
  else garage.draw(dt);
}

// ------------------------------------------------------------------ boot

let saveLoad: Promise<void> = Promise.resolve();

function debugTag(): void {
  if (!debugOn) return;
  $("buildTag").textContent = `BUILD ${BUILD} · DEBUG · ${snap.snapInfo()} · save: ${snap.storageStatus}`;
  $("buildTag").classList.remove("hidden");
}

/** Test builds outside Snapchat: a stand-in avatar so the Bitmoji spots can be judged. */
function standIn(): HTMLImageElement {
  const img = new Image();
  img.src = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#7fb8ff"/><circle cx="50" cy="44" r="24" fill="#f1c27d"/><path d="M26 40 Q50 8 74 40 Q62 26 50 28 Q38 26 26 40" fill="#4a2c1a"/><circle cx="41" cy="45" r="3" fill="#222"/><circle cx="59" cy="45" r="3" fill="#222"/><path d="M41 55 Q50 62 59 55" stroke="#222" stroke-width="3" fill="none"/><path d="M18 100 Q22 74 50 72 Q78 74 82 100Z" fill="#ffd23f"/></svg>`);
  return img;
}

async function boot(): Promise<void> {
  resize();
  debugTag();
  goHome();
  requestAnimationFrame(frame);
  const fonts = ['600 16px "Fredoka"', '700 16px "Fredoka"', '800 15px "Nunito"'].map((f) => document.fonts.load(f).catch(() => []));
  await snap.initSnap();
  saveLoad = (async () => {
    try {
      await Promise.race([loadSave(dev.fresh), new Promise((r) => setTimeout(r, 8000))]);
    } catch (e) {
      console.warn("[save] load failed", e);
    }
    if (!saveReady()) await loadSave(true); // storage never answered: play on (local mirror only)
    if (dev.coins !== undefined) save.coins = dev.coins;
    setMuted(save.settings.muted);
    debugTag();
  })();
  await Promise.all([saveLoad, loadSprites(), ...fonts]);
  if (state === "home") goHome();
  if (!dev.noface) {
    let img = await snap.loadBitmoji();
    if (!img && DEV_TOOLS && snap.isStub() && location.search.includes("standin")) img = standIn();
    cam.setAvatar(img);
  }
  (window as unknown as { __jl: unknown }).__jl = {
    ready: true,
    get world() { return world; },
    get state() { return state; },
    get save() { return save; },
    VEHICLES,
    garage,
    start: () => void startRun(),
    setHold: (h: boolean) => { hold = h; },
    press,
    autopilot: (on: boolean) => { apOn = DEV_TOOLS && on; },
    // test builds only: the Lens icon renderer (scripts/make_icon.mjs)
    icon: DEV_TOOLS ? async (cv: HTMLCanvasElement) => (await import("./icon")).drawIcon(cv) : undefined,
  };
}
void boot();
