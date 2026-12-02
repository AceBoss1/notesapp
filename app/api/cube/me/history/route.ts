import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { clearHistory, setHistoryPaused } from "@/lib/cube/watch-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// DELETE /api/cube/me/history  me → { cleared }  every row of my watch history, gone.
export async function DELETE(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-history", me.uid, 20, 600);
    if (limited) return limited;
    return NextResponse.json(await clearHistory(getAdminDb(), me));
  } catch (err) {
    return cubeFail(err, "Couldn't clear your history");
  }
}

// POST /api/cube/me/history  me { paused } → { paused }  pause (or resume) history. Extra to the contract: the "can be paused" it promises.
export async function POST(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-history", me.uid, 20, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await setHistoryPaused(getAdminDb(), me, body.paused));
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
