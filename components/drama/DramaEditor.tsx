"use client";
import Link from "@/components/IntentLink";
import { useRouter, useSearchParams } from "next/navigation";
import { useDramaHref } from "./links";
import { useEffect, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { streamPlayer } from "@/lib/media-rules";
import { DRAMA_GENRES, NANA_STORY_RULE, DRAMA_LANGUAGES, DRAMA_LIMITS, DRAMA_VIDEO_MAX_SECONDS, type DramaAssist, type DramaEpisode, type DramaScene, type DramaSeries } from "@/lib/drama";

// The NotesDrama editor: everything Nana wrote is editable, and Nana can be asked again at any level. Hybrid on purpose: write a scene
// yourself and ask Nana to fill the rest, or let her write it all and polish the lines. Each scene can be drawn (Cloudflare Workers AI).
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
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState(params.get("notice") ?? "");
  const [error, setError] = useState("");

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
      if (typeof j.left === "number") setNote(`Scene drawn. ${j.left} pictures left today.`);
      return j;
    } catch (e) { setError((e as Error).message); return null; } finally { setBusy(""); }
  };
  // A finished episode: the length is read in the browser, Stream gives a one-time address, the file goes straight there, then we say it's done.
  const uploadVideo = async (ep: number, file: File) => {
    setBusy(`video-${ep}`); setError(""); setNote("");
    try {
      if (dirty) { const saved = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "save", id, series: s }); setS(saved.series); setDirty(false); }
      const durationSec = await new Promise<number>((ok, bad) => {
        const v = document.createElement("video"); v.preload = "metadata";
        v.onloadedmetadata = () => { ok(v.duration); URL.revokeObjectURL(v.src); }; v.onerror = () => bad(new Error("That file doesn't look like a video we can play."));
        v.src = URL.createObjectURL(file);
      });
      if (durationSec > DRAMA_VIDEO_MAX_SECONDS + 1) throw new Error(`An episode can be up to ${DRAMA_VIDEO_MAX_SECONDS / 60} minutes. Split it into two episodes.`);
      const start = await jobsApi<{ uploadId: string; uploadURL: string }>(user, "/api/drama", { action: "video-start", id, episode: ep, durationSec, size: file.size, name: file.name });
      const form = new FormData(); form.append("file", file);
      const up = await fetch(start.uploadURL, { method: "POST", body: form });
      if (!up.ok) throw new Error("The upload didn't finish. Check your connection and try again.");
      const done = await jobsApi<{ series: DramaSeries }>(user, "/api/drama", { action: "video-done", uploadId: start.uploadId });
      setS(done.series); setNote(`Episode ${ep + 1} uploaded. It may take a minute to be ready to play.`);
    } catch (e) { setError((e as Error).message); } finally { setBusy(""); }
  };
  const scene = (ep: number, sc: number, f: (x: DramaScene) => void) => edit((x) => { f(x.episodes[ep].scenes[sc]); return x; });
  const episode = (ep: number, f: (x: DramaEpisode) => void) => edit((x) => { f(x.episodes[ep]); return x; });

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
      </section>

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
        <p className="text-xs text-white/50">&ldquo;Look&rdquo; keeps each character the same in every picture.</p>
        <div className="mt-3 space-y-2">
          {s.characters.map((c, i) => (
            <div key={i} className="grid gap-2 rounded-2xl border border-white/10 p-3 sm:grid-cols-[1fr_1.5fr_2fr_auto]">
              <input className={input} placeholder="Name" value={c.name} maxLength={DRAMA_LIMITS.name} onChange={(e) => edit((x) => { x.characters[i].name = e.target.value; return x; })} />
              <input className={input} placeholder="Role" value={c.role} onChange={(e) => edit((x) => { x.characters[i].role = e.target.value; return x; })} />
              <input className={input} placeholder="Look (age, hair, clothes)" value={c.look} onChange={(e) => edit((x) => { x.characters[i].look = e.target.value; return x; })} />
              <button className={small} onClick={() => edit((x) => { x.characters.splice(i, 1); return x; })}>Remove</button>
            </div>
          ))}
          {s.characters.length < DRAMA_LIMITS.characters && <button className={small} onClick={() => edit((x) => { x.characters.push({ name: "", role: "", look: "" }); return x; })}>+ Character</button>}
        </div>
      </section>

      {s.episodes.map((ep, i) => (
        <section key={i} className="rounded-3xl border border-white/10 bg-white/[0.03] p-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#d8b45a]">Episode {i + 1}</span>
            <span className="flex-1" />
            <button className={small} onClick={() => confirm(`Remove episode ${i + 1}?`) && edit((x) => { x.episodes.splice(i, 1); return x; })}>Remove episode</button>
          </div>
          <input className={`${input} mt-2`} placeholder="Episode title" value={ep.title} onChange={(e) => episode(i, (x) => { x.title = e.target.value; })} />
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl border border-dashed border-white/15 p-3">
            {ep.video
              ? <iframe src={streamPlayer(ep.video)} title={`Episode ${i + 1}`} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="aspect-[9/16] w-28 rounded-xl border-0 bg-black" />
              : <span className="text-xs text-white/50">Have this episode on video? Upload it (up to {DRAMA_VIDEO_MAX_SECONDS / 60} minutes). Scenes below are then optional.</span>}
            <label className={`${small} cursor-pointer`}>
              {busy === `video-${i}` ? "Uploading…" : ep.video ? "Replace video" : "Upload video"}
              <input type="file" accept="video/*" className="hidden" disabled={!!busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) uploadVideo(i, f); }} />
            </label>
          </div>
          <div className="mt-3 space-y-3">
            {ep.scenes.map((sc, j) => (
              <div key={j} className="grid gap-3 rounded-2xl border border-white/10 p-3 sm:grid-cols-[120px_1fr]">
                <div className="relative aspect-[9/16] w-28 overflow-hidden rounded-xl bg-[#2a0b0b] sm:w-full">
                  {sc.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={sc.image} alt="" className="h-full w-full object-cover" />
                    : <span className="absolute inset-0 grid place-items-center p-2 text-center text-[11px] text-white/40">No picture yet</span>}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-white/50">Scene {j + 1}</span>
                    <span className="flex-1" />
                    <button className={small} disabled={!!busy} onClick={() => run(`draw-${i}-${j}`, { action: "draw", episode: i, scene: j })}>{busy === `draw-${i}-${j}` ? "Drawing…" : sc.image ? "Redraw" : "Draw scene"}</button>
                    <button className={small} onClick={() => episode(i, (x) => { x.scenes.splice(j, 1); })}>Remove</button>
                  </div>
                  <input className={input} placeholder="Where and when (Lagos, a bus stop at night)" value={sc.setting} onChange={(e) => scene(i, j, (x) => { x.setting = e.target.value; })} />
                  <textarea className={input} rows={2} placeholder="What we see" value={sc.action} onChange={(e) => scene(i, j, (x) => { x.action = e.target.value; })} />
                  {sc.lines.map((l, k) => (
                    <div key={k} className="flex gap-2">
                      <input className={`${input} w-28 shrink-0`} placeholder="Who" list={`cast-${id}`} value={l.who} onChange={(e) => scene(i, j, (x) => { x.lines[k].who = e.target.value; })} />
                      <input className={input} placeholder="Line" value={l.text} onChange={(e) => scene(i, j, (x) => { x.lines[k].text = e.target.value; })} />
                      <button className={small} aria-label="Remove line" onClick={() => scene(i, j, (x) => { x.lines.splice(k, 1); })}>×</button>
                    </div>
                  ))}
                  {sc.lines.length < DRAMA_LIMITS.lines && <button className={small} onClick={() => scene(i, j, (x) => { x.lines.push({ who: "", text: "" }); })}>+ Line</button>}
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
        <p><strong className="text-white/80">Coming next:</strong> voices for every line and translations into Pidgin, Yorùbá, Igbo, Hausa, Kiswahili and French.</p>
        <button className="mt-4 text-red-300 underline" disabled={!!busy} onClick={async () => { if (confirm("Delete this series for good?") && (await run("delete", { action: "delete" }, false))) router.push(href("/drama/studio")); }}>Delete series</button>
      </section>
    </div>
  );
}
