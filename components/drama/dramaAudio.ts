"use client";
// NotesDrama's Listen mode in the browser: the device's own voices read each panel (lib/drama-voice.ts says who reads what and how),
// with a sound bed for the place, short sounds the action calls for and soft music for the mood, made with Web Audio (no files to
// pay for), apart from the few recordings in RECORDED. Must be started from a tap (phones only allow sound after one).
import { bedFor, cuesFor, hasMaleVoice, isDawn, moodOf, pickVoice, rankVoices, type Bed, type Cue, type DeviceVoice, type Spoken } from "@/lib/drama-voice";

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

// Cues played from a recording in public/drama/sounds rather than made with Web Audio.
export const RECORDED: Partial<Record<Cue, string>> = { rooster: "/drama/sounds/rooster.mp3" };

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
  // How fast Listen reads (the viewer's setting, lib/drama-home.ts SPEEDS): voices speak faster and the pauses between lines shorten.
  speed = 1;
  // Recorded sounds that replace a made one (Adams, 15 Dec 2026: "Replace rooster crow with this for early morning"). Loaded on the
  // first Listen tap; until a file has loaded, or if it can't, the made sound plays instead.
  private files = new Map<Cue, AudioBuffer | "loading" | "failed">();
  // The creator's background music: our own song file, the chosen part looped softly under the voices (lib/drama.ts DramaMusic).
  private music: { el: HTMLAudioElement; gain: GainNode | null; from: number; to: number; key: string } | null = null;
  readonly speaks = typeof window !== "undefined" && "speechSynthesis" in window;
  /** True while the phone still holds the sound back (no tap on this page yet). */
  get blocked(): boolean { return !!this.ctx && this.ctx.state !== "running"; }
  /** The device has voices but none known to be a man's (Chrome on Android gives one voice per language): men's lines are read lower. */
  get noMaleVoice(): boolean { return this.speaks && this.ranked.any.length > 0 && !hasMaleVoice(this.ranked); }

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
    for (const [c, url] of Object.entries(RECORDED) as [Cue, string][]) this.loadFile(c, url);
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
    // Early morning: a cock crows as the scene starts (lib/drama-voice.ts isDawn).
    const dawn = !!scene.setting?.trim() && isDawn(scene.setting, scene.action ?? "");
    if (!this.speaks || !parts.length) {
      [...(dawn ? ["rooster" as Cue] : []), ...cuesFor(scene.action ?? "")].slice(0, 3).forEach((c, i) => this.later(() => this.cue(c), 400 + i * 1600));
      this.later(() => run === this.run && onEnd(), 4000); return;
    }
    const queue = parts.flatMap((p) => pieces(p.text).map((t, k, a) => ({ t, p, last: k === a.length - 1, first: k === 0 })));
    // Each one-off sound plays as the sentence that calls for it starts (at most 4 a panel, each once).
    const heard = new Set<Cue>();
    // Narration only: a character saying "the police are coming" or "I'll fire you" isn't a sound.
    const cuesAt = queue.map(({ t, p }) => (p.plan.voice === "narrator" ? cuesFor(t) : []).filter((c) => !heard.has(c) && heard.size < 4 && (heard.add(c), true)));
    if (dawn && !heard.has("rooster")) cuesAt[0] = ["rooster" as Cue, ...cuesAt[0]].slice(0, 4);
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
      const sp = Math.min(2, Math.max(0.5, this.speed || 1));
      u.rate = Math.min(2.5, p.plan.rate * sp);
      u.volume = p.plan.volume;
      let done = false;
      const go = () => { if (done) return; done = true; this.later(() => next(i + 1), last ? Math.round(p.plan.pauseAfterMs / sp) : 60); };
      u.onstart = () => this.duck(true);
      u.onend = go;
      u.onerror = go;
      // If a browser never says it finished, carry on after a generous guess.
      this.later(go, (2500 + t.length * 120) / Math.min(1, sp));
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
    let alive = true;
    const ids: ReturnType<typeof setTimeout>[] = [];
    const noise = (type: BiquadFilterType, f: number, v: number, q?: number) => {
      const s = this.src(), g = this.gain(v);
      s.connect(this.filter(type, f, q)).connect(g).connect(out); s.start(); stops.push(s);
      return g;
    };
    const tone = (type: OscillatorType, f: number, v: number, lp?: number) => {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f;
      const g = this.gain(v); (lp ? o.connect(this.filter("lowpass", lp)) : o).connect(g).connect(out); o.start(); stops.push(o);
      return { o, g };
    };
    // Something that happens now and then while the theme plays (a horn, a bird, a beep). Its own timers, so it survives new panels.
    const every = (min: number, max: number, f: () => void, first = min) => {
      const go = () => { if (!alive || this.bed?.name !== name) return; f(); ids.push(setTimeout(go, min + Math.random() * (max - min))); };
      ids.push(setTimeout(go, first + Math.random() * 1500));
    };
    // A short sound made right here, straight into this theme's own level.
    const blip = (f: number, dur: number, v: number, type: OscillatorType = "sine", glide?: number) => {
      const t = c.currentTime, o = c.createOscillator(), g = this.gain(0.0001);
      o.type = type; o.frequency.setValueAtTime(f, t); if (glide) o.frequency.exponentialRampToValueAtTime(glide, t + dur);
      g.gain.exponentialRampToValueAtTime(v, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(out); o.start(t); o.stop(t + dur + 0.05);
    };
    const hiss = (type: BiquadFilterType, f: number, dur: number, v: number, q = 1) => {
      const t = c.currentTime, s = this.src(false), g = this.gain(0.0001);
      g.gain.exponentialRampToValueAtTime(v, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(this.filter(type, f, q)).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + dur + 0.05);
    };
    const bird = () => { const f = 2400 + Math.random() * 1800; [0, 0.12, 0.24].slice(0, 1 + Math.floor(Math.random() * 3)).forEach((d) => setTimeout(() => blip(f * (0.9 + Math.random() * 0.25), 0.09, 0.08, "sine", f * 1.3), d * 1000)); };
    const murmur = (f: number, v: number) => { const g = noise("bandpass", f, v, 0.5); stops.push(this.lfo(g.gain, 0.4 + Math.random() * 0.5, v * 0.35)); };
    const crickets = (v: number) => {
      const o = c.createOscillator(); o.frequency.value = 4400;
      const g = this.gain(0); o.connect(g).connect(out); o.start();
      const am = c.createOscillator(); am.type = "square"; am.frequency.value = 2.5;
      const amg = this.gain(v); am.connect(amg).connect(g.gain); am.start();
      stops.push(o, am);
    };
    const horns = (min: number, max: number, v = 0.35) => every(min, max, () => this.cue("horn", v * (0.6 + Math.random() * 0.6)), 2500);
    let level = 1;
    if (name === "street") { noise("lowpass", 500, 0.5); noise("bandpass", 1200, 0.12, 0.6); horns(7000, 16000); level = 0.07; }
    if (name === "bus") {
      noise("lowpass", 180, 0.9);
      const { o } = tone("sawtooth", 48, 0.12, 120); stops.push(this.lfo(o.frequency, 0.3, 4));
      horns(8000, 18000, 0.3);
      level = 0.09;
    }
    if (name === "crowd") { murmur(900, 0.6); noise("bandpass", 1800, 0.2, 0.8); level = 0.06; }
    if (name === "water") { const g = noise("lowpass", 700, 0.5); stops.push(this.lfo(g.gain, 0.12, 0.45)); level = 0.08; }
    if (name === "rain") { noise("highpass", 2500, 0.5); noise("bandpass", 6000, 0.3); level = 0.05; }
    if (name === "room") { noise("lowpass", 220, 0.6); level = 0.025; }
    if (name === "night") { noise("lowpass", 300, 0.3); crickets(0.04); level = 0.05; }
    if (name === "market") {
      // Traders calling, buyers haggling, the odd horn and a hand bell: a busier crowd than "crowd".
      murmur(800, 0.7); murmur(1500, 0.35); noise("lowpass", 400, 0.3);
      every(1800, 4500, () => { const f = 220 + Math.random() * 200; blip(f, 0.5 + Math.random() * 0.4, 0.05, "triangle", f * (Math.random() < 0.5 ? 1.35 : 0.8)); }, 1000);
      every(9000, 20000, () => [0, 0.18, 0.36].forEach((d) => setTimeout(() => blip(1850, 0.25, 0.04), d * 1000)), 5000);
      horns(9000, 20000, 0.25);
      level = 0.08;
    }
    if (name === "traffic") {
      // A Lagos go-slow: engines idling on every side and horns that don't stop.
      noise("lowpass", 160, 0.8); noise("bandpass", 900, 0.12, 0.6);
      const a = tone("sawtooth", 41, 0.1, 140), b = tone("sawtooth", 53, 0.08, 140);
      stops.push(this.lfo(a.o.frequency, 0.2, 3), this.lfo(b.o.frequency, 0.27, 3));
      horns(1800, 6000, 0.4);
      level = 0.09;
    }
    if (name === "party") {
      // An owambe: talking drum and shekere over a happy crowd.
      murmur(1000, 0.5); noise("bandpass", 1800, 0.15, 0.8);
      let step = 0;
      every(250, 250, () => {
        const k = step++ % 16;
        hiss("highpass", 5500, 0.05, k % 4 === 0 ? 0.35 : 0.15);
        if ([0, 3, 6, 8, 10, 11, 14].includes(k)) { const f = 160 + (k % 3) * 35 + Math.random() * 20; blip(f, 0.22, 0.5, "sine", f * 0.65); }
        if (k === 0 || k === 8) blip(70, 0.3, 0.6, "sine", 45);
      }, 300);
      level = 0.07;
    }
    if (name === "church") {
      // A soft organ chord with a slow swell, and the hush of a big room.
      noise("lowpass", 200, 0.4);
      [130.8, 196, 261.6, 329.6].forEach((f, i) => { const { g } = tone(i % 2 ? "triangle" : "sine", f, 0.18, 1200); stops.push(this.lfo(g.gain, 0.08 + i * 0.03, 0.06)); });
      level = 0.05;
    }
    if (name === "mosque") {
      // A quiet courtyard: a little wind, sandals on stone, birds in the eaves.
      const g = noise("lowpass", 500, 0.4); stops.push(this.lfo(g.gain, 0.1, 0.25));
      every(4000, 9000, bird, 2000);
      level = 0.05;
    }
    if (name === "hospital") {
      // Air conditioning, a far-off trolley, and a heart monitor beeping.
      noise("lowpass", 350, 0.6); tone("sine", 120, 0.03);
      every(1000, 1000, () => blip(1000, 0.09, 0.05), 800);
      level = 0.05;
    }
    if (name === "office") {
      // Air conditioning and someone typing.
      noise("lowpass", 400, 0.6);
      every(3000, 8000, () => { const n = 4 + Math.floor(Math.random() * 10); for (let k = 0; k < n; k++) setTimeout(() => hiss("highpass", 3500, 0.025, 0.25), k * (90 + Math.random() * 60)); }, 1500);
      level = 0.045;
    }
    if (name === "hall") {
      // A court or the Senate: a big room's hush, paper, a chair, a cough.
      noise("lowpass", 250, 0.5); murmur(500, 0.12);
      every(5000, 12000, () => hiss("bandpass", 3000, 0.35, 0.2, 1.5), 3000);
      every(9000, 20000, () => hiss("bandpass", 700, 0.18, 0.35, 2), 6000);
      level = 0.05;
    }
    if (name === "airport") {
      // A busy terminal, the announcement chime, a jet far off.
      murmur(700, 0.45); noise("lowpass", 300, 0.4);
      every(15000, 28000, () => [523, 659, 784].forEach((f, i) => setTimeout(() => blip(f, 0.9, 0.12), i * 450)), 3000);
      every(20000, 40000, () => { const t = c.currentTime, s = this.src(false), g = this.gain(0.0001), f = this.filter("lowpass", 400); g.gain.exponentialRampToValueAtTime(0.6, t + 3); g.gain.exponentialRampToValueAtTime(0.0001, t + 7); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + 7.2); }, 8000);
      level = 0.06;
    }
    if (name === "restaurant") {
      // Talk at the tables and the clink of cutlery and glasses.
      murmur(700, 0.5); noise("lowpass", 300, 0.25);
      every(900, 3000, () => blip(2500 + Math.random() * 2500, 0.18, 0.05), 600);
      level = 0.06;
    }
    if (name === "village") {
      // Birds, a breeze, a goat or a hen now and then.
      const g = noise("lowpass", 600, 0.4); stops.push(this.lfo(g.gain, 0.15, 0.3));
      every(1500, 5000, bird, 500);
      every(8000, 18000, () => { const f = 500 + Math.random() * 150; [0, 0.16].forEach((d) => setTimeout(() => blip(f, 0.12, 0.06, "sawtooth", f * 0.9), d * 1000)); }, 4000);
      level = 0.06;
    }
    if (name === "storm") {
      // Heavy rain, wind rising and falling, thunder rolling in.
      noise("highpass", 2000, 0.6); noise("bandpass", 5000, 0.35);
      const w = this.filter("bandpass", 500, 1.2), wg = this.gain(0.6), ws = this.src(); ws.connect(w).connect(wg).connect(out); ws.start(); stops.push(ws, this.lfo(w.frequency, 0.09, 300), this.lfo(wg.gain, 0.13, 0.35));
      every(12000, 26000, () => this.cue("thunder", 0.6), 4000);
      level = 0.07;
    }
    if (name === "generators") {
      // A Lagos night when the power is gone: generators droning in every compound, crickets under them.
      const a = tone("sawtooth", 50, 0.25, 220), b = tone("sawtooth", 61, 0.15, 200);
      stops.push(this.lfo(a.g.gain, 8, 0.05), this.lfo(b.g.gain, 6.5, 0.04));
      noise("lowpass", 250, 0.3); crickets(0.025);
      level = 0.06;
    }
    if (name === "boat") {
      // Water against the hull and an outboard engine, birds over the creek.
      const g = noise("lowpass", 700, 0.5); stops.push(this.lfo(g.gain, 0.25, 0.35));
      const { o } = tone("sawtooth", 72, 0.12, 500); stops.push(this.lfo(o.frequency, 0.5, 5));
      every(7000, 15000, bird, 3000);
      level = 0.07;
    }
    if (name === "kitchen") {
      // Oil frying in the pot and the clink of a spoon.
      const g = noise("highpass", 4000, 0.5); stops.push(this.lfo(g.gain, 7, 0.2));
      noise("lowpass", 250, 0.3);
      every(4000, 9000, () => blip(900 + Math.random() * 500, 0.35, 0.06), 2000);
      level = 0.04;
    }
    out.gain.linearRampToValueAtTime(level, c.currentTime + 1.5);
    this.bed = { name, stop: () => { alive = false; ids.forEach(clearTimeout); this.fadeOut(out, stops); } };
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
  private loadFile(c: Cue, url: string) {
    const ctx = this.ctx;
    if (!ctx || this.files.has(c)) return;
    this.files.set(c, "loading");
    fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => new Promise<AudioBuffer>((ok, no) => ctx.decodeAudioData(b, ok, no)))
      .then((buf) => this.files.set(c, buf), () => this.files.set(c, "failed"));
  }
  cue(c: Cue, vol = 1) {
    if (!this.ctx || !this.master) return;
    const file = this.files.get(c);
    if (file instanceof AudioBuffer) {
      const s = this.ctx.createBufferSource(), g = this.gain(0.8 * vol);
      s.buffer = file; s.connect(g).connect(this.master); s.start();
      s.onended = () => g.disconnect();
      return;
    }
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
    // The sounds below shape each hit on its own level, so they set the shared one open.
    const hit = (at: number, peak: number, dur: number, attack = 0.005) => {
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + at);
      g.gain.exponentialRampToValueAtTime(peak * vol, t + at + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + at + dur);
      g.connect(out); return g;
    };
    const hiss = (type: BiquadFilterType, f: number, at: number, dur: number, into: AudioNode, q = 1) => { const s = this.src(false); s.connect(this.filter(type, f, q)).connect(into); s.start(t + at, Math.random()); s.stop(t + at + dur + 0.05); return s; };
    const tone = (type: OscillatorType, f: number, at: number, dur: number, into: AudioNode) => { const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t + at); o.connect(into); o.start(t + at); o.stop(t + at + dur + 0.05); return o; };
    const open = () => out.gain.setValueAtTime(1, t);
    if (c === "siren") {
      // A police siren coming past: the wail sweeping up and down, loudest as it passes.
      open(); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.07 * vol, t + 1.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 5); g.connect(out);
      const lp = this.filter("lowpass", 2200); lp.connect(g);
      const o = tone("sawtooth", 950, 0, 5, lp); const l = ctx.createOscillator(), lg = this.gain(330); l.frequency.value = 0.9; l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + 5.1);
      o.frequency.setValueAtTime(950, t + 2.4); o.frequency.linearRampToValueAtTime(880, t + 5);
    }
    if (c === "gunshot") {
      // A crack, the boom under it and the echo off the walls.
      open(); hiss("highpass", 1200, 0, 0.05, hit(0, 0.9, 0.06, 0.001)); hiss("lowpass", 220, 0, 0.6, hit(0, 0.8, 0.6, 0.002)); hiss("bandpass", 900, 0.22, 0.4, hit(0.22, 0.18, 0.4, 0.002), 0.8);
    }
    if (c === "glass") {
      // A crash, then pieces tinkling on the floor.
      open(); hiss("highpass", 2200, 0, 0.25, hit(0, 0.6, 0.25, 0.002));
      for (let k = 0; k < 14; k++) { const at = 0.05 + Math.random() * 0.9, d = 0.06 + Math.random() * 0.25; tone("sine", 3000 + Math.random() * 4000, at, d, hit(at, 0.08 + Math.random() * 0.08, d, 0.002)); }
    }
    if (c === "generator") {
      // Two pulls of the cord, then it catches and drones.
      open(); [0, 0.55].forEach((at) => hiss("lowpass", 300, at, 0.2, hit(at, 0.4, 0.2)));
      const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t + 0.9); g.gain.exponentialRampToValueAtTime(0.14 * vol, t + 1.3); g.gain.setValueAtTime(0.14 * vol, t + 3.8); g.gain.exponentialRampToValueAtTime(0.0001, t + 5); g.connect(out);
      const lp = this.filter("lowpass", 240); lp.connect(g); tone("sawtooth", 50, 0.9, 4.2, lp); tone("sawtooth", 61, 0.9, 4.2, lp);
      const fl = ctx.createOscillator(), flg = this.gain(0.05 * vol); fl.frequency.value = 8; fl.connect(flg).connect(g.gain); fl.start(t + 0.9); fl.stop(t + 5.1);
    }
    if (c === "rain") { open(); const g = hit(0, 0.3, 6.5, 1.5); hiss("highpass", 2500, 0, 6.5, g); hiss("bandpass", 6000, 0, 6.5, g); }
    if (c === "wind") {
      open(); const bp = this.filter("bandpass", 300, 1.5); bp.frequency.setValueAtTime(300, t); bp.frequency.linearRampToValueAtTime(900, t + 1.8); bp.frequency.linearRampToValueAtTime(400, t + 4);
      bp.connect(hit(0, 0.35, 4, 1.6)); const s = this.src(false); s.connect(bp); s.start(t, Math.random()); s.stop(t + 4.1);
    }
    if (c === "fire") {
      open(); hiss("lowpass", 500, 0, 5, hit(0, 0.12, 5, 0.8));
      for (let k = 0; k < 45; k++) { const at = Math.random() * 4.6; hiss("highpass", 1800 + Math.random() * 2000, at, 0.02, hit(at, 0.15 + Math.random() * 0.25, 0.03, 0.001)); }
    }
    if (c === "crying") {
      // Breath catching in short sobs, then a long shaky breath out.
      open(); [0, 0.55, 1.05, 1.5].forEach((at, i) => { const g = hit(at, 0.12, 0.35, 0.02); hiss("bandpass", 1300, at, 0.35, g, 2); const lp = this.filter("lowpass", 900); lp.connect(hit(at, 0.05, 0.3, 0.02)); const o = tone("triangle", 360 - i * 12, at, 0.3, lp); o.frequency.exponentialRampToValueAtTime(270, t + at + 0.3); });
      hiss("bandpass", 900, 2.1, 1.4, hit(2.1, 0.1, 1.4, 0.2), 1.5);
    }
    if (c === "crowd") { open(); const g = hit(0, 0.25, 5, 1.2); hiss("bandpass", 900, 0, 5, g, 0.4); hiss("bandpass", 1800, 0, 5, g, 0.8); }
    if (c === "danfo") {
      // A rattling diesel danfo and its horn.
      open(); const g = hit(0, 0.16, 3.6, 0.3); const lp = this.filter("lowpass", 180); lp.connect(g); tone("sawtooth", 38, 0, 3.6, lp); hiss("lowpass", 150, 0, 3.6, g);
      const r = ctx.createOscillator(), rg = this.gain(0.06 * vol); r.type = "square"; r.frequency.value = 11; r.connect(rg).connect(g.gain); r.start(t); r.stop(t + 3.7);
      later(() => this.cue("horn", vol * 0.8), 600); later(() => this.cue("horn", vol * 0.8), 950);
    }
    if (c === "keke") {
      // A keke putting along: a small two-stroke engine.
      open(); const lp = this.filter("lowpass", 700); lp.connect(hit(0, 0.12, 3, 0.2));
      const o = tone("square", 28, 0, 3, lp); o.frequency.linearRampToValueAtTime(40, t + 1.8); const o2 = tone("sawtooth", 84, 0, 3, lp); o2.frequency.linearRampToValueAtTime(120, t + 1.8);
    }
    if (c === "churchbell") {
      // Three slow tolls of a big bell.
      open(); [0, 1.7, 3.4].forEach((at) => [0.5, 1, 1.19, 1.5, 2, 2.74].forEach((m, i) => tone("sine", 196 * m, at, 3, hit(at, i === 1 ? 0.12 : 0.05, 3 - i * 0.3, 0.004))));
    }
    if (c === "prayer") {
      // The call to prayer far off across the rooftops: one long, winding line, faint.
      open(); const lp = this.filter("lowpass", 1500); lp.connect(hit(0, 0.05, 7, 1.2));
      const o = tone("sawtooth", 220, 0, 7, lp); const v = ctx.createOscillator(), vg = this.gain(5); v.frequency.value = 5.5; v.connect(vg).connect(o.frequency); v.start(t); v.stop(t + 7.1);
      [[0.8, 233], [1.6, 277], [2.6, 294], [3.4, 277], [4.2, 247], [5, 233], [6, 220]].forEach(([at, f]) => o.frequency.linearRampToValueAtTime(f, t + at));
    }
    if (c === "slap") { open(); hiss("highpass", 1500, 0, 0.04, hit(0, 0.7, 0.05, 0.001)); hiss("bandpass", 600, 0, 0.08, hit(0, 0.4, 0.09, 0.001), 1.5); }
    if (c === "drums") {
      // A few bars of talking drum and shekere.
      open(); for (let k = 0; k < 16; k++) {
        const at = k * 0.25;
        hiss("highpass", 5500, at, 0.05, hit(at, k % 4 === 0 ? 0.3 : 0.13, 0.05, 0.002));
        if ([0, 3, 6, 8, 10, 11, 14].includes(k)) { const f = 160 + (k % 3) * 35; const o = tone("sine", f, at, 0.22, hit(at, 0.4, 0.22, 0.003)); o.frequency.exponentialRampToValueAtTime(f * 0.65, t + at + 0.2); }
        if (k % 8 === 0) { const o = tone("sine", 70, at, 0.3, hit(at, 0.5, 0.3, 0.003)); o.frequency.exponentialRampToValueAtTime(45, t + at + 0.3); }
      }
    }
    if (c === "rooster") {
      // A cock crowing in the early morning, a little way off: cock-a-doodle-doo, the last note long and falling.
      open(); const lp = this.filter("lowpass", 3800); const f1 = this.filter("bandpass", 1300, 4), f2 = this.filter("bandpass", 2600, 4);
      const g = ctx.createGain(); g.gain.value = 0; g.connect(out); lp.connect(f1).connect(g); lp.connect(f2).connect(g);
      const o = tone("sawtooth", 560, 0, 1.6, lp); const vib = ctx.createOscillator(), vg = this.gain(18); vib.frequency.value = 22; vib.connect(vg).connect(o.frequency); vib.start(t); vib.stop(t + 1.7);
      const seg: [number, number, number, number][] = [[0, 0.14, 560, 700], [0.18, 0.13, 700, 880], [0.35, 0.18, 880, 1080], [0.58, 0.95, 1100, 720]];
      seg.forEach(([at, d, a, b]) => { o.frequency.setValueAtTime(a, t + at); o.frequency.linearRampToValueAtTime(b, t + at + d); g.gain.setValueAtTime(0.0001, t + at); g.gain.exponentialRampToValueAtTime(0.5 * vol, t + at + 0.02); g.gain.setValueAtTime(0.5 * vol, t + at + d * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + at + d); });
      hiss("bandpass", 2000, 0.58, 0.9, hit(0.58, 0.05, 0.9, 0.05), 2);
    }
    setTimeout(() => out.disconnect(), 10000);
  }
}
export type { DeviceVoice };
