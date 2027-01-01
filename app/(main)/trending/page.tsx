"use client";

import TabsMore from "@/components/TabsMore";
import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import AdSlot from "@/components/AdSlot";
import BadgeToast from "@/components/BadgeToast";
import RankedList from "@/components/RankedList";
import TopGiftedShelf from "@/components/TopGiftedShelf";
import { NameBadgeIcons } from "@/components/PersonName";
import { hashtag } from "@/lib/topics";
import { useInterests } from "@/lib/interests-client";
import { ACADEMY_LIVE, courseHref, plural } from "@/lib/courses";
import { whenText } from "@/lib/events";
import ReplayShelf from "@/components/replays/ReplayShelf";
import ClockitShelf from "@/components/clockit/ClockitShelf";
import { useMyPlace } from "@/components/NearYouBar";
import { trendChips, DEFAULT_PLACE_SETTINGS } from "@/lib/place-boards";

// Trending (/trending): the most visited journals, store items, courses and publishers, with the same tabs as profiles (Notes ·
// Store · Courses) plus Events, Communities and Publishers. Events: public and upcoming, by tickets sold, RSVPs and visits in the period. Journals can be narrowed to a topic, the reader's interests first.
type Post = { id: string; slug: string; title: string; author: string; authorUsername?: string; views: number; date: string; topics?: string[]; featured_image?: string };
type Publisher = { username: string; displayName: string; avatar: string; views: number; posts: number };
type Item = { id: string; title: string; price: string; image: string; digital: boolean; seller: string; sellerUsername: string; sellerIsOrg: boolean; views: number; favs: number; rating?: number; reviews?: number };
type Course = { id: string; slug: string; title: string; cover: string; teacher: string; teacherUsername: string; lessons: number; enrolled: number; views: number };
type TrendingEvent = { id: string; title: string; nextStartAt: string; startsAt: string; endsAt: string; place: string; city: string; state: string; hostName: string; communityName?: string; going: number; views: number; rsvps: number; tickets: number; score: number };
// nearNote: where a list by place moves on to a wider place. placeLevels: which place chips Admin has switched on.
type Near = { nearNote?: string };
type Data = { basis: string; posts: (Post & Near)[]; publishers: (Publisher & Near)[]; items: (Item & Near)[]; courses?: (Course & Near)[]; events?: (TrendingEvent & Near)[]; placeLevels?: { country: boolean; state: boolean; city: boolean }; place?: string };
type Tab = "notes" | "clockit" | "store" | "courses" | "events" | "replays" | "communities" | "publishers";
const TABS: { id: Tab; label: string }[] = [{ id: "notes", label: "Notes" }, { id: "clockit", label: "👌 ClockIt-Na" }, { id: "store", label: "Store" }, { id: "courses", label: "Courses" }, { id: "events", label: "Events" }, { id: "replays", label: "Replays" }, { id: "communities", label: "Communities" }, { id: "publishers", label: "Publishers" }];
// An event's next start and end, for the line under its title.
const eventWhen = (e: TrendingEvent) => { const s = new Date(e.nextStartAt); return whenText(s, new Date(s.getTime() + new Date(e.endsAt).getTime() - new Date(e.startsAt).getTime())); };
type TrendingCommunity = { nearNote?: string; id: string; name: string; tagline: string; avatar: string; memberCount: number; verified: boolean; posts: number; comments: number; joined: number; score: number };

export default function TrendingPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("notes");
  const [topic, setTopic] = useState<string | null>(null);
  const [days, setDays] = useState(7);
  const { interests } = useInterests();
  const [communities, setCommunities] = useState<TrendingCommunity[] | null>(null);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("tab");
    if (TABS.some((x) => x.id === t)) setTab(t as Tab);
  }, []);
  // Trending by place (Places part 4): Everywhere first, then the member's country, state and city, each only while Admin has it on.
  const near = useMyPlace();
  const [levels, setLevels] = useState<Data["placeLevels"]>();
  const placeChips = trendChips(near.rings, { ...DEFAULT_PLACE_SETTINGS, trendCountry: !!levels?.country, trendState: !!levels?.state, trendCity: !!levels?.city });
  const [placeAt, setPlaceAt] = useState(-1); // -1: Everywhere
  const ring = placeChips[placeAt];
  const placeQuery = ring ? `&level=${ring.level}&country=${ring.country}${ring.state ? `&state=${encodeURIComponent(ring.state)}` : ""}${ring.city ? `&city=${encodeURIComponent(ring.city)}` : ""}` : "";
  useEffect(() => {
    setData(null);
    fetch(`/api/trending?days=${days}${placeQuery}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("Couldn't load trending"))))
      .then((d: Data) => { setData(d); setLevels(d.placeLevels); })
      .catch((e) => setError(e.message));
  }, [days, placeQuery]);
  useEffect(() => {
    if (tab !== "communities") return;
    setCommunities(null);
    fetch(`/api/community?trending=${days}${placeQuery}`).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setCommunities(d.communities ?? [])).catch(() => setCommunities([]));
  }, [tab, days, placeQuery]);

  // Topic chips: the reader's interests that have trending journals (★), then the other topics there, most common first.
  const chips = useMemo(() => {
    const c = new Map<string, number>();
    (data?.posts ?? []).forEach((p) => (p.topics ?? []).forEach((t) => c.set(t, (c.get(t) ?? 0) + 1)));
    const mine = (interests ?? []).filter((t) => c.has(t));
    const rest = Array.from(c.entries()).filter(([t]) => !mine.includes(t)).sort((a, b) => b[1] - a[1]).map(([t]) => t).slice(0, 8);
    return { mine, rest };
  }, [data, interests]);
  const posts = (data?.posts ?? []).filter((p) => !topic || (p.topics ?? []).includes(topic)).slice(0, topic ? 40 : 10);
  const chip = (on: boolean) => `flex-shrink-0 rounded-full px-4 py-2 text-[15px] sm:px-4 sm:py-1.5 sm:text-xs ${on ? "bg-ink text-paper" : "bg-card text-ink hover:ring-1 hover:ring-rule"}`;
  const placeChip = (on: boolean) => `flex-shrink-0 rounded-full border px-4 py-2 font-ui text-[15px] font-semibold sm:py-1.5 sm:text-xs ${on ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink hover:border-crimson"}`;
  const pill = (on: boolean) => `flex-shrink-0 rounded-full px-6 py-3 font-ui text-base sm:px-5 sm:py-2 sm:text-sm ${on ? "bg-crimson-deep font-semibold text-paper" : "bg-card text-ink hover:ring-1 hover:ring-rule"}`;

  return (
    <>
      {/* Moda redesign: the hero with the period, then pill tabs, topic chips and the numbered list. */}
      <section className="bg-gradient-to-br from-crimson-deep via-crimson to-crimson-bright text-paper">
        <div className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-14">
          <p className="font-mono text-xs uppercase tracking-eyebrow text-paper/80">Trending</p>
          <h1 className="mt-3 font-display text-[2.6rem] leading-[1.1] sm:text-5xl">Most visited on #NotesApp</h1>
          <p className="mt-4 max-w-2xl text-[17px] text-paper/90 sm:text-base">{days === 1 ? "Today" : "This week"}, across journals, stores, courses, events and communities. Refreshed every few minutes.</p>
          <label className="relative mt-6 inline-flex">
            <span className="sr-only">Period</span>
            <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="appearance-none rounded-full bg-card py-3 pl-16 pr-20 font-ui text-base font-semibold text-ink outline-none sm:py-2.5 sm:pl-10 sm:pr-12 sm:text-sm">
              <option value={1}>Today</option>
              <option value={7}>Last 7 days</option>
              <option value={30}>Last 30 days</option>
            </select>
            <span aria-hidden className="pointer-events-none absolute right-8 top-1/2 -translate-y-1/2 text-xs text-ink sm:right-5">▾</span>
          </label>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
        {/* Creators who reached today's gift target stay pinned here until midnight in Lagos (lib/gifts-server.ts). */}
        <TopGiftedShelf className="mb-6" />
        <TabsMore label="Trending" mobile={2} tabs={TABS} active={tab} onSelect={(id) => setTab(id as Tab)} tabClass={pill} className="pb-1" />
        <div className="mt-4"><AdSlot placement="trending" /></div>
        {error && <p className="mt-8 text-sm text-crimson">{error}</p>}
        {placeChips.length > 0 && ["notes", "clockit", "store", "courses", "events", "replays", "communities", "publishers"].includes(tab) && (
          <div className="-mx-4 mb-4 mt-4 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Where">
            <button type="button" onClick={() => setPlaceAt(-1)} aria-pressed={placeAt < 0} className={placeChip(placeAt < 0)}>🌍 Everywhere</button>
            {placeChips.map((r, i) => <button key={r.level} type="button" onClick={() => setPlaceAt(i)} aria-pressed={placeAt === i} className={placeChip(placeAt === i)}>{r.level === "country" ? "" : "📍 "}{r.label}</button>)}
          </div>
        )}
        {!data && !error && <p className="mt-8 text-sm text-slate">Loading…</p>}

        {data && tab === "notes" && (
          <>
            {(chips.mine.length > 0 || chips.rest.length > 0) && (
              <div className="-mx-4 mb-6 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:flex-wrap sm:px-0">
                <button onClick={() => setTopic(null)} className={chip(!topic)}>All topics</button>
                {chips.mine.map((t) => <button key={t} onClick={() => setTopic(t)} className={chip(topic === t)}>★ {hashtag(t)}</button>)}
                {chips.rest.map((t) => <button key={t} onClick={() => setTopic(t)} className={chip(topic === t)}>{hashtag(t)}</button>)}
              </div>
            )}
            {posts.length === 0 ? <p className="py-6 text-sm text-slate">No visits recorded yet{topic ? ` on ${hashtag(topic)}` : ""}.</p> : (
              <RankedList rows={posts.map((p) => ({ key: p.id, href: `/journals/${p.slug}`, title: p.title, sub: <>{p.author}{p.topics?.[0] ? ` · ${hashtag(p.topics[0])}` : ""}</>, count: p.views, image: p.featured_image || undefined, note: topic ? undefined : p.nearNote }))} />
            )}
          </>
        )}

        {data && tab === "store" && (
          <>
            <p className="mb-3 text-xs text-slate">Ranked by what buyers look at and save (a save counts five looks). Items nobody has opened yet follow, newest first. <Link href="/shop" className="font-semibold text-crimson">Browse Notes Market</Link></p>
            {(data.items ?? []).length === 0 ? <p className="py-6 text-sm text-slate">No store items have been looked at yet.</p> : (
              <RankedList rows={data.items.map((it) => ({ key: it.id, href: `/shop/${it.id}`, title: it.title, image: it.image, count: it.views, sub: <>{it.seller}{it.digital ? " · digital" : ""} · {it.price}{it.favs ? ` · ♥ ${it.favs.toLocaleString("en-GB")}` : ""}{it.reviews ? ` · ★ ${it.rating}` : ""}</>, note: it.nearNote }))} />
            )}
          </>
        )}

        {data && tab === "courses" && ACADEMY_LIVE && (
          <>
            <p className="mb-3 text-xs text-slate">Courses on Notes Academy, ranked by visits. Courses nobody has opened yet follow, newest first. <Link href="/academy" className="font-semibold text-crimson">Browse Notes Academy</Link></p>
            {(data.courses ?? []).length === 0 ? <p className="py-6 text-sm text-slate">No courses have been published yet. <Link href="/academy/teach" className="font-semibold text-crimson">Teach the first one</Link>.</p> : (
              <RankedList rows={(data.courses ?? []).map((c) => ({ key: c.id, href: courseHref(c.slug), title: c.title, image: c.cover || undefined, count: c.views, sub: <>{c.teacher} · {plural(c.lessons, "lesson")} · {plural(c.enrolled, "enrolled", "enrolled")}</>, note: c.nearNote }))} />
            )}
          </>
        )}

        {data && tab === "courses" && !ACADEMY_LIVE && (
          <div className="card p-6 text-sm text-slate">
            <p className="font-display text-xl text-ink">Courses are coming</p>
            <p className="mt-1">The most followed courses will show here once <Link href="/academy" className="font-semibold text-crimson">Notes Academy</Link> opens.</p>
          </div>
        )}

        {data && tab === "events" && (
          <>
            <p className="mb-3 text-xs text-slate">Public events that haven&apos;t happened yet, ranked by interest in this period: a ticket sold counts most, then a Going or Interested, then a visit. Members-only events aren&apos;t listed. <Link href="/events" className="font-semibold text-crimson">All upcoming events</Link></p>
            {(data.events ?? []).length === 0 ? <p className="py-6 text-sm text-slate">No upcoming public events yet. <Link href="/events" className="font-semibold text-crimson">Add one</Link>.</p> : (
              <RankedList rows={(data.events ?? []).map((e) => ({ key: e.id, href: `/events/${e.id}`, title: e.title, count: e.views + e.rsvps + e.tickets, unit: "activity", sub: <>{eventWhen(e)}{e.city ? ` · ${e.city}` : ""} · {e.communityName || e.hostName}{e.going ? ` · ${e.going} going` : ""}{e.tickets ? ` · ${plural(e.tickets, "ticket")} sold` : ""}</>, note: e.nearNote }))} />
            )}
          </>
        )}

        {/* 👌 ClockIt-Na (Adams, 11 Dec 2026): the trending short videos in this period; a tile opens the full-screen feed. */}
        {tab === "clockit" && <ClockitShelf days={days} place={placeQuery} />}
        {tab === "replays" && (
          <>
            <p className="mb-3 text-xs text-slate">Replays of recorded lives, ranked by how often they were watched in this period. Replays kept inside a community aren&apos;t listed. <Link href="/explore?tab=replays" className="font-semibold text-crimson">Newest replays</Link></p>
            <ReplayShelf sort="trending" days={days} place={placeQuery} />
          </>
        )}

        {tab === "communities" && (
          <>
            <p className="mb-3 text-xs text-slate">Communities anyone can find, ranked by what happened in them: new members count most, then posts, then comments. Invite-only communities aren&apos;t listed. <Link href="/explore?tab=communities" className="font-semibold text-crimson">All communities</Link></p>
            {communities === null ? <p className="py-6 text-sm text-slate">Loading…</p> : communities.length === 0 ? <p className="py-6 text-sm text-slate">No community activity in this period yet. <Link href="/community" className="font-semibold text-crimson">Start a community</Link>.</p> : (
              <RankedList rows={communities.map((c) => ({ key: c.id, href: `/c/${c.id}`, note: c.nearNote, title: `${c.name}${c.verified ? " ✔" : ""}`, image: c.avatar || undefined, count: c.joined + c.posts + c.comments, unit: "activity", sub: <>{plural(c.memberCount, "member")}{c.joined ? ` · ${c.joined} joined` : ""}{c.posts ? ` · ${plural(c.posts, "post")}` : ""}{c.comments ? ` · ${plural(c.comments, "comment")}` : ""}</> }))} />
            )}
          </>
        )}

        {data && tab === "publishers" && (
          <ol className="divide-y divide-rule overflow-hidden rounded-2xl border border-rule bg-card">
            {data.publishers.length === 0 && <li className="px-4 py-6 text-sm text-slate">No visits recorded yet.</li>}
            {data.publishers.map((p, i) => (
              <li key={p.username}>
                {p.nearNote && <p className="mx-4 mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-ink">{p.nearNote} ↓</p>}
                <Link href={`/u/${p.username}`} className="flex items-center gap-4 px-4 py-3 hover:bg-paper">
                  <span className="w-7 text-center font-display text-2xl text-crimson-bright">{i + 1}</span>
                  <Avatar src={p.avatar} alt={p.displayName} size={44} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center font-ui text-sm font-bold text-ink"><span className="truncate">{p.displayName}</span><NameBadgeIcons username={p.username} size={14} /></span>
                    <span className="block font-mono text-xs text-slate">@{p.username} · {p.posts} posts</span>
                  </span>
                  <span className="font-mono text-xs text-slate">{p.views.toLocaleString("en-GB")} views</span>
                </Link>
              </li>
            ))}
          </ol>
        )}
        {data && tab !== "communities" && tab !== "events" && tab !== "replays" && tab !== "clockit" && <p className="mt-4 text-xs text-slate">Views in the {data.basis}.</p>}
        <BadgeToast />
      </section>
    </>
  );
}
