import { NextRequest, NextResponse } from "next/server";
import { cachedMixPage } from "@/lib/feed-mix-server";
import { cleanBefore } from "@/lib/feed-mix";
import { friendlyMessage } from "@/lib/api-errors";

export const dynamic = "force-dynamic";

// GET ?before=<ISO> → { items, next }: one page of the mixed feed (lib/feed-mix.ts): NotesDrama, ClockIt-Na, Media pictures, NotesCube,
// Notes Live, events, Notes Market and Notes Academy, newest first. Public posts only and the same for everyone, so it is CDN-cached
// like /api/public/notes; the feed keeps what each reader follows in their browser.
export async function GET(req: NextRequest) {
  try {
    const before = cleanBefore(req.nextUrl.searchParams.get("before"));
    const page = await cachedMixPage(before ?? "");
    return NextResponse.json(page, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=900" } });
  } catch (err) {
    const { message, status } = friendlyMessage(err);
    return NextResponse.json({ error: message }, { status });
  }
}
