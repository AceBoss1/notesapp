// Sound prints (Adams, 20 Dec 2026): a short "fingerprint" of a video's sound, so NotesApp can tell when a new ClockIt-Na video uses
// audio that is already an Original sound in NotesApp Sounds, and credit the creator who posted it first (lib/original-sounds-server.ts).
//
// How it works (the Philips "robust hash" idea, kept small): the sound is turned into mono at 8,000 samples a second, cut into frames of
// 256 ms every 32 ms, and each frame's energy is measured in 25 bands between 250 Hz and 3,500 Hz. Each frame gives 24 bits: whether the
// energy difference between neighbouring bands went up or down since the frame before. A re-recorded, re-encoded or quieter copy of the
// same audio gives nearly the same bits; different audio gives bits that agree about half the time.
//
// Pure functions only (no browser, no Firestore): lib/sound-print-client.ts reads the sound on the device, the server compares prints.

export const PRINT_RATE = 8000;
export const PRINT_FRAME = 2048; // 256 ms
export const PRINT_HOP = 256; // 32 ms
export const PRINT_BANDS = 25; // 24 bits a frame
export const PRINT_LOW_HZ = 250;
export const PRINT_HIGH_HZ = 3500;
export const PRINT_MAX_SECONDS = 120; // only the first two minutes are printed
export const PRINT_MAX_FRAMES = Math.floor((PRINT_MAX_SECONDS * PRINT_RATE - PRINT_FRAME) / PRINT_HOP) + 1;
export const PRINT_MIN_FRAMES = 94; // about 3 seconds of sound
export const PRINT_FRAME_SEC = PRINT_HOP / PRINT_RATE;
// Two prints are the same audio when, lined up, at most this share of their bits differ over at least PRINT_MIN_OVERLAP frames.
export const PRINT_MATCH_BER = 0.3;
export const PRINT_MIN_OVERLAP = 94;
export const SILENT_RMS = 0.004; // quieter than this over the whole clip: nothing worth printing

export type SoundPrint = { frames: Uint32Array; reliability: Float32Array; silent: boolean };

// Mono samples at any rate → PRINT_RATE (a box filter as wide as the step, then one sample per step). Good enough below 3.5 kHz.
export function resample(pcm: Float32Array, rate: number, maxSeconds = PRINT_MAX_SECONDS): Float32Array {
  const step = rate / PRINT_RATE;
  const n = Math.min(Math.floor(pcm.length / step), Math.floor(maxSeconds * PRINT_RATE));
  const out = new Float32Array(Math.max(0, n));
  if (step <= 1) { for (let i = 0; i < n; i++) out[i] = pcm[Math.min(pcm.length - 1, Math.floor(i * step))]; return out; }
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * step), b = Math.min(pcm.length, Math.max(a + 1, Math.floor((i + 1) * step)));
    let s = 0; for (let j = a; j < b; j++) s += pcm[j];
    out[i] = s / (b - a);
  }
  return out;
}

// An in-place radix-2 FFT (re, im of length 2^k).
function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const tr = re[i]; re[i] = re[j]; re[j] = tr; const ti = im[i]; im[i] = im[j]; im[j] = ti; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k], ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci, bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br; im[i + k] = ai + bi; re[i + k + len / 2] = ar - br; im[i + k + len / 2] = ai - bi;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

// FFT bin edges of the bands (log spaced).
const BAND_EDGES: number[] = (() => {
  const edges: number[] = [];
  for (let b = 0; b <= PRINT_BANDS; b++) {
    const hz = PRINT_LOW_HZ * Math.pow(PRINT_HIGH_HZ / PRINT_LOW_HZ, b / PRINT_BANDS);
    edges.push(Math.max(1, Math.round((hz * PRINT_FRAME) / PRINT_RATE)));
  }
  return edges;
})();
const HANN: Float64Array = (() => { const w = new Float64Array(PRINT_FRAME); for (let i = 0; i < PRINT_FRAME; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (PRINT_FRAME - 1)); return w; })();

// The print of a sound: mono samples at `rate` (any), the first PRINT_MAX_SECONDS of it.
export function computePrint(pcm: Float32Array, rate: number): SoundPrint {
  const x = resample(pcm, rate);
  let sq = 0; for (let i = 0; i < x.length; i++) sq += x[i] * x[i];
  const rms = x.length ? Math.sqrt(sq / x.length) : 0;
  const count = x.length >= PRINT_FRAME ? Math.min(PRINT_MAX_FRAMES, Math.floor((x.length - PRINT_FRAME) / PRINT_HOP) + 1) : 0;
  const silent = rms < SILENT_RMS || count < PRINT_MIN_FRAMES;
  const frames = new Uint32Array(Math.max(0, count - 1));
  const reliability = new Float32Array(frames.length);
  if (silent || count < 2) return { frames: new Uint32Array(0), reliability: new Float32Array(0), silent: true };
  const re = new Float64Array(PRINT_FRAME), im = new Float64Array(PRINT_FRAME);
  let prev: Float64Array | null = null;
  for (let f = 0; f < count; f++) {
    const at = f * PRINT_HOP;
    for (let i = 0; i < PRINT_FRAME; i++) { re[i] = x[at + i] * HANN[i]; im[i] = 0; }
    fft(re, im);
    const e = new Float64Array(PRINT_BANDS);
    let total = 0;
    for (let b = 0; b < PRINT_BANDS; b++) {
      let s = 0;
      for (let k = BAND_EDGES[b]; k < Math.max(BAND_EDGES[b] + 1, BAND_EDGES[b + 1]); k++) s += re[k] * re[k] + im[k] * im[k];
      e[b] = Math.log(1e-9 + s); total += s;
    }
    if (prev) {
      let bits = 0, weakest = Infinity;
      for (let b = 0; b < PRINT_BANDS - 1; b++) {
        const d = (e[b] - e[b + 1]) - (prev[b] - prev[b + 1]);
        if (d > 0) bits |= 1 << b;
        weakest = Math.min(weakest, Math.abs(d));
      }
      frames[f - 1] = bits >>> 0;
      reliability[f - 1] = total > 1e-6 ? weakest : 0; // near-silent frames are never picked as keys
    }
    prev = e;
  }
  return { frames, reliability, silent: false };
}

// ── Storing a print: 3 bytes a frame, base64 ─────────────────────────────────────────────────────────────────────────────────────
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
export function encodePrint(frames: Uint32Array): string {
  const bytes = new Uint8Array(frames.length * 3);
  frames.forEach((v, i) => { bytes[i * 3] = (v >>> 16) & 255; bytes[i * 3 + 1] = (v >>> 8) & 255; bytes[i * 3 + 2] = v & 255; });
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
    s += B64[(n >>> 18) & 63] + B64[(n >>> 12) & 63] + B64[(n >>> 6) & 63] + B64[n & 63];
  }
  return s;
}
// null when it isn't a print we made (wrong letters, wrong length, too short or too long).
export function decodePrint(s: unknown): Uint32Array | null {
  if (typeof s !== "string" || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]*$/.test(s)) return null;
  const count = s.length / 4;
  if (count < PRINT_MIN_FRAMES || count > PRINT_MAX_FRAMES) return null;
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) {
    let n = 0;
    for (let j = 0; j < 4; j++) n = (n << 6) | B64.indexOf(s[i * 4 + j]);
    out[i] = n >>> 0;
  }
  return out;
}

// ── Looking a print up ───────────────────────────────────────────────────────────────────────────────────────────────────────────
// Keys: the frame values of the most reliable frames (their bits are least likely to flip in a copy), distinct, at most `n`. The server
// stores up to PRINT_STORE_KEYS of each Original sound's and looks a new print up with PRINT_QUERY_KEYS of its own.
export const PRINT_STORE_KEYS = 500;
export const PRINT_QUERY_KEYS = 90;
export function printKeys(frames: Uint32Array, reliability: Float32Array | null, n: number): number[] {
  const idx = Array.from(frames.keys());
  if (reliability) idx.sort((a, b) => reliability[b] - reliability[a]);
  else {
    // No reliability (a stored print): spread evenly.
    const step = Math.max(1, Math.floor(frames.length / n));
    idx.splice(0, idx.length, ...Array.from({ length: Math.ceil(frames.length / step) }, (_, i) => i * step).filter((i) => i < frames.length));
  }
  const out: number[] = []; const seen = new Set<number>();
  for (const i of idx) {
    if (reliability && reliability[i] <= 0) break;
    const v = frames[i];
    if (v === 0 || seen.has(v)) continue;
    seen.add(v); out.push(v);
    if (out.length >= n) break;
  }
  return out;
}

const popcount = (v: number) => { v = v - ((v >>> 1) & 0x55555555); v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };

// How well two prints line up at their best offset (b's frame = a's frame + offset): the share of differing bits over the overlap.
// The offsets tried are those where frames agree exactly (a few votes each), so it stays quick. null when they never overlap enough.
export function comparePrints(a: Uint32Array, b: Uint32Array): { ber: number; offset: number; overlap: number } | null {
  const at = new Map<number, number[]>();
  b.forEach((v, i) => { const l = at.get(v); if (l) { if (l.length < 8) l.push(i); } else at.set(v, [i]); });
  const votes = new Map<number, number>();
  a.forEach((v, i) => { for (const j of at.get(v) ?? []) votes.set(j - i, (votes.get(j - i) ?? 0) + 1); });
  const offsets = [...votes.entries()].sort((x, y) => y[1] - x[1]).slice(0, 5).map(([o]) => o);
  const minOverlap = Math.min(PRINT_MIN_OVERLAP, Math.floor(Math.min(a.length, b.length) * 0.8));
  let best: { ber: number; offset: number; overlap: number } | null = null;
  for (const offset of offsets) {
    const from = Math.max(0, -offset), to = Math.min(a.length, b.length - offset);
    const overlap = to - from;
    if (overlap < minOverlap) continue;
    let diff = 0;
    for (let i = from; i < to; i++) diff += popcount((a[i] ^ b[i + offset]) & 0xffffff);
    const ber = diff / (overlap * (PRINT_BANDS - 1));
    if (!best || ber < best.ber) best = { ber, offset, overlap };
  }
  return best;
}
export const isSameSound = (a: Uint32Array, b: Uint32Array): boolean => { const c = comparePrints(a, b); return !!c && c.ber <= PRINT_MATCH_BER; };
