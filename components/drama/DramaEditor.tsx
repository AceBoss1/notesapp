"use client";
import Link from "@/components/IntentLink";
import { useRouter, useSearchParams } from "next/navigation";
import { useDramaHref } from "./links";
import { useEffect, useRef, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { streamPlayer } from "@/lib/media-rules";
import { DRAMA_AGES, DRAMA_GENRES, NANA_STORY_RULE, DRAMA_LANGUAGES, DRAMA_LIMITS, DRAMA_SCRIPT_MAX, DRAMA_VIDEO_MAX_SECONDS, DRAMA_VOICES, type DramaAge, type DramaAssist, type DramaCard, type DramaEpisode, type DramaScene, type DramaSeries, type DramaVoice, DRAMA_SEASONS_MAX, DRAMA_SAYINGS_MAX, DRAMA_TAGS_MAX, DRAMA_TAG_LEN, DRAMA_SCENE_SAYINGS_MAX, type DramaSaying, cleanMusic, moveItem, pasteEpisode, sceneSummary } from "@/lib/drama";
import { asWebp } from "@/lib/upload";
import { BED_LABEL, SOUNDS, panelScript, readSeconds, sceneThemes } from "@/lib/drama-voice";

// The NotesDrama editor: everything Nana wrote is editable, and Nana can be asked again at any level. Hybrid on purpose: write a scene
// yourself and ask Nana to fill the rest, or let her write it all and polish the lines. Each scene can be drawn (Cloudflare Workers AI),
// or the creator uploads their own picture or clip for it, and their own cover; anything uploaded can be deleted again.
type ImageTarget = { kind: "cover" } | { kind: "image"; episode: number; scene: number } | { kind: "episode-cover"; episode: number };
type MediaTarget = ImageTarget | { kind: "scene-video"; episode: number; scene: number } | { kind: "episode-video"; episode: number };
const AGE_LABEL: Record<DramaAge, string> = { child: "Child", young: "Young", adult: "Adult", old: "Older" };
const SOUND_LABEL: Record<string, string> = { ...BED_LABEL, none: "No theme" };
// What "pick for me" would play for scene j: the same theme the player picks, as if the writer hadn't chosen one here.
const autoTheme = (scenes: DramaScene[], j: number) => sceneThemes(scenes.map((s, k) => (k === j ? { ...s, sound: undefined } : s)))[j];
const input = "w-full rounded-xl border border-white/15 bg-black/40 p-2 text-sm text-white placeholder:text-white/30";
const small = "rounded-full border border-white/20 px-3 py-1 text-xs text-white/80 disabled:opacity-40";
const NANA_ASKS: { level: Exclude<DramaAssist, "none">; label: string; confirm?: string }[] = [
  { level: "fill", label: "Fill the gaps" },
  { level: "polish", label: "Polish the lines" },
  { level: "outline", label: "Re-outline episodes", confirm: "Nana will rewrite the characters and every episode's title and hook. Your scenes stay. Go ahead?" },
  { level: "full", label: "Rewrite it all", confirm: "Nana will rewrite the whole series from your idea, replacing what's here (pictures stay with their scenes). Go ahead?" },
];

export default function DramaEditor({ id }: { id: string }) {
  const href = useDramaHref();
  const user = useAuthUser();
  const router = useRouter();
  const params = useSearchParams();
  const [s, setS] = useState<DramaSeries | null>(null);
  const [tagText, setTagText] = useState<string | null>(null); // the tags box as typed, so a comma can be typed before the next tag
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(params.get("notice") ?? "");
  const [error, setError] = useState("");
  const [paste, setPaste] = useState<{ ep: number; text: string } | null>(null); // "Paste full episode" box
  const [breakdown, setBreakdown] = useState<number | null>(null); // which episode's scene breakdown is open
  const preview = useRef<HTMLAudioElement | null>(null); // "Play this part" of the background music
  const [previewing, setPreviewing] = useState(false);
  // The last thing removed, to put back (Adams, 15 Dec 2026: "The way it is displayed just made me delete a line and there's no undo").
  const [undo, setUndo] = useState<{ what: string; put: (x: DramaSeries) => void; at: number } | null>(null);
  useEffect(() => { if (!undo) return; const t = setTimeout(() => setUndo(null), 15_000); return () => clearTimeout(t); }, [undo]);
  useEffect(() => () => { preview.current?.pause(); }, []);
  // Songs offered as background music (NotesApp Sounds: our instrumentals and artists' songs they opted in).
  type MusicOption = { id: string; title: string; artist: string; by: string; src: string; length: number };
  const [songs, setSongs] = useState<MusicOption[]>([]);
  useEffect(() => {
    fetch("/api/drama?music=1").then((r) => (r.ok ? r.json() : { songs: [] })).then((j: { songs?: MusicOption[] }) => setSongs(j.songs ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (user) jobsApi<{ series: DramaSeries; mine: boolean }>(user, `/api/drama?id=${encodeURIComponent(id)}&edit=1`)
      .then((j) => (j.mine ? setS(j.series) : setError("Only the series' creator can edit it."))).catch((e: Error) => setError(e.message));
  }, [id, user]);

  if (user === undefined) return <p className="text-sm text-white/60">Loading…</p>;
  if (!user) return <p className="text-white/80"><Link href={`/login?next=/drama/studio/${id}`} className="text-[#d8b45a] underline">Sign in</Link> to edit.</p>;
  if (error && !s) return <p className="text-sm text-red-300">{error}</p>;
  if (!s) return <p className="text-sm text-white/60">Loading…</p>;

  const edit = (f: (x: DramaSeries) => DramaSeries) => { setS((x) => (x ? f(structuredClone(x)) : x)); setDirty(true); };
  const run = async <T extends { series?: DramaSeries; notice?: string; left?: number }>(label: string, body: Record<string, unknown>, saveFirst = true) => {
    setBusy(label); setError(""); setNote("");
    try {
      if (saveFirst && dirty) { const saved = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "save", id, series: s }); setS(saved.series); setDirty(false); }
      const j = await jobsApi<T>(user, "/api/drama", { id, ...body });
      if (j.series) { setS(j.series); setDirty(false); }
      if (j.notice) setNote(j.notice);
      if (typeof j.left === "number") setNote(`${body.cover === true ? "Episode cover" : "Scene"} drawn. ${j.left} pictures left today.`);
      return j;
    } catch (e) { setError((e as Error).message); return null; } finally { setBusy(""); }
  };
  // A finished episode: the length is read in the browser, Stream gives a one-time address, the file goes straight there, then we say it's done.
  const uploadVideo = async (ep: number, file: File, sc?: number) => {
    setBusy(sc === undefined ? `video-${ep}` : `clip-${ep}-${sc}`); setError(""); setNote("");
    try {
      if (dirty) { const saved = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "save", id, series: s }); setS(saved.series); setDirty(false); }
      const durationSec = await new Promise<number>((ok, bad) => {
        const v = document.createElement("video"); v.preload = "metadata";
        v.onloadedmetadata = () => { ok(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => bad(new Error("That file doesn't look like a video we can play."));
        v.src = URL.createObjectURL(file);
      });
      if (durationSec > DRAMA_VIDEO_MAX_SECONDS + 1) throw new Error(`An episode can be up to ${DRAMA_VIDEO_MAX_SECONDS / 60} minutes. Split it into two episodes.`);
      const start = await jobsApi<{ uploadId: string; uploadURL: string }>(user, "/api/drama", { action: "video-start", id, episode: ep, ...(sc === undefined ? {} : { scene: sc }), durationSec, size: file.size, name: file.name });
      const form = new FormData(); form.append("file", file);
      const up = await fetch(start.uploadURL, { method: "POST", body: form });
      if (!up.ok) throw new Error("The upload didn't finish. Check your connection and try again.");
      const done = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "video-done", uploadId: start.uploadId });
      setS(done.series); setNote(`${sc === undefined ? `Episode ${ep + 1}` : `The clip for scene ${sc + 1}`} uploaded. It may take a minute to be ready to play.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  // The creator's own picture, for the cover or a scene: made smaller in the browser, sent straight to storage, then checked and added.
  const uploadImage = async (target: ImageTarget, original: File, label: string) => {
    setBusy(label); setError(""); setNote("");
    try {
      if (!original.type.startsWith("image/")) throw new Error("That file isn't a picture. Use a JPEG, PNG or WebP.");
      if (dirty) { const saved = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "save", id, series: s }); setS(saved.series); setDirty(false); }
      const file = await asWebp(original, "poster");
      const start = await jobsApi<{ uploadId: string; uploadUrl: string }>(user, "/api/drama", { action: "image-start", id, target, type: file.type, size: file.size });
      const put = await fetch(start.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
      if (!put.ok) throw new Error("The upload didn't finish. Check your connection and try again.");
      const done = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "image-done", uploadId: start.uploadId });
      setS(done.series); setNote(target.kind === "cover" ? "Cover uploaded." : target.kind === "episode-cover" ? `Cover added to episode ${target.episode + 1}.` : `Picture added to scene ${target.scene + 1}.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  const removeMedia = (target: MediaTarget, what: string, label: string) => confirm(`Delete ${what}? It is removed for good.`) && run(label, { action: "media-remove", target });
  const imageInput = (target: ImageTarget, label: string, text: string) => (
    <label className={`${small} cursor-pointer`}>
      {busy === label ? "Uploading…" : text}
      <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/gif" className="hidden" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadImage(target, f, label); }} />
    </label>
  );
  const scene = (ep: number, sc: number, f: (x: DramaScene) => void) => edit((x) => { f(x.episodes[ep].scenes[sc]); return x; });
  const episode = (ep: number, f: (x: DramaEpisode) => void) => edit((x) => { f(x.episodes[ep]); return x; });
  const moveScene = (ep: number, from: number, to: number) => episode(ep, (x) => { x.scenes = moveItem(x.scenes, from, to); });
  const addSceneAt = (ep: number, at: number) => episode(ep, (x) => { x.scenes.splice(at, 0, { setting: "", action: "", lines: [] }); });
// Removes something and offers to put it back: `put` adds it again where it was (or at the end if the list got shorter meanwhile).
  const removeWithUndo = (what: string, take: (x: DramaSeries) => void, put: (x: DramaSeries) => void) => {
    edit((x) => { take(x); return x; });
    setUndo({ what, put, at: Date.now() });
  };
  const putBack = <T,>(list: T[] | undefined, at: number, item: T) => { if (list) list.splice(Math.min(at, list.length), 0, structuredClone(item)); };
  const removeLine = (i: number, j: number, k: number) => {
    const item = s.episodes[i].scenes[j].lines[k];
    removeWithUndo(`Line ${k + 1} of scene ${j + 1}`, (x) => { x.episodes[i].scenes[j].lines.splice(k, 1); }, (x) => putBack(x.episodes[i]?.scenes[j]?.lines, k, item));
  };
  const removeScene = (i: number, j: number) => {
    const item = s.episodes[i].scenes[j];
    removeWithUndo(`Scene ${j + 1} of episode ${i + 1}`, (x) => { x.episodes[i].scenes.splice(j, 1); }, (x) => putBack(x.episodes[i]?.scenes, j, item));
  };
  const sayingRows = (list: DramaSaying[], change: (f: (l: DramaSaying[]) => void) => void, remove: (k: number) => void, max: number) => (
    <div className="space-y-2">
      {list.map((w, k) => (
        <div key={k} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
          <input className={input} placeholder="Word" aria-label="Word" value={w.word} maxLength={40} onChange={(e) => change((l) => { l[k].word = e.target.value; })} />
          <input className={input} placeholder="Say it like" aria-label="Say it like" value={w.say} maxLength={80} onChange={(e) => change((l) => { l[k].say = e.target.value; })} />
          <button className={small} aria-label={`Remove ${w.word || "word"}`} onClick={() => remove(k)}>Remove</button>
        </div>
      ))}
      {list.length < max && <button className={small} onClick={() => change((l) => { l.push({ word: "", say: "" }); })}>+ Word</button>}
    </div>
  );
  const goToScene = (ep: number, sc: number) => document.getElementById(`scene-${ep}-${sc}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const mmss = (n: number) => `${Math.floor(n / 60)}:${String(Math.round(n) % 60).padStart(2, "0")}`;
  const stopPreview = () => { preview.current?.pause(); setPreviewing(false); };
  const playPreview = () => {
    const m = s.music, src = m?.src ?? songs.find((o) => o.id === m?.song)?.src;
    if (!m || !src) return;
    preview.current?.pause();
    const el = new Audio(src);
    el.volume = 0.6; el.currentTime = m.from;
    el.addEventListener("timeupdate", () => { if (el.currentTime >= m.to - 0.15) el.currentTime = m.from; });
    preview.current = el; setPreviewing(true);
    void el.play().catch(() => setPreviewing(false));
  };
  const setMusic = (v: unknown) => { stopPreview(); edit((x) => ({ ...x, music: cleanMusic(v) })); };
  const layOut = (ep: number) => {
    if (!paste) return;
    const had = s.episodes[ep]?.scenes.length ?? 0;
    if (had && !confirm(`Replace episode ${ep + 1}'s ${had} ${had === 1 ? "scene" : "scenes"} with the pasted episode?`)) return;
    const r = pasteEpisode(s, ep, paste.text);
    if (!r) { setError("I couldn't find any scenes in that text. Paste the whole episode as you wrote it."); return; }
    edit(() => r.story); setPaste(null); setError(""); setBreakdown(ep);
    setNote(`Episode ${ep + 1} laid out as you wrote it: ${r.scenes} scenes${r.added ? `, ${r.added} new ${r.added === 1 ? "character" : "characters"}` : ""}. Check who says each line, then press Save.`);
  };

  return (
    <div className="space-y-8 pb-24">
      {s.nanaAssisted && <p className="rounded-2xl border border-[#d8b45a]/30 bg-[#d8b45a]/10 p-3 text-xs text-white/75"><strong className="text-[#e8cf8a]">Developed with Nana: NotesDrama only.</strong> {NANA_STORY_RULE}</p>}
      <div className="sticky top-16 z-10 -mx-4 flex flex-wrap items-center gap-2 border-b border-white/10 bg-[#0b0505]/95 px-4 py-3 backdrop-blur">
        <button disabled={!!busy || !dirty} onClick={() => run("save", { action: "save", series: s }, false)} className="rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black disabled:opacity-40">{busy === "save" ? "Saving…" : dirty ? "Save" : "Saved"}</button>
        <span className="text-xs text-white/40">Ask Nana:</span>
        {NANA_ASKS.map((a) => (
          <button key={a.level} disabled={!!busy} className={small} onClick={() => (!a.confirm || confirm(a.confirm)) && (s.nanaRuleAcceptedAt || confirm(`NotesDrama story rule\n\n${NANA_STORY_RULE}\n\nAgree and ask Nana?`)) && run(a.level, { action: "develop", level: a.level, agree: true })}>
            {busy === a.level ? "Nana is writing…" : a.label}
          </button>
        ))}
        <span className="flex-1" />
        <Link href={href(`/drama/${id}`)} className={small}>Preview</Link>
        <button disabled={!!busy} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
          onClick={() => run("publish", { action: s.status === "published" ? "unpublish" : "publish" })}>
          {s.status === "published" ? "Unpublish" : "Publish"}
        </button>
      </div>
      {note && <p className="rounded-xl bg-[#d8b45a]/10 p-3 text-sm text-[#e8cf8a]">{note}</p>}
      {error && <p className="rounded-xl bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

      <section className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-white/70 sm:col-span-2">Title
          <input className={input} value={s.title} maxLength={DRAMA_LIMITS.title} onChange={(e) => edit((x) => ({ ...x, title: e.target.value }))} />
        </label>
        <label className="text-sm text-white/70 sm:col-span-2">Logline
          <textarea className={input} rows={2} value={s.logline} maxLength={DRAMA_LIMITS.logline} onChange={(e) => edit((x) => ({ ...x, logline: e.target.value }))} />
        </label>
        <label className="text-sm text-white/70">Genre
          <select className={`${input} capitalize`} value={s.genre} onChange={(e) => edit((x) => ({ ...x, genre: e.target.value as DramaSeries["genre"] }))}>
            {DRAMA_GENRES.map((g) => <option key={g}>{g}</option>)}
          </select>
        </label>
        <label className="text-sm text-white/70">Language
          <select className={input} value={s.language} onChange={(e) => edit((x) => ({ ...x, language: e.target.value as DramaSeries["language"] }))}>
            {Object.entries(DRAMA_LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        {/* Tags (Adams, 17 Dec 2026: sample looks): shown on the player's Synopsis tab, and used by search and More like this. */}
        <label className="text-sm text-white/70 sm:col-span-2">Tags <span className="text-white/40">(up to {DRAMA_TAGS_MAX}, separated by commas, like revenge, Lagos, slow burn)</span>
          <input className={input} value={tagText ?? (s.tags ?? []).join(", ")} maxLength={DRAMA_TAGS_MAX * (DRAMA_TAG_LEN + 2)} data-tags-input
            onChange={(e) => { const v = e.target.value; setTagText(v); edit((x) => ({ ...x, tags: v.split(",").map((t) => t.replace(/^#+/, "").trim().slice(0, DRAMA_TAG_LEN)).filter(Boolean).slice(0, DRAMA_TAGS_MAX) })); }} />
        </label>
      </section>

      <section className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 p-4">
        <div className="relative aspect-[9/16] w-24 shrink-0 overflow-hidden rounded-xl bg-[#2a0b0b]">
          {s.cover
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={s.cover} alt="Cover" className="h-full w-full object-cover" />
            : <span className="absolute inset-0 grid place-items-center p-2 text-center text-[11px] text-white/40">No cover yet</span>}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <h2 className="font-semibold text-white">Cover</h2>
          <p className="text-xs text-white/50">{s.coverMine ? "Your own cover." : "Upload your own poster, or the first scene picture is used."}</p>
          <div className="flex flex-wrap gap-2">
            {imageInput({ kind: "cover" }, "cover", s.coverMine ? "Replace cover" : "Upload cover")}
            {s.coverMine && <button className={small} disabled={!!busy} onClick={() => removeMedia({ kind: "cover" }, "your cover", "cover-remove")}>{busy === "cover-remove" ? "Deleting…" : "Delete cover"}</button>}
          </div>
        </div>
      </section>

      <SeasonPicker s={s} busy={busy} load={() => jobsApi<{ series: DramaCard[] }>(user, "/api/drama?mine=1").then((j) => j.series)}
        onSet={(of, season) => run("season", { action: "season", of, season }).then((j) => { if (j) setNote(of ? `This is now Season ${season}. Viewers find it under Season 1.` : "This is a drama of its own again."); })} />

      <section className="rounded-2xl border border-white/10 p-4">
        <h2 className="font-semibold text-white">Parts and unlocking</h2>
        <p className="mt-1 text-xs text-white/50">Your episodes are split into 10 parts. Part 1 is free. After that, viewers unlock each episode with short ads (1 in part 2, then 3, 6, 10…, one new part a day), or pay to unlock an episode or a whole part at your prices.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-white/70">Price of one episode (₦)
            <input type="number" min={0} max={5000} step={50} className={input} value={(s.prices?.episodeKobo ?? 10000) / 100}
              onChange={(e) => edit((x) => ({ ...x, prices: { ...x.prices, episodeKobo: Math.round(Number(e.target.value) || 0) * 100 } }))} />
          </label>
          <label className="text-sm text-white/70">Price of a whole part (₦, empty: 20% off its episodes)
            <input type="number" min={0} max={5000} step={50} className={input} value={s.prices?.partKobo ? s.prices.partKobo / 100 : ""}
              onChange={(e) => edit((x) => ({ ...x, prices: { episodeKobo: x.prices?.episodeKobo ?? 10000, ...(Number(e.target.value) > 0 ? { partKobo: Math.round(Number(e.target.value)) * 100 } : {}) } }))} />
          </label>
        </div>
      </section>

      <section>
        <h2 className="font-semibold text-white">Characters</h2>
        <p className="text-xs text-white/50">&ldquo;Look&rdquo; keeps each character the same in every picture. Voice and age pick who reads their lines in Listen mode.</p>
        <div className="mt-3 space-y-2">
          {s.characters.map((c, i) => (
            <div key={i} className="grid gap-2 rounded-2xl border border-white/10 p-3 sm:grid-cols-[1fr_1.5fr_2fr_auto_auto_auto]">
              <input className={input} placeholder="Name" value={c.name} maxLength={DRAMA_LIMITS.name} onChange={(e) => edit((x) => { x.characters[i].name = e.target.value; return x; })} />
              <input className={input} placeholder="Role" value={c.role} onChange={(e) => edit((x) => { x.characters[i].role = e.target.value; return x; })} />
              <input className={input} placeholder="Look (age, hair, clothes)" value={c.look} onChange={(e) => edit((x) => { x.characters[i].look = e.target.value; return x; })} />
              <select className={input} aria-label={`${c.name || "Character"}'s voice`} value={c.voice ?? ""} onChange={(e) => edit((x) => { const v = e.target.value as DramaVoice | ""; if (v) x.characters[i].voice = v; else delete x.characters[i].voice; return x; })}>
                <option value="">Voice: guess</option>
                {DRAMA_VOICES.map((v) => <option key={v} value={v}>{v === "male" ? "Male voice" : "Female voice"}</option>)}
              </select>
              <select className={input} aria-label={`${c.name || "Character"}'s age`} value={c.age ?? ""} onChange={(e) => edit((x) => { const v = e.target.value as DramaAge | ""; if (v) x.characters[i].age = v; else delete x.characters[i].age; return x; })}>
                <option value="">Age: guess</option>
                {DRAMA_AGES.map((a) => <option key={a} value={a}>{AGE_LABEL[a]}</option>)}
              </select>
              <button className={small} onClick={() => { const item = s.characters[i]; removeWithUndo(item.name || "The character", (x) => { x.characters.splice(i, 1); }, (x) => putBack(x.characters, i, item)); }}>Remove</button>
            </div>
          ))}
          {s.characters.length < DRAMA_LIMITS.characters && <button className={small} onClick={() => edit((x) => { x.characters.push({ name: "", role: "", look: "" }); return x; })}>+ Character</button>}
        </div>
      </section>

      <section>
        <h2 className="font-semibold text-white">How to say words</h2>
        <p className="text-xs text-white/50">Names and words the voices get wrong, for the whole series. Write them the way they sound in English (Unilag → yoo-nee-lag, agbada → ah-gbah-dah). Only Listen mode uses them: the words on screen stay as you wrote them. Common Nigerian names and words are already known, and each scene can add its own below.</p>
        <div className="mt-3">
          {sayingRows(s.sayings ?? [], (f) => edit((x) => { f((x.sayings ??= [])); return x; }), (k) => {
            const item = s.sayings![k];
            removeWithUndo(`"${item.word || "Word"}"`, (x) => { x.sayings?.splice(k, 1); }, (x) => putBack((x.sayings ??= []), k, item));
          }, DRAMA_SAYINGS_MAX)}
        </div>
      </section>

      <section>
        <h2 className="font-semibold text-white">Background music</h2>
        <p className="text-xs text-white/50">Soft music that loops under the voices in Listen mode. Pick a song from NotesApp Sounds and the part of it that plays. The song is credited at the end of your series, and its artist gets their share.</p>
        <select className={`${input} mt-3`} value={s.music?.song ?? ""} onChange={(e) => {
          const o = songs.find((x) => x.id === e.target.value);
          setMusic(o ? { song: o.id, from: 0, to: o.length, title: o.title, artist: o.artist, by: o.by, src: o.src, length: o.length } : null);
        }}>
          <option value="">No music</option>
          {s.music && !songs.some((o) => o.id === s.music!.song) && <option value={s.music.song}>{s.music.title ?? s.music.song}</option>}
          {songs.map((o) => <option key={o.id} value={o.id}>{o.title} · {o.artist} ({mmss(o.length)})</option>)}
        </select>
        {s.music && (() => {
          const m = s.music, len = m.length ?? songs.find((o) => o.id === m.song)?.length ?? Math.max(m.to, 60);
          return (
            <div className="mt-3 space-y-2 rounded-2xl border border-white/10 p-3 text-sm text-white/70">
              <label className="block">Starts at {mmss(m.from)}
                <input type="range" className="block w-full" min={0} max={len} step={1} value={m.from} onChange={(e) => setMusic({ ...m, from: Number(e.target.value), to: Math.max(m.to, Number(e.target.value) + 5) })} />
              </label>
              <label className="block">Ends at {mmss(m.to)}
                <input type="range" className="block w-full" min={0} max={len} step={1} value={m.to} onChange={(e) => setMusic({ ...m, to: Number(e.target.value), from: Math.min(m.from, Number(e.target.value) - 5) })} />
              </label>
              <p className="text-xs text-white/50">This part ({mmss(m.to - m.from)}) plays again and again, quietly, under every scene.</p>
              <button className={small} onClick={() => (previewing ? stopPreview() : playPreview())}>{previewing ? "Stop" : "Play this part"}</button>
            </div>
          );
        })()}
      </section>

      {s.episodes.map((ep, i) => (
        <section key={i} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#d8b45a]">Episode {i + 1}</span>
            <span className="flex-1" />
            <button className={small} onClick={() => { if (!confirm(`Remove episode ${i + 1}?`)) return; const item = s.episodes[i]; removeWithUndo(`Episode ${i + 1}`, (x) => { x.episodes.splice(i, 1); }, (x) => putBack(x.episodes, i, item)); }}>Remove episode</button>
          </div>
          <input className={`${input} mt-2`} placeholder="Episode title" value={ep.title} onChange={(e) => episode(i, (x) => { x.title = e.target.value; })} />
          {/* The episode's own cover (Adams, 15 Dec 2026: "Episodes do not have anywhere to generate or upload image for episode
              cover"): on its tile in the episode list, behind its scenes that have no picture, and on links when the episode is shared. */}
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-white/15 p-3" data-episode-cover-row={i}>
            <div className="relative aspect-[4/5] w-20 shrink-0 overflow-hidden rounded-xl bg-black/40">
              {ep.cover
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={ep.cover} alt={`Episode ${i + 1} cover`} className="h-full w-full object-cover" />
                : <span className="absolute inset-0 grid place-items-center p-1 text-center text-[10px] text-white/40">No episode cover</span>}
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs text-white/50">{ep.cover ? (ep.coverMine ? "Your own episode cover." : "Drawn by Nana.") : "Upload a picture for this episode, or have Nana draw one from its title and first scene."}</p>
              <div className="flex flex-wrap gap-2">
                {imageInput({ kind: "episode-cover", episode: i }, `ep-cover-${i}`, ep.cover ? "Replace cover" : "Upload cover")}
                <button className={small} disabled={!!busy} onClick={() => run(`ep-draw-${i}`, { action: "draw", episode: i, cover: true })}>{busy === `ep-draw-${i}` ? "Drawing…" : ep.cover && !ep.coverMine ? "Redraw cover" : "Draw cover"}</button>
                {ep.cover && <button className={small} disabled={!!busy} onClick={() => removeMedia({ kind: "episode-cover", episode: i }, `episode ${i + 1}'s cover`, `ep-cover-remove-${i}`)}>{busy === `ep-cover-remove-${i}` ? "Deleting…" : "Delete cover"}</button>}
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-white/15 p-3">
            {ep.video
              ? <iframe src={streamPlayer(ep.video)} title={`Episode ${i + 1}`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="aspect-[9/16] w-28 rounded-xl border-0 bg-black" />
              : <span className="text-xs text-white/50">Have this episode on video? Upload it (up to {DRAMA_VIDEO_MAX_SECONDS / 60} minutes). Scenes below are then optional.</span>}
            <label className={`${small} cursor-pointer`}>
              {busy === `video-${i}` ? "Uploading…" : ep.video ? "Replace video" : "Upload video"}
              <input type="file" accept="video/*" className="hidden" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadVideo(i, f); }} />
            </label>
            {ep.video && <button className={small} disabled={!!busy} onClick={() => removeMedia({ kind: "episode-video", episode: i }, `episode ${i + 1}'s video`, `video-remove-${i}`)}>{busy === `video-remove-${i}` ? "Deleting…" : "Delete video"}</button>}
          </div>
          {paste?.ep === i ? (
            <div className="mt-3 rounded-2xl border border-white/15 p-3">
              <p className="text-xs text-white/60">Paste the whole episode as you wrote it: a story with the speech in &ldquo;quotes&rdquo;, or a script with NAME: lines. Every scene is kept, word for word{ep.scenes.length ? ", and it replaces the scenes below with their pictures" : ""}. Nothing changes for viewers until you press Save.</p>
              <textarea className={`${input} mt-2 min-h-48`} maxLength={DRAMA_SCRIPT_MAX} placeholder="Paste the full episode here" value={paste.text} onChange={(e) => setPaste({ ep: i, text: e.target.value })} />
              <div className="mt-2 flex gap-2">
                <button className={small} disabled={paste.text.trim().length < 40} onClick={() => layOut(i)}>Lay it out</button>
                <button className={small} onClick={() => setPaste(null)}>Cancel</button>
              </div>
            </div>
          ) : <button className={`${small} mt-3`} disabled={!!busy} onClick={() => setPaste({ ep: i, text: "" })}>Paste full episode</button>}
          {ep.scenes.length > 0 && (() => {
            const minutes = Math.max(1, Math.round(ep.scenes.reduce((n, sc) => n + readSeconds(panelScript(sc, s.characters, s.sayings ?? [])), 0) / 60));
            const open = breakdown === i;
            return (
              <div className="mt-3 rounded-2xl border border-white/10 p-3">
                <button className="flex w-full items-center gap-2 text-left text-sm text-white/80" onClick={() => setBreakdown(open ? null : i)} aria-expanded={open}>
                  <span className="font-semibold">Scene breakdown</span>
                  <span className="text-xs text-white/50">{ep.scenes.length} {ep.scenes.length === 1 ? "scene" : "scenes"} · about {minutes} min to listen</span>
                  <span className="flex-1" /><span className="text-xs text-white/50">{open ? "Hide" : "Show"}</span>
                </button>
                {open && <ol className="mt-3 space-y-2">
                  {ep.scenes.map((sc, j) => {
                    const sum = sceneSummary(sc);
                    return (
                      <li key={j} className="flex flex-wrap items-start gap-2 rounded-xl bg-white/[0.03] p-2 text-xs">
                        <select aria-label={`Scene ${j + 1} position`} className="rounded-lg border border-white/15 bg-black/40 p-1 text-white" value={j} disabled={!!busy} onChange={(e) => moveScene(i, j, Number(e.target.value))}>
                          {ep.scenes.map((_, k) => <option key={k} value={k}>{k + 1}</option>)}
                        </select>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-white/85">{sum.place || "No place or time yet"}</p>
                          {sum.glimpse && <p className="text-white/60">{sum.glimpse}</p>}
                          <p className="text-white/40">{sum.who.length ? sum.who.join(", ") : "No speakers"} · {sum.lines} {sum.lines === 1 ? "line" : "lines"}{sc.image || sc.video ? " · has a picture" : ""}</p>
                        </div>
                        <div className="flex gap-1">
                          <button className={small} aria-label={`Move scene ${j + 1} up`} disabled={!!busy || j === 0} onClick={() => moveScene(i, j, j - 1)}>↑</button>
                          <button className={small} aria-label={`Move scene ${j + 1} down`} disabled={!!busy || j === ep.scenes.length - 1} onClick={() => moveScene(i, j, j + 1)}>↓</button>
                          <button className={small} onClick={() => goToScene(i, j)}>Edit</button>
                          {ep.scenes.length < DRAMA_LIMITS.scenes && <button className={small} aria-label={`Add a scene after scene ${j + 1}`} disabled={!!busy} onClick={() => addSceneAt(i, j + 1)}>+ After</button>}
                        </div>
                      </li>
                    );
                  })}
                </ol>}
              </div>
            );
          })()}
          <div className="mt-3 space-y-3">
            {ep.scenes.map((sc, j) => (
              <div key={j} id={`scene-${i}-${j}`} className="scroll-mt-20 grid gap-3 rounded-2xl border border-white/10 p-3 sm:grid-cols-[120px_1fr]">
                <div className="relative aspect-[9/16] w-28 overflow-hidden rounded-xl bg-[#2a0b0b] sm:w-full">
                  {sc.video
                    ? <iframe src={streamPlayer(sc.video)} title={`Scene ${j + 1} clip`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="h-full w-full border-0 bg-black" />
                    : sc.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={sc.image} alt="" className="h-full w-full object-cover" />
                    : <span className="absolute inset-0 grid place-items-center p-2 text-center text-[11px] text-white/40">No picture yet</span>}
                </div>
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs text-white/50">Scene {j + 1}</span>
                    <span className="flex-1" />
                    <button className={small} aria-label={`Move scene ${j + 1} up`} disabled={!!busy || j === 0} onClick={() => moveScene(i, j, j - 1)}>↑</button>
                    <button className={small} aria-label={`Move scene ${j + 1} down`} disabled={!!busy || j === ep.scenes.length - 1} onClick={() => moveScene(i, j, j + 1)}>↓</button>
                    {ep.scenes.length < DRAMA_LIMITS.scenes && <button className={small} disabled={!!busy} onClick={() => addSceneAt(i, j + 1)}>+ Scene after</button>}
                    <button className={small} onClick={() => removeScene(i, j)}>Remove scene</button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button className={small} disabled={!!busy} onClick={() => run(`draw-${i}-${j}`, { action: "draw", episode: i, scene: j })}>{busy === `draw-${i}-${j}` ? "Drawing…" : sc.image ? "Redraw" : "Draw scene"}</button>
                    {imageInput({ kind: "image", episode: i, scene: j }, `img-${i}-${j}`, sc.image ? "Replace picture" : "Upload picture")}
                    {sc.image && <button className={small} disabled={!!busy} onClick={() => removeMedia({ kind: "image", episode: i, scene: j }, `scene ${j + 1}'s picture`, `img-remove-${i}-${j}`)}>{busy === `img-remove-${i}-${j}` ? "Deleting…" : "Delete picture"}</button>}
                    <label className={`${small} cursor-pointer`}>
                      {busy === `clip-${i}-${j}` ? "Uploading…" : sc.video ? "Replace clip" : "Upload clip"}
                      <input type="file" accept="video/*" className="hidden" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadVideo(i, f, j); }} />
                    </label>
                    {sc.video && <button className={small} disabled={!!busy} onClick={() => removeMedia({ kind: "scene-video", episode: i, scene: j }, `scene ${j + 1}'s clip`, `clip-remove-${i}-${j}`)}>{busy === `clip-remove-${i}-${j}` ? "Deleting…" : "Delete clip"}</button>}
                    <select className="rounded-full border border-white/20 bg-black/40 px-2 py-1 text-xs text-white/80" aria-label={`Scene ${j + 1} theme`} value={sc.sound ?? ""} onChange={(e) => scene(i, j, (x) => { if (e.target.value) x.sound = e.target.value; else delete x.sound; })}>
                      {["", ...SOUNDS].map((k) => <option key={k} value={k}>{k ? SOUND_LABEL[k] ?? k : `Theme: pick for me${autoTheme(ep.scenes, j) ? ` (${SOUND_LABEL[autoTheme(ep.scenes, j)!]})` : ""}`}</option>)}
                    </select>
                  </div>
                  <input className={input} placeholder="Where and when (Lagos, a bus stop at night)" value={sc.setting} onChange={(e) => scene(i, j, (x) => { x.setting = e.target.value; })} />
                  <textarea className={input} rows={2} placeholder="What we see" value={sc.action} onChange={(e) => scene(i, j, (x) => { x.action = e.target.value; })} />
                  {/* A phone shows who and the remove button on one row and the line under them, so nothing runs off the screen (Adams,
                      15 Dec 2026); wider screens keep one row: who, the line, remove. */}
                  {sc.lines.map((l, k) => (
                    <div key={k} data-line className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2 rounded-xl border border-white/10 p-2 sm:grid-cols-[8rem_minmax(0,1fr)_auto] sm:border-0 sm:p-0">
                      <input className={input} placeholder="Who" aria-label={`Who says line ${k + 1}`} list={`cast-${id}`} value={l.who} onChange={(e) => scene(i, j, (x) => { x.lines[k].who = e.target.value; })} />
                      <textarea className={`${input} col-span-2 row-start-2 sm:col-span-1 sm:col-start-2 sm:row-start-1`} rows={l.text.length > 90 ? 3 : l.text.length > 40 ? 2 : 1} placeholder="Line" aria-label={`Line ${k + 1}`} value={l.text} maxLength={DRAMA_LIMITS.line} onChange={(e) => scene(i, j, (x) => { x.lines[k].text = e.target.value; })} />
                      <button className={`${small} sm:col-start-3 sm:row-start-1`} aria-label={`Remove line ${k + 1}`} onClick={() => removeLine(i, j, k)}>Remove</button>
                    </div>
                  ))}
                  {sc.lines.length < DRAMA_LIMITS.lines && <button className={small} onClick={() => scene(i, j, (x) => { x.lines.push({ who: "", text: "" }); })}>+ Line</button>}
                  <details className="rounded-xl border border-white/10 p-2" open={!!sc.sayings?.length}>
                    <summary className="cursor-pointer text-xs text-white/60">How to say words in this scene{sc.sayings?.length ? ` (${sc.sayings.length})` : ""}</summary>
                    <p className="my-2 text-xs text-white/40">For this scene only, on top of the series&rsquo; list. Listen mode reads them this way; the words on screen stay as written.</p>
                    {sayingRows(sc.sayings ?? [], (f) => scene(i, j, (x) => { f((x.sayings ??= [])); if (!x.sayings.length) delete x.sayings; }), (k) => {
                      const item = sc.sayings![k];
                      removeWithUndo(`"${item.word || "Word"}" in scene ${j + 1}`, (x) => { const l = x.episodes[i].scenes[j]; l.sayings?.splice(k, 1); if (!l.sayings?.length) delete l.sayings; },
                        (x) => { const l = x.episodes[i]?.scenes[j]; if (l) putBack((l.sayings ??= []), k, item); });
                    }, DRAMA_SCENE_SAYINGS_MAX)}
                  </details>
                </div>
              </div>
            ))}
            {ep.scenes.length < DRAMA_LIMITS.scenes && <button className={small} onClick={() => episode(i, (x) => { x.scenes.push({ setting: "", action: "", lines: [] }); })}>+ Scene</button>}
          </div>
          <label className="mt-3 block text-sm text-white/70">Cliffhanger (the hook that ends the episode)
            <input className={input} value={ep.hook} onChange={(e) => episode(i, (x) => { x.hook = e.target.value; })} />
          </label>
        </section>
      ))}
      {s.episodes.length < DRAMA_LIMITS.episodes && <button className={small} onClick={() => edit((x) => { x.episodes.push({ title: "", hook: "", scenes: [] }); return x; })}>+ Episode</button>}
      <datalist id={`cast-${id}`}>{s.characters.map((c) => <option key={c.name} value={c.name} />)}<option value="Narrator" /></datalist>

      <section className="rounded-2xl border border-white/10 p-4 text-sm text-white/60">
        <p>Viewers can tap <strong className="text-white/80">Listen</strong> to hear every line read, with sounds under each scene. Set each character&rsquo;s voice and age above, and pick &ldquo;Narrator&rdquo; for lines that tell the story.</p>
        <p className="mt-2"><strong className="text-white/80">Coming next:</strong> translations into Pidgin, Yorùbá, Igbo, Hausa, Kiswahili and French.</p>
        <button className="mt-4 text-red-300 underline" disabled={!!busy} onClick={async () => { if (confirm("Delete this series for good?") && (await run("delete", { action: "delete" }, false))) router.push(href("/drama/studio")); }}>Delete series</button>
      </section>
      {undo && (
        <div role="status" data-undo className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-white/15 bg-[#1a0d0d] px-4 py-3 text-sm text-white shadow-xl">
          <span className="flex-1">{undo.what} removed.</span>
          <button className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-black" onClick={() => { const u = undo; setUndo(null); edit((x) => { u.put(x); return x; }); }}>Undo</button>
          <button className="text-white/50" aria-label="Close" onClick={() => setUndo(null)}>×</button>
        </div>
      )}
    </div>
  );
}

// Seasons (owner, 14 Dec 2026): make this series Season 2, 3… of another of the creator's series, so viewers see one drama with a season
// picker and the feed shows Season 1 only. Season 1 is the series the others point at; it needs nothing set.
function SeasonPicker({ s, busy, load, onSet }: { s: DramaSeries; busy: string; load: () => Promise<DramaCard[]>; onSet: (of: string, season: number) => void }) {
  const [mine, setMine] = useState<DramaCard[] | null>(null);
  const [of, setOf] = useState(s.seasonOf ?? "");
  const [n, setN] = useState(s.season ?? 2);
  useEffect(() => { setOf(s.seasonOf ?? ""); setN(s.season ?? 2); }, [s.seasonOf, s.season]);
  useEffect(() => { load().then(setMine).catch(() => setMine([])); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const roots = (mine ?? []).filter((c) => c.id !== s.id && !c.seasonOf);
  const later = (mine ?? []).filter((c) => c.seasonOf === s.id).sort((a, b) => (a.season ?? 0) - (b.season ?? 0));
  const changed = of !== (s.seasonOf ?? "") || (!!of && n !== s.season);
  return (
    <section className="rounded-2xl border border-white/10 p-4">
      <h2 className="font-semibold text-white">Season</h2>
      {later.length > 0
        ? <p className="mt-1 text-sm text-white/70">This is Season 1. Later seasons: {later.map((c) => `Season ${c.season} (${c.title})`).join(", ")}.</p>
        : <>
          <p className="mt-1 text-xs text-white/50">A long drama can be split into seasons of up to {DRAMA_LIMITS.episodes} episodes. Make this series a later season of your Season 1, and viewers see one drama with every season; the feed shows Season 1.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_8rem_auto] sm:items-end">
            <label className="text-sm text-white/70">Season of
              <select className={input} value={of} onChange={(e) => setOf(e.target.value)} disabled={mine === null}>
                <option value="">Not a later season (a drama of its own, or Season 1)</option>
                {roots.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
              </select>
            </label>
            <label className="text-sm text-white/70">Season number
              <input type="number" min={2} max={DRAMA_SEASONS_MAX} className={input} value={n} disabled={!of} onChange={(e) => setN(Math.round(Number(e.target.value)) || 2)} />
            </label>
            <button className={small} disabled={!!busy || !changed} onClick={() => onSet(of, n)}>{busy === "season" ? "Saving…" : "Save season"}</button>
          </div>
        </>}
    </section>
  );
}
