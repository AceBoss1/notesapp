import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { like } from "@/lib/cube/watch-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/like  me { value: 1 | -1 | 0 } → { likes, like }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-like", me.uid, 120, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await like(getAdminDb(), me, params.id, body.value));
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
