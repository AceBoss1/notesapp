import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";
import { getAdminDb, verifySignedInRequest } from "../firebase-admin";
import { createCubeUpload, deleteVideo, getVideo, StreamError, streamConfigured } from "../stream";
import { checkReply } from "../content-checks-reply";
import { friendlyMessage } from "../api-errors";
import { reportError } from "../monitoring";
import { clientIp } from "../rate-limit";
import { setting } from "../config";
import { CubeError, type CubeViewer } from "./rules";
import { viewerOf } from "./core-server";
import type { CubeDeps } from "./studio-server";

// Shared by the NotesCube routes (app/api/cube/**; owner, 2 Dec 2026), the way lib/media-api.ts serves /api/media: the real Cloudflare
// Stream, who is calling (from the Bearer token and users/{uid}, never from the body), and our errors as responses.
export function cubeDeps(): CubeDeps {
  return {
    stream: {
      configured: streamConfigured(),
      create: createCubeUpload,
      get: async (uid) => {
        const v = await getVideo(uid);
        return v ? { readyToStream: v.readyToStream, duration: v.duration, size: v.size, state: v.status?.state } : null;
      },
      remove: deleteVideo,
    },
    mediaBase: setting("NEXT_PUBLIC_R2_PUBLIC_URL") ?? "",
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
