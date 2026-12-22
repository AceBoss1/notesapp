"use client";

import CubeGoLive from "./CubeGoLive";
import Link from "@/components/IntentLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMember } from "@/lib/member-client";
import { uploadToR2 } from "@/lib/upload";
import { cubeApi } from "@/lib/cube/client";
import { compactCount, cubeHref, formatDate, formatDuration, formatStart } from "@/lib/cube/format";
import type { CubeBannerStyle, CubeChannel, CubeUploadLimits, CubeVideoDoc, CubeVideoStatus, CubeVisibility } from "@/lib/cube/types";
import { CUBE_BRAND_NAME_MAX } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { ChannelBanner, CubeEmpty, CubeError, CubeSignIn, bannerClass } from "./ui";

// NotesCube Studio at /cube/studio (owner, 2 Dec 2026): the member's own videos, every one of them (private and unlisted too) with the
// numbers only the creator sees (dislikes included), Edit and Delete, and the channel's settings (about, links, banner). One GET
// /api/cube/studio fills it. A table on a computer, cards on a phone, so nothing scrolls sideways at 375 px.
export type StudioData = { channel: CubeChannel; videos: CubeVideoDoc[]; limits?: CubeUploadLimits };

// The studio's data, re-read every few seconds while `pollWhile` says so (a video still uploading or processing), so the upload and edit
// pages see "ready" arrive without a reload. Stops polling when the tab is hidden.
// `watch`: anything else the poll condition reads (the upload page's video id and stage). The condition is only checked when this
// changes or new data arrives, so without it a page whose first read came before the upload never asked again (Adams, 17 Dec 2026:
// "stays forever... doesn't even show progress in %": the upload page sat on its first read and never saw Stream's progress).
export function useStudio(pollWhile?: (d: StudioData) => boolean, everyMs = 5000, watch?: string) {
  const { user } = useMember();
  const [data, setData] = useState<StudioData | null>(null);
  const [error, setError] = useState("");
  const cond = useRef(pollWhile);
  cond.current = pollWhile;
  const load = useCallback(async (quiet = false) => {
    if (!quiet) setError("");
    try {
      const d = await cubeApi<StudioData>("/api/cube/studio", { signedIn: true });
      setData({ channel: d.channel, videos: Array.isArray(d.videos) ? d.videos : [], ...(d.limits ? { limits: d.limits } : {}) });
      setError("");
    } catch (e) {
      if (!quiet) setError((e as Error).message);
    }
  }, []);
  useEffect(() => { if (user) load(); }, [user, load]);
  useEffect(() => {
    if (!user || !data || !cond.current?.(data)) return;
    const t = setTimeout(() => { if (document.visibilityState === "visible") load(true); else setData((d) => (d ? { ...d } : d)); }, everyMs);
    return () => clearTimeout(t);
  }, [user, data, load, everyMs, watch]);
  return { user, data, setData, error, reload: () => load() };
}

export const STATUS_LABEL: Record<CubeVideoStatus, string> = { uploading: "Uploading", processing: "Processing", ready: "Ready", failed: "Failed", removed: "Removed" };
const VIS_ICON: Record<CubeVisibility, "globe" | "link" | "lock"> = { public: "globe", unlisted: "link", private: "lock" };

function StatusPill({ v }: { v: CubeVideoDoc }) {
  // A premiere waiting or a scheduled live (lib/cube/upcoming-server.ts): when it goes out.
  const waiting = v.status === "ready" && !!v.publishedAt && !!v.startsAt && (v.kind === "live" ? !v.liveRoomId : Date.parse(v.startsAt) > Date.now());
  if (waiting) return <span className="inline-block rounded-full bg-[#2a1a10] px-2 py-0.5 text-[11px] font-semibold normal-case text-[#f0d79a]">{v.kind === "live" ? "Live" : "Premieres"} {formatStart(v.startsAt)}</span>;
  if (v.kind === "live" && v.liveRoomId) return <span className="inline-block rounded-full bg-[#132016] px-2 py-0.5 text-[11px] font-semibold text-[#a6e3b0]">Went live</span>;
  const tone = v.status === "ready" ? (v.publishedAt ? "bg-[#132016] text-[#a6e3b0]" : "bg-[#2a2210] text-[#e8c77d]") : v.status === "failed" || v.status === "removed" ? "bg-[#2a0f17] text-[#f1b5c3]" : "bg-[#1d1d1d] text-[#d6d6d6]";
  return <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${tone}`}>{v.status === "ready" && !v.publishedAt ? "Draft" : v.status === "processing" && typeof v.processingPct === "number" && (v.processingPct > 0 || v.processingState === "inprogress") ? `Processing ${Math.min(100, Math.floor(v.processingPct))}%` : STATUS_LABEL[v.status]}</span>;
}

export default function CubeStudio() {
  const { user, data, setData, error, reload } = useStudio((d) => d.videos.some((v) => v.status === "uploading" || v.status === "processing"), 8000);
  const [deleting, setDeleting] = useState("");
  const [delErr, setDelErr] = useState("");

  if (user === null) return <CubeSignIn icon="studio" title="NotesCube Studio">Sign in to upload videos and manage your channel. Your #NotesApp account is your channel.</CubeSignIn>;

  async function remove(v: CubeVideoDoc) {
    if (!confirm(`Delete "${v.title}"? It will be removed from NotesCube for good.`)) return;
    setDeleting(v.id); setDelErr("");
    try {
      await cubeApi(`/api/cube/studio/videos/${encodeURIComponent(v.id)}`, { method: "DELETE", signedIn: true });
      setData((d) => d && { ...d, videos: d.videos.filter((x) => x.id !== v.id) });
    } catch (e) {
      setDelErr((e as Error).message);
    } finally {
      setDeleting("");
    }
  }

  return (
    <div className="mx-auto max-w-[1400px] px-3 py-4 sm:px-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-bold text-white">Studio</h1>
        {data?.channel && <Link href={cubeHref.channel(data.channel.username)} className="cube-focus rounded text-[13px] text-[#e8c77d] hover:underline">View your channel</Link>}
        <Link href="/cube/studio/analytics" className="cube-focus ml-auto rounded text-[13px] text-[#e8c77d] hover:underline">Analytics</Link>
        <CubeGoLive />
        <Link href={cubeHref.scheduleLive()} className="cube-btn cube-btn-ghost" data-cube-schedule-live><CubeIcon name="clock" size={18} /> Schedule a live</Link>
        <Link href="/cube/studio/upload" className="cube-btn cube-btn-maroon"><CubeIcon name="upload" size={18} /> Upload</Link>
      </div>

      {error && !data ? (
        <CubeError message={error} onRetry={reload} />
      ) : !data ? (
        <div className="mt-6 space-y-3" aria-busy="true" aria-label="Loading your videos">{[0, 1, 2, 3].map((i) => <div key={i} className="cube-shimmer h-20 rounded-xl" />)}</div>
      ) : (
        <>
          <section aria-labelledby="cube-studio-videos" className="mt-6">
            <h2 id="cube-studio-videos" className="mb-3 text-[16px] font-semibold text-white">Your videos <span className="text-[13px] font-normal text-[#8f8f8f]">{data.videos.length}</span></h2>
            {delErr && <p role="alert" className="mb-3 text-[13px] text-[#e7a3b3]">{delErr}</p>}
            {data.videos.length === 0 ? (
              <CubeEmpty icon="upload" title="No videos yet" action={<Link href="/cube/studio/upload" className="cube-btn cube-btn-maroon">Upload</Link>}>Upload your first video or audio (a podcast, a sermon, a mix). Up to 4 hours long.</CubeEmpty>
            ) : (
              <>
                {/* Computer: the table. */}
                <div className="hidden md:block"><div className="cube-card overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <thead className="border-b border-[#232323] text-[12px] uppercase tracking-wider text-[#8f8f8f]">
                      <tr>
                        <th scope="col" className="px-4 py-3 font-semibold">Video</th>
                        <th scope="col" className="px-2 py-3 font-semibold">Visibility</th>
                        <th scope="col" className="px-2 py-3 font-semibold">Status</th>
                        <th scope="col" className="px-2 py-3 text-right font-semibold">Views</th>
                        <th scope="col" className="px-2 py-3 text-right font-semibold">Likes</th>
                        <th scope="col" className="px-2 py-3 text-right font-semibold">Dislikes</th>
                        <th scope="col" className="px-2 py-3 text-right font-semibold">Comments</th>
                        <th scope="col" className="px-2 py-3 font-semibold">Date</th>
                        <th scope="col" className="px-4 py-3"><span className="sr-only">Actions</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.videos.map((v) => (
                        <tr key={v.id} className="border-b border-[#1c1c1c] last:border-0 hover:bg-white/[.03]">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-3">
                              <StudioThumb v={v} />
                              <div className="min-w-0 max-w-[320px]">
                                <Link href={cubeHref.studioVideo(v.id)} className="cube-focus line-clamp-2 rounded font-semibold text-white hover:text-[#f0d79a]">{v.title || "Untitled video"}</Link>
                                <p className="line-clamp-1 text-[12px] text-[#8f8f8f]">{v.description || "Add a description"}</p>
                              </div>
                            </div>
                          </td>
                          <td className="px-2 py-3 capitalize text-[#d6d6d6]"><span className="inline-flex items-center gap-1.5"><CubeIcon name={VIS_ICON[v.visibility]} size={15} /> {v.visibility}</span></td>
                          <td className="px-2 py-3"><StatusPill v={v} /></td>
                          <td className="px-2 py-3 text-right tabular-nums text-[#d6d6d6]">{compactCount(v.views)}</td>
                          <td className="px-2 py-3 text-right tabular-nums text-[#d6d6d6]">{compactCount(v.likes)}</td>
                          <td className="px-2 py-3 text-right tabular-nums text-[#d6d6d6]">{compactCount(v.dislikes)}</td>
                          <td className="px-2 py-3 text-right tabular-nums text-[#d6d6d6]">{compactCount(v.comments)}</td>
                          <td className="whitespace-nowrap px-2 py-3 text-[#a3a3a3]">{formatDate(v.publishedAt || v.createdAt)}<span className="block text-[11px] text-[#6f6f6f]">{v.publishedAt ? "Published" : "Uploaded"}</span></td>
                          <td className="px-4 py-3"><RowActions v={v} deleting={deleting === v.id} onDelete={() => remove(v)} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div></div>
                {/* Phone: cards. */}
                <ul className="space-y-3 md:hidden">
                  {data.videos.map((v) => (
                    <li key={v.id} className="cube-card p-3">
                      <div className="flex gap-3">
                        <StudioThumb v={v} />
                        <div className="min-w-0 flex-1">
                          <Link href={cubeHref.studioVideo(v.id)} className="cube-focus line-clamp-2 rounded text-[14px] font-semibold text-white">{v.title || "Untitled video"}</Link>
                          <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] capitalize text-[#a3a3a3]"><StatusPill v={v} /><span className="inline-flex items-center gap-1"><CubeIcon name={VIS_ICON[v.visibility]} size={13} />{v.visibility}</span></p>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-4 gap-1 text-center text-[11px] text-[#8f8f8f]">
                        {([["Views", v.views], ["Likes", v.likes], ["Dislikes", v.dislikes], ["Comments", v.comments]] as const).map(([k, n]) => (
                          <div key={k}><dt>{k}</dt><dd className="text-[14px] font-semibold tabular-nums text-white">{compactCount(n)}</dd></div>
                        ))}
                      </dl>
                      <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#232323] pt-3">
                        <span className="text-[12px] text-[#8f8f8f]">{formatDate(v.publishedAt || v.createdAt)}</span>
                        <RowActions v={v} deleting={deleting === v.id} onDelete={() => remove(v)} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <ChannelSettings channel={data.channel} onSaved={(channel) => setData((d) => d && { ...d, channel })} />
        </>
      )}
    </div>
  );
}

function StudioThumb({ v }: { v: CubeVideoDoc }) {
  return (
    <span className="relative block aspect-video w-28 shrink-0 overflow-hidden rounded-md bg-[#1d1d1d] sm:w-32">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {v.thumbnail ? <img src={v.thumbnail} alt="" className="h-full w-full object-cover" /> : <span className="cube-pattern block h-full w-full" />}
      {v.durationSec ? <span className="absolute bottom-1 right-1 rounded bg-black/85 px-1 font-mono text-[10px] text-white">{formatDuration(v.durationSec)}</span> : null}
      {v.kind === "audio" ? <span className="absolute left-1 top-1 flex items-center rounded bg-black/85 p-0.5 text-[#d4a64a]" title="Audio"><CubeIcon name="headphones" size={12} /><span className="sr-only">Audio</span></span> : null}
      {v.kind === "live" ? <span className="absolute left-1 top-1 rounded bg-[#7A0328] px-1 text-[9px] font-extrabold uppercase text-white">Live</span> : null}
    </span>
  );
}

function RowActions({ v, deleting, onDelete }: { v: CubeVideoDoc; deleting: boolean; onDelete: () => void }) {
  return (
    <div className="flex items-center justify-end gap-1">
      {v.status === "ready" && v.publishedAt && <Link href={cubeHref.watch(v.id)} className="cube-iconbtn !h-9 !w-9" aria-label={`Watch ${v.title}`} title="Watch"><CubeIcon name="play" size={18} /></Link>}
      <Link href={cubeHref.studioVideo(v.id)} className="cube-iconbtn !h-9 !w-9" aria-label={`Edit ${v.title}`} title="Edit"><CubeIcon name="edit" size={18} /></Link>
      <button type="button" onClick={onDelete} disabled={deleting} className="cube-iconbtn !h-9 !w-9 hover:!bg-[#2a0f17] hover:text-[#f1b5c3]" aria-label={`Delete ${v.title}`} title="Delete">
        {deleting ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : <CubeIcon name="trash" size={18} />}
      </button>
    </div>
  );
}

const BANNER_CHOICES: { style: CubeBannerStyle; label: string }[] = [
  { style: "wire", label: "Wire pattern" },
  { style: "day", label: "Profile cover, Day" },
  { style: "night", label: "Profile cover, Night" },
];

// The channel's About, links (up to 5) and banner. The name, picture and @handle are the #NotesApp account's (one account, one channel),
// changed on the member's profile, not here.
function ChannelSettings({ channel, onSaved }: { channel: CubeChannel; onSaved: (c: CubeChannel) => void }) {
  const [about, setAbout] = useState(channel.about || "");
  const [links, setLinks] = useState<{ label: string; url: string }[]>(channel.links?.length ? channel.links : [{ label: "", url: "" }]);
  const [banner, setBanner] = useState(channel.banner || "");
  const [bannerStyle, setBannerStyle] = useState<CubeBannerStyle>(channel.bannerStyle || "wire");
  const [brandName, setBrandName] = useState(channel.brandName || "");
  const [brandLogo, setBrandLogo] = useState(channel.brandLogo || "");
  const [busy, setBusy] = useState<"" | "save" | "banner" | "logo">("");
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const clean = links.map((l) => ({ label: l.label.trim().slice(0, 40), url: l.url.trim() })).filter((l) => l.url);
    const bad = clean.find((l) => !/^https:\/\/[^\s/$.?#].[^\s]*$/i.test(l.url));
    if (bad) { setMsg({ kind: "err", text: `"${bad.url}" isn't a full https:// link.` }); return; }
    setBusy("save"); setMsg(null);
    try {
      const r = await cubeApi<{ channel: CubeChannel }>("/api/cube/studio/channel", { body: { about: about.slice(0, 1000), banner, bannerStyle, links: clean, brandName: brandName.trim(), brandLogo }, signedIn: true });
      if (r?.channel) onSaved(r.channel);
      setMsg({ kind: "ok", text: "Channel saved." });
    } catch (err) {
      setMsg({ kind: "err", text: (err as Error).message });
    } finally {
      setBusy("");
    }
  }
  async function pickLogo(f: File) {
    setBusy("logo"); setMsg(null);
    try { setBrandLogo(await uploadToR2(f, "media")); } catch (err) { setMsg({ kind: "err", text: (err as Error).message }); } finally { setBusy(""); }
  }
  async function pickBanner(f: File) {
    setBusy("banner"); setMsg(null);
    try { setBanner(await uploadToR2(f, "media")); } catch (err) { setMsg({ kind: "err", text: (err as Error).message }); } finally { setBusy(""); }
  }

  return (
    <section id="channel" aria-labelledby="cube-studio-channel" className="mt-10 scroll-mt-20">
      <h2 id="cube-studio-channel" className="mb-1 text-[16px] font-semibold text-white">Channel settings</h2>
      <p className="mb-4 text-[13px] text-[#8f8f8f]">Your channel&apos;s name, picture and @{channel.handle} come from your #NotesApp profile.</p>
      <form onSubmit={save} className="cube-card grid gap-5 p-4 sm:p-5 lg:grid-cols-2">
        <div className="space-y-4">
          {/* Channel branding on its videos (owner, 21 Dec 2026): its own name and logo, top right of every video, the name faint across the middle. */}
          <fieldset data-channel-branding>
            <legend className="cube-label">Channel name and icon</legend>
            <p className="mb-2 text-[12px] text-[#a3a3a3]">Your channel starts with your #NotesApp name and picture. Change either here for NotesCube only: they show on your channel, and together top right of your videos, your name beside your icon.</p>
            <label htmlFor="cube-brand-name" className="mb-1 block text-[12px] text-[#a3a3a3]">Channel name, like AceTV</label>
            <input id="cube-brand-name" className="cube-input" maxLength={CUBE_BRAND_NAME_MAX} value={brandName} onChange={(e) => setBrandName(e.target.value)} placeholder={channel.name} />
            <div className="mt-3 flex items-center gap-3">
              <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[repeating-conic-gradient(#2a2a2a_0%_25%,#1c1c1c_0%_50%)] bg-[length:12px_12px] ring-1 ring-white/10">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {brandLogo ? <img src={brandLogo} alt="Your channel icon" className="max-h-full max-w-full object-contain" />
                  : channel.avatar ? <img src={channel.avatar} alt="Your #NotesApp picture, used until you upload an icon" className="h-full w-full object-cover" />
                  : <span className="text-lg font-bold text-white">{(brandName || channel.name || "?")[0]}</span>}
              </span>
              <div className="flex flex-wrap gap-2">
                <label className="cube-btn cube-btn-ghost cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#d4a64a]">
                  {busy === "logo" ? "Uploading…" : brandLogo ? "Change icon" : "Upload a channel icon"}
                  <input type="file" accept="image/png,image/webp,image/svg+xml,image/jpeg" className="sr-only" disabled={busy === "logo"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickLogo(f); }} />
                </label>
                {brandLogo && <button type="button" className="cube-btn text-[#d6d6d6] hover:bg-white/10" onClick={() => setBrandLogo("")}>Use my #NotesApp picture</button>}
              </div>
            </div>
            <p className="mt-1 text-[11px] text-[#7d7d7d]">{brandLogo ? "Your own icon." : "Now: your #NotesApp picture."} A square PNG with a transparent background looks best.</p>
          </fieldset>
          <div>
            <label htmlFor="cube-about" className="cube-label">About</label>
            <textarea id="cube-about" className="cube-input min-h-[120px] resize-y" maxLength={1000} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Tell viewers what your channel is about" />
          </div>
          <fieldset>
            <legend className="cube-label">Links</legend>
            <div className="space-y-2">
              {links.map((l, i) => (
                <div key={i} className="flex flex-col gap-2 sm:flex-row">
                  <div className="shrink-0 sm:w-36"><input aria-label={`Link ${i + 1} title`} className="cube-input" placeholder="Title" value={l.label} onChange={(e) => setLinks((x) => x.map((y, j) => (j === i ? { ...y, label: e.target.value } : y)))} /></div>
                  <div className="flex min-w-0 flex-1 gap-2">
                    <input aria-label={`Link ${i + 1} address`} type="url" inputMode="url" className="cube-input min-w-0" placeholder="https://" value={l.url} onChange={(e) => setLinks((x) => x.map((y, j) => (j === i ? { ...y, url: e.target.value } : y)))} />
                    <button type="button" className="cube-iconbtn" aria-label={`Remove link ${i + 1}`} onClick={() => setLinks((x) => (x.length > 1 ? x.filter((_, j) => j !== i) : [{ label: "", url: "" }]))}><CubeIcon name="close" size={18} /></button>
                  </div>
                </div>
              ))}
            </div>
            {links.length < 5 && <button type="button" className="cube-focus mt-2 rounded text-[13px] font-semibold text-[#e8c77d]" onClick={() => setLinks((x) => [...x, { label: "", url: "" }])}>+ Add a link</button>}
          </fieldset>
        </div>
        <div className="space-y-3">
          <p className="cube-label" id="cube-banner-label">Banner</p>
          <div className="overflow-hidden rounded-xl">
            <ChannelBanner banner={banner} bannerStyle={bannerStyle} alt="Channel banner" className="aspect-[6/1]" />
          </div>
          {/* Three covers to pick from, or a picture of their own (Adams, 17 Dec 2026). Picking a cover takes the picture off. */}
          <div role="radiogroup" aria-labelledby="cube-banner-label" className="grid grid-cols-3 gap-2" data-banner-picker>
            {BANNER_CHOICES.map((o) => {
              const on = !banner && bannerStyle === o.style;
              return (
                <button key={o.style} type="button" role="radio" aria-checked={on} onClick={() => { setBanner(""); setBannerStyle(o.style); }}
                  className={`cube-focus overflow-hidden rounded-lg border-2 text-left ${on ? "border-[#d4a64a]" : "border-transparent hover:border-[#3a3a3a]"}`}>
                  <span className={`${bannerClass(o.style)} block aspect-[3/1] w-full`} aria-hidden="true" />
                  <span className="block bg-[#1d1d1d] px-2 py-1 text-[12px] text-[#e5e5e5]">{o.label}</span>
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="cube-btn cube-btn-ghost cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-[#d4a64a]">
              {busy === "banner" ? "Uploading…" : banner ? "Change picture" : "Upload your own"}
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy === "banner"} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) pickBanner(f); }} />
            </label>
            {banner && <button type="button" className="cube-btn text-[#d6d6d6] hover:bg-white/10" onClick={() => setBanner("")}>Use a cover instead</button>}
          </div>
          <p className="text-[11px] text-[#7d7d7d]">A wide picture, 2560×427 works on every screen.</p>
          {msg && <p role={msg.kind === "err" ? "alert" : "status"} className={`rounded-lg px-3 py-2 text-[13px] ${msg.kind === "err" ? "bg-[#2a0f17] text-[#f1b5c3]" : "bg-[#132016] text-[#a6e3b0]"}`}>{msg.text}</p>}
          <button type="submit" disabled={!!busy} className="cube-btn cube-btn-gold">{busy === "save" ? "Saving…" : "Save channel"}</button>
        </div>
      </form>
    </section>
  );
}
