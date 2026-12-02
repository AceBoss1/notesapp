import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { subscribe } from "@/lib/cube/channels-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/channels/[username]/subscribe  me { subscribed, bell? } → { subscribed, bell, subscribers }
export async function POST(req: NextRequest, { params }: { params: { username: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-subscribe", me.uid, 60, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await subscribe(getAdminDb(), me, decodeURIComponent(params.username), { subscribed: body.subscribed, bell: body.bell }));
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
