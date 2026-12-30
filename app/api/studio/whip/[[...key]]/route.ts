import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { feedStart, feedStop } from "@/lib/studio-feeds-server";

export const dynamic = "force-dynamic";

// WHIP (RFC 9725): where an app on a phone sends its screen into a Media Studio Pro live (lib/studio-feeds-server.ts). No sign-in: the key is
// for one seat, ends with the live, and can only send a picture backstage.
// POST   application/sdp, "Authorization: Bearer {key}" (or /api/studio/whip/{key} in an app with no box for a key) → 201 and our answer
// DELETE the same address → the picture stops; the seat waits for it to start again
// PATCH  405: our answer already holds every address, so there's nothing to add later.
type Ctx = { params: { key?: string[] } };
const keyOf = (req: NextRequest, ctx: Ctx) => ctx.params.key?.[0] ?? (/^Bearer\s+(\S+)$/i.exec(req.headers.get("authorization") ?? "")?.[1] ?? "");
const say = (status: number, text: string) => new NextResponse(text, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}) } });
const failed = (e: unknown) => {
  if (e instanceof CommunityError) return say(e.status, e.message);
  console.error("[whip]", e instanceof Error ? e.message : e);
  return say(500, "Something went wrong. Start again in a moment.");
};

export async function POST(req: NextRequest, ctx: Ctx) {
  const key = keyOf(req, ctx);
  if (!key) return say(401, "This needs the code from the producer.");
  if (!/^application\/sdp\b/i.test(req.headers.get("content-type") ?? "")) return say(415, "Send application/sdp.");
  const limited = (await rateLimit(req, "whip-ip", clientIp(req), 120, 600)) ?? (await rateLimit(req, "whip", key.slice(0, 40), 40, 600));
  if (limited) return limited;
  try {
    const offer = await req.text();
    if (!offer.startsWith("v=0") || offer.length > 100_000) return say(400, "That isn't an offer we can read.");
    const { answer } = await feedStart(getAdminDb(), key, offer);
    return new NextResponse(answer, { status: 201, headers: { "Content-Type": "application/sdp", Location: ctx.params.key?.length ? `/api/studio/whip/${encodeURIComponent(key)}` : "/api/studio/whip", "Cache-Control": "no-store" } });
  } catch (e) { return failed(e); }
}
export async function DELETE(req: NextRequest, ctx: Ctx) {
  const key = keyOf(req, ctx);
  if (!key) return say(401, "This needs the code from the producer.");
  try { await feedStop(getAdminDb(), key); return new NextResponse(null, { status: 200 }); }
  catch (e) { return failed(e); }
}
export async function OPTIONS() { return new NextResponse(null, { status: 204, headers: { "Accept-Post": "application/sdp" } }); }
export async function PATCH() { return say(405, "Nothing to add."); }
