import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { CommunityError } from "./community-server";
import { COMMENTS_BUSY, cleanCrowdComment, nextComment, type CommentMinute } from "./crowd-comments";
import { crowdLive } from "./crowd-server";
import { acceptedSource } from "./live-destinations";
import { readEdgeState, tellLiveRoom } from "./live-rooms-edge";
import type { RoomChat, RoomDoc } from "./rooms";

// A comment from the crowd's page into the original live's chat (lib/crowd-comments.ts). The people there aren't in the live, so nothing of
// theirs is counted in it: no seat, no listener, no popularity points. The route allows each person one every CROWD_COMMENT_EVERY_S.
let full: { id: string; m: number } | null = null; // this server saw this minute fill up, so it needn't ask again
export const resetCommentMinute = () => { full = null; };

export async function crowdComment(db: Firestore, uid: string, id: unknown, textIn: unknown, srcIn?: unknown, now = new Date()): Promise<{ ok: true; id: string; name: string; text: string; shown: boolean }> {
  const c = cleanCrowdComment(textIn);
  if (!c.ok) throw new CommunityError(400, c.error);
  const rid = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(rid)) throw new CommunityError(404, "That live wasn't found.");
  const m = Math.floor(now.getTime() / 60_000);
  if (full?.id === rid && full.m === m) throw new CommunityError(429, COMMENTS_BUSY);
  const ref = db.doc(`communityRooms/${rid}`);
  const [room, user] = await Promise.all([ref.get().then((d) => d.data() as RoomDoc | undefined), db.doc(`users/${uid}`).get().then((d) => d.data())]);
  if (!room || room.status !== "live" || !(await crowdLive(db, room, rid, now))) throw new CommunityError(410, "This live isn't taking comments now.");
  if (!user || user.suspended) throw new CommunityError(403, "Your account can't do that right now.");
  if (room.edge && uid !== room.hostUid && (await readEdgeState(db, rid)).banned?.[uid]) throw new CommunityError(403, "You've been removed from this live.");
  const teen = user.teen === true, src = acceptedSource(srcIn, room.profile);
  const line: RoomChat = {
    from: uid, name: String(user.displayName || user.username || "A member").slice(0, 60), avatar: String(user.avatar ?? ""), text: c.text, at: now.toISOString(),
    ...(teen ? { teen: true } : {}), ...(src ? { src } : {}),
  };
  const msg = ref.collection("chat").doc(`${String(now.getTime()).padStart(13, "0")}_${randomBytes(3).toString("hex")}`), count = db.doc(`liveCrowds/${rid}/state/comments`);
  // Too many at once on the counter is the same as a full minute.
  const went = await db.runTransaction(async (t) => {
    const next = nextComment((await t.get(count)).data() as CommentMinute | undefined, now.getTime());
    if (!next) return false;
    t.set(count, next); t.set(msg, line);
    return true;
  }, { maxAttempts: 3 }).catch((e: { code?: number }) => { if (e?.code === 10) return null; throw e; });
  if (went === false) full = { id: rid, m };
  if (!went) throw new CommunityError(429, COMMENTS_BUSY);
  if (room.edge) await tellLiveRoom(rid, { op: "chat", m: { ...line, id: msg.id } }).catch(() => undefined);
  return { ok: true, id: msg.id, name: line.name, text: c.text, shown: !teen };
}
