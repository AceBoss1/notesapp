import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { addComment, listComments } from "@/lib/cube/comments-server";
import { cubeFail, cubeMember, cubeStudioMember, cubeViewer, NO_STORE } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// GET /api/cube/videos/[id]/comments?cursor=… → { comments, next? }  newest first; none on a video made for kids or with comments off.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const limited = await rateLimit(req, "cube-comments-read", clientIp(req), 120, 60);
  if (limited) return limited;
  try {
    return NextResponse.json(await listComments(getAdminDb(), await cubeViewer(req), params.id, req.nextUrl.searchParams.get("cursor")), { headers: NO_STORE });
  } catch (err) {
    return cubeFail(err, "Couldn't load comments");
  }
}

// POST /api/cube/videos/[id]/comments  me { text, parentId? } → { comment }. Content-checked first; 10 a minute, 200 a day.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await cubeStudioMember(req); // as the organisation when they've switched to one (lib/acting-as-server.ts)
    const limited = (await rateLimit(req, "cube-comment", me.uid, 10, 60)) ?? (await rateLimit(req, "cube-comment-day", me.uid, 200, 86_400));
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await addComment(getAdminDb(), me, params.id, { text: body.text, parentId: body.parentId }));
  } catch (err) {
    return cubeFail(err, "Couldn't post your comment");
  }
}
