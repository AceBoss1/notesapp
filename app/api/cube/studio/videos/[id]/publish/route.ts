import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { publishVideo } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]/publish  me → { video }. 409 while Stream is still processing it (or if it failed); a content check
// that stops it answers 422 with what was found (lib/content-checks-reply.ts).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-publish", me.uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json(await publishVideo(getAdminDb(), me, params.id, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't publish the video");
  }
}
