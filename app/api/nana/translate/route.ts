import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "firebase-admin/auth";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminApp, getAdminDb } from "@/lib/firebase-admin";
import { NanaError } from "@/lib/nana";
import { rateLimit } from "@/lib/rate-limit";
import { aiStatus } from "@/lib/ai-connect";
import { cleanSegments } from "@/lib/translate";
import { translateSegments } from "@/lib/translate-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Translate with Nana (lib/translate.ts). Signed-in members: POST { texts: string[], to } → { texts, kept }: the words a page already
// shows them (a journal's blocks, a ClockIt-Na caption, a NotesDrama episode's lines), in the language they chose. Each piece is kept
// once translated (lib/translate-server.ts), so the next reader in that language is served without a call. Private messages don't
// come here: chats use /api/nana/assist, voice notes /api/nana/voice.
export async function POST(req: NextRequest) {
  try {
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
    const d = token ? await getAuth(getAdminApp()).verifyIdToken(token).catch(() => null) : null;
    if (!d) throw new NanaError("Sign in to translate with Nana.", 401);
    const db = getAdminDb();
    // The hourly limit protects #NotesApp's bill; a member using their own AI account is not limited.
    if (!(await aiStatus(db, d.uid)).connected) {
      const limited = await rateLimit(req, "nana-translate", d.uid, 60, 3600);
      if (limited) return limited;
    }
    const b = await req.json().catch(() => ({}));
    const texts = cleanSegments(b?.texts);
    if (!texts) throw new NanaError("There's nothing to translate, or it's too long to translate at once.");
    const r = await translateSegments(db, d.uid, texts, b?.to, { shared: true });
    return NextResponse.json({ texts: r.texts, kept: r.kept }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof NanaError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't translate that");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
