"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useMemo, useState } from "react";
import Avatar from "@/components/Avatar";
import { useMember } from "@/lib/member-client";
import { ComingUpRow } from "./CubeUpcoming";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref, formatDate, formatSubscribers, formatViews } from "@/lib/cube/format";
import { LiveTag, useChannelLive } from "./CubeLive";
import type { CubeChannel, CubeVideoView } from "@/lib/cube/types";
import { CUBE_CHANNEL_TABS, channelTabHref, type CubeChannelTab } from "@/lib/cube/gifts";
import GiftShowWatcher from "@/components/GiftShowWatcher";
import { CubeIcon } from "./icons";
import { CubeGiftButton } from "./CubeGift";
import PlatformLinks from "@/components/profile/PlatformLinks";
import type { PlatformLink } from "@/lib/platform-links";
import CubeFans from "./CubeFans";
import { CardSkeletonGrid, ChannelBanner, ChannelTick, CubeEmpty, CubeError, VideoCard } from "./ui";

// A NotesCube channel at /cube/channel/<username> (owner, 2 Dec 2026). One account, one channel: it is the member's (or organisation's)
// #NotesApp account. The banner, picture, name, @handle, subscribers and videos, Subscribe with the bell, then two tabs: Videos (newest or
// most viewed among those loaded) and About (what they wrote, their links, when they joined). The owner sees "Customise channel" and
// "Manage videos" (the studio) instead of Subscribe. Gifts and fans (owner, 2 Dec 2026: "profile should have gift and notesapp profile"):
// a Gift button (the site's gift sheet, to the channel's #NotesApp account, components/cube/CubeGift.tsx), a row of their other
// #NotesApp profiles (#NotesApp, ClockIt-Na, NotesDrama; components/profile/PlatformLinks.tsx, on the main site of the visitor's
// family), and a Fans tab (Top fans and the weekly Top gifters, components/cube/CubeFans.tsx).
type ChannelResponse = { channel: CubeChannel; videos: CubeVideoView[]; next?: string; me?: { subscribed: boolean; bell: boolean }; platforms?: PlatformLink[]; views?: number };

export default function CubeChannelView({ username, tab }: { username: string; tab: CubeChannelTab }) {
  const { user } = useMember();
  const [data, setData] = useState<ChannelResponse | null>(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const [sort, setSort] = useState<"newest" | "popular">("newest");
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [subErr, setSubErr] = useState("");
  const base = `/api/cube/channels/${encodeURIComponent(username)}`;

  const load = useCallback(async () => {
    setData(null); setError(""); setMissing(false);
    try {
      const d = await cubeApi<ChannelResponse>(base);
      if (!d?.channel) throw Object.assign(new Error("We couldn't find that channel."), { status: 404 });
      setData({ ...d, videos: Array.isArray(d.videos) ? d.videos : [] });
    } catch (e) {
      const s = (e as { status?: number }).status;
      if (s === 404) setMissing(true); else setError((e as Error).message);
    }
  }, [base]);
  useEffect(() => { if (user !== undefined) load(); }, [user, load]);

  async function loadMore() {
    if (!data?.next) return;
    setMore(true);
    try {
      const d = await cubeApi<ChannelResponse>(`${base}?cursor=${encodeURIComponent(data.next)}`);
      setData((p) => p && { ...p, videos: [...p.videos, ...(d.videos ?? []).filter((v) => !p.videos.some((x) => x.id === v.id))], next: d.next });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setMore(false);
    }
  }

  async function subscribe(subscribed: boolean, bell?: boolean) {
    if (!user) { location.href = `/login?next=${encodeURIComponent(location.pathname)}`; return; }
    if (!data) return;
    setBusy(true); setSubErr("");
    try {
      const r = await cubeApi<{ subscribed: boolean; bell: boolean; subscribers: number }>(`${base}/subscribe`, { body: { subscribed, ...(bell !== undefined ? { bell } : {}) }, signedIn: true });
      setData((p) => p && { ...p, me: { subscribed: r.subscribed, bell: r.bell }, channel: { ...p.channel, subscribers: r.subscribers } });
    } catch (e) {
      setSubErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const videos = useMemo(() => {
    const list = [...(data?.videos ?? [])];
    return sort === "popular" ? list.sort((a, b) => b.views - a.views) : list.sort((a, b) => (b.publishedAt || b.createdAt).localeCompare(a.publishedAt || a.createdAt));
  }, [data, sort]);

  if (missing) return <CubeEmpty icon="channel" title="This channel isn't available" action={<Link href="/cube" className="cube-btn cube-btn-maroon">Back to NotesCube</Link>}>The link may be wrong, or the channel may have closed.</CubeEmpty>;
  if (error && !data) return <div className="px-4"><CubeError message={error} onRetry={load} /></div>;
  if (!data) return <ChannelSkeleton />;

  const c = data.channel;
  const mine = !!user && user.uid === c.uid;
  const now = new Date();
  const tabHref = (t: CubeChannelTab) => channelTabHref(username, t);
  return (
    <div className="mx-auto max-w-[1400px] px-3 sm:px-6">
      <div className="mt-3 overflow-hidden rounded-2xl">
        <ChannelBanner banner={c.banner} bannerStyle={c.bannerStyle} className="aspect-[6/1] min-h-[90px]" />
      </div>
      <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-6">
        <ChannelLiveAvatar c={{ ...c, avatar: c.brandLogo || c.avatar }} />
        <div className="min-w-0 flex-1">
          <h1 className="text-[26px] font-bold leading-tight text-white sm:text-[34px]">{c.brandName || c.name}<ChannelTick verified={c.verified} size={20} /></h1>
          <p className="mt-1 text-[14px] text-[#a3a3a3]"><span className="font-semibold text-[#d6d6d6]">@{c.handle}</span> · {formatSubscribers(c.subscribers)} · {c.videos} {c.videos === 1 ? "video" : "videos"}{data.views ? <> · <span className="whitespace-nowrap" data-channel-views>{formatViews(data.views)}</span></> : null}</p>
          {c.about ? <p className="mt-1 line-clamp-1 max-w-2xl text-[14px] text-[#a3a3a3]">{c.about}</p> : null}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {mine ? (
              <>
                <Link href="/cube/studio#channel" className="cube-btn cube-btn-white">Customise channel</Link>
                <Link href="/cube/studio" className="cube-btn cube-btn-ghost">Manage videos</Link>
              </>
            ) : data.me?.subscribed ? (
              <>
                <button type="button" disabled={busy} onClick={() => subscribe(false)} aria-pressed="true" className="cube-btn cube-btn-ghost">Subscribed</button>
                <button type="button" disabled={busy} onClick={() => subscribe(true, !data.me?.bell)} aria-pressed={!!data.me?.bell} aria-label={data.me?.bell ? "Turn off notifications" : "Notify me of new videos"} className="cube-iconbtn bg-[#222]">
                  <CubeIcon name={data.me?.bell ? "bellOn" : "bell"} size={20} className={data.me?.bell ? "text-[#d4a64a]" : ""} />
                </button>
              </>
            ) : (
              <button type="button" disabled={busy} onClick={() => subscribe(true)} className="cube-btn cube-btn-white"><CubeIcon name="bell" size={18} />Subscribe</button>
            )}
            <WatchLiveButton username={c.username} />
            {!mine && <CubeGiftButton to={{ uid: c.uid, username: c.username, name: c.name }} context="cube" />}
          </div>
          {/* Their other #NotesApp profiles: #NotesApp, ClockIt-Na and NotesDrama, on the main site of the visitor's family. */}
          <PlatformLinks links={data.platforms ?? []} tone="cube" className="mt-3" label={`${c.name} on #NotesApp`} />
          {subErr && <p role="alert" className="mt-2 text-[13px] text-[#e7a3b3]">{subErr}</p>}
        </div>
      </header>

      <nav className="mt-5 flex gap-6 border-b border-[#272727]" aria-label="Channel">
        {CUBE_CHANNEL_TABS.map((t) => (
          <Link key={t} href={tabHref(t)} aria-current={tab === t ? "page" : undefined} className={`cube-focus -mb-px border-b-2 px-1 pb-3 text-[15px] font-semibold capitalize ${tab === t ? "border-[#d4a64a] text-white" : "border-transparent text-[#a3a3a3] hover:text-white"}`}>{t}</Link>
        ))}
      </nav>

      {/* An animated gift to this member plays for everyone signed in and looking, as on their #NotesApp page. */}
      <GiftShowWatcher uid={c.uid} toName={c.name} />
      {tab === "fans" ? (
        <CubeFans username={c.username} name={c.name} />
      ) : tab === "about" ? (
        <section className="grid gap-8 py-6 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]" aria-label="About">
          <div>
            <h2 className="text-[18px] font-semibold text-white">Description</h2>
            <p className="mt-2 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-[#d6d6d6]">{c.about || <span className="text-[#8f8f8f]">This channel hasn&apos;t written anything yet.</span>}</p>
            {c.links && c.links.length > 0 && (
              <>
                <h2 className="mt-6 text-[18px] font-semibold text-white">Links</h2>
                <ul className="mt-2 space-y-2">
                  {c.links.map((l) => (
                    <li key={l.url} className="flex items-center gap-2 text-[14px]">
                      <CubeIcon name="link" size={16} className="text-[#a3a3a3]" />
                      <a href={l.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="cube-focus truncate rounded text-[#e8c77d] hover:underline">{l.label || l.url}</a>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          <div className="space-y-3 text-[14px] text-[#d6d6d6] md:border-l md:border-[#272727] md:pl-6">
            <h2 className="text-[18px] font-semibold text-white">Stats</h2>
            <p className="border-b border-[#272727] pb-3">Joined {formatDate(c.createdAt)}</p>
            <p className="border-b border-[#272727] pb-3">{formatSubscribers(c.subscribers)}</p>
            <p className={data.views ? "border-b border-[#272727] pb-3" : ""}>{c.videos} public {c.videos === 1 ? "video" : "videos"}</p>
            {data.views ? <p>{formatViews(data.views)}</p> : null}
          </div>
        </section>
      ) : (
        <section className="py-5" aria-label="Videos">
          <ComingUpRow query={`channel=${encodeURIComponent(username)}`} signedIn={!!user} />
          <div className="mb-5 flex gap-2" role="group" aria-label="Sort videos">
            {(["newest", "popular"] as const).map((s) => (
              <button key={s} type="button" onClick={() => setSort(s)} aria-pressed={sort === s} className="cube-chip capitalize">{s === "newest" ? "Latest" : "Popular"}</button>
            ))}
          </div>
          {videos.length === 0 ? (
            <CubeEmpty title={mine ? "Upload your first video" : "No videos yet"} action={mine ? <Link href="/cube/studio/upload" className="cube-btn cube-btn-maroon">Upload a video</Link> : undefined}>
              {mine ? "Your channel is ready. Videos you publish show here." : "This channel hasn't published a video yet."}
            </CubeEmpty>
          ) : (
            <>
              <div className="cube-grid">{videos.map((v) => <VideoCard key={v.id} v={v} now={now} />)}</div>
              {error && <p role="alert" className="mt-4 text-center text-[13px] text-[#e7a3b3]">{error}</p>}
              {data.next && <div className="mt-8 text-center"><button type="button" onClick={loadMore} disabled={more} className="cube-btn cube-btn-ghost">{more ? "Loading…" : "Load more"}</button></div>}
            </>
          )}
        </section>
      )}
    </div>
  );
}

function ChannelSkeleton() {
  return (
    <div className="mx-auto max-w-[1400px] px-3 sm:px-6" aria-busy="true" aria-label="Loading the channel">
      <div className="cube-shimmer mt-3 aspect-[6/1] min-h-[90px] w-full rounded-2xl" />
      <div className="mt-4 flex items-center gap-6"><div className="cube-shimmer h-[88px] w-[88px] rounded-full sm:h-[140px] sm:w-[140px]" /><div className="flex-1 space-y-3"><div className="cube-shimmer h-7 w-1/2 rounded" /><div className="cube-shimmer h-4 w-1/3 rounded" /></div></div>
      <div className="mt-10"><CardSkeletonGrid count={8} /></div>
    </div>
  );
}

// The channel picture: with the red LIVE ring (and opening the live) while the channel is live on NotesCube (components/cube/CubeLive.tsx).
function ChannelLiveAvatar({ c }: { c: { username: string; avatar: string; name: string } }) {
  const live = useChannelLive(c.username);
  if (!live) return <Avatar src={c.avatar} alt={c.name} size={88} className="!border-[#2a2a2a] sm:!h-[140px] sm:!w-[140px]" />;
  return (
    <Link href={cubeHref.live(live.id)} className="cube-focus relative w-fit shrink-0 rounded-full" aria-label={`${c.name} is live: ${live.title}`} data-cube-live>
      <span className="block rounded-full p-1 ring-[3px] ring-[#e0243a]"><Avatar src={c.avatar} alt="" size={80} className="!border-[#0b0b0b] sm:!h-[130px] sm:!w-[130px]" /></span>
      <LiveTag className="absolute -bottom-2 left-1/2 -translate-x-1/2" />
    </Link>
  );
}
function WatchLiveButton({ username }: { username: string }) {
  const live = useChannelLive(username);
  if (!live) return null;
  return <Link href={cubeHref.live(live.id)} className="cube-btn bg-[#e0243a] text-white hover:bg-[#c71f33]"><span className="h-2 w-2 rounded-full bg-white" aria-hidden="true" />Watch live</Link>;
}
