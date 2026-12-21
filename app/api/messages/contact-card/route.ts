import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { contactCardFor } from "@/lib/contact-card-server";
import { SITE_URL } from "@/lib/host";
import { authed, fail } from "@/lib/moments-api";
import { cacheGet, cacheSet } from "@/lib/shared-store";

export const dynamic = "force-dynamic";

// GET ?uid= → { card } for a contact card in a chat (lib/contact-card.ts): read from the public profile when it's drawn, so it shows their
// latest role and links. null when the profile can't be shown (gone, suspended). Kept for 2 minutes.
export async function GET(req: NextRequest) {
  try {
    await authed(req, "messages");
    const uid = req.nextUrl.searchParams.get("uid") ?? "";
    const key = `contact-card:${uid}`;
    const hit = await cacheGet<{ card: unknown }>(key);
    if (hit) return NextResponse.json(hit);
    const card = await contactCardFor(getAdminDb(), uid, SITE_URL).catch(() => null);
    await cacheSet(key, { card }, 120);
    return NextResponse.json({ card }, { headers: { "Cache-Control": "private, max-age=60" } });
  } catch (err) {
    return fail(err, "Couldn't read that contact card");
  }
}
