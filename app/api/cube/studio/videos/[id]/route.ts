import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { removeVideo, saveVideo } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]  me { title?, description?, tags?, category?, visibility?, ageRestricted?, madeForKids?, commentsOff?,
// thumbnail? } → { video }. Only the creator; anyone else gets a 404.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-studio-save", me.uid, 60, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await saveVideo(getAdminDb(), me, params.id, body, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't save the video");
  }
}

// DELETE /api/cube/studio/videos/[id]  me → { removed: true }  deleted at Stream; the record stays as "removed", shown nowhere.
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-studio-save", me.uid, 60, 600);
    if (limited) return limited;
    return NextResponse.json(await removeVideo(getAdminDb(), me, params.id, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't delete the video");
  }
}
