// audio.ts — every sound is synthesized (no files): jet roar, engine hum and short effects.
// The AudioContext is created/resumed inside a user gesture (unlockAudio on the first touch).

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;
let jetGain: GainNode | null = null;
let jetFilter: BiquadFilterNode | null = null;
let rumble: OscillatorNode | null = null;
let engOsc: OscillatorNode | null = null;
let engGain: GainNode | null = null;
let muted = false;

export function unlockAudio(): void {
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.9;
      master.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

      // jet: looping noise through a band-pass, plus a low rumble
      const src = ctx.createBufferSource();
      src.buffer = noise;
      src.loop = true;
      jetFilter = ctx.createBiquadFilter();
      jetFilter.type = "bandpass";
      jetFilter.frequency.value = 700;
      jetFilter.Q.value = 0.7;
      jetGain = ctx.createGain();
      jetGain.gain.value = 0;
      src.connect(jetFilter).connect(jetGain).connect(master);
      rumble = ctx.createOscillator();
      rumble.type = "sawtooth";
      rumble.frequency.value = 62;
      const rl = ctx.createBiquadFilter();
      rl.type = "lowpass";
      rl.frequency.value = 220;
      const rg = ctx.createGain();
      rg.gain.value = 0.5;
      rumble.connect(rl).connect(rg).connect(jetGain);
      src.start();
      rumble.start();

      // engine hum
      engOsc = ctx.createOscillator();
      engOsc.type = "sawtooth";
      engOsc.frequency.value = 50;
      const ef = ctx.createBiquadFilter();
      ef.type = "lowpass";
      ef.frequency.value = 520;
      engGain = ctx.createGain();
      engGain.gain.value = 0;
      engOsc.connect(ef).connect(engGain).connect(master);
      engOsc.start();
    }
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}

export function suspendAudio(): void {
  if (ctx && ctx.state === "running") void ctx.suspend();
}

export function resumeAudio(): void {
  if (ctx && ctx.state === "suspended") void ctx.resume();
}

export function setMuted(m: boolean): void {
  muted = m;
  if (ctx && master) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.02);
}

export const isMuted = (): boolean => muted;

/** level 0..1 (0 = off). */
export function jet(level: number): void {
  if (!ctx || !jetGain || !jetFilter || !rumble) return;
  const t = ctx.currentTime;
  jetGain.gain.setTargetAtTime(level * 0.32, t, level > 0 ? 0.03 : 0.08);
  jetFilter.frequency.setTargetAtTime(500 + level * 900, t, 0.05);
  rumble.frequency.setTargetAtTime(55 + level * 25, t, 0.05);
}

/** speed01: 0..1 of top speed; on = car alive. */
export function engine(speed01: number, on: boolean): void {
  if (!ctx || !engOsc || !engGain) return;
  const t = ctx.currentTime;
  engOsc.frequency.setTargetAtTime(48 + speed01 * 70, t, 0.1);
  engGain.gain.setTargetAtTime(on ? 0.035 + speed01 * 0.03 : 0, t, 0.1);
}

function tone(freq: number, dur: number, vol: number, type: OscillatorType = "sine", at = 0, slideTo?: number): void {
  if (!ctx || !master) return;
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master);
  o.start(t);
  o.stop(t + dur + 0.02);
}

function hiss(dur: number, vol: number, type: BiquadFilterType, f0: number, f1: number, at = 0, q = 1): void {
  if (!ctx || !master || !noise) return;
  const t = ctx.currentTime + at;
  const s = ctx.createBufferSource();
  s.buffer = noise;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t);
  f.frequency.exponentialRampToValueAtTime(f1, t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vol, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  s.connect(f).connect(g).connect(master);
  s.start(t, Math.random());
  s.stop(t + dur + 0.02);
}

export const sfx = {
  coin(pitch = 0): void {
    const k = Math.pow(2, pitch / 12);
    tone(1318 * k, 0.07, 0.12, "square");
    tone(1975 * k, 0.16, 0.1, "square", 0.06);
  },
  fuel(): void {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.14, 0.13, "triangle", i * 0.055));
  },
  land(): void {
    tone(140, 0.14, 0.25, "sine", 0, 60);
    hiss(0.12, 0.12, "lowpass", 900, 200);
  },
  hardLand(): void {
    tone(110, 0.22, 0.35, "sine", 0, 40);
    hiss(0.25, 0.3, "lowpass", 1600, 200);
  },
  crash(): void {
    hiss(0.9, 0.55, "lowpass", 3000, 120);
    tone(90, 0.6, 0.5, "sine", 0, 28);
    tone(180, 0.25, 0.2, "square", 0.02, 60);
  },
  shield(): void {
    tone(880, 0.12, 0.15, "triangle", 0, 440);
    hiss(0.3, 0.2, "highpass", 2000, 6000);
  },
  near(): void {
    hiss(0.32, 0.22, "bandpass", 500, 2600, 0, 2);
  },
  roll(): void {
    hiss(0.45, 0.2, "bandpass", 300, 1800, 0, 1.5);
  },
  style(level: number): void {
    const base = 660 * Math.pow(2, Math.min(level, 8) / 12);
    tone(base, 0.1, 0.12, "triangle");
    tone(base * 1.25, 0.1, 0.12, "triangle", 0.07);
    tone(base * 1.5, 0.22, 0.12, "triangle", 0.14);
  },
  empty(): void {
    for (let i = 0; i < 3; i++) hiss(0.06, 0.2, "bandpass", 400, 300, i * 0.09, 3);
  },
  tick(): void {
    tone(1400, 0.03, 0.04, "square");
  },
  click(): void {
    tone(900, 0.05, 0.08, "triangle");
  },
  unlock(): void {
    [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 0.13, "triangle", i * 0.08));
  },
  best(): void {
    [523, 659, 784].forEach((f, i) => tone(f, 0.16, 0.12, "square", i * 0.1));
    tone(1047, 0.45, 0.13, "square", 0.3);
  },
  start(): void {
    tone(330, 0.1, 0.12, "triangle");
    tone(660, 0.18, 0.12, "triangle", 0.09);
  },
};
