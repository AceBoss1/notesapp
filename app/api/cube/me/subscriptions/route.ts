import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { mySubscriptions } from "@/lib/cube/channels-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/me/subscriptions  me → { channels, videos }  the latest public videos from the channels I subscribe to
export async function GET(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-me", me.uid, 60, 60);
    if (limited) return limited;
    return NextResponse.json(await mySubscriptions(getAdminDb(), me), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load your subscriptions");
  }
}
