import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { setReminder } from "@/lib/cube/upcoming-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/remind  me { on: boolean } → { reminded, reminders }: a bell (and a push) before a premiere or scheduled live
// starts (lib/cube/upcoming-server.ts).
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-remind", me.uid, 60, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await setReminder(getAdminDb(), me, params.id, body.on));
  } catch (err) {
    return cubeFail(err, "Couldn't set the reminder");
  }
}
