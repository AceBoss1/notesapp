// Saved moments and quiet hours on the server (rules: lib/studio-moments.ts). studioMoments/{id} and studioQuiet/{hostUid} are server-only; the
// files are the producer's own uploads from the studio (app/api/studio/upload), at addresses nobody can guess.
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { hasConsented, isRecorded } from "./live-recording";
import { deleteMediaObject, r2PublicUrl } from "./r2";
import { producesShow, roomCan, stageOf, type RoomDoc } from "./rooms";
import { STUDIO_FOLDER, ownStudioFile, studioOf } from "./studio";
import { MOMENTS_MAX, MOMENT_KEEP_DAYS, MOMENT_SECONDS_MAX, REEL_MAX, cleanNote, cleanTag, cleanTrim, cleanWhere, recordedLabel, type MomentDoc, type MomentRow, type StudioReel } from "./studio-moments";

const COL = "studioMoments";
const base = () => { try { return r2PublicUrl(""); } catch { return ""; } };
export const deleteMomentFile = async (url: string) => { const b = base().replace(/\/$/, ""); if (b && url.startsWith(`${b}/${STUDIO_FOLDER}/`)) await deleteMediaObject(url.slice(b.length + 1)); };
async function show(db: Firestore, uid: string, id: unknown) {
  const roomId = String(id ?? "");
  const ref = /^[A-Za-z0-9_-]{1,80}$/.test(roomId) ? db.doc(`communityRooms/${roomId}`) : null, r = ref ? (await ref.get()).data() as RoomDoc | undefined : undefined;
  if (!ref || !r?.pro) throw new CommunityError(404, "That live wasn't found.");
  if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and their producers can do that.");
  return { ref, r };
}
const quietRef = (db: Firestore, hostUid: string) => db.doc(`studioQuiet/${hostUid}`);
const quietOf = async (db: Firestore, hostUid: string) => ((await quietRef(db, hostUid).get()).data() ?? {}) as { ids?: string[]; loop?: boolean };

export type MomentsView = { moments: MomentRow[]; quiet: string[]; loop: boolean; recorded: boolean };
export async function momentsView(db: Firestore, uid: string, id: unknown): Promise<MomentsView> {
  const { r } = await show(db, uid, id);
  const [snap, q] = await Promise.all([db.collection(COL).where("hostUid", "==", r.hostUid).limit(MOMENTS_MAX).get(), quietOf(db, r.hostUid)]);
  const moments = snap.docs.map((d) => { const { hostUid: _h, roomId: _r, by: _b, ...m } = d.data() as MomentDoc; void _h; void _r; void _b; return { id: d.id, ...m }; }).sort((a, b) => b.at.localeCompare(a.at));
  const has = new Set(moments.map((m) => m.id));
  return { moments, quiet: (q.ids ?? []).filter((x) => has.has(x)), loop: q.loop === true, recorded: isRecorded(r) };
}
//   save { url, cam, camera, tag, where, note, at, seconds, size }   a marked moment (url "": only the tag and the time)
//   edit { momentId, tag?, where?, note?, from?, to? } · del { momentId } · quiet { ids, loop } · play · stop
export async function momentStep(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date(), del = deleteMomentFile): Promise<Record<string, unknown>> {
  const { ref, r } = await show(db, uid, id), col = db.collection(COL);
  const mine = async () => {
    const m = /^[A-Za-z0-9]{1,40}$/.test(String(b.momentId ?? "")) ? await col.doc(String(b.momentId)).get() : null, d = m?.data() as MomentDoc | undefined;
    if (!m || !d || d.hostUid !== r.hostUid) throw new CommunityError(404, "That moment wasn't found.");
    return { ref: m.ref, d };
  };
  switch (b.op) {
    case "save": {
      const url = ownStudioFile(b.url, base(), uid, [STUDIO_FOLDER]), cam = String(b.cam ?? "");
      if (url === null) throw new CommunityError(400, "Save the moment from the studio.");
      if (url) {
        // Everyone on camera in a recorded show has agreed to it; outside one, nobody has been told that anything is kept.
        if (!isRecorded(r)) throw new CommunityError(409, "Switch the show's recording on first. Everyone on camera is then told, and agrees.");
        if (stageOf(r).includes(cam) && !r.inputs?.[cam] && !hasConsented(r, cam)) throw new CommunityError(409, "They haven't agreed to the recording yet.");
      }
      const tag = cleanTag(b.tag), t = Date.parse(String(b.at ?? "")), at = Number.isFinite(t) && t <= now.getTime() + 60_000 && now.getTime() - t < 3600_000 ? new Date(t).toISOString() : now.toISOString();
      if (!tag) throw new CommunityError(400, "Say what it is.");
      if ((await col.where("hostUid", "==", r.hostUid).count().get()).data().count >= MOMENTS_MAX) throw new CommunityError(409, "Your saved moments are full. Delete some you don't need.");
      const seconds = Math.min(MOMENT_SECONDS_MAX, Math.max(0, Number(b.seconds) || 0));
      const d: MomentDoc = {
        hostUid: r.hostUid, roomId: ref.id, by: uid, byName: r.joined[uid]?.name ?? (uid === r.hostUid ? r.hostName : "A producer"), url, camera: cleanNote(b.camera).slice(0, 60), tag, where: cleanWhere(b.where), note: cleanNote(b.note),
        at, seconds, ...cleanTrim(b.from, b.to, seconds), size: Math.max(0, Math.round(Number(b.size) || 0)), created: now.toISOString(), keepUntil: new Date(now.getTime() + MOMENT_KEEP_DAYS * 86_400_000).toISOString(),
      };
      return { momentId: (await col.add(d)).id };
    }
    case "edit": {
      const m = await mine(), trim = "from" in b || "to" in b ? cleanTrim(b.from ?? m.d.from, b.to ?? m.d.to, m.d.seconds) : {};
      const tag = "tag" in b ? cleanTag(b.tag) : "";
      await m.ref.update({ ...trim, ...(tag ? { tag } : {}), ...("where" in b ? { where: cleanWhere(b.where) } : {}), ...("note" in b ? { note: cleanNote(b.note) } : {}) });
      return { ok: true };
    }
    case "del": {
      const m = await mine();
      if (studioOf(r).reel?.items.some((x) => x.id === m.ref.id)) throw new CommunityError(409, "It's playing. Go back to live first.");
      if (m.d.url) await del(m.d.url).catch(() => {});
      await m.ref.delete();
      return { ok: true };
    }
    case "quiet": {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((x, i, all) => /^[A-Za-z0-9]{1,40}$/.test(x) && all.indexOf(x) === i).slice(0, REEL_MAX);
      await quietRef(db, r.hostUid).set({ hostUid: r.hostUid, ids, loop: b.loop === true, at: now.toISOString() });
      return { ok: true };
    }
    case "play": {
      if (!roomCan(r, uid, "studio")) throw new CommunityError(403, "Only the host or an editor runs the studio.");
      if (r.status !== "live" || !studioOf(r).on) throw new CommunityError(409, "Switch the studio on in the live first.");
      const q = await quietOf(db, r.hostUid), docs = q.ids?.length ? await db.getAll(...q.ids.slice(0, REEL_MAX).map((x) => col.doc(x))) : [];
      const items = docs.flatMap((x) => { const m = x.data() as MomentDoc | undefined; return m && m.hostUid === r.hostUid && m.url && m.to > m.from ? [{ id: x.id, url: m.url, label: recordedLabel(m, now.getTime()), from: m.from, to: m.to }] : []; });
      if (!items.length) throw new CommunityError(400, "Add a moment to quiet hours first.");
      const reel: StudioReel = { items, at: now.toISOString(), loop: q.loop === true, by: uid };
      await ref.update({ "studio.reel": reel, "studio.clip": null });
      const w = db.batch(); items.forEach((x) => w.update(col.doc(x.id), { shownAt: now.toISOString() })); await w.commit();
      return { reel };
    }
    case "stop": {
      if (!roomCan(r, uid, "studio")) throw new CommunityError(403, "Only the host or an editor runs the studio.");
      await ref.update({ "studio.reel": null });
      return { ok: true };
    }
    default: throw new CommunityError(400, "Unknown step.");
  }
}
// Daily: past their 30 days, the files and the notes go for good.
export async function sweepStudioMoments(db: Firestore, now = new Date(), del = deleteMomentFile): Promise<number> {
  const due = await db.collection(COL).where("keepUntil", "<=", now.toISOString()).limit(300).get();
  for (const x of due.docs) { const m = x.data() as MomentDoc; if (m.url) await del(m.url).catch(() => {}); await x.ref.delete(); }
  if (due.size) for (const h of new Set(due.docs.map((x) => (x.data() as MomentDoc).hostUid))) await quietRef(db, h).update({ ids: FieldValue.arrayRemove(...due.docs.map((x) => x.id)) }).catch(() => {});
  return due.size;
}
