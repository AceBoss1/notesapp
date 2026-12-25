import type { Firestore } from "firebase-admin/firestore";
import type { NextRequest } from "next/server";
import { canHaveTeam } from "@/lib/org";
import { ACTING_COOKIE, isActingUid } from "@/lib/acting-as-shared";

// Switching to a business you help run (owner, 24 Dec 2026: "Account switch should actually switch to the business or organisation
// selected and one can post with it"). The account menu's switch sets the `na_as` cookie (lib/acting-as.ts); routes that create
// things (journal comments, ClickIt-Na posts and their comments, NotesCube uploads and comments) call actingFor and, when it answers,
// create as the organisation, keeping the team member in `postedBy`. The cookie only chooses whose name is used: who is signed in
// still comes from the Bearer token, and the right to act is checked here on every request, so a cookie alone grants nothing.
// Who can switch: an organisation's admins and writers (orgMembers role), when its plan has team publishing (Business or
// Enterprise), as firestore.rules orgRole/orgCanPublish already allow for journals. Staff and Business books cashiers can't.

export type Acting = { uid: string; username: string; displayName: string; avatar: string; tier: string; role: "admin" | "writer"; by: { uid: string; username: string } };

export class ActingError extends Error {
  constructor(message: string, public status = 403) { super(message); }
}

// The organisation `memberUid` may act for, or why not. Null when `orgUid` is empty or the member themself.
export async function canActFor(db: Firestore, memberUid: string, orgUid: string): Promise<Acting | null> {
  if (!orgUid || orgUid === memberUid) return null;
  if (!isActingUid(orgUid)) throw new ActingError("Switch back to your own account, then try again.", 400);
  const [m, o, me] = await Promise.all([
    db.doc(`orgMembers/${orgUid}_${memberUid}`).get(),
    db.doc(`users/${orgUid}`).get(),
    db.doc(`users/${memberUid}`).get(),
  ]);
  const role = m.data()?.role;
  const org = o.data();
  if (!m.exists || (role !== "admin" && role !== "writer")) throw new ActingError("You're no longer an admin or writer there. Switch back to your own account.");
  if (!org || org.accountKind !== "organisation" || org.suspended === true || !org.username) throw new ActingError("That organisation can't be used right now. Switch back to your own account.");
  if (!canHaveTeam(org.accountTier)) throw new ActingError("That organisation's plan no longer lets its team post for it. Switch back to your own account.");
  return {
    uid: orgUid, username: String(org.username), displayName: String(org.displayName || org.username), avatar: String(org.avatar ?? ""),
    tier: String(org.accountTier), role, by: { uid: memberUid, username: String(me.data()?.username ?? "") },
  };
}

// The organisation the signed-in member has switched to, from the request's cookie; null when they haven't.
export async function actingFor(db: Firestore, req: NextRequest, memberUid: string): Promise<Acting | null> {
  const as = req.cookies.get(ACTING_COOKIE)?.value ?? "";
  return as ? canActFor(db, memberUid, as) : null;
}
