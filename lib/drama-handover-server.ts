import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { DramaError, memberName } from "./drama-server";
import { isKidUid } from "./kids";
import { withdrawnStory, WITHDRAWN_MESSAGE } from "./drama-withdrawn";

// Handing a NotesDrama series over to another writer (Adams, 15 Dec 2026: "Build way to hand over"). The creator names a member by
// @username; that member gets a bell and accepts or declines from their studio. Nothing moves until they accept. On accepting, the
// series and all its later seasons become theirs: the studio, the author card, the analytics, and every unlock paid from then on go to
// them (earnings follow the series' owner at the moment of each unlock). What was already earned stays with the writer who earned it.
// Each series keeps a short record of who handed it over and when (`handedOver`). docs/NOTES_DRAMA.md "Handing a series over".

const COL = "dramaSeries";
const OFFERS = "dramaHandovers"; // one open offer per series, keyed by the series id
export const HANDOVER_DAYS = 14;

export type DramaHandover = {
  seriesId: string; title: string; seasons: number;
  fromUid: string; fromName: string; fromUsername: string;
  toUid: string; toName: string; toUsername: string;
  createdAt: string; expiresAt: string;
};

const handle = (v: unknown) => String(v ?? "").trim().replace(/^@/, "").toLowerCase();
const readOffer = (d: Record<string, unknown> | undefined): DramaHandover | null =>
  d && typeof d.seriesId === "string" && typeof d.toUid === "string" && typeof d.fromUid === "string" ? (d as unknown as DramaHandover) : null;
const live = (o: DramaHandover | null, now: Date): o is DramaHandover => !!o && o.expiresAt > now.toISOString();

async function bell(db: Firestore, uid: string, message: string, linkHref: string, now: Date) {
  await db.collection("notifications").add({ recipientUid: uid, type: "drama_handover", message: message.slice(0, 280), read: false, createdAt: now.toISOString(), linkHref });
}

// The creator offers Season 1 of their series (its later seasons go with it) to a member by @username.
export async function offerHandover(db: Firestore, fromUid: string, id: string, rawTo: unknown, now = new Date()): Promise<DramaHandover> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That series wasn't found.");
  const s = (await db.collection(COL).doc(id).get()).data();
  if (!s || s.ownerUid !== fromUid) throw new DramaError(404, "That series wasn't found.");
  if (withdrawnStory(s.title)) throw new DramaError(403, WITHDRAWN_MESSAGE);
  if (s.seasonOf) throw new DramaError(400, "Hand over Season 1 of this drama: its later seasons go with it.");
  const username = handle(rawTo);
  if (!/^[a-z0-9._-]{2,40}$/.test(username)) throw new DramaError(400, "Enter the writer's @username.");
  const toUid = (await db.doc(`usernames/${username}`).get()).data()?.uid as string | undefined;
  const to = toUid ? (await db.doc(`users/${toUid}`).get()).data() : undefined;
  if (!toUid || !to || to.suspended === true) throw new DramaError(404, `There's no member @${username} to hand it to.`);
  if (toUid === fromUid) throw new DramaError(400, "It's already yours.");
  // Only to an adult account: a child profile or a teen can't take over a series (it may earn money and carry grown-up stories).
  if (isKidUid(toUid) || to.kid === true || to.teen === true) throw new DramaError(400, `@${username} can't take over a series.`);
  const ref = db.collection(OFFERS).doc(id);
  const old = readOffer((await ref.get()).data());
  if (live(old, now)) throw new DramaError(409, `It's already offered to @${old.toUsername}. Cancel that first.`);
  const later = await db.collection(COL).where("seasonOf", "==", id).where("ownerUid", "==", fromUid).limit(25).get();
  const from = (await db.doc(`users/${fromUid}`).get()).data() ?? {};
  const offer: DramaHandover = {
    seriesId: id, title: String(s.title ?? "Untitled drama").slice(0, 80), seasons: 1 + later.size,
    fromUid, fromName: await memberName(db, fromUid), fromUsername: handle(from.username),
    toUid, toName: await memberName(db, toUid), toUsername: username,
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + HANDOVER_DAYS * 86400000).toISOString(),
  };
  await ref.set(offer);
  await bell(db, toUid, `${offer.fromName} wants to hand the drama "${offer.title}" over to you. Accept it in your NotesDrama studio.`, "/drama/studio", now);
  return offer;
}

// The creator takes their offer back.
export async function cancelHandover(db: Firestore, uid: string, id: string): Promise<void> {
  if (!/^[\w-]{1,64}$/.test(id)) return;
  const ref = db.collection(OFFERS).doc(id);
  const o = readOffer((await ref.get()).data());
  if (!o || o.fromUid !== uid) throw new DramaError(404, "There's no hand-over to cancel.");
  await ref.delete();
}

// The member it was offered to accepts (the series and its seasons become theirs) or declines.
export async function answerHandover(db: Firestore, uid: string, id: string, accept: unknown, now = new Date()): Promise<{ accepted: boolean; moved: string[] }> {
  if (typeof accept !== "boolean") throw new DramaError(400, "Accept or decline.");
  if (!/^[\w-]{1,64}$/.test(id)) throw new DramaError(404, "That hand-over wasn't found.");
  const ref = db.collection(OFFERS).doc(id);
  if (!accept) {
    const o = readOffer((await ref.get()).data());
    if (!o || o.toUid !== uid) throw new DramaError(404, "That hand-over wasn't found.");
    await ref.delete();
    await bell(db, o.fromUid, `${o.toName} declined to take over "${o.title}". It stays yours.`, "/drama/studio", now);
    return { accepted: false, moved: [] };
  }
  const first = readOffer((await ref.get()).data());
  if (!first || first.toUid !== uid) throw new DramaError(404, "That hand-over wasn't found.");
  const name = await memberName(db, uid);
  const me = (await db.doc(`users/${uid}`).get()).data();
  if (!me || me.suspended === true || me.kid === true || me.teen === true || isKidUid(uid)) throw new DramaError(403, "This account can't take over a series.");
  const moved = await db.runTransaction(async (t) => {
    const o = readOffer((await t.get(ref)).data());
    if (!o || o.toUid !== uid) throw new DramaError(404, "That hand-over wasn't found.");
    // A run-out or stale offer is cleared (the transaction still commits) and the reason given after it.
    if (!live(o, now)) { t.delete(ref); return { stale: new DramaError(410, "That hand-over ran out. Ask the writer to offer it again.") }; }
    const root = await t.get(db.collection(COL).doc(id));
    if (root.exists && withdrawnStory(root.data()?.title)) { t.delete(ref); return { stale: new DramaError(403, "This story can't be on NotesDrama, so nothing moved.") }; }
    if (!root.exists || root.data()?.ownerUid !== o.fromUid) { t.delete(ref); return { stale: new DramaError(409, "That series has changed hands or is gone, so nothing moved.") }; }
    const later = await t.get(db.collection(COL).where("seasonOf", "==", id).where("ownerUid", "==", o.fromUid).limit(25));
    const note = { fromUid: o.fromUid, fromName: o.fromName, toUid: uid, at: now.toISOString() };
    const all = [root.ref, ...later.docs.map((d) => d.ref)];
    for (const r of all) t.update(r, { ownerUid: uid, ownerName: name, handedOver: FieldValue.arrayUnion(note), updatedAt: now.toISOString() });
    t.delete(ref);
    return { o, ids: all.map((r) => r.id) };
  });
  if ("stale" in moved) throw moved.stale;
  await bell(db, moved.o.fromUid, `${name} accepted "${moved.o.title}". It's theirs now.`, `/drama/${id}`, now);
  return { accepted: true, moved: moved.ids };
}

// Offers made to this member and by them, still open.
export async function myHandovers(db: Firestore, uid: string, now = new Date()): Promise<{ incoming: DramaHandover[]; outgoing: DramaHandover[] }> {
  const [inc, out] = await Promise.all([
    db.collection(OFFERS).where("toUid", "==", uid).limit(20).get(),
    db.collection(OFFERS).where("fromUid", "==", uid).limit(50).get(),
  ]);
  const keep = (q: FirebaseFirestore.QuerySnapshot) => q.docs.map((d) => readOffer(d.data())).filter((o): o is DramaHandover => live(o, now)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { incoming: keep(inc), outgoing: keep(out) };
}
