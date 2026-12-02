import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { library } from "@/lib/cube/watch-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/me/library?list=history|liked|watch-later  me → { videos } (history also says historyPaused, extra to the contract)
export async function GET(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-me", me.uid, 60, 60);
    if (limited) return limited;
    return NextResponse.json(await library(getAdminDb(), me, req.nextUrl.searchParams.get("list")), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load your library");
  }
}
