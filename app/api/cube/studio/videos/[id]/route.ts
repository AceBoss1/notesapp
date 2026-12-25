import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { removeVideo, saveVideo } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";
import { cubeAiDeps, freshenMeaning } from "@/lib/cube/ai-server";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]  me { title?, description?, tags?, category?, visibility?, ageRestricted?, madeForKids?, commentsOff?,
// thumbnail? } → { video }. Only the creator; anyone else gets a 404.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-studio-save", me.uid, 60, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const out = await saveVideo(getAdminDb(), me, params.id, body, cubeDeps());
    // What the video is about, for smarter search and Up next (lib/cube/ai-server.ts): read again now its words or audience changed.
    await freshenMeaning(getAdminDb(), params.id, cubeAiDeps()).catch(() => false);
    return NextResponse.json(out);
  } catch (err) {
    return cubeFail(err, "Couldn't save the video");
  }
}

// DELETE /api/cube/studio/videos/[id]  me → { removed: true }  deleted at Stream; the record stays as "removed", shown nowhere.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-studio-save", me.uid, 60, 600);
    if (limited) return limited;
    const out = await removeVideo(getAdminDb(), me, params.id, cubeDeps());
    await freshenMeaning(getAdminDb(), params.id, cubeAiDeps()).catch(() => false); // drops it from smarter search
    return NextResponse.json(out);
  } catch (err) {
    return cubeFail(err, "Couldn't delete the video");
  }
}
