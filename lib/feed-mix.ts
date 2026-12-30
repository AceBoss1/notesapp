// The mixed feed (owner, 14 Dec 2026: "feed should show every content including drama, ClockIt-Na, cube, live, journal, shops,
// courses, everything on chronological order of time as long as the user is subscribed to that category or location").
// Pure and client-safe. The server (lib/feed-mix-server.ts) turns each kind of post into a MixItem; the feed (components/JournalsPageClient.tsx)
// puts them with the journals, newest first, and keeps what the reader follows.
//
// "Subscribed" is the reader's interests (users/{uid}.interests, topic slugs from lib/topics.ts). Places are topics too: Africa,
// Nigeria, Lagos and Abuja. A post matches when one of its topics is an interest; kinds without topics get them from what they have
// (a NotesCube category, a drama genre, an event's category and city, hashtags in a caption or title). Posts from people the reader
// follows always count, as they did on For you.
import { matchTopic, MAX_NOTE_TOPICS } from "./topics";
import type { WorkPostView } from "./work-posts";

export const MIX_KINDS = ["drama", "clockit", "pictures", "cube", "live", "shop", "course", "event", "work"] as const;
export type MixKind = (typeof MIX_KINDS)[number];
export const MIX_LABEL: Record<MixKind, string> = {
  drama: "NotesDrama", clockit: "👌 ClockIt-Na", pictures: "Media", cube: "NotesCube", live: "Notes Live",
  shop: "Notes Market", course: "Notes Academy", event: "Event", work: "New job",
};
// The words on a card's button.
export const MIX_ACTION: Record<MixKind, string> = {
  drama: "Watch", clockit: "Watch", pictures: "See photos", cube: "Watch", live: "See the live", shop: "View item", course: "View course", event: "See event", work: "See post",
};

export type MixItem = {
  id: string; // `${kind}:${doc id}`, unique across kinds
  kind: MixKind;
  at: string; // ISO: when it was posted (published, created or put on sale)
  title: string;
  text: string; // a line under the title, may be ""
  cover: string; // a picture or a video's poster, may be ""
  href: string;
  meta: string; // a short fact for the card: a price, a date and place, a length, episodes
  ownerUsername: string; ownerName: string; ownerAvatar: string; ownerIsOrg?: boolean;
  topics: string[]; // lib/topics slugs, places included
  views: number;
  work?: WorkPostView; // a new-job post, drawn whole in the feed (components/work/WorkPost.tsx)
};
// One page of the mixed feed. Items are newest first, all posted at or after `until`; `next` is the `before` for the next page
// (null when there is nothing older). The journals are loaded whole by the feed, so it shows only those at or after `until` too.
export type MixPage = { items: MixItem[]; next: string | null };

export const MIX_PER_KIND = 40; // how many of each queried kind a page reads
export const MIX_PAGE_MAX = 120; // the most items one page sends

const uniq = (list: string[]) => Array.from(new Set(list.filter(Boolean)));

// Topics in the #hashtags of a caption or title ("Lagos tonight #afrobeats #Lagos" → music, lagos).
export function hashtagTopics(text: string): string[] {
  const tags = (text || "").match(/#[\p{L}\p{N}_-]+/gu) ?? [];
  return uniq(tags.map((t) => matchTopic(t.slice(1)) ?? "")).slice(0, MAX_NOTE_TOPICS);
}

// NotesDrama genres (lib/drama.ts DRAMA_GENRES): every series is Film and TV, some are more.
const DRAMA_TOPICS: Record<string, string[]> = {
  romance: ["relationships"], family: ["parenting"], faith: ["faith"], campus: ["education"], workplace: ["careers"],
};
export const dramaTopics = (genre: string) => uniq(["film", ...(DRAMA_TOPICS[genre] ?? [])]);

// NotesCube categories (lib/cube/types.ts CUBE_CATEGORIES), then its tags.
const CUBE_TOPICS: Record<string, string[]> = {
  Music: ["music"], Comedy: ["film"], Education: ["education"], News: ["news"], Tech: ["tech"], Business: ["business"], Faith: ["faith"],
  Sports: ["sports"], Gaming: ["gaming"], Food: ["food"], Fashion: ["fashion"], "Film & animation": ["film"], Travel: ["travel"],
  "Health & fitness": ["fitness", "health"], "Kids & family": ["parenting"], Nollywood: ["film"],
};
export const cubeTopics = (category: string, tags: string[] = []) =>
  uniq([...(CUBE_TOPICS[category] ?? []), ...tags.map((t) => matchTopic(t) ?? "")]).slice(0, MAX_NOTE_TOPICS + 1);

// Event categories (lib/event-kit.ts EVENT_CATEGORIES).
const EVENT_TOPICS: Record<string, string[]> = {
  faith: ["faith"], business: ["business", "careers"], tech: ["tech"], education: ["education"], food: ["food"], arts: ["art"],
  fitness: ["fitness"], wellness: ["health"], family: ["parenting"], music: ["music"], networking: ["careers"], community: ["community"],
};
export const eventTopics = (category: string | undefined) => (category ? EVENT_TOPICS[category] ?? [] : []);

// Where something is, as the place topics: a Lagos event is in Lagos, Nigeria and Africa. `region` is lib/event-kit.ts placeKey's.
export function placeTopics(p: { region?: string; city?: string; state?: string }): string[] {
  const city = `${p.city ?? ""} ${p.state ?? ""}`.toLowerCase();
  const out: string[] = [];
  if (/\blagos\b/.test(city)) out.push("lagos");
  if (/\babuja\b|\bfct\b/.test(city)) out.push("abuja");
  if (p.region === "nigeria" || out.length) out.push("nigeria", "africa");
  if (p.region === "africa") out.push("africa");
  return uniq(out);
}

// ── The reader's feed ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export type MixReader = { interests: string[]; follows: Set<string>; self?: string | null };
// For you: posts on the reader's interests (places included) and posts from people they follow. A reader with no interests yet
// (or signed out) sees everything.
export function followsTopic(entry: { topics: string[]; ownerUsername?: string }, r: MixReader): boolean {
  if (!r.interests.length) return true;
  if (entry.ownerUsername && r.follows.has(entry.ownerUsername)) return true;
  const want = new Set(r.interests);
  return entry.topics.some((t) => want.has(t));
}

// A journal or a mixed item, ready to sort together.
export type Entry<J> = { id: string; at: number; topics: string[]; ownerUsername?: string; title: string; who: string } & (
  { kind: "journal"; journal: J } | { kind: "mix"; item: MixItem }
);
export const entryOfItem = <J>(item: MixItem): Entry<J> => ({
  id: item.id, at: Date.parse(item.at) || 0, topics: item.topics, ownerUsername: item.ownerUsername, title: item.title, who: item.ownerName, kind: "mix", item,
});
// Everything, newest first. With `until` (the oldest time the loaded pages reach), journals older than that wait for the next page,
// so the feed never jumps a journal ahead of posts that haven't loaded yet.
export function mergeNewestFirst<J>(journals: Entry<J>[], items: MixItem[], until: string | null): Entry<J>[] {
  const floor = until ? Date.parse(until) || 0 : 0;
  const seen = new Set<string>();
  return [...journals.filter((j) => j.at >= floor), ...items.map((i) => entryOfItem<J>(i))]
    .filter((e) => !seen.has(e.id) && !!seen.add(e.id))
    .sort((a, b) => b.at - a.at);
}

// ── Pages (the server) ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Each queried kind reads its newest MIX_PER_KIND posted before `before`. A kind that came back full may have older posts we didn't
// read, so the page stops at the newest of those cut-off points; anything older waits for the next page. Kinds read whole (the
// Market and the Academy, kept in memory) are cut at the same point. A page over MIX_PAGE_MAX is cut there too.
// `oldest` is the time of the oldest post the kind read (before any were left out), when it came back full.
export type MixSource = { items: MixItem[]; full: boolean; oldest?: string };
export function cutPage(sources: MixSource[], max = MIX_PAGE_MAX): MixPage {
  let until = 0;
  for (const s of sources) if (s.full && s.oldest) until = Math.max(until, Date.parse(s.oldest) || 0);
  const seen = new Set<string>();
  let items = sources.flatMap((s) => s.items)
    .filter((i) => (Date.parse(i.at) || 0) >= until && !seen.has(i.id) && !!seen.add(i.id))
    .sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0));
  if (items.length > max) {
    const edge = Date.parse(items[max - 1].at) || 0;
    items = items.filter((i) => (Date.parse(i.at) || 0) >= edge);
    until = Math.max(until, edge);
  }
  return { items, next: until > 0 ? new Date(until).toISOString() : null };
}
// The `before` a request may ask for: an ISO time, or nothing.
export const cleanBefore = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isFinite(t) && t > 0 ? new Date(t).toISOString() : null;
};
