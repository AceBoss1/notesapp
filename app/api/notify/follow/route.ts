import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { tellFollows } from "@/lib/clockit-notices-server";

export const dynamic = "force-dynamic";

// POST { usernames } after the browser records follows (lib/follows.ts sends several at once): the server checks each follow is there and
// tells the person followed, once a day at most from the same follower.
export async function POST(req: NextRequest) {
  let uid: string;
  try { uid = (await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""))).uid; } catch { return NextResponse.json({ error: "Sign in first." }, { status: 401 }); }
  const limited = await rateLimit(req, "follow-notify", uid, 30, 60);
  if (limited) return limited;
  const { usernames } = (await req.json().catch(() => ({}))) as { usernames?: unknown };
  try { return NextResponse.json({ sent: await tellFollows(getAdminDb(), { uid }, usernames) }); }
  catch (err) { console.error("[notify/follow]", err); return NextResponse.json({ error: "Couldn't send that." }, { status: 500 }); }
}
