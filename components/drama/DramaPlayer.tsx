"use client";
import Link from "@/components/IntentLink";
import { useDramaHref } from "./links";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { streamPlayer } from "@/lib/media-rules";
import { DRAMA_LANGUAGES, episodeTexts, translatedEpisode, type DramaScene, type DramaSeason, type DramaSeries } from "@/lib/drama";
import { TRANSLATE_LABEL, TRANSLATE_LANGUAGES, HTML_LANG, type TranslateLang } from "@/lib/translate";
import { translateMany } from "@/lib/translate-client";
import { LanguageSheet } from "@/components/nana/TranslateWithNana";
import { listenTime, panelScript, readSeconds, sceneThemes } from "@/lib/drama-voice";
import { soundPath } from "@/lib/songs";
import { DramaAudio } from "./dramaAudio";
import DramaReactionBar, { useDramaReactions } from "./DramaReactions";
import DramaAuthorCard from "./DramaAuthorCard";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { DEFAULT_EPISODE_PRICE_KOBO, DRAMA_AD_SECONDS, type EpisodeAccess } from "@/lib/drama-unlock";
import { loadAds, weightedOrder, type Ad } from "@/components/AdSlot";
import ClockitVideo from "@/components/clockit/ClockitVideo";
import { PREF_KEYS, SPEEDS, compact, moreLikeThis, readSpeed, settingOn, speedLabel, writeSetting, type DramaHomeCard } from "@/lib/drama-home";
import { REPORT_REASONS, REPORT_REASON_LABEL, type ReportReason } from "@/lib/moments-rules";
import { loadHome } from "./dramaData";
import { FullIcon, ModeButtons, PipIcon, useCanvasPip, useFullscreen, type ModeState } from "@/components/video/ScreenModes";
import { captionBox, wrapText } from "@/lib/screen-modes";
import { useCaptionPrefs } from "@/lib/caption-prefs-client";
import { captionLook, captionSummary, type CaptionLook } from "@/lib/caption-prefs";
import { myShownPlace } from "@/lib/promo-place";
import { CaptionSheet, captionLineStyle } from "@/components/captions/CaptionSettings";

type Part = { episodes: number[]; ads: number; priceKobo: number };
type Progress = { seen: number[]; done: number[]; last: number | null };
type Watch = { series: DramaSeries; access: EpisodeAccess[]; parts: Part[]; paidLive: boolean; mine: boolean; progress?: Progress; inList?: boolean; seasons?: DramaSeason[]; listen?: number[]; saves?: number };
const NO_PROGRESS: Progress = { seen: [], done: [], last: null };
// Sound is the default (owner, 14 Dec 2026: "Series with audio should play audio automatically on default, except listener mutes then
// it can suggest a prompt to try non audio version"). A viewer who picks the read version keeps it, in this browser, until they turn
// Listen on again.
const SOUND_PREF = "notesdrama-sound";
const readPref = () => { try { return localStorage.getItem(SOUND_PREF) === "read"; } catch { return false; } };
const writePref = (read: boolean) => { try { if (read) localStorage.setItem(SOUND_PREF, "read"); else localStorage.removeItem(SOUND_PREF); } catch { /* private mode */ } };
const naira = (k: number) => `₦${(k / 100).toLocaleString("en-NG")}`;

// Watching a series: one full-height panel per scene, swiped up like Shorts, with the lines as captions. An episode ends on its hook
// (the cliffhanger) before the next one starts. Listen mode (owner, 14 Dec 2026) reads each panel aloud with a voice per speaker and
// sounds under it, while the panel's picture slowly zooms or pans for as long as it is read, then moves on to the next panel by itself.
type Panel = { kind: "video" | "scene" | "hook"; ep: number; sc?: number };
const MOVES = ["in", "left", "right", "out"] as const;
// startEp: the episode to open on (from 0), for a shared episode link (?ep=<n>).
export default function DramaPlayer({ id, startEp = null }: { id: string; startEp?: number | null }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const rx = useDramaReactions(id, user);
  const [w, setW] = useState<Watch | null>(null);
  const [error, setError] = useState("");
  const [adFor, setAdFor] = useState<number | null>(null); // the episode an ad is playing for
  const counted = useRef(false);
  const [sheet, setSheet] = useState(false);
  // The Details sheet's tab (Episodes, Synopsis, More like this) and the ⋮ menu (Adams, 17 Dec 2026: sample looks).
  const [sheetTab, setSheetTab] = useState<DetailsTab>("episodes");
  const [moreOpen, setMoreOpen] = useState(false);
  const openSheet = (t: DetailsTab) => { setSheetTab(t); setMoreOpen(false); setSheet(true); };
  // The viewer's settings for this device (Me, or the ⋮ menu): reading speed, captions while listening, and going on to the next
  // episode at an episode's end while listening.
  const [speed, setSpeed] = useState(1);
  // Captions follow the member's caption settings (lib/caption-prefs.ts, Adams 18 Dec 2026): Show captions, and the size, style, font and
  // place of the lines. Until a member has chosen there, NotesDrama's own "captions while listening" switch on this device still counts.
  const [cap, setCap] = useCaptionPrefs();
  const [dramaCaptions, setDramaCaptions] = useState(true);
  const captions = cap.chosen ? cap.show : dramaCaptions;
  const look = captionLook(cap);
  const [capOpen, setCapOpen] = useState(false);
  const [autoplay, setAutoplay] = useState(true);
  const autoplayRef = useRef(true);
  useEffect(() => {
    const read = () => { const sp = readSpeed(); setSpeed(sp); if (audio.current) audio.current.speed = sp; setDramaCaptions(settingOn(PREF_KEYS.captions)); const ap = settingOn(PREF_KEYS.autoplay); setAutoplay(ap); autoplayRef.current = ap; };
    read();
    window.addEventListener("notesdrama-settings", read);
    return () => window.removeEventListener("notesdrama-settings", read);
  }, []);
  const [authorOpen, setAuthorOpen] = useState(false);
  const [progress, setProgress] = useState<Progress>(NO_PROGRESS);
  const scroller = useRef<HTMLDivElement>(null);
  const sent = useRef(new Set<string>());
  const [current, setCurrent] = useState(-1); // the panel in view
  // Translate with Nana (lib/translate.ts): the episode in view, in the language chosen, as the viewer reaches it (kept for every later
  // viewer in that language). The voice still reads the original lines.
  const [trLang, setTrLang] = useState<TranslateLang | null>(null);
  const [trEps, setTrEps] = useState<Record<number, string[]>>({});
  const [trBusy, setTrBusy] = useState<number | null>(null);
  const [trErr, setTrErr] = useState("");
  const [trPick, setTrPick] = useState(false);
  const trRef = useRef<TranslateLang | null>(null);
  trRef.current = trLang;
  const [listening, setListening] = useState(false);
  const [said, setSaid] = useState<{ panel: number; line: number | null } | null>(null);
  const audio = useRef<DramaAudio | null>(null);
  const [soundWait, setSoundWait] = useState(false); // sound is on by default, waiting for the viewer's first tap on this page
  const [muteAsk, setMuteAsk] = useState(false); // the viewer turned sound off: offer the read version
  const [voiceNote, setVoiceNote] = useState(false); // this device has no man's voice: said once per visit
  const noted = useRef(false);
  const autoTried = useRef(false);
  // What this viewer has watched: from the server when signed in, from this browser for a guest.
  const guestKey = `notesdrama-progress:${id}`;
  useEffect(() => {
    if (!w) return;
    if (w.progress) { setProgress(w.progress); return; }
    if (user === null) { try { const g = JSON.parse(localStorage.getItem(guestKey) || "null"); if (g && Array.isArray(g.seen)) setProgress(g); } catch { /* none kept */ } }
  }, [w, user, guestKey]);
  // An episode coming into view counts as started; its last panel (the hook) as finished. Each once per visit.
  const report = useCallback((ep: number, done: boolean) => {
    const k = `${ep}:${done}`;
    if (sent.current.has(k) || !w || w.mine) return;
    sent.current.add(k);
    setProgress((p) => {
      const next = { seen: p.seen.includes(ep) ? p.seen : [...p.seen, ep].sort((a, b) => a - b), done: !done || p.done.includes(ep) ? p.done : [...p.done, ep].sort((a, b) => a - b), last: ep };
      if (user === null) { try { localStorage.setItem(guestKey, JSON.stringify(next)); } catch { /* private mode */ } }
      return next;
    });
    jobsApi(user, "/api/drama", { action: "progress", id, episode: ep, done }).catch(() => { /* counting never breaks watching */ });
  }, [w, user, id, guestKey]);
  useEffect(() => {
    const root = scroller.current;
    if (!root || !w) return;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const el = en.target as HTMLElement;
        if (el.dataset.ep) report(Number(el.dataset.ep), false);
        if (el.dataset.end) report(Number(el.dataset.end), true);
      }
    }, { root, threshold: 0.6 });
    root.querySelectorAll("[data-ep],[data-end]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [w, report]);
  // Which panel is on screen (for Listen mode and the moving picture).
  useEffect(() => {
    const root = scroller.current;
    if (!root || !w) return;
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) if (en.isIntersecting) { const el = en.target as HTMLElement; setCurrent(el.dataset.away !== undefined ? -1 : Number(el.dataset.panel)); }
    }, { root, threshold: 0.6 });
    // data-away: the cover, the lock and the series' end. No episode is playing there, so the rail under the sound button hides.
    root.querySelectorAll("[data-panel],[data-away]").forEach((el) => io.observe(el));
    // The scroll position as well (Adams, 15 Dec 2026: the rail didn't show on a playing episode): the section nearest the top of the
    // view, read when the scroll settles, so the rail follows the episode even where the observer above never fires.
    let frame = 0;
    const settle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let best: HTMLElement | null = null;
        let gap = Infinity;
        root.querySelectorAll<HTMLElement>("[data-panel],[data-away]").forEach((el) => { const d = Math.abs(el.offsetTop - root.scrollTop); if (d < gap) { gap = d; best = el; } });
        const el = best as HTMLElement | null;
        if (el) setCurrent(el.dataset.away !== undefined ? -1 : Number(el.dataset.panel));
      });
    };
    root.addEventListener("scroll", settle, { passive: true });
    settle();
    return () => { io.disconnect(); root.removeEventListener("scroll", settle); cancelAnimationFrame(frame); };
  }, [w]);
  // Auto unlock (Adams, 15 Dec 2026: "auto unlock 🔓 toggle on and off"). Off until the viewer turns it on, kept on this device. When on,
  // reaching the locked episode opens it without asking each time: paid for from NotesApp Credit (Bonus Credits first) at the episode
  // price when paying is open, otherwise its next short ad starts by itself. Turning it on says which, with the price, once.
  const AUTO_KEY = "notesdrama-auto-unlock";
  const [autoUnlock, setAutoUnlock] = useState(false);
  const autoRef = useRef(false);
  const autoDone = useRef(new Set<string>());
  useEffect(() => { try { const on = localStorage.getItem(AUTO_KEY) === "1"; setAutoUnlock(on); autoRef.current = on; } catch {} }, []);
  const [atLock, setAtLock] = useState(false);
  useEffect(() => {
    const root = scroller.current;
    const lock = root?.querySelector("[data-locked]");
    if (!root || !lock) { setAtLock(false); return; }
    const io = new IntersectionObserver(([en]) => setAtLock(en.isIntersecting), { root, threshold: 0.6 });
    io.observe(lock);
    return () => io.disconnect();
  }, [w]);
  useEffect(() => {
    if (!autoUnlock || !atLock || !w || !user || adFor !== null) return;
    const ep = w.access.findIndex((x) => x.state !== "open");
    if (ep < 0) return;
    const a = w.access[ep];
    const part = w.parts[a.part];
    const payable = w.paidLive && !!part && part.priceKobo > 0 && (a.state === "ads" || a.state === "wait");
    const key = `${ep}:${payable ? "pay" : a.state === "ads" ? a.watched : a.state}`;
    if (autoDone.current.has(key)) return; // once per episode (and per ad) on this visit, so a refusal doesn't repeat
    autoDone.current.add(key);
    if (payable) {
      setError("");
      jobsApi<Watch>(user, "/api/drama", { action: "unlock", id, episode: ep }).then((j) => setW({ ...j })).catch((e: Error) => setError(e.message));
    } else if (a.state === "ads") setAdFor(ep);
  }, [autoUnlock, atLock, w, user, adFor, id]);
  const toggleAuto = () => {
    if (!w) return;
    const on = !autoUnlock;
    if (on) {
      const kobo = w.series.prices?.episodeKobo ?? DEFAULT_EPISODE_PRICE_KOBO;
      const ask = w.paidLive
        ? `Turn on auto unlock? When you reach a locked episode it unlocks by itself for ${naira(kobo)} from your NotesApp Credit (Bonus Credits first), without asking each time. You can turn it off here any time.`
        : "Turn on auto unlock? When you reach a locked episode, its next short ad starts by itself. You can turn it off here any time.";
      if (!window.confirm(ask)) return;
    }
    setAutoUnlock(on); autoRef.current = on;
    try { localStorage.setItem(AUTO_KEY, on ? "1" : "0"); } catch {}
  };
  const panels: Panel[] = [];
  if (w) {
    const fl = w.access.findIndex((a) => a.state !== "open");
    (fl < 0 ? w.series.episodes : w.series.episodes.slice(0, fl)).forEach((ep, i) => {
      if (ep.video) panels.push({ kind: "video", ep: i });
      else ep.scenes.forEach((_, j) => panels.push({ kind: "scene", ep: i, sc: j }));
      if (ep.hook) panels.push({ kind: "hook", ep: i });
    });
  }
  const panelKey = panels.map((p) => `${p.kind}${p.ep}.${p.sc ?? ""}`).join(",");
  const trEpNow = panels[current]?.ep ?? (panels.length ? 0 : null);
  useEffect(() => { setTrLang(null); setTrEps({}); setTrErr(""); }, [id]);
  useEffect(() => {
    if (!trLang || trEpNow === null || !w || trEps[trEpNow] || trBusy !== null) return;
    const ep = w.series.episodes[trEpNow];
    if (!ep) return;
    const want = trEpNow, lang = trLang;
    setTrBusy(want); setTrErr("");
    translateMany(episodeTexts(ep), lang)
      .then((out) => { if (trRef.current === lang) setTrEps((m) => ({ ...m, [want]: out })); })
      .catch((e: Error) => { if (trRef.current === lang) { setTrErr(e.message); setTrLang(null); } })
      .finally(() => setTrBusy(null));
  }, [trLang, trEpNow, w, trEps, trBusy]);
  const pickLang = (l: TranslateLang) => { setTrEps({}); setTrLang(l); };
  // Listen mode: read the panel in view, then scroll on to the next one, which starts it reading in turn.
  useEffect(() => {
    const a = audio.current;
    if (!a || !w) return;
    if (!listening || adFor !== null) { a.stop(); setSaid(null); return; }
    const p = panels[current];
    if (!p) { a.stop(); return; }
    const ep = w.series.episodes[p.ep];
    const sc = p.kind === "scene" ? ep.scenes[p.sc!] : null;
    if (p.kind === "video" || sc?.video) { a.hush(); return; } // a video has its own sound; swipe on when it ends
    const scene: DramaScene = sc ?? { setting: "", action: `End of episode ${p.ep + 1}. ${ep.hook}`, lines: [] };
    // The scene theme carries on from the last heading until the next one (lib/drama-voice.ts sceneThemes).
    const theme = sc ? sceneThemes(ep.scenes)[p.sc!] : null;
    const panel = current;
    a.play(panelScript(scene, w.series.characters, w.series.sayings), { ...scene, sound: theme ?? "none" },
      (line) => setSaid({ panel, line }),
      () => {
        const next = scroller.current?.querySelector(`[data-panel="${panel + 1}"]`);
        // Play the next episode off: listening stops at the end of this episode.
        if (next && !autoplayRef.current && panels[panel + 1] && panels[panel + 1].ep !== p.ep) { setListening(false); return; }
        // With the page hidden (picture-in-picture over another app or tab) the page doesn't scroll or watch what's in view, so the
        // next panel is set straight away and the scroll jumps there.
        if (next && document.hidden) { next.scrollIntoView(); setCurrent(panel + 1); }
        else if (next) next.scrollIntoView({ behavior: "smooth" });
        // Auto unlock on: carry on to the lock, which opens the next episode, and keep listening there.
        else if (autoRef.current && scroller.current?.querySelector("[data-locked]")) scroller.current.querySelector("[data-locked]")!.scrollIntoView({ behavior: "smooth" });
        else setListening(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listening, current, adFor, w, panelKey]);
  useEffect(() => () => audio.current?.stop(), []);
  // Picture-in-picture (Adams, 18 Dec 2026: "enable picture-in-picture also on ... NotesDrama"): the panel in view, its picture and the line
  // being said, drawn into a small window that stays on top of other apps and tabs while the voices carry on. Its play and pause
  // buttons turn the voices on and off. A panel that is a video shows its picture and a line saying it plays in NotesDrama.
  const shellBox = useRef<HTMLDivElement>(null);
  const full = useFullscreen(shellBox);
  const pics = useRef(new Map<string, HTMLImageElement | null>());
  const pipNow = useRef<PipFrame>({ top: "", who: "", text: "", told: true });
  const listenRef = useRef(listening); listenRef.current = listening;
  const listenFn = useRef<(on: boolean) => void>(() => undefined);
  const lookRef = useRef(captionLook(cap)); lookRef.current = captionLook(cap);
  const pip = useCanvasPip((ctx, cw, ch) => drawPipPanel(ctx, cw, ch, pipNow.current, pics.current, lookRef.current), {
    width: 360, height: 640, fps: 4,
    onOpen: () => { if (!listenRef.current) listenFn.current(true); },
    onPlay: () => listenFn.current(true), onPause: () => listenFn.current(false),
  });
  const pipOn = useRef(false); pipOn.current = pip.on;
  useEffect(() => {
    const off = () => { if (document.hidden && !pipOn.current) setListening(false); };
    document.addEventListener("visibilitychange", off);
    return () => document.removeEventListener("visibilitychange", off);
  }, []);
  // Must run inside the tap: phones only allow sound that a tap started.
  const listen = (on: boolean, from?: number) => {
    setSoundWait(false); setMuteAsk(false);
    if (on) {
      audio.current ??= new DramaAudio();
      audio.current.speed = readSpeed();
      audio.current.start();
      const m = w?.series.music;
      audio.current.setMusic(m?.src ? { src: m.src, from: m.from, to: m.to } : null);
      // One play of the song for its artist (counted once a day; only published series, only members).
      if (m && user && w?.series.status === "published") void jobsApi(user, "/api/drama", { action: "music-play", id: w.series.id }).catch(() => {});
      if (from !== undefined) scroller.current?.querySelector(`[data-panel="${from}"]`)?.scrollIntoView({ behavior: "smooth" });
      // The voices list can arrive a moment after the first tap.
      window.setTimeout(() => { if (audio.current?.noMaleVoice && !noted.current) { noted.current = true; setVoiceNote(true); window.setTimeout(() => setVoiceNote(false), 10_000); } }, 1500);
    } else audio.current?.stop();
    setListening(on);
  };
  listenFn.current = (on) => { if (on) writePref(false); listen(on); };
  // Sound starts by itself where the browser allows it: a viewer who tapped their way here (the feed, a link inside NotesApp) has
  // already touched the page, so most phones play at once. Where the phone still holds sound back (a fresh tab, a link from another
  // app, iPhones), the first tap anywhere on the drama starts it, and a "Tap to listen" button says so. A swipe alone doesn't count:
  // phones only let a tap start sound.
  const hasVoices = panels.some((p) => p.kind !== "video");
  const autoStart = () => {
    listen(true);
    setTimeout(() => { if (audio.current?.blocked) { audio.current.stop(); setListening(false); setSoundWait(true); } }, 500);
  };
  useEffect(() => {
    if (!w || autoTried.current || !hasVoices) return;
    autoTried.current = true;
    if (readPref()) return;
    const nav = navigator as Navigator & { userActivation?: { hasBeenActive: boolean } };
    if (nav.userActivation?.hasBeenActive) autoStart(); else setSoundWait(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [w, hasVoices]);
  useEffect(() => {
    if (!soundWait) return;
    const go = (e: Event) => {
      const t = e.target as Element | null;
      if (t?.closest?.("[data-listen-button],[data-listen-start],[data-sound-choice],[data-reactions],[data-comments-sheet],[data-author-button],[data-credits-author]")) return; // those buttons decide for themselves
      autoStart();
    };
    const opts = { capture: true };
    for (const ev of ["pointerup", "touchend", "keydown"]) document.addEventListener(ev, go, opts);
    return () => { for (const ev of ["pointerup", "touchend", "keydown"]) document.removeEventListener(ev, go, opts); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundWait]);
  useEffect(() => { if (!muteAsk) return; const t = setTimeout(() => setMuteAsk(false), 12000); return () => clearTimeout(t); }, [muteAsk]);
  // Turning sound off offers the read version; turning it on undoes that choice.
  const toggleSound = () => {
    if (listening) { listen(false); if (!readPref()) setMuteAsk(true); }
    else { writePref(false); listen(true); }
  };
  const goTo = (ep: number) => {
    setSheet(false); setMoreOpen(false);
    const el = scroller.current?.querySelector(`[data-ep="${ep}"]`) ?? scroller.current?.querySelector("[data-locked]");
    el?.scrollIntoView({ behavior: "smooth" });
  };
  useEffect(() => {
    if (user === undefined) return;
    jobsApi<Watch>(user, `/api/drama?id=${encodeURIComponent(id)}${counted.current ? "" : "&view=1"}`)
      .then((j) => { counted.current = true; setW(j); })
      .catch((e: Error) => setError(e.message));
  }, [id, user]);
  // A shared episode link opens on that episode (or on the lock in front of it), once, after the series has loaded.
  const opened = useRef(false);
  useEffect(() => {
    if (!w || opened.current || startEp === null || startEp < 1) return;
    opened.current = true;
    requestAnimationFrame(() => {
      const el = scroller.current?.querySelector(`[data-ep="${startEp}"]`) ?? scroller.current?.querySelector("[data-locked]");
      el?.scrollIntoView();
    });
  }, [w, startEp]);

  if (error && !w) return <Shell><p className="p-6 text-sm text-red-300">{error}</p></Shell>;
  if (!w) return <Shell><p className="p-6 text-sm text-white/60">Loading…</p></Shell>;
  const { series, access, parts, mine } = w;
  const seasons = w.seasons ?? [];
  const listenTotal = (w.listen ?? []).reduce((n, x) => n + x, 0); // every episode, locked ones too (worked out on the server)
  // What the picture-in-picture window shows now (drawn a few times a second from this).
  {
    const p = panels[current];
    const ep = p ? series.episodes[p.ep] : null;
    const sc = p?.kind === "scene" && ep ? ep.scenes[p.sc!] : null;
    const line = sc ? sc.lines[listening && said?.panel === current && said.line !== null ? said.line : 0] : undefined;
    const top = p && ep ? `NotesDrama · Ep ${p.ep + 1}${ep.title ? ` · ${ep.title}` : ""}` : `NotesDrama · ${series.title}`;
    pipNow.current = !p || !ep ? { img: series.cover, top, who: "", text: series.title, told: true }
      : p.kind === "hook" ? { img: ep.cover || series.cover, top, who: "", text: ep.hook ?? "", told: true }
      : p.kind === "video" || sc?.video ? { img: ep.cover || series.cover, top, who: "", text: "This part is a video. Watch it in NotesDrama.", told: true }
      : { img: sc?.image || ep.cover || series.cover, top, who: line && line.who && line.who !== "Narrator" ? line.who : "", text: line?.text ?? sc?.action ?? sc?.setting ?? "", told: !line?.who || line.who === "Narrator" };
  }
  const seasonNo = series.seasonOf ? series.season ?? 1 : 1;
  const nextSeason = seasons.find((x) => x.season > seasonNo);
  const speakers = new Set(series.characters.map((c) => c.name));
  const panelAt = (kind: Panel["kind"], ep: number, sc?: number) => panels.findIndex((p) => p.kind === kind && p.ep === ep && p.sc === sc);
  const active = (k: number) => (k === current ? { "data-active": "" } : {});
  const firstLocked = access.findIndex((a) => a.state !== "open");
  const shown = (firstLocked < 0 ? series.episodes : series.episodes.slice(0, firstLocked)).map((ep, i) => (trLang && trEps[i] ? translatedEpisode(ep, trEps[i]) : ep));
  const adDone = async (ep: number) => {
    setAdFor(null); setError("");
    try { setW({ ...(await jobsApi<Watch>(user, "/api/drama", { action: "ad", id, episode: ep })) }); } catch (e) { setError((e as Error).message); }
  };
  // Paying to unlock, from NotesApp Credit and Bonus Credits (Bonus Credits first). Asks first, with the price.
  // My list: keep the series to watch later; it also shows in Saved on #NotesApp and the app.
  const toggleList = async () => {
    setError("");
    const add = !w.inList;
    setW({ ...w, inList: add });
    try { await jobsApi(user, "/api/drama", { action: "mylist", id, add }); } catch (e) { setW((cur) => cur && { ...cur, inList: !add }); setError((e as Error).message); }
  };
  const pay = async (body: Record<string, unknown>, what: string, kobo: number) => {
    setError("");
    if (!window.confirm(`Unlock ${what} for ${naira(kobo)} from your NotesApp Credit? Bonus Credits are used first.`)) return;
    try { setW({ ...(await jobsApi<Watch>(user, "/api/drama", { action: "unlock", id, ...body })) }); } catch (e) { setError((e as Error).message); }
  };
  return (
    <Shell box={shellBox}>
      <div ref={scroller} className="h-[100dvh] snap-y snap-mandatory overflow-y-auto">
        <section data-away="cover" className="relative flex h-full snap-start flex-col justify-end gap-4 overflow-hidden p-6">
          {/* The poster shown whole (it may carry its own title), over a blurred copy of itself; the details sit under it. */}
          {series.cover && <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={series.cover} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl" />
            <div className="relative flex min-h-0 flex-1 items-center justify-center pt-8">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={series.cover} alt={`${series.title} poster`} className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl" />
            </div>
          </>}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black via-black/80 to-transparent" />
          <div className="relative">
            <p className="text-xs uppercase tracking-widest text-[#d8b45a]">NotesDrama · {series.genre} · {DRAMA_LANGUAGES[series.language]}</p>
            <h1 className="mt-2 text-2xl font-bold text-white">{series.title}</h1>
            {seasons.length > 1 && (
              <nav className="mt-3 flex flex-wrap gap-2" aria-label="Seasons">
                {seasons.map((x) => x.id === series.id
                  ? <span key={x.id} aria-current="page" className="rounded-full bg-[#d8b45a] px-3 py-1 text-xs font-semibold text-black">Season {x.season}{x.listenSec ? ` · ${listenTime(x.listenSec)}` : ""}</span>
                  : <Link key={x.id} href={href(`/drama/${x.id}`)} className="rounded-full border border-white/30 px-3 py-1 text-xs text-white">Season {x.season}{x.listenSec ? ` · ${listenTime(x.listenSec)}` : ""}{x.status === "draft" ? " · draft" : ""}</Link>)}
              </nav>
            )}
            <p className="mt-2 text-white/80">{series.logline}</p>
            <p className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-white/50">by <button type="button" onClick={() => setAuthorOpen(true)} data-author-button aria-label={`About ${series.ownerName}, the writer`}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 py-0.5 pl-1 pr-2.5 font-semibold text-white hover:bg-white/20">
              <span aria-hidden className="grid h-5 w-5 place-items-center rounded-full bg-[#d8b45a] text-[11px] font-bold text-black">{(series.ownerName || "?").trim().charAt(0).toUpperCase()}</span>
              {series.ownerName}<span aria-hidden className="text-white/60">›</span></button> · {series.episodes.length} episodes{listenTotal > 0 ? ` · ${listenTime(listenTotal)} to listen` : ""}{series.status === "draft" ? " · draft (only you can see it)" : ""}</p>
            {parts.length > 1 && (
              <div className="mt-4 flex gap-1" aria-label="Parts">
                {parts.map((p, n) => {
                  const open = p.episodes.every((e) => access[e]?.state === "open");
                  return (
                    <div key={n} title={n === 0 ? "Part 1: free" : `Part ${n + 1}: ${p.ads} ad${p.ads === 1 ? "" : "s"} an episode, or ${naira(p.priceKobo)}`}
                      className={`h-1.5 flex-1 rounded-full ${open ? "bg-[#d8b45a]" : "bg-white/20"}`} />
                  );
                })}
              </div>
            )}
            {parts.length > 1 && <p className="mt-2 text-xs text-white/50">Part 1 is free. Then a few short ads unlock each episode, or unlock straight away.</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => openSheet("episodes")} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black" data-episodes-button>☰ Episodes · {series.episodes.length}</button>
              <button type="button" onClick={() => openSheet("synopsis")} className="rounded-full border border-white/30 px-4 py-1.5 text-sm text-white" data-details-button>Details</button>
              {progress.last !== null && progress.last + 1 < series.episodes.length && <button type="button" onClick={() => goTo(progress.done.includes(progress.last!) ? progress.last! + 1 : progress.last!)} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">▶ Continue episode {(progress.done.includes(progress.last) ? progress.last + 1 : progress.last) + 1}</button>}
              {user && series.status === "published" && (
                <button type="button" onClick={toggleList} aria-pressed={!!w.inList} data-mylist-button
                  className={`rounded-full px-4 py-1.5 text-sm font-semibold ${w.inList ? "border border-[#d8b45a]/70 bg-[#d8b45a]/15 text-[#e8cf8a]" : "border border-white/30 text-white"}`}>
                  {w.inList ? "✓ In My list" : "＋ My list"}
                </button>
              )}
              {user === null && <Link href={`/login?next=${encodeURIComponent(`/drama/${series.id}`)}`} className="rounded-full border border-white/30 px-4 py-1.5 text-sm text-white">＋ My list</Link>}
              {mine && <Link href={href(`/drama/studio/${series.id}`)} className="rounded-full border border-white/30 px-4 py-1.5 text-sm text-white">Edit in studio</Link>}
              {mine && <Link href={href(`/drama/studio/${series.id}/analytics`)} className="rounded-full border border-[#d8b45a]/60 px-4 py-1.5 text-sm text-[#e8cf8a]">Analytics</Link>}
            </div>
            {series.status === "published" && <DramaReactionBar rx={rx} seriesId={series.id} ep={0} title={series.title} className="mt-4" />}
            {error && adFor === null && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
            {panels.length > 0 && <button type="button" onClick={() => { writePref(false); listen(true, 0); }} data-listen-start className="mt-4 rounded-full border border-[#d8b45a]/60 px-4 py-1.5 text-sm font-semibold text-[#e8cf8a]">🔊 Watch with voices</button>}
            {panels.length > 0 && series.music?.title && <p className="mt-2 text-[11px] text-white/50">Music: <Link href={soundPath(series.music.song)} className="underline">{series.music.title}</Link>{series.music.artist ? ` · ${series.music.artist}` : ""}</p>}
            <p className="mt-6 animate-pulse text-sm text-white/60">Swipe up to watch ↑</p>
          </div>
        </section>
        {shown.map((ep, i) => [
          ep.video ? (
            <section key={`${i}-video`} data-ep={i} data-panel={panelAt("video", i)} {...(ep.hook ? {} : { "data-end": i })} className="relative h-full snap-start bg-black">
              <iframe src={`${streamPlayer(ep.video)}?preload=true&loop=false`} title={`Episode ${i + 1}${ep.title ? `: ${ep.title}` : ""}`}
                allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
              <p className="absolute left-4 top-4 z-[1] rounded-full bg-black/50 px-3 py-1 text-xs text-white/80">Ep {i + 1}{ep.title ? ` · ${ep.title}` : ""}</p>
            </section>
          ) : null,
          ...(ep.video ? [] : ep.scenes).map((sc, j) => {
            const k = panelAt("scene", i, j);
            const secs = Math.round(readSeconds(panelScript(sc, series.characters, series.sayings)));
            const move = `kb kb-${MOVES[(i * 7 + j) % MOVES.length]}`;
            return (
            <section key={`${i}-${j}`} data-panel={k} {...active(k)} {...(j === 0 ? { "data-ep": i } : {})} {...(!ep.hook && j === ep.scenes.length - 1 ? { "data-end": i } : {})} className={`relative flex h-full snap-start flex-col overflow-hidden ${look.place === "top" ? "justify-start pt-12" : look.place === "middle" ? "justify-center" : "justify-end"}`}>
              {/* The picture moves slowly (zoom in or out, pan left or right) for as long as the panel takes to read. */}
              {sc.video
                ? <iframe src={`${streamPlayer(sc.video)}?preload=true&loop=false`} title={sc.setting || `Episode ${i + 1}, scene ${j + 1}`}
                    allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="absolute inset-0 h-full w-full border-0" />
                : <div className="kb-fade absolute inset-0 overflow-hidden">
                    {sc.image
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={sc.image} alt={sc.setting} className={`absolute inset-0 h-full w-full object-cover ${move}`} style={{ "--kb": `${secs}s` } as React.CSSProperties} />
                      // No picture of its own: the episode's cover, else the house red.
                      : ep.cover
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={ep.cover} alt="" data-episode-cover className={`absolute inset-0 h-full w-full object-cover ${move}`} style={{ "--kb": `${secs}s` } as React.CSSProperties} />
                        : <div className={`absolute inset-0 bg-[radial-gradient(circle_at_50%_30%,#5a1010,#0b0505_70%)] ${move}`} style={{ "--kb": `${secs}s` } as React.CSSProperties} />}
                  </div>}
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/20 to-black/40" />
              <p className="absolute left-4 top-4 z-[1] rounded-full bg-black/50 px-3 py-1 text-xs text-white/80">Ep {i + 1}{ep.title ? ` · ${ep.title}` : ""} · {j + 1}/{ep.scenes.length}</p>
              {/* The lines keep 12% off each side (Adams, 18 Dec 2026: "subtitles should not run screen to screen"). */}
              <div className={`relative space-y-2 px-[12%] pb-8 pt-5 ${sc.video ? "pointer-events-none" : ""}`}>
                {sc.setting && <p className="text-xs uppercase tracking-wider text-[#d8b45a]">{sc.setting}</p>}
                {sc.action && <p className="text-sm italic text-white/75">{sc.action}</p>}
                {!(listening && !captions) && sc.lines.map((l, n) => {
                  const now = listening && said?.panel === k && said.line === n;
                  const told = !l.who || l.who === "Narrator";
                  // The member's caption look (size, colours, box, font) on top of NotesDrama's own; with a colour of their own, the
                  // speaker's name takes it too, in bold, so the contrast they chose holds for the whole line.
                  const own = !look.color && !look.background;
                  return (
                    <p key={n} data-speaking={now || undefined} className={`rounded-lg drop-shadow transition-colors ${told ? "text-[15px] italic text-white/80" : "text-base text-white"} ${now ? "bg-black/55 px-2 py-0.5 ring-1 ring-[#d8b45a]/60" : ""}`}>
                      <span style={captionLineStyle(look, told ? 15 : 16)}>
                        {!told && <span className={own ? (speakers.has(l.who) ? "font-semibold text-[#e2463f]" : "font-semibold text-white/70") : "font-bold"}>{l.who}{l.tag ? <span className={`font-normal italic ${own ? "text-white/50" : ""}`}> ({l.tag})</span> : null}: </span>}{l.text}
                      </span>
                    </p>
                  );
                })}
              </div>
            </section>
            );
          }),
          ep.hook ? (
            <section key={`${i}-hook`} data-end={i} data-panel={panelAt("hook", i)} {...(ep.video || ep.scenes.length ? {} : { "data-ep": i })} className="flex h-full snap-start flex-col items-center justify-center bg-black p-8 text-center">
              <p className="text-xs uppercase tracking-widest text-[#d8b45a]">End of episode {i + 1}</p>
              <p className="mt-4 text-2xl font-semibold text-white">{ep.hook}</p>
              {i + 1 < series.episodes.length && <p className="mt-6 text-sm text-white/60">Episode {i + 2} next ↑</p>}
              {parts.length > 1 && i + 1 < series.episodes.length && access[i + 1]?.part !== access[i]?.part && <p className="mt-2 text-xs text-[#d8b45a]">Part {(access[i + 1]?.part ?? 0) + 1} starts</p>}
            </section>
          ) : null,
        ])}
        {firstLocked >= 0 && (
          <Locked ep={firstLocked} title={series.episodes[firstLocked].title} a={access[firstLocked]} part={parts[access[firstLocked].part]}
            paidLive={w.paidLive} error={error} signedIn={!!user} episodeKobo={series.prices?.episodeKobo ?? DEFAULT_EPISODE_PRICE_KOBO}
            onAd={() => setAdFor(firstLocked)} onPay={pay} />
        )}
        {firstLocked < 0 && <section data-away="end" className="flex h-full snap-start flex-col items-center justify-center gap-4 bg-black p-8 text-center">
          {nextSeason && <>
            <p className="text-xs uppercase tracking-widest text-[#d8b45a]">End of Season {seasonNo}</p>
            <Link href={href(`/drama/${nextSeason.id}`)} className="rounded-full bg-[#d8b45a] px-5 py-2 text-sm font-semibold text-black">▶ Season {nextSeason.season}</Link>
          </>}
          {!nextSeason && <p className="text-lg text-white">That&rsquo;s the series so far.</p>}
          <Credits series={series} onAuthor={() => setAuthorOpen(true)} />
          <Link href={href("/drama")} className="rounded-full bg-[#9b1b1b] px-5 py-2 text-sm font-semibold text-white">More dramas</Link>
          <Link href={href("/drama/studio")} className="text-sm text-[#d8b45a] underline">Make your own with Nana</Link>
        </section>}
      </div>
      {adFor !== null && <AdBreak onDone={() => adDone(adFor)} onClose={() => setAdFor(null)} />}
      {/* Sound sits under the close button and says which way it is (Adams, 15 Dec 2026: "Listen On 🔊 And Listen Off 🔇 Should be below the X close button"). */}
      {panels.length > 0 && <button type="button" onClick={toggleSound} aria-pressed={listening} aria-label={listening ? "Listen on: tap to stop voices" : "Listen off: tap to listen with voices"} data-listen-button
        className={`absolute right-3 top-14 z-10 grid h-9 place-items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold ${listening ? "bg-[#d8b45a] text-black" : "bg-black/60 text-white"}`}>{listening ? "Listen On 🔊" : "Listen Off 🔇"}</button>}
      {/* Under the sound button while an episode plays (Adams, 15 Dec 2026): comment and react, then auto unlock and share. On the creator's
          own draft too, where each button says to publish first (Adams saw none on his draft and took them to be missing). One rail for the
          episode in view, on every scene, its video and its end (it replaced the bar on each scene). */}
      {(series.status === "published" || mine) && panels[current] && adFor === null && (
        <DramaReactionBar rail draft={series.status !== "published"} rx={rx} seriesId={series.id} ep={panels[current].ep + 1} title={`Episode ${panels[current].ep + 1} of ${series.title}`} className="absolute right-3 top-[6.5rem] z-10"
          extra={user && (firstLocked >= 0 || autoUnlock) ? (
            <button type="button" onClick={toggleAuto} aria-pressed={autoUnlock} aria-label={autoUnlock ? "Auto unlock on: tap to turn off" : "Auto unlock off: tap to turn on"} className="flex flex-col items-center" data-auto-unlock>
              <span aria-hidden className={`grid h-11 w-11 place-items-center rounded-full text-xl backdrop-blur ${autoUnlock ? "bg-[#d8b45a] text-black" : "bg-black/55 text-white"}`}>{autoUnlock ? "🔓" : "🔒"}</span>
              <span className="mt-0.5 whitespace-nowrap text-[11px] font-semibold text-white drop-shadow">Auto {autoUnlock ? "on" : "off"}</span>
            </button>
          ) : undefined}
          save={
            // Save (owner, 15 Dec 2026: "drama should have favorites save icon which would appear on my saved"): the bookmark keeps the
            // series on My list, which shows in Saved on #NotesApp and the app, with how far you got. Signed out, it asks you to sign in.
            user ? (
              <button type="button" onClick={toggleList} aria-pressed={!!w.inList} aria-label={w.inList ? "Saved: tap to remove from My list" : "Save to My list"} className="flex flex-col items-center" data-save-button>
                <span aria-hidden className={`grid h-11 w-11 place-items-center rounded-full backdrop-blur ${w.inList ? "bg-[#d8b45a] text-black" : "bg-black/55 text-white"}`}><SaveMark on={!!w.inList} /></span>
                <span className="mt-0.5 text-[11px] font-semibold text-white drop-shadow">{w.inList ? "Saved" : "Save"}</span>
              </button>
            ) : user === null ? (
              <Link href={`/login?next=${encodeURIComponent(`/drama/${series.id}`)}`} aria-label="Sign in to save" className="flex flex-col items-center" data-save-button>
                <span aria-hidden className="grid h-11 w-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur"><SaveMark on={false} /></span>
                <span className="mt-0.5 text-[11px] font-semibold text-white drop-shadow">Save</span>
              </Link>
            ) : undefined
          } />
      )}
      <div className="absolute right-14 top-3 z-10 flex gap-2">
        {/* Picture-in-picture and full screen: here on a tablet or computer, and in the ⋮ menu everywhere. */}
        <ModeButtons pip={pip} full={full} className="hidden sm:flex" tone="bg-black/60 hover:bg-black/75" />
        <button type="button" onClick={() => openSheet("episodes")} aria-label="Episodes" className="grid h-9 place-items-center rounded-full bg-black/60 px-3 text-sm text-white">☰ {series.episodes.length}</button>
        <button type="button" onClick={() => { setSheet(false); setMoreOpen(true); }} aria-label="More: speed, captions, share, report" data-more-button className="grid h-9 w-9 place-items-center rounded-full bg-black/60 text-lg font-bold leading-none text-white">⋮</button>
      </div>
      {pip.error && <p role="status" className="absolute left-1/2 top-16 z-20 -translate-x-1/2 rounded-full bg-black/75 px-4 py-2 text-xs text-white">{pip.error}</p>}
      {(trLang || trErr) && (
        <div className="absolute left-1/2 top-14 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/75 px-3 py-1.5 text-xs text-white" role="status" data-drama-translated>
          {trErr ? <span className="text-red-300">{trErr}</span>
            : <span lang={trLang ? HTML_LANG[trLang] : undefined}>✨ {trBusy !== null ? "Translating…" : `${TRANSLATE_LANGUAGES[trLang!]} · Nana`}</span>}
          {trLang && <button type="button" onClick={() => { setTrLang(null); setTrEps({}); }} className="font-semibold text-[#e8cf8a] underline">Show original</button>}
          {trErr && <button type="button" onClick={() => setTrErr("")} aria-label="Close" className="text-white/70">×</button>}
        </div>
      )}
      {trPick && <LanguageSheet dark current={trLang} note="Translated by Nana, our AI helper. The voice still reads the original lines. Machine translation can miss nuance." onPick={(l) => { if (!user) { window.location.href = `/login?next=${encodeURIComponent(window.location.pathname)}`; return; } pickLang(l); }} onClose={() => setTrPick(false)} />}
      {soundWait && !listening && adFor === null && (
        <button type="button" onClick={autoStart} data-sound-choice="listen" className="absolute bottom-24 left-1/2 z-20 -translate-x-1/2 rounded-full bg-[#d8b45a] px-5 py-2 text-sm font-semibold text-black shadow-lg">🔊 Tap to listen</button>
      )}
      {voiceNote && listening && (
        <p role="status" data-voice-note className="absolute inset-x-4 top-16 z-20 rounded-2xl border border-white/15 bg-[#120808]/95 p-3 text-xs text-white/85 shadow-xl" onClick={() => setVoiceNote(false)}>
          This phone has no man&rsquo;s voice for reading aloud, so men&rsquo;s lines are read a little lower. Edge or Chrome on a computer, or an iPhone, have real men&rsquo;s voices.
        </p>
      )}
      {muteAsk && !listening && (
        <div role="status" data-mute-ask className="absolute inset-x-4 bottom-24 z-20 rounded-2xl border border-white/15 bg-[#120808]/95 p-4 text-sm text-white shadow-xl">
          <p className="font-semibold">Sound is off.</p>
          <p className="mt-1 text-white/70">Prefer to read? The read version shows every line as captions, with no sound.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" data-sound-choice="read" onClick={() => { writePref(true); setMuteAsk(false); }} className="rounded-full bg-white px-4 py-1.5 font-semibold text-black">Read without sound</button>
            <button type="button" data-sound-choice="listen" onClick={() => { writePref(false); listen(true); }} className="rounded-full border border-[#d8b45a]/60 px-4 py-1.5 text-[#e8cf8a]">Turn sound back on</button>
          </div>
        </div>
      )}
      {authorOpen && <DramaAuthorCard user={user} ownerUid={series.ownerUid} ownerName={series.ownerName} current={series.seasonOf ?? series.id} onClose={() => setAuthorOpen(false)} />}
      {sheet && <EpisodeSheet w={w} progress={progress} signedIn={!!user} firstLocked={firstLocked} onClose={() => setSheet(false)} onGo={goTo}
        onPay={pay} episodeKobo={series.prices?.episodeKobo ?? DEFAULT_EPISODE_PRICE_KOBO} tab={sheetTab} setTab={setSheetTab}
        reactions={rx.summary?.targets.find((t) => t.ep === 0)?.total ?? 0} onAuthor={() => { setSheet(false); setAuthorOpen(true); }} />}
      {moreOpen && <MoreMenu series={series} ep={panels[current]?.ep ?? null} mine={mine} user={user} speed={speed} captions={captions} autoplay={autoplay}
        onSpeed={(v) => { setSpeed(v); if (audio.current) audio.current.speed = v; writeSetting(PREF_KEYS.speed, String(v)); }}
        onCaptions={(v) => { setDramaCaptions(v); writeSetting(PREF_KEYS.captions, v ? "1" : "0"); setCap({ show: v }); }}
        captionNote={captionSummary({ ...cap, show: captions })} onCaptionSettings={() => { setMoreOpen(false); setCapOpen(true); }}
        onAutoplay={(v) => { setAutoplay(v); autoplayRef.current = v; writeSetting(PREF_KEYS.autoplay, v ? "1" : "0"); }}
        onDetails={() => openSheet("synopsis")} onClose={() => setMoreOpen(false)} pip={pip} full={full}
        trLang={trLang} onTranslate={() => { setMoreOpen(false); setTrPick(true); }} />}
      {capOpen && <CaptionSheet onClose={() => setCapOpen(false)} />}
    </Shell>
  );
}
// The bookmark on the player's rail (the same mark as Saved elsewhere on #NotesApp), filled when the series is on My list.
function SaveMark({ on }: { on: boolean }) {
  return <svg viewBox="0 0 24 24" className="h-5 w-5" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" /></svg>;
}
// The first locked episode: watch its ads (parts open in order, one new part a day), or pay for it or its part.
function Locked({ ep, title, a, part, paidLive, error, signedIn, episodeKobo, onAd, onPay }: {
  ep: number; title: string; a: EpisodeAccess; part?: Part; paidLive: boolean; error: string; signedIn: boolean; episodeKobo: number;
  onAd: () => void; onPay: (b: Record<string, unknown>, what: string, kobo: number) => void;
}) {
  const href = useDramaHref();
  const n = a.part + 1;
  const watched = a.state === "ads" ? a.watched : 0;
  const needed = a.state === "ads" || a.state === "wait" ? a.needed : part?.ads ?? 0;
  return (
    <section data-locked data-away="lock" className="flex h-full snap-start flex-col items-center justify-center bg-[radial-gradient(circle_at_50%_25%,#4a0d0d,#000_70%)] p-8 text-center">
      <p className="text-xs uppercase tracking-widest text-[#d8b45a]">Part {n} · Episode {ep + 1}</p>
      <p className="mt-3 text-2xl font-semibold text-white">{title || `Episode ${ep + 1}`}</p>
      <div className="mt-2 text-4xl" aria-hidden>🔒</div>
      {a.state === "signin" && <>
        <p className="mt-4 text-white/80">Part 1 was free. Sign in to keep watching.</p>
        <Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? href("/drama") : window.location.pathname)}`} className="mt-5 rounded-full bg-[#9b1b1b] px-6 py-2.5 font-semibold text-white">Sign in to continue</Link>
      </>}
      {a.state === "ads" && <>
        <p className="mt-4 text-white/80">Watch {needed} short ad{needed === 1 ? "" : "s"} to unlock this episode.</p>
        <div className="mt-3 flex gap-1.5">{Array.from({ length: needed }, (_, k) => <span key={k} className={`h-2 w-6 rounded-full ${k < watched ? "bg-[#d8b45a]" : "bg-white/20"}`} />)}</div>
        <button onClick={onAd} className="mt-5 rounded-full bg-[#9b1b1b] px-6 py-2.5 font-semibold text-white">▶ Watch ad {watched + 1} of {needed}</button>
      </>}
      {a.state === "season" && <>
        <p className="mt-4 text-white/80" data-season-lock>Finish Season {a.season} first: unlock all its episodes, then this season opens.</p>
        <Link href={href(`/drama/${a.seasonId}`)} className="mt-5 rounded-full bg-[#d8b45a] px-6 py-2.5 font-semibold text-black">▶ Go to Season {a.season}</Link>
      </>}
      {a.state === "wait" && <p className="mt-4 text-white/80">{a.reason === "daily" ? "You've unlocked a new part with ads today. The next part opens with ads tomorrow." : "Unlock the part before this one first."}</p>}
      {signedIn && part && part.priceKobo > 0 && a.state !== "season" && (
        <div className="mt-6 w-full max-w-xs space-y-2">
          <p className="text-xs text-white/50">{a.state === "ads" ? "Or skip the ads:" : "Or unlock now:"}</p>
          <button onClick={() => onPay({ episode: ep }, `episode ${ep + 1}`, episodeKobo)} className="w-full rounded-full border border-white/25 px-4 py-2 text-sm text-white">Unlock this episode · {naira(episodeKobo)}</button>
          {part.episodes.length > 1 && <button onClick={() => onPay({ part: a.part }, `all of part ${n}`, part.priceKobo)} className="w-full rounded-full border border-[#d8b45a]/60 px-4 py-2 text-sm text-[#e8cf8a]">Unlock all of part {n} ({part.episodes.length} episodes) · {naira(part.priceKobo)}</button>}
          {paidLive
            ? <p className="text-[11px] text-white/50">Paid from your NotesApp Credit; Bonus Credits count. <a href="/profile/wallet" className="underline">Top up</a></p>
            : <p className="text-[11px] text-white/40">Paying to unlock opens soon.</p>}
        </div>
      )}
      {/* Signed out (Adams, 18 Dec 2026): the ads work without an account; paying needs one. */}
      {!signedIn && paidLive && part && part.priceKobo > 0 && (a.state === "ads" || a.state === "wait") && (
        <Link href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? href("/drama") : window.location.pathname)}`} className="mt-6 text-sm text-white/70 underline">Sign in to unlock it now with NotesApp Credit</Link>
      )}
      {error && <p className="mt-4 text-sm text-red-300">{error}</p>}
    </section>
  );
}

// One unlock ad, full screen, at least DRAMA_AD_SECONDS before it can be closed as watched. Uses the NotesDrama advert spot: its picture, or
// a video advert (Adams, 19 Dec 2026: "drama is supposed to load video ads too"), which plays muted until "Tap for sound" (browsers only
// play sound after a tap), in Stream's player like ClockIt-Na's videos.
function AdBreak({ onDone, onClose }: { onDone: () => void; onClose: () => void }) {
  const [ad, setAd] = useState<Ad | null | undefined>(undefined);
  const [left, setLeft] = useState(DRAMA_AD_SECONDS);
  const [muted, setMuted] = useState(true);
  useEffect(() => { loadAds("drama").then((l) => setAd(weightedOrder(l.ads)[0] ?? null)); }, []);
  // The view and any click count for the advertiser and the month's ad revenue per view (adStats), like any other ad spot.
  const track = (event: "impression" | "click", adId: string) => {
    try { navigator.sendBeacon?.("/api/ads/track", new Blob([JSON.stringify({ adId, event, place: myShownPlace(), placement: "drama" })], { type: "application/json" })); } catch { /* never breaks the player */ }
  };
  useEffect(() => { if (ad) track("impression", ad.id); }, [ad]);
  useEffect(() => { if (left <= 0) return; const t = setTimeout(() => setLeft((x) => x - 1), 1000); return () => clearTimeout(t); }, [left]);
  return (
    <div className="absolute inset-0 z-20 flex flex-col bg-black">
      <div className="flex items-center justify-between p-3 text-xs text-white/60">
        <span>{ad ? "Sponsored: NotesApp Ads" : "Advert"}</span>
        <button onClick={onClose} className="text-white/60">Cancel</button>
      </div>
      {ad?.video ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="relative min-h-0 flex-1 overflow-hidden">
            <ClockitVideo player={ad.video} poster={ad.image ?? ""} durationSec={ad.videoSec ?? 15} active muted={muted} paused={false} onEnded={() => undefined} />
            {muted && <button type="button" onClick={() => setMuted(false)} className="absolute right-3 top-3 z-10 rounded-md bg-black/75 px-2.5 py-1.5 text-[13px] font-semibold text-white">Tap for sound</button>}
          </div>
          <a href={ad.href} onClick={() => track("click", ad.id)} target="_blank" rel="noopener sponsored" className="block px-6 pt-3 text-center">
            <p className="text-lg font-semibold text-white">{ad.title}</p>
            {ad.text && <p className="text-sm text-white/70">{ad.text}</p>}
            <span className="mt-1 inline-block text-sm text-[#e8cf8a] underline">Visit advertiser</span>
          </a>
        </div>
      ) : (
      <a href={ad?.href || "#"} onClick={() => ad && track("click", ad.id)} target="_blank" rel="noopener sponsored" className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
        {ad?.image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={ad.image} alt="" className="max-h-[60%] w-full rounded-2xl object-contain" />
          : <div className="grid aspect-[1.91] w-full place-items-center rounded-2xl bg-[#1a0d0d] text-white/40">{ad === undefined ? "Loading advert…" : "NotesApp"}</div>}
        <p className="text-lg font-semibold text-white">{ad?.title ?? "Thanks for watching: ads keep NotesDrama free."}</p>
        {ad?.text && <p className="text-sm text-white/70">{ad.text}</p>}
      </a>
      )}
      <div className="p-4">
        <button disabled={left > 0} onClick={onDone} className="w-full rounded-full bg-[#9b1b1b] py-3 font-semibold text-white disabled:opacity-50">{left > 0 ? `Continue in ${left}` : "Continue"}</button>
      </div>
    </div>
  );
}

// Full screen, over the site's header and tab bar, like Shorts; × goes back to the feed.
function Shell({ children, box }: { children: React.ReactNode; box?: React.RefObject<HTMLDivElement> }) {
  const href = useDramaHref();
  return (
  <div ref={box} className="fixed inset-0 z-[100] bg-black">
    <div className="relative mx-auto h-full max-w-md">
      {children}
      {/* The NotesDrama mark, see-through, in the middle of every panel and over videos (owner, 14 Dec 2026). It never takes a tap. */}
      <div aria-hidden data-watermark className="pointer-events-none absolute inset-0 z-[5] grid select-none place-items-center">
        <span className="-rotate-12 text-4xl font-black tracking-[0.2em] text-white/[0.14] [text-shadow:0_1px_2px_rgba(0,0,0,0.25)]">NotesDrama</span>
      </div>
      <Link href={href("/drama")} aria-label="Close" className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-lg text-white">×</Link>
    </div>
  </div>
  );
}

// The episode list (owner, 3 Dec 2026: "how people view shorts series episode list (show viewed, unviewed, unlocked and locked)"): every
// episode as a numbered tile, grouped by part, each showing where this viewer is with it. Watched: finished (✓). Started: begun, not
// finished. Free / Unlocked (by ads or paid) and not yet watched: plain. Locked: 🔒 with what opens it (ads now, tomorrow, the part
// before first, sign in). Tapping an open episode jumps to it; tapping a locked one says how to open it, with Unlock now.
type TileState = "watched" | "started" | "open" | "unlocked" | "locked";
function tileOf(a: EpisodeAccess, n: number, p: Progress): TileState {
  if (a.state !== "open") return "locked";
  if (p.done.includes(n)) return "watched";
  if (p.seen.includes(n)) return "started";
  return a.why === "ads" || a.why === "paid" ? "unlocked" : "open";
}
const TILE: Record<TileState, string> = {
  watched: "border-white/10 bg-white/[0.06] text-white/45",
  started: "border-[#d8b45a] bg-[#d8b45a]/10 text-white",
  open: "border-white/25 bg-white/[0.04] text-white",
  unlocked: "border-[#d8b45a]/50 bg-[#2a1d08] text-[#f0dca2]",
  locked: "border-white/10 bg-black text-white/35",
};
function lockNote(a: EpisodeAccess, partAds: number): string {
  if (a.state === "signin") return "Sign in";
  if (a.state === "ads") return `${a.needed - a.watched} ad${a.needed - a.watched === 1 ? "" : "s"}`;
  if (a.state === "wait") return a.reason === "daily" ? "Tomorrow" : `${partAds} ads`;
  if (a.state === "season") return `Season ${a.season} first`;
  return "";
}
// The Details sheet (Adams, 17 Dec 2026: sample looks): the series' poster, genre and counts on top, then three tabs: Episodes (the
// tiles above, with the seasons as ranges), Synopsis (the logline, the creator's tags, language and writer) and More like this.
type DetailsTab = "episodes" | "synopsis" | "like";
const DETAILS_TABS: { id: DetailsTab; label: string }[] = [{ id: "episodes", label: "Episodes" }, { id: "synopsis", label: "Synopsis" }, { id: "like", label: "More like this" }];
function EpisodeSheet({ w, progress, signedIn, firstLocked, onClose, onGo, onPay, episodeKobo, tab, setTab, reactions, onAuthor }: {
  w: Watch; progress: Progress; signedIn: boolean; firstLocked: number; onClose: () => void; onGo: (ep: number) => void;
  onPay: (b: Record<string, unknown>, what: string, kobo: number) => void; episodeKobo: number;
  tab: DetailsTab; setTab: (t: DetailsTab) => void; reactions: number; onAuthor: () => void;
}) {
  const { series, access, parts } = w;
  const href = useDramaHref();
  const [pick, setPick] = useState<number | null>(null);
  const counts = series.episodes.reduce((c, _, n) => { c[tileOf(access[n], n, progress)]++; return c; }, { watched: 0, started: 0, open: 0, unlocked: 0, locked: 0 } as Record<TileState, number>);
  const total = (w.listen ?? []).reduce((n, x) => n + x, 0);
  const a = pick !== null ? access[pick] : null;
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end bg-black/60" onClick={onClose} data-episode-sheet>
      <div className="max-h-[82%] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#120808] px-4 pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 gap-3">
            <span className="relative aspect-[9/16] w-14 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#1a0d0d]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {series.cover && <img src={series.cover} alt="" className="h-full w-full object-cover" />}
            </span>
            <div className="min-w-0">
              <p className="line-clamp-2 text-lg font-bold leading-tight text-white">{series.title}</p>
              <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-white/60">
                <span className="rounded-full bg-[#d8b45a] px-2 py-0.5 font-semibold capitalize text-black">{series.genre}</span>
                {(series.views ?? 0) > 0 && <span>▶ {compact(series.views)} views</span>}
                {reactions > 0 && <span>❤️ {compact(reactions)}</span>}
                {(w.saves ?? 0) > 0 && <span>🔖 {compact(w.saves)} saved</span>}
              </p>
              <p className="mt-1 text-xs text-white/55">{series.episodes.length} episodes{total > 0 ? ` · ${listenTime(total)} to listen` : ""} · {counts.watched} watched{counts.started ? ` · ${counts.started} started` : ""} · {counts.locked} locked</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Close details" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white">×</button>
        </div>
        <div className="mt-4 flex gap-5 border-b border-white/10" role="tablist" aria-label="Details">
          {DETAILS_TABS.map((t) => <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-details-tab={t.id}
            className={`-mb-px border-b-2 pb-2 text-sm font-semibold ${tab === t.id ? "border-[#d8b45a] text-white" : "border-transparent text-white/55"}`}>{t.label}</button>)}
        </div>
        {tab === "synopsis" && <Synopsis series={series} onAuthor={onAuthor} />}
        {tab === "like" && <MoreLike series={series} />}
        {tab === "episodes" && <>
        {(w.seasons?.length ?? 0) > 1 && (
          <nav className="mt-3 flex flex-wrap gap-2" aria-label="Seasons">
            {w.seasons!.map((x) => x.id === series.id
              ? <span key={x.id} aria-current="page" className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-black">Season {x.season} · {x.episodes} ep</span>
              : <Link key={x.id} href={href(`/drama/${x.id}`)} className="rounded-full border border-white/20 px-3 py-1 text-xs text-white/75">Season {x.season} · {x.episodes} ep</Link>)}
          </nav>
        )}
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden><div className="h-full rounded-full bg-[#d8b45a]" style={{ width: `${(counts.watched / Math.max(1, series.episodes.length)) * 100}%` }} /></div>
        <ul className="mt-4 grid grid-cols-5 gap-2" aria-label="Episodes">
          {series.episodes.map((_, n) => {
            const t = tileOf(access[n], n, progress);
            const pi = access[n].part;
            const now = progress.last === n && t !== "locked";
            const note = t === "locked" ? lockNote(access[n], parts[pi]?.ads ?? 0) : t === "watched" ? "Watched" : t === "started" ? "Started" : t === "unlocked" ? (access[n].state === "open" && access[n].why === "paid" ? "Paid" : "Unlocked") : pi === 0 ? "Free" : "New";
            return (
              <li key={n}>
                <button type="button" onClick={() => (t === "locked" ? setPick(n) : onGo(n))} data-tile={t}
                  aria-label={`Episode ${n + 1}, part ${pi + 1}: ${t === "locked" ? `locked, ${note}` : note}${now ? ", where you are" : ""}`}
                  className={`relative flex aspect-[4/5] w-full flex-col items-center justify-center overflow-hidden rounded-xl border ${TILE[t]} ${pick === n ? "ring-2 ring-white" : ""}`}>
                  {series.episodes[n].cover && <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={series.episodes[n].cover} alt="" loading="lazy" data-tile-cover className={`absolute inset-0 h-full w-full object-cover ${t === "locked" ? "opacity-35 grayscale" : "opacity-60"}`} />
                    <span className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/30 to-black/40" aria-hidden />
                  </>}
                  <span className="absolute left-1.5 top-1 z-[1] text-[9px] font-medium opacity-60">P{pi + 1}</span>
                  <span className="absolute right-1.5 top-0.5 z-[1] text-[11px]" aria-hidden>{t === "watched" ? <span className="text-[#d8b45a]">✓</span> : t === "unlocked" ? "🔓" : t === "locked" ? "🔒" : t === "started" ? <span className="text-[#d8b45a]">▶</span> : ""}</span>
                  <span className="relative text-xl font-bold leading-none">{n + 1}</span>
                  <span className={`relative mt-1.5 text-[10px] font-medium ${t === "locked" ? "text-white/45" : t === "watched" ? "text-white/45" : "text-[#e8cf8a]"}`}>{note}</span>
                  {(w.listen?.[n] ?? 0) > 0 && <span className="relative mt-0.5 text-[9px] text-white/45" data-listen-time>{listenTime(w.listen![n])}</span>}
                  {t === "started" && <span className="absolute inset-x-3 bottom-1.5 h-0.5 overflow-hidden rounded-full bg-white/15" aria-hidden><span className="block h-full w-1/2 bg-[#d8b45a]" /></span>}
                  {now && <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded bg-[#9b1b1b] px-1.5 text-[8px] font-bold uppercase tracking-wider text-white">Now</span>}
                </button>
              </li>
            );
          })}
        </ul>
        <details className="mt-4 rounded-2xl border border-white/10 px-3 py-2 text-xs text-white/65">
          <summary className="cursor-pointer py-1 font-semibold text-white/80">How parts unlock</summary>
          <ul className="mt-1 space-y-1 pb-1">
            {parts.map((p, pi) => {
              const open = p.episodes.every((e) => access[e]?.state === "open");
              return <li key={pi} className="flex justify-between gap-2"><span>Part {pi + 1} · Ep {p.episodes[0] + 1}{p.episodes.length > 1 ? `–${p.episodes[p.episodes.length - 1] + 1}` : ""}</span><span className={open ? "text-[#d8b45a]" : ""}>{pi === 0 ? "Free" : open ? "Unlocked" : `${p.ads} ad${p.ads === 1 ? "" : "s"} an episode · or ${naira(p.priceKobo)}`}</span></li>;
            })}
          </ul>
        </details>
        <ul className="mt-5 flex flex-wrap gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-[11px] text-white/60" aria-label="What the tiles mean">
          <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-white/10 bg-white/[0.06] align-middle" />✓ Watched</li>
          <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-[#d8b45a] bg-[#d8b45a]/10 align-middle" />Started</li>
          <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-white/25 align-middle" />Not watched yet</li>
          <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-[#d8b45a]/50 bg-[#2a1d08] align-middle" />🔓 Unlocked</li>
          <li><span className="mr-1 inline-block h-2.5 w-2.5 rounded-sm border border-white/10 bg-black align-middle" />🔒 Locked</li>
        </ul>
        {pick !== null && a && a.state !== "open" && (
          <div className="mt-4 rounded-2xl border border-white/10 bg-white/[0.04] p-4 text-sm text-white/80" data-locked-pick>
            <p className="font-semibold text-white">Episode {pick + 1}{series.episodes[pick].title ? `: ${series.episodes[pick].title}` : ""} is locked</p>
            <p className="mt-1">{a.state === "signin" ? "Part 1 was free. Sign in to keep watching." : a.state === "season" ? `Unlock every episode of Season ${a.season} first, then this season opens.` : a.state === "ads" ? `Watch ${a.needed - a.watched} short ad${a.needed - a.watched === 1 ? "" : "s"} to open it.` : a.reason === "daily" ? "You've opened a new part with ads today. It opens with ads tomorrow." : `It opens with ads after part ${a.part}.`}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {pick === firstLocked && a.state === "ads" && <button type="button" onClick={() => onGo(pick)} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">▶ Watch the ads</button>}
              {a.state === "season" && <Link href={href(`/drama/${a.seasonId}`)} className="rounded-full bg-[#d8b45a] px-4 py-1.5 text-sm font-semibold text-black">▶ Season {a.season}</Link>}
              {signedIn && w.paidLive && a.state !== "signin" && a.state !== "season" && <button type="button" onClick={() => onPay({ episode: pick }, `episode ${pick + 1}`, episodeKobo)} className="rounded-full border border-white/25 px-4 py-1.5 text-sm text-white">Unlock now · {naira(episodeKobo)}</button>}
              {signedIn && w.paidLive && a.state !== "signin" && a.state !== "season" && parts[a.part]?.episodes.length > 1 && <button type="button" onClick={() => onPay({ part: a.part }, `all of part ${a.part + 1}`, parts[a.part].priceKobo)} className="rounded-full border border-[#d8b45a]/60 px-4 py-1.5 text-sm text-[#e8cf8a]">Part {a.part + 1} · {naira(parts[a.part].priceKobo)}</button>}
              {!signedIn && (a.state === "signin" || (w.paidLive && (a.state === "ads" || a.state === "wait"))) && <a href={`/login?next=${encodeURIComponent(typeof window === "undefined" ? "/drama" : window.location.pathname)}`} className="rounded-full border border-white/25 px-4 py-1.5 text-sm text-white">{a.state === "signin" ? "Sign in" : "Sign in to pay"}</a>}
            </div>
          </div>
        )}
        </>}
      </div>
    </div>
  );
}

// The end credits: who wrote it, and the background music with its artist (owner, 14 Dec 2026: "credit music used, so artist gets share").
function Credits({ series, onAuthor }: { series: DramaSeries; onAuthor: () => void }) {
  return (
    <div className="mt-2 text-sm text-white/60" data-credits>
      <p className="text-xs uppercase tracking-widest text-[#d8b45a]">Credits</p>
      <p className="mt-2">Written by <button type="button" onClick={onAuthor} data-credits-author className="font-semibold text-white underline decoration-white/40 underline-offset-2">{series.ownerName}</button></p>
      {series.music?.title && (
        <p className="mt-1">Music: <Link href={soundPath(series.music.song)} className="underline">{series.music.title}</Link>{series.music.artist ? ` by ${series.music.artist}` : ""}</p>
      )}
      <p className="mt-1 text-xs text-white/40">Made with NotesDrama</p>
    </div>
  );
}

// Synopsis: what the series is about, the creator's tags, and who made it.
function Synopsis({ series, onAuthor }: { series: DramaSeries; onAuthor: () => void }) {
  const rows: [string, React.ReactNode][] = [
    ["Language", DRAMA_LANGUAGES[series.language]],
    ["Episodes", String(series.episodes.length)],
    ["Written by", <button key="by" type="button" onClick={onAuthor} data-author-button className="font-semibold text-white underline decoration-white/40 underline-offset-2">{series.ownerName}</button>],
    ...(series.publishedAt ? [["Out since", new Date(series.publishedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })] as [string, React.ReactNode]] : []),
    ...(series.music?.title ? [["Music", `${series.music.title}${series.music.artist ? ` by ${series.music.artist}` : ""}`] as [string, React.ReactNode]] : []),
  ];
  return (
    <div className="mt-4 text-sm" data-synopsis>
      <p className="leading-relaxed text-white/85">{series.logline || "The writer hasn't added a summary yet."}</p>
      {(series.tags?.length ?? 0) > 0 && (
        <>
          <p className="mt-5 text-xs uppercase tracking-widest text-white/50">Tags</p>
          <ul className="mt-2 flex flex-wrap gap-2">{series.tags!.map((t) => <li key={t} className="rounded-full border border-white/15 px-3 py-1 text-xs text-white/80">{t}</li>)}</ul>
        </>
      )}
      <dl className="mt-5 divide-y divide-white/10 rounded-2xl border border-white/10">
        {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3 py-2"><dt className="text-white/55">{k}</dt><dd className="text-right text-white">{v}</dd></div>)}
      </dl>
      {series.nanaAssisted && <p className="mt-3 text-[11px] text-white/45">Developed with Nana, NotesApp&rsquo;s AI.</p>}
    </div>
  );
}

// More like this: other dramas of the same genre or with the same tags; the week's most watched when none match.
function MoreLike({ series }: { series: DramaSeries }) {
  const href = useDramaHref();
  const [cards, setCards] = useState<DramaHomeCard[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { loadHome().then(setCards).catch(() => setFailed(true)); }, []);
  if (failed) return <p className="mt-4 text-sm text-white/60">Couldn&rsquo;t load other dramas just now.</p>;
  if (!cards) return <p className="mt-4 text-sm text-white/60">Loading…</p>;
  const like = moreLikeThis(series, cards);
  const root = series.seasonOf || series.id;
  const list = like.length ? like : [...cards].filter((c) => (c.seasonOf || c.id) !== root).sort((a, b) => b.plays.weekly - a.plays.weekly).slice(0, 8);
  if (!list.length) return <p className="mt-4 text-sm text-white/60">No other dramas yet.</p>;
  return (
    <>
      {!like.length && <p className="mt-4 text-xs text-white/50">Nothing close to this one yet. Popular this week:</p>}
      <ul className="mt-3 divide-y divide-white/10" data-more-like>
        {list.map((c) => (
          <li key={c.id}>
            <Link href={href(`/drama/${c.id}`)} className="flex items-center gap-3 py-2.5">
              <span className="relative aspect-[9/16] w-12 shrink-0 overflow-hidden rounded-lg bg-[#1a0d0d]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {c.cover && <img src={c.cover} alt="" loading="lazy" className="h-full w-full object-cover" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 font-semibold text-white">{c.title}</span>
                <span className="line-clamp-1 text-xs text-white/55">{c.logline}</span>
                <span className="mt-0.5 block text-[11px] capitalize text-white/45">{c.genre} · {c.episodes} episodes{c.views ? ` · ${compact(c.views)} views` : ""}</span>
              </span>
              <span aria-hidden className="text-white/40">›</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

// The ⋮ menu (Adams, 17 Dec 2026: sample looks): reading speed, captions while listening, playing on into the next episode, the series'
// details, sharing the episode in view, and reporting a problem with it to the NotesApp team (it reaches the same review queue as any
// report of a member, with the series and episode attached).
function MoreMenu({ series, ep, mine, user, speed, captions, autoplay, onSpeed, onCaptions, onAutoplay, onDetails, onClose, pip, full, captionNote, onCaptionSettings, trLang, onTranslate }: {
  series: DramaSeries; ep: number | null; mine: boolean; user: ReturnType<typeof useAuthUser>; speed: number; captions: boolean; autoplay: boolean;
  onSpeed: (v: number) => void; onCaptions: (v: boolean) => void; onAutoplay: (v: boolean) => void; onDetails: () => void; onClose: () => void;
  pip: ModeState & { prepare: () => void }; full: ModeState; captionNote: string; onCaptionSettings: () => void;
  trLang: TranslateLang | null; onTranslate: () => void;
}) {
  const [report, setReport] = useState(false);
  const [reason, setReason] = useState<ReportReason | "">("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState("");
  const [err, setErr] = useState("");
  // The #NotesApp share sheet (chats first, then Moments and Journals, then other apps) for this episode or the series.
  const [sharing, setSharing] = useState(false);
  const share = () => setSharing(true);
  const shareUrl = () => {
    const u = new URL(window.location.href);
    u.search = ""; u.hash = "";
    if (ep !== null) u.searchParams.set("ep", String(ep + 1));
    return u.toString();
  };
  const send = async () => {
    if (!reason) { setErr("Choose a reason."); return; }
    setBusy(true); setErr("");
    try {
      await jobsApi(user, "/api/reports", {
        kind: "person", targetId: series.ownerUid, reason, note, where: "NotesDrama",
        href: `/drama/${series.id}${ep !== null ? `?ep=${ep + 1}` : ""}`, text: `${series.title}${ep !== null ? `, episode ${ep + 1}` : ""}`,
      });
      setReport(false); setSaid("Thank you. The NotesApp team will look at it.");
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end bg-black/60" onClick={onClose} data-more-menu>
      <div className="max-h-[85%] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#120808] px-4 pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <div className="flex items-center justify-between gap-3">
          <p className="truncate font-semibold text-white">{ep !== null ? `Episode ${ep + 1} · ` : ""}{series.title}</p>
          <button type="button" onClick={onClose} aria-label="Close menu" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white">×</button>
        </div>
        <div className="mt-3 divide-y divide-white/10">
          <div className="py-3">
            <p className="text-sm text-white">Reading speed</p>
            <div className="mt-2 flex gap-2">
              {SPEEDS.map((v) => <button key={v} type="button" aria-pressed={speed === v} onClick={() => onSpeed(v)} className={`rounded-full px-3 py-1 text-xs font-semibold ${speed === v ? "bg-[#d8b45a] text-black" : "border border-white/20 text-white/75"}`}>{speedLabel(v)}</button>)}
            </div>
          </div>
          {pip.supported && <button type="button" onPointerDown={pip.prepare} onClick={() => { pip.toggle(); onClose(); }} data-pip-button className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm text-white">
            <span className="flex items-center gap-2"><PipIcon on={pip.on} />{pip.on ? "Back from picture-in-picture" : "Picture-in-picture"}</span><span className="text-xs text-white/45">{pip.on ? "" : "keeps playing over other apps"}</span></button>}
          {full.supported && <button type="button" onClick={() => { full.toggle(); onClose(); }} data-fullscreen-button className="flex w-full items-center gap-2 py-3 text-left text-sm text-white">
            <FullIcon on={full.on} />{full.on ? "Exit full screen" : "Full screen"}</button>}
          <button type="button" onClick={onTranslate} data-translate-button className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm text-white">
            <span>✨ {TRANSLATE_LABEL}<span className="block text-xs text-[#7fb0ff]">{trLang ? `The lines are in ${TRANSLATE_LANGUAGES[trLang]}` : "Read the lines in Pidgin, Yorùbá, Igbo, Hausa, Kiswahili, Luganda, French or English"}</span></span><span aria-hidden className="text-white/40">›</span></button>
          <Switch label="Captions while listening" on={captions} set={onCaptions} />
          <button type="button" onClick={onCaptionSettings} data-caption-settings-button className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm text-white">
            <span>Caption size and style<span className="block text-xs text-[#7fb0ff]">{captionNote}</span></span><span aria-hidden className="text-white/40">›</span></button>
          <Switch label="Play the next episode" on={autoplay} set={onAutoplay} />
          <button type="button" onClick={onDetails} className="flex w-full items-center justify-between py-3 text-left text-sm text-white">Details and synopsis<span aria-hidden className="text-white/40">›</span></button>
          <button type="button" onClick={share} className="flex w-full items-center justify-between py-3 text-left text-sm text-white">Share {ep !== null ? "this episode" : "the series"}<span aria-hidden className="text-white/40">›</span></button>
          {!mine && (user
            ? <button type="button" onClick={() => { setReport((r) => !r); setSaid(""); }} aria-expanded={report} className="flex w-full items-center justify-between py-3 text-left text-sm text-red-300" data-report-button>Report a problem<span aria-hidden className="text-white/40">{report ? "⌃" : "›"}</span></button>
            : user === null ? <a href={`/login?next=${encodeURIComponent(window.location.pathname)}`} className="flex w-full items-center justify-between py-3 text-sm text-red-300">Sign in to report a problem<span aria-hidden className="text-white/40">›</span></a> : null)}
        </div>
        {report && (
          <div className="mt-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3" data-report-form>
            <p className="text-xs text-white/60">What&rsquo;s wrong with {ep !== null ? `episode ${ep + 1}` : "this series"}?</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {REPORT_REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={`rounded-full px-3 py-1 text-xs ${reason === r ? "bg-white text-black" : "border border-white/20 text-white/75"}`}>{REPORT_REASON_LABEL[r]}</button>)}
            </div>
            <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={3} placeholder="Anything else we should know (optional)" aria-label="Note"
              className="mt-3 w-full rounded-xl border border-white/15 bg-black/40 p-2 text-sm text-white outline-none placeholder:text-white/35" />
            {err && <p role="alert" className="mt-2 text-xs text-red-300">{err}</p>}
            <button type="button" disabled={busy} onClick={send} className="mt-2 rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Send report"}</button>
          </div>
        )}
        {said && <p role="status" className="mt-3 text-sm text-[#e8cf8a]">{said}</p>}
        {sharing && <ShareMenu shareRef={{ kind: "drama", id: ep !== null ? `${series.id}~${ep + 1}` : series.id }} url={shareUrl()} title={ep !== null ? `Episode ${ep + 1} of ${series.title}` : series.title} onClose={() => setSharing(false)} />}
      </div>
    </div>
  );
}
function Switch({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => set(!on)} className="flex w-full items-center justify-between gap-3 py-3 text-left text-sm text-white">
      {label}
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-[#d8b45a]" : "bg-white/20"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} /></span>
    </button>
  );
}

// One frame of the picture-in-picture window: the panel's picture filling it (or the house red), the episode at the top, and the line
// being said at the bottom, 12% in from each side like the lines on the page. Pictures are loaded once each, as shareable images;
// one that can't be (its server doesn't allow it) is left out and the house red shows instead.
type PipFrame = { img?: string; top: string; who: string; text: string; told: boolean };
function drawPipPanel(ctx: CanvasRenderingContext2D, cw: number, ch: number, f: PipFrame, pics: Map<string, HTMLImageElement | null>, look: CaptionLook) {
  ctx.fillStyle = "#0b0505";
  ctx.fillRect(0, 0, cw, ch);
  let img: HTMLImageElement | null = null;
  if (f.img) {
    if (!pics.has(f.img)) {
      const im = new Image();
      im.crossOrigin = "anonymous";
      im.onerror = () => pics.set(f.img!, null);
      im.src = f.img;
      pics.set(f.img, im);
    }
    const im = pics.get(f.img);
    if (im && im.complete && im.naturalWidth > 0) img = im;
  }
  if (img) {
    const scale = Math.max(cw / img.naturalWidth, ch / img.naturalHeight);
    const iw = img.naturalWidth * scale, ih = img.naturalHeight * scale;
    ctx.drawImage(img, (cw - iw) / 2, (ch - ih) / 2, iw, ih);
  } else {
    const g = ctx.createRadialGradient(cw / 2, ch * 0.3, 10, cw / 2, ch * 0.3, ch * 0.7);
    g.addColorStop(0, "#5a1010"); g.addColorStop(1, "#0b0505");
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
  }
  const shade = ctx.createLinearGradient(0, 0, 0, ch);
  shade.addColorStop(0, "rgba(0,0,0,0.55)"); shade.addColorStop(0.25, "rgba(0,0,0,0.1)"); shade.addColorStop(0.55, "rgba(0,0,0,0.25)"); shade.addColorStop(1, "rgba(0,0,0,0.92)");
  ctx.fillStyle = shade; ctx.fillRect(0, 0, cw, ch);
  ctx.textBaseline = "top";
  ctx.fillStyle = "#d8b45a";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText(wrapText(f.top, cw - 32, (t) => ctx.measureText(t).width, 1)[0] ?? "", 16, 16);
  // The member's caption look (lib/caption-prefs.ts): size, colours, the box behind the words, font and where they sit.
  const box = captionBox(cw);
  const size = Math.round(20 * look.scale);
  const family = look.fontFamily ?? "system-ui, sans-serif";
  ctx.font = `${f.told ? "italic " : ""}500 ${size}px ${family}`;
  const said = f.who ? `${f.who}: ${f.text}` : f.text;
  const lines = wrapText(said, box.width, (t) => ctx.measureText(t).width, look.scale > 1.2 ? 5 : 6);
  const lh = size * 1.3;
  const block = lines.length * lh;
  let y = look.place === "top" ? 48 : look.place === "middle" ? (ch - block) / 2 : ch - 40 - block;
  const textColour = look.color ?? (f.told ? "rgba(255,255,255,0.85)" : "#fff");
  if (look.background) {
    ctx.fillStyle = look.background;
    lines.forEach((l, n) => { const w = ctx.measureText(l).width; ctx.fillRect(box.left - 6, y + n * lh - 2, w + 12, lh); });
  }
  if (look.shadow) { ctx.shadowColor = "rgba(0,0,0,0.8)"; ctx.shadowBlur = 6; }
  lines.forEach((l, n) => {
    let x = box.left;
    if (n === 0 && f.who && l.startsWith(`${f.who}:`)) {
      ctx.fillStyle = look.color ?? "#e2463f";
      ctx.font = `700 ${size}px ${family}`;
      ctx.fillText(`${f.who}:`, x, y);
      x += ctx.measureText(`${f.who}: `).width;
      ctx.font = `500 ${size}px ${family}`;
      ctx.fillStyle = look.color ?? "#fff";
      ctx.fillText(l.slice(f.who.length + 1).trimStart(), x, y);
    } else {
      ctx.fillStyle = textColour;
      ctx.fillText(l, x, y);
    }
    y += lh;
  });
  ctx.shadowBlur = 0;
}
