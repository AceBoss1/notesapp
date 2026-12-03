import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { getChannel } from "@/lib/cube/channels-server";
import { cubeFail, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/channels/[username]?cursor=… → { channel, videos, next?, me? }
export async function GET(req: NextRequest, { params }: { params: { username: string } }) {
  const limited = await rateLimit(req, "cube-channel", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    return NextResponse.json(await getChannel(getAdminDb(), await cubeViewer(req), decodeURIComponent(params.username), req.nextUrl.searchParams.get("cursor")), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load the channel");
  }
}
