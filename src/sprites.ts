// sprites.ts — loads the processed art from ./sprites (built by scripts/build_assets.py).
// Any vehicle without a sprite falls back to its code-drawn art (render/art.ts).
import manifest from "./generated/sprites.json";

export interface SpriteMeta {
  w: number; // px
  h: number;
  len: number; // metres the sprite spans nose to tail
}

export const SPRITE_META = (manifest as { sprites: Record<string, SpriteMeta> }).sprites;
export const IMG: Record<string, HTMLImageElement> = {};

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
    img.src = `./sprites/${name}.png`;
  });
}

export async function loadSprites(): Promise<void> {
  await Promise.all(Object.keys(SPRITE_META).map(load));
}
