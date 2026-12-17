import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { likeComment } from "@/lib/cube/comments-server";
import { cubeFail, cubeMember } from "@/lib/cube/api";

export const dynamic = "force-dynamic";

// POST /api/cube/videos/[id]/comments/[commentId]/like  me { liked: boolean } → { likes, liked }
export async function POST(req: NextRequest, { params }: { params: { id: string; commentId: string } }) {
  try {
    const me = await cubeMember(req);
    const limited = await rateLimit(req, "cube-comment-like", me.uid, 120, 600);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await likeComment(getAdminDb(), me, params.id, params.commentId, body.liked));
  } catch (err) {
    return cubeFail(err, "Couldn't save that");
  }
}
