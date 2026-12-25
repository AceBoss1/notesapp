import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { finishAudioUpload } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]/finish  me → { video }. Audio only, after both presigned PUTs (the file and its cover): checks they
// arrived at the sizes promised and the file starts like audio, then the upload is "ready" to publish. 409 while a file is still missing.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-finish", me.uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json(await finishAudioUpload(getAdminDb(), me, params.id, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't finish the upload");
  }
}
