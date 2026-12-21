import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { authed, fail } from "@/lib/moments-api";
import { NanaError } from "@/lib/nana";
import { rateLimit } from "@/lib/rate-limit";
import { aiStatus } from "@/lib/ai-connect";
import { cleanRequest } from "@/lib/chat-translate";
import { translateChatMessages } from "@/lib/chat-translate-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Translate messages in a chat (lib/chat-translate.ts): POST { messageIds, to } → { texts: { [messageId]: translation } }. Only someone in
// the chat; only the other people's messages; each translation is kept on its message, so it's asked for once.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await authed(req, "messages");
    const db = getAdminDb();
    // The hourly limit protects #NotesApp's bill; a member using their own AI account is not limited.
    if (!(await aiStatus(db, me.uid)).connected) {
      const limited = await rateLimit(req, "chat-translate", me.uid, 60, 3600);
      if (limited) return limited;
    }
    const b = cleanRequest(await req.json().catch(() => ({})));
    if (!b) return NextResponse.json({ error: "Choose a language and the messages to translate." }, { status: 400 });
    const r = await translateChatMessages(db, me.uid, params.id, b.ids, b.to);
    return NextResponse.json({ texts: r.texts }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof NanaError) return NextResponse.json({ error: err.message }, { status: err.status });
    return fail(err, "Couldn't translate the messages");
  }
}
