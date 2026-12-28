import type { Firestore, QueryDocumentSnapshot } from "firebase-admin/firestore";
import { r2PublicUrl } from "./r2";
import { streamPoster, type MediaPostDoc } from "./media-rules";
import { mediaPostHref } from "./media-comments-server";
import { cubeWatchHref } from "./cube/rules";
import { topicsOf } from "./topics";
import {
  canOpen, daysIn, isMonthPeriod, lastDay, monthOf, monthsOfYear, periodLabel, periodRange, recapBellPass, sumYear, type Recap, type RecapTop,
} from "./recap";

// The numbers behind a creator's recap (lib/recap.ts), read from what #NotesApp already keeps; nothing new is counted to make it:
// - views: their daily visit rollup (ownerViews: journals, profile and site, store items, courses), ClickIt-Na views in the period
//   (mediaPosts/{id}/views at, counted on their 40 latest posts), and NotesCube: the views of the videos published in the period
//   (NotesCube keeps a video's total, not its views by day);
// - new followers and accounts followed: follows (followedAt; an unfollow deletes the follow, so only those that stand are counted);
// - reactions: the like bells they got (journals, NotesCube, NotesDrama, profile pictures) and ClickIt-Na reactions in the period;
// - published: journals (date), ClickIt-Na posts (createdAt) and NotesCube uploads (publishedAt) in the period.
// A month that's over is kept (recaps/{uid}_{yyyy-mm}) so it is read once; this month is worked out each time it's opened.

export class RecapError extends Error { constructor(public status: number, message: string) { super(message); } }

const inRange = (iso: unknown, r: { from: string; to: string }) => typeof iso === "string" && iso >= r.from && iso < r.to;
const MAX_CLOCKITS = 40;

async function safeCount(q: FirebaseFirestore.Query): Promise<number> {
  try { return (await q.count().get()).data().count; } catch { return 0; }
}
// A ranged query that may need a composite index: before the index is built, read by the first field alone and filter here.
async function ranged(primary: FirebaseFirestore.Query, fallback: FirebaseFirestore.Query, field: string, r: { from: string; to: string }): Promise<QueryDocumentSnapshot[]> {
  try {
    return (await primary.where(field, ">=", r.from).where(field, "<", r.to).get()).docs;
  } catch (e) {
    if ((e as { code?: number }).code !== 9) throw e;
    return (await fallback.limit(5000).get()).docs.filter((d) => inRange(d.data()[field], r));
  }
}

export async function computeMonth(db: Firestore, uid: string, month: string, now = new Date()): Promise<Recap> {
  const r = periodRange(month);
  const user = (await db.doc(`users/${uid}`).get()).data();
  const username = String(user?.username ?? "");

  // Views on journals, the profile and site, store items and courses: the daily rollup, one small read a day.
  const days = daysIn(month, now);
  const dayDocs = days.length ? await db.getAll(...days.map((d) => db.doc(`ownerViews/${uid}_${d.replace(/-/g, "")}`))) : [];
  let pages = 0;
  const notePages = new Map<string, number>();
  for (const d of dayDocs) {
    const v = d.data();
    if (!v) continue;
    pages += Number(v.count) || 0;
    for (const [k, c] of Object.entries((v.pages ?? {}) as Record<string, number>)) if (k.startsWith("note:")) notePages.set(k.slice(5), (notePages.get(k.slice(5)) ?? 0) + (Number(c) || 0));
  }

  const [notesSnap, postsSnap, videosSnap] = await Promise.all([
    db.collection("notes").where("authorUid", "==", uid).limit(1000).get().catch(() => null),
    db.collection("mediaPosts").where("ownerUid", "==", uid).limit(1000).get().catch(() => null),
    db.collection("cubeVideos").where("channelUid", "==", uid).limit(500).get().catch(() => null),
  ]);
  type Row = Record<string, unknown> & { id: string };
  const notes: Row[] = (notesSnap?.docs ?? []).map((d) => ({ ...d.data(), id: d.id }));
  const posts = (postsSnap?.docs ?? []).map((d) => ({ id: d.id, p: d.data() as MediaPostDoc }));
  const videos: Row[] = (videosSnap?.docs ?? []).map((d) => ({ ...d.data(), id: d.id }));

  // ClickIt-Na: views and reactions in the month, on the latest posts made before it ended.
  const recentPosts = posts.filter((x) => x.p.status === "ready" && String(x.p.createdAt) < r.to).sort((a, b) => String(b.p.createdAt).localeCompare(String(a.p.createdAt))).slice(0, MAX_CLOCKITS);
  const perPost = await Promise.all(recentPosts.map(async (x) => {
    const ref = db.collection("mediaPosts").doc(x.id);
    const [views, reacts] = await Promise.all([
      safeCount(ref.collection("views").where("at", ">=", r.from).where("at", "<", r.to)),
      safeCount(ref.collection("reactions").where("at", ">=", r.from).where("at", "<", r.to)),
    ]);
    return { x, views, reacts };
  }));
  const clockit = perPost.reduce((s, p) => s + p.views, 0);

  // NotesCube: the videos (and audio) published this month, with their views.
  const cubeMonth = videos.filter((v) => v.status === "ready" && inRange(v.publishedAt, r) && v.kind !== "live");
  const cube = cubeMonth.reduce((s, v) => s + (Number(v.views) || 0), 0);

  // Followers gained, accounts followed, like bells.
  const [followersGained, followedDocs, bells] = await Promise.all([
    username ? safeCount(db.collection("follows").where("username", "==", username).where("followedAt", ">=", r.from).where("followedAt", "<", r.to)) : Promise.resolve(0),
    ranged(db.collection("follows").where("followerUid", "==", uid), db.collection("follows").where("followerUid", "==", uid), "followedAt", r).catch(() => []),
    ranged(db.collection("notifications").where("recipientUid", "==", uid), db.collection("notifications").where("recipientUid", "==", uid), "createdAt", r).catch(() => []),
  ]);
  const likes = bells.filter((b) => b.data().type === "like").length;
  const reactions = likes + perPost.reduce((s, p) => s + p.reacts, 0);

  const publishedNotes = notes.filter((x) => x.status === "published" && inRange(x.date, r));
  const publishedPosts = posts.filter((x) => x.p.status === "ready" && inRange(x.p.createdAt, r));

  const picture = (key: string) => { try { return r2PublicUrl(key); } catch { return ""; } };
  const tops: RecapTop[] = [
    ...notes.filter((x) => notePages.has(x.id)).map((x) => ({
      kind: "journal" as const, id: x.id, title: String(x.title ?? "A journal"), views: notePages.get(x.id) ?? 0,
      image: String(x.featured_image ?? ""), href: `/journals/${String(x.slug ?? x.id)}`,
    })),
    ...perPost.filter((p) => p.views > 0).map(({ x, views }) => ({
      kind: "clockit" as const, id: x.id, title: x.p.title || x.p.caption || "A ClickIt-Na post", views,
      image: x.p.video ? streamPoster(x.p.video.streamUid) : x.p.pictures?.find((pic) => pic.marked !== false) ? picture(x.p.pictures.find((pic) => pic.marked !== false)!.key) : "",
      href: mediaPostHref({ id: x.id, p: x.p }),
    })),
    ...cubeMonth.filter((v) => Number(v.views) > 0).map((v) => ({
      kind: "cube" as const, id: v.id, title: String(v.title ?? "A NotesCube video"), views: Number(v.views) || 0, image: String(v.thumbnail ?? ""), href: cubeWatchHref(v.id),
    })),
  ].sort((a, b) => b.views - a.views).slice(0, 3);

  const topNote = notes.find((x) => tops[0]?.kind === "journal" && x.id === tops[0].id) ?? publishedNotes[0];
  const topTopic = topNote ? (topicsOf(topNote as never)[0] ?? null) : null;

  return {
    period: month, label: periodLabel(month), partial: month >= monthOf(now),
    views: { pages, clockit, cube, total: pages + clockit + cube },
    followersGained, followed: followedDocs.length, reactions,
    published: { journals: publishedNotes.length, clockit: publishedPosts.length, cube: cubeMonth.length, total: publishedNotes.length + publishedPosts.length + cubeMonth.length },
    top: tops, topTopic, bestMonth: null,
  };
}

// A month's recap: kept once the month is over, so it is worked out only once.
export async function monthRecap(db: Firestore, uid: string, month: string, now = new Date()): Promise<Recap> {
  const over = month < monthOf(now);
  const ref = db.doc(`recaps/${uid}_${month}`);
  if (over) {
    const kept = (await ref.get()).data();
    if (kept?.recap) return kept.recap as Recap;
  }
  const recap = await computeMonth(db, uid, month, now);
  if (over) await ref.set({ uid, period: month, recap, at: now.toISOString() }).catch(() => {});
  return recap;
}

export async function recapFor(db: Firestore, uid: string, period: unknown, now = new Date()): Promise<Recap> {
  if (!canOpen(period, now)) throw new RecapError(400, "Choose a month or year to look back on.");
  if (isMonthPeriod(period)) return monthRecap(db, uid, period, now);
  const months = await Promise.all(monthsOfYear(period, now).map((m) => monthRecap(db, uid, m, now)));
  return sumYear(period, months, Number(period) >= now.getUTCFullYear());
}

// Pictures for the recap video: the creator's own, from their top posts and latest journals and ClickIt-Na pictures, up to `max`.
export async function recapPictures(db: Firestore, uid: string, recap: Recap, max = 12): Promise<string[]> {
  const out = new Set<string>(recap.top.map((t) => t.image).filter(Boolean));
  const [notes, posts] = await Promise.all([
    db.collection("notes").where("authorUid", "==", uid).limit(200).get().catch(() => null),
    db.collection("mediaPosts").where("ownerUid", "==", uid).limit(200).get().catch(() => null),
  ]);
  const r = periodRange(recap.period);
  const dated: { at: string; url: string }[] = [];
  for (const d of notes?.docs ?? []) { const x = d.data(); if (x.status === "published" && x.featured_image) dated.push({ at: String(x.date ?? ""), url: String(x.featured_image) }); }
  for (const d of posts?.docs ?? []) {
    const p = d.data() as MediaPostDoc;
    if (p.status !== "ready") continue;
    if (p.video) dated.push({ at: String(p.createdAt), url: streamPoster(p.video.streamUid) });
    for (const pic of p.pictures ?? []) if (pic.marked !== false) { try { dated.push({ at: String(p.createdAt), url: r2PublicUrl(pic.key) }); } catch { /* no bucket */ } }
  }
  // The period's own first, newest first; then older ones.
  dated.sort((a, b) => Number(inRange(b.at, r)) - Number(inRange(a.at, r)) || b.at.localeCompare(a.at));
  for (const d of dated) { if (out.size >= max) break; out.add(d.url); }
  return [...out].slice(0, max);
}

// The bell when a recap is ready (lib/recap.ts recapBellPass): "Your December on #NotesApp is ready", two days before the month ends (and,
// for December, the year's too), from 9 AM Lagos, to everyone who has published anything in the month. The next days' passes reach those
// who first published after that: the last one is on the 1st, once the month is over. In batches across the reminders runs; each bell has
// a fixed id and a member can't delete a bell, so nobody gets one twice. Run from /api/cron/reminders.
export async function sendRecapBells(db: Firestore, now = new Date(), batch = 400): Promise<number> {
  const due = recapBellPass(now);
  if (!due) return 0;
  const { month, pass, over } = due;
  const runRef = db.doc(`recapRuns/${month}`);
  const run = (await runRef.get()).data() ?? {};
  if (run.done || (run.pass === pass && run.passDone)) return 0; // everyone told, or everyone so far until tomorrow's pass
  const r = periodRange(month);
  const [notes, posts, videos] = await Promise.all([
    db.collection("notes").where("date", ">=", r.from).where("date", "<", r.to).select("authorUid", "status").get().catch(() => null),
    db.collection("mediaPosts").where("createdAt", ">=", r.from).where("createdAt", "<", r.to).select("ownerUid", "status").get().catch(() => null),
    db.collection("cubeVideos").where("publishedAt", ">=", r.from).where("publishedAt", "<", r.to).select("channelUid", "status").get().catch(() => null),
  ]);
  const who = new Set<string>();
  for (const d of notes?.docs ?? []) if (d.data().status === "published" && d.data().authorUid) who.add(String(d.data().authorUid));
  for (const d of posts?.docs ?? []) if (d.data().status === "ready" && d.data().ownerUid) who.add(String(d.data().ownerUid));
  for (const d of videos?.docs ?? []) if (d.data().status === "ready" && d.data().channelUid) who.add(String(d.data().channelUid));
  const all = [...who].sort();
  const from = run.pass === pass ? String(run.cursor ?? "") : ""; // a new day starts from the top, for those who published since
  const next = all.filter((u) => u > from).slice(0, batch);
  const name = periodLabel(month).split(" ")[0];
  const year = month.endsWith("-12") ? month.slice(0, 4) : null;
  const counting = now.toISOString() >= r.to ? "" : ` It keeps counting until the end of ${lastDay(month)}.`;
  const bells = next.flatMap((uid) => {
    const base = { recipientUid: uid, type: "recap", read: false, createdAt: now.toISOString(), actorUsername: "na-notesapp", actorDisplayName: "#NotesApp", actorAvatar: "" };
    return [
      { ref: db.doc(`notifications/recap_${month}_${uid}`), bell: { ...base, message: `Your ${name} on #NotesApp is ready: views, new followers, reactions and what you published. Make a picture or video of it.${counting}`, linkHref: `/profile/recap?period=${month}` } },
      ...(year ? [{ ref: db.doc(`notifications/recap_${year}_${uid}`), bell: { ...base, message: `Your ${year} on #NotesApp is ready. See your year, and make a video of it with a #NotesApp sound.${counting}`, linkHref: `/profile/recap?period=${year}` } }] : []),
    ];
  });
  const have = bells.length ? await db.getAll(...bells.map((b) => b.ref), { fieldMask: ["type"] }) : []; // told by an earlier pass
  const told = new Set<string>();
  for (const [i, { ref, bell }] of bells.entries()) if (!have[i].exists) await ref.create(bell).then(() => { told.add(bell.recipientUid); }, () => {});
  const passDone = next.length < batch;
  await runRef.set({ pass, cursor: next.length ? next[next.length - 1] : from, passDone, done: over && passDone, at: now.toISOString() }, { merge: true });
  return told.size;
}
