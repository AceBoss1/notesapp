import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { authed, fail } from "@/lib/moments-api";
import { cleanCaptionPrefs } from "@/lib/caption-prefs";

export const dynamic = "force-dynamic";

// A member's caption choice (lib/caption-prefs.ts; Adams, 18 Dec 2026): how captions look in every NotesApp player that draws its own.
// Kept in userPrefs/{uid}.captions, which only the server reads and writes (firestore.rules: userPrefs is closed to clients).
// GET  → { captions: CaptionPrefs | null }   (null: never chosen; the device's copy or the defaults apply)
// POST { captions } → { captions }           (cleaned; saved as chosen)
export async function GET(req: NextRequest) {
  try {
    const me = await authed(req, "messages");
    const p = (await getAdminDb().doc(`userPrefs/${me.uid}`).get()).data();
    return NextResponse.json({ captions: p?.captions ? cleanCaptionPrefs(p.captions) : null });
  } catch (err) {
    return fail(err, "Couldn't load your caption settings");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await authed(req, "messages");
    const body = await req.json().catch(() => ({}));
    const captions = { ...cleanCaptionPrefs((body as { captions?: unknown }).captions), chosen: true };
    await getAdminDb().doc(`userPrefs/${me.uid}`).set({ uid: me.uid, captions }, { merge: true });
    return NextResponse.json({ captions });
  } catch (err) {
    return fail(err, "Couldn't save your caption settings");
  }
}
