import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit, clientIp } from "@/lib/rate-limit";
import { completeMediaPost, deleteMediaPost, myMediaReaction, reactMediaPost, updateMediaPost, viewMediaPost } from "@/lib/media-server";
import { mediaCaller, mediaDeps, mediaFail, mediaViewer, mediaWriterGate } from "@/lib/media-api";
import { placeFromHeaders } from "@/lib/visit-places";
import { isBotRequest, viewVisitor } from "@/lib/guest-viewers-server";

export const dynamic = "force-dynamic";

// POST { action: "view" } → counts a view (signed-in viewers once each; signed-out visitors once a day), and says the viewer's reaction
// and the counts.
// POST { action: "complete" } → a video watched to its end (👌 ClockIt-Na ranks by it): { counted }, once per signed-in member.
// POST { action: "react", emoji } → one reaction per member (the same one again takes it back): { reaction, reactions, reactionsCount }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const viewer = await mediaViewer(req);
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (body.action === "react") {
      if (!viewer) return NextResponse.json({ error: "Sign in to react." }, { status: 401 });
      const limited = await rateLimit(req, "media-react", viewer.uid, 120, 600);
      if (limited) return limited;
      return NextResponse.json(await reactMediaPost(db, viewer, params.id, body.emoji));
    }
    if (body.action === "complete") {
      if (!viewer) return NextResponse.json({ counted: false });
      const limited = await rateLimit(req, "media-complete", viewer.uid, 300, 600);
      if (limited) return limited;
      return NextResponse.json({ counted: await completeMediaPost(db, viewer, params.id) });
    }
    const limited = await rateLimit(req, "media-view", viewer?.uid ?? clientIp(req), 300, 600);
    if (limited) return limited;
    // A signed-out visitor's view counts once a day (lib/guest-viewers.ts); crawlers and link previews never count.
    if (viewer || !isBotRequest(req)) await viewMediaPost(db, viewer, params.id, undefined, viewer ? undefined : viewVisitor(req, null), placeFromHeaders((n) => req.headers.get(n)));
    return NextResponse.json({ ok: true, ...(await myMediaReaction(db, viewer, params.id)) });
  } catch (err) {
    return mediaFail(err, "Couldn't do that");
  }
}

// PATCH { title?, caption?, audience?, allowComments?, allowShares?, allowGifts?, allowDownloads?, pinned? } → { post } (the owner only)
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await mediaCaller(req, true, true);
    await mediaWriterGate(me, params.id);
    const body = await req.json().catch(() => ({}));
    return NextResponse.json({ post: await updateMediaPost(getAdminDb(), me, params.id, body, mediaDeps()) });
  } catch (err) {
    return mediaFail(err, "Couldn't save that");
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await mediaCaller(req, true, true);
    await mediaWriterGate(me, params.id);
    await deleteMediaPost(getAdminDb(), me.uid, params.id, mediaDeps());
    return NextResponse.json({ ok: true });
  } catch (err) {
    return mediaFail(err, "Couldn't delete the post");
  }
}
