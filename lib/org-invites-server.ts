import type { Firestore } from "firebase-admin/firestore";
import { getUserEmail } from "./firebase-admin";
import { notifyBell, sendEmail } from "./email";
import { SITE_URL } from "./host";
import { teamRoleWithArticle, type OrgInvite, type OrgMember, type TeamRole } from "./org";
import { orgCanHaveTeam, orgSeatLimit } from "./seat-packs";

// Inviting someone onto an organisation's team, shared by the team page (/api/org/team, "invite") and Notes Jobs (marking an applicant
// Hired sends them the invitation: lib/jobs-server.ts setApplicationStatus). The rules are the team page's: a team needs Business or
// Enterprise, or a seat pack on Free Basic and Pro (lib/seat-packs.ts; staff and admins only there, as publishing for the organisation
// stays with Business and Enterprise), every seat counts (the owner is one, pending invitations too), organisation accounts and suspended accounts can't join,
// and one pending invitation at a time. The invitee accepts or declines on /invites.

export class OrgInviteError extends Error {
  constructor(message: string, public status = 400, public code: "plan" | "seats" | "member" | "pending" | "account" = "account") { super(message); }
}

const mid = (orgUid: string, memberUid: string) => `${orgUid}_${memberUid}`;

export async function seatsUsed(db: Firestore, orgUid: string) {
  const [m, i] = await Promise.all([
    db.collection("orgMembers").where("orgUid", "==", orgUid).get(),
    db.collection("orgInvites").where("orgUid", "==", orgUid).where("status", "==", "pending").get(),
  ]);
  return { members: m.docs.map((d) => d.data() as OrgMember), invites: i.docs.map((d) => d.data() as OrgInvite), used: 1 + m.size + i.size };
}

const inviteText = (orgName: string, username: string, role: TeamRole, job?: OrgInvite["fromJob"]) => {
  const head = job
    ? `${orgName} hired you as ${job.jobTitle} and invited you to join their team on #NotesApp as ${teamRoleWithArticle(role)}.`
    : `${orgName} invited you to join their team as ${teamRoleWithArticle(role)}.`;
  const what = role === "staff"
    ? "As staff you don't publish for them; the owner gives you what your job needs, such as their store, hiring or books."
    : `Posts you write for them are published under the organisation's name (shown as "by @${username} for ${orgName}"), and anything those posts earn goes to the organisation, not to you.`;
  return `${head} Accept or decline at ${SITE_URL}/invites.\n\n${what}\n\n#NotesApp`;
};

export async function inviteToTeam(db: Firestore, a: {
  orgUid: string; inviteeUid: string; role: TeamRole; invitedByUid: string; now?: Date; fromJob?: OrgInvite["fromJob"];
}): Promise<OrgInvite> {
  const now = (a.now ?? new Date()).toISOString();
  const org = (await db.doc(`users/${a.orgUid}`).get()).data();
  if (!org) throw new OrgInviteError("Organisation not found.", 404);
  if (!orgCanHaveTeam(org.accountTier, org.seatPack)) throw new OrgInviteError("Team members need Business or Enterprise, or a seat pack on Free Basic and Pro. Add one on the team page.", 403, "plan");
  if (a.role === "writer" && (org.accountTier === "basic" || org.accountTier === "pro")) throw new OrgInviteError("Writers publish for the organisation, which needs Business or Enterprise. Invite them as staff or an admin instead.", 403, "plan");
  if (a.inviteeUid === a.orgUid) throw new OrgInviteError("That's the organisation itself.");
  const invitee = (await db.doc(`users/${a.inviteeUid}`).get()).data();
  if (!invitee) throw new OrgInviteError("We couldn't find a #NotesApp account for that.", 404);
  if (invitee.accountKind === "organisation") throw new OrgInviteError("Organisation accounts can't be team members — invite the person's own account.");
  if (invitee.suspended === true) throw new OrgInviteError("That account can't be invited right now.", 409);
  if ((await db.doc(`orgMembers/${mid(a.orgUid, a.inviteeUid)}`).get()).exists) throw new OrgInviteError("They're already on the team.", 409, "member");
  const invId = mid(a.orgUid, a.inviteeUid);
  const existing = (await db.doc(`orgInvites/${invId}`).get()).data();
  if (existing?.status === "pending") throw new OrgInviteError("They already have a pending invitation.", 409, "pending");
  const { used } = await seatsUsed(db, a.orgUid);
  const limit = orgSeatLimit(org.accountTier, org.seatPack);
  if (limit !== null && used >= limit) throw new OrgInviteError(`All ${limit} seats are in use (the owner counts as one, pending invitations too). Remove someone, or add a seat pack on the team page.`, 409, "seats");
  const invite: OrgInvite = {
    id: invId, orgUid: a.orgUid, orgUsername: String(org.username ?? ""), orgName: String(org.displayName || org.username || ""), inviteeUid: a.inviteeUid,
    inviteeUsername: String(invitee.username ?? ""), role: a.role, status: "pending", invitedByUid: a.invitedByUid, createdAt: now,
    ...(a.fromJob ? { fromJob: a.fromJob } : {}),
  };
  await db.doc(`orgInvites/${invId}`).set(invite);
  const subject = a.fromJob ? `${invite.orgName} hired you: join their team on #NotesApp` : `${invite.orgName} invited you to ${a.role === "staff" ? "join their team" : "write for them"} on #NotesApp`;
  const text = inviteText(invite.orgName, invite.inviteeUsername, a.role, a.fromJob);
  const bell = { uid: a.inviteeUid, type: "org" as const, linkHref: "/invites", message: a.fromJob ? `${invite.orgName} hired you as ${a.fromJob.jobTitle}. Accept your team invitation.` : `${invite.orgName} invited you to join their team.` };
  const to = await getUserEmail(a.inviteeUid);
  if (to) await sendEmail({ to, bell, subject, text }).catch(() => {});
  else await notifyBell(bell).catch(() => {});
  return invite;
}
