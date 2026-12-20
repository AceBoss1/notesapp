import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { createClaim } from "@/lib/original-sounds-server";
import { ClaimError } from "@/lib/original-sounds";
import { soundFail, soundViewer } from "@/lib/sounds-api";
import { sendEmail } from "@/lib/email";
import { setting } from "@/lib/config";
import { CONTACT_EMAIL, SITE_URL } from "@/lib/host";

export const dynamic = "force-dynamic";

// /sounds/<id>/claim (components/sounds/SoundClaimForm.tsx): whoever really owns an Original sound's audio asks for the credit or for it to
// be taken down (lib/original-sounds.ts). Anyone may send it, signed in or not; signed in, the credit can move to their account.
// POST { name, email, role: "owner" | "agent", ask: "credit" | "remove", links[], note, truthful: true } → { ok, id }. 5 an hour per address.
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const me = await soundViewer(req);
    const limited = (await rateLimit(req, "sound-claim", `ip:${clientIp(req)}`, 5, 3600)) ?? (me ? await rateLimit(req, "sound-claim", me.uid, 5, 3600) : null);
    if (limited) return limited;
    const body = await req.json().catch(() => ({}));
    const team = { team: (subject: string, text: string) => sendEmail({ to: setting("SUPPORT_EMAIL") || CONTACT_EMAIL, subject, text }) };
    const r = await createClaim(getAdminDb(), params.id, body && typeof body === "object" ? body : {}, me && me.username ? { uid: me.uid, username: me.username } : null, team, SITE_URL);
    return NextResponse.json({ ok: true, id: r.id });
  } catch (err) {
    if (err instanceof ClaimError) return NextResponse.json({ error: err.message }, { status: err.status });
    return soundFail(err, "Couldn't send the claim. Try again.");
  }
}
