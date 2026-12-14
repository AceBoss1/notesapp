import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { checkReply } from "@/lib/content-checks-reply";
import { friendlyMessage } from "@/lib/api-errors";
import { DramaReactionError } from "@/lib/drama-reactions";
import { addDramaComment, dramaComments, dramaReactionSummary, reactToDrama, removeDramaComment, type DramaViewer } from "@/lib/drama-reactions-server";

export const dynamic = "force-dynamic";
const NO_STORE = { "Cache-Control": "no-store" };

// Reactions and comments on NotesDrama cover pages (ep 0) and episodes (ep 1, 2, …): lib/drama-reactions.ts. Who is asking comes from
// the Bearer token and users/{uid}, never from the body.
async function viewerOf(req: NextRequest): Promise<DramaViewer | null> {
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
  if (err instanceof DramaReactionError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
}
const epOf = (v: unknown) => (v === null || v === undefined || v === "" ? NaN : Number(v));

// GET ?series=<id> → { summary }: the counts for the cover page and every episode, and my own reactions.
// GET ?series=<id>&ep=<n>&comments=1&cursor=… → { thread }: one page's comments, newest first.
export async function GET(req: NextRequest) {
  try {
    const viewer = await viewerOf(req);
    const limited = await rateLimit(req, "drama-reactions", viewer?.uid ?? clientIp(req), 120, 60);
    if (limited) return limited;
    const sp = req.nextUrl.searchParams;
    const db = getAdminDb();
    if (sp.get("comments")) return NextResponse.json({ thread: await dramaComments(db, viewer, sp.get("series"), epOf(sp.get("ep")), sp.get("cursor")) }, { headers: NO_STORE });
    return NextResponse.json({ summary: await dramaReactionSummary(db, viewer, sp.get("series")) }, { headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't load the reactions");
  }
}

// POST { series, ep, action: "react", emoji } → the page's counts (the same reaction again takes it back)
// POST { series, ep, action: "comment", text, parentId? } → { comment, commentsCount }: content-checked first; 10 a minute, 200 a day
// POST { series, ep, action: "remove", commentId } → { commentsCount }: the comment's author or the drama's creator
export async function POST(req: NextRequest) {
  try {
    const viewer = await viewerOf(req);
    if (!viewer) return NextResponse.json({ error: "Sign in to react or comment." }, { status: 401, headers: NO_STORE });
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    const ep = epOf(body.ep);
    if (body.action === "react") {
      const limited = await rateLimit(req, "drama-react", viewer.uid, 60, 60);
      if (limited) return limited;
      return NextResponse.json({ target: await reactToDrama(db, viewer, body.series, ep, body.emoji) }, { headers: NO_STORE });
    }
    if (body.action === "comment") {
      const limited = (await rateLimit(req, "drama-comment", viewer.uid, 10, 60)) ?? (await rateLimit(req, "drama-comment-day", viewer.uid, 200, 86_400));
      if (limited) return limited;
      return NextResponse.json(await addDramaComment(db, viewer, body.series, ep, { text: body.text, parentId: body.parentId }), { headers: NO_STORE });
    }
    if (body.action === "remove") return NextResponse.json(await removeDramaComment(db, viewer, body.series, ep, body.commentId), { headers: NO_STORE });
    return NextResponse.json({ error: "Unknown action." }, { status: 400, headers: NO_STORE });
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
