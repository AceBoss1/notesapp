import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { studio } from "@/lib/cube/studio-server";
import { cubeDeps, cubeFail, cubeStudioMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/studio  me → { channel, videos }  my channel (made on first visit) and all my videos, private and unlisted too, with
// dislikes and, for a failed one, failedReason (extra to the contract). Videos still processing are asked about at Stream on the way.
export async function GET(req: NextRequest) {
  try {
    const me = await cubeStudioMember(req);
    const limited = await rateLimit(req, "cube-studio", me.uid, 60, 60);
    if (limited) return limited;
    return NextResponse.json(await studio(getAdminDb(), me, cubeDeps()), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load your studio");
  }
}
