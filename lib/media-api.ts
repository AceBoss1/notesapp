import { reportError } from "./monitoring";
import { checkReply } from "./content-checks-reply";
import { NextRequest, NextResponse } from "next/server";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getAdminDb, verifySignedInRequest } from "./firebase-admin";
import { R2_BUCKET, getR2Client, r2PublicUrl } from "./r2";
import {
  copyWithWatermark, createPublicDirectUpload, createWatermarkProfile, deleteAudioDownload, deleteDownloads, enableAudioDownload, getAudioDownload, deleteVideo, deleteWatermarkProfile, downloadToken, enableDownloads, getDownloads,
  getVideo, StreamError, streamConfigured,
} from "./stream";
import { markOverlays, markPicture, renderVideoMark } from "./media-watermark";
import { markPictureBest, type CloudflareMark } from "./media-mark-cloudflare";
import { MediaError, type MediaDeps } from "./media-server";
import { MEDIA_LIVE } from "./media-rules";
import { effectiveTier, type AccountTier } from "./users";
import { friendlyMessage } from "./api-errors";
import { actingFor, ActingError } from "./acting-as-server";
import { setting } from "@/lib/config";

// Shared by the /api/media routes (and the other marked uploads, the re-marking job and replays): the real bucket and Cloudflare Stream,
// who is calling, and our errors as responses.
async function bodyBytes(key: string, range?: string): Promise<Buffer> {
  const r = await getR2Client().send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, ...(range ? { Range: range } : {}) }));
  return Buffer.from(await r.Body!.transformToByteArray());
}
// A file from Cloudflare Stream (only https addresses on its own hosts), up to maxBytes.
async function fetchFile(url: string, maxBytes: number): Promise<{ bytes: Buffer; type: string } | null> {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "https:" || !(/\.cloudflarestream\.com$/.test(u.hostname) || u.hostname === "videodelivery.net")) return null;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(30_000) });
    if (!r.ok) return null;
    if (Number(r.headers.get("content-length") ?? 0) > maxBytes) return null;
    const bytes = Buffer.from(await r.arrayBuffer());
    return bytes.length && bytes.length <= maxBytes ? { bytes, type: r.headers.get("content-type") ?? "" } : null;
  } catch { return null; }
}
// Marking pictures on Cloudflare (workers/media-mark) once MEDIA_MARK_URL and MEDIA_MARK_SECRET are set; lib/media-mark-cloudflare.ts.
function cloudflareMark(): CloudflareMark | null {
  const url = setting("MEDIA_MARK_URL"), secret = setting("MEDIA_MARK_SECRET");
  return url && secret && /^https:\/\//.test(url) ? { url, secret, overlays: markOverlays } : null;
}
export function mediaDeps(): MediaDeps {
  return {
    publicUrl: r2PublicUrl,
    head: async (key) => {
      try {
        const h = await getR2Client().send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
        return { size: Number(h.ContentLength ?? 0) };
      } catch { return null; }
    },
    readStart: (key) => bodyBytes(key, "bytes=0-31"),
    read: (key) => bodyBytes(key),
    // A marked picture: cached for a year (its key is new, and never changes).
    write: async (key, bytes, type, cacheControl = "public, max-age=31536000, immutable") => { await getR2Client().send(new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, Body: bytes, ContentType: type, CacheControl: cacheControl })); },
    // Unlike the account-deletion helper, a failed delete is reported: the marking steps keep the clean key until it is really gone.
    remove: async (key) => { await getR2Client().send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })); },
    markPicture: (bytes, username, s, o) => markPictureBest(bytes, username, s, o, { cloudflare: cloudflareMark(), local: markPicture }),
    mediaBase: setting("NEXT_PUBLIC_R2_PUBLIC_URL") ?? "",
    fetchFile,
    stream: {
      configured: streamConfigured(),
      create: createPublicDirectUpload,
      get: async (uid) => {
        const v = await getVideo(uid);
        return v ? { readyToStream: v.readyToStream, duration: v.duration, size: v.size, state: v.status?.state, width: v.input?.width, height: v.input?.height } : null;
      },
      remove: deleteVideo,
      downloads: { enable: enableDownloads, status: getDownloads, disable: deleteDownloads },
      audio: { enable: enableAudioDownload, status: getAudioDownload, disable: deleteAudioDownload },
      copy: copyWithWatermark,
      token: downloadToken,
      watermark: createWatermarkProfile,
      dropWatermark: deleteWatermarkProfile,
      markPng: renderVideoMark,
    },
  };
}
export type MediaCaller = { uid: string; username: string; tier: AccountTier; postedBy?: { uid: string; username: string }; actingRole?: "admin" | "writer" };

// A signed-in, non-suspended member; posting also needs a verified email (docs/MEDIA.md, "Who can post").
export async function mediaCaller(req: NextRequest, write = false, act = false): Promise<MediaCaller> {
  if (!MEDIA_LIVE) throw new MediaError(404, "Not found.");
  const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
  if (write && !me.emailVerified) throw new MediaError(403, "Verify your email first: open the link we sent to your inbox (check spam), or tap Resend link in the yellow bar at the top of the page.");
  const u = (await getAdminDb().doc(`users/${me.uid}`).get()).data();
  if (!u || u.suspended === true) throw new MediaError(403, "Your account can't do that right now.");
  const self: MediaCaller = { uid: me.uid, username: String(u.username ?? ""), tier: effectiveTier({ username: String(u.username ?? ""), role: u.role ?? "reader", accountTier: u.accountTier ?? "standard" }) };
  if (!act) return self;
  // Switched to an organisation they help run (lib/acting-as-server.ts): ClickIt-Na posts, uploads and their edits are the organisation's.
  const a = await actingFor(getAdminDb(), req, me.uid).catch((e) => { throw e instanceof ActingError ? new MediaError(e.status, e.message) : e; });
  return a ? { uid: a.uid, username: a.username, tier: effectiveTier({ username: a.username, role: "reader", accountTier: a.tier as AccountTier }), postedBy: a.by, actingRole: a.role } : self;
}

// Whoever is looking, if signed in (Media pages are public; teen and followers-only posts need to know who it is).
export async function mediaViewer(req: NextRequest): Promise<{ uid: string; username: string } | null> {
  if (!MEDIA_LIVE) throw new MediaError(404, "Not found.");
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  try {
    const me = await verifySignedInRequest(token);
    const u = (await getAdminDb().doc(`users/${me.uid}`).get()).data();
    return { uid: me.uid, username: String(u?.username ?? "") };
  } catch { return null; }
}

export function mediaFail(err: unknown, fallback: string): NextResponse {
  const cc = checkReply(err);
  if (cc) return cc;
  if (err instanceof MediaError) return NextResponse.json({ error: err.message }, { status: err.status });
  // Cloudflare Stream refused: say so plainly (pictures still work) and log it for /admin/errors, which alerts the team.
  if (err instanceof StreamError) {
    void reportError(err, { source: "server", route: fallback });
    const msg = err.storageFull
      ? "Videos can't be uploaded right now: our video storage is full. We've been alerted. You haven't been charged, and pictures still work."
      : "Our video service didn't accept the upload. Please try again in a few minutes. You haven't been charged.";
    return NextResponse.json({ error: msg }, { status: 503 });
  }
  if (err instanceof Error && /Missing auth token|verifyIdToken|ID token/i.test(err.message)) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
}

// A writer acting for an organisation edits and deletes only the posts they posted (as for journals, firestore.rules); admins, all of them.
export async function mediaWriterGate(me: MediaCaller, postId: string): Promise<void> {
  if (me.actingRole !== "writer") return;
  const p = (await getAdminDb().doc(`mediaPosts/${postId}`).get()).data();
  if (p && p.ownerUid === me.uid && p.postedBy?.uid !== me.postedBy?.uid) throw new MediaError(403, "Only the organisation's admins can change posts other team members made.");
}
