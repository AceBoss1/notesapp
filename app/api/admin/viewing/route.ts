import { NextRequest, NextResponse } from "next/server";
import { hasAnyDept, isSuper, OBSERVER_DEPTS } from "@/lib/admin-access";
import { friendlyMessage } from "@/lib/api-errors";
import { CommunityError } from "@/lib/community-server";
import { centresPage, decideCentre, saveCentreSettings, type Staff } from "@/lib/viewing-centres-server";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

// Admin → Viewing centres (lib/viewing-centres-server.ts): Editorial and super admins decide; only super admins change the settings.
// GET → { centres, settings, out, log, super }. POST { action: "decide", uid, do, … } or { action: "settings", … }; both answer with the page again.
async function staff(req: NextRequest): Promise<Staff> {
  const a = await verifyAdminAccess(req.headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
  if (!hasAnyDept(a.access, OBSERVER_DEPTS)) throw new AccessError("Your role doesn't include this area");
  return { uid: a.uid, email: a.email, super: isSuper(a.access) };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};
const page = async (c: Staff) => NextResponse.json({ ...(await centresPage(getAdminDb())), super: c.super }, { headers: { "Cache-Control": "no-store" } });

export async function GET(req: NextRequest) {
  try {
    return await page(await staff(req));
  } catch (err) {
    return fail(err, "Couldn't load the viewing centres");
  }
}
export async function POST(req: NextRequest) {
  try {
    const me = await staff(req);
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "decide") await decideCentre(getAdminDb(), me, b);
    else if (b.action === "settings") await saveCentreSettings(getAdminDb(), me, b);
    else throw new CommunityError(400, "Which change?");
    return await page(me);
  } catch (err) {
    return fail(err, "Couldn't save that");
  }
}
