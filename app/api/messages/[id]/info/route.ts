import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { authed, fail } from "@/lib/moments-api";
import { contactInfo } from "@/lib/contact-info-server";

export const dynamic = "force-dynamic";

// GET → for a one-to-one chat's contact info panel: the groups you're both in, and your groups you could add them to
// (lib/contact-info-server.ts). Read-only.
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await authed(req, "messages");
    return NextResponse.json(await contactInfo(getAdminDb(), me.uid, params.id), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the contact info");
  }
}
