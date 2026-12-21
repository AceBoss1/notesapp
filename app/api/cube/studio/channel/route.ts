import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { saveChannel } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/channel  me { about?, banner?, bannerStyle?, links?, brandName?, brandLogo? } → { channel }. Name, picture and ✔ come from the #NotesApp profile.
export async function POST(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-studio-save", me.uid, 60, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await saveChannel(getAdminDb(), me, body, cubeDeps()));
  } catch (err) {
    return cubeFail(err, "Couldn't save your channel");
  }
}
