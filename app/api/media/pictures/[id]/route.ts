import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { checkReply } from "@/lib/content-checks-reply";
import { friendlyMessage } from "@/lib/api-errors";
import { setting } from "@/lib/config";
import { PictureReactionError } from "@/lib/picture-reactions";
import { addPictureComment, pictureThread, removePictureComment, togglePictureLike, type PictureViewer } from "@/lib/picture-reactions-server";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };
const mediaBase = () => setting("NEXT_PUBLIC_R2_PUBLIC_URL") ?? "";

// Likes and comments on a profile picture (lib/picture-reactions.ts). [id] is a profilePictures id, or "u:<uid>" for a member's
// picture now. Who is asking comes from the Bearer token and users/{uid}, never from the body.
async function viewerOf(req: NextRequest): Promise<PictureViewer | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const me = await verifySignedInRequest(token).catch(() => null);
  if (!me) return null;
  const u = (await getAdminDb().doc(`users/${me.uid}`).get()).data();
  return { uid: me.uid, username: String(u?.username ?? ""), kid: u?.kid === true, suspended: u?.suspended === true, emailVerified: me.emailVerified === true };
}

function fail(err: unknown, fallback: string): NextResponse {
  const cc = checkReply(err);
  if (cc) return cc;
  if (err instanceof PictureReactionError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
}

// GET ?cursor=… → { thread }: the likes, whether I liked it, the comments (newest first) and whether I may react.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const viewer = await viewerOf(req);
    const limited = await rateLimit(req, "picture-thread", viewer?.uid ?? clientIp(req), 120, 60);
    if (limited) return limited;
    return NextResponse.json({ thread: await pictureThread(getAdminDb(), viewer, decodeURIComponent(params.id), req.nextUrl.searchParams.get("cursor"), mediaBase()) }, { headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't load the comments");
  }
}

// POST { action: "like" } → { id, liked, likes } (the same again takes it back)
// POST { action: "comment", text, parentId? } → { comment, commentsCount }: content-checked first; 10 a minute, 200 a day
// POST { action: "remove", commentId } → { commentsCount }: the comment's author or the picture's owner
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const viewer = await viewerOf(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to like or comment." }, { status: 401, headers: NO_STORE });
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    const ref = decodeURIComponent(params.id);
    if (body.action === "like") {
      const limited = await rateLimit(req, "picture-like", viewer.uid, 60, 60);
      if (limited) return limited;
      return NextResponse.json(await togglePictureLike(db, viewer, ref, mediaBase()), { headers: NO_STORE });
    }
    if (body.action === "comment") {
      const limited = (await rateLimit(req, "picture-comment", viewer.uid, 10, 60)) ?? (await rateLimit(req, "picture-comment-day", viewer.uid, 200, 86_400));
      if (limited) return limited;
      return NextResponse.json(await addPictureComment(db, viewer, ref, { text: body.text, parentId: body.parentId }, mediaBase()), { headers: NO_STORE });
    }
    if (body.action === "remove") return NextResponse.json(await removePictureComment(db, viewer, ref, body.commentId, mediaBase()), { headers: NO_STORE });
    return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
