import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { chatButtonView } from "@/lib/chat-button-server";

export const dynamic = "force-dynamic";

// GET → the account's NotesChat button as a page draws it ({ button: null } when it has none or turned it off). Public, and open to
// every website (public/chat.js reads it from the business's own site), so it carries only what the page shows anyway.
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, OPTIONS" };
export function OPTIONS() { return new NextResponse(null, { status: 204, headers: CORS }); }
export async function GET(_req: NextRequest, { params }: { params: { username: string } }) {
  const button = await chatButtonView(getAdminDb(), params.username).catch(() => null);
  return NextResponse.json({ button }, { headers: { ...CORS, "Cache-Control": "public, max-age=60, s-maxage=300" } });
}
