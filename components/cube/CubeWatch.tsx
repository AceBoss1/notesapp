"use client";

import { cubeReferrer } from "@/lib/cube/nav-ref";
import Link from "@/components/IntentLink";
import { useCallback, useEffect, useRef, useState } from "react";
import Avatar from "@/components/Avatar";
import { useMember } from "@/lib/member-client";
import { cubeApi } from "@/lib/cube/client";
import { compactCount, cubeHref, formatDate, formatSubscribers, formatViews, timeAgo, upcomingLabel } from "@/lib/cube/format";
import type { CubeMyState, CubeVideoView } from "@/lib/cube/types";
import CubePlayer, { type PlayerControl } from "./CubePlayer";
import CubeAiSummary from "./CubeAiSummary";
import CubeTranslate, { CubeTranslatedLines } from "./CubeTranslate";
import type { CubeTranslation } from "@/lib/cube/translate-server";
import CubeAds from "./CubeAds";
import CubeComments from "./CubeComments";
import { CubeGiftButton, VideoGifts } from "./CubeGift";
import GiftShowWatcher from "@/components/GiftShowWatcher";
import { CubeIcon } from "./icons";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { ChannelTick, CubeEmpty, CubeError, RowSkeletons, VideoRow } from "./ui";
import { SaveDialog } from "./CubePlaylists";
import { useIncognito } from "./useIncognito";
import { UpcomingStage, isWaiting } from "./CubeUpcoming";
import { creatorLink } from "@/lib/referrals";
import StoryNote from "@/components/valentine/StoryNote";
import { AutoplaySwitch, UpNextCard } from "./CubeAutoplay";
import { AUTOPLAY_PARAM, readAutoplay, saveAutoplay } from "@/lib/cube/autoplay";

// The watch page (owner, 2 Dec 2026): the player, the title, the channel row with Subscribe and the bell, like / dislike (the dislike
// count is never shown: only the creator sees it, in the studio), Share, Save to Watch later, the description, the AI summary, the comments, and Up next
// beside the player on a computer or under the comments on a phone (owner, 19 Dec 2026: summary below the views panel, comments above Up next). One GET /api/cube/videos/[id] fills it; the member's own state (`me`) comes
// back when their token is sent, so the request waits for Firebase to answer first.
// A view is reported once, when the video first plays (the server counts one per visitor per day). Signed-in members' place is saved
// every ~15 s while it plays (POST progress), unless they paused their history: history is private by design and theirs to stop.
// Gifts (owner, 2 Dec 2026: "viewers should be able to gift videos or commenters"): Gift in the action row sends the creator a gift on
// this video (the site's gift sheet, components/cube/CubeGift.tsx); the video's gift count and top gifters show under the row, and an
// animated gift sent on it plays for everyone signed in and watching. A share (copied link or share sheet) earns the creator fan points.
type VideoResponse = { video: CubeVideoView; me?: CubeMyState & { historyPaused?: boolean }; upNext: CubeVideoView[] };

export default function CubeWatch({ id, startAt }: { id: string; startAt: number }) {
  const { user, profile } = useMember();
  const [data, setData] = useState<VideoResponse | null>(null);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState(false);
  const viewed = useRef(false);
  const [control, setControl] = useState<PlayerControl | null>(null);
  // Translate with Nana (components/cube/CubeTranslate.tsx): the words shown in the language chosen, and where the player was when
  // a new caption track made it reload.
  const [tr, setTr] = useState<CubeTranslation | null>(null);
  const [trAt, setTrAt] = useState<number | null>(null);
  useEffect(() => { setTr(null); setTrAt(null); }, [id]);
  // Up next autoplay (components/cube/CubeAutoplay.tsx): the switch, whether this video has ended, and whether it came from autoplay
  // (?autoplay=1), which starts it playing as soon as the player is ready.
  const [autoplay, setAutoplay] = useState(true);
  useEffect(() => { setAutoplay(readAutoplay()); }, []);
  const [ended, setEnded] = useState(false);
  const startPlaying = useRef(false);
  const [autoStart, setAutoStart] = useState(false);
  useEffect(() => {
    setEnded(false);
    const a = typeof window !== "undefined" && new URLSearchParams(window.location.search).get(AUTOPLAY_PARAM) === "1";
    startPlaying.current = a; setAutoStart(a);
  }, [id]);
  useEffect(() => {
    if (!control) return;
    if (startPlaying.current) { startPlaying.current = false; control.play(); }
    const offEnd = control.on("ended", () => setEnded(true));
    const offPlay = control.on("play", () => setEnded(false));
    return () => { offEnd(); offPlay(); };
  }, [control]);
  const changeAutoplay = (on: boolean) => { setAutoplay(on); saveAutoplay(on); if (!on) setEnded(false); };

  const load = useCallback(async () => {
    setError(""); setData(null); setMissing(false);
    try {
      const d = await cubeApi<VideoResponse>(`/api/cube/videos/${encodeURIComponent(id)}`);
      if (!d?.video) throw new Error("We couldn't find that video.");
      setData({ ...d, upNext: Array.isArray(d.upNext) ? d.upNext : [] });
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 404 || status === 403) setMissing(true);
      else setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => { if (user !== undefined) load(); }, [user, load]);
  // A premiere's or scheduled live's time came (components/cube/CubeUpcoming.tsx): read it again quietly, without the loading skeleton.
  const refresh = useCallback(async () => {
    try {
      const d = await cubeApi<VideoResponse>(`/api/cube/videos/${encodeURIComponent(id)}`);
      if (d?.video) setData({ ...d, upNext: Array.isArray(d.upNext) ? d.upNext : [] });
    } catch { /* the next look tries again */ }
  }, [id]);

  const reportView = useCallback(() => {
    if (viewed.current) return;
    viewed.current = true;
    cubeApi(`/api/cube/videos/${encodeURIComponent(id)}/view`, { method: "POST", body: { ref: cubeReferrer() } }).catch(() => { /* a missed view never bothers the viewer */ });
  }, [id]);

  const incognito = useIncognito().on;
  // Incognito (lib/cube/incognito.ts) and Pause history both keep your place and the video out of your history.
  const historyOn = !!user && !data?.me?.historyPaused && !incognito;
  const reportProgress = useCallback((positionSec: number) => {
    if (!historyOn) return;
    cubeApi(`/api/cube/videos/${encodeURIComponent(id)}/progress`, { body: { positionSec }, signedIn: true }).catch(() => {});
  }, [id, historyOn]);

  if (missing) return <WatchNotFound />;
  if (error) return <div className="px-4"><CubeError message={error} onRetry={load} /></div>;
  if (!data) return <WatchSkeleton />;

  const { video, upNext } = data;
  const me = data.me;
  const resumeAt = startAt || (me?.positionSec && video.durationSec && me.positionSec < video.durationSec - 10 ? me.positionSec : 0);
  const mine = !!user && user.uid === video.channelUid;
  // A premiere waiting for its time, or a scheduled live (lib/cube/upcoming-server.ts): its cover and countdown stand in for the player.
  // (A premiere's page has no player until the server says it's time, whatever this device's clock says.)
  const scheduled = video.kind === "live" || (!!video.startsAt && !video.playback && (isWaiting(video) || video.status === "ready"));

  return (
    <div className="mx-auto grid max-w-[1720px] gap-6 sm:px-5 sm:pt-5 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_420px]">
      <div className="min-w-0">
        <div className="sticky top-[59px] z-20 sm:static">
          {scheduled ? (
            <UpcomingStage video={video} me={me} signedIn={!!user} mine={mine} onTime={refresh}
              onReminder={(reminded, reminders) => setData((d) => d && { ...d, video: { ...d.video, reminders }, me: { ...(d.me ?? defaultMe()), reminded } })} />
          ) : (
            <CubePlayer video={video} autoPlay={autoStart} startAt={trAt ?? resumeAt} captionLang={tr?.captions === "track" ? tr.lang : null} onFirstPlay={reportView} onProgress={reportProgress} onNoSdk={reportView} onControl={setControl}
              overlay={<>
                <CubeAds video={video} control={control} mine={mine} />
                {ended && autoplay && upNext[0] && <UpNextCard key={upNext[0].id} next={upNext[0]} onCancel={() => setEnded(false)} />}
              </>} />
          )}
        </div>
        <div className="px-3 sm:px-0">
          <h1 className="mt-3 text-[18px] font-bold leading-snug text-white sm:text-[20px]" lang={tr ? tr.lang : undefined}>{tr?.title || video.title}</h1>
          {video.visibility !== "public" && (
            <p className="mt-1 inline-flex items-center gap-1.5 text-[12px] text-[#c9a3ad]"><CubeIcon name={video.visibility === "private" ? "lock" : "link"} size={14} /> {video.visibility === "private" ? "Private: only you can see this" : "Unlisted: anyone with the link can watch"}</p>
          )}
          {/* Two lines (owner, 21 Dec 2026): Translate with Nana, likes and Gift on the first; the channel, Subscribe, Share and Save on the
              second. */}
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 [&_[data-cube-translate]]:mt-0">
            {!scheduled && <CubeTranslate video={video} signedIn={!!user} tr={tr} onDone={(t) => { if (control && (t?.captions === "track" || tr?.captions === "track")) setTrAt(Math.floor(control.time())); setTr(t); }} />}
            <Actions part="react" video={video} me={me} signedIn={!!user} onLikes={(likes, like) => setData((d) => d && { ...d, video: { ...d.video, likes }, me: { ...(d.me ?? defaultMe()), like } })} onSaved={(watchLater) => setData((d) => d && { ...d, me: { ...(d.me ?? defaultMe()), watchLater } })}
              onGift={(q) => setData((d) => d && { ...d, video: { ...d.video, gifts: (d.video.gifts ?? 0) + q } })} />
          </div>
          <div className="mt-3 flex items-center gap-x-2 gap-y-3 sm:flex-wrap sm:gap-x-4">
            <ChannelBlock video={video} me={me} signedIn={!!user} mine={mine} onChange={(m) => setData((d) => d && { ...d, me: { ...(d.me ?? defaultMe()), ...m.me }, video: { ...d.video, channel: { ...d.video.channel, subscribers: m.subscribers ?? d.video.channel.subscribers } } })} />
            <Actions part="keep" video={video} me={me} signedIn={!!user} onLikes={(likes, like) => setData((d) => d && { ...d, video: { ...d.video, likes }, me: { ...(d.me ?? defaultMe()), like } })} onSaved={(watchLater) => setData((d) => d && { ...d, me: { ...(d.me ?? defaultMe()), watchLater } })}
              onGift={(q) => setData((d) => d && { ...d, video: { ...d.video, gifts: (d.video.gifts ?? 0) + q } })} />
          </div>
          <VideoGifts video={video} />
          <GiftShowWatcher uid={video.channelUid} toName={video.channel.name} cubeVideoId={video.id} />
          {tr && <CubeTranslatedLines tr={tr} control={control} />}
          <Description video={tr ? { ...video, description: tr.description } : video} scheduled={scheduled} />
          {!scheduled && <CubeAiSummary video={tr ? { ...video, ...(tr.summary ? { summary: tr.summary } : {}), ...(tr.chapters ? { chapters: tr.chapters } : {}) } : video} control={control} onReady={(r) => setData((d) => d && { ...d, video: { ...d.video, aiPending: false, ...(r.summary ? { summary: r.summary } : {}), ...(r.chapters?.length ? { chapters: r.chapters } : {}) } })} />}
          <CubeComments video={video} signedIn={!!user} myUid={user?.uid} myName={profile?.displayName} myAvatar={profile?.avatar} />
          <div className="lg:hidden"><UpNext videos={upNext} autoplay={autoplay} onAutoplay={changeAutoplay} /></div>
        </div>
      </div>
      <aside className="hidden min-w-0 lg:block" aria-label="Up next"><UpNext videos={upNext} autoplay={autoplay} onAutoplay={changeAutoplay} /></aside>
    </div>
  );
}

const defaultMe = (): CubeMyState => ({ subscribed: false, bell: false, like: 0, watchLater: false });

function signInHref() {
  return `/login?next=${encodeURIComponent(location.pathname + location.search)}`;
}

function ChannelBlock({ video, me, signedIn, mine, onChange }: {
  video: CubeVideoView; me?: CubeMyState; signedIn: boolean; mine: boolean;
  onChange: (m: { me: Partial<CubeMyState>; subscribers?: number }) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const c = video.channel;
  async function subscribe(subscribed: boolean, bell?: boolean) {
    if (!signedIn) { location.href = signInHref(); return; }
    setBusy(true); setErr("");
    const before = { subscribed: !!me?.subscribed, bell: !!me?.bell };
    onChange({ me: { subscribed, bell: bell ?? (subscribed ? before.bell : false) } });
    try {
      const r = await cubeApi<{ subscribed: boolean; bell: boolean; subscribers: number }>(`/api/cube/channels/${encodeURIComponent(c.username)}/subscribe`, { body: { subscribed, ...(bell !== undefined ? { bell } : {}) }, signedIn: true });
      onChange({ me: { subscribed: r.subscribed, bell: r.bell }, subscribers: r.subscribers });
    } catch (e) {
      onChange({ me: before });
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3 sm:flex-none">
      <Link href={cubeHref.channel(c.username)} className="cube-focus shrink-0 rounded-full">
        {/* a channel's own icon is shown whole (contain), the account's picture as a round photo */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {c.brandLogo ? <img src={c.brandLogo} alt="" className="h-[42px] w-[42px] rounded-xl bg-[#1a1a1a] object-contain p-0.5 ring-1 ring-[#2a2a2a]" /> : <Avatar src={c.avatar} alt="" size={42} className="!border-[#2a2a2a]" />}
      </Link>
      <div className="min-w-0 flex-1 sm:flex-none">
        <Link href={cubeHref.channel(c.username)} className="cube-focus block truncate rounded text-[15px] font-semibold text-white hover:text-[#f0d79a]">{c.brandName || c.name}<ChannelTick verified={c.verified} /></Link>
        <p className="truncate text-[12px] text-[#a3a3a3]">{formatSubscribers(c.subscribers)}</p>
      </div>
      {mine ? (
        <Link href={cubeHref.studioVideo(video.id)} className="cube-btn cube-btn-ghost ml-1"><CubeIcon name="edit" size={18} /> Edit video</Link>
      ) : me?.subscribed ? (
        <div className="ml-1 flex items-center gap-1">
          <button type="button" disabled={busy} onClick={() => subscribe(false)} className="cube-btn cube-btn-ghost" aria-pressed="true">Subscribed</button>
          <button type="button" disabled={busy} onClick={() => subscribe(true, !me.bell)} className="cube-iconbtn bg-[#222]" aria-pressed={me.bell} aria-label={me.bell ? "Turn off notifications for this channel" : "Notify me of new videos from this channel"}>
            <CubeIcon name={me.bell ? "bellOn" : "bell"} size={20} className={me.bell ? "text-[#d4a64a]" : ""} />
          </button>
        </div>
      ) : (
        <button type="button" disabled={busy} onClick={() => subscribe(true)} className="cube-btn cube-btn-white ml-1"><CubeIcon name="bell" size={18} />Subscribe</button>
      )}
      {err && <p role="alert" className="basis-full text-[12px] text-[#e7a3b3]">{err}</p>}
    </div>
  );
}

function Actions({ part, video, me, signedIn, onLikes, onSaved, onGift }: {
  part: "react" | "keep"; // react: likes and Gift (beside Translate); keep: Share and Save (beside the channel)
  video: CubeVideoView; me?: CubeMyState; signedIn: boolean;
  onLikes: (likes: number, like: 1 | -1 | 0) => void; onSaved: (saved: boolean) => void; onGift: (quantity: number) => void;
}) {
  const [msg, setMsg] = useState("");
  const [sharing, setSharing] = useState(false);
  const [busy, setBusy] = useState(false);
  const like = me?.like ?? 0;
  useEffect(() => { if (!msg) return; const t = setTimeout(() => setMsg(""), 2500); return () => clearTimeout(t); }, [msg]);

  async function rate(value: 1 | -1) {
    if (!signedIn) { location.href = signInHref(); return; }
    const nextValue: 1 | -1 | 0 = like === value ? 0 : value;
    const before = { likes: video.likes, like };
    const optimistic = video.likes + (nextValue === 1 ? 1 : 0) - (like === 1 ? 1 : 0);
    onLikes(Math.max(0, optimistic), nextValue);
    setBusy(true);
    try {
      const r = await cubeApi<{ likes: number; like: 1 | -1 | 0 }>(`/api/cube/videos/${encodeURIComponent(video.id)}/like`, { body: { value: nextValue }, signedIn: true });
      onLikes(r.likes, r.like);
    } catch (e) {
      onLikes(before.likes, before.like);
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  // A share earns the creator fan points (POST share; the server counts it within the day's cap). Never bothers the viewer.
  const shared = () => { if (signedIn) cubeApi(`/api/cube/videos/${encodeURIComponent(video.id)}/share`, { method: "POST", body: {}, signedIn: true }).catch(() => {}); };
  // Share opens the menu (Adams, 15 Dec 2026): Share to Moments and Share to Journals for a public video, then another app or Copy link.
  function share() { setSharing(true); }
  // Save opens YouTube's Save list (Adams, 15 Dec 2026): Watch later and the member's own playlists (components/cube/CubePlaylists.tsx).
  const [saving, setSaving] = useState(false);
  function save() {
    if (!signedIn) { location.href = signInHref(); return; }
    setSaving(true);
  }
  async function setWatchLater(saved: boolean) {
    onSaved(saved);
    try {
      const r = await cubeApi<{ saved: boolean }>(`/api/cube/videos/${encodeURIComponent(video.id)}/watch-later`, { body: { saved }, signedIn: true });
      onSaved(r.saved);
      setMsg(r.saved ? "Saved to Watch later" : "Removed from Watch later");
    } catch (e) {
      onSaved(!saved);
      setMsg((e as Error).message);
    }
  }

  return (
    <div className="relative flex min-w-0 max-w-full items-center gap-2 sm:ml-auto">
      <div className="cube-scroll-x flex min-w-0 items-center gap-2">
        {part === "react" && <>
        <div className="flex shrink-0 overflow-hidden rounded-full bg-[#222]">
          <button type="button" disabled={busy} onClick={() => rate(1)} aria-pressed={like === 1} aria-label={`I like this (${video.likes} ${video.likes === 1 ? "like" : "likes"})`} className="cube-focus flex items-center gap-2 py-2 pl-4 pr-3 text-[14px] font-semibold text-white hover:bg-[#2e2e2e]">
            <CubeIcon name="like" size={20} filled={like === 1} className={like === 1 ? "text-[#d4a64a]" : ""} /> {compactCount(video.likes)}
          </button>
          <span className="my-2 w-px bg-[#3a3a3a]" aria-hidden="true" />
          <button type="button" disabled={busy} onClick={() => rate(-1)} aria-pressed={like === -1} aria-label="I dislike this" className="cube-focus flex items-center py-2 pl-3 pr-4 text-white hover:bg-[#2e2e2e]">
            <CubeIcon name="dislike" size={20} filled={like === -1} />
          </button>
        </div>
        <CubeGiftButton to={{ uid: video.channel.uid, username: video.channel.username, name: video.channel.name }} context="cube" cubeVideoId={video.id} forTitle={video.title}
          label={video.gifts ? `Gift · ${compactCount(video.gifts)}` : "Gift"} onSent={(g) => { onGift(g.quantity); setMsg("Gift sent. Thank you!"); }} />
        </>}
        {part === "keep" && <>
        <button type="button" onClick={share} aria-label="Share" className="cube-btn cube-btn-ghost shrink-0 max-sm:!px-2.5"><CubeIcon name="share" size={20} /><span className="max-sm:hidden"> Share</span></button>
        {sharing && <ShareMenu shareRef={video.visibility === "public" && !video.ageRestricted ? { kind: "cube", id: video.id } : null} url={creatorLink(`${location.origin}${cubeHref.watch(video.id)}`, video.channel.username)} title={video.title} onShared={shared} onClose={() => setSharing(false)} />}
        <button type="button" onClick={save} aria-haspopup="dialog" aria-expanded={saving} aria-label={me?.watchLater ? "Saved" : "Save"} className="cube-btn cube-btn-ghost shrink-0 max-sm:!px-2.5">
          <CubeIcon name={me?.watchLater ? "check" : "playlist"} size={20} className={me?.watchLater ? "text-[#d4a64a]" : ""} /><span className="max-sm:hidden"> {me?.watchLater ? "Saved" : "Save"}</span>
        </button>
        {saving && <SaveDialog videoId={video.id} watchLater={!!me?.watchLater} onWatchLater={setWatchLater} onMessage={setMsg} onClose={() => setSaving(false)} />}
        </>}
      </div>
      <p role="status" aria-live="polite" className={`pointer-events-none absolute right-0 top-full z-10 mt-2 whitespace-nowrap rounded-lg bg-[#f1f1f1] px-3 py-1.5 text-[13px] font-medium text-[#0b0b0b] shadow-lg transition-opacity ${msg ? "opacity-100" : "opacity-0"}`}>{msg}</p>
    </div>
  );
}

function Description({ video, scheduled }: { video: CubeVideoView; scheduled?: boolean }) {
  const [open, setOpen] = useState(false);
  const when = video.publishedAt || video.createdAt;
  if (scheduled) {
    return (
      <section aria-label="Description" className="mt-4 rounded-xl bg-[#1a1a1a] p-3 text-[14px] text-[#e5e5e5]">
        <p className="font-semibold text-white">{upcomingLabel(video)}{(video.reminders ?? 0) > 0 ? ` · ${compactCount(video.reminders ?? 0)} waiting` : ""}</p>
        <div className={`mt-1 whitespace-pre-wrap break-words leading-relaxed ${open ? "" : "line-clamp-3"}`}>{video.description || <span className="text-[#8f8f8f]">No description.</span>}</div>
        {(video.description || "").length > 180 && <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="cube-focus mt-1 rounded font-semibold text-white">{open ? "Show less" : "…more"}</button>}
      </section>
    );
  }
  const long = (video.description || "").length > 180 || (video.description || "").split("\n").length > 3 || video.tags.length > 0;
  return (
    <section aria-label="Description" className="mt-4 rounded-xl bg-[#1a1a1a] p-3 text-[14px] text-[#e5e5e5]">
      <p className="font-semibold text-white">
        {open ? `${video.views.toLocaleString("en-NG")} ${video.views === 1 ? "view" : "views"}` : formatViews(video.views)} · <span title={formatDate(when)}>{open ? formatDate(when) : timeAgo(when)}</span>
        {!open && video.tags.slice(0, 3).map((t) => <span key={t} className="ml-2 font-normal text-[#e8c77d]">#{t.replace(/\s+/g, "")}</span>)}
      </p>
      <div className={`mt-1 whitespace-pre-wrap break-words leading-relaxed ${open ? "" : "line-clamp-3"}`}>{video.description || <span className="text-[#8f8f8f]">No description.</span>}</div>
      {video.valentine && <div className="mt-2"><StoryNote kind="cube" id={video.id} /></div>}
      {open && (
        <dl className="mt-3 grid gap-1 text-[13px] text-[#bdbdbd]">
          <div><dt className="inline font-semibold text-white">Category: </dt><dd className="inline"><Link href={cubeHref.home("home", video.category)} className="cube-focus rounded text-[#e8c77d] hover:underline">{video.category}</Link></dd></div>
          {video.tags.length > 0 && <div><dt className="inline font-semibold text-white">Tags: </dt><dd className="inline">{video.tags.map((t) => <Link key={t} href={cubeHref.search(t)} className="cube-focus mr-2 rounded text-[#e8c77d] hover:underline">#{t.replace(/\s+/g, "")}</Link>)}</dd></div>}
          {video.madeForKids && <div className="text-[#a3a3a3]">Made for kids</div>}
        </dl>
      )}
      {long && <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="cube-focus mt-1 rounded font-semibold text-white">{open ? "Show less" : "…more"}</button>}
    </section>
  );
}

function UpNext({ videos, autoplay, onAutoplay }: { videos: CubeVideoView[]; autoplay: boolean; onAutoplay: (on: boolean) => void }) {
  return (
    <section className="mt-6 lg:mt-0" aria-labelledby="cube-upnext">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id="cube-upnext" className="text-[16px] font-semibold text-white">Up next</h2>
        {videos.length > 0 && <AutoplaySwitch on={autoplay} onChange={onAutoplay} />}
      </div>
      {videos.length === 0 ? (
        <p className="text-[13px] text-[#8f8f8f]">More videos will show here as NotesCube grows.</p>
      ) : (
        <div className="space-y-3">{videos.map((v, i) => i === 0 && autoplay
          ? <div key={v.id} className="rounded-xl ring-2 ring-[#d4a64a] ring-offset-2 ring-offset-[#0f0f0f]" data-cube-plays-next>
              <p className="px-2 pt-1 text-[11px] font-bold tracking-wide text-[#d4a64a]">PLAYS NEXT</p>
              <VideoRow v={v} compact />
            </div>
          : <VideoRow key={v.id} v={v} compact />)}</div>
      )}
    </section>
  );
}

function WatchSkeleton() {
  return (
    <div className="mx-auto grid max-w-[1720px] gap-6 sm:px-5 sm:pt-5 lg:grid-cols-[minmax(0,1fr)_400px]" aria-busy="true" aria-label="Loading the video">
      <div className="min-w-0">
        <div className="cube-shimmer aspect-video w-full sm:rounded-2xl" />
        <div className="space-y-3 px-3 pt-4 sm:px-0">
          <div className="cube-shimmer h-5 w-3/4 rounded" />
          <div className="flex items-center gap-3"><div className="cube-shimmer h-10 w-10 rounded-full" /><div className="cube-shimmer h-4 w-40 rounded" /></div>
          <div className="cube-shimmer h-20 w-full rounded-xl" />
        </div>
      </div>
      <div className="hidden lg:block"><RowSkeletons count={6} compact /></div>
    </div>
  );
}

export function WatchNotFound() {
  return <CubeEmpty title="This video isn't available" action={<Link href="/cube" className="cube-btn cube-btn-maroon">Back to NotesCube</Link>}>It may be private, removed, or the link may be wrong.</CubeEmpty>;
}
