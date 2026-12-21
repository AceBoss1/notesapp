// Made-up audio for the sound-print tests (tests/sounds/sound-print.test.ts, tests/sounds/original-sounds.emulator.ts).
// A made-up song: chords from a scale with harmonics, a drum on every beat and a little hiss, from a seed (the same every run). Real music
// has sound across the bands, so this does too.
export function rng(seed: number) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
export function tune(seed: number, seconds: number, rate: number): Float32Array {
  const r = rng(seed); const out = new Float32Array(Math.floor(seconds * rate));
  const scale = [196, 220, 247, 262, 294, 330, 349, 392, 440, 494, 523, 587, 659, 698, 784];
  let t = 0;
  while (t < out.length) {
    const len = Math.floor(rate * (0.15 + r() * 0.45));
    const notes = [0, 1, 2].map(() => scale[Math.floor(r() * scale.length)] * (r() < 0.3 ? 2 : 1));
    for (let i = 0; i < len && t + i < out.length; i++) {
      const env = Math.min(1, i / (rate * 0.01)) * Math.exp((-2.5 * i) / len);
      const x = (t + i) / rate;
      let v = 0;
      for (const f of notes) for (let k = 1; k <= 6; k++) v += (0.12 / k) * Math.sin(2 * Math.PI * f * k * x);
      out[t + i] = env * v;
    }
    t += len;
  }
  const beat = Math.floor(rate * 0.5), drum = rng(seed + 42);
  for (let b = 0; b < out.length; b += beat) for (let i = 0; i < rate * 0.12 && b + i < out.length; i++) out[b + i] += (drum() - 0.5) * 0.5 * Math.exp((-i / rate) * 30);
  const n = rng(seed + 99);
  for (let i = 0; i < out.length; i++) out[i] += (n() - 0.5) * 0.01;
  return out;
}
export const noisy = (x: Float32Array, amount: number, seed = 7) => { const r = rng(seed); return x.map((v) => v + (r() - 0.5) * amount); };
export const quieter = (x: Float32Array, g: number) => x.map((v) => v * g);
export const smooth = (x: Float32Array) => x.map((v, i) => (v + (x[i - 1] ?? v) + (x[i - 2] ?? v)) / 3); // a dull speaker
export const cut = (x: Float32Array, rate: number, fromSec: number, toSec: number) => x.slice(Math.floor(fromSec * rate), Math.floor(toSec * rate));
export const upsample = (x: Float32Array, from: number, to: number) => { const out = new Float32Array(Math.floor((x.length * to) / from)); for (let i = 0; i < out.length; i++) { const p = (i * from) / to, a = Math.floor(p), f = p - a; out[i] = (x[a] ?? 0) * (1 - f) + (x[a + 1] ?? x[a] ?? 0) * f; } return out; };

