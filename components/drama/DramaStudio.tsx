"use client";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { useDramaHref } from "./links";
import { useEffect, useState } from "react";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { looksLikeStory } from "@/lib/drama-prose";
import { ASSIST_LABEL, NANA_STORY_RULE, DRAMA_ASSIST, DRAMA_GENRES, DRAMA_LANGUAGES, DRAMA_LIMITS, DRAMA_SCRIPT_MAX, type DramaAssist, type DramaCard, type DramaSeries, type DramaSource } from "@/lib/drama";
import { listenTime } from "@/lib/drama-voice";
import { HandoverButton, HandoverInbox, type Handovers } from "./DramaHandovers";

// The NotesDrama studio's front: drop an idea, choose how much Nana does, and she builds the series; below it, the creator's own series.
export default function DramaStudio() {
  const href = useDramaHref();
  const user = useAuthUser();
  const router = useRouter();
  const [mine, setMine] = useState<DramaCard[] | null>(null);
  const [idea, setIdea] = useState("");
  const [genre, setGenre] = useState<string>("family");
  const [language, setLanguage] = useState<string>("en");
  const [assist, setAssist] = useState<DramaAssist>("full");
  const [agree, setAgree] = useState(false);
  const [episodes, setEpisodes] = useState(5);
  const [source, setSource] = useState<DramaSource>("idea");
  const [script, setScript] = useState("");
  const [title, setTitle] = useState("");
  const [storyHelp, setStoryHelp] = useState<DramaAssist>("none");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [moved, setMoved] = useState(false); // a whole story pasted into the idea box, moved to "My finished story"

  const [ho, setHo] = useState<Handovers | null>(null);
  const [tick, setTick] = useState(0); // bumped after a hand-over changes, to load both lists again
  useEffect(() => {
    if (user) jobsApi<{ series: DramaCard[] }>(user, "/api/drama?mine=1").then((j) => setMine(j.series)).catch((e: Error) => setError(e.message));
    if (user) jobsApi<Handovers>(user, "/api/drama?handovers=1").then(setHo).catch(() => setHo(null));
  }, [user, tick]);
  const reload = () => setTick((n) => n + 1);

  if (user === undefined) return <p className="text-sm text-white/60">Loading…</p>;
  if (!user) return <p className="text-white/80"><Link href="/login?next=/drama/studio" className="text-[#d8b45a] underline">Sign in</Link> to create a series with Nana.</p>;

  const nanaHelps = source === "idea" ? assist !== "none" : source === "story" && storyHelp !== "none";
  const create = async () => {
    setBusy(true); setError("");
    try {
      const j = await jobsApi<{ series: DramaSeries; notice?: string }>(user, "/api/drama", { action: "create", source, idea, script, title, genre, language, episodes, assist: source === "story" ? storyHelp : source === "video" ? "none" : assist, agree });
      router.push(`/drama/studio/${j.series.id}${j.notice ? `?notice=${encodeURIComponent(j.notice)}` : ""}`);
    } catch (e) { setError((e as Error).message); setBusy(false); }
  };

  return (
    <div className="space-y-10">
      <HandoverInbox user={user} ho={ho} reload={reload} />
      <section className="rounded-3xl border border-white/10 bg-white/5 p-5 sm:p-6">
        <div className="flex flex-wrap gap-2" role="tablist">
          {([["idea", "Idea → Nana"], ["story", "My finished story"], ["video", "My video series"]] as const).map(([k, label]) => (
            <button key={k} role="tab" aria-selected={source === k} onClick={() => setSource(k)}
              className={`rounded-full border px-4 py-1.5 text-sm ${source === k ? "border-[#d8b45a] bg-[#9b1b1b] text-white" : "border-white/20 text-white/70"}`}>{label}</button>
          ))}
        </div>
        {source === "idea" && <>
          <h2 className="mt-5 text-lg font-semibold text-white">Drop your idea</h2>
          <p className="mt-1 text-sm text-white/60">One line is enough: who, where, and what goes wrong. Nana develops the plot, the characters and the scenes, and draws each scene. You can rewrite anything.</p>
          {/* Never cut what's pasted: a whole story goes to "My finished story", where every word is kept (owner, 14 Dec 2026). */}
          <textarea value={idea} rows={4} onChange={(e) => {
            const v = e.target.value;
            if (v.trim().length > DRAMA_LIMITS.idea / 2 && looksLikeStory(v)) { setScript(v); setIdea(""); setSource("story"); setStoryHelp("none"); setMoved(true); return; }
            setIdea(v);
          }}
            placeholder="A Lagos night-shift nurse finds a diary on the bus that predicts tomorrow, and her neighbour wants it back."
            className="mt-4 w-full rounded-2xl border border-white/15 bg-black/40 p-3 text-white placeholder:text-white/30" />
          <p className={`mt-1 text-right text-xs ${idea.length > DRAMA_LIMITS.idea ? "text-red-300" : "text-white/40"}`}>{idea.length.toLocaleString()} / {DRAMA_LIMITS.idea.toLocaleString()}{idea.length > DRAMA_LIMITS.idea ? ". Shorten it, or use “My finished story” for a whole story" : ""}</p>
        </>}
        {source === "story" && <>
          <h2 className="mt-5 text-lg font-semibold text-white">Drop your finished story</h2>
          {moved && <p className="mt-2 rounded-xl bg-[#d8b45a]/10 p-3 text-sm text-[#e8cf8a]">That reads like a whole story, so it&rsquo;s here, where every word and scene is kept. Ideas are for a line or two.</p>}
          <p className="mt-1 text-sm text-white/60">Paste your script or story. It&rsquo;s laid out as you wrote it: &ldquo;Episode 1: …&rdquo; starts an episode, &ldquo;Scene: …&rdquo; or &ldquo;INT./EXT.&rdquo; a scene, &ldquo;NAME: line&rdquo; a line, &ldquo;Hook: …&rdquo; the cliffhanger. A story written as prose, with &ldquo;quoted&rdquo; speech, works too: each speech goes to whoever says it, and the telling becomes what we see.</p>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={DRAMA_LIMITS.title} placeholder="Series title"
            className="mt-4 w-full rounded-xl border border-white/15 bg-black/40 p-2 text-white placeholder:text-white/30" />
          <textarea value={script} onChange={(e) => setScript(e.target.value)} maxLength={DRAMA_SCRIPT_MAX} rows={10}
            placeholder={"Episode 1: The Diary\nScene: Lagos, a bus stop at night\nAda waits under a flickering light.\nADA: Who leaves a diary on a bus?\nHook: The diary already knows her name."}
            className="mt-3 w-full rounded-2xl border border-white/15 bg-black/40 p-3 font-mono text-sm text-white placeholder:text-white/30" />
          <p className="mt-1 text-right text-xs text-white/40">{script.length.toLocaleString()} / {DRAMA_SCRIPT_MAX.toLocaleString()}</p>
        </>}
        {source === "video" && <>
          <h2 className="mt-5 text-lg font-semibold text-white">Upload your finished episodes</h2>
          <p className="mt-1 text-sm text-white/60">Already shot it? Start the series here, then upload each episode (up to 10 minutes each, filmed upright works best) in the editor. Nana isn&rsquo;t needed, but she can still write a summary or hooks if you ask.</p>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={DRAMA_LIMITS.title} placeholder="Series title"
            className="mt-4 w-full rounded-xl border border-white/15 bg-black/40 p-2 text-white placeholder:text-white/30" />
        </>}
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="text-sm text-white/70">Genre
            <select value={genre} onChange={(e) => setGenre(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 p-2 capitalize text-white">
              {DRAMA_GENRES.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          <label className="text-sm text-white/70">Language
            <select value={language} onChange={(e) => setLanguage(e.target.value)} className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 p-2 text-white">
              {Object.entries(DRAMA_LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          {source !== "story" && <label className="text-sm text-white/70">Episodes
            <input type="number" min={1} max={DRAMA_LIMITS.episodes} value={episodes} onChange={(e) => setEpisodes(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-white/15 bg-black/40 p-2 text-white" />
          </label>}
        </div>
        {source === "idea" && <fieldset className="mt-4">
          <legend className="text-sm text-white/70">How much should Nana do?</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {DRAMA_ASSIST.filter((a) => a !== "polish").map((a) => (
              <button key={a} type="button" onClick={() => setAssist(a)}
                className={`rounded-full border px-3 py-1.5 text-sm ${assist === a ? "border-[#d8b45a] bg-[#9b1b1b] text-white" : "border-white/20 text-white/70"}`}>
                {a === "fill" ? "Nana fills what I leave out" : ASSIST_LABEL[a]}
              </button>
            ))}
          </div>
        </fieldset>}
        {source === "story" && <fieldset className="mt-4">
          <legend className="text-sm text-white/70">After it&rsquo;s laid out</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {([["none", "Keep it exactly as I wrote it"], ["fill", "Nana fills the gaps"], ["polish", "Nana polishes my lines"]] as const).map(([a, label]) => (
              <button key={a} type="button" onClick={() => setStoryHelp(a)}
                className={`rounded-full border px-3 py-1.5 text-sm ${storyHelp === a ? "border-[#d8b45a] bg-[#9b1b1b] text-white" : "border-white/20 text-white/70"}`}>{label}</button>
            ))}
          </div>
        </fieldset>}
        {nanaHelps && (
          <label className="mt-4 flex items-start gap-2 rounded-2xl border border-[#d8b45a]/40 bg-[#d8b45a]/10 p-3 text-sm text-white/85">
            <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-1" />
            <span><strong className="text-[#e8cf8a]">NotesDrama story rule.</strong> {NANA_STORY_RULE} <a href="/terms#notesdrama" target="_blank" className="underline">Terms 5h</a></span>
          </label>
        )}
        {error && <p className="mt-3 text-sm text-red-300">{error}</p>}
        <button onClick={create} disabled={busy || (nanaHelps && !agree) || (source === "idea" && ((!idea.trim() && assist !== "none") || idea.length > DRAMA_LIMITS.idea)) || (source === "story" && script.trim().length < 40)}
          className="mt-5 rounded-full bg-[#9b1b1b] px-6 py-2.5 font-semibold text-white disabled:opacity-50">
          {busy ? (source === "idea" && assist !== "none" ? "Nana is writing… (up to a minute)" : "Creating…")
            : source === "story" ? "Lay out my story" : source === "video" ? "Start my video series" : assist === "none" ? "Start a blank series" : "Develop with Nana"}
        </button>
      </section>

      <section>
        <div className="flex items-baseline justify-between"><h2 className="text-lg font-semibold text-white">Your series</h2><Link href={href("/drama/studio/analytics")} className="text-sm text-[#d8b45a] underline">All analytics</Link></div>
        {!mine ? <p className="mt-2 text-sm text-white/60">Loading…</p> : !mine.length ? <p className="mt-2 text-sm text-white/60">None yet.</p> : (
          <ul className="mt-3 divide-y divide-white/10 rounded-2xl border border-white/10">
            {mine.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 p-3">
                {s.cover
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={s.cover} alt="" className="h-16 w-10 rounded-lg object-cover" />
                  : <div className="h-16 w-10 rounded-lg bg-[#3a0d0d]" />}
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-white">{s.title}</p>
                  <p className="text-xs text-white/50">{s.season ? `Season ${s.season} · ` : ""}{s.status === "published" ? "Published" : "Draft"} · {s.episodes} episodes{s.listenSec ? ` · ${listenTime(s.listenSec)}` : ""}{s.views ? ` · ${s.views} views` : ""}</p>
                </div>
                <Link href={href(`/drama/studio/${s.id}`)} className="rounded-full border border-white/20 px-3 py-1 text-sm text-white">Edit</Link>
                <Link href={href(`/drama/${s.id}`)} className="rounded-full border border-white/20 px-3 py-1 text-sm text-white">Watch</Link>
                <Link href={href(`/drama/studio/${s.id}/analytics`)} className="rounded-full border border-[#d8b45a]/50 px-3 py-1 text-sm text-[#e8cf8a]">Analytics</Link>
                <HandoverButton user={user} series={s} offered={!!ho?.outgoing.some((o) => o.seriesId === s.id)} reload={reload} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
