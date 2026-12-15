import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { deletePlaylist, getPlaylist, renamePlaylist } from "@/lib/cube/playlists-server";
import { cubeFail, cubeMember, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/me/playlists/[id]  me → { playlist, videos }  (only my own: a playlist is private)
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-me", me.uid, 60, 60);
    if (limited) return limited;
    return NextResponse.json(await getPlaylist(getAdminDb(), me, params.id), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load that playlist");
  }
}

// PATCH /api/cube/me/playlists/[id]  me { title } → { playlist }
export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-playlist", me.uid, 30, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await renamePlaylist(getAdminDb(), me, params.id, body.title), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't rename that playlist");
  }
}

// DELETE /api/cube/me/playlists/[id]  me → { deleted: true }
export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-playlist", me.uid, 30, 600);
    if (limited) return limited;
    return NextResponse.json(await deletePlaylist(getAdminDb(), me, params.id), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't delete that playlist");
  }
}
