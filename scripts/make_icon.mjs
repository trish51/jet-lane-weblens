// make_icon.mjs — renders the 512x512 Lens icon (no text) from the game's own art.
//   npm run preview:single && node scripts/make_icon.mjs  -> art/icon/lens-icon-512.png (+ a circle-crop check)
import { chromium } from "playwright";
import fs from "node:fs";

fs.mkdirSync("art/icon", { recursive: true });
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 512, height: 512 } });
await p.goto("file://" + process.cwd() + "/dist-preview/index.html?fresh&noface");
await p.waitForFunction(() => window.__jl?.ready);
const png = await p.evaluate(async () => {
  const cv = document.createElement("canvas");
  await window.__jl.icon(cv);
  return cv.toDataURL("image/png");
});
fs.writeFileSync("art/icon/lens-icon-512.png", Buffer.from(png.split(",")[1], "base64"));
// how it looks cropped to a circle (Snapchat shows Lens icons round)
await p.setContent(`<body style="margin:0;background:#222"><img src="${png}" style="width:512px;height:512px;border-radius:50%"></body>`);
await p.screenshot({ path: "art/icon/lens-icon-circle-check.png" });
await b.close();
console.log("art/icon/lens-icon-512.png");
