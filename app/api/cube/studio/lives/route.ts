import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { scheduleLive } from "@/lib/cube/upcoming-server";
import { goLiveCheck } from "@/lib/profile-lives-server";
import { cubeDeps, cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/studio/lives  me { title, description?, category?, thumbnail, startsAt, visibility? } → { video }: a scheduled live on
// NotesCube with its own page and link (lib/cube/upcoming-server.ts). Whoever may go live on #NotesApp may schedule one.
export async function POST(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-schedule-live", me.uid, 20, 3600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    return NextResponse.json(await scheduleLive(db, me, body, cubeDeps(), await goLiveCheck(db, me.uid)));
  } catch (err) {
    return cubeFail(err, "Couldn't schedule the live");
  }
}
