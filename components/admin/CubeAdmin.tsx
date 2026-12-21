"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { hasAnyDept, hasDept, type Access } from "@/lib/admin-access";
import { CUBE_AD_DEFAULTS, CUBE_AD_RANGES, HEADS_UP_TEXT, ON_AIR_TEXT, AD_VIDEO_MAX_SEC, type CubeAdSettings } from "@/lib/cube/ads";
import type { AdCreative } from "@/lib/ads";
import { VIDEO_AD_SPOTS, VIDEO_AD_SPOT_LABEL, type VideoAdSpot, type VideoAdState } from "@/lib/video-ads";

// Admin → Content → NotesCube, beside the upload limits (Adams, 17 Dec 2026): the captions, AI summaries and smarter search, and the
// sponsored ads. One GET /api/admin/cube fills both; Product & tech can catch up older videos, Marketing, Growth or Product & tech manage
// the ads.
type AiInfo = { ready: boolean; captions: boolean; counts: Record<string, number> | null };
type VideoAd = AdCreative & { createdAt?: string; state?: VideoAdState | null };
type Data = { ai: AiInfo; ads: { settings: CubeAdSettings; videos: VideoAd[]; upload: boolean } };

async function call<T>(user: User, body?: unknown): Promise<T> {
  const res = await fetch("/api/admin/cube", {
    method: body ? "POST" : "GET", cache: "no-store",
    headers: { Authorization: `Bearer ${await user.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || "Something went wrong.");
  return j as T;
}

export default function CubeAdmin({ user, access }: { user: User; access: Access | null }) {
  const canSee = hasAnyDept(access, ["product", "marketing", "growth"]);
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => { try { setData(await call<Data>(user)); setError(""); } catch (e) { setError((e as Error).message); } }, [user]);
  useEffect(() => { if (canSee) void load(); }, [canSee, load]);
  if (!canSee) return <p className="mt-4 text-sm text-slate">NotesCube&rsquo;s AI summaries and sponsored ads are managed by Product &amp; tech, Marketing or Growth.</p>;
  if (error && !data) return <p className="mt-4 text-sm text-red-700" role="alert">{error}</p>;
  if (!data) return <p className="mt-4 text-sm text-slate">Loading NotesCube&rsquo;s settings…</p>;
  return (
    <>
      <AiCard user={user} info={data.ai} canRun={hasDept(access, "product")} onCounts={(counts) => setData((d) => d && { ...d, ai: { ...d.ai, counts } })} />
      <AdsCard user={user} ads={data.ads} onChange={(ads) => setData((d) => d && { ...d, ads: { ...d.ads, ...ads } })} />
    </>
  );
}

const STAGE: [string, string][] = [["done", "Summary ready"], ["captions", "Captions being made"], ["write", "Summary being written"], ["none", "Not started (older videos)"], ["failed", "Couldn't be made"], ["skipped", "Audio or no words"]];

function AiCard({ user, info, canRun, onCounts }: { user: User; info: AiInfo; canRun: boolean; onCounts: (c: Record<string, number>) => void }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function catchUp() {
    setBusy(true); setMsg("");
    try {
      const r = await call<{ done: { started: number; moved: number; meaning: number; left: number }; counts: Record<string, number> }>(user, { action: "catch-up" });
      onCounts(r.counts);
      setMsg(`Started ${r.done.started}, moved ${r.done.moved} along, read ${r.done.meaning} for search. ${r.done.left ? `${r.done.left} still waiting: press again in a minute.` : "Nothing is waiting."}`);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); }
  }
  return (
    <div className="mt-6">
      <h3 className="font-ui text-sm font-bold text-ink">Captions, AI summaries and smarter search</h3>
      <p className="mt-1 text-sm text-slate">
        Every new video gets English captions from Cloudflare Stream (the CC button in the player), then Workers AI writes a summary and chapters from them and reads what the video is about, so search and Up next find videos by meaning.
        {" "}{info.captions ? "Stream is set up." : "Cloudflare Stream isn't set up on this server (CLOUDFLARE_STREAM_TOKEN), so no captions."}
        {" "}{info.ready ? "Workers AI is set up." : "Workers AI isn't set up (CLOUDFLARE_AI_TOKEN with Workers AI permission), so captions come but no summaries or smarter search."}
      </p>
      {info.counts && (
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
          {STAGE.map(([k, label]) => <li key={k}><span className="font-semibold tabular-nums text-ink">{(info.counts![k] ?? 0).toLocaleString("en-GB")}</span> <span className="text-slate">{label}</span></li>)}
        </ul>
      )}
      {canRun && <button type="button" onClick={catchUp} disabled={busy || !info.captions} className="mt-3 rounded border border-rule px-3 py-1.5 text-sm font-semibold text-ink disabled:opacity-50">{busy ? "Working…" : "Catch up older videos"}</button>}
      {msg && <p className="mt-2 text-sm text-slate" role="status">{msg}</p>}
    </div>
  );
}

function AdsCard({ user, ads, onChange }: { user: User; ads: Data["ads"]; onChange: (a: Partial<Data["ads"]>) => void }) {
  const [s, setS] = useState<CubeAdSettings>(ads.settings ?? CUBE_AD_DEFAULTS);
  const [saved, setSaved] = useState("");
  const [err, setErr] = useState("");
  async function save() {
    setErr(""); setSaved("");
    try { const r = await call<{ settings: CubeAdSettings }>(user, { action: "ad-settings", settings: s }); setS(r.settings); onChange({ settings: r.settings }); setSaved("Saved. Viewers get it within a minute."); }
    catch (e) { setErr((e as Error).message); }
  }
  return (
    <div className="mt-8">
      <h3 className="font-ui text-sm font-bold text-ink">Sponsored ads</h3>
      <p className="mt-1 text-sm text-slate">
        Before a video, and every so often in a long one, &ldquo;{HEADS_UP_TEXT}&rdquo; counts down, then the advert plays over the paused video with &ldquo;{ON_AIR_TEXT}&rdquo;, and the video carries on.
        The adverts are video adverts added here, and picture adverts with the NotesCube spot in <Link href="/admin/ads" className="text-crimson underline">Admin → Ads</Link> (where the spot can also be switched off and impressions and clicks are counted).
        Never on videos made for kids, for child profiles, or for a video&rsquo;s own creator.
      </p>
      <div className="mt-3 grid gap-2 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.on} onChange={(e) => setS({ ...s, on: e.target.checked })} className="h-4 w-4 accent-crimson" /> Show sponsored ads on NotesCube</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={s.preRoll} onChange={(e) => setS({ ...s, preRoll: e.target.checked })} className="h-4 w-4 accent-crimson" /> A break before the video starts</label>
        {(Object.keys(CUBE_AD_RANGES) as (keyof typeof CUBE_AD_RANGES)[]).map((k) => (
          <label key={k} className="flex flex-wrap items-center gap-2">
            {CUBE_AD_RANGES[k].label}
            <input type="number" inputMode="numeric" min={CUBE_AD_RANGES[k].min} max={CUBE_AD_RANGES[k].max} value={s[k]} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} className="w-20 rounded border border-rule px-2 py-1" />
            <span className="text-slate">{CUBE_AD_RANGES[k].unit} ({CUBE_AD_RANGES[k].min}–{CUBE_AD_RANGES[k].max})</span>
          </label>
        ))}
      </div>
      <button type="button" onClick={save} className="mt-3 rounded bg-crimson px-3 py-1.5 text-sm font-semibold text-white">Save ad settings</button>
      {saved && <p className="mt-2 text-sm text-slate" role="status">{saved}</p>}
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
      <VideoAds user={user} list={ads.videos} upload={ads.upload} onList={(videos) => onChange({ videos })} />
    </div>
  );
}

function VideoAds({ user, list, upload, onList }: { user: User; list: VideoAd[]; upload: boolean; onList: (v: VideoAd[]) => void }) {
  const [file, setFile] = useState<File | null>(null);
  const blank = { title: "", text: "", href: "", weight: 5, startsAt: "", endsAt: "", placements: [...VIDEO_AD_SPOTS] as VideoAdSpot[] };
  const [form, setForm] = useState(blank);
  const [pct, setPct] = useState(-1);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  // Video adverts still being prepared by Stream are asked about again when the page opens, so they turn on without a press.
  useEffect(() => {
    const waiting = list.filter((a) => !a.videoSec).slice(0, 5);
    if (!waiting.length) return;
    let live = true;
    (async () => { for (const a of waiting) { const r = await call<{ videos: VideoAd[] }>(user, { action: "ad-check", id: a.id }).catch(() => null); if (live && r) onList(r.videos); } })();
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add() {
    setErr(""); setMsg("");
    if (!file) return setErr("Choose the advert's video (MP4, up to 3 minutes).");
    if (!/^video\//.test(file.type)) return setErr("That file isn't a video.");
    if (file.size > 200 * 1024 ** 2) return setErr("The video is over 200 MB. Export it smaller (a 30-second advert is usually under 20 MB).");
    if (!form.title.trim() || !form.href.trim()) return setErr("Add the advert's title and where it goes.");
    if (!form.placements.length) return setErr("Tick at least one spot for the advert.");
    try {
      const up = await call<{ uid: string; uploadURL: string }>(user, { action: "ad-upload", name: form.title });
      setPct(0);
      await new Promise<void>((resolve, reject) => {
        const x = new XMLHttpRequest();
        x.open("POST", up.uploadURL);
        x.upload.onprogress = (e) => { if (e.lengthComputable) setPct(Math.round((e.loaded / e.total) * 100)); };
        x.onload = () => (x.status >= 200 && x.status < 300 ? resolve() : reject(new Error("The upload didn't finish. Try again.")));
        x.onerror = () => reject(new Error("The upload didn't finish. Check the connection and try again."));
        const fd = new FormData(); fd.append("file", file); x.send(fd);
      });
      const r = await call<{ ready: boolean; videos: VideoAd[] }>(user, { action: "ad-save", ad: { ...form, video: up.uid, active: true } });
      onList(r.videos);
      setFile(null); setForm(blank);
      setMsg(r.ready ? "Added: it starts showing within about 5 minutes." : "Added. Stream is still preparing the video: it starts showing by itself within a few minutes of that finishing.");
    } catch (e) { setErr((e as Error).message); } finally { setPct(-1); }
  }
  async function act(action: "ad-check" | "ad-delete", id: string) {
    if (action === "ad-delete" && !window.confirm("Delete this video advert and its video?")) return;
    try { const r = await call<{ videos: VideoAd[] }>(user, { action, id }); onList(r.videos); } catch (e) { setErr((e as Error).message); }
  }
  async function toggle(a: VideoAd) {
    try { const r = await call<{ videos: VideoAd[] }>(user, { action: "ad-save", ad: { ...a, active: a.active === false } }); onList(r.videos); } catch (e) { setErr((e as Error).message); }
  }
  // Which of the spots that play video it goes in (Adams, 19 Dec 2026: NotesCube, NotesDrama and ClockIt-Na all play video adverts).
  async function spot(a: VideoAd, p: VideoAdSpot) {
    const placements = VIDEO_AD_SPOTS.filter((x) => (x === p ? !a.placements.includes(x) : a.placements.includes(x)));
    if (!placements.length) return setErr("A video advert needs at least one spot. Switch it off instead.");
    try { const r = await call<{ videos: VideoAd[] }>(user, { action: "ad-save", ad: { ...a, placements } }); onList(r.videos); } catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="mt-6">
      <h4 className="font-ui text-sm font-bold text-ink">Video adverts</h4>
      <p className="mt-1 text-sm text-slate">Video adverts play in NotesCube&apos;s sponsored breaks, NotesDrama&apos;s unlock ads and ClockIt-Na&apos;s feed (tick the spots for each). Picture adverts for those spots come from Admin → Ads.</p>
      {list.length === 0 ? <p className="mt-1 text-sm text-slate">No video adverts yet, so those spots show only picture adverts, and none at all when there are neither.</p> : (
        <table className="mt-2 w-full border-collapse text-sm"><tbody>
          {list.map((a) => (
            <tr key={a.id} className="border-b border-rule">
              <td className="py-2 pr-3"><span className="font-semibold text-ink">{a.title}</span> <span className="text-slate">→ {a.href}</span>
                {a.state && <span className={`mt-1 block text-xs font-semibold ${a.state.live ? "text-green-700" : "text-red-700"}`}>{a.state.live ? "● " : "○ "}{a.state.text}</span>}
                <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate">
                  {VIDEO_AD_SPOTS.map((p) => (
                    <label key={p} className="flex items-center gap-1"><input type="checkbox" checked={a.placements.includes(p)} onChange={() => spot(a, p)} className="h-3.5 w-3.5 accent-crimson" /> {VIDEO_AD_SPOT_LABEL[p]}</label>
                  ))}
                </span>
              </td>
              <td className="px-2 py-2 text-slate">{a.videoSec ? `${a.videoSec}s` : "Preparing"}</td>
              <td className="px-2 py-2 text-slate">Weight {a.weight}</td>
              <td className="px-2 py-2"><label className="flex items-center gap-1"><input type="checkbox" checked={a.active !== false} onChange={() => toggle(a)} className="h-4 w-4 accent-crimson" /> On</label></td>
              <td className="px-2 py-2 text-right">
                {!a.videoSec && <button type="button" onClick={() => act("ad-check", a.id)} className="mr-3 text-crimson underline">Check</button>}
                <button type="button" onClick={() => act("ad-delete", a.id)} className="text-red-700 underline">Delete</button>
              </td>
            </tr>
          ))}
        </tbody></table>
      )}
      {upload ? (
        <div className="mt-4 grid max-w-xl gap-2 text-sm">
          <label className="grid gap-1">The video (MP4, up to {AD_VIDEO_MAX_SEC / 60} minutes)<input type="file" accept="video/*" onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
          <label className="grid gap-1">Title (the advertiser or offer)<input value={form.title} maxLength={80} onChange={(e) => setForm({ ...form, title: e.target.value })} className="rounded border border-rule px-2 py-1" /></label>
          <label className="grid gap-1">Short line (optional)<input value={form.text} maxLength={140} onChange={(e) => setForm({ ...form, text: e.target.value })} className="rounded border border-rule px-2 py-1" /></label>
          <label className="grid gap-1">Where it goes (a NotesApp page starting with /, or an https:// address)<input value={form.href} onChange={(e) => setForm({ ...form, href: e.target.value })} className="rounded border border-rule px-2 py-1" /></label>
          <fieldset className="flex flex-wrap gap-x-4 gap-y-1"><legend className="mb-1">Where it plays</legend>
            {VIDEO_AD_SPOTS.map((p) => (
              <label key={p} className="flex items-center gap-1"><input type="checkbox" checked={form.placements.includes(p)}
                onChange={() => setForm({ ...form, placements: VIDEO_AD_SPOTS.filter((x) => (x === p ? !form.placements.includes(x) : form.placements.includes(x))) })} className="h-4 w-4 accent-crimson" /> {VIDEO_AD_SPOT_LABEL[p]}</label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1">Weight (1–10)<input type="number" min={1} max={10} value={form.weight} onChange={(e) => setForm({ ...form, weight: Number(e.target.value) })} className="w-20 rounded border border-rule px-2 py-1" /></label>
            <label className="grid gap-1">Starts (optional)<input type="date" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} className="rounded border border-rule px-2 py-1" /></label>
            <label className="grid gap-1">Ends (optional)<input type="date" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} className="rounded border border-rule px-2 py-1" /></label>
          </div>
          <button type="button" onClick={add} disabled={pct >= 0} className="justify-self-start rounded bg-crimson px-3 py-1.5 font-semibold text-white disabled:opacity-60">{pct >= 0 ? `Uploading ${pct}%` : "Add video advert"}</button>
        </div>
      ) : <p className="mt-2 text-sm text-slate">Video adverts need Cloudflare Stream on this server (CLOUDFLARE_STREAM_TOKEN).</p>}
      {msg && <p className="mt-2 text-sm text-slate" role="status">{msg}</p>}
      {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
    </div>
  );
}
