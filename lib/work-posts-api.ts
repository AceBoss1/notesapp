import { NextResponse, type NextRequest } from "next/server";
import { getAdminDb, verifySignedInRequest } from "./firebase-admin";
import { checkReply } from "./content-checks-reply";
import { friendlyMessage } from "./api-errors";
import { isKidUid } from "./kids";
import { WorkPostError } from "./work-posts";
import type { WorkViewer } from "./work-posts-server";

// Shared by the two /api/work-posts routes. Who is asking comes from the Bearer token and users/{uid}, never from the body.
export const NO_STORE = { "Cache-Control": "no-store" };
export async function workViewer(req: NextRequest): Promise<WorkViewer | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const me = await verifySignedInRequest(token).catch(() => null);
  if (!me) return null;
  const u = (await getAdminDb().doc(`users/${me.uid}`).get()).data();
  return { uid: me.uid, username: String(u?.username ?? ""), kid: u?.kid === true || isKidUid(me.uid), suspended: u?.suspended === true, emailVerified: me.emailVerified === true };
}
export function failWork(err: unknown, fallback: string): NextResponse {
  const cc = checkReply(err);
  if (cc) return cc;
  if (err instanceof WorkPostError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
}
