"use client";
// NotesDrama's Listen mode in the browser: the device's own voices read each panel (lib/drama-voice.ts says who reads what and how),
// with a sound bed for the place, short sounds the action calls for and soft music for the mood, all made with Web Audio (no files,
// nothing to pay for). Must be started from a tap (phones only allow sound after one).
import { bedFor, cuesFor, moodOf, pickVoice, rankVoices, type Bed, type Cue, type DeviceVoice, type Spoken } from "@/lib/drama-voice";

type Ranked = ReturnType<typeof rankVoices>;
const MUSIC_LOW = 0.14, MUSIC_UNDER_VOICE = 0.07; // background music level, and while a voice speaks
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7);
// Long text is read a sentence or two at a time: some browsers stop a single long utterance part way.
export function pieces(text: string, max = 220): string[] {
  const out: string[] = [];
  let cur = "";
  for (const s of text.match(/[^.!?…]+[.!?…]+["'”’)]*\s*|[^.!?…]+$/g) ?? [text]) {
    if (cur && (cur + s).length > max) { out.push(cur.trim()); cur = ""; }
    cur += s;
    while (cur.length > max) { const cut = cur.lastIndexOf(" ", max) > 40 ? cur.lastIndexOf(" ", max) : max; out.push(cur.slice(0, cut).trim()); cur = cur.slice(cut); }
  }
  if (cur.trim()) out.push(cur.trim());
  return out.filter(Boolean);
}

export class DramaAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private bed: { name: Bed; stop: () => void } | null = null;
  private pad: { mood: string; stop: () => void } | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private ranked: Ranked = { male: [], female: [], any: [] };
  private device: SpeechSynthesisVoice[] = [];
  private run = 0; // bumped on stop, so old callbacks do nothing
  // The creator's background music: our own song file, the chosen part looped softly under the voices (lib/drama.ts DramaMusic).
  private music: { el: HTMLAudioElement; gain: GainNode | null; from: number; to: number; key: string } | null = null;
  readonly speaks = typeof window !== "undefined" && "speechSynthesis" in window;

  /** Call from the tap that turns Listen on. */
  start() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.9;
        this.master.connect(this.ctx.destination);
        const len = this.ctx.sampleRate * 2;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
    }
    void this.ctx?.resume();
    if (this.speaks) {
      const load = () => {
        this.device = window.speechSynthesis.getVoices();
        this.ranked = rankVoices(this.device.map((v) => ({ name: v.name, lang: v.lang, localService: v.localService })));
      };
      load();
      window.speechSynthesis.onvoiceschanged = load;
      // A silent word inside the tap, so phones let the next ones play.
      const u = new SpeechSynthesisUtterance(" ");
      u.volume = 0;
      window.speechSynthesis.speak(u);
    }
  }

  /** Call from the same tap as start(): phones only let a song play that a tap started. */
  setMusic(m: { src: string; from: number; to: number } | null) {
    const key = m ? `${m.src}#${m.from}-${m.to}` : "";
    if (this.music?.key === key) { this.resumeMusic(); return; }
    if (this.music) { this.music.el.pause(); this.music.el.src = ""; this.music.gain?.disconnect(); this.music = null; }
    if (!m) return;
    const el = new Audio(m.src);
    el.preload = "auto";
    el.loop = false;
    let gain: GainNode | null = null;
    if (this.ctx && this.master) {
      try { gain = this.gain(MUSIC_LOW); this.ctx.createMediaElementSource(el).connect(gain).connect(this.master); } catch { gain = null; }
    }
    if (!gain) el.volume = MUSIC_LOW; // no Web Audio: the element's own volume (ignored on iPhones, which then play it at full)
    el.addEventListener("timeupdate", () => { if (el.currentTime >= m.to - 0.15 || el.currentTime < m.from - 1) el.currentTime = m.from; });
    el.addEventListener("ended", () => { el.currentTime = m.from; void el.play().catch(() => {}); });
    el.currentTime = m.from;
    this.music = { el, gain, from: m.from, to: m.to, key };
    void el.play().catch(() => {});
  }
  private resumeMusic() { if (this.music?.el.paused) void this.music.el.play().catch(() => {}); }
  private duck(on: boolean) {
    const g = this.music?.gain;
    if (!g || !this.ctx) return;
    g.gain.setTargetAtTime(on ? MUSIC_UNDER_VOICE : MUSIC_LOW, this.ctx.currentTime, 0.4);
  }

  /** Reads one panel and plays its sounds; `onLine` gets each part's line number as it starts; `onEnd` once all is read. */
  play(parts: Spoken[], scene: { setting?: string; action?: string; sound?: string }, onLine: (line: number | null) => void, onEnd: () => void) {
    this.stopSpeech();
    this.resumeMusic();
    const run = ++this.run;
    const all = `${scene.action ?? ""} ${parts.map((p) => p.text).join(" ")}`;
    const bed = scene.sound === "none" ? null : (scene.sound as Bed | undefined) || bedFor(scene.setting ?? "", scene.action ?? "");
    this.setBed(bed);
    this.setPad(moodOf(all));
    if (!this.speaks || !parts.length) {
      cuesFor(scene.action ?? "").slice(0, 3).forEach((c, i) => this.later(() => this.cue(c), 400 + i * 1600));
      this.later(() => run === this.run && onEnd(), 4000); return;
    }
    const queue = parts.flatMap((p) => pieces(p.text).map((t, k, a) => ({ t, p, last: k === a.length - 1, first: k === 0 })));
    // Each one-off sound plays as the sentence that calls for it starts (at most 4 a panel, each once).
    const heard = new Set<Cue>();
    const cuesAt = queue.map(({ t }) => cuesFor(t).filter((c) => !heard.has(c) && heard.size < 4 && (heard.add(c), true)));
    const next = (i: number) => {
      if (run !== this.run) return;
      if (i >= queue.length) { this.duck(false); onLine(null); onEnd(); return; }
      const { t, p, last, first } = queue[i];
      if (first) onLine(p.line ?? null);
      cuesAt[i].forEach((c, k) => this.later(() => run === this.run && this.cue(c), 150 + k * 900));
      const u = new SpeechSynthesisUtterance(t);
      const { voice, pitchShift } = pickVoice(p.plan, this.ranked);
      const dv = voice && this.device.find((v) => v.name === voice.name);
      if (dv) { u.voice = dv; u.lang = dv.lang; } else u.lang = "en-NG";
      // Two men in one scene shouldn't sound the same: a small pitch step per speaker.
      const who = p.who ?? "";
      u.pitch = Math.min(2, Math.max(0, p.plan.pitch + pitchShift + (p.plan.voice === "narrator" ? 0 : ((Math.abs(hash(who + p.plan.voice)) % 5) - 2) * 0.015)));
      u.rate = p.plan.rate;
      u.volume = p.plan.volume;
      let done = false;
      const go = () => { if (done) return; done = true; this.later(() => next(i + 1), last ? p.plan.pauseAfterMs : 60); };
      u.onstart = () => this.duck(true);
      u.onend = go;
      u.onerror = go;
      // If a browser never says it finished, carry on after a generous guess.
      this.later(go, 2500 + t.length * 120);
      window.speechSynthesis.speak(u);
    };
    next(0);
  }

  private later(f: () => void, ms: number) { this.timers.push(setTimeout(f, ms)); }
  private stopSpeech() {
    this.run++;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (this.speaks) window.speechSynthesis.cancel();
  }
  /** Stops voices and all sound (leaving the page, an ad, Listen off). */
  stop() {
    this.stopSpeech();
    this.setBed(null);
    this.setPad(null);
    this.music?.el.pause();
  }
  /** Quiet for a video panel: the video has its own sound. */
  hush() { this.stop(); }

  // ── Sound ──
  private src(loop = true) {
    const s = this.ctx!.createBufferSource();
    s.buffer = this.noise;
    s.loop = loop;
    return s;
  }
  private filter(type: BiquadFilterType, f: number, q = 0.7) {
    const b = this.ctx!.createBiquadFilter();
    b.type = type; b.frequency.value = f; b.Q.value = q;
    return b;
  }
  private gain(v: number) { const g = this.ctx!.createGain(); g.gain.value = v; return g; }
  private lfo(target: AudioParam, rate: number, depth: number) {
    const o = this.ctx!.createOscillator(), g = this.gain(depth);
    o.frequency.value = rate; o.connect(g).connect(target); o.start();
    return o;
  }
  private fadeOut(g: GainNode, stops: { stop: () => void }[]) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setValueAtTime(g.gain.value, t);
    g.gain.linearRampToValueAtTime(0, t + 1.2);
    setTimeout(() => stops.forEach((s) => { try { s.stop(); } catch { /* already stopped */ } }), 1400);
  }
  private setBed(name: Bed | null) {
    if (this.bed?.name === name) return;
    this.bed?.stop();
    this.bed = null;
    if (!name || !this.ctx || !this.master) return;
    const c = this.ctx, out = this.gain(0);
    out.connect(this.master);
    const stops: { stop: () => void }[] = [];
    const noise = (type: BiquadFilterType, f: number, v: number, q?: number) => {
      const s = this.src(), g = this.gain(v);
      s.connect(this.filter(type, f, q)).connect(g).connect(out); s.start(); stops.push(s);
      return g;
    };
    let level = 1;
    if (name === "street") { noise("lowpass", 500, 0.5); noise("bandpass", 1200, 0.12, 0.6); level = 0.07; }
    if (name === "bus") {
      noise("lowpass", 180, 0.9);
      const o = c.createOscillator(); o.type = "sawtooth"; o.frequency.value = 48;
      const g = this.gain(0.12); o.connect(this.filter("lowpass", 120)).connect(g).connect(out); o.start(); stops.push(o, this.lfo(o.frequency, 0.3, 4));
      level = 0.09;
    }
    if (name === "crowd") { const g = noise("bandpass", 900, 0.6, 0.4); stops.push(this.lfo(g.gain, 0.7, 0.2)); noise("bandpass", 1800, 0.2, 0.8); level = 0.06; }
    if (name === "water") { const g = noise("lowpass", 700, 0.5); stops.push(this.lfo(g.gain, 0.12, 0.45)); level = 0.08; }
    if (name === "rain") { noise("highpass", 2500, 0.5); noise("bandpass", 6000, 0.3); level = 0.05; }
    if (name === "room") { noise("lowpass", 220, 0.6); level = 0.025; }
    if (name === "night") {
      noise("lowpass", 300, 0.3);
      const o = c.createOscillator(); o.frequency.value = 4400;
      const g = this.gain(0); o.connect(g).connect(out); o.start();
      const am = c.createOscillator(); am.type = "square"; am.frequency.value = 2.5;
      const amg = this.gain(0.04); am.connect(amg).connect(g.gain); am.start();
      stops.push(o, am);
      level = 0.05;
    }
    out.gain.linearRampToValueAtTime(level, c.currentTime + 1.5);
    if (name === "street" || name === "bus") {
      // The odd horn in Lagos traffic.
      const honk = () => { if (this.bed?.name !== name) return; this.cue("horn", 0.35); this.later(honk, 6000 + Math.random() * 9000); };
      this.later(honk, 3000 + Math.random() * 4000);
    }
    this.bed = { name, stop: () => this.fadeOut(out, stops) };
  }
  private setPad(mood: string | null) {
    if (this.pad?.mood === mood) return;
    this.pad?.stop();
    this.pad = null;
    if (!mood || !this.ctx || !this.master) return;
    const c = this.ctx, out = this.gain(0), lp = this.filter("lowpass", 900);
    lp.connect(out).connect(this.master);
    const notes = mood === "sad" ? [110, 130.8, 164.8, 220] : mood === "tense" ? [98, 103.8, 146.8] : [130.8, 164.8, 196, 261.6];
    const oscs = notes.map((f, i) => { const o = c.createOscillator(); o.type = i % 2 ? "triangle" : "sine"; o.frequency.value = f; o.detune.value = (i - 1) * 4; o.connect(lp); o.start(); return o; });
    out.gain.linearRampToValueAtTime(mood === "tense" ? 0.03 : 0.022, c.currentTime + 3);
    this.pad = { mood, stop: () => this.fadeOut(out, oscs) };
  }
  cue(c: Cue, vol = 1) {
    if (!this.ctx || !this.master) return;
    const ctx = this.ctx, t = ctx.currentTime, out = this.gain(0.0001);
    out.connect(this.master);
    const env = (peak: number, at: number, dur: number) => {
      out.gain.setValueAtTime(0.0001, t + at);
      out.gain.exponentialRampToValueAtTime(peak * vol, t + at + 0.01);
      out.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
    };
    const osc = (type: OscillatorType, f: number, at: number, dur: number, into: AudioNode = out) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t + at); o.connect(into); o.start(t + at); o.stop(t + at + dur); return o; };
    const later = (f: () => void, ms: number) => this.later(f, ms);
    const burst = (type: BiquadFilterType, f: number, at: number, dur: number) => { const s = this.src(false); s.connect(this.filter(type, f, 1)).connect(out); s.start(t + at, Math.random()); s.stop(t + at + dur); };
    if (c === "horn") { const lp = this.filter("lowpass", 1400); lp.connect(out); osc("square", 392, 0, 0.45, lp); osc("square", 494, 0, 0.45, lp); env(0.06, 0, 0.45); }
    if (c === "engine") { const lp = this.filter("lowpass", 300); lp.connect(out); const o = osc("sawtooth", 55, 0, 1.6, lp); o.frequency.linearRampToValueAtTime(110, t + 1.2); env(0.12, 0, 1.6); }
    if (c === "knock") { [0, 0.28, 0.56].forEach((at) => { burst("lowpass", 400, at, 0.08); out.gain.setValueAtTime(0.3 * vol, t + at); out.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.09); }); }
    if (c === "phone") { [0, 0.5].forEach((at) => { osc("square", 170, at, 0.35); out.gain.setValueAtTime(0.04 * vol, t + at); out.gain.setValueAtTime(0.0001, t + at + 0.35); }); }
    if (c === "camera") { burst("highpass", 3000, 0, 0.03); burst("bandpass", 1500, 0.09, 0.05); out.gain.setValueAtTime(0.25 * vol, t); out.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); }
    if (c === "applause") { for (let k = 0; k < 40; k++) burst("bandpass", 1500 + Math.random() * 1500, Math.random() * 2.5, 0.04); out.gain.setValueAtTime(0.12 * vol, t); out.gain.setValueAtTime(0.12 * vol, t + 2.2); out.gain.exponentialRampToValueAtTime(0.0001, t + 3); }
    if (c === "door") { burst("lowpass", 160, 0, 0.25); burst("bandpass", 90, 0.02, 0.3); env(0.45, 0, 0.35); }
    if (c === "bell") { osc("sine", 880, 0, 1.8); osc("sine", 1320, 0, 1.2); env(0.06, 0, 1.8); }
    if (c === "thunder") { burst("lowpass", 120, 0, 3); env(0.5, 0, 3); }
    if (c === "lightning") { burst("highpass", 2500, 0, 0.12); burst("bandpass", 900, 0.05, 0.25); out.gain.setValueAtTime(0.5 * vol, t); out.gain.exponentialRampToValueAtTime(0.0001, t + 0.4); later(() => this.cue("thunder", vol * 0.8), 700); }
    if (c === "bike") {
      // An okada going past: a buzzing two-stroke that rises and falls, louder in the middle.
      const lp = this.filter("lowpass", 900); lp.connect(out);
      const o = osc("sawtooth", 90, 0, 2.6, lp); o.frequency.linearRampToValueAtTime(150, t + 1.1); o.frequency.linearRampToValueAtTime(95, t + 2.6);
      const o2 = osc("square", 45, 0, 2.6, lp); o2.frequency.linearRampToValueAtTime(75, t + 1.1); o2.frequency.linearRampToValueAtTime(48, t + 2.6);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.09 * vol, t + 1.1); out.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
    }
    if (c === "driveoff") {
      // A car revving and pulling away: the engine climbs while it fades into the distance.
      const lp = this.filter("lowpass", 400); lp.connect(out); lp.frequency.setValueAtTime(400, t); lp.frequency.linearRampToValueAtTime(180, t + 3.2);
      const o = osc("sawtooth", 50, 0, 3.4, lp); o.frequency.linearRampToValueAtTime(130, t + 1.4); o.frequency.linearRampToValueAtTime(95, t + 1.6); o.frequency.linearRampToValueAtTime(150, t + 3.2);
      burst("lowpass", 300, 0, 0.6);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.14 * vol, t + 0.4); out.gain.exponentialRampToValueAtTime(0.0001, t + 3.4);
    }
    if (c === "park") {
      // A car rolling to a stop: the engine winds down, tyres on gravel, then the engine goes off.
      const lp = this.filter("lowpass", 260); lp.connect(out);
      const o = osc("sawtooth", 90, 0, 2.2, lp); o.frequency.linearRampToValueAtTime(42, t + 2.1);
      burst("bandpass", 700, 0.3, 1.2);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.12 * vol, t + 0.2); out.gain.setValueAtTime(0.12 * vol, t + 1.6); out.gain.exponentialRampToValueAtTime(0.0001, t + 2.3);
      later(() => this.cue("door", vol * 0.6), 2600);
    }
    if (c === "plane") {
      // A jet taking off: a roar that swells and climbs over several seconds, then fades as it goes up.
      const hp = this.filter("bandpass", 400, 0.5); hp.connect(out); hp.frequency.setValueAtTime(400, t); hp.frequency.linearRampToValueAtTime(2200, t + 5);
      const s = this.src(false); s.connect(hp); s.start(t, Math.random()); s.stop(t + 7);
      const lp = this.filter("lowpass", 600); lp.connect(out); const o = osc("sawtooth", 160, 0, 7, lp); o.frequency.linearRampToValueAtTime(420, t + 6);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.25 * vol, t + 3.5); out.gain.exponentialRampToValueAtTime(0.0001, t + 7);
    }
    if (c === "gate") {
      // A metal gate: a short creak, then the clang of iron on iron.
      const bp = this.filter("bandpass", 600, 8); bp.connect(out);
      const o = osc("sawtooth", 300, 0, 0.7, bp); o.frequency.linearRampToValueAtTime(520, t + 0.35); o.frequency.linearRampToValueAtTime(380, t + 0.7);
      [523, 1187, 1879, 2601].forEach((f) => osc("sine", f, 0.8, 1.6));
      burst("highpass", 1500, 0.8, 0.05);
      out.gain.setValueAtTime(0.0001, t); out.gain.exponentialRampToValueAtTime(0.05 * vol, t + 0.2); out.gain.setValueAtTime(0.05 * vol, t + 0.7);
      out.gain.setValueAtTime(0.18 * vol, t + 0.8); out.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
    }
    if (c === "footsteps") { [0, 0.45, 0.9, 1.35, 1.8].forEach((at) => { burst("lowpass", 350, at, 0.07); out.gain.setValueAtTime(0.2 * vol, t + at); out.gain.exponentialRampToValueAtTime(0.0001, t + at + 0.12); }); }
    setTimeout(() => out.disconnect(), 8000);
  }
}
export type { DeviceVoice };
