import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { CommunityError } from "@/lib/community-server";
import { crowdComment } from "@/lib/crowd-comments-server";
import { CROWD_COMMENT_EVERY_S } from "@/lib/crowd-comments";
import { crowdBeat, crowdLike, crowdView, onNow, opensOnPage, tickTube } from "@/lib/crowd-server";
import { TUBE_CROWD, crowdPlace } from "@/lib/crowd-tube";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// The crowd page's two small calls (lib/crowd-server.ts). No sign-in; nothing about the visitor is kept.
//   GET ?id=            → the same words as the live's now.json in the bucket, for a browser that couldn't read it there. One answer is
//                         shared by everyone for a few seconds (Vercel's cache), so a crowd asking costs one read.
//   GET ?on=1           → the lives on now, as live/on.json has them, for the election's own page
//   POST { action: "door", id }, signed in → { page }: whether this live's link opens on that page for them, or in the live
//   POST { action: "comment", id, text, src? }, signed in → their comment, into the live's own chat (lib/crowd-comments.ts)
//   POST { action: "like", sample } → a like on the pages that show YouTube's player
//   POST { id, sample, place? } → "still watching": one page in `sample` says so once a minute (id "_election": playing YouTube's player; place:
//                         on NotesCube or ClockIt-Na)
const fail = (err: unknown) => {
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, "Couldn't open the live");
  return NextResponse.json({ error: f.message }, { status: f.status });
};
export async function GET(req: NextRequest) {
  try {
    if (req.nextUrl.searchParams.get("on")) return NextResponse.json(await onNow(getAdminDb()), { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" } });
    return NextResponse.json(await crowdView(getAdminDb(), req.nextUrl.searchParams.get("id")), { headers: { "Cache-Control": "public, max-age=0, s-maxage=5, stale-while-revalidate=30" } });
  } catch (err) { return fail(err); }
}
export async function POST(req: NextRequest) {
  try {
    // Many phones share one address on a mobile network, so this only stops a script; past it, a beat is simply not counted.
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const limited = await rateLimit(req, b.action === "door" ? "crowd-door" : b.action === "comment" ? "crowd-say" : b.action === "like" ? "crowd-like" : "crowd-beat", clientIp(req), 60, 60);
    if (limited) return limited;
    if (b.action === "door") {
      const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
      return NextResponse.json(me ? await opensOnPage(getAdminDb(), me.uid, b.id) : { page: false }, { headers: { "Cache-Control": "no-store" } });
    }
    if (b.action === "comment") {
      const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
      if (!me) return NextResponse.json({ error: "Sign in to comment." }, { status: 401 });
      if (await rateLimit(req, "crowd-comment", me.uid, 1, CROWD_COMMENT_EVERY_S)) return NextResponse.json({ error: `You can comment once every ${CROWD_COMMENT_EVERY_S} seconds.` }, { status: 429 });
      return NextResponse.json(await crowdComment(getAdminDb(), me.uid, b.id, b.text, b.src), { headers: { "Cache-Control": "no-store" } });
    }
    if (b.action === "like") return NextResponse.json(await crowdLike(getAdminDb(), b.sample), { headers: { "Cache-Control": "no-store" } });
    const counted = await crowdBeat(getAdminDb(), b.id, b.sample, new Date(), crowdPlace(b.place));
    if (b.id === TUBE_CROWD) await tickTube(getAdminDb()).catch((e) => console.error("[crowd] youtube numbers", e));
    return NextResponse.json(counted, { headers: { "Cache-Control": "no-store" } });
  } catch (err) { return fail(err); }
}
