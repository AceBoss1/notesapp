import { NextRequest, NextResponse } from "next/server";
import { checkReply } from "@/lib/content-checks-reply";
import { getAdminDb, verifyAdminRequest, verifySignedInRequest } from "@/lib/firebase-admin";
import { friendlyMessage } from "@/lib/api-errors";
import { rateLimit } from "@/lib/rate-limit";
import { CommentError, postComment } from "@/lib/comments-server";
import { turnstileGate, withoutTurnstile } from "@/lib/turnstile-server";
import { actingFor, ActingError } from "@/lib/acting-as-server";

export const dynamic = "force-dynamic";

// POST { noteId, content, parentCommentId?, asBrand?, turnstileToken? } → { id }. Comments are written here, not by browsers (lib/comments-server.ts):
// the name and picture come from the account, and the bells to the journal's author, the person replied to and anyone @mentioned
// go out from here.
export async function POST(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  let uid: string;
  try { uid = (await verifySignedInRequest(token)).uid; } catch { return NextResponse.json({ error: "Sign in to comment." }, { status: 401 }); }
  const limited = await rateLimit(req, "comments", uid, 10, 60);
  if (limited) return limited;
  try {
    const raw = await req.json().catch(() => ({}));
    // The "are you a person" check, when it's on (lib/turnstile-server.ts).
    const bot = await turnstileGate(req, raw);
    if (bot) return bot;
    const body = withoutTurnstile(raw);
    const canModerate = body?.asBrand === true ? await verifyAdminRequest(token, "moderation").then(() => true, () => false) : false;
    const db = getAdminDb();
    // Switched to an organisation (lib/acting-as-server.ts): the comment goes out in its name. The brand switch wins for moderators.
    const acting = canModerate ? null : await actingFor(db, req, uid);
    return NextResponse.json(await postComment(db, uid, body, canModerate, acting));
  } catch (err) {
    const cc = checkReply(err);
    if (cc) return cc;
    if (err instanceof ActingError) return NextResponse.json({ error: err.message }, { status: err.status });
    if (err instanceof CommentError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't post your comment");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
