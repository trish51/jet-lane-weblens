// sprites.ts — loads the processed art from src/generated/sprites (built by scripts/build_assets.py).
// Vite bundles the files: separate relative files in the Lens zip, inlined in the single-file preview.
// Any vehicle without a sprite falls back to its code-drawn art (render/art.ts).
import manifest from "./generated/sprites.json";

export interface SpriteMeta {
  w: number; // px
  h: number;
  len: number; // metres the sprite spans nose to tail
  nozzle?: [number, number]; // jet flame origin, fractions of the sprite (x from the tail, y from the wheels)
}

export const SPRITE_META = (manifest as { sprites: Record<string, SpriteMeta> }).sprites;
export const IMG: Record<string, HTMLImageElement> = {};
const URLS = import.meta.glob("./generated/sprites/*.png", { eager: true, query: "?url", import: "default" }) as Record<string, string>;

function load(name: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      IMG[name] = img;
      resolve();
    };
    img.onerror = () => {
      console.warn("[sprites] failed to load", name);
      resolve();
    };
    const url = URLS[`./generated/sprites/${name}.png`];
    if (!url) {
      resolve();
      return;
    }
    img.src = url;
  });
}

export async function loadSprites(): Promise<void> {
  await Promise.all(Object.keys(SPRITE_META).map(load));
}
