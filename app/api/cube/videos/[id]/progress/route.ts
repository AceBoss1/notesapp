import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { progress } from "@/lib/cube/watch-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/progress  me { positionSec } → { ok: true }. Private history; nothing is written while history is paused.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-progress", me.uid, 240, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await progress(getAdminDb(), me, params.id, body.positionSec));
  } catch (err) {
    return cubeFail(err, "Couldn't save your place");
  }
}
