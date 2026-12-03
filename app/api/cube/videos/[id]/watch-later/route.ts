import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { watchLater } from "@/lib/cube/watch-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/watch-later  me { saved } → { saved }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-later", me.uid, 120, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await watchLater(getAdminDb(), me, params.id, body.saved));
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
