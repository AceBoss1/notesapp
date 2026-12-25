import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { publishVideo } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";
import { cubeAiDeps, freshenMeaning } from "@/lib/cube/ai-server";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]/publish  me { startsAt? } → { video }; with startsAt, a premiere (lib/cube/upcoming-server.ts). 409 while Stream is still processing it (or if it failed); a content check
// that stops it answers 422 with what was found (lib/content-checks-reply.ts).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-publish", me.uid, 30, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const out = await publishVideo(getAdminDb(), me, params.id, cubeDeps(), new Date(), { startsAt: body?.startsAt });
    // What the video is about, for smarter search and Up next (lib/cube/ai-server.ts): read again now its words or audience changed.
    await freshenMeaning(getAdminDb(), params.id, cubeAiDeps()).catch(() => false);
    return NextResponse.json(out);
  } catch (err) {
    return cubeFail(err, "Couldn't publish the video");
  }
}
