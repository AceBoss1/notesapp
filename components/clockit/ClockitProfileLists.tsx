"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import Avatar from "@/components/Avatar";
import GiftArt, { GiftArtStyles } from "@/components/GiftArt";
import { RankChip, TierChip } from "@/components/fans/FanBadges";
import { NameBadgeIcons } from "@/components/PersonName";
import { followJournal, unfollowJournal } from "@/lib/follows";
import { MANDATORY_USERNAMES } from "@/lib/journals-directory";
import { mediaApi } from "@/lib/media-client";
import { clockitHref } from "@/lib/clockit";
import { firstName, rankBadge } from "@/lib/fans";
import { isGiftMotif } from "@/lib/gift-catalogue";
import type { FanBoard } from "@/lib/fans-server";
import type { BoardRow } from "@/lib/gifts-server";
import type { ClockitGifts, PeoplePage, PersonRow } from "@/lib/clockit-profile-server";
import { FAN_POINTS_WORDS, clockitProfileHref, followLabel, short, topOfBoard, type GiftKind } from "@/lib/clockit-profile";
import { ago } from "@/components/community/api";

// The lists that open over a ClockIt-Na profile (components/clockit/ClockitProfile.tsx): the fans leaderboard (the #NotesApp Top fans
// board's top 20, as Adams asked: "borrow top 20 fan leaderboard from profile"), the gifts the creator has been sent, and followers,
// following and friends with Follow / Follow back on each row. Dark, like the rest of ClockIt-Na.

export const card = "rounded-2xl bg-[#1a1416]";
export const chip = "rounded-lg bg-[#2a2225] font-ui text-xs font-bold text-white hover:bg-[#3a2f33]";

// The Top fans board (lib/fans-server.ts fanBoard), read once per page and shared by the profile's top-3 strip and the leaderboard.
export function useFanBoard(username: string, user: User | null | undefined): { board: FanBoard | null; error: string } {
  const [board, setBoard] = useState<FanBoard | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (user === undefined) return;
    let on = true;
    (async () => {
      const r = await fetch(`/api/fans/board?username=${encodeURIComponent(username)}`, user ? { headers: { Authorization: `Bearer ${await user.getIdToken()}` } } : {});
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load the fans.");
      if (on) setBoard(j);
    })().catch((e) => { if (on) setError(e.message); });
    return () => { on = false; };
  }, [user, username]);
  return { board, error };
}

// Follow on ClockIt-Na's dark pages: the same follow record as everywhere (lib/follows.ts; firestore.rules check it), so counts, lists and
// the Following feed all agree. Signed out, it goes to sign-in and comes back.
// tone "drama": NotesDrama's gold, for its creator profile (components/drama/DramaProfile.tsx).
export function DarkFollow({ user, username, following, followsYou = false, onChange, wide = false, tone = "clockit" }: {
  user: User | null | undefined; username: string; following: boolean; followsYou?: boolean; onChange?: (on: boolean) => void; wide?: boolean; tone?: "clockit" | "drama";
}) {
  const [on, setOn] = useState(following);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => setOn(following), [following]);
  const mandatory = MANDATORY_USERNAMES.includes(username);
  const label = followLabel({ you: false, youFollow: on || mandatory, followsYou });
  const cls = `${wide ? "flex-[1.3] py-2 text-[13px]" : "px-3 py-1.5 text-xs"} rounded-lg font-ui font-bold ${on || mandatory ? (tone === "drama" ? "bg-white/10 text-white" : "bg-[#2a2225] text-white") : tone === "drama" ? "bg-[#d8b45a] text-black hover:bg-[#e8cf8a]" : "bg-[#e5122f] text-white hover:bg-[#c90f28]"} disabled:opacity-60`;
  if (user === undefined) return <span className={`${cls} text-center opacity-60`}>Follow</span>;
  if (!user) return <button type="button" onClick={() => { window.location.href = `/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`; }} className={cls}>Follow</button>;
  if (mandatory) return <span className={`${cls} cursor-default text-center`} title="Auto-followed for every member on the free tier.">Following</span>;
  async function toggle() {
    if (!user) return;
    setBusy(true); setErr("");
    try {
      if (on) await unfollowJournal(user.uid, username); else await followJournal(user.uid, username, false);
      setOn(!on); onChange?.(!on);
    } catch (e) {
      const code = (e as { code?: string })?.code;
      setErr(`Couldn't ${on ? "unfollow" : "follow"}${code ? ` (${code})` : ""}.`);
    } finally { setBusy(false); }
  }
  return (
    <>
      <button type="button" onClick={toggle} disabled={busy} aria-pressed={on} className={cls}>{label}</button>
      {err && <span role="alert" className="sr-only">{err}</span>}
    </>
  );
}

// The header of a list: ‹ back to the profile, its title, and its tabs.
function ListHead({ title, onBack, children }: { title: string; onBack: () => void; children?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 bg-[#0d0a0b]/95 backdrop-blur">
      <div className="flex items-center gap-2 px-3 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] lg:pt-3">
        <button type="button" onClick={onBack} aria-label="Back to the profile" className="grid h-8 w-8 place-items-center rounded-full bg-white/10 text-lg hover:bg-white/20">‹</button>
        <h2 className="min-w-0 flex-1 truncate font-ui text-[15px] font-extrabold">{title}</h2>
      </div>
      {children}
    </div>
  );
}
function Tabs<T extends string>({ tabs, on, set }: { tabs: [T, string][]; on: T; set: (t: T) => void }) {
  return (
    <div role="tablist" className="flex border-b border-[#2a2225] px-2 font-ui text-[13px] font-bold">
      {tabs.map(([k, label]) => (
        <button key={k} type="button" role="tab" aria-selected={on === k} onClick={() => set(k)}
          className={`flex-1 px-2 py-2.5 ${on === k ? "border-b-2 border-white text-white" : "text-white/55 hover:text-white/80"}`}>{label}</button>
      ))}
    </div>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-4 py-10 text-center text-sm text-white/60">{children}</p>;

// ── The fans leaderboard ──────────────────────────────────────────────────────────────────────────────────────────────────────────
// Top fans: the board's places 1–20 with their badges and points, and your own place at the bottom, with how points are earned (in words:
// the rates are Admin's settings). Gifts: this week's top gifters to them (lib/gifts-server.ts weeklyBoards), counts only, no money.
export function FansList({ username, displayName, board, error, user, onBack, onGift, subscribe }: {
  username: string; displayName: string; board: FanBoard | null; error: string; user: User | null | undefined; onBack: () => void;
  onGift?: () => void; subscribe?: React.ReactNode;
}) {
  const [tab, setTab] = useState<"fans" | "gifters">("fans");
  const [gifters, setGifters] = useState<BoardRow[] | null>(null);
  const [gErr, setGErr] = useState("");
  const fn = firstName(displayName);
  useEffect(() => {
    if (tab !== "gifters" || gifters || user === undefined) return;
    (async () => {
      const r = await fetch(`/api/gifts/boards?creator=${encodeURIComponent(username)}`, user ? { headers: { Authorization: `Bearer ${await user.getIdToken()}` } } : {});
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || "Couldn't load the gifters.");
      setGifters(Array.isArray(j.gifters) ? j.gifters : []);
    })().catch((e) => setGErr(e.message));
  }, [tab, gifters, user, username]);
  const rows = board ? topOfBoard(board.rows) : [];
  const me = board?.me;
  return (
    <section aria-label={`${fn}'s fans`} data-clockit-fans>
      <ListHead title={`${fn}'s fans`} onBack={onBack}>
        <Tabs tabs={[["fans", "🏆 Top fans"], ["gifters", "🎁 Top gifters"]]} on={tab} set={setTab} />
      </ListHead>
      {tab === "fans" ? (
        error ? <Empty>{error}</Empty>
          : !board ? <Empty>Loading…</Empty>
          : board.hidden ? <Empty>{fn} keeps their Top fans list private. Fan badges still show next to names in {fn}&apos;s space.</Empty>
          : !rows.length ? <Empty>No fans on the list yet. Subscribing, gifts, comments, reactions and shares all count.</Empty>
          : (
            <ol>
              {rows.map((r) => (
                <li key={r.uid}>
                  <Link href={clockitProfileHref(r.username)} className="flex items-center gap-3 border-b border-[#1d1719] px-4 py-2.5 hover:bg-white/5">
                    <span className="w-7 text-center font-ui text-sm font-extrabold">{r.place <= 3 ? ["🥇", "🥈", "🥉"][r.place - 1] : r.place}</span>
                    <Avatar src={r.avatar} alt={r.displayName} size={36} />
                    <span className="min-w-0 flex-1">
                      <b className="block truncate font-ui text-sm">{r.displayName}</b>
                      <span className="mt-0.5 flex flex-wrap gap-1">{r.place > 3 && <RankChip rank={r.badge} />}{r.tier && <TierChip tier={r.tier} />}</span>
                    </span>
                    <span className="font-ui text-sm font-extrabold text-[#e8859f]">{r.points.toLocaleString("en-NG")} pts</span>
                  </Link>
                </li>
              ))}
            </ol>
          )
      ) : gErr ? <Empty>{gErr}</Empty> : !gifters ? <Empty>Loading…</Empty> : !gifters.length ? <Empty>No gifts to {fn} yet this week. The week starts again on Monday.</Empty> : (
        <ol>
          {gifters.map((r) => (
            <li key={r.uid}>
              <Link href={clockitProfileHref(r.username)} className="flex items-center gap-3 border-b border-[#1d1719] px-4 py-2.5 hover:bg-white/5">
                <span className="w-7 text-center font-ui text-sm font-extrabold">{r.place}</span>
                <Avatar src={r.avatar} alt={r.displayName} size={36} />
                <b className="min-w-0 flex-1 truncate font-ui text-sm">{r.displayName}</b>
                <span className="font-ui text-sm font-bold text-[#e8859f]">🎁 {r.count.toLocaleString("en-NG")}</span>
              </Link>
            </li>
          ))}
        </ol>
      )}
      {tab === "fans" && board && !board.hidden && (
        <div className={`${card} m-3 p-3.5`}>
          {me ? (
            <>
              <p className="flex flex-wrap items-center gap-2 font-ui text-sm">
                <b>You · {me.place ? `#${me.place}` : "not on the list yet"}</b>
                {me.place && rankBadge(me.place, fn) && <RankChip rank={rankBadge(me.place, fn)!} />}
                <span className="ml-auto font-extrabold text-[#e8859f]">{me.points.toLocaleString("en-NG")} pts</span>
              </p>
              {me.next && <p className="mt-1 text-xs text-white/65">{me.next.needed.toLocaleString("en-NG")} more point{me.next.needed === 1 ? "" : "s"} to reach {me.next.place === 1 ? "#1" : `the top ${me.next.place}`}.</p>}
            </>
          ) : user ? <p className="font-ui text-sm font-bold">This is your own fans board.</p>
            : <p className="text-sm text-white/75"><Link href={`/login?next=${encodeURIComponent(clockitProfileHref(username, { view: "fans" }))}`} className="font-bold text-white underline">Sign in</Link> to see your place.</p>}
          <p className="mt-2 text-xs leading-relaxed text-white/65">{FAN_POINTS_WORDS} <Link href="/help/fan-levels" className="text-[#e8859f] underline">How fan levels work</Link></p>
          {me && (onGift || subscribe) && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {onGift && <button type="button" onClick={onGift} className="rounded-full bg-[#A6093D] px-4 py-2 font-ui text-xs font-bold text-white hover:bg-[#c00b48]">🎁 Send a gift</button>}
              {subscribe}
            </div>
          )}
          <p className="mt-3 text-xs"><Link href={`/u/${username}/fans`} className="text-white/75 underline underline-offset-2 hover:text-white">The full board, to #99, and your live entrance ›</Link></p>
        </div>
      )}
    </section>
  );
}

// ── Gifts the creator has been sent ─────────────────────────────────────────────────────────────────────────────────────────────────
export function GiftIcon({ k, size = 28 }: { k: { animId?: string; key?: string }; size?: number }) {
  const id = k.animId ?? k.key;
  return isGiftMotif(id) ? <GiftArt id={id} size={size} motion="still" /> : <span aria-hidden style={{ fontSize: size * 0.7 }}>🎁</span>;
}
export function GiftKindsRow({ kinds, max = 8, size = 30 }: { kinds: GiftKind[]; max?: number; size?: number }) {
  return (
    <ul className="grid grid-cols-4 gap-1.5">
      {kinds.slice(0, max).map((k) => (
        <li key={k.key} className="flex flex-col items-center rounded-lg bg-[#241c1f] px-1 py-1.5 text-center" title={k.name}>
          <GiftIcon k={k} size={size} />
          <span className="mt-0.5 font-ui text-[11px] font-bold text-white/85">×{short(k.count)}</span>
        </li>
      ))}
    </ul>
  );
}
const WHERE: Record<string, string> = { clockit: "on a ClockIt", live: "in a live", profile: "on their profile", other: "" };

export function GiftsList({ username, displayName, user, onBack, onGift }: { username: string; displayName: string; user: User | null | undefined; onBack: () => void; onGift?: () => void }) {
  const [g, setG] = useState<ClockitGifts | null>(null);
  const [err, setErr] = useState("");
  const fn = firstName(displayName);
  useEffect(() => {
    if (user === undefined) return;
    mediaApi<ClockitGifts>(`/api/clockit/profile/gifts?u=${encodeURIComponent(username)}`).then(setG).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load the gifts."));
  }, [user, username]);
  return (
    <section aria-label={`Gifts ${fn}'s been sent`} data-clockit-gifts>
      <GiftArtStyles />
      <ListHead title={`Gifts ${fn}'s been sent`} onBack={onBack} />
      {err ? <Empty>{err}</Empty> : !g ? <Empty>Loading…</Empty> : (
        <>
          <div className={`${card} mx-3 mt-1 p-3`}>
            <p className="font-ui text-xs font-bold text-white/70">All time · <span className="text-white">{g.total.toLocaleString("en-NG")} gift{g.total === 1 ? "" : "s"}</span></p>
            {g.kinds.length ? <div className="mt-2"><GiftKindsRow kinds={g.kinds} max={16} size={34} /></div> : <p className="mt-2 text-sm text-white/60">No gifts yet. Be the first.</p>}
          </div>
          {g.topClockits.length > 0 && (
            <div className="mt-4 px-3">
              <h3 className="font-ui text-[13px] font-extrabold">Most gifted ClockIts</h3>
              <ul className="mt-2 space-y-2">
                {g.topClockits.map((c) => (
                  <li key={c.id}>
                    <Link href={clockitHref({ username, start: c.id })} className={`${card} flex items-center gap-3 p-2 hover:bg-[#241c1f]`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {c.cover ? <img src={c.cover} alt="" className="h-14 w-11 shrink-0 rounded-md object-cover" /> : <span className="h-14 w-11 shrink-0 rounded-md bg-[#2b2226]" />}
                      <span className="min-w-0 flex-1">
                        <b className="block truncate font-ui text-sm">{c.caption || "A ClockIt"}</b>
                        <span className="mt-1 flex flex-wrap items-center gap-2 font-ui text-xs text-white/75">
                          {c.kinds.slice(0, 4).map((k) => <span key={k.key} className="inline-flex items-center gap-0.5"><GiftIcon k={{ key: k.key }} size={18} />{k.count}</span>)}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-4 px-3">
            <h3 className="font-ui text-[13px] font-extrabold">Recent</h3>
            {!g.recent.length ? <p className="py-4 text-sm text-white/60">No gifts yet.</p> : (
              <ul className="mt-1">
                {g.recent.map((r, i) => (
                  <li key={i} className="flex items-center gap-3 border-b border-[#1d1719] py-2.5">
                    {r.username ? <Link href={clockitProfileHref(r.username)}><Avatar src={r.avatar ?? ""} alt={r.name} size={34} /></Link> : <span className="grid h-[34px] w-[34px] place-items-center rounded-full bg-[#2a2225] text-sm" aria-hidden>🎁</span>}
                    <span className="min-w-0 flex-1 text-[13px] leading-snug">
                      <b className="font-ui">{r.name}</b> sent {r.quantity > 1 ? `${r.giftName} ×${r.quantity}` : r.giftName}
                      <span className="block truncate text-xs text-white/55">{r.at ? ago(r.at) : ""}{r.caption !== undefined ? ` · on “${r.caption || "a ClockIt"}”` : WHERE[r.where] ? ` · ${WHERE[r.where]}` : ""}</span>
                    </span>
                    <GiftIcon k={{ animId: r.animId }} size={26} />
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="px-3 pt-3 text-[11px] text-white/45">Gifters who chose to give anonymously show as &ldquo;A fan&rdquo;. No money is shown here.</p>
          {onGift && <div className="p-3"><button type="button" onClick={onGift} className="w-full rounded-full bg-[#A6093D] py-2.5 font-ui text-sm font-bold text-white hover:bg-[#c00b48]">🎁 Send {fn} a gift</button></div>}
        </>
      )}
    </section>
  );
}

// ── Followers, following and friends ─────────────────────────────────────────────────────────────────────────────────────────────
type PeopleKind = "following" | "followers" | "friends";
export function PeopleList({ username, start, user, counts, onBack }: { username: string; start: PeopleKind; user: User | null | undefined; counts: { followers: number; following: number | null }; onBack: () => void }) {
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
      const p = await mediaApi<PeoplePage>(`/api/clockit/profile/people?u=${encodeURIComponent(username)}&list=${k}${after ? `&after=${encodeURIComponent(after)}` : ""}`, { signedIn: true });
      setPeople((cur) => (after ? [...cur, ...p.people] : p.people)); setNext(p.next); if (p.total !== null) setTotal(p.total); setCapped(!!p.capped); setErr("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't load that list."); }
    finally { setLoading(false); }
  }, [username]);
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
    <section aria-label={`@${username}'s follows`} data-clockit-people>
      <ListHead title={`@${username}`} onBack={onBack}>
        <Tabs tabs={[["following", label("following", "Following")], ["followers", label("followers", "Followers")], ["friends", label("friends", "Friends")]]} on={kind} set={setKind} />
      </ListHead>
      {!user ? <Empty><Link href={`/login?next=${encodeURIComponent(clockitProfileHref(username, { view: kind }))}`} className="font-bold text-white underline">Sign in</Link> to see followers and following.</Empty> : (
        <>
          {people.length > 8 && (
            <div className="px-3 pt-3"><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`🔍 Search ${kind}`} aria-label={`Search ${kind}`}
              className="w-full rounded-xl border border-[#3a2c31] bg-[#221a1d] px-3 py-2 text-sm text-white placeholder:text-white/40 outline-none focus:border-[#e8859f]" /></div>
          )}
          {err ? (
            <p className="m-3 rounded-xl bg-[#1a1416] p-4 text-sm text-white/80" role="alert">{err} {/switched off/i.test(err) && <Link href="/profile/account" className="text-[#e8859f] underline">Open privacy settings</Link>}</p>
          ) : (
            <ul>
              {shown.map((p) => (
                <li key={p.username} className="flex items-center gap-3 border-b border-[#1d1719] px-4 py-2.5">
                  <Link href={clockitProfileHref(p.username)} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar src={p.avatar} alt={p.displayName} size={40} square={p.isOrg} />
                    <span className="min-w-0">
                      <span className="flex min-w-0 items-center font-ui text-sm font-bold"><span className="truncate">{p.displayName}</span><NameBadgeIcons username={p.username} size={13} onDark /></span>
                      <span className="block truncate text-xs text-white/55">@{p.username}{!p.you && p.followsYou ? " · follows you" : ""}{p.channel ? " · channel" : ""}</span>
                    </span>
                  </Link>
                  {!p.you && !p.channel && <DarkFollow user={user} username={p.username} following={p.youFollow} followsYou={p.followsYou} />}
                </li>
              ))}
            </ul>
          )}
          {loading && <Empty>Loading…</Empty>}
          {!loading && !err && !shown.length && <Empty>{q ? "No one by that name here." : kind === "followers" ? "No followers yet." : kind === "following" ? "Not following anyone yet." : "No friends yet: friends are people who follow each other."}</Empty>}
          {!loading && !err && kind === "friends" && capped && <p className="px-4 py-3 text-xs text-white/50">Friends are found among the first 200 accounts they follow.</p>}
          {!loading && next && !err && <div className="p-3"><button type="button" onClick={() => load(kind, next)} className={`${chip} w-full py-2.5`}>Show more</button></div>}
        </>
      )}
    </section>
  );
}

