"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import GiftButton from "@/components/GiftButton";
import SubscribeButton from "@/components/SubscribeButton";
import ReportDialog from "@/components/moments/ReportDialog";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { GiftArtStyles } from "@/components/GiftArt";
import { capi } from "@/components/community/api";
import { useGoLive } from "@/components/lives/useGoLive";
import { mediaApi } from "@/lib/media-client";
import { MEDIA_PINNED_MAX, REMIX_KIND_LABEL } from "@/lib/media-rules";
import { loadSaved } from "@/lib/clockit-client";
import type { ClockitTile } from "@/lib/clockit-server";
import type { ClockitProfile as Profile, LiveTile, ProfileTile, SoundTile } from "@/lib/clockit-profile-server";
import type { LiveCard } from "@/lib/profile-lives-server";
import { clockitLiveHref } from "@/lib/live-destinations";
import { CLOCKIT_NAME, CLOCKIT_PATH, clockitAnalyticsHref, clockitHref } from "@/lib/clockit";
import { MESSAGES_LIVE } from "@/lib/moments-rules";
import { formatNaira } from "@/lib/booking-time";
import { firstName } from "@/lib/fans";
import {
  PINNED_LABEL, TAB_ICON, TAB_LABEL, clockitProfileHref, isProfileTab, isProfileView, pinLimitNote, short, tabsFor, trend, withPin, type ProfileTab, type ProfileView,
} from "@/lib/clockit-profile";
import ClockitBar from "./ClockitBar";
import { CLOCKIT_GO_LIVE_PATH } from "./ClockitLive";
import { DarkFollow, FansList, GiftKindsRow, GiftsList, PeopleList, card, chip, useFanBoard } from "./ClockitProfileLists";
import PlatformLinks from "@/components/profile/PlatformLinks";

// 👌 A ClockIt-Na profile (Adams, 21 Dec 2026; mockups in docs/mockups/clockit-profile, lib/clockit-profile.ts). Dark, like the feed. Opened
// from the picture or name on any ClockIt and from Profile on ClockIt-Na's bar:
// - anyone's: their picture (LIVE when they're live, which opens the live), name, @username and bio; following, followers, likes on their
//   ClockIts, views on all of them and ClockIts; Follow, Message (the shared Inbox) and Gift; #NotesApp profile ›, NotesCube channel › and NotesDrama › (when they have them) and Subscribe when they
//   take subscribers; their top three fans with the leaderboard one tap away; tabs Videos (pinned first, marked 📌 PINNED), Lives, Remixes and Sounds; ⋯ with Share,
//   Report and Block.
// - your own: Edit profile, Share profile (link and QR code), 📊 Analytics (your full analytics, /clockit/analytics) and Go live; your 7
//   days of Analytics, whose Open › goes to the same page; My fans and Gifts; Saved; 📌 Pin / Unpin on each of your videos.
// - the lists (fans, gifts, followers, following, friends) open as their own page on a phone and as the right-hand panel on a computer,
//   with ?view= in the address so Back closes them.
// A private account (a teen's for someone they don't follow back, or a block) shows only its details and Follow, as on #NotesApp.
export default function ClockitProfile({ username, view: firstView, tab: firstTab }: { username: string; view: ProfileView | null; tab: ProfileTab }) {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState("");
  const [view, setViewState] = useState<ProfileView | null>(firstView);
  const [tab, setTabState] = useState<ProfileTab>(firstTab);
  const [live, setLive] = useState<(LiveCard & { canJoin: boolean }) | null>(null);
  const [gift, setGift] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<ClockitTile[] | null>(null);
  const [pinning, setPinning] = useState(""); // the video being pinned or unpinned
  const [pinNote, setPinNote] = useState<{ text: string; studio?: boolean } | null>(null);
  const { board, error: boardErr } = useFanBoard(username, user);
  const goLive = useGoLive();

  // The profile, once we know who is looking (followers-only videos and teen rules depend on it).
  const load = useCallback(() => {
    mediaApi<Profile>(`/api/clockit/profile?u=${encodeURIComponent(username)}`).then((x) => { setP(x); setErr(""); }).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load this profile."));
  }, [username]);
  useEffect(() => { if (user !== undefined) load(); }, [user, load]);
  // Live now: Notes Live's own answer for this profile (only lives their host left ClockIt-Na ticked on).
  useEffect(() => {
    if (user === undefined) return;
    let on = true;
    capi<{ live: (LiveCard & { canJoin: boolean }) | null }>(`/api/lives?profile=${encodeURIComponent(username)}`).then((r) => on && setLive(r.live && r.live.clockit !== false ? r.live : null)).catch(() => {});
    return () => { on = false; };
  }, [user, username]);
  useEffect(() => { if (tab === "saved" && p?.self && !saved) loadSaved().then((r) => setSaved(r.videos)).catch(() => setSaved([])); }, [tab, p?.self, saved]);

  // ?view= and ?tab= follow what's open, so a shared link opens on it and Back closes a list.
  const go = (v: ProfileView | null, t: ProfileTab = tab) => {
    setViewState(v); setTabState(t);
    window.history.pushState(window.history.state, "", clockitProfileHref(username, { ...(v ? { view: v } : {}), tab: t }));
    if (v) window.scrollTo?.({ top: 0 });
  };
  useEffect(() => {
    const pop = () => {
      const q = new URLSearchParams(window.location.search);
      const v = q.get("view"), t = q.get("tab");
      setViewState(isProfileView(v) ? v : null); setTabState(isProfileTab(t) ? t : "videos");
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  const back = () => (window.history.length > 1 ? router.back() : router.push(CLOCKIT_PATH));
  const url = typeof window === "undefined" ? clockitProfileHref(username) : `${window.location.origin}${clockitProfileHref(username)}`;

  async function block() {
    setMenu(false);
    if (!user || !p) return;
    const fn = firstName(p.owner.displayName);
    if (!window.confirm(`Block ${fn}? They won't be able to message you or see your moments, and you won't be able to gift each other. You can unblock them in Messages.`)) return;
    try {
      const r = await fetch("/api/messages/block", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ uid: p.owner.uid, block: true }) });
      const j = await r.json().catch(() => ({}));
      setNote(r.ok ? `${fn} is blocked.` : j.error || "Couldn't block them.");
      if (r.ok) load();
    } catch { setNote("Couldn't block them."); }
  }

  // Pin or unpin one of your own videos, right on the grid (the server checks that it's yours, and the limit).
  async function pin(v: ProfileTile) {
    if (!p?.self || pinning) return;
    const on = !v.pinned, here = p.videos.filter((x) => x.pinned).length;
    setPinNote(null);
    if (on && here >= MEDIA_PINNED_MAX) return setPinNote({ text: pinLimitNote(here) });
    setPinning(v.id);
    try {
      await mediaApi(`/api/media/posts/${encodeURIComponent(v.id)}`, { method: "PATCH", body: { pinned: on }, signedIn: true });
      setP((x) => x && { ...x, videos: withPin(x.videos, v.id, on, new Date().toISOString()) });
      setPinNote({ text: on ? "Pinned. It now shows first on your profile." : "Unpinned." });
    } catch (e) {
      const text = e instanceof Error ? e.message : "Couldn't save that.";
      const limit = /^You can pin up to/.test(text);
      setPinNote({ text: limit ? pinLimitNote(here) : text, studio: limit });
    } finally { setPinning(""); }
  }

  const shell = (children: React.ReactNode) => (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#0d0a0b] text-white" data-clockit-profile>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      <ClockitBar onClockit={() => router.push(CLOCKIT_PATH)} here={false} profileHere={!!p?.self} />
    </div>
  );
  if (err) return shell(<div className="grid min-h-full place-items-center p-6 text-center"><div><p className="font-ui text-lg font-bold">{err}</p><Link href={`/u/${username}`} className="mt-3 inline-block text-sm text-[#e8859f] underline">Open @{username} on #NotesApp</Link></div></div>);
  if (!p) return shell(<p className="grid min-h-full place-items-center text-sm text-white/60">Loading…</p>);

  const o = p.owner;
  const fn = firstName(o.displayName);
  const others = !p.self;
  const isLive = !!live;
  const loginHref = `/login?next=${encodeURIComponent(clockitProfileHref(username))}`;
  const top3 = board && !board.hidden ? board.rows.filter((r) => r.place <= 3).sort((a, b) => a.place - b.place) : [];
  const openGift = others ? () => (user ? setGift(true) : (window.location.href = loginHref)) : undefined;
  const subscribe = others && p.visible ? <SubscribeButton username={o.username} publisherUid={o.uid} creatorName={o.displayName} /> : null;

  const count = (n: number | null, label: string, v?: ProfileView) => {
    const inner = <><b className="block font-ui text-[15px] font-extrabold">{n === null ? "—" : short(n)}</b><small className="font-ui text-[11px] text-white/60">{label}</small></>;
    return v && n !== null && p.lists ? <button type="button" onClick={() => go(v)} className="min-w-[56px] text-center hover:opacity-80">{inner}</button> : <div className="min-w-[56px] text-center" title={n === null ? "Kept private" : undefined}>{inner}</div>;
  };

  // ── The details: picture, name, counts, actions, bio, links ──
  const details = (
    <div className="px-4 pb-2 text-center lg:px-0 lg:text-left">
      <div className="relative mx-auto mt-2 w-fit lg:mx-0">
        {isLive ? (
          <Link href={clockitLiveHref(live!.id)} aria-label={`${o.displayName} is live: join`} className="block rounded-full border-2 border-[#e5122f] p-[2px]">
            <Avatar src={o.avatar} alt={o.displayName} size={84} square={o.isOrg} />
            <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 rounded bg-[#e5122f] px-1.5 py-px font-ui text-[9px] font-extrabold tracking-wide">LIVE</span>
          </Link>
        ) : <Avatar src={o.avatar} alt={o.displayName} size={88} square={o.isOrg} />}
      </div>
      <h1 className="mt-3 flex items-center justify-center font-ui text-lg font-extrabold lg:justify-start">{o.displayName}<NameBadgeIcons username={o.username} size={16} onDark /></h1>
      <p className="font-ui text-xs text-white/60">@{o.username}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-2 lg:justify-start" data-clockit-counts>
        {count(p.counts.following, "Following", "following")}
        {count(p.counts.followers, "Followers", "followers")}
        {count(p.visible ? p.counts.likes : null, "Likes")}
        {typeof p.counts.views === "number" && count(p.counts.views, "Views")}
        {count(p.visible ? p.counts.clockits : null, "ClockIts")}
      </div>
      {others ? (
        <div className="mx-auto mt-3 flex max-w-sm gap-1.5 lg:mx-0">
          <DarkFollow user={user} username={o.username} following={p.rel.youFollow} followsYou={p.rel.followsYou} wide onChange={(on) => setP((x) => x && { ...x, rel: { ...x.rel, youFollow: on }, counts: { ...x.counts, followers: Math.max(0, x.counts.followers + (on ? 1 : -1)) } })} />
          {MESSAGES_LIVE && <Link href={user ? `/messages/new?to=${encodeURIComponent(o.username)}` : `/login?next=${encodeURIComponent(`/messages/new?to=${o.username}`)}`} className={`${chip} flex flex-1 items-center justify-center py-2 text-[13px]`}>💬 Message</Link>}
          {p.visible && <button type="button" onClick={openGift} className={`${chip} flex-1 py-2 text-[13px]`}>🎁 Gift</button>}
        </div>
      ) : (
        <div className="mx-auto mt-3 flex max-w-sm gap-1.5 lg:mx-0">
          <Link href="/profile/edit" className={`${chip} flex flex-1 items-center justify-center py-2 text-[13px]`}>Edit profile</Link>
          <button type="button" onClick={() => setSharing(true)} className={`${chip} flex-1 py-2 text-[13px]`}>Share profile</button>
          <Link href={clockitAnalyticsHref()} className={`${chip} flex flex-1 items-center justify-center whitespace-nowrap py-2 text-[13px]`} data-clockit-analytics-button>📊 Analytics</Link>
          {goLive && <Link href={CLOCKIT_GO_LIVE_PATH} className="flex flex-1 items-center justify-center rounded-lg bg-[#e5122f] py-2 font-ui text-[13px] font-bold hover:bg-[#c90f28]">🔴 Go live</Link>}
        </div>
      )}
      {o.bio && <p className="mx-auto mt-3 max-w-md whitespace-pre-line text-[13px] leading-snug text-white/85 lg:mx-0">{o.bio}</p>}
      {/* Their other #NotesApp profiles (components/profile/PlatformLinks.tsx): #NotesApp, NotesCube and NotesDrama. */}
      <PlatformLinks links={p.platforms ?? []} tone="clockit" className="mt-3 justify-center lg:justify-start" label={`${o.displayName} on #NotesApp`}>{subscribe}</PlatformLinks>
      {isLive && <p className="mt-2 font-ui text-xs"><Link href={clockitLiveHref(live!.id)} className="font-bold text-[#ff6a88] underline">{live!.canJoin ? `Live now · ${live!.watching.toLocaleString("en-GB")} watching` : `Live now (for ${live!.audience})`}</Link></p>}
      {note && <p role="status" className="mt-2 text-xs text-white/70">{note}</p>}
    </div>
  );

  // ── Your 7 days (your own profile only) ──
  const a = p.analytics;
  const stat = (label: string, value: string, t: ReturnType<typeof trend>) => (
    <div className="rounded-lg bg-[#241c1f] p-2"><b className="block font-ui text-sm font-extrabold">{value}</b><small className="block font-ui text-[10.5px] text-white/60">{label}</small>{t && <span className={`font-ui text-[10px] font-bold ${t.up ? "text-[#5fd38a]" : "text-[#ff8a8a]"}`}>{t.text}</span>}</div>
  );
  const analytics = a && (
    <div className={`${card} mx-3 mt-3 p-3 lg:mx-0`} data-clockit-analytics>
      <p className="flex items-center justify-between font-ui text-[13px] font-extrabold">📊 Analytics · last 7 days<Link href={clockitAnalyticsHref()} className="text-xs text-[#e8859f]">Open ›</Link></p>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {stat("Views", short(a.views.now), trend(a.views.now, a.views.before))}
        {stat("Followers", `+${short(a.followers.now)}`, trend(a.followers.now, a.followers.before))}
        {stat("Gifts earned", formatNaira(a.giftsKobo.now), trend(a.giftsKobo.now, a.giftsKobo.before))}
      </div>
    </div>
  );
  const shortcuts = p.self && (
    <div className="mx-3 mt-2 flex gap-1.5 lg:mx-0">
      <button type="button" onClick={() => go("fans")} className={`${chip} flex-1 py-2`}>🏆 My fans</button>
      <button type="button" onClick={() => go("gifts")} className={`${chip} flex-1 py-2`}>🎁 Gifts</button>
    </div>
  );

  // ── Top fans and gifts ──
  const fansStrip = p.visible && (
    <button type="button" onClick={() => go("fans")} className={`${card} mx-3 mt-3 flex w-[calc(100%-1.5rem)] items-center gap-2 px-3 py-2 text-left hover:bg-[#241c1f] lg:mx-0 lg:w-full`} data-clockit-topfans>
      <span className="flex">{top3.length ? top3.map((r) => <span key={r.uid} className="relative -mr-1.5 rounded-full border-2 border-[#1a1416]"><Avatar src={r.avatar} alt={r.displayName} size={26} /><span className="absolute -bottom-1.5 -right-1.5 text-[11px]">{["🥇", "🥈", "🥉"][r.place - 1]}</span></span>) : <span className="text-base">🏆</span>}</span>
      <b className="ml-2 font-ui text-xs">Top fans</b>
      <span className="ml-auto font-ui text-[11px] font-bold text-[#e8859f]">Leaderboard ›</span>
    </button>
  );
  const fansCard = p.visible && (
    <div className={`${card} mt-3 hidden p-3 lg:block`}>
      <p className="flex items-center justify-between font-ui text-[13px] font-extrabold">🏆 Top fans<button type="button" onClick={() => go("fans")} className="text-xs text-[#e8859f]">All ›</button></p>
      {!board ? <p className="mt-2 text-xs text-white/50">{boardErr || "Loading…"}</p> : board.hidden ? <p className="mt-2 text-xs text-white/60">{fn} keeps this list private.</p> : !top3.length ? <p className="mt-2 text-xs text-white/60">No fans on the list yet.</p> : (
        <ul className="mt-2 space-y-1.5">{top3.map((r) => <li key={r.uid}><Link href={clockitProfileHref(r.username)} className="flex items-center gap-2 text-sm hover:opacity-80"><span>{["🥇", "🥈", "🥉"][r.place - 1]}</span><Avatar src={r.avatar} alt={r.displayName} size={24} /><span className="truncate font-ui font-bold">{r.displayName}</span></Link></li>)}</ul>
      )}
    </div>
  );
  const giftsCard = p.visible && p.gifts && (
    <div className={`${card} mx-3 mt-3 p-3 lg:mx-0`}>
      <GiftArtStyles />
      <p className="flex items-center justify-between font-ui text-[13px] font-extrabold">🎁 Gifts sent to {fn}<button type="button" onClick={() => go("gifts")} className="text-xs text-[#e8859f]">All ›</button></p>
      {p.gifts.kinds.length ? <div className="mt-2"><GiftKindsRow kinds={p.gifts.kinds} max={4} size={26} /></div> : <p className="mt-1.5 text-xs text-white/60">No gifts yet.{others ? " Be the first." : ""}</p>}
    </div>
  );

  // ── The tabs and the grid ──
  const tabs = tabsFor(p.self);
  const tile = (v: ProfileTile | ClockitTile, href: string, extra?: React.ReactNode) => (
    <Link key={v.id} href={href} className="relative block aspect-[3/4] overflow-hidden bg-[#2b2226]" aria-label={v.caption || "A ClockIt"}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {v.cover && <img src={v.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
      <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/70 to-transparent" />
      <span className="absolute bottom-1 left-1.5 font-ui text-[11px] font-bold [text-shadow:0_1px_2px_#000]">▷ {short(v.viewCount)}</span>
      {extra}
    </Link>
  );
  const badge = (text: string, cls = "bg-[#e5122f]") => <em className={`absolute left-1 top-1 rounded px-1 py-px font-ui text-[9px] font-extrabold not-italic ${cls}`}>{text}</em>;
  const grid = (children: React.ReactNode) => <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 lg:grid-cols-6" data-clockit-grid>{children}</div>;
  const empty = (text: string, action?: React.ReactNode) => <div className="px-6 py-12 text-center text-sm text-white/60"><p>{text}</p>{action}</div>;
  // On your own profile each video has 📌 Pin (or Unpin) at its bottom right, beside the link and not inside it.
  const videoTile = (v: ProfileTile) => p.self ? (
    <div key={v.id} className="relative">
      {videoLink(v)}
      <button type="button" onClick={() => pin(v)} disabled={!!pinning} aria-label={`${v.pinned ? "Unpin" : "Pin"} ${v.caption || "this ClockIt"}`} className="absolute bottom-0 right-0 p-1 disabled:opacity-60" data-clockit-pin>
        <span className="block rounded-full bg-black/65 px-2 py-1 font-ui text-[10px] font-bold leading-none hover:bg-black/85">{pinning === v.id ? "…" : v.pinned ? "Unpin" : "📌 Pin"}</span>
      </button>
    </div>
  ) : videoLink(v);
  const videoLink = (v: ProfileTile) => tile(v, clockitHref({ username: o.username, start: v.id }), <>
    {v.pinned && badge(PINNED_LABEL)}
    {p.self && v.audience !== "everyone" && <em className={`absolute right-1 rounded ${v.pinned ? "top-5" : "top-1"} bg-black/60 px-1 py-px font-ui text-[9px] font-bold not-italic`}>{v.audience === "followers" ? "Followers" : "Subscribers"}</em>}
  </>);
  const liveTile = (l: LiveTile) => (
    <Link key={`${l.kind}-${l.id}`} href={l.kind === "replay" ? l.href : clockitHref({ username: o.username, start: l.id })} className="relative block aspect-[3/4] overflow-hidden bg-[#2b2226]" aria-label={l.title}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {l.poster && <img src={l.poster} alt="" className="h-full w-full object-cover" loading="lazy" />}
      <span className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/80 to-transparent" />
      {badge(l.kind === "replay" ? "Replay" : "Highlight")}
      <span className="absolute inset-x-1.5 bottom-1 line-clamp-2 font-ui text-[11px] font-bold leading-tight">{l.title}</span>
    </Link>
  );
  const soundRow = (s: SoundTile) => (
    <li key={s.id}><Link href={`/sounds/${encodeURIComponent(s.id)}`} className="flex items-center gap-3 border-b border-[#1d1719] px-4 py-2.5 hover:bg-white/5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {s.cover ? <img src={s.cover} alt="" className="h-11 w-11 rounded-lg object-cover" /> : <span className="grid h-11 w-11 place-items-center rounded-lg bg-[#2a2225] text-lg">♫</span>}
      <span className="min-w-0 flex-1"><b className="block truncate font-ui text-sm">{s.title}</b><span className="text-xs text-white/55">Original sound · @{o.username}</span></span>
      <span className="font-ui text-xs text-white/70">{short(s.uses)} use{s.uses === 1 ? "" : "s"}</span>
    </Link></li>
  );
  const pinLine = p.self && pinNote && (
    <p role="status" className="px-3 py-2 text-center text-xs text-white/75" data-clockit-pin-note>{pinNote.text}{pinNote.studio && <> <Link href="/profile/media" className="text-[#e8859f] underline">Open your Media studio</Link></>}</p>
  );
  const body = !p.visible ? empty(p.rel.youFollow ? `Only people ${fn} follows back can see their ClockIts.` : `${fn}'s ClockIts are private. Follow them to ask to see them.`)
    : tab === "videos" ? (p.videos.length ? <>{pinLine}{grid(p.videos.map(videoTile))}</> : empty(p.self ? "You haven't made a ClockIt yet." : "No ClockIts yet.", p.self ? <Link href="/clockit/create" className="mt-4 inline-block rounded-full bg-[#e5122f] px-5 py-2 font-ui text-sm font-bold">Make a ClockIt</Link> : null))
    : tab === "lives" ? (p.lives.length ? grid(p.lives.map(liveTile)) : empty(p.self ? "Your live replays and highlights show here." : "No lives or highlights yet."))
    : tab === "remixes" ? (p.remixes.length ? grid(p.remixes.map((r) => tile(r, clockitHref({ start: r.id }), <em className="absolute left-1 top-1 max-w-[90%] truncate rounded bg-black/60 px-1 py-px font-ui text-[9px] font-bold not-italic">@{r.username}{r.remixKind && r.remixKind !== "sound" ? ` · ${REMIX_KIND_LABEL[r.remixKind as keyof typeof REMIX_KIND_LABEL] ?? ""}` : ""}</em>))) : empty(`No one has remixed ${p.self ? "your" : `${fn}'s`} ClockIts yet.`))
    : tab === "sounds" ? (p.sounds.length ? <ul>{p.sounds.map(soundRow)}</ul> : empty(p.self ? "When a ClockIt of yours for everyone has its own sound, it becomes an Original sound others can use, and shows here." : "No Original sounds yet."))
    : /* saved */ (!saved ? empty("Loading…") : saved.length ? grid(saved.map((v) => tile(v, clockitHref({ start: v.id }), badge("Only you", "bg-black/60")))) : empty("Videos you save with the bookmark show here. Only you see them."));

  const tabBar = p.visible && (
    <div role="tablist" aria-label={`${o.displayName}'s ClockIts`} className="sticky top-0 z-10 flex overflow-x-auto border-b border-[#2a2225] bg-[#0d0a0b] font-ui text-[12px] sm:text-[13px] font-bold [scrollbar-width:none]">
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(null, t)}
          className={`flex-1 whitespace-nowrap px-2.5 py-2.5 ${tab === t ? "border-b-2 border-white text-white" : "text-white/55 hover:text-white/80"}`}>
          <span aria-hidden>{TAB_ICON[t]}</span> {TAB_LABEL[t]}{t === "videos" && p.videos.length ? ` ${short(p.videos.length)}` : ""}
        </button>
      ))}
    </div>
  );

  const list = view && (
    view === "fans" ? <FansList username={o.username} displayName={o.displayName} board={board} error={boardErr} user={user} onBack={() => go(null)} onGift={openGift} subscribe={subscribe} />
      : view === "gifts" ? <GiftsList username={o.username} displayName={o.displayName} user={user} onBack={() => go(null)} onGift={openGift} />
      : <PeopleList username={o.username} start={view} user={user} counts={p.counts} onBack={() => go(null)} />
  );

  // The top bar: ‹ back, their name, and ⋯ (Share, Report, Block) or, on your own, ☰.
  const topBar = (
    // On a phone, a list has its own ‹ back to the profile, so this bar steps aside while one is open.
    <div className={`${view ? "hidden lg:flex" : "flex"} items-center gap-2 px-3 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))]`}>
      <button type="button" onClick={back} aria-label="Back" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
      <p className="min-w-0 flex-1 truncate text-center font-ui text-[15px] font-bold">{p.self ? "Your profile" : o.displayName}<span className="ml-1.5 hidden font-normal text-white/60 sm:inline">on {CLOCKIT_NAME}</span></p>
      <div className="relative">
        <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label={p.self ? "Settings" : `More for @${o.username}`}
          className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">{p.self ? "☰" : "⋯"}</button>
        {menu && (
          <div role="menu" className="absolute right-0 top-11 z-30 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#1a1416] font-ui text-sm shadow-xl" onClick={() => setMenu(false)}>
            <button type="button" role="menuitem" onClick={() => setSharing(true)} className="block w-full px-4 py-3 text-left hover:bg-white/10">🔗 Share profile</button>
            {p.self ? <>
              <Link href="/profile/account" role="menuitem" className="block px-4 py-3 hover:bg-white/10">⚙️ Privacy and settings<span className="block text-xs text-white/55">Lists, online status, messages, blocked</span></Link>
              <Link href="/profile/media" role="menuitem" className="block px-4 py-3 hover:bg-white/10">▦ Media studio<span className="block text-xs text-white/55">Pin, edit and who sees each ClockIt</span></Link>
            </> : user ? <>
              <button type="button" role="menuitem" onClick={() => setReport(true)} className="block w-full px-4 py-3 text-left hover:bg-white/10">⚑ Report</button>
              <button type="button" role="menuitem" onClick={block} className="block w-full px-4 py-3 text-left text-[#ff8a8a] hover:bg-white/10">🚫 Block</button>
            </> : <Link href={loginHref} role="menuitem" className="block px-4 py-3 hover:bg-white/10">Sign in to report or block</Link>}
          </div>
        )}
      </div>
    </div>
  );

  return shell(
    <>
      {topBar}
      <div className="mx-auto w-full max-w-[1240px] lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8 lg:px-6 lg:pt-4">
        {/* Left on a computer; on a phone, hidden while a list is open. */}
        <aside className={`${view ? "hidden lg:block" : ""} lg:sticky lg:top-0 lg:self-start lg:pb-6`}>
          {details}
          {analytics}
          {shortcuts}
          <div className="lg:hidden">{fansStrip}</div>
          {fansCard}
          {giftsCard}
        </aside>
        <main className="min-w-0 pb-6 pt-3 lg:pt-0">
          {list ? <div className="lg:overflow-hidden lg:rounded-2xl lg:border lg:border-[#2a2225]">{list}</div> : <>{tabBar}{body}</>}
        </main>
      </div>
      {sharing && <ShareMenu shareRef={null} url={url} title={`${o.displayName} on ${CLOCKIT_NAME}`} onClose={() => setSharing(false)} />}
      {gift && typeof document !== "undefined" && createPortal(<GiftButton sheetOnly onClose={() => setGift(false)} publisherUid={o.uid} username={o.username} toName={o.displayName} toKind="creator" context="profile" />, document.body)}
      {report && typeof document !== "undefined" && createPortal(<ReportDialog kind="person" targetId={o.uid} extra={{ where: "a ClockIt-Na profile", href: clockitProfileHref(o.username) }} onClose={() => setReport(false)} />, document.body)}
    </>
  );
}
