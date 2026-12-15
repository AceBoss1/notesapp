import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { createPlaylist, myPlaylists } from "@/lib/cube/playlists-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/me/playlists?video=…  me → { playlists }  (my own playlists; with video, whether it is in each: the Save list)
export async function GET(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-me", me.uid, 60, 60);
    if (limited) return limited;
    return NextResponse.json(await myPlaylists(getAdminDb(), me, req.nextUrl.searchParams.get("video") ?? undefined), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load your playlists");
  }
}

// POST /api/cube/me/playlists  me { title, videoId? } → { playlist }
export async function POST(req: NextRequest) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-playlist", me.uid, 30, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await createPlaylist(getAdminDb(), me, { title: body.title, videoId: body.videoId }), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't make that playlist");
  }
}
