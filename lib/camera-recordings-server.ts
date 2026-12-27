import type { Firestore } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { CommunityError } from "./community-server";
import { getLimitOverrides } from "./limits-server";
import { limitFor } from "./limits";
import { memberTier } from "./nana-meter";
import type { RoomDoc } from "./rooms";
import { producesShow } from "./rooms";
import {
  CAMREC_PARTS_MAX, CAMREC_PART_MAX_BYTES, CAMREC_STALE_MS, camRecExt, camRecFileName, camRecType, cleanCamRecSetting, fitsAllowance, keepUntilOf, toView,
  type CamRecDoc, type CamRecView,
} from "./camera-recordings";

// Server side of every camera's own recording (lib/camera-recordings.ts). Pieces go from the phone straight to the private bucket with a
// short signed address for each piece (so a 4 GB file never passes through our functions); when it stops, we ask the bucket which pieces
// it holds and put the file together. Storage goes through CamStore, so the emulator tests run against a stand-in.
// The private bucket needs a CORS rule that lets our site PUT (docs/MEDIA_STUDIO_PRO.md, "Every camera's recording").
export type CamStore = {
  createMultipart(key: string, type: string): Promise<string>;
  signedPart(key: string, uploadId: string, n: number, seconds: number): Promise<string>;
  listParts(key: string, uploadId: string): Promise<{ n: number; etag: string; size: number }[]>;
  complete(key: string, uploadId: string, parts: { n: number; etag: string }[]): Promise<void>;
  abort(key: string, uploadId: string): Promise<void>;
  signedGet(key: string, seconds: number, type: string, fileName: string): Promise<string>;
  del(key: string): Promise<void>;
};
export function r2CamStore(): CamStore {
  const lib = async () => {
    const s3 = await import("@aws-sdk/client-s3");
    const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
    const { getR2Client } = await import("./r2");
    const { privateBucket } = await import("./private-files");
    const Bucket = privateBucket();
    if (!Bucket) throw new CommunityError(503, "Recordings on our server aren't switched on yet (R2_PRIVATE_BUCKET).");
    return { s3, getSignedUrl, c: getR2Client(), Bucket };
  };
  return {
    async createMultipart(key, type) { const { s3, c, Bucket } = await lib(); return String((await c.send(new s3.CreateMultipartUploadCommand({ Bucket, Key: key, ContentType: type }))).UploadId); },
    async signedPart(key, uploadId, n, seconds) { const { s3, getSignedUrl, c, Bucket } = await lib(); return getSignedUrl(c, new s3.UploadPartCommand({ Bucket, Key: key, UploadId: uploadId, PartNumber: n }), { expiresIn: seconds }); },
    async listParts(key, uploadId) {
      const { s3, c, Bucket } = await lib();
      const out: { n: number; etag: string; size: number }[] = [];
      let marker: string | undefined;
      for (;;) {
        const r = await c.send(new s3.ListPartsCommand({ Bucket, Key: key, UploadId: uploadId, PartNumberMarker: marker }));
        for (const p of r.Parts ?? []) out.push({ n: Number(p.PartNumber), etag: String(p.ETag), size: Number(p.Size ?? 0) });
        if (!r.IsTruncated) break;
        marker = String(r.NextPartNumberMarker);
      }
      return out;
    },
    async complete(key, uploadId, parts) { const { s3, c, Bucket } = await lib(); await c.send(new s3.CompleteMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId, MultipartUpload: { Parts: parts.map((p) => ({ PartNumber: p.n, ETag: p.etag })) } })); },
    async abort(key, uploadId) { const { s3, c, Bucket } = await lib(); await c.send(new s3.AbortMultipartUploadCommand({ Bucket, Key: key, UploadId: uploadId })).catch(() => {}); },
    async signedGet(key, seconds, type, fileName) { const { s3, getSignedUrl, c, Bucket } = await lib(); return getSignedUrl(c, new s3.GetObjectCommand({ Bucket, Key: key, ResponseContentType: type, ResponseContentDisposition: `attachment; filename="${fileName}"` }), { expiresIn: seconds }); },
    async del(key) { const { s3, c, Bucket } = await lib(); await c.send(new s3.DeleteObjectCommand({ Bucket, Key: key })).catch(() => {}); },
  };
}

const COL = "cameraRecordings";
async function room(db: Firestore, id: unknown) {
  const roomId = String(id ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(roomId)) throw new CommunityError(404, "That live wasn't found.");
  const r = (await db.doc(`communityRooms/${roomId}`).get()).data() as RoomDoc | undefined;
  if (!r) throw new CommunityError(404, "That live wasn't found.");
  return { roomId, r };
}
// The show's allowance on our server, from the host's plan.
export async function showAllowanceGb(db: Firestore, hostUid: string) {
  return limitFor("studioCameraFilesGB", await memberTier(db, hostUid), await getLimitOverrides(db));
}
async function usedBytes(db: Firestore, roomId: string) {
  const q = await db.collection(COL).where("roomId", "==", roomId).get();
  return q.docs.reduce((n, d) => n + (Number((d.data() as CamRecDoc).size) || 0), 0);
}

//   set { on, where }    a producer switches every camera's recording on or off, and where it's kept
//   start { type }       a camera starts recording to our server → { recId }
//   part { recId, n, bytes } → { url }   the signed address for the next piece (the phone PUTs it there)
//   done { recId, seconds }              it stopped: the file is put together and kept 30 days
//   list                 producers: every camera's file for this show, and the allowance
//   url { recId }        producers: a download address (an hour)
export async function camRecStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, store: CamStore = r2CamStore(), now = new Date()): Promise<Record<string, unknown>> {
  const { roomId, r } = await room(db, id);
  const at = now.toISOString();
  switch (body.op) {
    case "set": {
      if (!r.pro) throw new CommunityError(409, "Every camera's recording is part of Media Studio Pro.");
      if (!producesShow(r, uid)) throw new CommunityError(403, "Only the producers choose how cameras record.");
      const s = cleanCamRecSetting(body, uid, at);
      if (!s) throw new CommunityError(400, "Choose on or off.");
      await db.doc(`communityRooms/${roomId}`).update({ camRec: s });
      return { camRec: s };
    }
    case "start": {
      if (!r.pro || r.status !== "live") throw new CommunityError(409, "The live isn't on.");
      if (uid !== r.hostUid && !r.speakers.includes(uid)) throw new CommunityError(403, "Only cameras on stage or backstage record.");
      if (!r.camRec?.on || r.camRec.where !== "server") throw new CommunityError(409, "The producer hasn't switched on recording to our server.");
      const gbAllowed = await showAllowanceGb(db, r.hostUid);
      if (!fitsAllowance(await usedBytes(db, roomId), 1, gbAllowed)) throw new CommunityError(409, "This show's space on our server is used up. Record on this phone instead.");
      const type = camRecType(body.type);
      const recId = `${roomId}_${uid.slice(0, 28)}_${now.getTime().toString(36)}${randomBytes(2).toString("hex")}`;
      const key = `camrecs/${roomId}/${recId}.${camRecExt(type)}`;
      const uploadId = await store.createMultipart(key, type);
      const name = r.joined[uid]?.name ?? (uid === r.hostUid ? r.hostName : "Camera");
      const doc: CamRecDoc = { roomId, hostUid: r.hostUid, uid, name: String(name ?? "Camera"), label: r.camLabels?.[uid]?.label ?? "", title: String(r.title ?? ""), key, uploadId, type, startedAt: at, size: 0, parts: 0, status: "recording" };
      await db.doc(`${COL}/${recId}`).set(doc);
      return { recId };
    }
    case "part": {
      const recId = String(body.recId ?? "");
      const n = Math.floor(Number(body.n));
      const bytes = Math.floor(Number(body.bytes));
      if (!Number.isFinite(n) || n < 1 || n > CAMREC_PARTS_MAX) throw new CommunityError(400, "That piece number isn't right.");
      if (!Number.isFinite(bytes) || bytes < 1 || bytes > CAMREC_PART_MAX_BYTES) throw new CommunityError(400, "That piece is too big.");
      const gbAllowed = await showAllowanceGb(db, r.hostUid);
      const used = await usedBytes(db, roomId);
      const ref = db.doc(`${COL}/${recId}`);
      const d = await db.runTransaction(async (tx) => {
        const cur = (await tx.get(ref)).data() as CamRecDoc | undefined;
        if (!cur || cur.uid !== uid || cur.roomId !== roomId) throw new CommunityError(404, "That recording wasn't found.");
        if (cur.status !== "recording") throw new CommunityError(409, "That recording has stopped.");
        if (n !== cur.parts + 1) throw new CommunityError(409, "A piece went missing. The recording carries on from the next one.");
        if (!fitsAllowance(used, bytes, gbAllowed)) throw new CommunityError(409, "This show's space on our server is used up.");
        tx.update(ref, { parts: n, size: cur.size + bytes });
        return cur;
      });
      return { url: await store.signedPart(d.key, d.uploadId, n, 15 * 60) };
    }
    case "done": {
      const ref = db.doc(`${COL}/${String(body.recId ?? "")}`);
      const d = (await ref.get()).data() as CamRecDoc | undefined;
      if (!d || d.uid !== uid || d.roomId !== roomId) throw new CommunityError(404, "That recording wasn't found.");
      if (d.status !== "recording") return { ok: true };
      const seconds = Math.max(0, Math.min(24 * 3600, Math.round(Number(body.seconds) || (now.getTime() - Date.parse(d.startedAt)) / 1000)));
      return { ok: true, ...(await finish(db, store, ref.id, d, seconds, now)) };
    }
    case "list": {
      if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers see every camera's file.");
      const q = await db.collection(COL).where("roomId", "==", roomId).get();
      const files: CamRecView[] = q.docs.map((x) => toView(x.id, x.data() as CamRecDoc)).sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      return { files, allowanceGb: await showAllowanceGb(db, r.hostUid), used: files.reduce((n, f) => n + f.size, 0), camRec: r.camRec ?? null, title: r.title ?? "", status: r.status };
    }
    case "url": {
      if (!producesShow(r, uid)) throw new CommunityError(403, "Only the host and producers download camera files.");
      const d = (await db.doc(`${COL}/${String(body.recId ?? "")}`).get()).data() as CamRecDoc | undefined;
      if (!d || d.roomId !== roomId) throw new CommunityError(404, "That recording wasn't found.");
      if (d.status !== "ready") throw new CommunityError(409, "That file isn't ready yet.");
      return { url: await store.signedGet(d.key, 3600, d.type, camRecFileName(d.label, d.name, d.type)) };
    }
    default: throw new CommunityError(400, "Unknown recording step.");
  }
}

// Put the file together from the pieces the bucket holds. No pieces: nothing to keep.
async function finish(db: Firestore, store: CamStore, id: string, d: CamRecDoc, seconds: number, now: Date) {
  const ref = db.doc(`${COL}/${id}`);
  const parts = (await store.listParts(d.key, d.uploadId)).sort((a, b) => a.n - b.n);
  if (!parts.length) {
    await store.abort(d.key, d.uploadId);
    await ref.delete();
    return { status: "empty" };
  }
  try {
    await store.complete(d.key, d.uploadId, parts.map((p) => ({ n: p.n, etag: p.etag })));
  } catch {
    await ref.update({ status: "failed", endedAt: now.toISOString() });
    return { status: "failed" };
  }
  const endedAt = now.toISOString();
  await ref.update({ status: "ready", endedAt, seconds, size: parts.reduce((n, p) => n + p.size, 0), parts: parts.length, keepUntil: keepUntilOf(endedAt) });
  return { status: "ready" };
}

// Daily (app/api/cron/reminders): files past their 30 days are deleted for good; a recording left open (a phone that died) is closed.
export async function sweepCameraRecordings(db: Firestore, store: CamStore = r2CamStore(), now = new Date()): Promise<{ deleted: number; closed: number }> {
  let deleted = 0, closed = 0;
  const due = await db.collection(COL).where("keepUntil", "<=", now.toISOString()).limit(200).get();
  for (const x of due.docs) { const d = x.data() as CamRecDoc; await store.del(d.key); await x.ref.delete(); deleted++; }
  const open = await db.collection(COL).where("status", "==", "recording").limit(200).get();
  for (const x of open.docs) {
    const d = x.data() as CamRecDoc;
    if (now.getTime() - Date.parse(d.startedAt) < CAMREC_STALE_MS) continue;
    await finish(db, store, x.id, d, Math.round(CAMREC_STALE_MS / 1000), now); closed++;
  }
  return { deleted, closed };
}
