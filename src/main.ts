// main.ts — game flow, input, HUD and the frame loop.
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "@fontsource/nunito/700.css";
import "@fontsource/nunito/800.css";
import "./style.css";
import { World, autopilot, BASE, type Ev } from "./sim";
import { Renderer, type View } from "./render";
import { Fx } from "./render/fx";
import { VEHICLES, vehicle, type Vehicle } from "./vehicles";
import { loadSprites } from "./sprites";
import { dev, debugOn, BUILD } from "./config";
import { unlockAudio, suspendAudio, resumeAudio, jet as jetSound, engine, sfx } from "./audio";

const $ = (id: string) => document.getElementById(id)!;
if (dev.inset) document.documentElement.style.setProperty("--dev-inset", dev.inset + "px");
if (dev.carousel) $("carouselOverlay").classList.remove("hidden");

type State = "home" | "play" | "paused" | "over";
let state: State = "home";

const fx = new Fx();
const canvas = $("game") as HTMLCanvasElement;
const R = new Renderer(canvas, fx);
let W = 0, H = 0;

const save = { best: 0, coins: 0, vehicle: "hero", runs: 0 };
let veh: Vehicle = vehicle(save.vehicle);
let world = makeWorld(true);
const view: View = { roll: 0, pitch: 0, wheelRot: 0, time: 0, jetLevel: 0 };
let crashShownAt = 0;

function makeWorld(demo: boolean): World {
  const seed = dev.seed ?? Math.floor(Math.random() * 1e9);
  const w = new World(veh, seed);
  w.ceiling = R.L ? R.ceiling() : 26;
  w.god = demo || dev.god;
  return w;
}

// ------------------------------------------------------------------ layout

function safeTop(): number {
  return $("safeProbe").getBoundingClientRect().height;
}

function resize(): void {
  W = window.innerWidth;
  H = window.innerHeight;
  R.resize(W, H, safeTop());
  world.ceiling = R.ceiling();
}
window.addEventListener("resize", resize);

// ------------------------------------------------------------------ screens

function show(id: string, on: boolean): void {
  $(id).classList.toggle("hidden", !on);
}

function setState(s: State): void {
  state = s;
  show("home", s === "home");
  show("hud", s === "play" || s === "paused");
  show("pause", s === "paused");
  show("over", s === "over");
  if (s !== "play") jetSound(0);
}

function startRun(): void {
  unlockAudio();
  sfx.start();
  veh = vehicle(save.vehicle);
  world = makeWorld(false);
  fx.clear();
  view.roll = 0;
  view.pitch = 0;
  hold = false;
  setState("play");
  lastDist = -1;
  updateHud(true);
  popMult();
  show("coach", save.runs === 0);
}

function goHome(): void {
  veh = vehicle(save.vehicle);
  world = makeWorld(true);
  fx.clear();
  setState("home");
  $("homeBestNum").textContent = String(save.best);
}

function gameOver(): void {
  const dist = Math.floor(world.dist);
  const prevBest = save.best;
  const isBest = dist > save.best;
  if (isBest) save.best = dist;
  save.coins += world.coins;
  save.runs++;
  $("overDist").textContent = String(dist);
  const bestEl = $("overBest");
  bestEl.textContent = isBest ? "NEW BEST!" : `Best ${save.best} m`;
  bestEl.classList.toggle("new", isBest);
  $("overCoins").textContent = "+" + world.coins;
  $("overTitle").textContent = isBest && prevBest > 0 ? "NEW RECORD!" : "CRASHED!";
  if (isBest) sfx.best();
  setState("over");
}

// ------------------------------------------------------------------ input

let hold = false;
const pointers = new Set<number>();
function isUi(t: EventTarget | null): boolean {
  return t instanceof Element && !!t.closest("button");
}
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
window.addEventListener("keydown", (e) => {
  if (e.code !== "Space" && e.code !== "ArrowUp") return;
  e.preventDefault();
  unlockAudio();
  if (e.repeat) return;
  if (state === "play") press();
  else if (state === "home" || state === "over") startRun();
});
window.addEventListener("keyup", (e) => {
  if (e.code === "Space" || e.code === "ArrowUp") hold = false;
});

function press(): void {
  hold = true;
  world.tap();
  if (save.runs === 0) show("coach", false);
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
    sfx.click();
    fn();
  });
onTap("playBtn", startRun);
onTap("retryBtn", startRun);
onTap("overHomeBtn", goHome);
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
    suspendAudio();
  } else {
    resumeAudio();
    last = performance.now();
  }
});

// ------------------------------------------------------------------ events -> fx + sound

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
      } else sfx.land();
      break;
    case "fuel":
      fx.burst(ev.x, ev.y, "glint", 12, 6, "#9dffc9", 0.35, 0.6);
      fx.add({ kind: "ring", x: ev.x, y: ev.y, size: 0.4, grow: 6, max: 0.4, col: "#9dffc9" });
      fx.text(ev.x - world.x, ev.y + 1.2, "+JET", "#9dffc9");
      $("jetMeter").classList.remove("fill");
      void $("jetMeter").offsetWidth;
      $("jetMeter").classList.add("fill");
      sfx.fuel();
      break;
    case "coin": {
      fx.burst(ev.x, ev.y, "glint", 4, 4, "#fff3a0", 0.22, 0.35);
      const now = world.time;
      coinChain = now - lastCoinT < 0.45 ? Math.min(coinChain + 1, 10) : 0;
      lastCoinT = now;
      sfx.coin(coinChain);
      if (ev.n > 1) fx.text(ev.x - world.x, ev.y + 0.8, "+" + ev.n, "#ffe066");
      break;
    }
    case "launch":
      fx.burst(world.x - v.len * 0.4, 1.2, "dust", 8, 4, "#e1e5ec", 0.4, 0.5);
      sfx.near();
      if (!rollHintShown && save.runs < 3) {
        rollHintShown = true;
        fx.text(2, world.alt + v.height + 3.2, "DOUBLE-TAP TO ROLL!", "#ffffff", true);
      }
      break;
    case "roll":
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
      break;
    }
    case "sloppy":
      fx.text(1, world.alt + v.height + 2, "SLOPPY LANDING", "#ffb3b3", true);
      fx.burst(world.x + v.len * 0.3, 0.2, "spark", 16, 9, "#ffd23f", 0.12, 0.4, 12);
      fx.kick(0.4);
      fx.burst(world.x, 0.1, "dust", 12, 6, "#e1e5ec", 0.35, 0.6);
      sfx.hardLand();
      popMult();
      break;
    case "near":
      fx.text(1, world.alt + v.height + 1.4, "CLOSE ONE!", "#bfe6ff");
      sfx.near();
      break;
    case "shield":
      fx.burst(ev.x, ev.y, "spark", 22, 10, "#bfe6ff", 0.14, 0.5, 8);
      fx.kick(0.5);
      fx.text(0, world.alt + v.height + 1.4, "SHIELD!", "#bfe6ff", true);
      sfx.shield();
      break;
    case "empty":
      sfx.empty();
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
      crashShownAt = performance.now();
      break;
  }
}

// ------------------------------------------------------------------ HUD

let coinChain = 0, lastCoinT = -9;
let rollHintShown = false;

function popMult(): void {
  const el = $("multChip");
  el.textContent = "×" + world.mult;
  el.classList.toggle("hidden", world.mult <= 1);
  el.classList.remove("pop");
  void el.offsetWidth;
  el.classList.add("pop");
}

let lastDist = -1;
let lastCoins = -1;
function updateHud(force = false): void {
  const d = Math.floor(world.dist);
  if (d !== lastDist || force) {
    lastDist = d;
    $("distNum").textContent = String(d);
    const bl = $("bestLine");
    const beat = save.best > 0 && d > save.best;
    bl.textContent = beat ? "NEW BEST!" : `BEST ${save.best} m`;
    bl.classList.toggle("beat", beat);
  }
  if (world.coins !== lastCoins || force) {
    if (!force && world.coins > lastCoins) {
      const chip = $("coinNum").parentElement!;
      chip.classList.remove("pop");
      void chip.offsetWidth;
      chip.classList.add("pop");
    }
    lastCoins = world.coins;
    $("coinNum").textContent = String(world.coins);
  }
  ($("jetFill") as HTMLElement).style.transform = `scaleX(${world.fuel.toFixed(3)})`;
  $("jetMeter").classList.toggle("low", world.fuel < 0.22);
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

  const live = state === "play" || state === "home" || state === "over";
  if (live) {
    world.hold = state === "home" || (dev.autopilot && state === "play") ? autopilot(world) : state === "play" && hold;
    acc += dt;
    while (acc >= STEP) {
      world.step(STEP);
      acc -= STEP;
    }
    for (const ev of world.events) if (state === "play") handle(ev);
    world.events.length = 0;
    fx.step(dt);
    view.time += dt;

    // visuals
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
      if (world.crashed && performance.now() - crashShownAt > 1300) {
        engine(0, false);
        gameOver();
      }
    }
  }
  R.draw(world, view, live ? dt : 0);
}

// ------------------------------------------------------------------ boot

async function boot(): Promise<void> {
  resize();
  if (debugOn) {
    $("buildTag").textContent = `build ${BUILD}`;
    show("buildTag", true);
  }
  await Promise.race([loadSprites(), new Promise((r) => setTimeout(r, 2500))]);
  try {
    await document.fonts.load("700 20px Fredoka");
  } catch {
    /* ignore */
  }
  goHome();
  requestAnimationFrame(frame);
  (window as unknown as { __jl: unknown }).__jl = {
    ready: true,
    get world() { return world; },
    get state() { return state; },
    save,
    VEHICLES,
    start: startRun,
    setHold: (h: boolean) => { hold = h; },
  };
}
void boot();
