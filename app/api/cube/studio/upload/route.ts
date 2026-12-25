import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { startAudioUpload, startUpload } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/upload  me { title, durationSec, size, contentType } → { videoId, uploadUrl, protocol }
// protocol (extra to the contract): "basic" up to 200 MB, a form post of the file to uploadUrl (field "file"), as Media does; "tus" for
// bigger files, a resumable upload to uploadUrl with a tus client. Then POST …/studio/videos/[id] with the details and …/publish.
// 503 when Cloudflare Stream isn't set up on this server (local, CI).
// Audio: { kind: "audio", title, durationSec, size, contentType, coverType, coverSize } → { videoId, uploadUrl, coverUrl }: PUT the file
// to uploadUrl and the cover to coverUrl (each with its Content-Type), then POST …/studio/videos/[id]/finish.
export async function POST(req: NextRequest) {
  try {
    const me = await cubeStudioMember(req);
    const limited = await rateLimit(req, "cube-upload", me.uid, 10, 3600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const start = body?.kind === "audio" ? startAudioUpload : startUpload;
    return NextResponse.json(await start(getAdminDb(), me, body, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't start the upload");
  }
}
