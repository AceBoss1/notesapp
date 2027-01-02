import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { finishAudioReplace } from "@/lib/cube/replace-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/videos/[id]/replace/finish  me → { video }. Audio only, after the new file's PUT: checks it and swaps it in on the
// same link (lib/cube/replace-server.ts). 409 while the file is still missing.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-finish", me.uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json(await finishAudioReplace(getAdminDb(), me, params.id, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't finish replacing the audio");
  }
}
