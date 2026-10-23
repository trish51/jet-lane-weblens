// main.ts — game flow, input, HUD, menus and the frame loop.
// fonts (latin only, to keep the Lens small)
import "@fontsource/racing-sans-one/latin-400.css";
import "@fontsource/titillium-web/latin-600.css";
import "@fontsource/titillium-web/latin-700.css";
import "@fontsource/titillium-web/latin-900.css";
import "./style.css";
import { World, autopilot, BASE, type Ev } from "./sim";
import { laneStats } from "./spawn";
import { Renderer, type View } from "./render";
import { Fx } from "./render/fx";
import { VEHICLES, vehicle, type Vehicle } from "./vehicles";
import { loadSprites } from "./sprites";
import { dev, debugOn, BUILD, DEV_TOOLS, SHIELD_TEST } from "./config";
import { unlockAudio, suspendAudio, resumeAudio, jet as jetSound, engine, sfx, setMuted, isMuted } from "./audio";
import * as snap from "./snap";
import { save, loadSave, persist, saveReady } from "./save";
import { Garage } from "./garage";
import { PilotCam } from "./pilotcam";

const $ = (id: string) => document.getElementById(id)!;
if (dev.inset) document.documentElement.style.setProperty("--dev-inset", dev.inset + "px");
if (dev.carousel) $("carouselOverlay").classList.remove("hidden");

type State = "home" | "garage" | "help" | "ready" | "play" | "paused" | "over";
let state: State = "home";

const fx = new Fx();
const canvas = $("game") as HTMLCanvasElement;
const R = new Renderer(canvas, fx);
R.font = '400 {s}px "Racing Sans One", "Titillium Web", sans-serif';
const cam = new PilotCam($("pilotCam"));
cam.attach($("overFace"));
const garage = new Garage($("garageCanvas") as HTMLCanvasElement, {
  name: $("vehName"), state: $("vehState"), blurb: $("vehBlurb"), stats: $("vehStats"), perks: $("vehPerks"),
  action: $("garageAction") as HTMLButtonElement, play: $("garagePlay") as HTMLButtonElement, dots: $("garageDots"), coins: $("garageCoins"), lock: $("garageLock"),
});

let veh: Vehicle = vehicle("hero");
let world = makeWorld(true);
const view: View = { roll: 0, pitch: 0, wheelRot: 0, time: 0, jetLevel: 0, best: 0 };
let bestAnnounced = false;
let apOn = dev.autopilot; // test builds: recordings switch it off to end a run
let crashAt = 0;
let runNear = 0;
let runRolls = 0;
let runBanked = 0;

function makeWorld(demo: boolean): World {
  const seed = dev.seed ?? Math.floor(Math.random() * 1e9);
  const w = new World(veh, seed);
  w.ceiling = R.L ? R.ceiling() : 26;
  w.god = demo || dev.god;
  w.demo = demo;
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
  home: ["home"], garage: ["garage"], help: ["home", "help"], ready: ["hud", "help"], play: ["hud"], paused: ["hud", "pause"], over: ["over"],
};
function setState(s: State): void {
  state = s;
  for (const id of ["home", "garage", "help", "hud", "pause", "over"]) $(id).classList.toggle("hidden", !SCREENS[s].includes(id));
  document.body.dataset.state = s;
  if (s !== "play") jetSound(0);
  if (s !== "play" && s !== "paused") engine(0, false);
}

/** Cheapest vehicle the player doesn't own yet. */
function nextUnlock(): Vehicle | undefined {
  return VEHICLES.filter((v) => !save.unlocked.includes(v.id)).sort((a, b) => a.price - b.price)[0];
}

function renderHome(): void {
  $("homeBestNum").textContent = String(save.best);
  $("homeBestNum").parentElement!.classList.toggle("hidden", save.best <= 0);
  $("homeCoins").textContent = String(save.coins);
  const nu = nextUnlock();
  $("garageBadge").classList.toggle("hidden", !(nu && save.coins >= nu.price));
  $("muteBtn").classList.toggle("off", isMuted());
  boardButtons();
}

/** The Leaderboard buttons stay locked until a score has reached the Snapchat leaderboard
 *  (before that, the board has nothing to show and tapping did nothing). */
function boardButtons(): void {
  for (const id of ["boardBtn", "overBoardBtn"]) {
    const b = $(id) as HTMLButtonElement;
    b.disabled = !save.boardSent;
    b.classList.toggle("locked", !save.boardSent);
  }
}

/** Sends the best distance; the first time Snapchat accepts one, the Leaderboard unlocks. */
function sendBest(statusId?: string): void {
  if (save.best <= 0) return;
  void snap.submitBest(save.best).then((r) => {
    if (statusId) boardStatus(r, statusId);
    if (r.ok && !save.boardSent) {
      save.boardSent = true;
      void persist();
      boardButtons();
    }
  });
}

/** PLAY. The first time ever, the run opens on the game screen, held still, with the how-to card
 *  over it; "Let's go!" starts it. */
function play(): void {
  unlockAudio();
  void startRun(saveReady() && !save.settings.seenHelp);
}

function openHelp(inGame: boolean): void {
  $("helpClose").querySelector("span")!.textContent = inGame ? "Let's go!" : "Got it!";
  setState(inGame ? "ready" : "help");
}

let starting = false;
async function startRun(withHelp = false): Promise<void> {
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
  runNear = runRolls = runBanked = 0;
  view.best = save.best;
  bestAnnounced = save.best === 0;
  if (withHelp) openHelp(true);
  else setState("play");
  lastDist = lastCoins = -1;
  updateHud(true);
  popMult();
  if (world.shields > 0) R.growBubble();
  cam.mood("calm");
  cam.worried(false);
  $("coach").classList.toggle("hidden", save.settings.coached);
  hideTrick(true);
  tip("");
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
  tip("");
  hideTrick(true);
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
  sendBest("overStatus");

  // the card: distance counts up, then BEST / NEW BEST lands; coins and multiplier as tiles
  countUp($("overDist"), dist, 650, (n) => String(n));
  const bestEl = $("overBest");
  bestEl.classList.remove("new", "show");
  bestEl.innerHTML = isBest ? (prevBest > 0 ? `NEW BEST! <s>was ${prevBest} m</s>` : "FIRST RUN!") : `BEST <b>${save.best}</b> m`;
  bestEl.classList.toggle("new", isBest);
  window.setTimeout(() => restartAnim(bestEl, "show"), 680);
  countUp($("overCoins"), world.coins, 600, (n) => "+" + n);
  $("overCoinTotal").textContent = `${save.coins} in the bank`;
  $("overCombo").textContent = "×" + (world.bestCombo || 1);
  $("overRolls").textContent = runBanked === 0 ? "no rolls banked" : runBanked === 1 ? "1 roll banked" : `${runBanked} rolls banked`;
  $("overTitle").textContent = isBest && prevBest > 0 ? "NEW RECORD!" : "CRASHED!";
  $("over").classList.toggle("record", isBest && prevBest > 0);
  cam.mood(isBest ? "party" : "sad", $("overFace"));
  // the next vehicle: one quiet line (the distance is what this card is about)
  const nu = nuBefore;
  const box = $("nextUnlock");
  box.classList.toggle("hidden", !nu);
  if (nu) {
    const ready = save.coins >= nu.price;
    box.classList.toggle("ready", ready);
    box.innerHTML = ready ? `The <b>${nu.name}</b> is ready to unlock in the Garage` : `Next ride: <b>${nu.name}</b> · <b>${nu.price - save.coins}</b> coins to go`;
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
  if (boardOpening || !save.boardSent) return;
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
  else if (state === "home") play();
  else if (state === "over") void startRun();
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
onTap("playBtn", play);
onTap("retryBtn", () => void startRun());
onTap("overHomeBtn", goHome);
onTap("garageBtn", openGarage);
onTap("overGarageBtn", openGarage);
onTap("garageBack", goHome);
onTap("garagePrev", () => garage.go(-1));
onTap("garageNext", () => garage.go(1));
onTap("garagePlay", () => {
  if (!save.unlocked.includes(garage.current.id) || save.selected !== garage.current.id) return;
  play();
});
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
onTap("helpBtn", () => openHelp(false));
onTap("helpClose", () => {
  if (!save.settings.seenHelp) {
    save.settings.seenHelp = true;
    void persist();
  }
  if (state === "ready") {
    setState("play");
    last = performance.now();
  } else setState("home");
});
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

// ---- one-time hints ----
// Each hint shows once, ever (remembered in the save), as a small see-through line under the HUD.
let tipTimer = 0;
function tip(text: string, ms = 2600): void {
  const el = $("tip");
  clearTimeout(tipTimer);
  if (!text) {
    el.classList.add("hidden");
    return;
  }
  el.innerHTML = text;
  el.classList.remove("hidden");
  restartAnim(el, "tip");
  tipTimer = window.setTimeout(() => el.classList.add("hidden"), ms);
}
function hint(key: string, text: string, ms?: number): void {
  if (save.settings.hints.includes(key)) return;
  save.settings.hints.push(key);
  void persist();
  tip(text, ms);
}

let trickTimer = 0;
const ROLL_NAMES = ["", "ROLL", "2× ROLL", "3× ROLL", "4× ROLL"];
function showTrick(rolls: number, mult: number, bonus: number): void {
  const el = $("trick");
  clearTimeout(trickTimer);
  el.classList.remove("hidden", "banked", "lost");
  $("trickName").textContent = ROLL_NAMES[Math.min(4, rolls)] || `${rolls}× ROLL`;
  $("trickBonus").textContent = `+${bonus} ×${mult}`;
  $("trickLand").classList.remove("steep");
  $("trickLand").textContent = "LAND FLAT";
  restartAnim(el, "show");
}
function endTrick(how: "banked" | "lost"): void {
  const el = $("trick");
  if (el.classList.contains("hidden")) return;
  $("trickLand").classList.remove("steep");
  $("trickLand").textContent = how === "banked" ? "BANKED" : "LOST";
  el.classList.add(how);
  clearTimeout(trickTimer);
  trickTimer = window.setTimeout(() => hideTrick(true), 950);
}
function hideTrick(now: boolean): void {
  clearTimeout(trickTimer);
  if (now) $("trick").classList.add("hidden");
}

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
      if (world.rollsThisAir === 0) hint("roll", "<b>Double-tap</b> in the air to barrel roll", 2200);
      break;
    case "roll":
      runRolls++;
      sfx.roll();
      showTrick(ev.rolls, ev.mult, ev.bonus);
      hint("flat", "<b>Land flat</b> to bank it. Too steep? Tap the jets", 2600);
      break;
    case "rollLost":
      endTrick("lost");
      break;
    case "style": {
      endTrick("banked");
      fx.text(1, world.alt + v.height + 2.4, `+${ev.bonus}`, "#ffe066", true);
      save.stats.cleanRolls++;
      runBanked++;
      hint("banked", `Banked! Coins now count <b>×${ev.mult}</b> until a rough landing`, 2400);
      fx.burst(world.x, 0.4, "glint", 16, 7, "#ffe066", 0.3, 0.6);
      fx.add({ kind: "ring", x: world.x, y: world.alt + v.height / 2, size: 0.6, grow: 10, max: 0.45, col: "#ffe066" });
      fx.kick(0.15);
      sfx.style(ev.mult);
      popMult();
      cam.mood("bounce");
      break;
    }
    case "sloppy":
      endTrick("lost");
      fx.text(1, world.alt + v.height + 2, "SLOPPY LANDING", "#ffb3b3", true);
      hint("steep", "Too steep! <b>Tap the jets</b> just before you land", 2600);
      fx.burst(world.x + v.len * 0.3, 0.2, "spark", 16, 9, "#ffd23f", 0.12, 0.4, 12);
      fx.burst(world.x, 0.1, "dust", 12, 6, "#e1e5ec", 0.35, 0.6);
      fx.kick(0.4);
      sfx.hardLand();
      popMult();
      cam.mood("shake");
      break;
    case "near":
      runNear++;
      fx.text(1, world.alt + v.height + 1.4, ev.bonus ? `CLOSE ONE! +${ev.bonus}` : "CLOSE ONE!", ev.bonus ? "#ffe066" : "#bfe6ff");
      sfx.near();
      cam.mood("shake");
      cam.alert();
      break;
    case "shield":
      fx.burst(ev.x, ev.y, "spark", 22, 10, "#bfe6ff", 0.14, 0.5, 8);
      // the bubble pops: it bursts outward and sprays droplets
      R.popBubble();
      if (world.shields > 0) window.setTimeout(() => R.growBubble(), 350); // the second skin takes over
      fx.burst(world.x, world.alt + v.height / 2, "glint", 26, 11, "#d8f0ff", 0.22, 0.5, 6);
      fx.add({ kind: "ring", x: world.x, y: world.alt + v.height / 2, size: v.len * 0.6, grow: 10, max: 0.3, col: "#e6f6ff" });
      fx.kick(0.5);
      fx.text(0, world.alt + v.height + 1.4, "SHIELD!", "#bfe6ff", true);
      sfx.shield();
      cam.mood("shake");
      shieldChip();
      break;
    case "shieldup":
      fx.burst(ev.x, ev.y, "glint", 16, 7, "#bfe6ff", 0.35, 0.6);
      fx.add({ kind: "ring", x: ev.x, y: ev.y, size: 0.5, grow: 9, max: 0.45, col: "#bfe6ff" });
      if (ev.n > 0) R.growBubble(); // blown up around the vehicle
      fx.text(ev.x - world.x, ev.y + 1.4, ev.n < 0 ? "+10" : ev.n > 1 ? "SHIELD ×2!" : "SHIELD!", ev.n < 0 ? "#ffe066" : "#bfe6ff", true);
      sfx.unlock();
      cam.mood("bounce");
      shieldChip();
      hint("shield", "A <b>shield</b> takes one hit for you", 2400);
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

/** Counts a number up from 0 with a little tick sound. */
function countUp(el: HTMLElement, to: number, ms: number, fmt: (n: number) => string): void {
  const t0 = performance.now();
  let lastTick = 0;
  el.textContent = fmt(0);
  const step = (now: number) => {
    const k = Math.min(1, (now - t0) / ms);
    const e = 1 - Math.pow(1 - k, 3);
    el.textContent = fmt(Math.round(to * e));
    if (to > 0 && now - lastTick > 60 && k < 1) {
      lastTick = now;
      sfx.tick();
    }
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function restartAnim(el: HTMLElement, cls: string): void {
  el.classList.remove(cls);
  void el.offsetWidth;
  el.classList.add(cls);
}

function shieldChip(): void {
  const el = $("shieldChip");
  el.classList.toggle("hidden", world.shields <= 0);
  el.querySelector("b")!.textContent = world.shields > 1 ? "SHIELD ×2" : "SHIELD";
}

function popMult(): void {
  const el = $("multChip");
  el.textContent = "×" + world.mult;
  el.classList.toggle("hidden", world.mult <= 1);
  el.parentElement!.classList.toggle("boosted", world.mult > 1);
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
    bl.innerHTML = beat ? "NEW BEST!" : save.best > 0 ? `BEST <b>${save.best}</b> m` : "FIRST RUN";
    bl.classList.toggle("beat", beat);
  }
  if (world.coins !== lastCoins || force) {
    if (!force && world.coins > lastCoins) restartAnim($("coinNum").parentElement!, "pop");
    lastCoins = world.coins;
    $("coinNum").textContent = String(world.coins);
  }
  if (force) shieldChip();
  // a roll in the air: is the landing going to be flat enough to bank it?
  if (world.rollsThisAir > 0 && !world.crashed) {
    const steep = world.vy < 0 && world.descent > BASE.cleanLand * 0.9;
    const el = $("trickLand");
    if (el.classList.contains("steep") !== steep) {
      el.classList.toggle("steep", steep);
      el.textContent = steep ? "TOO STEEP! TAP JETS" : "LAND FLAT TO BANK IT";
    }
  }
  if (!world.onGround && world.alt > 5 && world.rollsThisAir === 0 && !world.crashed) hint("roll", "<b>Double-tap</b> in the air to barrel roll", 2200);
  ($("jetFill") as HTMLElement).style.transform = `scaleX(${world.fuel.toFixed(3)})`;
  const low = world.fuel < 0.22 && !world.crashed;
  if (low !== wasLow || force) {
    wasLow = low;
    $("jetMeter").classList.toggle("low", low);
    cam.worried(low);
  }
}

// ------------------------------------------------------------------ attract mode (home screen)

/**
 * The home-screen car flies by itself: it cruises through the open sky between the title and the
 * buttons, swoops up and down, barrel-rolls every few seconds, and only now and then touches down.
 */
let nextRoll = 2.5;
function attract(w: World): boolean {
  const t = w.time;
  w.fuel = 1;
  if (nextRoll - t > 6) nextRoll = t + 2; // a fresh demo world restarts its clock
  const L = R.L;
  // the open band of sky on the home screen, in metres above the road
  const lo = Math.max(3, (L.roadY - L.H * 0.6) / L.ppm);
  const hi = Math.max(lo + 3, Math.min(w.ceiling - w.veh.height - 1, (L.roadY - L.H * 0.36) / L.ppm));
  const mid = (lo + hi) / 2, amp = (hi - lo) / 2;
  let target = mid + amp * Math.sin(t * 0.55) * 0.9 + Math.sin(t * 1.3) * amp * 0.15;
  const cycle = t % 22;
  if (cycle > 17 && cycle < 19.2) target = 0; // a quick touch-and-go on the road now and then
  if (!w.onGround && !w.rolling && w.alt > lo * 0.6 && t > nextRoll) {
    w.tap();
    w.tap();
    nextRoll = t + 2.6 + Math.random() * 2.2;
  }
  return w.alt + w.vy * 0.32 < target;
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
    if (world.demo) world.hold = attract(world);
    else world.hold = apOn && state === "play" ? autopilot(world) : state === "play" && hold;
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
  if (SHIELD_TEST && !debugOn) {
    $("buildTag").textContent = "SHIELD TEST · shields spawn often";
    $("buildTag").classList.remove("hidden");
    return;
  }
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
  const fonts = ['400 16px "Racing Sans One"', '600 16px "Titillium Web"', '700 16px "Titillium Web"', '900 16px "Titillium Web"'].map((f) => document.fonts.load(f).catch(() => []));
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
  boardButtons();
  // a best from before the leaderboard unlock existed (or that never got through): send it now
  if (!save.boardSent) sendBest();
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
    view,
    VEHICLES,
    garage,
    // test builds: a bare World for course-fairness checks (scripts/fairness.mjs)
    World: DEV_TOOLS ? World : undefined,
    vehicle: DEV_TOOLS ? vehicle : undefined,
    laneStats: DEV_TOOLS ? laneStats : undefined,
    start: () => void startRun(),
    setHold: (h: boolean) => { hold = h; },
    press,
    autopilot: (on: boolean) => { apOn = DEV_TOOLS && on; },
    // test builds only: the Lens icon renderer (scripts/make_icon.mjs)
    icon: DEV_TOOLS ? async (cv: HTMLCanvasElement) => (await import("./icon")).drawIcon(cv) : undefined,
  };
}
void boot();
