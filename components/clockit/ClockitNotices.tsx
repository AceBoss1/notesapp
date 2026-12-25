"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import GiftArt, { GiftArtStyles } from "@/components/GiftArt";
import { NameBadgeIcons } from "@/components/PersonName";
import { useMember } from "@/lib/member-client";
import { withReturn } from "@/lib/growth";
import { findGift, isGiftMotif } from "@/lib/gift-catalogue";
import { MEDIA_COMMENT_MAX } from "@/lib/media-comments";
import { clockitNotifications, markAllRead, subscribeToNotifications, type AppNotification } from "@/lib/notifications";
import { likeComment, loadNewFollowers, replyToComment } from "@/lib/clockit-client";
import type { NewFollower } from "@/lib/clockit-notices-server";
import { CLOCKIT_PATH } from "@/lib/clockit";
import { clockitProfileHref } from "@/lib/clockit-profile";
import {
  EMPTY_TEXT, FILTER_LABEL, NOTICE_FILTERS, SAID, clockitNoticesHref, freshFollowers, inFilter, isClockitNotice, noticeOf, noticeWhen, peopleLabel, sections,
  type Notice, type NoticeFilter, type NoticeKind,
} from "@/lib/clockit-notices";
import ClockitBar from "./ClockitBar";
import { DarkFollow } from "./ClockitProfileLists";
import { SuggestedList } from "@/components/people/SuggestedAccounts";
import { useNear, useSuggestions } from "@/lib/suggestions-client";

// 👌 ClockIt-Na's notifications (Adams, 24 Dec 2026, from TikTok's Activity and New followers screens; sample approved the same day). Dark,
// like the rest of ClockIt-Na. Activity: likes, saves (how many, never who), comments, replies, mentions, remixes and gifts, with a filter
// on the tab itself; Like and Reply work right on a comment's row. New followers: who followed you, each with Follow back.
//
// They are #NotesApp's own notifications (lib/clockit-notices.ts), so opening a tab here clears its rows in the main bell too. What was new
// stays marked while you're on the page. The live list is the one the main bell already has; older pages come straight from Firestore; only
// New followers asks the server, and only when its tab is opened. Suggested
// accounts are under New followers (components/people/SuggestedAccounts.tsx), without anyone already in the list above them.
type Tab = "activity" | "followers";
const FILTER_ICON: Record<NoticeFilter, string> = { all: "🔔", likes: "♥", comments: "💬", mentions: "@" };
const BADGE: Record<NoticeKind, [string, string]> = {
  like: ["♥", "bg-[#e5122f]"], comment_like: ["♥", "bg-[#e5122f]"], save: ["🔖", "bg-[#2a2225]"], comment: ["💬", "bg-[#7A0328]"], reply: ["↩", "bg-[#7A0328]"],
  mention: ["@", "bg-[#A6093D]"], remix: ["⟲", "bg-[#A6093D]"], gift: ["🎁", "bg-[#2a2225]"], follow: ["+", "bg-[#e5122f]"],
};

export default function ClockitNotices({ tab: firstTab }: { tab: Tab }) {
  const router = useRouter();
  const { user } = useMember();
  const uid = user?.uid;
  const [tab, setTab] = useState<Tab>(firstTab);
  const [filter, setFilter] = useState<NoticeFilter>("all");
  const [open, setOpen] = useState(false);
  const [live, setLive] = useState<AppNotification[] | null>(null);
  const [older, setOlder] = useState<AppNotification[]>([]);
  const [more, setMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [replying, setReplying] = useState<string | null>(null);
  const [liked, setLiked] = useState<Record<string, boolean>>({});
  // Unread when they first came on screen: they stay marked New for this visit, though they are read from now on.
  const [fresh, setFresh] = useState<Set<string>>(new Set());
  const [freshPeople, setFreshPeople] = useState<Set<string>>(new Set());

  useEffect(() => {
    setLive(null); setOlder([]); setMore(false); setFresh(new Set()); setFreshPeople(new Set());
    if (!uid) return;
    let on = true;
    const stop = subscribeToNotifications(uid, (l) => on && setLive(l));
    clockitNotifications(uid).then((r) => { if (on) { setOlder(r.list); setMore(r.more); } }).catch(() => {}); // no index yet: the live list alone
    return () => { on = false; stop(); };
  }, [uid]);

  // One list, by id: the live one has the last word (it knows what's read and what has counted up).
  const raw = useMemo(() => {
    const by = new Map<string, AppNotification>();
    for (const x of older) by.set(x.id, x);
    for (const x of live ?? []) if (isClockitNotice(x)) by.set(x.id, x);
    return Array.from(by.values());
  }, [live, older]);
  const list = useMemo(() => raw.map(noticeOf), [raw]);

  // What's on the open tab is read. Remembered as new first, so it keeps its mark until you leave.
  const reading = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (live === null) return;
    const now = raw.filter((x) => !x.read && (noticeOf(x).kind === "follow") === (tab === "followers"));
    if (!now.length) return;
    const views = now.map(noticeOf);
    setFresh((s) => (views.every((v) => s.has(v.id)) ? s : new Set([...Array.from(s), ...views.map((v) => v.id)])));
    if (tab === "followers") { const f = freshFollowers(views); setFreshPeople((s) => new Set([...Array.from(s), ...Array.from(f)])); }
    const stamp = (x: AppNotification) => `${x.id}|${x.createdAt}`; // a day's record that counts up again is new again
    const todo = now.filter((x) => !reading.current.has(stamp(x)));
    if (!todo.length) return;
    todo.forEach((x) => reading.current.add(stamp(x)));
    markAllRead(todo).then(() => setOlder((cur) => cur.map((x) => (todo.some((t) => t.id === x.id) ? { ...x, read: true } : x)))).catch(() => {});
  }, [raw, tab, live]);

  const go = (t: Tab) => {
    setTab(t); setOpen(false); setReplying(null);
    window.history.replaceState(window.history.state, "", clockitNoticesHref(t === "followers" ? "followers" : undefined));
  };
  const back = () => (window.history.length > 1 ? router.back() : router.push(CLOCKIT_PATH));
  async function loadOlder() {
    const last = [...older].sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0]; // where the pages have got to
    if (!uid || !last || loading) return;
    setLoading(true);
    try { const r = await clockitNotifications(uid, last.createdAt); setOlder((cur) => [...cur, ...r.list.filter((x) => !cur.some((y) => y.id === x.id))]); setMore(r.more); }
    catch { setMore(false); }
    finally { setLoading(false); }
  }
  async function like(x: Notice, on: boolean) {
    if (!x.postId || !x.commentId) return;
    setLiked((c) => ({ ...c, [x.id]: on }));
    try { await likeComment(x.postId, x.commentId, on, x.id); }
    catch (e) { setLiked((c) => ({ ...c, [x.id]: !on })); throw e; }
  }

  const now = new Date();
  const shown = sections(list.filter((x) => inFilter(x.kind, filter)), fresh, now);
  const waiting = tab === "followers" ? 0 : list.filter((x) => x.kind === "follow" && !x.read).reduce((t, x) => t + x.fresh, 0);
  const tabCls = (on: boolean) => `relative flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap py-3 font-ui text-[15px] font-extrabold ${on ? "text-white after:absolute after:bottom-0 after:h-[3px] after:w-9 after:rounded after:bg-[#e5122f]" : "text-white/55 hover:text-white/80"}`;

  return (
    <div className="fixed inset-0 z-[90] flex flex-col bg-[#0d0a0b] text-white" data-clockit-notices>
      <GiftArtStyles />
      <div className="relative min-h-0 flex-1 overflow-y-auto">
        <header className="sticky top-0 z-20 border-b border-[#2a2225] bg-[#0d0a0b] pt-[max(0.5rem,env(safe-area-inset-top))]">
          <h1 className="sr-only">ClockIt-Na notifications</h1>
          <div className="mx-auto flex max-w-[680px] items-center px-3">
            <button type="button" onClick={back} aria-label="Back" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
            <div className="flex min-w-0 flex-1">
              <button type="button" aria-current={tab === "activity" ? "true" : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => (tab === "activity" ? setOpen((v) => !v) : go("activity"))} className={tabCls(tab === "activity")}>
                {FILTER_LABEL[filter]}<span aria-hidden className={`inline-block text-[9px] ${open ? "rotate-180" : ""}`}>▼</span>
              </button>
              <button type="button" aria-current={tab === "followers" ? "true" : undefined} onClick={() => go("followers")} className={tabCls(tab === "followers")}>
                New followers{waiting > 0 && <span className="grid h-[18px] min-w-[18px] place-items-center rounded-full bg-[#e5122f] px-1 text-[10px] leading-none text-white" aria-label={`${waiting} new`}>{waiting > 99 ? "99+" : waiting}</span>}
              </button>
            </div>
          </div>
          {open && (
            <div className="absolute inset-x-0 top-full" onKeyDown={(e) => e.key === "Escape" && setOpen(false)}>
              <div role="menu" aria-label="Show" className="mx-auto max-w-[680px] rounded-b-2xl border-b border-[#2a2225] bg-[#1a1416] pb-2 shadow-2xl">
                {NOTICE_FILTERS.map((f) => (
                  <button key={f} type="button" role="menuitemradio" aria-checked={filter === f} onClick={() => { setFilter(f); setOpen(false); setReplying(null); }} className="flex w-full items-center gap-3.5 px-5 py-3 text-left font-ui text-[15px] font-bold hover:bg-white/5">
                    <span aria-hidden className="grid h-8 w-8 place-items-center rounded-full bg-[#2a2225] text-sm">{FILTER_ICON[f]}</span><span className="flex-1">{FILTER_LABEL[f]}</span>{filter === f && <span aria-hidden className="text-lg text-[#ff5c7a]">✓</span>}
                  </button>
                ))}
              </div>
            </div>
          )}
        </header>
        {open && <button type="button" aria-label="Close the filter" onClick={() => setOpen(false)} className="fixed inset-0 z-10 bg-black/60" />}

        <main className="mx-auto max-w-[680px] pb-10">
          {user === undefined ? <Note>Loading…</Note>
            : !user ? <Note>Sign in to see your notifications.<br /><Link href={`/login?next=${encodeURIComponent(clockitNoticesHref(tab === "followers" ? "followers" : undefined))}`} className="mt-3 inline-block rounded-full bg-[#e5122f] px-5 py-2 font-ui text-sm font-bold text-white">Sign in</Link></Note>
            : tab === "followers" ? <Followers fresh={freshPeople} />
            : live === null ? <Note>Loading…</Note>
            : (
              <>
                {!shown.length && <Note>{EMPTY_TEXT[filter]}</Note>}
                {shown.map((s) => (
                  <section key={s.label} aria-label={s.label}>
                    <h2 className="px-4 pb-1 pt-4 font-ui text-[13px] font-extrabold text-white/60">{s.label}</h2>
                    <ul>
                      {s.rows.map((x) => (
                        <Row key={x.id} x={x} isNew={fresh.has(x.id)} now={now} liked={liked[x.id] ?? x.liked} onLike={(on) => like(x, on)} replying={replying === x.id} onReply={(on) => setReplying(on ? x.id : null)} />
                      ))}
                    </ul>
                  </section>
                ))}
                {more && <div className="p-4 text-center"><button type="button" onClick={loadOlder} disabled={loading} className="font-ui text-sm font-bold text-white/60 hover:text-white disabled:opacity-50">{loading ? "Loading…" : "Show older"}</button></div>}
              </>
            )}
        </main>
      </div>
      <ClockitBar onClockit={() => router.push(CLOCKIT_PATH)} here={false} />
    </div>
  );
}

const Note = ({ children }: { children: React.ReactNode }) => <div className="px-6 py-16 text-center text-sm leading-relaxed text-white/65">{children}</div>;

// What the row says after the names. An older record keeps the sentence it was written with.
function giftName(x: Notice): string {
  const g = x.giftAnim ? findGift(x.giftAnim)?.name : "";
  return g ? `sent you ${x.giftQty ? `${x.giftQty} × ${g}` : `${/^[aeiou]/i.test(g) ? "an" : "a"} ${g}`}.` : "sent you a gift.";
}

function Row({ x, isNew, now, liked, onLike, replying, onReply }: { x: Notice; isNew: boolean; now: Date; liked: boolean; onLike: (on: boolean) => Promise<void>; replying: boolean; onReply: (on: boolean) => void }) {
  const [note, setNote] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const talk = (x.kind === "comment" || x.kind === "reply" || x.kind === "mention") && !!x.postId && !!x.commentId;
  const [icon, tint] = BADGE[x.kind];
  const label = peopleLabel(x.who, x.n);
  const quiet = x.kind === "save" || !x.who.length; // no one's picture to show
  const href = x.href ? withReturn(x.href, "bell") : null;

  async function send() {
    if (!text.trim() || busy || !x.postId || !x.commentId) return;
    setBusy(true); setNote("");
    try { await replyToComment(x.postId, x.commentId, text); setText(""); setSent(true); onReply(false); }
    catch (e) { setNote(e instanceof Error ? e.message : "Couldn't send your reply."); }
    finally { setBusy(false); }
  }
  const tapLike = () => { setNote(""); onLike(!liked).catch((e) => setNote(e instanceof Error ? e.message : "Couldn't like it just now.")); };

  const words = x.plain && x.kind !== "remix" ? <span className="text-white/90">{x.plain}</span> : (
    <><b className="font-ui font-bold text-white">{label}</b> {x.kind === "gift" ? giftName(x) : SAID[x.kind]}{x.text && x.kind !== "comment_like" && <span className="text-white/90"> “{x.text}”</span>}</>
  );
  const line = <p className="break-words text-[14px] leading-snug text-white/75">{words} <time dateTime={x.at} className="whitespace-nowrap text-xs text-white/50">{noticeWhen(x.at, now)}</time></p>;
  return (
    <li className={`relative flex gap-3 px-4 py-3 ${isNew ? "bg-[#7A0328]/20" : ""}`} data-notice={x.kind}>
      {isNew && <span className="absolute left-1.5 top-9 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#e5122f]"><span className="sr-only">New</span></span>}
      {quiet ? <span aria-hidden className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#2a2225] text-xl">{icon}</span> : (
        <Link href={clockitProfileHref(x.who[0].username)} aria-label={`${x.who[0].name}'s profile`} className="relative h-12 w-12 shrink-0 self-start">
          {x.who.length > 1 ? <>
            <Avatar src={x.who[1].avatar} alt="" size={32} className="absolute right-0 top-0 !border-0" />
            <Avatar src={x.who[0].avatar} alt="" size={34} className="absolute bottom-0 left-0 !border-2 !border-[#0d0a0b]" />
          </> : <Avatar src={x.who[0].avatar} alt="" size={48} className="!border-0" />}
          <span aria-hidden className={`absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full border-2 border-[#0d0a0b] text-[9px] font-bold ${tint}`}>{icon}</span>
        </Link>
      )}
      <div className="min-w-0 flex-1">
        {href ? <Link href={href} className="block hover:opacity-85">{line}</Link> : line}
        {talk && !replying && (
          <p className="mt-2 flex flex-wrap items-center gap-2 font-ui text-xs font-bold">
            <button type="button" aria-pressed={liked} onClick={tapLike} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 ${liked ? "bg-[#e5122f]/20 text-[#ff8fa3]" : "bg-[#2a2225] text-white hover:bg-[#3a2f33]"}`}><span aria-hidden className={liked ? "text-[#ff5c7a]" : "text-white/70"}>♥</span>{liked ? "Liked" : "Like"}</button>
            <button type="button" onClick={() => { setSent(false); setNote(""); onReply(true); }} className="flex items-center gap-1.5 rounded-full bg-[#2a2225] px-3 py-1.5 text-white hover:bg-[#3a2f33]"><span aria-hidden className="text-white/70">↩</span>Reply</button>
            {sent && <span role="status" className="font-body font-normal text-white/60">Reply sent.</span>}
          </p>
        )}
        {talk && replying && (
          <form className="mt-2 flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <input value={text} onChange={(e) => setText(e.target.value.slice(0, MEDIA_COMMENT_MAX))} onKeyDown={(e) => e.key === "Escape" && onReply(false)} autoFocus placeholder={`Reply to ${(x.who[0]?.name ?? "them").split(" ")[0]}…`} aria-label="Your reply"
              className="min-w-0 flex-1 rounded-full border border-[#3a2c31] bg-[#221a1d] px-3.5 py-2 text-base text-white outline-none placeholder:text-white/40 focus:border-[#e8859f] sm:text-sm" />
            <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-[#e5122f] px-3.5 py-2 font-ui text-xs font-bold hover:bg-[#c90f28] disabled:opacity-50">{busy ? "…" : "Send"}</button>
          </form>
        )}
        {note && <p role="alert" className="mt-1.5 text-xs text-[#ff8fa3]">{note}</p>}
      </div>
      {x.kind === "gift" && isGiftMotif(x.giftAnim) ? <span className="grid h-[60px] w-12 shrink-0 place-items-center"><GiftArt id={x.giftAnim} size={44} motion="still" /></span>
        // eslint-disable-next-line @next/next/no-img-element
        : x.thumb && href ? <Link href={href} tabIndex={-1} aria-hidden="true" className="shrink-0"><img src={x.thumb} alt="" loading="lazy" className="h-[60px] w-12 rounded-lg bg-[#2b2226] object-cover" /></Link> : null}
    </li>
  );
}

// Who followed you, newest first. Read when the tab opens, and kept for a minute so going back and forth doesn't ask again.
let kept: { uid: string; at: number; people: NewFollower[]; next: string | null } | null = null;
function Followers({ fresh }: { fresh: Set<string> }) {
  const { user } = useMember();
  const uid = user?.uid;
  const [people, setPeople] = useState<NewFollower[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const asking = useRef(false); // what's new can arrive while the first page is on its way: that page already has it
  const load = useCallback(async (before: string | null) => {
    if (!uid || asking.current) return;
    asking.current = true; setBusy(true); setErr("");
    try {
      const r = await loadNewFollowers(before);
      setPeople((cur) => { const all = before ? [...(cur ?? []), ...r.people.filter((p) => !(cur ?? []).some((q) => q.username === p.username))] : r.people; kept = { uid, at: Date.now(), people: all, next: r.next }; return all; });
      setNext(r.next);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load your new followers."); }
    finally { asking.current = false; setBusy(false); }
  }, [uid]);
  // Someone new who isn't in the kept list means it's out of date.
  const key = Array.from(fresh).sort().join(",");
  useEffect(() => {
    if (!uid) return;
    const names = key ? key.split(",") : [];
    if (kept && kept.uid === uid && Date.now() - kept.at < 60_000 && names.every((n) => kept!.people.some((p) => p.username === n))) { setPeople(kept.people); setNext(kept.next); return; }
    void load(null);
  }, [uid, key, load]);

  const now = new Date();
  if (err && !people) return <Note>{err}<br /><button type="button" onClick={() => void load(null)} className="mt-3 rounded-full bg-[#2a2225] px-4 py-2 font-ui text-xs font-bold text-white">Try again</button></Note>;
  if (!people) return <Note>Loading…</Note>;
  if (!people.length) return <><Note>No followers yet. When someone follows you, they show here.</Note><Suggested not={people} /></>;
  return (
    <>
      <ul className="pt-2">
        {people.map((p) => (
          <li key={p.username} className={`relative flex items-center gap-3 px-4 py-3 ${fresh.has(p.username) ? "bg-[#7A0328]/20" : ""}`}>
            {fresh.has(p.username) && <span className="absolute left-1.5 top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-[#e5122f]"><span className="sr-only">New</span></span>}
            <Link href={clockitProfileHref(p.username)} className="flex min-w-0 flex-1 items-center gap-3 hover:opacity-85">
              <Avatar src={p.avatar} alt="" size={48} square={p.isOrg} className="!border-0" />
              <span className="min-w-0 text-[14px] leading-snug text-white/75">
                <span className="flex min-w-0 items-center font-ui font-bold text-white"><span className="truncate">{p.name}</span><NameBadgeIcons username={p.username} size={13} onDark /></span>
                started following you. <time dateTime={p.at} className="whitespace-nowrap text-xs text-white/50">{noticeWhen(p.at, now)}</time>
              </span>
            </Link>
            <DarkFollow user={user} username={p.username} following={p.youFollow} followsYou onChange={(on) => { if (kept) kept.people = kept.people.map((q) => (q.username === p.username ? { ...q, youFollow: on } : q)); }} />
          </li>
        ))}
      </ul>
      {err && <p role="alert" className="px-4 pt-2 text-center text-xs text-[#ff8fa3]">{err}</p>}
      {next && <div className="p-4 text-center"><button type="button" onClick={() => void load(next)} disabled={busy} className="font-ui text-sm font-bold text-white/60 hover:text-white disabled:opacity-50">{busy ? "Loading…" : "Show more"}</button></div>}
      <Suggested not={people} />
    </>
  );
}

// Asked for only once this tab has its followers and the list is near the screen; the answer is the one the feed keeps for an hour.
function Suggested({ not }: { not: NewFollower[] }) {
  const [ref, near] = useNear<HTMLDivElement>();
  const { people, dismiss } = useSuggestions("people", near);
  const rest = (people ?? []).filter((p) => !not.some((n) => n.username === p.username));
  return <div ref={ref} data-suggested="clockit" className="px-4 pt-6">{rest.length > 0 && <SuggestedList look="clockit" people={rest} dismiss={dismiss} profileHref={clockitProfileHref} className="border-t border-[#2a2225] pt-5" />}</div>;
}
