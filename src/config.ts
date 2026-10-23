// config.ts — release / debug switch.
//
// DEBUG = false  -> the build players get: no build number, no error codes. The leaderboard line
//                  only appears when Snapchat confirms a score.
// DEBUG = true   -> test builds: BUILD under the home buttons, hitboxes on demand, every
//                  leaderboard and storage step (errors and Snapchat's replies) on screen.
//
// DEV TOOLS (?debug, ?god, ?autopilot, ?seed=N in the URL) only exist in test builds: the dev
// server (npm run dev) and the single-file preview (vite.preview.config.ts). The Lens build
// (npm run zip) compiles them out (__DEV_TOOLS__ = false), so with DEBUG = false nothing a player
// can do turns dev mode on.
export const DEBUG = false;
export const BUILD = 9;

// SHIELD_TEST = true  -> shield pickups show up all the time (from 60 m, about every 80 m), to try
//                        the bubble on every vehicle. A "SHIELD TEST" tag shows on the home screen.
// SHIELD_TEST = false -> the real game: never before 400 m, then rare (at least 700 m apart).
// Set it back to false before the build that goes to Snapchat.
export const SHIELD_TEST = false;

declare const __DEV_TOOLS__: boolean;
export const DEV_TOOLS = __DEV_TOOLS__;

const params = new URLSearchParams(location.search);
export const debugOn = DEBUG || (DEV_TOOLS && params.has("debug"));

/** Dev URL flags (desktop testing only; Snapchat never passes a query string). */
export const dev = {
  /** ?inset=120  simulate a top overlay of N px. */
  inset: params.get("inset"),
  /** ?carousel  draw Snapchat's Lens-carousel overlay areas on top of the game. */
  carousel: params.has("carousel"),
  /** ?fresh  ignore the saved game (start as a new player). */
  fresh: params.has("fresh"),
  /** ?noface  use the fallback pilot even when a Bitmoji is available (clean screenshots). */
  noface: params.has("noface"),
  /** ?god  (test builds) obstacles don't crash you. */
  god: DEV_TOOLS && params.has("god"),
  /** ?autopilot  (test builds) the game flies itself (recordings, soak tests). */
  autopilot: DEV_TOOLS && params.has("autopilot"),
  /** ?hitbox  (test builds) draw collision boxes. */
  hitbox: DEV_TOOLS && params.has("hitbox"),
  /** ?seed=N  (test builds) fixed course. */
  seed: DEV_TOOLS && params.has("seed") ? Number(params.get("seed")) : undefined,
  /** ?coins=N  (test builds) start with N coins. */
  coins: DEV_TOOLS && params.has("coins") ? Number(params.get("coins")) : undefined,
};
