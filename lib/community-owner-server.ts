import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { nameMatches } from "./confirm-name";
import type { Community } from "./community";
import { CommunityError, MAX_OWNED, activeRole, isVerified, memberOf, readCommunity, type Member } from "./community-server";
import { cancelCommunityEvents, comingCommunityEvents } from "./events-server";
import { CLEAR_MS, bellDoc, clearNow, eraseGroupChat, personOf, type DeleteFile } from "./group-owner-server";
import { endGroupCall } from "./group-calls-server";
import { isKidUid } from "./kids";
import { hostHere, type RoomDoc } from "./rooms";
import { endRoom, getRoomSettings, roomSettingsFor } from "./rooms-server";
import type { UserProfile } from "./users";

// Handing a community over, and deleting it (Adams, 27 Dec 2026). Only the owner does either.
//   Hand over: the owner offers it to a member by @username, who has 14 days to accept or decline on the community's page. Gifts to a
//   community reach its owner's bank account, so nobody gets one without saying yes. On accepting they own it: new gifts are paid to them
//   (earlier ones stay with whoever owned it then), their plan sets its member limit and Circles, and the verified tick follows their
//   account. The old owner stays on as an admin.
//   Delete: the owner types its name. A live room, or a coming event with tickets sold, stops it. The page goes first, so nobody can
//   read or post any more; then its posts, comments, likes, Circles (with their messages and files) and member list are cleared, coming
//   events are cancelled and members get a bell. Receipts for gifts and tickets, earnings and reports are kept. deletedCommunities/{id}
//   remembers one still being cleared (the cron finishes it) and keeps its address for its last owner.

export const HANDOVER_DAYS = 14;
export type CommunityOffer = { cid: string; name: string; fromUid: string; fromName: string; toUid: string; toName: string; toUsername: string; createdAt: string; expiresAt: string };
const offerRef = (db: Firestore, cid: string) => db.doc(`communityHandovers/${cid}`);
const live = (o: CommunityOffer | undefined, now: Date): o is CommunityOffer => !!o && o.expiresAt > now.toISOString();
const noFiles: DeleteFile = async () => {};

async function ownedBy(db: Firestore, uid: string, cid: string): Promise<Community> {
  const c = await readCommunity(db, cid);
  if (c.ownerUid !== uid) throw new CommunityError(403, "Only the community's owner can do that.");
  return c;
}
const canOwn = (uid: string, u: (Partial<UserProfile> & { kid?: boolean; teen?: boolean; suspended?: boolean }) | undefined) => !!u && u.suspended !== true && u.kid !== true && u.teen !== true && !isKidUid(uid);
const LIMIT = (who: string) => `${who} already run${who === "You" ? "" : "s"} ${MAX_OWNED} communities, which is the most one account can have.`;

export async function offerCommunity(db: Firestore, uid: string, cid: string, rawTo: unknown, now = new Date()): Promise<CommunityOffer> {
  const c = await ownedBy(db, uid, cid);
  if ((c as { closedForRules?: boolean }).closedForRules) throw new CommunityError(409, "This community is closed, so it can't be handed over.");
  const username = String(rawTo ?? "").trim().replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._-]{2,40}$/.test(username)) throw new CommunityError(400, "Enter the member's @username.");
  const toUid = (await db.doc(`usernames/${username}`).get()).data()?.uid as string | undefined;
  if (toUid === uid) throw new CommunityError(400, "It's already yours.");
  if (!toUid || !activeRole(await memberOf(db, cid, toUid))) throw new CommunityError(404, `@${username} isn't a member of ${c.name}. Invite them first.`);
  const to = (await db.doc(`users/${toUid}`).get()).data();
  if (!canOwn(toUid, to)) throw new CommunityError(400, `@${username} can't take over a community.`);
  if ((await db.collection("communities").where("ownerUid", "==", toUid).get()).size >= MAX_OWNED) throw new CommunityError(409, LIMIT(`@${username}`));
  const old = (await offerRef(db, cid).get()).data() as CommunityOffer | undefined;
  if (live(old, now) && old.fromUid === uid) throw new CommunityError(409, `It's already offered to @${old.toUsername}. Cancel that first.`);
  const by = await personOf(db, uid);
  const o: CommunityOffer = {
    cid, name: c.name, fromUid: uid, fromName: by.name, toUid, toName: String(to!.displayName || username), toUsername: username,
    createdAt: now.toISOString(), expiresAt: new Date(now.getTime() + HANDOVER_DAYS * 86_400_000).toISOString(),
  };
  await offerRef(db, cid).set(o);
  await db.collection("notifications").add(bellDoc(toUid, "community", `${by.name} wants to hand the community ${c.name} over to you. You have ${HANDOVER_DAYS} days to accept.`, `/c/${cid}`, by, o.createdAt));
  return o;
}

export async function cancelCommunityOffer(db: Firestore, uid: string, cid: string): Promise<void> {
  await ownedBy(db, uid, cid);
  await offerRef(db, cid).delete();
}

// The member it was offered to accepts (it becomes theirs) or declines.
export async function answerCommunityOffer(db: Firestore, uid: string, cid: string, accept: unknown, now = new Date()): Promise<{ accepted: boolean }> {
  if (typeof accept !== "boolean") throw new CommunityError(400, "Accept or decline.");
  await readCommunity(db, cid);
  const me = await personOf(db, uid);
  const done = await db.runTransaction(async (t) => {
    const cref = db.doc(`communities/${cid}`), mref = (u: string) => db.doc(`communityMembers/${cid}_${u}`);
    const o = (await t.get(offerRef(db, cid))).data() as CommunityOffer | undefined;
    if (!o || o.toUid !== uid) throw new CommunityError(404, "That offer has been taken back.");
    const tell = (message: string) => t.set(db.collection("notifications").doc(), bellDoc(o.fromUid, "community", message, `/c/${cid}?tab=admin`, me, now.toISOString()));
    if (!accept) { t.delete(offerRef(db, cid)); tell(`${me.name} said no to taking over ${o.name}. It's still yours.`); return { accepted: false }; }
    const [c, mine, theirs, user, owned] = await Promise.all([t.get(cref), t.get(mref(uid)), t.get(mref(o.fromUid)), t.get(db.doc(`users/${uid}`)), t.get(db.collection("communities").where("ownerUid", "==", uid))]);
    // Run out, or the community has moved on: the offer is cleared (this still commits) and the reason given after.
    if (!live(o, now)) { t.delete(offerRef(db, cid)); return { stale: new CommunityError(410, "That offer ran out. Ask the owner to offer it again.") }; }
    if (!c.exists || c.data()!.ownerUid !== o.fromUid) { t.delete(offerRef(db, cid)); return { stale: new CommunityError(409, "That community has changed hands, so nothing moved.") }; }
    if ((mine.data() as Member | undefined)?.status !== "active") throw new CommunityError(403, "Join the community first.");
    if (!canOwn(uid, user.data())) throw new CommunityError(403, "This account can't take over a community.");
    if (c.data()!.closedForRules) throw new CommunityError(409, "This community is closed, so it can't be handed over.");
    if (owned.size >= MAX_OWNED) throw new CommunityError(409, LIMIT("You"));
    t.update(cref, { ownerUid: uid, verified: c.data()!.official === true || isVerified(user.data() as UserProfile), handedOver: FieldValue.arrayUnion({ fromUid: o.fromUid, toUid: uid, at: now.toISOString() }), updatedAt: now.toISOString() });
    t.update(mref(uid), { role: "owner" });
    if (theirs.exists) t.update(mref(o.fromUid), { role: "admin" });
    t.delete(offerRef(db, cid));
    tell(`${me.name} accepted ${o.name}. It's theirs now, and you're an admin.`);
    return { accepted: true };
  });
  if ("stale" in done) throw done.stale;
  return { accepted: done.accepted === true };
}

export type OwnerCard = { offer: { toName: string; toUsername: string; expiresAt: string } | null };
export async function ownerCard(db: Firestore, uid: string, cid: string, now = new Date()): Promise<OwnerCard> {
  await ownedBy(db, uid, cid);
  const o = (await offerRef(db, cid).get()).data() as CommunityOffer | undefined;
  return { offer: live(o, now) && o.fromUid === uid ? { toName: o.toName, toUsername: o.toUsername, expiresAt: o.expiresAt } : null };
}

// What deleting it would take, for the owner to read before they do, and what stops it for now.
export type DeletePreview = { name: string; members: number; posts: number; circles: number; events: number; blockers: string[] };
export async function deletePreview(db: Firestore, uid: string, cid: string, now = new Date()): Promise<DeletePreview> {
  const c = await ownedBy(db, uid, cid);
  const [posts, circles, events, rooms, settings] = await Promise.all([
    db.collection("communityPosts").where("cid", "==", cid).count().get(), db.collection("conversations").where("communityId", "==", cid).count().get(),
    comingCommunityEvents(db, cid, now), db.collection("communityRooms").where("cid", "==", cid).where("status", "==", "live").limit(10).get(), getRoomSettings(db),
  ]);
  const on = (await Promise.all(rooms.docs.map(async (d) => { const r = d.data() as RoomDoc; return hostHere(r, await roomSettingsFor(db, d.id, r, now, settings), now.getTime()) ? [r] : []; }))).flat();
  const sold = events.filter((e) => e.sold);
  return {
    name: c.name, members: c.memberCount, posts: posts.data().count, circles: circles.data().count, events: events.length,
    blockers: [
      ...on.map((r) => `${r.title} is live now. End it first.`),
      ...sold.map((e) => `People have bought tickets to ${e.title}. You can delete the community after that event.`),
    ],
  };
}

export async function deleteCommunity(db: Firestore, uid: string, cid: string, typedName: unknown, deleteFile: DeleteFile = noFiles, now = new Date()): Promise<void> {
  const p = await deletePreview(db, uid, cid, now);
  if (!nameMatches(typedName, p.name)) throw new CommunityError(400, `Type the community's name, ${p.name}, to delete it.`);
  if (p.blockers.length) throw new CommunityError(409, p.blockers[0]);
  const by = await personOf(db, uid);
  await db.runTransaction(async (t) => {
    const c = (await t.get(db.doc(`communities/${cid}`))).data() as (Community & { closedForRules?: boolean }) | undefined;
    if (!c) throw new CommunityError(404, "That community wasn't found.");
    if (c.ownerUid !== uid) throw new CommunityError(403, "Only the community's owner can do that.");
    t.delete(db.doc(`communities/${cid}`));
    t.delete(offerRef(db, cid));
    t.set(db.doc(`deletedCommunities/${cid}`), { ownerUid: uid, name: c.name, by, at: now.toISOString(), done: false, ...(c.closedForRules ? { closed: true } : {}) });
  });
  await clearNow("community", eraseCommunity(db, cid, deleteFile, now, Date.now() + CLEAR_MS));
}

const PAGE = 200;
// Clears what a deleted community held. Safe to run again: each page goes before the next is read, and a member's bell is written in the
// same batch that takes their membership away, so each hears once.
export async function eraseCommunity(db: Firestore, cid: string, deleteFile: DeleteFile = noFiles, now = new Date(), until = Infinity): Promise<void> {
  const ref = db.doc(`deletedCommunities/${cid}`);
  const gone = (await ref.get()).data();
  if (!gone || gone.done === true || (await db.doc(`communities/${cid}`).get()).exists) return; // never one that's still there
  const rooms = await db.collection("communityRooms").where("cid", "==", cid).where("status", "==", "live").limit(20).get();
  for (const r of rooms.docs) await endRoom(db, r.id, now);
  const late = () => Date.now() > until;
  for (let more = true; more;) {
    if (late()) return;
    const page = await db.collection("communityMembers").where("cid", "==", cid).limit(PAGE).get();
    if (page.size) {
      const b = db.batch();
      for (const d of page.docs) {
        const m = d.data() as Member;
        if (m.status === "active" && m.uid !== gone.ownerUid) b.set(db.collection("notifications").doc(), bellDoc(m.uid, "community", `${gone.by.name} deleted the community ${gone.name}.`, "/community", gone.by, now.toISOString()));
        b.delete(d.ref);
      }
      await b.commit();
    }
    more = page.size === PAGE;
  }
  await cancelCommunityEvents(db, cid, now);
  const circles = await db.collection("conversations").where("communityId", "==", cid).get();
  if (circles.size) {
    for (let i = 0; i < circles.docs.length; i += PAGE) {
      const b = db.batch();
      for (const d of circles.docs.slice(i, i + PAGE)) { b.set(db.doc(`deletedGroups/${d.id}`), { at: now.toISOString() }); b.delete(d.ref); }
      await b.commit();
    }
    for (const d of circles.docs) { const call = (d.data().liveCall as { id?: string } | undefined)?.id; if (call) await endGroupCall(db, call, now).catch(() => {}); }
    for (const d of circles.docs) { if (late()) return; await eraseGroupChat(db, d.id, deleteFile, until); } // one cut short has its own record
  }
  for (const col of ["communityPosts", "communityComments", "communityLikes"]) {
    for (let more = true; more;) {
      if (late()) return;
      const page = await db.collection(col).where("cid", "==", cid).limit(PAGE).get();
      if (page.size) { const b = db.batch(); page.docs.forEach((d) => b.delete(d.ref)); await b.commit(); }
      more = page.size === PAGE;
    }
  }
  // Only the address and whose it was are left.
  await ref.update({ done: true, name: FieldValue.delete(), by: FieldValue.delete() });
}

// The cron: communities whose clearing was cut short (started more than 10 minutes ago).
export async function sweepDeletedCommunities(db: Firestore, deleteFile: DeleteFile = noFiles, now = new Date()): Promise<number> {
  const open = await db.collection("deletedCommunities").where("done", "==", false).limit(5).get();
  const due = open.docs.filter((d) => String(d.data().at) < new Date(now.getTime() - 10 * 60_000).toISOString());
  for (const d of due) await clearNow("community", eraseCommunity(db, d.id, deleteFile, now, Date.now() + CLEAR_MS));
  return due.length;
}
