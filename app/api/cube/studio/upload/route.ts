import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { startUpload } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/upload  me { title, durationSec, size, contentType } → { videoId, uploadUrl, protocol }
// protocol (extra to the contract): "basic" up to 200 MB, a form post of the file to uploadUrl (field "file"), as Media does; "tus" for
// bigger files, a resumable upload to uploadUrl with a tus client. Then POST …/studio/videos/[id] with the details and …/publish.
// 503 when Cloudflare Stream isn't set up on this server (local, CI).
export async function POST(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-upload", me.uid, 10, 3600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await startUpload(getAdminDb(), me, body, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't start the upload");
  }
}
