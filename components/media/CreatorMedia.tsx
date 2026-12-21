"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import type { CreatorMedia as Data } from "@/lib/media-server";
import { SITE_SOURCE_LABEL, compact, mediaDuration, type MediaPostView } from "@/lib/media-rules";
import { timeLeftLabel } from "@/lib/moments-rules";
import type { MomentView } from "@/lib/moments-server";
import MomentViewer from "@/components/moments/MomentViewer";
import MediaTile, { Icon, Pattern } from "./MediaTile";
import MediaViewer, { type ViewerItem } from "./MediaViewer";
import SwipeFeed from "./SwipeFeed";
import PhotoFeed from "./PhotoFeed";
import { photoSlides, photoStart } from "@/lib/swipe-feed";
import PictureViewer from "@/components/PictureViewer";
import { useGoLive } from "@/components/lives/useGoLive";
import { CLOCKIT_CREATE_PATH, CLOCKIT_NAME, clockitHref } from "@/lib/clockit";
import ClockitMark from "@/components/clockit/ClockitMark";

// A creator's Media (the Media tab on /u/{username}, and /u/{username}/media): pinned Moments at the top, then All · Videos · Pictures ·
// Profile pictures · Lives & replays over a grid of 9:16 tiles, as in the approved mockups (media-creator-*.png). Pinned posts come first
// in the grid. Site pictures (Gallery, cover, services) are part of it unless the creator hides them in /profile/media.
type Filter = "all" | "videos" | "pictures" | "album" | "replays";

export default function CreatorMedia({ data, isOwn, onChanged }: { data: Data | null | undefined; isOwn: boolean; onChanged?: () => void }) {
  const goLive = useGoLive(); // 🔴 Go live: every member who may go live (lib/profile-lives-server.ts goLiveCheck)
  const [filter, setFilter] = useState<Filter>("all");
  const [open, setOpen] = useState<ViewerItem | null>(null);
  const [moments, setMoments] = useState<MomentView[] | null>(null);
  const [feedAt, setFeedAt] = useState<number | null>(null); // the swipe feed of videos, open at this one
  const [photoAt, setPhotoAt] = useState<number | null>(null); // the sideways feed of photos, open at this slide
  const [album, setAlbum] = useState<string | null>(null); // the profile pictures viewer, open at this picture ("" the newest)

  const posts = useMemo(() => (data ? [...data.posts].sort((a, b) => Number(b.pinned) - Number(a.pinned)) : []), [data]);
  // The videos, in the grid's order (pinned first), that the swipe feed plays one after another (owner, 11 Dec 2026: "videos in my
  // profile should be sliding" like ClockIt-Na: each plays to the end, then the next; a swipe moves on sooner).
  const feed = useMemo(() => posts.filter((p) => p.kind === "video" && p.status === "ready" && p.video), [posts]);
  // The photos, in the grid's order, then the site's pictures, swiped sideways (owner, 11 Dec 2026: "photos can swipe left or right
  // while videos swipe up and down").
  const photos = useMemo(() => posts.filter((p) => p.kind === "pictures" && p.status === "ready" && p.pictures.length > 0), [posts]);
  const site = useMemo(() => data?.sitePictures ?? [], [data]);
  const openPost = (p: MediaPostView) => {
    const k = feed.findIndex((x) => x.id === p.id);
    if (k >= 0) return setFeedAt(k);
    const j = photos.findIndex((x) => x.id === p.id);
    if (j >= 0) return setPhotoAt(photoStart(photoSlides(photos, site), { post: j }));
    setOpen({ type: "post", post: p });
  };
  // A shared link (/u/<username>/media?post=<id>, lib/share-targets.ts mediaCard) opens that post once the grid has loaded.
  const [deepDone, setDeepDone] = useState(false);
  useEffect(() => {
    if (deepDone || !data) return;
    setDeepDone(true);
    let id = ""; try { id = new URLSearchParams(window.location.search).get("post") ?? ""; } catch { /* no query */ }
    const p = id ? data.posts.find((x) => x.id === id) : undefined;
    if (p) openPost(p);
  }, [data, deepDone]); // eslint-disable-line react-hooks/exhaustive-deps
  if (data === undefined) return <p className="mt-6 text-sm text-slate">Loading Media…</p>;
  if (data === null) return <p className="mt-6 text-sm text-slate">Media couldn&apos;t be loaded. Try again in a moment.</p>;
  const username = data.owner.username;
  if (!data.visible) return <div className="card mt-5 p-6 text-sm text-slate"><p className="font-display text-xl text-ink">Media is for people @{username} follows back</p><p className="mt-1">This member is in teen mode: their videos and pictures are shown only to people who follow each other.</p></div>;

  const c = data.counts;
  const tab = (f: Filter, label: string, n?: number) => (
    <button key={f} type="button" role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
      className={`relative shrink-0 whitespace-nowrap py-2.5 font-ui text-sm font-bold ${filter === f ? "text-crimson after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded after:bg-crimson" : "text-slate hover:text-ink"}`}>
      {label}{n !== undefined ? ` ${n}` : ""}
    </button>
  );

  const postTile = (p: MediaPostView) => (
    <MediaTile key={p.id} image={p.cover} alt={p.caption || (p.kind === "video" ? "Video" : "Pictures")} onClick={() => openPost(p)}
      label={p.pinned ? { text: "Pinned", tone: "pin" } : undefined}
      kind={p.kind === "pictures" ? (p.pictures.length > 1 ? "layers" : "image") : null}
      figure={p.kind === "video" ? { icon: "play", text: p.video ? `${compact(p.viewCount)} · ${mediaDuration(p.video.durationSec)}` : compact(p.viewCount) } : { icon: "eye", text: compact(p.viewCount) }} />
  );
  const albumTile = data.album.length > 0 && (
    <MediaTile key="album" alt={`Past profile pictures (${data.album.length})`} label={{ text: "Album", tone: "plain" }} figure={{ icon: "image", text: `Past profile pictures (${data.album.length})` }}
      onClick={() => setAlbum(data.album[0]?.id || "")}>
      <span className="absolute inset-0 flex items-center justify-center bg-gradient-to-b from-[#f3ece7] to-[#8a7d78]">
        {data.album.slice(0, 3).reverse().map((a, k, arr) => (
          // eslint-disable-next-line @next/next/no-img-element
          <img key={a.id || a.url} src={a.url} alt="" className="absolute h-[42%] w-auto rounded-xl border-[3px] border-white object-cover shadow-lg" style={{ aspectRatio: "1", transform: `rotate(${(k - (arr.length - 1)) * 7 + 4}deg) translateX(${(k - (arr.length - 1)) * 6}px)` }} />
        ))}
      </span>
    </MediaTile>
  );
  const siteTiles = data.sitePictures.map((s, k) => (
    <MediaTile key={s.id} image={s.url} alt={s.caption || SITE_SOURCE_LABEL[s.source]} kind="image" figure={{ icon: "image", text: SITE_SOURCE_LABEL[s.source] }}
      onClick={() => setPhotoAt(photoStart(photoSlides(photos, site), { site: k }))} />
  ));
  const replayTiles = data.replays.map((r) => (
    <Link key={r.id} href={r.href} className="block"><MediaTile image={r.poster} alt={r.title} label={{ text: r.live ? "LIVE" : "REPLAY", tone: "live" }} figure={{ icon: r.live ? "head" : "play", text: mediaDuration(r.durationSec) }} /></Link>
  ));

  const videos = posts.filter((p) => p.kind === "video");
  const pictures = posts.filter((p) => p.kind === "pictures");
  const grid = (tiles: React.ReactNode[], square = false) => tiles.length ? (
    <div className={`mt-4 grid gap-1 sm:gap-3 ${square ? "grid-cols-3 sm:grid-cols-5" : "grid-cols-3 lg:grid-cols-5"}`}>{tiles}</div>
  ) : null;
  const empty = (text: string) => <p className="mt-6 text-sm text-slate">{text}</p>;

  return (
    <div className="mt-5">
      {(data.pinnedMoments.length > 0) && (
        <section aria-label="Pinned">
          <p className="flex items-center gap-1.5 font-ui text-xs font-bold uppercase tracking-[0.12em] text-slate"><Icon name="pin" className="h-3 w-3" /> Pinned</p>
          <div className="-mx-4 mt-3 flex gap-4 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
            {data.pinnedMoments.map((m, k) => (
              <button key={m.id} type="button" onClick={() => setMoments([...data.pinnedMoments.slice(k), ...data.pinnedMoments.slice(0, k)])} className="w-[78px] shrink-0 text-center">
                <span className="mx-auto block h-[66px] w-[66px] rounded-full bg-gradient-to-tr from-crimson via-crimson-bright to-amber-400 p-[3px]">
                  <span className="relative block h-full w-full overflow-hidden rounded-full border-2 border-paper bg-[#1a0b10]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {m.imageUrl || m.link?.image ? <img src={m.imageUrl || m.link?.image} alt="" className="h-full w-full object-cover" /> : <Pattern />}
                  </span>
                </span>
                <span className="mt-1.5 block truncate font-ui text-xs font-bold text-ink">{m.text?.slice(0, 18) || m.link?.title?.slice(0, 18) || (m.kind === "video" ? "Video" : "Picture")}</span>
                <span className="block text-[11px] leading-tight text-slate">Moment<br />{timeLeftLabel(m.expiresAt) === "expired" ? "Pinned" : timeLeftLabel(m.expiresAt)}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* 👌 ClockIt-Na from a profile (Adams, 11 Dec 2026): this creator's videos, full screen, one after another. */}
      {(videos.some((p) => p.status === "ready") || isOwn) && (
        <p className={`flex flex-wrap items-center gap-2 ${data.pinnedMoments.length ? "mt-5" : ""}`}>
          {videos.some((p) => p.status === "ready") && <Link href={clockitHref({ username })} className="inline-flex items-center gap-1.5 rounded-full bg-[#14060a] px-4 py-1.5 font-ui text-sm font-bold text-white hover:bg-black"><ClockitMark className="h-5 w-5" /> Watch in {CLOCKIT_NAME}</Link>}
          {isOwn && <Link href={CLOCKIT_CREATE_PATH} className="rounded-full border border-rule px-4 py-1.5 font-ui text-sm font-bold text-ink hover:border-crimson">Make a ClockIt</Link>}
        </p>
      )}
      <div className={`-mx-4 flex gap-5 overflow-x-auto border-b border-rule px-4 sm:mx-0 sm:px-0 ${data.pinnedMoments.length || videos.length || isOwn ? "mt-5" : ""}`} role="tablist" aria-label="Media">
        {tab("all", "All")}
        {tab("videos", "Videos", c.videos)}
        {tab("pictures", "Pictures", c.pictures)}
        {tab("album", "Profile pictures", c.album)}
        {tab("replays", "Lives & replays", c.replays)}
      </div>

      {filter === "all" && (c.all === 0
        ? <div className="card mt-5 p-6 text-sm text-slate"><p className="font-display text-xl text-ink">No Media yet</p><p className="mt-1">{isOwn ? <>Post videos and pictures from your <Link href="/profile/media" className="font-semibold text-crimson">Media studio</Link>. Pictures already on your site show here too.</> : "Videos and pictures will show here."}</p></div>
        : grid([...posts.filter((p) => p.pinned).map(postTile), ...(albumTile ? [albumTile] : []), ...replayTiles, ...posts.filter((p) => !p.pinned).map(postTile), ...siteTiles]))}
      {filter === "videos" && (videos.length ? grid(videos.map(postTile)) : empty("No videos yet."))}
      {filter === "pictures" && (pictures.length + data.sitePictures.length ? grid([...pictures.map(postTile), ...siteTiles]) : empty("No pictures yet."))}
      {filter === "album" && (data.album.length ? grid(data.album.map((a, k) => (
        <MediaTile key={a.id || a.url} square image={a.url} alt="Profile picture" label={a.current ? { text: "Now", tone: "plain" } : undefined}
          onClick={() => setAlbum(a.id || "")} />
      )), true) : empty("No past profile pictures yet."))}
      {filter === "replays" && (replayTiles.length ? grid(replayTiles) : empty("No lives or replays yet. When @" + username + " goes live and publishes a replay, it shows here."))}

      {isOwn && <p className="mt-5 flex flex-wrap items-center justify-end gap-4">{goLive && <Link href="/lives/start" className="rounded-full bg-crimson px-4 py-1.5 font-ui text-sm font-bold text-white hover:bg-crimson-bright">🔴 Go live</Link>}<Link href="/profile/media" className="font-ui text-sm font-semibold text-crimson">Open your Media studio →</Link></p>}
      {open && <MediaViewer item={open} username={username} ownerUid={data.owner.uid} ownerName={data.owner.displayName} onClose={() => { setOpen(null); onChanged?.(); }} />}
      {photoAt !== null && <PhotoFeed posts={photos} site={site} start={photoAt} owner={{ uid: data.owner.uid, username, name: data.owner.displayName }} onClose={() => { setPhotoAt(null); onChanged?.(); }} />}
      {feedAt !== null && <SwipeFeed posts={feed} start={feedAt} owner={{ uid: data.owner.uid, username, name: data.owner.displayName }} onClose={() => { setFeedAt(null); onChanged?.(); }} />}
      {album !== null && <PictureViewer uid={data.owner.uid} name={data.owner.displayName} current={data.owner.avatar} isOwn={isOwn} startId={album || undefined} onClose={() => setAlbum(null)} onAvatarChanged={() => onChanged?.()} />}
      {moments && <MomentViewer moments={moments} onClose={() => setMoments(null)} onChanged={onChanged} />}
    </div>
  );
}
