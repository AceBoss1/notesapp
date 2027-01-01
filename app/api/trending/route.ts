import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { NA_NOTESAPP_PROFILE } from "@/lib/journals-directory";
import { toMillis } from "@/lib/dates";
import { getAllNotes } from "@/lib/firestore-notes";
import { getAllUsers } from "@/lib/users";
import { ttlCache } from "@/lib/ttl-cache";
import { viewBuckets } from "@/lib/page-view-buckets";
import { friendlyMessage } from "@/lib/api-errors";
import { topicsOf } from "@/lib/topics";
import { getAcademy } from "@/lib/courses-server";
import { ACADEMY_LIVE } from "@/lib/courses";
import { trendingEvents } from "@/lib/events-server";
import { getPlaceSettings } from "@/lib/place-boards-server";
import { nearTrending, trendRings } from "@/lib/place-boards";
import { NIGERIA, type PublicPlace } from "@/lib/member-place";

export const dynamic = "force-dynamic";

type Bucket = { kind: "note" | "profile" | "item" | "course" | "event"; id: string; count: number };

// Trending posts, publishers, store items, courses and events. Score = visits in the last N days
// (pageViews buckets). Until any windowed data exists it falls back
// to lifetime view counts, and says so via `basis`.
export async function GET(req: NextRequest) {
  const limited = await rateLimit(req, "trending", clientIp(req), 60, 60);
  if (limited) return limited;
  try {
    const days = Math.min(30, Math.max(1, Number(req.nextUrl.searchParams.get("days")) || 7));
    const limit = 10;
    const db = getAdminDb();
    const cutoff = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
    // Trending by place (Places part 4, lib/place-boards.ts): ?level=country|state|city&country=NG&state=Lagos&city=Ikeja, taken only for
    // the levels Admin has switched on; otherwise (or with no place) everyone's trending, as before.
    const placeSettings = await getPlaceSettings(db);
    const q = req.nextUrl.searchParams;
    const wide = trendRings({ level: q.get("level"), country: q.get("country"), state: q.get("state"), city: q.get("city") }, placeSettings);
    const placeLevels = { country: placeSettings.trendCountry, state: placeSettings.trendState, city: placeSettings.trendCity };

    // Notes and users come from the shared 5-minute caches, and the
    // pageViews buckets from the shared 10-minute one (lib/page-view-buckets.ts).
    const [buckets, allNotes, allUsers, academy] = await Promise.all([
      viewBuckets(days),
      getAllNotes({ publishedOnly: true }),
      getAllUsers(),
      ACADEMY_LIVE ? getAcademy() : Promise.resolve([]),
    ]);

    const noteViews = new Map<string, number>();
    const profileViews = new Map<string, number>();
    const courseViews = new Map<string, number>();
    const eventViews = new Map<string, number>();
    (buckets as Bucket[]).forEach((b) => {
      const m = b.kind === "note" ? noteViews : b.kind === "profile" ? profileViews : b.kind === "course" ? courseViews : b.kind === "event" ? eventViews : null;
      m?.set(b.id, (m.get(b.id) || 0) + (b.count || 0));
    });
    const windowTotal = [...noteViews.values(), ...profileViews.values()].reduce((a, b) => a + b, 0);
    const windowed = windowTotal > 0;

    const byName = new Map<string, { username: string; displayName: string; avatar: string }>();
    allUsers.forEach((u) => {
      if (u.suspended !== true && u.username) byName.set(u.displayName, { username: u.username, displayName: u.displayName, avatar: u.avatar });
    });
    byName.set(NA_NOTESAPP_PROFILE.displayName, {
      username: NA_NOTESAPP_PROFILE.username,
      displayName: NA_NOTESAPP_PROFILE.displayName,
      avatar: NA_NOTESAPP_PROFILE.avatar,
    });

    const notes = allNotes.map((n) => {
      const lifetime = Number(n.viewCount) || 0;
      return {
        id: n.id,
        slug: n.slug as string,
        title: n.title as string,
        author: n.author as string,
        authorUsername: (n.authorUsername as string | undefined) || byName.get(n.author)?.username,
        topics: topicsOf(n),
        featured_image: (n.featured_image as string) || "",
        date: n.date as string,
        views: windowed ? noteViews.get(n.id) || 0 : lifetime,
        lifetime,
        premium: !!n.premium,
      };
    });

    // Each author's place, as they show it, for trending by place: nobody's for teens, hidden or suspended members (only in everywhere).
    const placeByUser = new Map<string, PublicPlace | null>();
    allUsers.forEach((u) => { if (u.username) placeByUser.set(u.username, (u as { teen?: boolean }).teen === true || (u as { keepHidden?: boolean }).keepHidden === true || u.suspended === true ? null : u.place ?? null); });
    const placeOfUser = (username?: string) => (username ? placeByUser.get(username) ?? null : null);
    const near = <T extends object>(list: T[], placeOf: (t: T) => Partial<PublicPlace> | null | undefined, n: number) => (wide ? nearTrending(list, placeOf, wide, n) : list.slice(0, n));

    const posts = near([...notes]
      .filter((n) => n.views > 0)
      .sort((a, b) => b.views - a.views || b.lifetime - a.lifetime || toMillis(b.date) - toMillis(a.date)), (n) => placeOfUser(n.authorUsername), 40); // enough to narrow to one topic on the page

    const pubs = new Map<string, { username: string; displayName: string; avatar: string; views: number; posts: number }>();
    const touch = (name: string) => {
      const u = byName.get(name);
      if (!u) return null;
      if (!pubs.has(u.username)) pubs.set(u.username, { ...u, views: 0, posts: 0 });
      return pubs.get(u.username)!;
    };
    notes.forEach((n) => {
      const p = touch(n.author);
      if (p) {
        p.views += n.views;
        p.posts += 1;
      }
    });
    if (windowed) {
      profileViews.forEach((count, username) => {
        const entry = [...byName.values()].find((u) => u.username === username);
        if (entry) {
          const p = touch(entry.displayName);
          if (p) p.views += count;
        }
      });
    }
    const publishers = near([...pubs.values()]
      .filter((p) => p.views > 0)
      .sort((a, b) => b.views - a.views || b.posts - a.posts), (p) => placeOfUser(p.username), limit);

    // Store items: what buyers look at and save most (all time; store views aren't kept per day). Score = views + 5 per save.
    const statSnap = await db.collection("storeStats").orderBy("views", "desc").limit(60).get();
    const ranked = statSnap.docs
      .map((d) => ({ id: d.id, views: Number(d.data().views) || 0, favs: Number(d.data().favs) || 0, ratingSum: Number(d.data().ratingSum) || 0, ratingCount: Number(d.data().ratingCount) || 0 }))
      .map((x) => ({ ...x, score: x.views + 5 * x.favs }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 30);
    const itemDocs = ranked.length ? await db.getAll(...ranked.map((x) => db.doc(`storeItems/${x.id}`))) : [];
    const byUid = new Map(allUsers.map((u) => [u.uid, u]));
    const items = ranked
      .map((x, i) => ({ x, d: itemDocs[i]?.data() }))
      .filter(({ d }) => !!d && d.sellable === true && byUid.get(String(d.ownerUid))?.suspended !== true)
      .slice(0, wide ? 30 : limit) // by place: the wider pool, narrowed below
      .map(({ x, d }) => {
        const owner = byUid.get(String(d!.ownerUid));
        return {
          id: x.id, title: String(d!.title ?? ""), price: String(d!.price ?? ""), image: String(d!.image ?? ""), digital: d!.kind === "digital",
          seller: owner?.displayName ?? "", sellerUsername: owner?.username ?? "", sellerIsOrg: owner?.accountKind === "organisation",
          views: x.views, favs: x.favs, rating: x.ratingCount ? Math.round((x.ratingSum / x.ratingCount) * 10) / 10 : 0, reviews: x.ratingCount,
        };
      });

    // Fewer than ten have been looked at yet: fill the list with the newest items nobody has opened (shown after the ranked ones, marked as new).
    if (items.length < limit) {
      const have = new Set(items.map((i) => i.id));
      const fresh = await db.collection("storeItems").where("sellable", "==", true).limit(300).get();
      fresh.docs
        .filter((d) => !have.has(d.id) && byUid.get(String(d.data().ownerUid))?.suspended !== true)
        .sort((a, b) => String(b.data().createdAt ?? "").localeCompare(String(a.data().createdAt ?? "")))
        .slice(0, limit - items.length)
        .forEach((d) => {
          const x = d.data(), owner = byUid.get(String(x.ownerUid));
          items.push({ id: d.id, title: String(x.title ?? ""), price: String(x.price ?? ""), image: String(x.image ?? ""), digital: x.kind === "digital", seller: owner?.displayName ?? "", sellerUsername: owner?.username ?? "", sellerIsOrg: owner?.accountKind === "organisation", views: 0, favs: 0, rating: 0, reviews: 0 });
        });
    }

    const itemsHere = near(items, (it) => placeOfUser(it.sellerUsername), limit);

    // Courses (Notes Academy): visits in the same period from their day buckets; until any are counted, lifetime visits. Courses
    // nobody has opened yet follow, newest first, so the tab is never empty while there are courses.
    const courseWindowed = [...courseViews.values()].some((n) => n > 0);
    const courseRows = academy.map((c) => ({
      id: c.id, slug: c.slug, title: c.title, cover: c.cover, teacher: c.ownerName, teacherUsername: c.ownerUsername,
      lessons: c.lessonCount, enrolled: c.enrolCount, views: courseWindowed ? courseViews.get(c.id) || 0 : c.views, publishedAt: c.publishedAt,
    }));
    const coursesAll = [
      ...courseRows.filter((c) => c.views > 0).sort((a, b) => b.views - a.views || b.enrolled - a.enrolled),
      ...courseRows.filter((c) => c.views === 0).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)),
    ];
    const courses = near(coursesAll, (c) => placeOfUser(c.teacherUsername), limit);

    // Events: public, upcoming, not cancelled, from no invite-only community, by tickets sold, RSVPs and visits in the same period
    // (lib/events-server.ts trendingEvents). Always the window: events have no lifetime count to fall back to.
    const eventsAll = await trendingEvents(db, days, eventViews, new Date(), wide ? 40 : 10).catch((e) => { console.error("trending events failed:", e); return []; });
    // Events go by the venue (online events have none, so they come under everywhere); events made before countries were Nigeria's.
    const events = near(eventsAll, (e) => (e.state ? { country: e.country || NIGERIA, state: e.state, city: e.city || undefined } : null), 10);

    return NextResponse.json(
      { basis: windowed ? `last ${days} days` : "all time", posts, publishers, items: itemsHere, courses, events, placeLevels, ...(wide ? { place: wide[wide.length - 1].label } : {}) },
      { headers: { "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800" } }
    );
  } catch (err) {
    console.error("trending failed:", err);
    const { message, status } = friendlyMessage(err, "Couldn't load trending");
    return NextResponse.json({ error: message }, { status });
  }
}
