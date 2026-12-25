import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { checkReply } from "@/lib/content-checks-reply";
import { friendlyMessage } from "@/lib/api-errors";
import { MediaCommentError } from "@/lib/media-comments";
import { actingFor, ActingError } from "@/lib/acting-as-server";
import { addMediaComment, likeMediaComment, mediaCommentThread, removeMediaComment, type CommentViewer } from "@/lib/media-comments-server";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

// Comments on a Media post, which is where 👌 ClockIt-Na's comments live (lib/media-comments.ts). Who is asking comes from the
// Bearer token and users/{uid}, never from the body.
async function viewerOf(req: NextRequest): Promise<CommentViewer | null> {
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
  if (err instanceof MediaCommentError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
}

// GET ?cursor=… → { thread }: the comments (newest first), the count, and whether I may comment.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const viewer = await viewerOf(req);
    const limited = await rateLimit(req, "media-comments", viewer?.uid ?? clientIp(req), 120, 60);
    if (limited) return limited;
    return NextResponse.json({ thread: await mediaCommentThread(getAdminDb(), viewer, params.id, req.nextUrl.searchParams.get("cursor")) }, { headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't load the comments");
  }
}

// POST { action: "comment", text, parentId? } → { comment, commentsCount }: content-checked first; 10 a minute, 200 a day
// POST { action: "like", commentId, on, notice? } → { liked, likes }: notice is the notification it was tapped on, if it was
// POST { action: "remove", commentId } → { commentsCount }: the comment's author or the post's creator
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const self = await viewerOf(req);
    if (!self) return NextResponse.json({ error: "Sign in to comment." }, { status: 401, headers: NO_STORE });
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    // Switched to an organisation they help run (lib/acting-as-server.ts): the comment is the organisation's. A child or suspended
    // member stays themself, so the rules that stop them still apply.
    const a = self.kid || self.suspended ? null : await actingFor(db, req, self.uid).catch((e) => { throw e instanceof ActingError ? new MediaCommentError(e.status, e.message) : e; });
    const viewer: CommentViewer = a ? { uid: a.uid, username: a.username, kid: false, suspended: false, emailVerified: self.emailVerified } : self;
    if (body.action === "comment") {
      const limited = (await rateLimit(req, "media-comment", viewer.uid, 10, 60)) ?? (await rateLimit(req, "media-comment-day", viewer.uid, 200, 86_400));
      if (limited) return limited;
      return NextResponse.json(await addMediaComment(db, viewer, params.id, { text: body.text, parentId: body.parentId }), { headers: NO_STORE });
    }
    if (body.action === "like") {
      const limited = await rateLimit(req, "media-comment-like", viewer.uid, 60, 60);
      if (limited) return limited;
      return NextResponse.json(await likeMediaComment(db, viewer, params.id, body.commentId, body.on, body.notice, self.uid), { headers: NO_STORE });
    }
    if (body.action === "remove") return NextResponse.json(await removeMediaComment(db, viewer, params.id, body.commentId), { headers: NO_STORE });
    return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
