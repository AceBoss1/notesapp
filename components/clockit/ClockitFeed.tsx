"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { followJournal } from "@/lib/follows";
import LinkedText from "@/components/LinkedText";
import ShareIcon from "@/components/share/ShareIcon";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import PersonActions from "@/components/gifts/PersonActions";
import { SongPlayer, SongTag } from "@/components/media/SongPicker";
import { REMIX_KIND_LABEL, compact, type MediaPostView } from "@/lib/media-rules";
import { isOriginalSoundId } from "@/lib/original-sounds";
import ClockitBar from "./ClockitBar";
import ClockitBell from "./ClockitBell";
import { SantaOverVideo } from "@/components/ChristmasHeader";
import RemixPile from "./RemixPile";
import EditClockit from "./EditClockit";
import {
  CLOCKIT_CREATE_PATH, CLOCKIT_EMOJI, CLOCKIT_NAME, FEED_LABEL, TRENDING_DAYS, clockitHref, followBadge, type ClockitFeed as Feed,
  clockitWhen,
} from "@/lib/clockit";
import type { ClockitItem, ClockitOwner } from "@/lib/clockit-server";
import type { Suggested } from "@/lib/suggestions";
import { countComplete, countView, devicePrefs, loadFeed, loadSaved, notInterested, react, saveDevicePrefs, setSaved } from "@/lib/clockit-client";
import MediaComments from "@/components/media/MediaComments";
import SwipePlayer from "./SwipePlayer";
import SuggestedAccounts, { SuggestedList } from "@/components/people/SuggestedAccounts";
import { withPeopleSlide } from "@/lib/suggestions";
import { noteWatched, peopleSlideDue, peopleSlideSeen, useSuggestions } from "@/lib/suggestions-client";
import { FULL_LIVE_LABEL } from "@/lib/live-highlights";
import ClockitVideo, { subtitleBox } from "./ClockitVideo";
import { LanguageSheet, TranslateButton, useNanaTranslate } from "@/components/nana/TranslateWithNana";
import { ClockitCreatorLive, ClockitLiveRow } from "./ClockitLive";
import { FullIcon, PipIcon, useFullscreen, useStreamPip, type ModeState } from "@/components/video/ScreenModes";
import { loadAds, weightedOrder, type Ad } from "@/components/AdSlot";
import { CLOCKIT_PICTURE_SEC, slidesWithAds, type FeedSlide } from "@/lib/video-ads";
import { CaptionOverlay } from "@/components/moments/CaptionOverlay";
import { CaptionSheet } from "@/components/captions/CaptionSettings";
import { useCaptionPrefs } from "@/lib/caption-prefs-client";
import { captionLook } from "@/lib/caption-prefs";
import { downloadMediaVideo, mediaApi } from "@/lib/media-client";
import { slideAt } from "@/lib/photo-reel";
import { clockitProfileHref } from "@/lib/clockit-profile";
import { creatorLink } from "@/lib/referrals";
import NearYouBar, { useMyPlace } from "@/components/NearYouBar";
import { myShownPlace } from "@/lib/promo-place";
import StoryNote from "@/components/valentine/StoryNote";

// 👌 ClockIt-Na (/clockit): full screen, one video at a time. Each plays to its end and the next comes up; swipe (or ↑ ↓) to move on
// sooner. Tabs: For you, Following, Trending. ?u=<username> is one creator's videos (from their profile), ?v=<post> opens on a video.
// Under the tabs, who is live now (components/clockit/ClockitLive.tsx, v0.255.0).
// Sound starts off (browsers only play sound after a tap); one tap on 🔇 turns it on for the rest of the feed.
// Sponsored slides (Adams, 19 Dec 2026: "ClockIt-Na ... is supposed to load video ads too"): after every few videos in For you, Following
// and Trending, an advert with the ClockIt-Na spot (lib/video-ads.ts slidesWithAds): a video advert plays to its end, a picture advert stays
// a few seconds, and either can be swiped past. Never in one creator's own videos. `index` counts slides, adverts included.
// How long "Watch the full live on NotesCube" stays up at the end of a live's highlight before the next video.
const FULL_LIVE_END_MS = 6_000;
type Props = { feed: Feed; username?: string | null; remixesOf?: string | null; start?: string | null; days?: number; openComments?: boolean };
const TABS: Feed[] = ["foryou", "near", "following", "trending"];
type ClockitSlide = FeedSlide | { kind: "people" };
// How long the Suggested accounts slide stays up by itself before the next video; touching it keeps it there.
const PEOPLE_SEC = 15;

export default function ClockitFeed({ feed: initialFeed, username, remixesOf, start, days: initialDays = 7, openComments = false }: Props) {
  const router = useRouter();
  const [user, setUser] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const [feed, setFeed] = useState<Feed>(username ? "creator" : remixesOf ? "remixes" : initialFeed);
  const [days, setDays] = useState(initialDays);
  // Near you (components/NearYouBar.tsx): starts on the country; the chips narrow it.
  const near = useMyPlace();
  const [nearRing, setNearRing] = useState(0);
  const level = feed === "near" ? near.rings[nearRing]?.level : undefined;
  const [items, setItems] = useState<ClockitItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [owner, setOwner] = useState<ClockitOwner | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [prefs, setPrefs] = useState({ sound: false, autoNext: true });
  const [paused, setPaused] = useState(false);
  const loadingMore = useRef(false);
  const [reopen, setReopen] = useState(0); // bumped to load the same feed again, opening on another video
  const [askedComments, setAskedComments] = useState<string | null>(openComments ? start ?? null : null); // from a notification: open that video's comments once
  const opening = useRef(start ?? null); // the video to open on: used by the first load only, not when the tab changes
  useEffect(() => setPrefs(devicePrefs()), []);
  // The feed waits for the advert list (one small cached request), so slides never shift under the viewer when it arrives.
  const [ads, setAds] = useState<Ad[] | null>(null);
  useEffect(() => {
    let live = true;
    loadAds("clockit").then((l) => { if (live) setAds(weightedOrder(l.ads.filter((a) => a.provider === "notesapp"))); }).catch(() => { if (live) setAds([]); });
    return () => { live = false; };
  }, []);
  // Suggested accounts (Adams, 24 Dec 2026), one slide a day in For you: asked for once someone is a few videos in, and put in only while
  // its place is still ahead of them, so nothing moves under the viewer. It stays for the rest of the visit.
  const [peopleOn, setPeopleOn] = useState(false);
  const [due, setDue] = useState(false);
  useEffect(() => setDue(peopleSlideDue()), []);
  const suggestions = useSuggestions("people", due && feed === "foryou" && (index >= 3 || (!next && items.length > 0 && index >= items.length - 3)));
  const slides: ClockitSlide[] = useMemo(() => withPeopleSlide(slidesWithAds(items.length, feed === "creator" || feed === "remixes" || !ads ? 0 : ads.length), peopleOn && feed === "foryou", !next),
    [items.length, ads, feed, peopleOn, next]);
  useEffect(() => {
    if (peopleOn || !suggestions.people?.length || feed !== "foryou") return;
    const at = withPeopleSlide(slidesWithAds(items.length, ads?.length ?? 0), true, !next).findIndex((s) => s.kind === "people");
    if (at > index) setPeopleOn(true);
  }, [peopleOn, suggestions.people, feed, items.length, ads, next, index]);
  // The videos this member saved with the bookmark, so the rail shows which ones are already in Saved.
  const [saved, setSavedIds] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!user) { setSavedIds(new Set()); return; }
    let live = true;
    loadSaved().then((r) => { if (live) setSavedIds(new Set(r.ids)); }).catch(() => {});
    return () => { live = false; };
  }, [user]);
  // Creators followed with the + on this visit, so every one of their videos shows the ✔, not only the one where you tapped it.
  const [followedNow, setFollowedNow] = useState<Set<string>>(new Set());
  useEffect(() => setFollowedNow(new Set()), [user?.uid]);
  const markFollowed = (username: string, on: boolean) => setFollowedNow((cur) => { const n = new Set(cur); if (on) n.add(username); else n.delete(username); return n; });
  const markSaved = (id: string, on: boolean) => setSavedIds((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n; });
  const setPref = (p: Partial<typeof prefs>) => setPrefs((cur) => { const n = { ...cur, ...p }; saveDevicePrefs(n); return n; });

  // Opened again on another video while ClockIt-Na is already on screen (a tile in a remix pile, a notification that someone remixed
  // your video): go to that video, in its own feed, rather than staying where we were (Adams, 21 Dec 2026: "tapping any duet inside the
  // list ... should open that particular duet"). The address this page writes as you swipe names the video already on screen, so that
  // never counts as a new one. It runs before the load below, so that load opens on the video asked for.
  const seen = useRef({ username, remixesOf, start });
  useEffect(() => {
    const was = seen.current;
    seen.current = { username, remixesOf, start };
    if (was.username === username && was.remixesOf === remixesOf && was.start === start) return;
    const sl = slides[index];
    const onScreen = sl?.kind === "video" ? items[sl.i]?.post.id : undefined;
    const sameFeed = was.username === username && was.remixesOf === remixesOf;
    if (sameFeed && (!start || start === onScreen)) return;
    if (sameFeed && start) {
      const i = items.findIndex((x) => x.post.id === start);
      const at = i < 0 ? -1 : slides.findIndex((s) => s.kind === "video" && s.i === i);
      if (at >= 0) { setIndex(at); return; }
    }
    opening.current = start ?? null;
    const want: Feed = username ? "creator" : remixesOf ? "remixes" : initialFeed;
    if (want !== feed) setFeed(want);
    else if (sameFeed) setReopen((n) => n + 1); // another creator or another pile reloads by itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [username, remixesOf, start]);

  // A fresh feed whenever the tab, the period or the sign-in changes (Following needs it; For you leaves out your own videos).
  useEffect(() => {
    if (user === undefined) return;
    if (feed === "following" && !user) { setItems([]); setNext(null); setState("ready"); return; }
    if (feed === "near" && (!user || !level)) { setItems([]); setNext(null); setState(near.place === undefined && user ? "loading" : "ready"); return; }
    let live = true;
    setState("loading"); setItems([]); setIndex(0); setNext(null);
    const first = opening.current;
    loadFeed({ feed, username: feed === "creator" ? username : null, remixesOf: feed === "remixes" ? remixesOf : null, start: first, days: feed === "trending" ? days : undefined, level })
      .then((p) => { if (!live) return; opening.current = null; setItems(p.items); setNext(p.next); setOwner(p.owner ?? null); setState("ready"); })
      .catch((e) => { if (!live) return; setError(e instanceof Error ? e.message : "Couldn't load ClockIt-Na."); setState("error"); });
    return () => { live = false; };
  }, [feed, days, user, username, remixesOf, reopen, level, near.place]);

  const more = useCallback(() => {
    if (!next || loadingMore.current) return;
    loadingMore.current = true;
    loadFeed({ feed, username: feed === "creator" ? username : null, remixesOf: feed === "remixes" ? remixesOf : null, cursor: next, days: feed === "trending" ? days : undefined, level })
      .then((p) => { setItems((cur) => { const have = new Set(cur.map((x) => x.post.id)); return [...cur, ...p.items.filter((x) => !have.has(x.post.id))]; }); setNext(p.next); })
      .catch(() => {})
      .finally(() => { loadingMore.current = false; });
  }, [next, feed, username, remixesOf, days, level]);

  // The address follows the video on screen, so a copied link opens on it.
  useEffect(() => {
    const sl = slides[index];
    const it = sl?.kind === "video" ? items[sl.i] : undefined;
    if (!it) return;
    const href = clockitHref({ feed, username: feed === "creator" ? username ?? undefined : undefined, remixesOf: feed === "remixes" ? remixesOf ?? undefined : undefined, start: it.post.id, days });
    window.history.replaceState(window.history.state, "", href);
  }, [index, items, slides, feed, username, remixesOf, days]);

  const ended = useCallback(() => {
    const sl = slides[index];
    const it = sl?.kind === "video" ? items[sl.i] : undefined;
    if (it) void countComplete(it.post.id);
    if (it && user && !it.post.mine) noteWatched(user.uid, it.owner.username);
    if (prefs.autoNext && index < slides.length - 1) setIndex(index + 1);
  }, [items, slides, index, prefs.autoNext, user]);

  const drop = (id: string) => setItems((cur) => cur.filter((x) => x.post.id !== id));
  // The ClockIt-Na tab in the bar: For you, from the first video (Adams, 21 Dec 2026: "analytics should change to clockit-na logo and
  // should open this").
  const forYou = () => { opening.current = null; if (feed !== "foryou") setFeed("foryou"); else setIndex(0); };
  const close = () => (window.history.length > 1 ? router.back() : router.push("/explore"));

  // Full screen (Adams, 18 Dec 2026): the whole feed, so swiping, the rail and the menus all still work. In the top bar on a computer
  // and a tablet, and in each video's ⋯ menu everywhere.
  const root = useRef<HTMLDivElement>(null);
  const full = useFullscreen(root);

  const title = feed === "creator" && owner ? `@${owner.username}` : feed === "remixes" ? "🔁 Remixes" : `${CLOCKIT_EMOJI} ${CLOCKIT_NAME}`;
  // Hide all (Adams, 21 Dec 2026: "there should also be a hide all icon and text button"): only the video and Show stay on screen,
  // across swipes, until Show is tapped.
  const [clean, setClean] = useState(false);
  // Lists drawn under the top bar (Suggested accounts) start below it, whatever it holds: the lives row comes and goes.
  const [bar, setBar] = useState<HTMLDivElement | null>(null);
  const [barHeight, setBarHeight] = useState(0);
  useEffect(() => {
    if (!bar || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBarHeight(bar.offsetHeight));
    ro.observe(bar);
    return () => ro.disconnect();
  }, [bar]);
  const topPad = Math.max(100, barHeight + 4);
  // Home on ClockIt-Na's bar: For you, from the top.
  return (
    <div ref={root} className="fixed inset-0 z-[90] flex justify-center bg-black text-white" data-clockit>
      <div className="flex h-full w-full max-w-[520px] flex-col">
      <div className="relative min-h-0 w-full flex-1">
        {/* Hide and Show, top right under the top bar (or alone, once hidden). */}
        <button type="button" onClick={() => setClean((v) => !v)} aria-pressed={clean} data-clockit-hide
          className={`absolute right-3 z-40 inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 font-ui text-[11.5px] font-bold backdrop-blur hover:bg-black/60 ${clean ? "top-[max(0.75rem,env(safe-area-inset-top))]" : "top-[calc(max(0.75rem,env(safe-area-inset-top))+3rem)]"}`}>
          <EyeIcon off={!clean} />{clean ? "Show" : "Hide"}
        </button>
        {!clean && <SantaOverVideo />}
        {/* The top bar: close, the tabs (or the creator's name), sound and full screen. Making a ClockIt is + on the bar along the bottom. */}
        <div ref={setBar} className={`pointer-events-none absolute inset-x-0 top-0 z-30 ${clean ? "hidden" : ""} bg-gradient-to-b from-black/70 to-transparent px-3 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]`}>
          <div className="pointer-events-auto flex items-center gap-2">
            <button type="button" onClick={close} aria-label="Close ClockIt-Na" className="grid h-9 w-9 place-items-center rounded-full bg-white/15 text-lg backdrop-blur hover:bg-white/25">‹</button>
            {feed === "creator" || feed === "remixes" ? (
              <p className="min-w-0 flex-1 truncate text-center font-ui text-[15px] font-bold">{title}<span className="ml-1.5 font-normal text-white/70">on {CLOCKIT_NAME}</span></p>
            ) : (
              <nav className="flex min-w-0 flex-1 justify-center gap-3 sm:gap-4" role="tablist" aria-label={CLOCKIT_NAME}>
                {TABS.map((t) => (
                  <button key={t} type="button" role="tab" aria-selected={feed === t} onClick={() => setFeed(t)}
                    className={`relative py-1 font-ui text-[15px] font-bold ${feed === t ? "text-white after:absolute after:inset-x-1 after:-bottom-0.5 after:h-[3px] after:rounded after:bg-white" : "text-white/60 hover:text-white/90"}`}>{FEED_LABEL[t]}</button>
                ))}
              </nav>
            )}
            <ClockitBell />
            {full.supported && <button type="button" onClick={full.toggle} aria-pressed={full.on} aria-label={full.on ? "Exit full screen" : "Full screen"} title={full.on ? "Exit full screen" : "Full screen"}
              className="hidden h-9 w-9 place-items-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25 sm:grid" data-fullscreen-button><FullIcon on={full.on} /></button>}
            <button type="button" onClick={() => setPref({ sound: !prefs.sound })} aria-pressed={prefs.sound} aria-label={prefs.sound ? "Turn sound off" : "Turn sound on"}
              className="grid h-9 w-9 place-items-center rounded-full bg-white/15 backdrop-blur hover:bg-white/25">{prefs.sound ? "🔊" : "🔇"}</button>
          </div>
          {/* Who is live now (Notes Live's profile lives), with Go live first for whoever may go live; on a creator's videos, their live. */}
          {feed === "creator" ? (username ? <ClockitCreatorLive username={username} /> : null) : feed === "remixes" ? null : <ClockitLiveRow />}
          {feed === "near" && user && near.rings.length > 0 && (
            <div className="pointer-events-auto mt-2 flex justify-center"><NearYouBar near={near} chosen={nearRing} onChoose={setNearRing} dark what="videos" /></div>
          )}
          {feed === "trending" && (
            <div className="pointer-events-auto mt-2 flex justify-center gap-1.5">
              {TRENDING_DAYS.map((d) => (
                <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
                  className={`rounded-full px-3 py-1 font-ui text-xs font-bold ${days === d ? "bg-white text-black" : "bg-white/15 text-white hover:bg-white/25"}`}>{d === 1 ? "Today" : d === 7 ? "This week" : "This month"}</button>
              ))}
            </div>
          )}
        </div>

        {state === "loading" || ads === null ? <Centre>Loading…</Centre>
          : state === "error" ? <Centre>{error}</Centre>
          : feed === "following" && !user ? <Centre><Link href={`/login?next=${encodeURIComponent("/clockit?feed=following")}`} className="font-bold underline">Sign in</Link> to see videos from people you follow.</Centre>
          : feed === "near" && (!user || !near.rings.length) ? (
            <div className="h-full overflow-y-auto px-4 pb-6" style={{ paddingTop: topPad }}>
              <NearYouBar near={near} chosen={nearRing} onChoose={setNearRing} dark what="videos" />
            </div>
          )
          : items.length === 0 && feed === "following" ? (
            <div className="h-full overflow-y-auto px-4 pb-6" style={{ paddingTop: topPad }}>
              <div className="mb-5 rounded-2xl bg-white/[0.07] px-4 py-4 text-center font-ui">
                <p className="text-[15px] font-bold">Nothing here yet</p>
                <p className="mt-1 text-[13px] text-white/65">Follow a few creators and their videos play here.</p>
              </div>
              <SuggestedAccounts look="clockit" profileHref={clockitProfileHref} limit={6} />
            </div>
          ) : items.length === 0 ? (
            <Centre>
              <p>{feed === "creator" ? "No videos here yet." : feed === "near" ? "No videos near you yet. Try a wider place." : "No videos yet."}</p>
              <Link href={CLOCKIT_CREATE_PATH} className="mt-4 inline-block rounded-full bg-crimson px-5 py-2.5 font-ui text-sm font-bold">Make the first one</Link>
            </Centre>
          ) : (
            <SwipePlayer count={slides.length} index={index} onIndex={(i) => { setIndex(i); setPaused(false); }} onNearEnd={more} label={`${CLOCKIT_NAME} videos`}
              renderItem={(n, { active }) => {
                const sl = slides[n];
                if (!sl) return null;
                if (sl.kind === "people") return <PeopleSlide people={suggestions.people ?? []} dismiss={suggestions.dismiss} active={active} autoNext={prefs.autoNext} onDone={ended} following={followedNow} onFollowed={markFollowed} top={topPad} />;
                if (sl.kind === "ad") {
                  const ad = ads?.length ? ads[sl.n % ads.length] : undefined;
                  const before = slides[n - 1];
                  const afterId = before?.kind === "video" ? items[before.i]?.post.id : undefined;
                  return ad ? <AdSlide ad={ad} afterId={afterId} active={active} paused={paused} muted={!prefs.sound} onTap={() => setPaused((p) => !p)} onEnded={ended} onSound={() => setPref({ sound: true })} /> : null;
                }
                const i = sl.i;
                return (
                  <Slide item={items[i]} active={active} paused={paused} muted={!prefs.sound} signedIn={!!user} uid={user?.uid ?? null}
                    saved={saved.has(items[i].post.id)} onSaved={(on) => markSaved(items[i].post.id, on)}
                    justFollowed={followedNow.has(items[i].owner.username)} onFollowed={(on) => markFollowed(items[i].owner.username, on)}
                    onTap={() => setPaused((p) => !p)} onEnded={ended} onHidden={() => drop(items[i].post.id)}
                    autoNext={prefs.autoNext} onAutoNext={(v) => setPref({ autoNext: v })} onSound={() => setPref({ sound: true })} full={full}
                    clean={clean} onClean={() => setClean(true)} askedComments={askedComments === items[i].post.id} onAskedComments={() => setAskedComments(null)} />
                );
              }} />
          )}
      </div>
      {!clean && <ClockitBar here={feed === "foryou"} onClockit={forYou} />}
      </div>
    </div>
  );
}

// The eye on Hide and Show: open while the screen is clear (tap to show), struck through while everything shows (tap to hide).
function EyeIcon({ off }: { off: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" />
      {off && <path d="M4 20 20 4" />}
    </svg>
  );
}

function Centre({ children }: { children: React.ReactNode }) {
  return <div className="flex h-full items-center justify-center px-8 text-center font-ui text-sm text-white/80"><div>{children}</div></div>;
}

// A sponsored slide: the advert's video (Stream's player, like any ClockIt) or its picture, with "Sponsored: NotesApp Ads", the advertiser
// and Visit advertiser. Counted once when it first fills the screen, and on a click, like every advert (/api/ads/track, spot "clockit").
// The slide counts on the video just before it (the one the viewer watched to get there), for that creator's and admins' analytics
// (lib/ad-earnings.ts).
function track(adId: string, event: "impression" | "click", afterId?: string) {
  try { navigator.sendBeacon?.("/api/ads/track", new Blob([JSON.stringify({ adId, event, place: myShownPlace(), placement: "clockit", ...(afterId ? { item: { kind: "clockit", id: afterId } } : {}) })], { type: "application/json" })); } catch { /* never breaks the feed */ }
}
function AdSlide({ ad, afterId, active, paused, muted, onTap, onEnded, onSound }: { ad: Ad; afterId?: string; active: boolean; paused: boolean; muted: boolean; onTap: () => void; onEnded: () => void; onSound: () => void }) {
  const counted = useRef(false);
  useEffect(() => { if (active && !counted.current) { counted.current = true; track(ad.id, "impression", afterId); } }, [active, ad.id, afterId]);
  // A picture advert moves on after a few seconds on screen (a pause holds it); a video advert when it ends.
  const end = useRef(onEnded);
  end.current = onEnded;
  useEffect(() => {
    if (ad.video || !active || paused) return;
    const t = setTimeout(() => end.current(), CLOCKIT_PICTURE_SEC * 1000);
    return () => clearTimeout(t);
  }, [ad.video, active, paused]);
  const external = /^https:/i.test(ad.href);
  return (
    <>
      {ad.video ? (
        <ClockitVideo player={ad.video} poster={ad.image ?? ""} durationSec={ad.videoSec ?? 15} active={active} muted={muted} paused={paused} onEnded={onEnded} />
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-black p-6">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {ad.image ? <img src={ad.image} alt={ad.title} className="max-h-full w-full object-contain" /> : <p className="text-center font-ui text-2xl font-bold">{ad.title}</p>}
        </div>
      )}
      <button type="button" onClick={onTap} aria-label={paused ? "Play" : "Pause"} className="absolute inset-0 z-10 cursor-default">
        {paused && active && <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-3xl">▶</span>}
      </button>
      {active && muted && ad.video && (
        <button type="button" onClick={onSound} className="absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1.5 font-ui text-xs font-bold backdrop-blur">🔇 Tap for sound</button>
      )}
      <div className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/45 to-transparent px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-10" role="region" aria-label="Sponsored">
        <p className="font-ui text-xs font-semibold text-white/75">Sponsored: NotesApp Ads</p>
        <p className="mt-1 font-ui text-[15px] font-bold">{ad.title}</p>
        {ad.text && <p className="mt-0.5 text-sm text-white/80">{ad.text}</p>}
        <a href={ad.href} target={external ? "_blank" : undefined} rel={external ? "sponsored noopener noreferrer" : "sponsored"} onClick={() => track(ad.id, "click", afterId)}
          className="mt-3 block rounded-full bg-crimson py-2.5 text-center font-ui text-sm font-bold hover:bg-crimson-bright">Visit advertiser</a>
      </div>
    </>
  );
}

// Suggested accounts as a slide of its own: three people, their videos and Follow. It moves on by itself after PEOPLE_SEC seconds, unless
// it's been touched or the viewer switched "Play the next video by itself" off. Seen once, it doesn't come back until tomorrow.
function PeopleSlide({ people, dismiss, active, autoNext, onDone, following, onFollowed, top }: { people: Suggested[]; dismiss: (uid: string) => void; active: boolean; autoNext: boolean; onDone: () => void; following: Set<string>; onFollowed: (username: string, on: boolean) => void; top: number }) {
  const [held, setHeld] = useState(false);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => { if (active) peopleSlideSeen(); }, [active]);
  useEffect(() => {
    if (!active || held || !autoNext) return;
    const t = setTimeout(() => done.current(), PEOPLE_SEC * 1000);
    return () => clearTimeout(t);
  }, [active, held, autoNext]);
  const follow = async (p: Suggested) => {
    const me = auth.currentUser;
    if (!me) return;
    onFollowed(p.username, true);
    await followJournal(me.uid, p.username).catch(() => onFollowed(p.username, false));
  };
  return (
    <div className="flex h-full flex-col bg-black" onPointerDown={() => setHeld(true)} onFocus={() => setHeld(true)} data-clockit-people>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-3" style={{ paddingTop: top }}>
        {people.length ? <SuggestedList look="clockit" people={people} dismiss={dismiss} following={following} onFollow={(p) => void follow(p)} more={false} profileHref={clockitProfileHref} />
          : <p className="pt-24 text-center font-ui text-sm text-white/70">That&apos;s everyone for today.</p>}
      </div>
      <p className="shrink-0 pb-4 pt-2 text-center font-ui text-xs font-semibold text-white/60">Swipe up for the next video</p>
    </div>
  );
}

type SlideProps = {
  item: ClockitItem; active: boolean; paused: boolean; muted: boolean; signedIn: boolean; uid: string | null;
  saved: boolean; onSaved: (on: boolean) => void;
  justFollowed: boolean; onFollowed: (on: boolean) => void;
  onTap: () => void; onEnded: () => void; onHidden: () => void; autoNext: boolean; onAutoNext: (v: boolean) => void; onSound: () => void;
  full: ModeState;
  askedComments: boolean; onAskedComments: () => void; // opened from a notification: show its comments
  clean: boolean; onClean: () => void; // Hide all: the rail, the words and the menus' way in stay off screen
};

function Slide({ item, active, paused, muted, signedIn, uid, saved, onSaved, justFollowed, onFollowed, onTap, onEnded, onHidden, autoNext, onAutoNext, onSound, full, clean, onClean, askedComments, onAskedComments }: SlideProps) {
  const { owner } = item;
  // The post as edited here (title, description, who can see it), so an edit shows at once.
  const [post, setPost] = useState<MediaPostView>(item.post);
  useEffect(() => setPost(item.post), [item.post]);
  const [editing, setEditing] = useState(false);
  const [pile, setPile] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const [likes, setLikes] = useState(post.reactionsCount);
  const badge = followBadge({ mine: post.mine, following: item.following, justFollowed });
  const [sharing, setSharing] = useState(false);
  const [comments, setComments] = useState(false);
  useEffect(() => { if (askedComments && active) { setComments(true); onAskedComments(); } }, [askedComments, active, onAskedComments]);
  const [commentsCount, setCommentsCount] = useState(post.commentsCount);
  const [menu, setMenu] = useState(false);
  const [note, setNote] = useState("");
  // Download in Share (Adams, 21 Dec 2026: "share should have a download button that allows viewers to download clockit-na videos"):
  // the marked MP4 (a see-through @username and the NotesApp mark), when the creator allows downloads. On your own video with
  // downloads off, the same button turns them on (the MP4 is then made, which takes a few minutes).
  const [saving, setSaving] = useState(false);
  const saveVideo = async () => {
    setSaving(true);
    try {
      if (post.mine && !post.allowDownloads) {
        const r = await mediaApi<{ post: MediaPostView }>(`/api/media/posts/${post.id}`, { method: "PATCH", body: { allowDownloads: true }, signedIn: true });
        setPost(r.post); setNote(r.post.allowDownloads ? "Downloads are on. The download file takes a few minutes to make." : "Downloads stay off on this account (teen mode).");
      } else { await downloadMediaVideo(post.id); setNote(`Downloading, with @${owner.username} and the NotesApp mark on it.`); }
      setSharing(false);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't download it."); setSharing(false); }
    finally { setSaving(false); }
  };
  const [moreCaption, setMoreCaption] = useState(false);
  const captionTexts = useMemo(() => [post.caption, post.title ?? ""], [post.caption, post.title]);
  const tr = useNanaTranslate(captionTexts);
  const [picking, setPicking] = useState(false);
  const viewed = useRef(false);
  // Subtitles (the Moments captions, lib/moments-tidy.ts; Adams 19 Dec 2026): where the video has got to, and whether this viewer wants
  // them, from their caption settings (lib/caption-prefs.ts: Show captions, size, colours, font and place).
  const [heard, setHeard] = useState(0);
  const [cap, setCap] = useCaptionPrefs();
  const [capOpen, setCapOpen] = useState(false);
  const [captions, setCaptions] = useState(post.captions);
  const subtitles = !!captions?.words.length && cap.show;
  // The creator's picture and name open their ClockIt-Na profile (Adams, 21 Dec 2026), which links on to their #NotesApp profile.
  const href = clockitProfileHref(owner.username);
  const link = creatorLink(typeof window === "undefined" ? clockitHref({ start: post.id }) : `${window.location.origin}${clockitHref({ start: post.id })}`, owner.username);
  const login = (then: string) => `/login?next=${encodeURIComponent(then)}`;

  // Counted once it starts playing on screen (signed-in members, once each; never your own): the view, and your reaction back.
  const started = () => {
    if (viewed.current) return;
    viewed.current = true;
    countView(post.id).then((r) => { setMine(r.reaction ?? null); if (r.reactions) setLikes(Object.values(r.reactions).reduce((n, x) => n + x, 0)); }).catch(() => {});
  };
  const like = async () => {
    if (!signedIn) { window.location.href = login(clockitHref({ start: post.id })); return; }
    try { const r = await react(post.id, "❤️"); setMine(r.reaction); setLikes(r.reactionsCount); } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't like it."); }
  };
  // The + follows at once: it turns into the ✔ straight away and back into the + if the follow doesn't go through.
  // Signed out, it opens sign-in and comes back to this video.
  const follow = async () => {
    if (!uid) { window.location.href = login(clockitHref({ start: post.id })); return; }
    onFollowed(true);
    try { await followJournal(uid, owner.username); } catch { onFollowed(false); setNote("Couldn't follow just now."); }
  };
  // The bookmark (owner, 15 Dec 2026): keeps the video in Saved (/saved). Shows the change at once and puts it back if it fails.
  const save = async () => {
    if (!signedIn) { window.location.href = login(clockitHref({ start: post.id })); return; }
    const on = !saved;
    onSaved(on);
    try { await setSaved(post.id, on); setNote(on ? "Saved. Find it in Saved." : "Removed from Saved."); }
    catch (e) { onSaved(!on); setNote(e instanceof Error ? e.message : "Couldn't save it."); }
  };
  const hide = async () => {
    setMenu(false);
    if (!signedIn) { window.location.href = login(clockitHref({ start: post.id })); return; }
    try { await notInterested(post.id); onHidden(); } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't do that."); }
  };
  useEffect(() => { if (!note) return; const t = setTimeout(() => setNote(""), 4000); return () => clearTimeout(t); }, [note]);
  // ClockIt-Na's own pins and Delete, in ⋯ on your own video (Adams, 25 Dec 2026: "we need to add pin and unpin in the '...' 3-dot side
  // menu", "the side menu should have a delete as well"). Pins: CLOCKIT_PINNED_MAX, counted apart from your Media's; when all are used,
  // the swap sheet shows them and Unpin on one pins this one in its place.
  const [pins, setPins] = useState<{ max: number; pins: { id: string; cover: string; caption: string }[] } | null>(null);
  const [swap, setSwap] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  useEffect(() => {
    if (!menu || !post.mine) return;
    mediaApi<{ max: number; pins: { id: string; cover: string; caption: string }[] }>("/api/clockit/pins", { signedIn: true }).then(setPins).catch(() => setPins(null));
  }, [menu, post.mine]);
  const pinTo = async (on: boolean, swapOut?: string) => {
    setPinBusy(true);
    try {
      const r = await mediaApi<{ post: MediaPostView }>(`/api/media/posts/${post.id}`, { method: "PATCH", body: { clockitPinned: on, ...(swapOut ? { swapOut } : {}) }, signedIn: true });
      setPost((x) => ({ ...x, clockitPinned: r.post.clockitPinned }));
      setNote(on ? "Pinned. It shows first on your ClockIt-Na profile." : "Unpinned from your profile.");
      setMenu(false); setSwap(false);
    } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't save that."); }
    finally { setPinBusy(false); }
  };
  const pinRow = () => {
    if (post.clockitPinned) return void pinTo(false);
    if (pins && pins.pins.filter((x) => x.id !== post.id).length >= pins.max) { setMenu(false); setSwap(true); return; }
    void pinTo(true);
  };
  const [deleting, setDeleting] = useState(false);
  const remove = async () => {
    setMenu(false);
    if (!window.confirm("Delete this ClockIt? It goes from ClockIt-Na and your Media, with its likes, comments and views. This can't be undone.")) return;
    setDeleting(true);
    try { await mediaApi(`/api/media/posts/${post.id}`, { method: "DELETE", signedIn: true }); onHidden(); }
    catch (e) { setNote(e instanceof Error ? e.message : "Couldn't delete it."); }
    finally { setDeleting(false); }
  };
  // The creator can take the subtitles off a video they've posted (they can't be changed after posting, as on Moments).
  const removeSubtitles = async () => {
    setMenu(false);
    try { await mediaApi(`/api/media/posts/${post.id}`, { method: "PATCH", body: { captions: null }, signedIn: true }); setCaptions(undefined); setNote("Subtitles taken off this video."); }
    catch (e) { setNote(e instanceof Error ? e.message : "Couldn't take the subtitles off."); }
  };

  const video = post.video!;
  // A live's highlight (lib/live-highlights-server.ts): when it ends, "Watch the full live on NotesCube" stays up for a few seconds before
  // the next video (Adams, 19 Dec 2026: "a view full live on Cube link at the end of the highlight playing"); with auto-next off it stays.
  const [atEnd, setAtEnd] = useState(false);
  const next = useRef(onEnded);
  next.current = onEnded;
  useEffect(() => { if (!active) setAtEnd(false); }, [active]);
  useEffect(() => { if (!atEnd) return; const t = window.setTimeout(() => next.current(), FULL_LIVE_END_MS); return () => window.clearTimeout(t); }, [atEnd]);
  const videoEnded = post.fullLive ? () => setAtEnd(true) : onEnded;
  // Picture-in-picture (Adams, 18 Dec 2026: "NotesCube already has it"): the video carries on in a small window over other apps and tabs,
  // from where it was, and the feed waits; when the window closes the feed carries on from where the small window got to.
  const control = useRef<{ time: () => number; seek: (sec: number) => void } | null>(null);
  const spip = useStreamPip({ player: video.player, poster: video.poster, onDone: (at) => { if (at && at > 0) control.current?.seek(at); } });
  useEffect(() => { if (menu && active) spip.prepare(); }, [menu, active]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!active && spip.on) spip.close(); }, [active]); // eslint-disable-line react-hooks/exhaustive-deps
  const startPip = async () => {
    setMenu(false);
    if (spip.on) { spip.close(); return; }
    if (!(await spip.open(control.current?.time() ?? 0, muted))) setNote("Picture-in-picture didn't start. Try again in a moment.");
  };
  return (
    <>
      <ClockitVideo player={video.player} poster={video.poster} durationSec={video.durationSec} active={active} muted={muted} paused={paused || sharing || menu || swap || comments || capOpen || pile || editing || spip.on}
        onEnded={videoEnded} onStarted={started} onPlayer={(p) => { control.current = p; }} onTime={captions || post.reel ? setHeard : undefined} />
      {/* A photo ClockIt (lib/photo-reel.ts): a bar per photo at the top, filled up to the one showing. */}
      {active && post.reel && post.reel.cuts.length > 2 && !clean && (
        <div className="pointer-events-none absolute inset-x-16 top-[calc(env(safe-area-inset-top)+58px)] z-20 flex gap-1" aria-hidden data-reel-bars>
          {post.reel.cuts.slice(1).map((_, i) => <span key={i} className={`h-[3px] flex-1 rounded-full ${i <= slideAt(heard, post.reel!.cuts) ? "bg-white" : "bg-white/35"}`} />)}
        </div>
      )}
      {/* Subtitles: the line being said, the word marked, kept clear of the rail on the right and the caption at the bottom. */}
      {active && subtitles && captions && <CaptionOverlay captions={captions} time={heard} look={captionLook(cap)} box={subtitleBox} />}
      {atEnd && active && post.fullLive && (
        <div className="absolute inset-0 z-30 grid place-items-center bg-black/70 px-8 text-center" data-clockit-full-live>
          <div>
            <p className="font-ui text-xs font-bold uppercase tracking-[0.2em] text-white/70">That was a highlight</p>
            <a href={post.fullLive.href} className="mt-3 inline-block rounded-full bg-[#FE2C55] px-5 py-2.5 font-ui text-sm font-bold text-white">▶ {FULL_LIVE_LABEL}</a>
            <button type="button" onClick={() => setAtEnd(false)} className="mt-3 block w-full font-ui text-xs font-semibold text-white/70 underline underline-offset-2">Stay here</button>
          </div>
        </div>
      )}
      {/* A song from NotesApp Sounds plays under the video's own sound while it's on screen (as on Media posts). */}
      {active && post.songId && !post.reel?.songIn && <SongPlayer songId={post.songId} under={!post.reel} paused={paused || muted} />}
      {/* Tap anywhere on the video to pause or play. */}
      <button type="button" onClick={onTap} aria-label={paused ? "Play" : "Pause"} className="absolute inset-0 z-10 cursor-default">
        {paused && active && <span className="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-black/40 text-3xl">▶</span>}
      </button>
      {active && muted && (
        <button type="button" onClick={onSound} className="absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full bg-black/55 px-3 py-1.5 font-ui text-xs font-bold backdrop-blur">🔇 Tap for sound</button>
      )}

      {/* The rail on the right: the creator (tap + to follow), Like, Comments, Remix, Save (the bookmark, kept in Saved), Share and ⋯. */}
      <div className={`absolute bottom-24 right-2 z-20 flex flex-col items-center gap-4 ${clean ? "hidden" : ""}`} role="group" aria-label="Actions">
        <div className="relative mb-1">
          <Link href={href} aria-label={`@${owner.username}'s profile`} className="block h-12 w-12 overflow-hidden rounded-full border-2 border-white bg-crimson">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {owner.avatar ? <img src={owner.avatar} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center font-ui font-bold">{owner.username.slice(0, 1).toUpperCase()}</span>}
          </Link>
          {/* The follow badge, bottom centre of the picture: + while you don't follow them, ✔ once you've tapped it. */}
          {badge === "plus" && (
            <button type="button" onClick={() => void follow()} aria-label={`Follow @${owner.username}`}
              className="absolute -bottom-2.5 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full bg-crimson text-white shadow-md ring-2 ring-black/10 hover:bg-crimson-bright">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
            </button>
          )}
          {badge === "tick" && (
            <span role="img" aria-label={`You follow @${owner.username}`}
              className="absolute -bottom-2.5 left-1/2 grid h-6 w-6 -translate-x-1/2 place-items-center rounded-full bg-white text-crimson shadow-md">
              <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
            </span>
          )}
        </div>
        <Rail label={compact(likes)} onClick={() => void like()} aria={mine === "❤️" ? "Take back your like" : "Like"} on={mine === "❤️"}>
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill={mine === "❤️" ? "#ef4444" : "none"} stroke={mine === "❤️" ? "#ef4444" : "currentColor"} strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z" /></svg>
        </Rail>
        {(post.allowComments || post.mine) && (
          <Rail label={commentsCount ? compact(commentsCount) : "Comment"} onClick={() => setComments(true)} aria="Comments">
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M4.5 5.5h15v10h-9l-4.5 3.5v-3.5h-1.5z" /></svg>
          </Rail>
        )}
        {/* Remix (Adams, 21 Dec 2026): the count opens the pile of remixes made from this video (and Remix it too); with none yet, it
            starts one. Shown on your own video too, once someone has remixed it. */}
        {post.remixCount > 0 ? (
          <Rail label={compact(post.remixCount)} onClick={() => setPile(true)} aria={`${post.remixCount} ${post.remixCount === 1 ? "remix" : "remixes"}: see them`}><RemixIcon /></Rail>
        ) : post.remixable && !post.mine ? (
          <Rail label="Remix" href={signedIn ? `${CLOCKIT_CREATE_PATH}?remix=${post.id}` : login(`${CLOCKIT_CREATE_PATH}?remix=${post.id}`)} aria="Remix this video"><RemixIcon /></Rail>
        ) : null}
        <Rail label={saved ? "Saved" : "Save"} onClick={() => void save()} aria={saved ? "Remove from Saved" : "Save"} on={saved}>
          <svg viewBox="0 0 24 24" className="h-8 w-8" fill={saved ? "#d4a64a" : "none"} stroke={saved ? "#d4a64a" : "currentColor"} strokeWidth="1.9" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" /></svg>
        </Rail>
        {(post.allowShares || post.mine) && <Rail label={post.sharesCount ? compact(post.sharesCount) : "Share"} onClick={() => setSharing(true)} aria="Share"><ShareIcon className="h-8 w-8" /></Rail>}
        <Rail label="More" onClick={() => setMenu(true)} aria="More"><span className="text-3xl leading-none" aria-hidden>⋯</span></Rail>
      </div>

      {/* The full description darkens the video behind it, so it reads. */}
      {moreCaption && !clean && <div aria-hidden className="pointer-events-none absolute inset-0 z-[15] bg-black/55" />}
      {/* Who, why, the title, the description and the sound, bottom left. */}
      <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 via-black/40 to-transparent px-4 pb-4 pr-20 pt-16 ${clean ? "hidden" : ""}`}>
        <div className="pointer-events-auto space-y-1.5">
          <p className="font-ui text-[15px] font-bold"><Link href={href} className="hover:underline">@{owner.username}</Link>{owner.displayName && owner.displayName !== owner.username ? <span className="ml-1.5 font-normal text-white/70">{owner.displayName}</span> : null}{post.createdAt && <time dateTime={post.createdAt} title={new Date(post.createdAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos", dateStyle: "full", timeStyle: "short" })} className="ml-1.5 text-[13px] font-normal text-white/60">· {clockitWhen(post.createdAt)}</time>}</p>
          {item.why && <p className="font-ui text-[11px] font-semibold text-white/60">{item.why}</p>}
          {post.fullLive && <p className="text-xs text-white/85">🔴 Highlight from a live · <a href={post.fullLive.href} className="font-semibold text-white underline underline-offset-2">{FULL_LIVE_LABEL}</a></p>}
          {post.valentine && !post.mine && <StoryNote kind="clockit" id={post.id} />}
          {post.title && <p className="font-ui text-[15px] font-extrabold leading-snug" lang={tr.lang ?? undefined}>{tr.out?.[1] || post.title}</p>}
          {/* The description (Adams, 21 Dec 2026): three lines, then "Show more"; the whole of it scrolls in its own space, then "Show less" (wording, Adams 22 Dec). */}
          {post.caption && <Description text={tr.out?.[0] || post.caption} lang={tr.lang ?? undefined} open={moreCaption} onOpen={setMoreCaption} />}
          {post.remixOf && <p className="text-xs text-white/75">🔁 {post.remixOf.kind === "stitch" ? "Stitched from" : post.remixOf.kind === "side" ? "Duet with" : "Remix of"} <Link href={clockitHref({ start: post.remixOf.id })} className="font-semibold text-white underline underline-offset-2">@{post.remixOf.username}</Link>{post.remixOf.kind && post.remixOf.kind !== "sound" && post.remixOf.kind !== "stitch" && post.remixOf.kind !== "side" ? ` · ${REMIX_KIND_LABEL[post.remixOf.kind]}` : ""}</p>}
          {/* Translate with Nana (lib/translate.ts) on the caption; kept for every viewer after the first in that language. */}
          {post.caption && !post.mine && (signedIn
            ? <TranslateButton dark small lang={tr.lang} busy={tr.busy} onOpen={() => setPicking(true)} onOriginal={tr.original} />
            : <Link href={login(clockitHref({ start: post.id }))} className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-black/30 px-2.5 py-0.5 font-ui text-[11.5px] font-semibold text-white">✨ Translate with Nana</Link>)}
          {tr.error && <p role="alert" className="text-[11.5px] text-red-300">{tr.error}</p>}
          <p className="flex min-w-0 items-center gap-2 font-ui text-xs font-semibold text-white/80">{post.songId || post.originalSoundId ? <SongTag songId={post.songId ?? post.originalSoundId} fallback={post.sound} /> : <span className="truncate">♫ {post.sound} · @{owner.username}</span>}</p>
        </div>
      </div>

      {picking && <LanguageSheet dark current={tr.lang} onPick={(l) => void tr.pick(l)} onClose={() => setPicking(false)} />}
      {note && <p role="status" className="absolute left-1/2 top-1/3 z-40 -translate-x-1/2 rounded-full bg-black/75 px-4 py-2 font-ui text-xs">{note}</p>}
      {sharing && (
        <div className="absolute inset-0 z-50 flex items-end bg-black/40 text-ink" onClick={(e) => { if (e.target === e.currentTarget) setSharing(false); }}>
          <div className="w-full">
            <ShareMenu shareRef={post.audience === "everyone" ? { kind: "media", id: post.id } : null} url={link} title={post.title || post.caption.split("\n")[0] || `@${owner.username} on ${CLOCKIT_NAME}`} onClose={() => setSharing(false)} top={post.kind === "video" ? (
              <button type="button" onClick={() => void saveVideo()} disabled={saving || (!post.allowDownloads && !post.mine)} data-clockit-download
                className="flex w-full items-center gap-3 border-b border-rule px-4 py-3 text-left font-ui text-sm hover:bg-paper disabled:opacity-60">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-field text-base" aria-hidden>⬇</span>
                <span className="min-w-0 flex-1"><b className="block">{saving ? "Getting it ready…" : post.mine && !post.allowDownloads ? "Turn on downloads" : "Download video"}</b>
                  <span className="block text-xs text-slate">{post.allowDownloads ? `Saved with @${owner.username} and the NotesApp mark on it.` : post.mine ? "Let people save this video, with your @username on it." : `@${owner.username} hasn't allowed downloads of this video.`}</span></span>
              </button>
            ) : undefined} /></div>
        </div>
      )}
      {comments && <MediaComments postId={post.id} title={`@${owner.username}'s video`} onClose={() => setComments(false)} onCount={setCommentsCount} />}
      {capOpen && <CaptionSheet onClose={() => setCapOpen(false)} />}
      {pile && <RemixPile postId={post.id} username={owner.username} remixable={post.remixable && !post.mine} signedIn={signedIn} onClose={() => setPile(false)} />}
      {editing && <EditClockit post={post} onClose={() => setEditing(false)} onSaved={(p) => { setPost(p); setEditing(false); setNote("Saved."); }} />}
      {menu && (
        <div className="absolute inset-0 z-50 flex items-end bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) setMenu(false); }}>
          <div className="w-full rounded-t-[22px] bg-card p-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-ink" role="menu" aria-label="More">
            {post.mine && <MenuRow onClick={() => { setMenu(false); setEditing(true); }}>✎ Edit title and description<span className="block text-xs font-normal text-slate">Its sound, and who can see it.</span></MenuRow>}
            {post.mine && post.kind === "video" && <MenuRow onClick={pinRow}>{pinBusy ? "Saving…" : post.clockitPinned ? "📌 Unpin from your profile" : "📌 Pin to the top of your profile"}<span className="block text-xs font-normal text-slate" data-clockit-pin-count>{pins ? `${pins.pins.length} of ${pins.max} ClockIt-Na pins used. ` : ""}Your Media&apos;s pins are counted apart.</span></MenuRow>}
            <MenuRow onClick={() => { setMenu(false); onClean(); }}>◌ Clear screen<span className="block text-xs font-normal text-slate">Just the video: tap Show to bring everything back.</span></MenuRow>
            {!post.mine && <MenuRow onClick={() => void hide()}>🙈 Not interested<span className="block text-xs font-normal text-slate">You&apos;ll see this video less: it leaves your feeds.</span></MenuRow>}
            {spip.supported && <MenuRow onClick={() => void startPip()}><span className="inline-flex items-center gap-2"><PipIcon on={spip.on} />{spip.on ? "Back from picture-in-picture" : "Picture-in-picture"}</span><span className="block text-xs font-normal text-slate">Keep watching in a small window while you use other apps.</span></MenuRow>}
            {full.supported && <MenuRow onClick={() => { full.toggle(); setMenu(false); }}><span className="inline-flex items-center gap-2"><FullIcon on={full.on} />{full.on ? "Exit full screen" : "Full screen"}</span></MenuRow>}
            {captions && <MenuRow onClick={() => { setCap({ show: !cap.show }); setMenu(false); }}>💬 Subtitles: {cap.show ? "on" : "off"}<span className="block text-xs font-normal text-slate">Written from what&apos;s said in the video, each word as it&apos;s said.</span></MenuRow>}
            {captions && <MenuRow onClick={() => { setMenu(false); setCapOpen(true); }}>Aa Subtitle size and style</MenuRow>}
            {captions && post.mine && <MenuRow onClick={() => void removeSubtitles()}>✕ Remove subtitles from this video</MenuRow>}
            <MenuRow onClick={() => { onAutoNext(!autoNext); setMenu(false); }}>⏭ Play the next video by itself: {autoNext ? "on" : "off"}</MenuRow>
            {(post.songId || post.originalSoundId) && <MenuRow href={`/clockit/create?song=${encodeURIComponent(post.songId ?? post.originalSoundId!)}`}>♫ Use this sound<span className="block text-xs font-normal text-slate">Make a ClockIt with just this video&apos;s audio</span>{isOriginalSoundId(post.songId ?? post.originalSoundId) && <span className="mt-0.5 block text-xs font-normal text-slate" data-original-notice>©️ An Original sound, credited to who posted it first. It can move to its real owner or come down if they claim it.</span>}</MenuRow>}
            <MenuRow onClick={() => { void navigator.clipboard?.writeText(link).then(() => setNote("Link copied.")); setMenu(false); }}>🔗 Copy link</MenuRow>
            <Link href={`/u/${owner.username}/media?post=${post.id}`} className="block rounded-xl px-4 py-3 font-ui text-sm font-semibold hover:bg-paper" role="menuitem">▦ Open on @{owner.username}&apos;s Media</Link>
            {!post.mine && <div className="flex items-center justify-between rounded-xl px-4 py-3 font-ui text-sm font-semibold"><span>Gift, block or report @{owner.username}</span>
              <PersonActions uid={owner.uid} username={owner.username} name={owner.displayName || owner.username} toKind="creator" context="media" mediaId={post.id} where="a ClockIt-Na video" text={post.caption} compact /></div>}
            {post.mine && <MenuRow onClick={() => void remove()} danger>{deleting ? "Deleting…" : "🗑 Delete this ClockIt"}<span className="block text-xs font-normal text-slate">From ClockIt-Na and your Media, for good.</span></MenuRow>}
            <MenuRow onClick={() => setMenu(false)}>Close</MenuRow>
          </div>
        </div>
      )}
      {swap && pins && (
        <div className="absolute inset-0 z-50 flex items-end bg-black/50" onClick={(e) => { if (e.target === e.currentTarget) setSwap(false); }} data-clockit-pin-swap>
          <div className="w-full rounded-t-[22px] bg-card p-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] text-ink" role="dialog" aria-label="Swap a pin">
            <p className="font-ui text-base font-bold">📌 Pin to the top of your profile</p>
            <p className="mt-0.5 text-sm text-slate">You&apos;ve pinned {pins.max}. Pick one to swap out:</p>
            <div className="mt-3 grid grid-cols-3 gap-2">
              {pins.pins.map((x) => (
                <button key={x.id} type="button" disabled={pinBusy} onClick={() => void pinTo(true, x.id)} className="text-left disabled:opacity-60" aria-label={`Unpin ${x.caption || "this ClockIt"} and pin this one`}>
                  <span className="block aspect-[9/16] overflow-hidden rounded-xl bg-[#3a2228]">{x.cover && <img src={x.cover} alt="" className="h-full w-full object-cover" />}</span>
                  <span className="mt-1 block font-ui text-sm font-bold">Unpin</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setSwap(false)} className="mt-3 w-full rounded-xl px-4 py-3 text-left font-ui text-sm font-semibold hover:bg-paper">Close</button>
          </div>
        </div>
      )}
    </>
  );
}

// Three lines, then "Show more" (only when there is more); opened, the whole description scrolls inside its own space (never under the top bar
// or the bar along the bottom), with "Show less" under it. Touches inside it don't move the feed.
function Description({ text, lang, open, onOpen }: { text: string; lang?: string; open: boolean; onOpen: (v: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (!el || open) return;
    const check = () => setLong(el.scrollHeight > el.clientHeight + 1);
    check();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(check) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [text, open]);
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div data-clockit-description>
      <div ref={box} lang={lang} onClick={() => { if (!open && long) onOpen(true); }}
        onTouchStart={open ? stop : undefined} onTouchMove={open ? stop : undefined} onWheel={open ? stop : undefined} onPointerDown={open ? stop : undefined}
        className={`whitespace-pre-line text-left text-sm leading-snug text-white/90 ${open ? "max-h-[38vh] overflow-y-auto overscroll-contain pr-1" : "line-clamp-3"}`}>
        <LinkedText text={text} linkClass="font-semibold text-white underline underline-offset-2" />
      </div>
      {(long || open) && (
        <button type="button" onClick={() => onOpen(!open)} className="mt-0.5 font-ui text-[13px] font-bold text-white hover:underline">{open ? "Show less" : "Show more"}</button>
      )}
    </div>
  );
}

function MenuRow({ children, onClick, href, danger }: { children: React.ReactNode; onClick?: () => void; href?: string; danger?: boolean }) {
  const cls = `block w-full rounded-xl px-4 py-3 text-left font-ui text-sm font-semibold hover:bg-paper${danger ? " text-[#c8102e]" : ""}`;
  if (href) return <Link href={href} role="menuitem" className={cls}>{children}</Link>;
  return <button type="button" role="menuitem" onClick={onClick} className={cls}>{children}</button>;
}

function Rail({ children, label, onClick, href, aria, on }: { children: React.ReactNode; label: React.ReactNode; onClick?: () => void; href?: string; aria: string; on?: boolean }) {
  const cls = "flex w-14 flex-col items-center gap-1 text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.7)] hover:opacity-90";
  const inner = <>{children}<span className="font-ui text-[12px] font-bold leading-none">{label}</span></>;
  if (href) return <Link href={href} aria-label={aria} className={cls}>{inner}</Link>;
  return <button type="button" onClick={onClick} aria-label={aria} aria-pressed={on} className={cls}>{inner}</button>;
}

// The same remix mark as Media posts (components/media/MediaViewer.tsx).
export function RemixIcon({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8" /><path d="M4 4v4h4" /><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16" /><path d="M20 20v-4h-4" />
      <path d="M12 9.5v5M9.5 12h5" />
    </svg>
  );
}
