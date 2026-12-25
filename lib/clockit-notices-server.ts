import type { Firestore } from "firebase-admin/firestore";
import type { NotificationType } from "./notifications";
import { streamPoster, type MediaPostDoc } from "./media-rules";
import { clockitHref } from "./clockit";
import {
  TEXT_MAX, clockitNoticesHref, groupMessage, joinGroup, noticeDay, type GroupState, type NoticeFields, type NoticeKind, type NoticePerson,
} from "./clockit-notices";
import { orIndexless } from "./cube/core-server";

// 👌 ClockIt-Na's notifications on the server (lib/clockit-notices.ts has the rules). Written here only, into notifications/{id}, the store
// the main bell reads. Nothing here ever throws into what it follows: a like, a save, a comment or a follow stands even if its bell fails.

const quiet = async (what: string, job: () => Promise<unknown>) => { try { await job(); } catch (e) { console.error(`[clockit notices] ${what} failed`, e); } };
export const posterOf = (p: Pick<MediaPostDoc, "video"> | undefined) => (p?.video?.streamUid ? { thumb: streamPoster(p.video.streamUid) } : {});

// A member as a notification shows them (their name and picture now). null for a child profile or an account without a username.
export async function noticePerson(db: Firestore, uid: string, known?: Record<string, unknown>): Promise<NoticePerson | null> {
  const u = known ?? (await db.doc(`users/${uid}`).get()).data();
  if (!u?.username || u.kid === true || u.suspended === true) return null;
  return { username: String(u.username), name: String(u.displayName || u.username), avatar: String(u.avatar ?? "") };
}

// The extra fields of one that isn't grouped, for whoever writes the bell (lib/media-comments-server.ts, lib/mentions-server.ts,
// lib/media-server.ts and lib/payments.ts).
export function noticeFields(kind: Exclude<NoticeKind, "like" | "save" | "follow">, o: { postId?: string; commentId?: string; post?: Pick<MediaPostDoc, "video">; thumb?: string; text?: string; who?: NoticePerson | null }): NoticeFields {
  return {
    app: "clockit", kind, ...(o.postId ? { postId: o.postId } : {}), ...(o.commentId ? { commentId: o.commentId } : {}),
    ...(o.thumb ? { thumb: o.thumb } : posterOf(o.post)), ...(o.text ? { text: o.text.replace(/\s+/g, " ").trim().slice(0, TEXT_MAX) } : {}), ...(o.who ? { who: [o.who], n: 1 } : {}),
  };
}

// One record per thing per day, counting up. Someone already in it writes nothing, so liking on and off is told once a day at most.
async function tellGroup(db: Firestore, o: { kind: "like" | "save" | "follow"; toUid: string; key: string; person: NoticePerson | null; type: NotificationType; linkHref: string; extra?: Partial<NoticeFields> }, now: Date) {
  const ref = db.doc(`notifications/ck_${o.kind}_${o.key}_${noticeDay(now)}`);
  await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as Partial<GroupState> | undefined;
    const next = joinGroup(cur, o.person);
    if (!next) return;
    t.set(ref, {
      recipientUid: o.toUid, type: o.type, message: groupMessage(o.kind, next.who, next.n).slice(0, 280), linkHref: o.linkHref, read: false, createdAt: now.toISOString(),
      ...(next.who[0] ? { actorUsername: next.who[0].username, actorDisplayName: next.who[0].name, actorAvatar: next.who[0].avatar } : {}),
      app: "clockit", kind: o.kind, ...(o.extra ?? {}), ...next,
    });
  });
}

// Someone liked a ClockIt. The caller has checked they may see it (lib/media-server.ts reactMediaPost).
export const tellLike = (db: Firestore, liker: { uid: string }, postId: string, p: MediaPostDoc, now = new Date()) => quiet("like", async () => {
  if (p.kind !== "video" || p.ownerUid === liker.uid) return;
  const person = await noticePerson(db, liker.uid);
  if (person) await tellGroup(db, { kind: "like", toUid: p.ownerUid, key: postId, person, type: "like", linkHref: clockitHref({ start: postId }), extra: { postId, ...posterOf(p) } }, now);
});
// Someone saved a ClockIt: how many, never who.
export const tellSave = (db: Firestore, saver: { uid: string }, postId: string, p: MediaPostDoc, now = new Date()) => quiet("save", async () => {
  if (p.kind !== "video" || p.ownerUid === saver.uid) return;
  await tellGroup(db, { kind: "save", toUid: p.ownerUid, key: postId, person: null, type: "like", linkHref: clockitHref({ start: postId }), extra: { postId, ...posterOf(p) } }, now);
});

// New followers. The browser writes a follow itself (lib/follows.ts), then asks for this with the usernames; the server checks each follow
// is really there. Not for the accounts every member follows from the start, and never across a block.
export const FOLLOW_BATCH = 20;
export async function tellFollows(db: Firestore, follower: { uid: string }, usernames: unknown, now = new Date()): Promise<number> {
  const names = Array.from(new Set((Array.isArray(usernames) ? usernames : []).filter((x): x is string => typeof x === "string" && /^[A-Za-z0-9._-]{1,40}$/.test(x)))).slice(0, FOLLOW_BATCH);
  if (!names.length) return 0;
  const person = await noticePerson(db, follower.uid);
  if (!person) return 0;
  const snaps = await db.getAll(...names.flatMap((n) => [db.doc(`follows/${follower.uid}_${n}`), db.doc(`usernames/${n}`)]));
  const to = names.map((_, i) => ({ f: snaps[i * 2].data(), uid: String(snaps[i * 2 + 1].data()?.uid ?? "") })).filter((x) => x.f && x.f.mandatory !== true && x.uid && x.uid !== follower.uid);
  if (!to.length) return 0;
  const blocks = await db.getAll(...to.flatMap((x) => [db.doc(`dmBlocks/${x.uid}_${follower.uid}`), db.doc(`dmBlocks/${follower.uid}_${x.uid}`)]));
  const open = to.filter((_, i) => !blocks[i * 2].exists && !blocks[i * 2 + 1].exists);
  await Promise.all(open.map((x) => quiet("follow", () => tellGroup(db, { kind: "follow", toUid: x.uid, key: x.uid, person, type: "follow", linkHref: clockitNoticesHref("followers") }, now))));
  return open.length;
}

// ── New followers: the list on the tab ──
export type NewFollower = NoticePerson & { at: string; isOrg: boolean; youFollow: boolean };
export type NewFollowersPage = { people: NewFollower[]; next: string | null };
export const FOLLOWERS_PAGE = 10;
const RECENT_DAYS = [7, 90]; // without the index: the newest of the last week, then of the last three months
const RECENT_MAX = 500;

// The newest first, a page at a time, each with whether you follow them back. Only ever your own.
export async function newFollowers(db: Firestore, me: { uid: string; username: string }, before: unknown, size = FOLLOWERS_PAGE, now = new Date()): Promise<NewFollowersPage> {
  if (!me.username) return { people: [], next: null };
  const cut = typeof before === "string" && !Number.isNaN(Date.parse(before)) ? before : null;
  const base = db.collection("follows").where("username", "==", me.username);
  type Row = { uid: string; at: string };
  const rows: Row[] = await orIndexless("new followers",
    async () => {
      let q = base.orderBy("followedAt", "desc");
      if (cut) q = q.startAfter(cut);
      return (await q.limit(size + 1).get()).docs.map((d) => ({ uid: String(d.data().followerUid ?? ""), at: String(d.data().followedAt ?? "") }));
    },
    async () => {
      let out: Row[] = [];
      for (const days of RECENT_DAYS) {
        const from = new Date(now.getTime() - days * 86_400_000).toISOString();
        const all = (await base.where("followedAt", ">=", from).orderBy("followedAt").limit(RECENT_MAX).get()).docs.map((d) => ({ uid: String(d.data().followerUid ?? ""), at: String(d.data().followedAt ?? "") }));
        out = all.reverse().filter((r) => !cut || r.at < cut).slice(0, size + 1);
        if (out.length > size) break;
      }
      return out;
    });
  const page = rows.slice(0, size).filter((r) => r.uid);
  if (!page.length) return { people: [], next: null };
  const users = await db.getAll(...page.map((r) => db.doc(`users/${r.uid}`)));
  const shown = page.map((r, i) => ({ r, u: users[i].data() })).filter((x) => x.u?.username && x.u.suspended !== true && x.u.kid !== true);
  const mine = shown.length ? await db.getAll(...shown.map((x) => db.doc(`follows/${me.uid}_${String(x.u!.username)}`))) : [];
  return {
    people: shown.map((x, i) => ({ username: String(x.u!.username), name: String(x.u!.displayName || x.u!.username), avatar: String(x.u!.avatar ?? ""), at: x.r.at, isOrg: x.u!.accountKind === "organisation", youFollow: mine[i].exists })),
    next: rows.length > size ? page[page.length - 1].at : null,
  };
}
