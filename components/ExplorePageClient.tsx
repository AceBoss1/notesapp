"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/components/IntentLink";
import { getAllNotes, NoteWithComputed } from "@/lib/firestore-notes";
import { getAllUsers, badgeLevel, goldKindOf, isTeamMember, UserProfile } from "@/lib/users";
import { FOUNDER_JOURNALS, MANDATORY_USERNAMES, CHANNEL_JOURNALS } from "@/lib/journals-directory";
import ChannelSpotlight from "@/components/ChannelSpotlight";
import SocialChannelSpotlight from "@/components/SocialChannelSpotlight";
import FoundersSpotlight from "@/components/FoundersSpotlight";
import PeopleNear from "@/components/explore/PeopleNear";
import JournalDirectory from "@/components/JournalDirectory";
import TopicsBrowser from "@/components/TopicsBrowser";
import TabsMore from "@/components/TabsMore";
import Shelf from "@/components/Shelf";
import AdSlot from "@/components/AdSlot";
import TopGiftedShelf from "@/components/TopGiftedShelf";
import { isTopic } from "@/lib/topics";
import { useInterests } from "@/lib/interests-client";
import MarketCard from "@/components/MarketCard";
import CourseCard, { courseCardOf } from "@/components/CourseCard";
import { useAcademy } from "@/lib/courses-client";
import { courseHref } from "@/lib/courses";
import type { MarketItem } from "@/lib/shop-directory";
import { EventCard, type Ev } from "@/components/events/Events";
import ReplayShelf from "@/components/replays/ReplayShelf";
import JobsTab from "@/components/jobs/JobsTab";
import JobFeedCard from "@/components/jobs/JobFeedCard";
import ExploreCube from "@/components/explore/ExploreCube";
import ClockitShelf from "@/components/clockit/ClockitShelf";
import { LiveNowStrip } from "@/components/lives/ProfileLive";
import { AppsStrip, DramaTab, LivesTab, SoundsTab } from "@/components/explore/ExploreNew";

// Explore (/explore, Moda redesign): what used to be the Topics, People and Channels tabs of Journals, now that Journals is the feed,
// plus Market and Academy: the most looked-at items and courses this week, searchable here, with a way into each. Events: every public,
// upcoming event (not members-only, not from an invite-only community), soonest first (GET /api/events?explore=1).
type Tab = "topics" | "people" | "channels" | "communities" | "events" | "lives" | "drama" | "sounds" | "replays" | "clockit" | "cube" | "market" | "academy" | "jobs";
type CommunityRow = { id: string; name: string; tagline: string; avatar: string; memberCount: number; verified: boolean; joinMode: string };
const TABS: { id: Tab; label: string }[] = [
  { id: "topics", label: "Topics" }, { id: "people", label: "People" }, { id: "channels", label: "Channels" }, { id: "communities", label: "Communities" }, { id: "events", label: "Events" }, { id: "lives", label: "Lives" }, { id: "drama", label: "Drama" }, { id: "sounds", label: "Sounds" }, { id: "replays", label: "Replays" }, { id: "clockit", label: "ClockIt-Na" }, { id: "cube", label: "NotesCube" }, { id: "market", label: "Market" }, { id: "academy", label: "Academy" }, { id: "jobs", label: "Jobs" },
];
const SHOW = 24;

export default function ExplorePageClient() {
  const [notes, setNotes] = useState<NoteWithComputed[] | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<Tab>("topics");
  const [focus, setFocus] = useState<"match" | "title" | "near" | undefined>(undefined);
  const [selectedTopic, setSelectedTopic] = useState<string | null>(null);
  const { interests } = useInterests();
  const [market, setMarket] = useState<MarketItem[] | null>(null);
  const courses = useAcademy(undefined, tab === "academy");
  // Communities: every one that isn't invite-only (lib/community.ts isDiscoverable), most members first.
  const [communities, setCommunities] = useState<CommunityRow[] | null>(null);
  useEffect(() => {
    if (tab !== "communities" || communities) return;
    fetch("/api/community").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setCommunities(d.communities ?? [])).catch(() => setCommunities([]));
  }, [tab, communities]);
  const [events, setEvents] = useState<Ev[] | null>(null);
  useEffect(() => {
    if (tab !== "events" || events) return;
    fetch("/api/events?explore=1").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setEvents(d.events ?? [])).catch(() => setEvents([]));
  }, [tab, events]);
  useEffect(() => {
    if (tab !== "market" || market) return;
    fetch("/api/public/market").then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setMarket(d.items ?? [])).catch(() => setMarket([]));
  }, [tab, market]);

  useEffect(() => {
    getAllNotes({ publishedOnly: true }).then(setNotes).catch(() => setNotes([]));
    getAllUsers().then(setUsers).catch(() => setUsers([]));
    const sp = new URLSearchParams(window.location.search);
    const t0 = sp.get("tab"), topic = sp.get("topic"), q0 = sp.get("q");
    if (t0 && TABS.some((t) => t.id === t0)) setTab(t0 as Tab);
    if (topic && isTopic(topic)) { setTab("topics"); setSelectedTopic(topic); }
    if (q0) setQuery(q0.slice(0, 80));
    const f0 = sp.get("focus"); // the NotesJob card (lib/job-card.ts): which part of Explore → Jobs to open on
    if (f0 === "match" || f0 === "title" || f0 === "near") setFocus(f0);
  }, []);

  // "People": every individual journal, both founders first. "Channels": brand and organisation journals.
  const people = useMemo(() => {
    const others = users
      .filter((u) => !MANDATORY_USERNAMES.includes(u.username) && u.accountKind !== "organisation")
      .map((u) => ({ username: u.username, displayName: u.displayName, avatar: u.avatar, bio: u.bio, badge: badgeLevel(u), goldKind: goldKindOf(u), team: isTeamMember(u) }));
    return [...FOUNDER_JOURNALS, ...others];
  }, [users]);
  const channels = useMemo(() => {
    const orgs = users
      .filter((u) => u.accountKind === "organisation" && u.suspended !== true)
      .map((u) => ({ username: u.username, displayName: u.displayName, avatar: u.avatar, bio: u.bio, badge: badgeLevel(u), goldKind: goldKindOf(u), organisation: true, unverified: u.org?.rcStatus !== "verified" }));
    return [...CHANNEL_JOURNALS, ...orgs];
  }, [users]);
  const q = query.trim().toLowerCase();
  const items = useMemo(() => (market ?? [])
    .filter((i) => !q || i.title.toLowerCase().includes(q) || i.sellerName.toLowerCase().includes(q) || i.sellerUsername.includes(q) || i.category.toLowerCase().includes(q))
    .sort((a, b) => b.viewsWeek - a.viewsWeek).slice(0, SHOW), [market, q]);
  const courseList = useMemo(() => (courses ?? [])
    .filter((c) => !q || c.title.toLowerCase().includes(q) || c.ownerName.toLowerCase().includes(q) || c.topics.some((t) => t.includes(q)))
    .sort((a, b) => b.viewsWeek - a.viewsWeek || b.enrolCount - a.enrolCount).slice(0, SHOW), [courses, q]);
  const eventList = useMemo(() => (events ?? []).filter((e) => !q || [e.title, e.city, e.state, e.place, e.hostName, e.communityName ?? ""].some((x) => x.toLowerCase().includes(q))), [events, q]);
  const communityList = useMemo(() => (communities ?? []).filter((c) => !q || c.name.toLowerCase().includes(q) || c.tagline.toLowerCase().includes(q)), [communities, q]);
  const match = <P extends { displayName: string; username: string }>(list: P[]) => (q ? list.filter((p) => p.displayName.toLowerCase().includes(q) || p.username.toLowerCase().includes(q)) : list);

  return (
    <div className="px-4 py-6 lg:px-0">
      <h1 className="font-display text-4xl text-ink">Explore</h1>
      <LiveNowStrip className="mt-4" />
      <p className="mt-1 text-sm text-slate">Topics, people, channels, communities, events, lives, drama, sounds, things to buy, courses and jobs on #NotesApp.</p>
      <AppsStrip className="mt-5" />
      <TopGiftedShelf className="mt-5" />
      <label className="relative mt-4 block max-w-md">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate"><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></svg>
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={tab === "jobs" ? "Find jobs, organisations and cities" : tab === "market" ? "Find products and stores" : tab === "academy" ? "Find courses and teachers" : tab === "communities" ? "Find communities" : tab === "events" ? "Find events, cities and hosts" : tab === "lives" ? "Find lives and hosts" : tab === "drama" ? "Find series, genres and creators" : tab === "sounds" ? "Find songs and artists" : tab === "clockit" ? "Find trending ClockIt-Na videos and creators" : tab === "cube" ? "Find NotesCube videos and channels" : "Find people and channels"} aria-label="Search Explore"
        className="w-full rounded-full border border-rule bg-card py-2.5 pl-11 pr-5 text-sm outline-none focus:border-crimson" />
      </label>
      <TabsMore className="mt-5" label="Explore" browse="Browse" tabs={TABS.map((t) => ({ id: t.id, label: t.label }))} active={tab} onSelect={(id) => setTab(id as typeof tab)} />
      <div className="mt-5 empty:hidden"><AdSlot key={tab} placement="explore" offset={TABS.findIndex((t) => t.id === tab)} className="!my-0" /></div>
      {tab !== "jobs" && !query && <JobFeedCard className="mt-5 max-w-xl overflow-hidden rounded-2xl border border-rule" />}
      <div className="mt-6">
        {tab === "jobs" ? <JobsTab query={query} focus={focus} /> : tab === "clockit" ? <ClockitShelf query={query} /> : tab === "cube" ? <ExploreCube query={query} /> : notes === null ? <p className="py-16 text-center text-sm text-slate">Loading…</p> : (
          <>
            {tab === "topics" && (
              <Shelf title="Topics" why={<>Browse by topic. <Link href="/interests" className="text-crimson underline underline-offset-2">Choose your interests</Link> to see your topics first.</>}>
                <TopicsBrowser notes={notes} interests={interests ?? []} selectedTopic={selectedTopic} onSelectTopic={setSelectedTopic} />
              </Shelf>
            )}
            {tab === "people" && (
              <>
                {!q && <PeopleNear className="mb-8" />}
                {!q && <FoundersSpotlight allNotes={notes} />}
                <div className="mt-8"><Shelf title="People" why="Individual journals: a person's own writing."><JournalDirectory entries={match(people)} allNotes={notes} emptyMessage="No people match that search." /></Shelf></div>
              </>
            )}
            {tab === "market" && (
              <Shelf title="Notes Market" why={<>Most looked at this week, from every #NotesApp store. <Link href="/shop" className="font-semibold text-crimson">Open Notes Market →</Link></>}>
                {market === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : items.length
                  ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">{items.map((i) => <MarketCard key={i.id} item={i} />)}</div>
                  : <p className="py-10 text-center text-sm text-slate">{q ? "Nothing matches that search." : "No items yet."}</p>}
              </Shelf>
            )}
            {tab === "communities" && (
              <Shelf title="Communities" why={<>Churches, schools, clubs and businesses on #NotesApp that anyone can find. <Link href="/trending?tab=communities" className="font-semibold text-crimson">Trending communities →</Link></>}>
                {communities === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : communityList.length ? (
                  <ul className="grid gap-3 sm:grid-cols-2">
                    {communityList.slice(0, SHOW).map((c) => (
                      <li key={c.id}><Link href={`/c/${c.id}`} className="card flex items-center gap-3 p-4 hover:border-crimson">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={c.avatar || "/images/headshots/default-avatar.png"} alt="" className="h-12 w-12 rounded-xl object-cover" />
                        <span className="min-w-0 flex-1"><span className="block truncate font-ui text-sm font-bold text-ink">{c.name}{c.verified ? " ✔" : ""}</span><span className="block truncate text-xs text-slate">{c.tagline}</span><span className="text-xs text-slate">{c.memberCount.toLocaleString("en-NG")} {c.memberCount === 1 ? "member" : "members"} · {c.joinMode === "open" ? "anyone can join" : "ask to join"}</span></span>
                      </Link></li>
                    ))}
                  </ul>
                ) : <p className="py-10 text-center text-sm text-slate">{q ? "No communities match that search." : <>No communities yet. <Link href="/community" className="font-semibold text-crimson">Start one</Link>.</>}</p>}
              </Shelf>
            )}
            {tab === "events" && (
              <Shelf title="Events" why={<>Services, meetings, launches and classes anyone can attend, soonest first, with paid tickets where the host sells them. <Link href="/trending?tab=events" className="font-semibold text-crimson">Trending events →</Link></>}>
                {events === null ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : eventList.length
                  ? <ul className="grid gap-3 sm:grid-cols-2">{eventList.slice(0, SHOW).map((e) => <EventCard key={e.id} e={e} />)}</ul>
                  : <p className="py-10 text-center text-sm text-slate">{q ? "No events match that search." : <>No upcoming events yet. <Link href="/events" className="font-semibold text-crimson">Add one</Link>.</>}</p>}
              </Shelf>
            )}
            {tab === "lives" && <LivesTab q={q} />}
            {tab === "drama" && <DramaTab q={q} />}
            {tab === "sounds" && <SoundsTab q={q} />}
            {tab === "replays" && (
              <Shelf title="Replays" why={<>Recorded lives their hosts chose to publish, newest first. <Link href="/trending?tab=replays" className="font-semibold text-crimson">Trending replays →</Link></>}>
                <ReplayShelf sort="new" q={query} />
              </Shelf>
            )}
            {tab === "academy" && (
              <Shelf title="Notes Academy" why={<>Free and paid courses from people who&apos;ve done it, with a certificate anyone can check. <Link href="/academy" className="font-semibold text-crimson">Open Notes Academy →</Link></>}>
                {courses === undefined ? <p className="py-10 text-center text-sm text-slate">Loading…</p> : courseList.length
                  ? <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">{courseList.map((c) => <CourseCard key={c.id} c={courseCardOf(c)} href={courseHref(c.slug)} />)}</div>
                  : <p className="py-10 text-center text-sm text-slate">{q ? "No courses match that search." : "No courses yet."}</p>}
              </Shelf>
            )}
            {tab === "channels" && (
              <>
                {!q && <div className="grid gap-6"><ChannelSpotlight /><SocialChannelSpotlight allNotes={notes} /></div>}
                <div className="mt-8"><Shelf title="Channels" why="Brand, company and organisation journals: the official #NotesApp channels and every organisation account."><JournalDirectory entries={match(channels)} allNotes={notes} emptyMessage="More channels are joining soon." /></Shelf></div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
