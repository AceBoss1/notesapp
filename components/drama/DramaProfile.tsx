"use client";

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import GiftButton from "@/components/GiftButton";
import SubscribeButton from "@/components/SubscribeButton";
import ReportDialog from "@/components/moments/ReportDialog";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import { GiftArtStyles } from "@/components/GiftArt";
import { DarkFollow, useFanBoard } from "@/components/clockit/ClockitProfileLists";
import { useAuthUser, jobsApi } from "@/components/jobs/useAuthUser";
import { MESSAGES_LIVE } from "@/lib/moments-rules";
import { formatNaira } from "@/lib/booking-time";
import { firstName } from "@/lib/fans";
import { short, trend } from "@/lib/clockit-profile";
import type { DramaListCard } from "@/lib/drama";
import type { DramaProfile as Profile, DramaShow } from "@/lib/drama-profile-server";
import {
  DRAMA_ANALYTICS_PATH, DRAMA_TAB_ICON, DRAMA_TAB_LABEL, dramaProfileHref, dramaTabsFor, episodeHref, isDramaProfileTab, isDramaProfileView,
  type DramaProfileTab, type DramaProfileView,
} from "@/lib/drama-profile";
import { useMine } from "./dramaData";
import { useDramaHref, useOffDramaHref } from "./links";
import { DramaFansList, DramaGiftKinds, DramaGiftsList, DramaPeopleList, dcard, dchip } from "./DramaProfileLists";

// A creator's NotesDrama profile (Adams, 22 Dec 2026: "build Drama creator profile page with analytics, the Drama creator profile page
// should have same functions needed like others already created"; lib/drama-profile.ts). The ClockIt-Na profile's functions in NotesDrama's
// dark, gold look. Opened from the writer's name and picture on any series:
// - anyone's: their picture, name, @username and bio; following, followers, series, views and reactions; Follow, Message and Gift;
//   Subscribe when they take subscribers; #NotesApp profile ›, and their ClockIt-Na profile and NotesCube channel; their top three fans
//   with the leaderboard one tap away and the gifts they've been sent; tabs Series (seasons grouped) and Episodes; ⋯ with Share (link and
//   QR code), Report and Block.
// - your own: Edit profile, Share profile, 📊 Analytics and ＋ New series; your 7 days (Open › goes to /drama/analytics); My fans and
//   Gifts; Drafts and My list, which only you see.
// - the lists (fans, gifts, followers, following, friends) open as their own page on a phone and as the right-hand panel on a computer,
//   with ?view= in the address so Back closes them.
// A private account (a teen's for someone they don't follow back, or a block) shows only its details and Follow, as on #NotesApp.
export default function DramaProfile({ username, view: firstView, tab: firstTab }: { username: string; view: DramaProfileView | null; tab: DramaProfileTab }) {
  const router = useRouter();
  const href = useDramaHref();
  const off = useOffDramaHref();
  const user = useAuthUser();
  const [p, setP] = useState<Profile | null>(null);
  const [err, setErr] = useState("");
  const [view, setViewState] = useState<DramaProfileView | null>(firstView);
  const [tab, setTabState] = useState<DramaProfileTab>(firstTab);
  const [gift, setGift] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [note, setNote] = useState("");
  const { board, error: boardErr } = useFanBoard(username, user);
  const saved = useMine<DramaListCard>(p?.self && tab === "saved" ? user : undefined, "list");

  // The profile, once we know who is looking (teen rules and drafts depend on it).
  const load = useCallback(() => {
    jobsApi<Profile>(user, `/api/drama/profile?u=${encodeURIComponent(username)}`).then((x) => { setP(x); setErr(""); }).catch((e: Error) => setErr(e.message || "Couldn't load this profile."));
  }, [user, username]);
  useEffect(() => { if (user !== undefined) load(); }, [user, load]);

  // ?view= and ?tab= follow what's open, so a shared link opens on it and Back closes a list.
  const go = (v: DramaProfileView | null, t: DramaProfileTab = tab) => {
    setViewState(v); setTabState(t);
    window.history.pushState(window.history.state, "", href(dramaProfileHref(username, { ...(v ? { view: v } : {}), tab: t })));
    if (v) window.scrollTo?.({ top: 0 });
  };
  useEffect(() => {
    const pop = () => {
      const q = new URLSearchParams(window.location.search);
      const v = q.get("view"), t = q.get("tab");
      setViewState(isDramaProfileView(v) ? v : null); setTabState(isDramaProfileTab(t) ? t : "series");
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, []);

  const back = () => (window.history.length > 1 ? router.back() : router.push(href("/drama")));
  const url = typeof window === "undefined" ? dramaProfileHref(username) : `${window.location.origin}${href(dramaProfileHref(username))}`;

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

  const shell = (children: React.ReactNode) => <div className="min-h-[100dvh] bg-[#0b0505] pb-10 text-white" data-drama-profile>{children}</div>;
  if (err) return shell(<div className="grid min-h-[70dvh] place-items-center p-6 text-center"><div><p className="text-lg font-bold">{err}</p><Link href={href("/drama")} className="mt-3 inline-block text-sm text-[#e8cf8a] underline">Back to NotesDrama</Link></div></div>);
  if (!p) return shell(<p className="grid min-h-[70dvh] place-items-center text-sm text-white/60">Loading…</p>);

  const o = p.owner;
  const fn = firstName(o.displayName);
  const others = !p.self;
  const loginHref = `/login?next=${encodeURIComponent(href(dramaProfileHref(username)))}`;
  const top3 = board && !board.hidden ? board.rows.filter((r) => r.place <= 3).sort((a, b) => a.place - b.place) : [];
  const openGift = others ? () => (user ? setGift(true) : (window.location.href = loginHref)) : undefined;
  const subscribe = others && p.visible ? <SubscribeButton username={o.username} publisherUid={o.uid} creatorName={o.displayName} /> : null;

  const count = (n: number | null, label: string, v?: DramaProfileView) => {
    const inner = <><b className="block text-[15px] font-bold">{n === null ? "—" : short(n)}</b><small className="text-[11px] text-white/55">{label}</small></>;
    return v && n !== null && p.lists ? <button type="button" onClick={() => go(v)} className="min-w-[54px] text-center hover:opacity-80">{inner}</button> : <div className="min-w-[54px] text-center" title={n === null ? "Kept private" : undefined}>{inner}</div>;
  };
  const pill = "inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold hover:border-[#d8b45a]/70";

  // ── The details: picture, name, counts, actions, bio, links ──
  const details = (
    <div className="px-4 pb-2 text-center lg:px-0 lg:text-left">
      <div className="mx-auto mt-2 w-fit rounded-full border-2 border-[#d8b45a] p-[3px] lg:mx-0"><Avatar src={o.avatar} alt={o.displayName} size={84} square={o.isOrg} /></div>
      <h1 className="mt-3 flex items-center justify-center text-xl font-bold lg:justify-start">{o.displayName}<NameBadgeIcons username={o.username} size={16} onDark /></h1>
      <p className="text-xs text-white/55">@{o.username} · <span className="text-[#e8cf8a]">NotesDrama writer</span></p>
      <div className="mt-3 flex flex-wrap justify-center gap-x-3 gap-y-2 lg:justify-start" data-drama-counts>
        {count(p.counts.following, "Following", "following")}
        {count(p.counts.followers, "Followers", "followers")}
        {count(p.visible ? p.counts.series : null, "Series")}
        {count(p.counts.views, "Views")}
        {p.counts.reactions !== null && p.counts.reactions > 0 && count(p.counts.reactions, "Reactions")}
      </div>
      {others ? (
        <div className="mx-auto mt-4 flex max-w-sm gap-1.5 lg:mx-0">
          <DarkFollow user={user} username={o.username} following={p.rel.youFollow} followsYou={p.rel.followsYou} wide tone="drama" onChange={(on) => setP((x) => x && { ...x, rel: { ...x.rel, youFollow: on }, counts: { ...x.counts, followers: Math.max(0, x.counts.followers + (on ? 1 : -1)) } })} />
          {MESSAGES_LIVE && <a href={user ? off(`/messages/new?to=${encodeURIComponent(o.username)}`) : `/login?next=${encodeURIComponent(`/messages/new?to=${o.username}`)}`} className={`${dchip} flex flex-1 items-center justify-center py-2 text-[13px]`}>💬 Message</a>}
          {p.visible && <button type="button" onClick={openGift} className={`${dchip} flex-1 py-2 text-[13px]`}>🎁 Gift</button>}
        </div>
      ) : (
        <div className="mx-auto mt-4 grid max-w-sm grid-cols-2 gap-1.5 lg:mx-0" data-drama-own-actions>
          <a href={off("/profile/edit")} className={`${dchip} flex items-center justify-center py-2 text-[13px]`}>Edit profile</a>
          <button type="button" onClick={() => setSharing(true)} className={`${dchip} py-2 text-[13px]`}>Share profile</button>
          <Link href={href(DRAMA_ANALYTICS_PATH)} className="flex items-center justify-center rounded-full bg-[#d8b45a] py-2 text-[13px] font-semibold text-black hover:bg-[#e8cf8a]">📊 Analytics</Link>
          <Link href={href("/drama/studio")} className="flex items-center justify-center rounded-full bg-[#9b1b1b] py-2 text-[13px] font-semibold text-white hover:bg-[#b32222]">＋ New series</Link>
        </div>
      )}
      {o.bio && <p className="mx-auto mt-3 max-w-md whitespace-pre-line text-[13px] leading-snug text-white/85 lg:mx-0">{o.bio}</p>}
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2 lg:justify-start" data-drama-links>
        <a href={off(`/u/${o.username}`)} className={pill} data-notesapp-profile>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/brand/icon-192.png" alt="" width={16} height={16} className="h-4 w-4 rounded" />#NotesApp profile ›
        </a>
        {p.visible && <a href={off(p.links.clockit)} className={pill} data-clockit-link>👌 ClockIt-Na ›</a>}
        {p.visible && p.links.cube && <a href={off(p.links.cube)} className={pill} data-cube-link>▶ NotesCube channel ›</a>}
        {subscribe}
      </div>
      {note && <p role="status" className="mt-2 text-xs text-white/70">{note}</p>}
    </div>
  );

  // ── Your 7 days (your own profile only) ──
  const w = p.week;
  const stat = (label: string, value: string, t: ReturnType<typeof trend>) => (
    <div className="rounded-xl bg-white/[0.05] p-2"><b className="block text-sm font-bold">{value}</b><small className="block text-[10.5px] text-white/55">{label}</small>{t && <span className={`text-[10px] font-bold ${t.up ? "text-[#5fd38a]" : "text-[#ff8a8a]"}`}>{t.text}</span>}</div>
  );
  const week = w && (
    <div className={`${dcard} mx-3 mt-3 p-3 lg:mx-0`} data-drama-week>
      <p className="flex items-center justify-between text-[13px] font-bold">📊 Analytics · last 7 days<Link href={href(DRAMA_ANALYTICS_PATH)} className="text-xs text-[#e8cf8a]">Open ›</Link></p>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {stat("Views", short(w.views.now), trend(w.views.now, w.views.before))}
        {stat("Plays", short(w.plays.now), trend(w.plays.now, w.plays.before))}
        {stat("Followers", `+${short(w.followers.now)}`, trend(w.followers.now, w.followers.before))}
        {stat("Unlocks earned", formatNaira(w.earnedKobo.now), trend(w.earnedKobo.now, w.earnedKobo.before))}
      </div>
    </div>
  );
  const shortcuts = p.self && (
    <div className="mx-3 mt-2 flex gap-1.5 lg:mx-0">
      <button type="button" onClick={() => go("fans")} className={`${dchip} flex-1 py-2`}>🏆 My fans</button>
      <button type="button" onClick={() => go("gifts")} className={`${dchip} flex-1 py-2`}>🎁 Gifts</button>
    </div>
  );

  // ── Top fans and gifts ──
  const fansStrip = p.visible && (
    <button type="button" onClick={() => go("fans")} className={`${dcard} mx-3 mt-3 flex w-[calc(100%-1.5rem)] items-center gap-2 px-3 py-2 text-left hover:bg-white/[0.07] lg:mx-0 lg:w-full`} data-drama-topfans>
      <span className="flex">{top3.length ? top3.map((r) => <span key={r.uid} className="relative -mr-1.5 rounded-full border-2 border-[#1a0f0f]"><Avatar src={r.avatar} alt={r.displayName} size={26} /><span className="absolute -bottom-1.5 -right-1.5 text-[11px]">{["🥇", "🥈", "🥉"][r.place - 1]}</span></span>) : <span className="text-base">🏆</span>}</span>
      <b className="ml-2 text-xs">Top fans</b>
      <span className="ml-auto text-[11px] font-semibold text-[#e8cf8a]">Leaderboard ›</span>
    </button>
  );
  const fansCard = p.visible && (
    <div className={`${dcard} mt-3 hidden p-3 lg:block`}>
      <p className="flex items-center justify-between text-[13px] font-bold">🏆 Top fans<button type="button" onClick={() => go("fans")} className="text-xs text-[#e8cf8a]">All ›</button></p>
      {!board ? <p className="mt-2 text-xs text-white/50">{boardErr || "Loading…"}</p> : board.hidden ? <p className="mt-2 text-xs text-white/60">{fn} keeps this list private.</p> : !top3.length ? <p className="mt-2 text-xs text-white/60">No fans on the list yet.</p> : (
        <ul className="mt-2 space-y-1.5">{top3.map((r) => <li key={r.uid}><Link href={href(dramaProfileHref(r.username))} className="flex items-center gap-2 text-sm hover:opacity-80"><span>{["🥇", "🥈", "🥉"][r.place - 1]}</span><Avatar src={r.avatar} alt={r.displayName} size={24} /><span className="truncate font-semibold">{r.displayName}</span></Link></li>)}</ul>
      )}
    </div>
  );
  const giftsCard = p.visible && p.gifts && (
    <div className={`${dcard} mx-3 mt-3 p-3 lg:mx-0`}>
      <GiftArtStyles />
      <p className="flex items-center justify-between text-[13px] font-bold">🎁 Gifts sent to {fn}<button type="button" onClick={() => go("gifts")} className="text-xs text-[#e8cf8a]">All ›</button></p>
      {p.gifts.kinds.length ? <div className="mt-2"><DramaGiftKinds kinds={p.gifts.kinds} max={4} size={26} /></div> : <p className="mt-1.5 text-xs text-white/60">No gifts yet.{others ? " Be the first." : ""}</p>}
    </div>
  );

  // ── The tabs ──
  const tabs = dramaTabsFor(p.self);
  const empty = (text: string, action?: React.ReactNode) => <div className="px-6 py-12 text-center text-sm text-white/60"><p>{text}</p>{action}</div>;
  const poster = (s: DramaShow, to: string, badge?: string) => (
    <li key={s.id}>
      <Link href={to} className="block" aria-label={s.title}>
        <span className="relative block aspect-[3/4] overflow-hidden rounded-xl bg-white/[0.06]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {s.cover ? <img src={s.cover} alt="" className="h-full w-full object-cover" loading="lazy" /> : <span className="grid h-full place-items-center p-2 text-center text-xs text-white/60">{s.title}</span>}
          <span className="absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-black/80 to-transparent" />
          {s.seasons.length > 0 && <em className="absolute left-1.5 top-1.5 rounded bg-[#9b1b1b] px-1.5 py-px text-[9px] font-bold not-italic">{s.seasons.length} SEASONS</em>}
          {badge && <em className="absolute right-1.5 top-1.5 rounded bg-black/70 px-1.5 py-px text-[9px] font-bold not-italic">{badge}</em>}
          {s.status === "published" && <span className="absolute bottom-1 left-1.5 text-[11px] font-semibold [text-shadow:0_1px_2px_#000]">▷ {short(s.views)}</span>}
        </span>
        <span className="mt-1 block truncate text-xs font-semibold">{s.title}</span>
        <span className="block text-[10.5px] text-white/50">{s.episodes} episode{s.episodes === 1 ? "" : "s"}{s.genre ? ` · ${s.genre}` : ""}</span>
      </Link>
      {s.seasons.length > 0 && (
        <span className="mt-1 flex flex-wrap gap-1" aria-label={`Seasons of ${s.title}`}>
          {s.seasons.map((x) => <Link key={x.id} href={href(`/drama/${x.id}`)} className="rounded-full border border-white/15 px-1.5 py-px text-[10px] text-white/75 hover:border-[#d8b45a]">S{x.season}</Link>)}
        </span>
      )}
    </li>
  );
  const grid = (children: React.ReactNode) => <ul className="grid grid-cols-3 gap-x-2 gap-y-4 px-3 pt-3 sm:grid-cols-4 lg:grid-cols-5 lg:px-0" data-drama-grid>{children}</ul>;
  const body = !p.visible ? empty(p.rel.youFollow ? `Only people ${fn} follows back can see their series.` : `${fn}'s profile is private. Follow them to ask to see it.`)
    : tab === "series" ? (p.shows.length ? grid(p.shows.map((s) => poster(s, href(`/drama/${s.id}`)))) : empty(p.self ? "You haven't published a series yet." : `${fn} hasn't published a series yet.`, p.self ? <Link href={href("/drama/studio")} className="mt-4 inline-block rounded-full bg-[#9b1b1b] px-5 py-2 text-sm font-semibold">＋ New series</Link> : null))
    : tab === "episodes" ? (p.episodes.length ? (
      <ul className="px-3 pt-2 lg:px-0" data-drama-episodes>
        {p.episodes.map((e) => (
          <li key={`${e.seriesId}-${e.ep}`}>
            <Link href={href(episodeHref(e.seriesId, e.ep))} className="flex items-center gap-3 border-b border-white/[0.06] py-2.5 hover:bg-white/[0.03]">
              <span className="relative h-16 w-12 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.cover && <img src={e.cover} alt="" className="h-full w-full object-cover" loading="lazy" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[11px] text-[#e8cf8a]">{e.seriesTitle}{e.season > 1 ? ` · Season ${e.season}` : ""} · Episode {e.ep}</span>
                <b className="block truncate text-sm">{e.title}</b>
                {e.hook && <span className="block truncate text-xs text-white/55">{e.hook}</span>}
              </span>
              {e.free && <em className="rounded bg-white/10 px-1.5 py-px text-[10px] not-italic text-white/70">Free</em>}
            </Link>
          </li>
        ))}
      </ul>
    ) : empty("No episodes yet."))
    : tab === "drafts" ? (p.drafts.length ? <>{grid(p.drafts.map((s) => poster(s, href(`/drama/studio/${s.id}`), "DRAFT")))}<p className="px-3 pt-3 text-xs text-white/45 lg:px-0">Only you see your drafts. Publish one in the studio to put it on your profile.</p></> : empty("No drafts. Everything you've made is published."))
    : /* saved */ (!saved ? empty("Loading…") : saved.length ? <>{grid(saved.map((s) => poster({ id: s.id, title: s.title, logline: "", genre: String(s.genre ?? ""), cover: s.cover ?? "", episodes: s.episodes, views: Number(s.views) || 0, publishedAt: s.publishedAt ?? "", status: "published", seasons: [] }, href(`/drama/${s.id}`))))}<p className="px-3 pt-3 text-xs text-white/45 lg:px-0">Only you see My list.</p></> : empty("Series you add to My list show here. Only you see them."));

  const tabBar = p.visible && (
    <div role="tablist" aria-label={`${o.displayName}'s series`} className="sticky top-0 z-10 flex overflow-x-auto border-b border-white/10 bg-[#0b0505] text-[13px] font-semibold [scrollbar-width:none]">
      {tabs.map((t) => (
        <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => go(null, t)}
          className={`flex-1 whitespace-nowrap px-3 py-2.5 ${tab === t ? "border-b-2 border-[#d8b45a] text-[#e8cf8a]" : "text-white/55 hover:text-white/80"}`}>
          <span aria-hidden>{DRAMA_TAB_ICON[t]}</span> {DRAMA_TAB_LABEL[t]}{t === "series" && p.shows.length ? ` ${short(p.shows.length)}` : t === "drafts" && p.drafts.length ? ` ${p.drafts.length}` : ""}
        </button>
      ))}
    </div>
  );

  const list = view && (
    view === "fans" ? <DramaFansList username={o.username} displayName={o.displayName} board={board} error={boardErr} user={user} onBack={() => go(null)} onGift={openGift} subscribe={subscribe} />
      : view === "gifts" ? <DramaGiftsList username={o.username} displayName={o.displayName} user={user} onBack={() => go(null)} onGift={openGift} />
      : <DramaPeopleList username={o.username} start={view} user={user} counts={p.counts} onBack={() => go(null)} />
  );

  // The top bar: ‹ back, their name, and ⋯ (Share, Report, Block) or, on your own, ☰.
  const topBar = (
    <div className={`${view ? "hidden lg:flex" : "flex"} mx-auto max-w-[1180px] items-center gap-2 px-3 pb-1 pt-[max(0.75rem,env(safe-area-inset-top))] lg:px-6`}>
      <button type="button" onClick={back} aria-label="Back" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
      <p className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">{p.self ? "Your profile" : o.displayName}<span className="ml-1.5 hidden font-normal text-white/55 sm:inline">on Notes<span className="text-[#e2463f]">Drama</span></span></p>
      <div className="relative">
        <button type="button" onClick={() => setMenu((v) => !v)} aria-haspopup="menu" aria-expanded={menu} aria-label={p.self ? "Settings" : `More for @${o.username}`}
          className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">{p.self ? "☰" : "⋯"}</button>
        {menu && (
          <div role="menu" className="absolute right-0 top-11 z-30 w-56 overflow-hidden rounded-xl border border-white/10 bg-[#160b0b] text-sm shadow-xl" onClick={() => setMenu(false)}>
            <button type="button" role="menuitem" onClick={() => setSharing(true)} className="block w-full px-4 py-3 text-left hover:bg-white/10">🔗 Share profile</button>
            {p.self ? <>
              <Link href={href("/drama/studio")} role="menuitem" className="block px-4 py-3 hover:bg-white/10">✎ Studio<span className="block text-xs text-white/55">Your series, drafts and seasons</span></Link>
              <a href={off("/profile/account")} role="menuitem" className="block px-4 py-3 hover:bg-white/10">⚙️ Privacy and settings<span className="block text-xs text-white/55">Lists, messages, blocked</span></a>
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
      <div className="mx-auto w-full max-w-[1180px] lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:gap-8 lg:px-6 lg:pt-4">
        <aside className={`${view ? "hidden lg:block" : ""} lg:sticky lg:top-0 lg:self-start lg:pb-6`}>
          {details}
          {week}
          {shortcuts}
          <div className="lg:hidden">{fansStrip}</div>
          {fansCard}
          {giftsCard}
        </aside>
        <main className="min-w-0 pb-6 pt-3 lg:pt-0">
          {list ? <div className="lg:overflow-hidden lg:rounded-2xl lg:border lg:border-white/10">{list}</div> : <>{tabBar}{body}</>}
        </main>
      </div>
      {sharing && <ShareMenu shareRef={null} url={url} title={`${o.displayName} on NotesDrama`} onClose={() => setSharing(false)} />}
      {gift && typeof document !== "undefined" && createPortal(<GiftButton sheetOnly onClose={() => setGift(false)} publisherUid={o.uid} username={o.username} toName={o.displayName} toKind="creator" context="profile" />, document.body)}
      {report && typeof document !== "undefined" && createPortal(<ReportDialog kind="person" targetId={o.uid} extra={{ where: "a NotesDrama profile", href: dramaProfileHref(o.username) }} onClose={() => setReport(false)} />, document.body)}
    </>
  );
}
