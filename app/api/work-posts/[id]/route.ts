import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { addWorkComment, deleteWorkPost, removeWorkComment, toggleWorkLike, workPostMine, workPostThread } from "@/lib/work-posts-server";
import { NO_STORE, failWork, workViewer } from "@/lib/work-posts-api";

export const dynamic = "force-dynamic";
type P = { params: { id: string } };

// GET → { thread }: the post, its likes, its comments (newest first, ?cursor= for more) and whether I may react. ?mine=1 → { mine } only.
export async function GET(req: NextRequest, { params }: P) {
  try {
    const viewer = await workViewer(req);
    const limited = await rateLimit(req, "work-thread", viewer?.uid ?? clientIp(req), 240, 60);
    if (limited) return limited;
    const q = req.nextUrl.searchParams;
    if (q.get("mine")) return NextResponse.json({ mine: await workPostMine(getAdminDb(), viewer, params.id) }, { headers: NO_STORE });
    return NextResponse.json({ thread: await workPostThread(getAdminDb(), viewer, params.id, q.get("cursor")) }, { headers: NO_STORE });
  } catch (err) {
    return failWork(err, "Couldn't load that post");
  }
}

// POST { action: "like" } → { liked, likes } (the same again takes it back)
// POST { action: "comment", text, parentId? } → { comment, commentsCount }: content-checked first; 10 a minute, 200 a day
// POST { action: "remove", commentId } → { commentsCount }: the comment's author or the post's owner
// POST { action: "delete" } → { ok }: the owner deletes the post
export async function POST(req: NextRequest, { params }: P) {
  try {
    const viewer = await workViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to like or comment." }, { status: 401, headers: NO_STORE });
    const b = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (b.action === "like") {
      const limited = await rateLimit(req, "work-like", viewer.uid, 60, 60);
      if (limited) return limited;
      return NextResponse.json(await toggleWorkLike(db, viewer, params.id), { headers: NO_STORE });
    }
    if (b.action === "comment") {
      const limited = (await rateLimit(req, "work-comment", viewer.uid, 10, 60)) ?? (await rateLimit(req, "work-comment-day", viewer.uid, 200, 86_400));
      if (limited) return limited;
      return NextResponse.json(await addWorkComment(db, viewer, params.id, { text: b.text, parentId: b.parentId }), { headers: NO_STORE });
    }
    if (b.action === "remove") return NextResponse.json(await removeWorkComment(db, viewer, params.id, b.commentId), { headers: NO_STORE });
    if (b.action === "delete") { await deleteWorkPost(db, viewer, params.id); return NextResponse.json({ ok: true }, { headers: NO_STORE }); }
    return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: NO_STORE });
  } catch (err) {
    return failWork(err, "Couldn't do that");
  }
}
