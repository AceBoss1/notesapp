import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createWorkPost, workOffer, workPostsOf } from "@/lib/work-posts-server";
import { NO_STORE, failWork, workViewer } from "@/lib/work-posts-api";

export const dynamic = "force-dynamic";

// GET ?u=<username> → { posts }: a member's work news, newest first, for their profile.
// GET ?offer=1&title=…&org=… → { card }: the card for a role saved on my profile, for the preview; an error when I can't post it.
export async function GET(req: NextRequest) {
  try {
    const viewer = await workViewer(req);
    const limited = await rateLimit(req, "work-posts", viewer?.uid ?? clientIp(req), 120, 60);
    if (limited) return limited;
    const q = req.nextUrl.searchParams;
    if (q.get("offer")) {
      if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: NO_STORE });
      return NextResponse.json(await workOffer(getAdminDb(), viewer, { title: q.get("title") ?? "", org: q.get("org") ?? "" }), { headers: NO_STORE });
    }
    return NextResponse.json({ posts: await workPostsOf(getAdminDb(), viewer, q.get("u")) }, { headers: NO_STORE });
  } catch (err) {
    return failWork(err, "Couldn't load that");
  }
}

// POST { kind, title, org, words? } → { id, href }: the role must be on my profile; content-checked first.
export async function POST(req: NextRequest) {
  try {
    const viewer = await workViewer(req);
    if (!viewer) return NextResponse.json({ error: "Sign in first." }, { status: 401, headers: NO_STORE });
    const limited = await rateLimit(req, "work-post", viewer.uid, 10, 3600);
    if (limited) return limited;
    const b = await req.json().catch(() => ({}));
    return NextResponse.json(await createWorkPost(getAdminDb(), viewer, { kind: b.kind, title: b.title, org: b.org, words: b.words }), { headers: NO_STORE });
  } catch (err) {
    return failWork(err, "Couldn't post it");
  }
}
