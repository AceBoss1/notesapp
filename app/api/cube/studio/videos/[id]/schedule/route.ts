import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { reschedule } from "@/lib/cube/upcoming-server";
import { cubeFail, cubeStudioMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]/schedule  me { startsAt } | { now: true } → { video }: move a premiere or scheduled live (people with a
// reminder are told), or release a premiere now (lib/cube/upcoming-server.ts).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-schedule", me.uid, 30, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await reschedule(getAdminDb(), me, params.id, { startsAt: body.startsAt, now: body.now }));
  } catch (err) {
    return cubeFail(err, "Couldn't change the time");
  }
}
