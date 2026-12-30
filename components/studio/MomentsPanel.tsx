"use client";
// The Saved moments tab of Media Live Studio PRO (rules: lib/studio-moments.ts): mark a moment on any camera, find it again, trim or download it,
// and play a list of them in quiet hours. MomentsPanel only draws; Moments brings it the live's cameras and data.
import type { Crop } from "@/lib/studio-crew";
import { croppedTrack } from "./input-link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { capi } from "@/components/community/api";
import { MOMENT_BEFORE_MS, MOMENT_TAGS, NOTE_MAX, REEL_MAX, TAG_MAX, WHERE_MAX, lagosTime, lengthText, momentFile, playsFor, recordedLabel, reelAt, type MomentRow, type StudioReel } from "@/lib/studio-moments";
import type { MomentsView } from "@/lib/studio-moments-server";
import { uploadClip } from "./StudioPanels";
import { ring } from "./StudioShell";
import type { Roller } from "./moment-roller";

const chip = (on: boolean) => `rounded-full px-3 py-1.5 font-ui text-[11px] font-semibold ${ring} ${on ? "bg-white text-ink" : "bg-white/10 text-white/85 hover:bg-white/20"}`;
const go = `rounded-full bg-white px-3 py-1.5 font-ui text-[11px] font-bold text-ink hover:bg-white/85 disabled:opacity-40 ${ring}`;
const input = "w-full rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-white placeholder:text-white/40 focus:border-white/40 focus:outline-none";
const head = "font-ui text-[11px] font-bold uppercase tracking-wide text-white/45";
const Preview = ({ stream }: { stream: MediaStream }) => { const ref = useRef<HTMLVideoElement>(null); useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]); return <video ref={ref} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />; };

export type MarkCam = { uid: string; label: string; where: string; video: boolean };
export type MarkInput = { cam: string; tag: string; where: string; note: string };
export type Saving = { id: number; tag: string; text: string; bad?: boolean };
export type MomentsPanelProps = {
  cams: MarkCam[]; cam: string; onCam: (uid: string) => void; picture: React.ReactNode; held: number; // held: seconds from before now that are in hand; -1: this browser can't record
  recorded: boolean; saving: Saving[]; moments: MomentRow[] | null; quiet: string[]; loop: boolean; reel: StudioReel | null; mayPlay: boolean; busy: string; err: string;
  onMark: (m: MarkInput) => void; onQuiet: (ids: string[], loop: boolean) => void; onTrim: (m: MomentRow, from: number, to: number) => void; onDelete: (m: MomentRow) => void; onDownload: (m: MomentRow) => void; onPlay: () => void; onStop: () => void;
};
export default function MomentsPanel(p: MomentsPanelProps) {
  const [tab, setTab] = useState<"mark" | "saved" | "quiet">("mark");
  const unseen = (p.moments ?? []).filter((m) => !m.shownAt).length;
  return (
    <div className="space-y-3 p-3 text-xs" data-moments>
      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Saved moments">
        <button type="button" role="tab" aria-selected={tab === "mark"} onClick={() => setTab("mark")} className={chip(tab === "mark")}>Mark</button>
        <button type="button" role="tab" aria-selected={tab === "saved"} onClick={() => setTab("saved")} className={chip(tab === "saved")}>Saved{p.moments?.length ? ` · ${p.moments.length}` : ""}</button>
        <button type="button" role="tab" aria-selected={tab === "quiet"} onClick={() => setTab("quiet")} className={chip(tab === "quiet")}>Quiet hours{p.quiet.length ? ` · ${p.quiet.length}` : ""}</button>
      </div>
      {p.err && <p className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-[#FFB4A2]" role="alert">{p.err}</p>}
      {p.saving.map((s) => <p key={s.id} className={`rounded-lg px-3 py-2 ${s.bad ? "bg-[#E5383B]/15 text-[#FFB4A2]" : "bg-white/10"}`} role="status">{s.tag}: {s.text}</p>)}
      {tab === "mark" && <Mark {...p} />}
      {tab === "saved" && <Saved {...p} unseen={unseen} />}
      {tab === "quiet" && <Quiet {...p} />}
    </div>
  );
}

function Mark(p: MomentsPanelProps) {
  const cam = p.cams.find((c) => c.uid === p.cam);
  const [tag, setTag] = useState<string>(MOMENT_TAGS[0]), [own, setOwn] = useState<string | null>(null), [note, setNote] = useState(""), [where, setWhere] = useState(cam?.where ?? "");
  const [now, setNow] = useState(0);
  useEffect(() => { setNow(Date.now()); const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => setWhere(cam?.where ?? ""), [cam?.uid]); // eslint-disable-line react-hooks/exhaustive-deps
  const films = !!cam?.video && p.recorded && p.held >= 0;
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!cam) return; p.onMark({ cam: cam.uid, tag: own?.trim() || tag, where, note }); setNote(""); }} data-mark>
      {p.cams.length ? <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Which camera">{p.cams.map((c) => <button key={c.uid} type="button" role="radio" aria-checked={c.uid === p.cam} onClick={() => p.onCam(c.uid)} className={chip(c.uid === p.cam)}>{c.label}</button>)}</div>
        : <p className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">No camera is up yet. This works for any camera, on air or backstage.</p>}
      {cam && (
        <div className="relative aspect-video overflow-hidden rounded-lg bg-black/40">
          {p.picture ?? <p className="grid h-full place-items-center text-white/50">Sound only</p>}
          <span className="absolute left-2 top-2 max-w-[90%] truncate rounded bg-[#E5122F] px-2 py-1 font-ui text-[11px] font-bold">{cam.label}</span>
          {now > 0 && <span className="absolute bottom-0 left-0 bg-white px-2 py-1 font-ui text-[11px] font-bold text-ink">{lagosTime(now)}</span>}
        </div>
      )}
      <div><p className={head}>What is it?</p>
        <div className="mt-1.5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="What is it?">
          {MOMENT_TAGS.map((t) => <button key={t} type="button" role="radio" aria-checked={own === null && tag === t} onClick={() => { setTag(t); setOwn(null); }} className={chip(own === null && tag === t)}>{t}</button>)}
          <button type="button" role="radio" aria-checked={own !== null} onClick={() => setOwn("")} className={chip(own !== null)}>+ Your own</button>
        </div>
        {own !== null && <input autoFocus value={own} onChange={(e) => setOwn(e.target.value)} maxLength={TAG_MAX} aria-label="Your own words" placeholder="Your own words" className={`${input} mt-1.5`} />}
      </div>
      <label className="block"><span className={head}>Where, as viewers will read it</span><input value={where} onChange={(e) => setWhere(e.target.value)} maxLength={WHERE_MAX} placeholder="e.g. Kano" className={`${input} mt-1.5`} /></label>
      <label className="block"><span className={head}>Note, for your team</span><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={NOTE_MAX} placeholder="e.g. Agents check the first ballot papers" className={`${input} mt-1.5`} /></label>
      <button disabled={!cam || (own !== null && !own.trim())} className={`w-full rounded-full bg-[#E5122F] px-4 py-3 font-ui text-sm font-bold disabled:opacity-40 ${ring}`} data-save-moment>{films ? "Save this moment" : "Note the time"}</button>
      <p className="text-white/55" data-mark-note>{!cam ? "" : films ? `Keeps ${p.held >= MOMENT_BEFORE_MS / 1000 - 1 ? "30 seconds" : `the last ${Math.max(0, Math.floor(p.held))} seconds`} from before you tap, and a minute after. Keep this tab open until it's saved.`
        : !p.recorded ? "Only the tag and the time are kept. To keep the picture, switch the show's recording on, so everyone on camera has agreed." : p.held < 0 ? "This browser can't record, so only the tag and the time are kept. Use Chrome or Edge." : "This one has no picture, so only the tag and the time are kept."}</p>
    </form>
  );
}

function Saved(p: MomentsPanelProps & { unseen: number }) {
  const [by, setBy] = useState<"new" | "all">("new"), [where, setWhere] = useState(""), [tag, setTag] = useState(""), [open, setOpen] = useState("");
  const all = p.moments ?? [], opts = (f: (m: MomentRow) => string) => [...new Set(all.map(f).filter(Boolean))].sort();
  const list = all.filter((m) => (by === "all" || !m.shownAt) && (!where || m.where === where) && (!tag || m.tag === tag));
  return (
    <>
      <p className="text-white/60">{all.length} saved · {p.unseen} not shown yet. Kept for 30 days.</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={by === "new"} onClick={() => setBy(by === "new" ? "all" : "new")} className={chip(by === "new")}>Not shown yet</button>
        <select value={where} onChange={(e) => setWhere(e.target.value)} aria-label="Where" className="rounded-full bg-white/10 px-3 py-1.5 font-ui text-[11px] font-semibold text-white [&>option]:text-ink"><option value="">Everywhere</option>{opts((m) => m.where).map((x) => <option key={x}>{x}</option>)}</select>
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="What it is" className="rounded-full bg-white/10 px-3 py-1.5 font-ui text-[11px] font-semibold text-white [&>option]:text-ink"><option value="">Everything</option>{opts((m) => m.tag).map((x) => <option key={x}>{x}</option>)}</select>
      </div>
      <ul className="space-y-1.5" data-saved>
        {list.slice(0, 200).map((m) => (
          <li key={m.id} className="rounded-lg border border-white/10 bg-white/[0.03] p-3">
            <p className="font-ui text-[13px] font-bold"><span className="mr-1.5 rounded-full bg-[#1f3f63] px-2 py-0.5 text-[11px]">{lagosTime(Date.parse(m.at))}</span>{[m.tag, m.where].filter(Boolean).join(" · ")}</p>
            <p className="mt-0.5 text-white/60">{[m.note, m.camera, m.url ? lengthText(playsFor(m)) : "time noted only", m.shownAt ? "shown" : ""].filter(Boolean).join(" · ")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {m.url && (p.quiet.includes(m.id) ? <button type="button" onClick={() => p.onQuiet(p.quiet.filter((x) => x !== m.id), p.loop)} className={chip(false)}>✓ In quiet hours</button>
                : <button type="button" disabled={p.quiet.length >= REEL_MAX} onClick={() => p.onQuiet([...p.quiet, m.id], p.loop)} className={go}>Add to quiet hours</button>)}
              {m.url && <button type="button" onClick={() => setOpen(open === m.id ? "" : m.id)} aria-expanded={open === m.id} className={chip(false)}>Trim</button>}
              {m.url && <button type="button" disabled={p.busy === `dl-${m.id}`} onClick={() => p.onDownload(m)} className={chip(false)}>{p.busy === `dl-${m.id}` ? "Getting it…" : "Download"}</button>}
              <button type="button" disabled={p.busy === m.id} onClick={() => { if (confirm("Delete this moment for good?")) p.onDelete(m); }} className="px-1 text-white/60 underline">Delete</button>
            </div>
            {open === m.id && <Trim m={m} onSave={(a, b) => { p.onTrim(m, a, b); setOpen(""); }} />}
          </li>
        ))}
        {p.moments === null ? <li className="text-center text-white/50">Loading…</li> : !list.length && <li className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">{all.length ? "Nothing here. Try another choice above." : "Nothing saved yet. Tap Mark when something worth keeping happens."}</li>}
      </ul>
    </>
  );
}
function Trim({ m, onSave }: { m: MomentRow; onSave: (from: number, to: number) => void }) {
  const [from, setFrom] = useState(m.from), [to, setTo] = useState(m.to), v = useRef<HTMLVideoElement>(null);
  const see = (t: number) => { if (v.current) v.current.currentTime = t; };
  return (
    <div className="mt-3 space-y-2 rounded-lg bg-black/30 p-3" data-trim>
      <video ref={v} src={m.url} controls playsInline preload="metadata" className="aspect-video w-full rounded bg-black object-contain" />
      <label className="block">Starts at {lengthText(from)}<input type="range" min={0} max={Math.max(0, m.seconds - 2)} step={0.5} value={from} onChange={(e) => { const x = Math.min(Number(e.target.value), to - 2); setFrom(x); see(x); }} className="w-full accent-white" /></label>
      <label className="block">Ends at {lengthText(to)}<input type="range" min={2} max={m.seconds} step={0.5} value={to} onChange={(e) => { const x = Math.max(Number(e.target.value), from + 2); setTo(x); see(x); }} className="w-full accent-white" /></label>
      <div className="flex items-center gap-2"><button type="button" onClick={() => onSave(from, to)} className={go}>Keep {lengthText(to - from)}</button><span className="text-white/55">Changes what plays. The whole file stays.</span></div>
    </div>
  );
}

function Quiet(p: MomentsPanelProps) {
  const of = new Map((p.moments ?? []).map((m) => [m.id, m])), list = p.quiet.flatMap((id) => (of.has(id) ? [of.get(id)!] : []));
  const move = (i: number, d: number) => { const ids = list.map((m) => m.id); [ids[i], ids[i + d]] = [ids[i + d], ids[i]]; p.onQuiet(ids, p.loop); };
  const [, tick] = useState(0);
  useEffect(() => { if (!p.reel) return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [p.reel]);
  const playing = p.reel ? reelAt(p.reel) : null, total = list.reduce((n, m) => n + playsFor(m), 0);
  return (
    <>
      {playing && <p className="flex items-center gap-2 rounded-lg bg-[#E5122F]/20 px-3 py-2 font-semibold" role="status" data-reel-now><span className="min-w-0 flex-1">Playing {playing.index + 1} of {p.reel!.items.length}, {lengthText(playing.left)} left</span></p>}
      <ol className="space-y-1.5" data-quiet>
        {list.map((m, i) => (
          <li key={m.id} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <b className="w-4 shrink-0 font-ui text-white/45">{i + 1}</b><span className="min-w-0 flex-1"><span className="block truncate font-ui font-semibold">{[m.tag, m.where].filter(Boolean).join(" · ")}</span><span className="text-white/50">{lagosTime(Date.parse(m.at))} · {lengthText(playsFor(m))}</span></span>
            <button type="button" disabled={!i} onClick={() => move(i, -1)} aria-label="Earlier" className="px-1 text-white/70 disabled:opacity-25">↑</button><button type="button" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label="Later" className="px-1 text-white/70 disabled:opacity-25">↓</button>
            <button type="button" onClick={() => p.onQuiet(p.quiet.filter((x) => x !== m.id), p.loop)} aria-label="Take off the list" className="px-1 text-white/70">×</button>
          </li>
        ))}
        {!list.length && <li className="rounded-lg border border-dashed border-white/15 p-4 text-center text-white/50">Add moments from Saved, for the hours when little is happening.</li>}
      </ol>
      {list.length > 0 && <label className="flex items-center gap-2 text-white/80"><input type="checkbox" checked={p.loop} onChange={(e) => p.onQuiet(list.map((m) => m.id), e.target.checked)} className="h-4 w-4" />Keep repeating until someone goes back to live</label>}
      {playing ? <button type="button" disabled={!p.mayPlay || p.busy === "stop"} onClick={p.onStop} className={`w-full rounded-full bg-[#E5122F] px-4 py-3 font-ui text-sm font-bold disabled:opacity-40 ${ring}`} data-back-live>Back to live</button>
        : <button type="button" disabled={!p.mayPlay || !list.length || p.busy === "play"} onClick={p.onPlay} className={`w-full rounded-full bg-white px-4 py-3 font-ui text-sm font-bold text-ink disabled:opacity-40 ${ring}`} data-play-reel>Play them now{total ? ` · ${lengthText(total)}` : ""}</button>}
      <p className="text-[#FFD98A]">Viewers always see &quot;{list[0] ? recordedLabel(list[0]) : "Recorded earlier · Kano, 2:32 PM"}&quot;, so nobody takes it for live. Taking any camera to air cuts straight back.</p>
      <p className="text-white/50">This goes out to YouTube and Facebook too. People watching without an account see your cameras, so keep one on air.</p>
    </>
  );
}

// An app's feed is trimmed on each screen, not where it's sent, so what's saved is trimmed here too.
function useTrimmed(raw: MediaStreamTrack | null, frame: string): MediaStreamTrack | null {
  const [cut, setCut] = useState<MediaStreamTrack | null>(null);
  useEffect(() => {
    const c = JSON.parse(frame) as Crop | null;
    if (!raw || !c) { setCut(null); return; }
    const t = croppedTrack(raw.clone(), () => c); setCut(t);
    return () => { t.stop(); };
  }, [raw, frame]);
  return frame === "null" ? raw : cut;
}

// ── The live's own cameras and data ──
export function Moments({ roomId, cams, videoOf, cropOf, audioOf, reel, mayPlay, flash }: {
  roomId: string; cams: MarkCam[]; videoOf: (uid: string) => MediaStream | null; cropOf?: (uid: string) => Crop | undefined; audioOf: (uid: string) => MediaStream | null; reel: StudioReel | null; mayPlay: boolean; flash: (m: string) => void;
}) {
  const [v, setV] = useState<MomentsView | null>(null), [cam, setCam] = useState(""), [held, setHeld] = useState(0), [busy, setBusy] = useState(""), [err, setErr] = useState(""), [saving, setSaving] = useState<Saving[]>([]), [seen, setSeen] = useState(false);
  const box = useRef<HTMLDivElement>(null), roller = useRef<Roller | null>(null), n = useRef(0);
  const load = useCallback(() => capi<MomentsView>(`/api/studio/crew?room=${encodeURIComponent(roomId)}&view=moments`).then((r) => { setV(r); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load them.")), [roomId]);
  // Nothing is recorded or asked for until the tab is opened; then the chosen camera is kept rolling, also while another tab is in front.
  useEffect(() => { const t = setInterval(() => { if (box.current?.offsetParent) setSeen(true); }, 700); return () => clearInterval(t); }, []);
  useEffect(() => { if (!seen) return; void load(); const t = setInterval(() => { if (box.current?.offsetParent) void load(); }, 15_000); return () => clearInterval(t); }, [seen, load]);
  const pick = cams.some((c) => c.uid === cam) ? cam : cams.find((c) => c.video)?.uid ?? cams[0]?.uid ?? "";
  const raw = videoOf(pick)?.getVideoTracks()[0] ?? null, frame = JSON.stringify(cropOf?.(pick) ?? null), track = useTrimmed(raw, frame), sound = audioOf(pick)?.getAudioTracks()[0] ?? null, recorded = !!v?.recorded;
  useEffect(() => {
    if (!seen || !track || !recorded) { setHeld(0); return; }
    let r: Roller | null = null, t: ReturnType<typeof setInterval> | undefined, gone = false;
    void import("./moment-roller").then(({ startRoller }) => { if (gone) return; r = startRoller(track, sound); roller.current = r; setHeld(r ? 0 : -1); if (r) t = setInterval(() => setHeld(r!.secondsHeld()), 1000); });
    return () => { gone = true; clearInterval(t); r?.close(); if (roller.current === r) roller.current = null; };
  }, [seen, track, sound, recorded]);
  const stream = useMemo(() => (track ? new MediaStream([track]) : null), [track]);
  const step = async (tag: string, b: Record<string, unknown>) => {
    setBusy(tag); setErr("");
    try { const r = await capi<Record<string, unknown>>("/api/community/rooms", { action: "moment", id: roomId, ...b }); await load(); return r; }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't do that."); return null; } finally { setBusy(""); }
  };
  const mark = async (m: MarkInput) => {
    const id = ++n.current, c = cams.find((x) => x.uid === m.cam), say = (text: string, bad?: boolean) => setSaving((l) => [...l.filter((x) => x.id !== id), { id, tag: m.tag, text, bad }]), done = (ms: number) => setTimeout(() => setSaving((l) => l.filter((x) => x.id !== id)), ms);
    const base = { op: "save", cam: m.cam, camera: c?.label ?? "", tag: m.tag, where: m.where, note: m.note }, r = roller.current;
    if (!r || !recorded || !track) { if (await step("save", { ...base, at: new Date().toISOString() })) flash("The time is noted."); return; }
    const x = r.mark();
    say("recording for one more minute. Keep this tab open.");
    try {
      const k = await x.kept;
      say("saving…");
      const url = await uploadClip(new File([k.file], "moment", { type: k.type }));
      await capi("/api/community/rooms", { action: "moment", id: roomId, ...base, url, at: new Date(x.at).toISOString(), seconds: k.seconds, from: k.from, to: k.to, size: k.file.size });
      say(`saved, ${lengthText(k.to - k.from)}.`); done(6_000); void load();
    } catch (e) {
      // The picture didn't make it: at least the tag and the time are kept.
      await capi("/api/community/rooms", { action: "moment", id: roomId, ...base, at: new Date(x.at).toISOString() }).catch(() => {});
      say(`${e instanceof Error ? e.message : "The picture didn't save."} The tag and the time are kept.`, true); done(20_000); void load();
    }
  };
  const download = async (m: MomentRow) => {
    setBusy(`dl-${m.id}`); setErr("");
    try { const b = await (await fetch(m.url)).blob(), a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = momentFile(m); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
    catch { window.open(m.url, "_blank", "noopener"); } finally { setBusy(""); }
  };
  const quiet = (ids: string[], loop: boolean) => { setV((x) => (x ? { ...x, quiet: ids, loop } : x)); void step("quiet", { op: "quiet", ids, loop }); };
  return (
    <div ref={box}><MomentsPanel cams={cams} cam={pick} onCam={setCam} picture={stream ? <Preview stream={stream} /> : null} held={held} recorded={recorded} saving={saving} moments={v?.moments ?? null} quiet={v?.quiet ?? []} loop={!!v?.loop} reel={reel} mayPlay={mayPlay} busy={busy} err={err}
      onMark={(m) => void mark(m)} onQuiet={quiet} onTrim={(m, from, to) => void step(m.id, { op: "edit", momentId: m.id, from, to })} onDelete={(m) => void step(m.id, { op: "del", momentId: m.id })} onDownload={(m) => void download(m)}
      onPlay={() => void step("play", { op: "play" }).then((r) => { if (r) flash("Quiet hours are playing. Tap Back to live, or take a camera, to stop."); })} onStop={() => void step("stop", { op: "stop" })} /></div>
  );
}
