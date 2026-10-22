// pilotcam.ts — the "pilot cam": a small cockpit-camera frame showing the player's 2D Bitmoji
// (or Ace, the fallback pilot), reacting to the run: bounce on a clean landing, shake on a
// near miss or crash, worried while the JET meter is low, cheering on a new best.

/** Ace, the fallback pilot: an original character in a red flying helmet with goggles. */
export function aceSvg(): string {
  return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" class="ace">
  <path d="M14 100 Q16 78 50 74 Q84 78 86 100Z" fill="#2f6db5"/>
  <path d="M38 76 L50 90 L62 76Z" fill="#e9eef5"/>
  <rect x="44" y="66" width="12" height="12" rx="4" fill="#f2b38c"/>
  <ellipse cx="50" cy="50" rx="27" ry="28" fill="#f8c9a4"/>
  <path d="M22 50 Q20 18 50 16 Q80 18 78 50 Q78 38 70 32 Q50 24 30 32 Q22 38 22 50Z" fill="#e8262f"/>
  <path d="M22 50 Q20 62 26 66 L28 50Z M78 50 Q80 62 74 66 L72 50Z" fill="#c31b23"/>
  <circle cx="24" cy="52" r="5" fill="#9e1219"/><circle cx="76" cy="52" r="5" fill="#9e1219"/>
  <g class="goggles">
    <rect x="27" y="22" width="46" height="13" rx="6.5" fill="#3b414c"/>
    <circle cx="39" cy="28.5" r="7.5" fill="#ffd23f" stroke="#3b414c" stroke-width="2.5"/>
    <circle cx="61" cy="28.5" r="7.5" fill="#ffd23f" stroke="#3b414c" stroke-width="2.5"/>
    <circle cx="36.5" cy="26" r="2.4" fill="#fff" opacity=".8"/><circle cx="58.5" cy="26" r="2.4" fill="#fff" opacity=".8"/>
  </g>
  <g class="brows-calm"><path d="M33 42 Q39 39 44 42" stroke="#5a3a24" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M56 42 Q61 39 67 42" stroke="#5a3a24" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>
  <g class="brows-worry"><path d="M33 43 Q39 37 44 38" stroke="#5a3a24" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M56 38 Q61 37 67 43" stroke="#5a3a24" stroke-width="2.6" fill="none" stroke-linecap="round"/></g>
  <circle cx="39" cy="49" r="3.6" fill="#23262e"/><circle cx="61" cy="49" r="3.6" fill="#23262e"/>
  <circle cx="40.2" cy="47.8" r="1.2" fill="#fff"/><circle cx="62.2" cy="47.8" r="1.2" fill="#fff"/>
  <ellipse cx="31" cy="58" rx="4.5" ry="2.6" fill="#ff8f8f" opacity=".55"/><ellipse cx="69" cy="58" rx="4.5" ry="2.6" fill="#ff8f8f" opacity=".55"/>
  <path class="m-smile" d="M41 60 Q50 68 59 60" stroke="#7a3a2a" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path class="m-grin" d="M39 59 Q50 74 61 59Z" fill="#7a2a20"/>
  <path class="m-worry" d="M42 64 Q46 60 50 63 Q54 66 58 62" stroke="#7a3a2a" stroke-width="3" fill="none" stroke-linecap="round"/>
  <ellipse class="m-oh" cx="50" cy="63" rx="4.5" ry="5.5" fill="#7a2a20"/>
</svg>`;
}

export type Mood = "calm" | "bounce" | "shake" | "party" | "sad";

export class PilotCam {
  private img: HTMLImageElement | null = null;
  private faces: HTMLElement[] = [];
  private moodTimer = 0;

  constructor(private frame: HTMLElement) {
    frame.innerHTML = `
      <div class="cam-face"></div>
      <i class="cam-scan"></i>
      <i class="cam-corners"></i>
      <span class="cam-rec"><b></b>REC</span>
      <i class="cam-sweat"></i>
      <i class="cam-alert">!</i>`;
    this.faces.push(frame.querySelector(".cam-face") as HTMLElement);
    this.paint();
  }

  /** A second, bigger face (the game-over card) that follows the same avatar. */
  attach(el: HTMLElement): void {
    this.faces.push(el);
    this.paint(el);
  }

  setAvatar(img: HTMLImageElement | null): void {
    this.img = img;
    for (const f of this.faces) this.paint(f);
  }

  get hasBitmoji(): boolean {
    return !!this.img;
  }

  private paint(el = this.faces[0]): void {
    el.classList.toggle("bitmoji", !!this.img);
    if (this.img) {
      const im = this.img.cloneNode() as HTMLImageElement;
      im.alt = "Your Bitmoji";
      el.replaceChildren(im);
    } else el.innerHTML = aceSvg();
  }

  mood(m: Mood, el: HTMLElement = this.frame): void {
    el.classList.remove("bounce", "shake", "party", "sad");
    void el.offsetWidth; // restart the CSS animation
    if (m !== "calm") el.classList.add(m);
    if (el === this.frame) {
      clearTimeout(this.moodTimer);
      if (m === "bounce" || m === "shake") this.moodTimer = window.setTimeout(() => el.classList.remove(m), 750);
    }
  }

  /** Persistent states: low JET (worried, sweating) and an alert flash. */
  worried(on: boolean): void {
    this.frame.classList.toggle("worry", on);
  }

  alert(): void {
    const a = this.frame.querySelector(".cam-alert") as HTMLElement;
    a.classList.remove("show");
    void a.offsetWidth;
    a.classList.add("show");
  }
}
