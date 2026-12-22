"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import Avatar from "@/components/Avatar";
import { GiftArtStyles } from "@/components/GiftArt";
import { RankChip, TierChip } from "@/components/fans/FanBadges";
import { NameBadgeIcons } from "@/components/PersonName";
import { DarkFollow, GiftIcon } from "@/components/clockit/ClockitProfileLists";
import { ago } from "@/components/community/api";
import { jobsApi } from "@/components/jobs/useAuthUser";
import { firstName, rankBadge } from "@/lib/fans";
import type { FanBoard } from "@/lib/fans-server";
import type { BoardRow } from "@/lib/gifts-server";
import type { PeoplePage, PersonRow } from "@/lib/clockit-profile-server";
import type { DramaGifts } from "@/lib/drama-profile-server";
import { FAN_POINTS_WORDS, short, topOfBoard, type GiftKind } from "@/lib/clockit-profile";
import { dramaProfileHref } from "@/lib/drama-profile";
import { useDramaHref, useOffDramaHref } from "./links";

// The lists that open over a NotesDrama profile (components/drama/DramaProfile.tsx), the same ones as ClockIt-Na's profile in NotesDrama's
// look: the fans leaderboard (the #NotesApp Top fans board's top 20, /api/fans/board), this week's top gifters (/api/gifts/boards), the
// gifts the creator has been sent (no money; "A fan" for anonymous gifters), and followers, following and friends with search and
// Follow / Follow back on each row (private lists stay private: the server says so).

export const dcard = "rounded-2xl border border-white/10 bg-white/[0.04]";
export const dchip = "rounded-full border border-white/15 bg-white/[0.06] text-xs font-semibold text-white hover:bg-white/10";

function ListHead({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 bg-[#0b0505]/95 backdrop-blur">
      <div className="flex items-center gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:pt-3">
        <button type="button" onClick={onBack} aria-label="Back to the profile" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold">{title}</h2>
      </div>
      {children}
    </div>
  );
}
function Tabs<T extends string>({ tabs, on, set }: { tabs: [T, string][]; on: T; set: (t: T) => void }) {
  return (
    <div role="tablist" className="flex border-b border-white/10 px-2 text-[13px] font-semibold">
      {tabs.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={on === k} onClick={() => set(k)}
          className={`flex-1 px-2 py-2.5 ${on === k ? "border-b-2 border-[#d8b45a] text-[#e8cf8a]" : "text-white/55 hover:text-white/80"}`}>{label}</button>
      ))}
    </div>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-4 py-10 text-center text-sm text-white/60">{children}</p>;
const MEDALS = ["🥇", "🥈", "🥉"];

// ── The fans leaderboard ──
export function DramaFansList({ username, displayName, board, error, user, onBack, onGift, subscribe }: {
  username: string; displayName: string; board: FanBoard | null; error: string; user: User | null | undefined; onBack: () => void;
  onGift?: () => void; subscribe?: React.ReactNode;
}) {
  const href = useDramaHref();
  const off = useOffDramaHref();
  const [tab, setTab] = useState<"fans" | "gifters">("fans");
  const [gifters, setGifters] = useState<BoardRow[] | null>(null);
  const [gErr, setGErr] = useState("");
  const fn = firstName(displayName);
  useEffect(() => {
    if (tab !== "gifters" || gifters || user === undefined) return;
    jobsApi<{ gifters?: BoardRow[] }>(user, `/api/gifts/boards?creator=${encodeURIComponent(username)}`)
      .then((j) => setGifters(Array.isArray(j.gifters) ? j.gifters : [])).catch((e: Error) => setGErr(e.message || "Couldn't load the gifters."));
  }, [tab, gifters, user, username]);
  const rows = board ? topOfBoard(board.rows) : [];
  const me = board?.me;
  const row = (key: string, place: React.ReactNode, who: { username: string; displayName: string; avatar: string }, right: React.ReactNode, chips?: React.ReactNode) => (
    <li key={key}>
      <Link href={href(dramaProfileHref(who.username))} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-2.5 hover:bg-white/[0.04]">
        <span className="w-7 text-center text-sm font-bold">{place}</span>
        <Avatar src={who.avatar} alt={who.displayName} size={36} />
        <span className="min-w-0 flex-1"><b className="block truncate text-sm">{who.displayName}</b>{chips}</span>
        {right}
      </Link>
    </li>
  );
  return (
    <section aria-label={`${fn}'s fans`} data-drama-fans>
      <ListHead title={`${fn}'s fans`} onBack={onBack}>
        <Tabs tabs={[["fans", "🏆 Top fans"], ["gifters", "🎁 Top gifters"]]} on={tab} set={setTab} />
      </ListHead>
      {tab === "fans" ? (
        error ? <Empty>{error}</Empty>
          : !board ? <Empty>Loading…</Empty>
          : board.hidden ? <Empty>{fn} keeps their Top fans list private. Fan badges still show next to names in {fn}&apos;s space.</Empty>
          : !rows.length ? <Empty>No fans on the list yet. Subscribing, gifts, comments, reactions and shares all count.</Empty>
          : <ol>{rows.map((r) => row(r.uid, r.place <= 3 ? MEDALS[r.place - 1] : r.place, r, <span className="text-sm font-bold text-[#e8cf8a]">{r.points.toLocaleString("en-NG")} pts</span>,
            <span className="mt-0.5 flex flex-wrap gap-1">{r.place > 3 && <RankChip rank={r.badge} />}{r.tier && <TierChip tier={r.tier} />}</span>))}</ol>
      ) : gErr ? <Empty>{gErr}</Empty> : !gifters ? <Empty>Loading…</Empty> : !gifters.length ? <Empty>No gifts to {fn} yet this week. The week starts again on Monday.</Empty>
        : <ol>{gifters.map((r) => row(r.uid, r.place, r, <span className="text-sm font-semibold text-[#e8cf8a]">🎁 {r.count.toLocaleString("en-NG")}</span>))}</ol>}
      {tab === "fans" && board && !board.hidden && (
        <div className={`${dcard} m-3 p-3.5`}>
          {me ? (
            <>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <b>You · {me.place ? `#${me.place}` : "not on the list yet"}</b>
                {me.place && rankBadge(me.place, fn) && <RankChip rank={rankBadge(me.place, fn)!} />}
                <span className="ml-auto font-bold text-[#e8cf8a]">{me.points.toLocaleString("en-NG")} pts</span>
              </p>
              {me.next && <p className="mt-1 text-xs text-white/65">{me.next.needed.toLocaleString("en-NG")} more point{me.next.needed === 1 ? "" : "s"} to reach {me.next.place === 1 ? "#1" : `the top ${me.next.place}`}.</p>}
            </>
          ) : user ? <p className="text-sm font-semibold">This is your own fans board.</p>
            : <p className="text-sm text-white/75"><Link href={`/login?next=${encodeURIComponent(href(dramaProfileHref(username, { view: "fans" })))}`} className="font-semibold text-white underline">Sign in</Link> to see your place.</p>}
          <p className="mt-2 text-xs leading-relaxed text-white/65">{FAN_POINTS_WORDS} <a href={off("/help/fan-levels")} className="text-[#e8cf8a] underline">How fan levels work</a></p>
          {me && (onGift || subscribe) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {onGift && <button type="button" onClick={onGift} className="rounded-full bg-[#9b1b1b] px-4 py-2 text-xs font-semibold text-white hover:bg-[#b32222]">🎁 Send a gift</button>}
              {subscribe}
            </div>
          )}
          <p className="mt-3 text-xs"><a href={off(`/u/${username}/fans`)} className="text-white/75 underline underline-offset-2 hover:text-white">The full board, to #99, and your live entrance ›</a></p>
        </div>
      )}
    </section>
  );
}

// ── Gifts the creator has been sent ──
export function DramaGiftKinds({ kinds, max = 8, size = 30 }: { kinds: GiftKind[]; max?: number; size?: number }) {
  return (
    <ul className="grid grid-cols-4 gap-1.5">
      {kinds.slice(0, max).map((k) => (
        <li key={k.key} className="flex flex-col items-center rounded-xl bg-white/[0.06] px-1 py-1.5 text-center" title={k.name}>
          <GiftIcon k={k} size={size} />
          <span className="mt-0.5 text-[11px] font-semibold text-white/85">×{short(k.count)}</span>
        </li>
      ))}
    </ul>
  );
}
const WHERE: Record<string, string> = { clockit: "on a ClockIt", live: "in a live", profile: "on their profile", other: "" };
export function DramaGiftsList({ username, displayName, user, onBack, onGift }: { username: string; displayName: string; user: User | null | undefined; onBack: () => void; onGift?: () => void }) {
  const href = useDramaHref();
  const [g, setG] = useState<DramaGifts | null>(null);
  const [err, setErr] = useState("");
  const fn = firstName(displayName);
  useEffect(() => {
    if (user === undefined) return;
    jobsApi<DramaGifts>(user, `/api/drama/profile/gifts?u=${encodeURIComponent(username)}`).then(setG).catch((e: Error) => setErr(e.message || "Couldn't load the gifts."));
  }, [user, username]);
  return (
    <section aria-label={`Gifts ${fn}'s been sent`} data-drama-gifts>
      <GiftArtStyles />
      <ListHead title={`Gifts ${fn}'s been sent`} onBack={onBack} />
      {err ? <Empty>{err}</Empty> : !g ? <Empty>Loading…</Empty> : (
        <>
          <div className={`${dcard} mx-3 mt-1 p-3`}>
            <p className="text-xs font-semibold text-white/70">All time · <span className="text-white">{g.total.toLocaleString("en-NG")} gift{g.total === 1 ? "" : "s"}</span></p>
            {g.kinds.length ? <div className="mt-2"><DramaGiftKinds kinds={g.kinds} max={16} size={34} /></div> : <p className="mt-2 text-sm text-white/60">No gifts yet. Be the first.</p>}
          </div>
          <div className="mt-4 px-3">
            <h3 className="text-[13px] font-bold text-[#e8cf8a]">Recent</h3>
            {!g.recent.length ? <p className="py-4 text-sm text-white/60">No gifts yet.</p> : (
              <ul className="mt-1">
                {g.recent.map((r, i) => (
                  <li key={i} className="flex items-center gap-3 border-b border-white/[0.06] py-2.5">
                    {r.username ? <Link href={href(dramaProfileHref(r.username))}><Avatar src={r.avatar ?? ""} alt={r.name} size={34} /></Link> : <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-white/10 text-sm" aria-hidden>🎁</span>}
                    <span className="min-w-0 flex-1 text-[13px] leading-snug">
                      <b>{r.name}</b> sent {r.quantity > 1 ? `${r.giftName} ×${r.quantity}` : r.giftName}
                      <span className="block truncate text-xs text-white/55">{r.at ? ago(r.at) : ""}{WHERE[r.where] ? ` · ${WHERE[r.where]}` : ""}</span>
                    </span>
                    <GiftIcon k={{ animId: r.animId }} size={26} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="px-3 pt-3 text-[11px] text-white/45">Gifters who chose to give anonymously show as &ldquo;A fan&rdquo;. No money is shown here.</p>
          {onGift && <div className="p-3"><button type="button" onClick={onGift} className="w-full rounded-full bg-[#9b1b1b] py-2.5 text-sm font-semibold text-white hover:bg-[#b32222]">🎁 Send {fn} a gift</button></div>}
        </>
      )}
    </section>
  );
}

// ── Followers, following and friends ──
type PeopleKind = "following" | "followers" | "friends";
export function DramaPeopleList({ username, start, user, counts, onBack }: { username: string; start: PeopleKind; user: User | null | undefined; counts: { followers: number; following: number | null }; onBack: () => void }) {
  const href = useDramaHref();
  const off = useOffDramaHref();
  const [kind, setKind] = useState<PeopleKind>(start);
  const [people, setPeople] = useState<PersonRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [capped, setCapped] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  useEffect(() => setKind(start), [start]);
  const load = useCallback(async (k: PeopleKind, after: string | null) => {
    setLoading(true);
    try {
      const p = await jobsApi<PeoplePage>(user, `/api/drama/profile/people?u=${encodeURIComponent(username)}&list=${k}${after ? `&after=${encodeURIComponent(after)}` : ""}`);
      setPeople((cur) => (after ? [...cur, ...p.people] : p.people)); setNext(p.next); if (p.total !== null) setTotal(p.total); setCapped(!!p.capped); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load that list."); }
    finally { setLoading(false); }
  }, [username, user]);
  useEffect(() => {
    if (user === undefined) return;
    setPeople([]); setNext(null); setTotal(null); setErr("");
    if (!user) { setLoading(false); return; }
    void load(kind, null);
  }, [kind, user, load]);
  const shown = q.trim() ? people.filter((p) => `${p.displayName} ${p.username}`.toLowerCase().includes(q.trim().toLowerCase())) : people;
  const count = (k: PeopleKind) => (k === "followers" ? counts.followers : k === "following" ? counts.following : kind === "friends" ? total : null);
  const label = (k: PeopleKind, t: string) => { const c = count(k); return `${t}${typeof c === "number" ? ` ${short(c)}` : ""}`; };
  return (
    <section aria-label={`@${username}'s follows`} data-drama-people>
      <ListHead title={`@${username}`} onBack={onBack}>
        <Tabs tabs={[["following", label("following", "Following")], ["followers", label("followers", "Followers")], ["friends", label("friends", "Friends")]]} on={kind} set={setKind} />
      </ListHead>
      {!user ? <Empty><Link href={`/login?next=${encodeURIComponent(href(dramaProfileHref(username, { view: kind })))}`} className="font-semibold text-white underline">Sign in</Link> to see followers and following.</Empty> : (
        <>
          {people.length > 8 && (
            <div className="px-3 pt-3"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`🔍 Search ${kind}`} aria-label={`Search ${kind}`}
              className="w-full rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-sm text-white outline-none placeholder:text-white/40 focus:border-[#d8b45a]" /></div>
          )}
          {err ? (
            <p className={`${dcard} m-3 p-4 text-sm text-white/80`} role="alert">{err} {/switched off/i.test(err) && <a href={off("/profile/account")} className="text-[#e8cf8a] underline">Open privacy settings</a>}</p>
          ) : (
            <ul>
              {shown.map((p) => (
                <li key={p.username} className="flex items-center gap-3 border-b border-white/[0.06] px-4 py-2.5">
                  <Link href={href(dramaProfileHref(p.username))} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar src={p.avatar} alt={p.displayName} size={40} square={p.isOrg} />
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center text-sm font-semibold"><span className="truncate">{p.displayName}</span><NameBadgeIcons username={p.username} size={13} onDark /></span>
                      <span className="block truncate text-xs text-white/55">@{p.username}{!p.you && p.followsYou ? " · follows you" : ""}{p.channel ? " · channel" : ""}</span>
                    </span>
                  </Link>
                  {!p.you && !p.channel && <DarkFollow user={user} username={p.username} following={p.youFollow} followsYou={p.followsYou} tone="drama" />}
                </li>
              ))}
            </ul>
          )}
          {loading && <Empty>Loading…</Empty>}
          {!loading && !err && !shown.length && <Empty>{q ? "No one by that name here." : kind === "followers" ? "No followers yet." : kind === "following" ? "Not following anyone yet." : "No friends yet: friends are people who follow each other."}</Empty>}
          {!loading && !err && kind === "friends" && capped && <p className="px-4 py-3 text-xs text-white/50">Friends are found among the first 200 accounts they follow.</p>}
          {!loading && next && !err && <div className="p-3"><button type="button" onClick={() => load(kind, next)} className={`${dchip} w-full py-2.5`}>Show more</button></div>}
        </>
      )}
    </section>
  );
}
