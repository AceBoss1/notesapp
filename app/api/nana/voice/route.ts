import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { NanaError } from "@/lib/nana";
import { rateLimit } from "@/lib/rate-limit";
import { voiceNoteWords, voiceWordsReady } from "@/lib/voice-note-server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET → { ready }: whether voice notes can be written down here (no key details).
export async function GET() {
  return NextResponse.json({ ready: voiceWordsReady() }, { headers: { "Cache-Control": "public, max-age=300" } });
}

// POST form-data { cid, mid, i, mode: transcript | en | pcm | yo | ig | ha | sw | lg | fr, audio (16 kHz mono WAV, only when there is
// no transcript yet) } → { text, transcript }: a voice note in words, and Translate with Nana, for the people in that conversation.
export async function POST(req: NextRequest) {
  try {
    const me = await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
    if (!me) throw new NanaError("Sign in first.", 401);
    const limited = await rateLimit(req, "nana-voice", me.uid, 20, 600);
    if (limited) return limited;
    const f = await req.formData();
    const audio = f.get("audio");
    const wav = audio instanceof Blob && audio.size ? (audio.size > 4.4 * 1024 * 1024 ? null : await audio.arrayBuffer()) : null;
    return NextResponse.json(await voiceNoteWords(getAdminDb(), me.uid, { cid: String(f.get("cid") ?? ""), mid: String(f.get("mid") ?? ""), i: Number(f.get("i")), mode: f.get("mode"), wav }), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof NanaError) return NextResponse.json({ error: err.message }, { status: err.status });
    const fm = friendlyMessage(err, "Couldn't do that with the voice note");
    return NextResponse.json({ error: fm.message }, { status: fm.status });
  }
}
