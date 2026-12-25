import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { friendlyMessage } from "@/lib/api-errors";
import { MessageError } from "@/lib/messages-server";
import { sendGuestMessage } from "@/lib/chat-button-server";

export const dynamic = "force-dynamic";

// POST { name, phone, text, page? } → a visitor who isn't signed in sends the account a message from its NotesChat button
// (lib/chat-button-server.ts). Five an hour from one address.
export async function POST(req: NextRequest, { params }: { params: { username: string } }) {
  const limited = await rateLimit(req, "chat-guest", clientIp(req), 5, 3600);
  if (limited) return limited;
  try {
    const body = await req.json().catch(() => ({}));
    return NextResponse.json(await sendGuestMessage(getAdminDb(), params.username, body));
  } catch (err) {
    if (err instanceof MessageError) return NextResponse.json({ error: err.message }, { status: err.status });
    const f = friendlyMessage(err, "Couldn't send your message");
    return NextResponse.json({ error: f.message }, { status: f.status });
  }
}
