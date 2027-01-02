import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { cancelReplace, startReplace } from "@/lib/cube/replace-server";
import { cubeDeps, cubeFail, cubeStudioMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// Replace video (lib/cube/replace-server.ts). The link stays the same.
// POST   me { durationSec, size, contentType, notify } → { uploadUrl, protocol, video }: send the new file to uploadUrl as the upload page does
//        ("basic" / "tus" to Stream; "put" for audio, then POST …/replace/finish). The studio list moves it along until it swaps in.
// DELETE me → { video }: drop the new file; the old one stays.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    const limited = await rateLimit(req, "cube-upload", me.uid, 10, 3600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await startReplace(getAdminDb(), me, params.id, body ?? {}, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't start replacing the video");
  }
}

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req, params.id);
    return NextResponse.json(await cancelReplace(getAdminDb(), me, params.id, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't cancel the replacement");
  }
}
