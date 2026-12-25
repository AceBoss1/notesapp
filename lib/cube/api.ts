import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { getAdminDb, verifySignedInRequest } from "../firebase-admin";
import { createCubeUpload, deleteVideo, getVideo, StreamError, streamConfigured } from "../stream";
import { checkReply } from "../content-checks-reply";
import { friendlyMessage } from "../api-errors";
import { reportError } from "../monitoring";
import { clientIp } from "../rate-limit";
import { setting } from "../config";
import { DeleteObjectCommand, GetObjectCommand, HeadObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { getR2Client, R2_BUCKET, r2PublicUrl } from "../r2";
import { CubeError, type CubeViewer } from "./rules";
import { viewerOf } from "./core-server";
import { actingFor, ActingError } from "../acting-as-server";
import type { CubeDeps, CubeFileDeps } from "./studio-server";

// Shared by the NotesCube routes (app/api/cube/**; owner, 2 Dec 2026), the way lib/media-api.ts serves /api/media: the real Cloudflare
// Stream, who is calling (from the Bearer token and users/{uid}, never from the body), and our errors as responses.
export function cubeDeps(): CubeDeps {
  return {
    stream: {
      configured: streamConfigured(),
      create: createCubeUpload,
      get: async (uid) => {
        const v = await getVideo(uid);
        // pctComplete: Stream's own progress, 0-100 (sent as a string like "45.000000"), while it prepares the video.
        const pct = Number(v?.status?.pctComplete);
        return v ? { readyToStream: v.readyToStream, duration: v.duration, size: v.size, state: v.status?.state, ...(Number.isFinite(pct) && v.status?.pctComplete !== undefined && v.status?.pctComplete !== "" ? { pct } : {}) } : null;
      },
      remove: deleteVideo,
    },
    mediaBase: setting("NEXT_PUBLIC_R2_PUBLIC_URL") ?? "",
    files: cubeFiles(),
  };
}

// Audio files and their covers in our R2 bucket, the way Sounds stores songs (lib/sounds-api.ts). Undefined when R2 isn't set up here
// (local, CI): the audio upload then says it isn't switched on, and everything else still works.
function cubeFiles(): CubeFileDeps | undefined {
  let r2: ReturnType<typeof getR2Client>;
  try { r2 = getR2Client(); } catch { return undefined; }
  return {
    publicUrl: r2PublicUrl,
    presign: (key, contentType, size) => getSignedUrl(r2, new PutObjectCommand({ Bucket: R2_BUCKET, Key: key, ContentType: contentType, ContentLength: size }), { expiresIn: 3600 }),
    head: async (key) => { try { return { size: Number((await r2.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }))).ContentLength || 0) }; } catch { return null; } },
    readStart: async (key) => (await (await r2.send(new GetObjectCommand({ Bucket: R2_BUCKET, Key: key, Range: "bytes=0-31" }))).Body?.transformToByteArray()) ?? new Uint8Array(),
    remove: async (key) => { await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key })); },
  };
}

const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") || undefined;

// Whoever is looking, if signed in (guests may browse public videos). A bad or expired token is treated as a guest, never an error,
// so a page still loads.
export async function cubeViewer(req: NextRequest): Promise<CubeViewer | null> {
  const token = bearer(req);
  if (!token) return null;
  const me = await verifySignedInRequest(token).catch(() => null);
  return me ? viewerOf(getAdminDb(), me.uid, me.emailVerified) : null;
}
// A signed-in member ("me" in the contract). What they may do (kid, teen, suspended, email) is decided by lib/cube/rules.ts.
export async function cubeMember(req: NextRequest): Promise<CubeViewer> {
  const me = await cubeViewer(req);
  if (!me) throw new CubeError(401, "Sign in first.");
  return me;
}

// The member in NotesCube Studio: themself, or the organisation they've switched to (lib/acting-as-server.ts), whose channel they then
// upload to and manage. A writer manages only the videos they uploaded (`videoId`), as for journals; admins, all the channel's videos
// and its settings (`adminOnly`).
// The member's own limits still apply: a suspended, child or teen member doesn't get round them by switching.
export async function cubeStudioMember(req: NextRequest, videoId?: string, adminOnly = false): Promise<CubeViewer> {
  const me = await cubeMember(req);
  const db = getAdminDb();
  const a = await actingFor(db, req, me.uid).catch((e) => { throw e instanceof ActingError ? new CubeError(e.status, e.message) : e; });
  if (!a) return me;
  if (me.suspended || me.kid || me.teen) throw new CubeError(403, "Your own account can't post for an organisation. Switch back to your own account.");
  if (a.role === "writer" && adminOnly) throw new CubeError(403, "Only the organisation's admins can change its channel.");
  if (a.role === "writer" && videoId) {
    const v = (await db.doc(`cubeVideos/${videoId}`).get()).data();
    if (v && v.channelUid === a.uid && v.postedBy?.uid !== me.uid) throw new CubeError(403, "Only the organisation's admins can change videos other team members uploaded.");
  }
  return { ...(await viewerOf(db, a.uid, me.emailVerified)), postedBy: a.by };
}

// The visitor in a view's dedupe key: a salted hash, as /api/ads/track and the tournament view counter make it, so neither an IP nor an
// account id is stored. A member counts once whatever device they use; a guest is their IP and browser.
export function visitorKey(req: NextRequest, viewer: Pick<CubeViewer, "uid"> | null): string {
  const salt = setting("AD_HASH_SALT") || "notesapp";
  const who = viewer ? `member:${viewer.uid}` : `guest:${clientIp(req)}|${req.headers.get("user-agent") || ""}`;
  return createHash("sha256").update(`cube|${who}|${salt}`).digest("hex").slice(0, 24);
}

export const NO_STORE = { "Cache-Control": "no-store" };

export function cubeFail(err: unknown, fallback: string): NextResponse {
  const cc = checkReply(err);
  if (cc) return cc;
  if (err instanceof CubeError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  if (err instanceof StreamError) {
    void reportError(err, { source: "server", route: fallback });
    const msg = err.storageFull
      ? "Videos can't be uploaded right now: our video storage is full. We've been alerted."
      : "Our video service didn't accept the upload. Please try again in a few minutes.";
    return NextResponse.json({ error: msg }, { status: 503, headers: NO_STORE });
  }
  if (err instanceof Error && /Missing auth token|verifyIdToken|ID token/i.test(err.message)) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
}
