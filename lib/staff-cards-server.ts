// Organisation staff cards (lib/card-brand.ts): the organisation's card design and who on its team turned their staff card on.
// orgCardDesigns/{orgUid}: the design (accent, tagline, show the logo), set by the owner or an admin from the Team hub.
// staffCards/{memberUid}: { orgUid } when that member's contact card is their staff card for that organisation (one at a time).
// Both are server-only (firestore.rules). A staff card shows only while the member is still on the team and the organisation is on
// Business or Enterprise (as team publishing, lib/org.ts canHaveTeam); otherwise their own card shows again, with nothing to undo.
// #NotesApp's own staff have one too (lib/staff-hub-server.ts, Admin → Team hub → Staff cards), under the reserved id STAFF_ORG: it shows
// only while the person still has staff access, read from their account's claims.
import { getAuth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";
import { CardDesignError, DEFAULT_DESIGN, cleanDesign, isAccent, type CardBrand, type CardDesign, type CardDesignDoc } from "./card-brand";
import { contactCardFrom, type ContactCard } from "./contact-card";
import { canHaveTeam } from "./org";
import { HubError, canManage } from "./org-hub";
import { hubPeople, mustRole, PROFILES } from "./org-hub-server";
import { getAdminApp } from "./firebase-admin";
import { STAFF_ORG, STAFF_ORG_NAME } from "./staff-hub";

export const DESIGNS = "orgCardDesigns", STAFF_CARDS = "staffCards";
export const STAFF_CARD_PLANS_NOTE = "Staff cards come with Business and Enterprise.";
export type StaffCardRow = { memberUid: string; orgUid: string; updatedAt: string };

const designOf = (d: Partial<CardDesignDoc> | undefined): CardDesign =>
  d ? { accent: isAccent(d.accent) ? d.accent : DEFAULT_DESIGN.accent, tagline: String(d.tagline ?? ""), showLogo: d.showLogo !== false } : { ...DEFAULT_DESIGN };

async function orgOf(db: Firestore, orgUid: string) {
  const o = (await db.doc(`users/${orgUid}`).get()).data();
  return o && o.accountKind === "organisation" && o.suspended !== true ? o : null;
}

export async function cardDesignFor(db: Firestore, orgUid: string): Promise<CardDesign> {
  return designOf((await db.doc(`${DESIGNS}/${orgUid}`).get()).data() as CardDesignDoc | undefined);
}

// The organisation's side of a card: its name, @username, logo (when the design shows it) and the design.
function brandOf(orgUid: string, o: Record<string, unknown>, design: CardDesign): CardBrand {
  const username = String(o.username ?? "");
  return {
    orgUid, orgName: String(o.displayName || (username ? `@${username}` : "")), orgUsername: username,
    logo: design.showLogo && typeof o.avatar === "string" ? o.avatar : "", accent: design.accent, tagline: design.tagline,
  };
}

// #NotesApp's own side of a staff card: the company's name and the #NotesApp mark.
export const notesAppBrand = (design: CardDesign): CardBrand => ({
  orgUid: STAFF_ORG, orgName: STAFF_ORG_NAME, orgUsername: "na-notesapp", logo: design.showLogo ? "/images/brand/notesapp-icon.png" : "", accent: design.accent, tagline: design.tagline,
});
// Does this account still have staff access? One account read, only for someone whose #NotesApp staff card is on.
export type IsStaff = (uid: string) => Promise<boolean>;
const isStaffNow: IsStaff = async (uid) => { const u = await getAuth(getAdminApp()).getUser(uid); return !u.disabled && u.customClaims?.admin === true; };

// The owner or an admin sets the design. Business and Enterprise only.
export async function saveCardDesign(db: Firestore, orgUid: string, actor: string, input: Parameters<typeof cleanDesign>[0], now = new Date()): Promise<CardDesign> {
  await mustRole(db, orgUid, actor, true);
  const o = await orgOf(db, orgUid);
  if (!o) throw new HubError("This organisation isn't available.", 404);
  if (!canHaveTeam(String(o.accountTier ?? ""))) throw new HubError(STAFF_CARD_PLANS_NOTE, 403);
  let clean: CardDesign;
  try { clean = cleanDesign(input); } catch (e) { if (e instanceof CardDesignError) throw new HubError(e.message, e.status); throw e; }
  const row: CardDesignDoc = { ...clean, orgUid, updatedAt: now.toISOString(), updatedBy: actor };
  await db.doc(`${DESIGNS}/${orgUid}`).set(row);
  return clean;
}

// A member turns their staff card on (it replaces a staff card of another organisation) or off. Only people on the team: the
// organisation account itself has its own card.
export async function setStaffCard(db: Firestore, orgUid: string, memberUid: string, on: boolean, now = new Date()): Promise<boolean> {
  const role = await mustRole(db, orgUid, memberUid);
  if (role === "owner") throw new HubError("The organisation's own account has its own card. Staff cards are for the people on its team.");
  const ref = db.doc(`${STAFF_CARDS}/${memberUid}`);
  if (!on) {
    const cur = (await ref.get()).data() as StaffCardRow | undefined;
    if (cur?.orgUid === orgUid) await ref.delete();
    return false;
  }
  const o = await orgOf(db, orgUid);
  if (!o) throw new HubError("This organisation isn't available.", 404);
  if (!canHaveTeam(String(o.accountTier ?? ""))) throw new HubError(STAFF_CARD_PLANS_NOTE, 403);
  const row: StaffCardRow = { memberUid, orgUid, updatedAt: now.toISOString() };
  await ref.set(row);
  return true;
}

// The staff card a member has on, if it can still show: still on the team, the organisation still on Business or Enterprise.
export async function staffBrandFor(db: Firestore, memberUid: string, isStaff: IsStaff = isStaffNow): Promise<{ brand: CardBrand; title: string } | null> {
  if (!memberUid || !/^[A-Za-z0-9_-]{1,128}$/.test(memberUid)) return null;
  const row = (await db.doc(`${STAFF_CARDS}/${memberUid}`).get()).data() as StaffCardRow | undefined;
  if (!row?.orgUid) return null;
  if (row.orgUid === STAFF_ORG) {
    const [staff, design, prof] = await Promise.all([isStaff(memberUid), cardDesignFor(db, STAFF_ORG), db.doc(`${PROFILES}/${STAFF_ORG}_${memberUid}`).get()]);
    return staff ? { brand: notesAppBrand(design), title: String(prof.data()?.title ?? "") } : null;
  }
  const [member, o, design, prof] = await Promise.all([
    db.doc(`orgMembers/${row.orgUid}_${memberUid}`).get(), orgOf(db, row.orgUid), cardDesignFor(db, row.orgUid), db.doc(`${PROFILES}/${row.orgUid}_${memberUid}`).get(),
  ]);
  if (!member.exists || !o || !canHaveTeam(String(o.accountTier ?? ""))) return null;
  return { brand: brandOf(row.orgUid, o, design), title: String(prof.data()?.title ?? "") };
}

// A card with the organisation's look and the role it gave them: the job title on the Team hub (People & duties), else the member's
// own title; the organisation is always the one whose card it is.
export function brandCard(card: ContactCard, brand: CardBrand, title: string): ContactCard {
  return { ...card, brand, title: title || card.title, org: brand.orgName };
}

export async function applyStaffCard(db: Firestore, card: ContactCard): Promise<ContactCard> {
  const s = await staffBrandFor(db, card.uid).catch(() => null);
  return s ? brandCard(card, s.brand, s.title) : card;
}

// The Team hub's Staff cards tab: the design, whether the plan allows it, who has theirs on (owner and admins), and the viewer's own
// staff card as it would look (people on the team).
export async function staffCardsView(db: Firestore, orgUid: string, viewer: string, origin: string) {
  const role = await mustRole(db, orgUid, viewer);
  const manage = canManage(role);
  const o = await orgOf(db, orgUid);
  if (!o) throw new HubError("This organisation isn't available.", 404);
  const [designSnap, people, cards, profiles] = await Promise.all([
    db.doc(`${DESIGNS}/${orgUid}`).get(), hubPeople(db, orgUid),
    db.collection(STAFF_CARDS).where("orgUid", "==", orgUid).get(), db.collection(PROFILES).where("orgUid", "==", orgUid).get(),
  ]);
  const design = designOf(designSnap.data() as CardDesignDoc | undefined);
  const on = new Set(cards.docs.map((d) => String(d.data().memberUid)));
  const titles = new Map(profiles.docs.map((d) => [String(d.data().memberUid), String(d.data().title ?? "")]));
  const team = people.filter((p) => p.role !== "owner");
  // The preview: the viewer's own card, or for the organisation account the first person on the team (else its own card).
  const previewUid = role === "owner" ? team[0]?.uid ?? orgUid : viewer;
  const base = contactCardFrom(previewUid, (await db.doc(`users/${previewUid}`).get()).data(), origin);
  const brand = brandOf(orgUid, o, design);
  return {
    role, manage, allowed: canHaveTeam(String(o.accountTier ?? "")), saved: designSnap.exists, design,
    brand: { ...brand, logo: typeof o.avatar === "string" ? o.avatar : "" }, // the logo whether or not the design shows it, for the form's preview
    preview: base ? brandCard(base, brand, titles.get(previewUid) ?? "") : null,
    previewTitle: titles.get(previewUid) ?? "",
    mine: role === "owner" ? null : { on: on.has(viewer) },
    people: manage ? team.map((p) => ({ uid: p.uid, name: p.name, title: titles.get(p.uid) ?? "", on: on.has(p.uid) })) : [],
  };
}
