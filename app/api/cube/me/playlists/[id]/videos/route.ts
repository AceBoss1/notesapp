import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { setInPlaylist } from "@/lib/cube/playlists-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/me/playlists/[id]/videos  me { videoId, saved } → { saved, count }
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-later", me.uid, 120, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await setInPlaylist(getAdminDb(), me, params.id, { videoId: body.videoId, saved: body.saved }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
