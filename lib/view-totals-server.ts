import { AggregateField, type Firestore, type Query } from "firebase-admin/firestore";
import { orIndexless } from "./cube/core-server";
import { isFresh, totalsOf, type ViewTotals } from "./view-totals";

// A member's total views, stored so a profile page doesn't add them up on every visit (lib/view-totals.ts has the rules).
//
// viewTotals/{uid} (server only): { parts, total, at, reads }. Opening any of their profiles reads this one document; when it's missing or
// old (isFresh) that visit counts again and stores it, so the first visit fills it and nothing has to be backfilled. The challenge's own
// recount (lib/challenge-server.ts recountEntry) stores what it counted here too, so the profiles and the challenge show one number.
//
// Counting uses Firestore's sum(), billed as one read per 1,000 documents matched. Those need the composite indexes in
// firestore.indexes.json (viewCount, views and count with the owner); until they're deployed the documents are read instead, and the
// result is kept for longer when there were many. NotesDrama counts published series only, so a draft's views never reach a profile.
type Sums = { parts: Parameters<typeof totalsOf>[0]; reads: number };

const viaSums = async (db: Firestore, uid: string): Promise<Sums> => {
  const sum = (q: Query, field: string) => q.aggregate({ n: AggregateField.sum(field) }).get().then((s) => Number(s.data().n) || 0);
  const posts = db.collection("mediaPosts").where("ownerUid", "==", uid);
  const [notesapp, allMedia, clockit, cube, drama] = await Promise.all([
    sum(db.collection("ownerViews").where("uid", "==", uid), "count"),
    sum(posts, "viewCount"),
    sum(posts.where("kind", "==", "video"), "viewCount"),
    sum(db.collection("cubeVideos").where("channelUid", "==", uid), "views"),
    sum(db.collection("dramaSeries").where("ownerUid", "==", uid).where("status", "==", "published"), "views"),
  ]);
  return { parts: { notesapp, clockit, media: allMedia - clockit, cube, drama }, reads: 5 };
};
const viaDocs = async (db: Firestore, uid: string): Promise<Sums> => {
  const [owner, media, cube, drama] = await Promise.all([
    db.collection("ownerViews").where("uid", "==", uid).select("count").get(),
    db.collection("mediaPosts").where("ownerUid", "==", uid).select("viewCount", "kind").get(),
    db.collection("cubeVideos").where("channelUid", "==", uid).select("views").get(),
    db.collection("dramaSeries").where("ownerUid", "==", uid).where("status", "==", "published").select("views").get(),
  ]);
  const add = (docs: FirebaseFirestore.QueryDocumentSnapshot[], field: string) => docs.reduce((n, d) => n + (Number(d.data()[field]) || 0), 0);
  const video = (d: FirebaseFirestore.QueryDocumentSnapshot) => d.data().kind === "video";
  return {
    parts: {
      notesapp: add(owner.docs, "count"), clockit: add(media.docs.filter(video), "viewCount"), media: add(media.docs.filter((d) => !video(d)), "viewCount"),
      cube: add(cube.docs, "views"), drama: add(drama.docs, "views"),
    },
    reads: owner.size + media.size + cube.size + drama.size,
  };
};

const ref = (db: Firestore, uid: string) => db.doc(`viewTotals/${uid}`);

// Counts now and stores it.
export async function countViewTotals(db: Firestore, uid: string, now = new Date()): Promise<ViewTotals> {
  const { parts, reads } = await orIndexless("total views", () => viaSums(db, uid), () => viaDocs(db, uid));
  const t = totalsOf(parts, now.toISOString());
  await ref(db, uid).set({ ...t, reads }).catch((e) => console.error("[views] storing the total", e));
  return t;
}
// The stored total as it is, for a page that must not count (the challenge dashboard).
export async function storedViewTotals(db: Firestore, uid: string): Promise<ViewTotals | null> {
  const d = (await ref(db, uid).get()).data();
  return d ? totalsOf((d.parts ?? {}) as ViewTotals["parts"], String(d.at ?? "")) : null;
}
// What a profile shows: the stored total, counted again when it's old. A count that fails shows the last one, and null when there is none:
// a profile never fails for its views.
export async function viewTotals(db: Firestore, uid: string, now = new Date()): Promise<ViewTotals | null> {
  if (!uid || uid.includes("/")) return null;
  let last: ViewTotals | null = null;
  try {
    const d = (await ref(db, uid).get()).data();
    if (d) last = totalsOf((d.parts ?? {}) as ViewTotals["parts"], String(d.at ?? ""));
    return last && isFresh(d, now) ? last : await countViewTotals(db, uid, now);
  } catch (e) {
    console.error("[views] total", e);
    return last;
  }
}
