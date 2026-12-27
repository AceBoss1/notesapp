import { NextRequest, NextResponse } from "next/server";
import { getAuth } from "firebase-admin/auth";
import { getAdminApp, getAdminDb } from "@/lib/firebase-admin";
import { setting } from "@/lib/config";
import { isConfirmationCode, newConfirmationCode, parseSignedRequest, type MetaDeletion } from "@/lib/meta-deletion";
import { SITE_URL } from "@/lib/host";

export const dynamic = "force-dynamic";

// POST (from Meta): someone removed #NotesApp in their Facebook settings. lib/meta-deletion.ts.
export async function POST(req: NextRequest) {
  const form = await req.formData().catch(() => null);
  const parsed = parseSignedRequest(String(form?.get("signed_request") ?? ""), (setting("META_APP_SECRET") || "").trim());
  if (!parsed) return NextResponse.json({ error: "That request isn't signed by our Meta app." }, { status: 400 });
  const now = new Date().toISOString();
  // What we hold from Facebook: the Facebook sign-in linked to a #NotesApp account. It is unlinked; the account stays.
  let status: MetaDeletion["status"] = "nothing";
  const auth = getAuth(getAdminApp());
  const user = await auth.getUserByProviderUid("facebook.com", parsed.userId).catch(() => null);
  if (user) { await auth.updateUser(user.uid, { providersToUnlink: ["facebook.com"] }); status = "done"; }
  const code = newConfirmationCode();
  // Only the outcome is kept, never the Facebook id, so the record itself holds nothing of theirs.
  await getAdminDb().doc(`metaDeletions/${code}`).set({ at: now, status, doneAt: now } satisfies MetaDeletion);
  return NextResponse.json({ url: `${SITE_URL}/data-deletion?code=${code}`, confirmation_code: code });
}

// GET ?code=: the status /data-deletion shows.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code")?.toUpperCase() ?? "";
  if (!isConfirmationCode(code)) return NextResponse.json({ error: "That code isn't right." }, { status: 400 });
  const d = (await getAdminDb().doc(`metaDeletions/${code}`).get()).data() as MetaDeletion | undefined;
  if (!d) return NextResponse.json({ error: "We have no request with that code." }, { status: 404 });
  return NextResponse.json(d);
}
