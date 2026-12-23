import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { COFOUNDERS, FOUNDERS, cleanCapTable, personFor, type CapTable, type PersonKey } from "./vision";
import { setting } from "@/lib/config";

// What the Vision model hands each person: the founders get the cap table the owner entered from Carta; nobody else gets anything. The figures live only in
// visionCapTable/current (server only: no Firestore rule opens it), so this public repository never holds them.
const DOC = "visionCapTable/current";
type Emails = Partial<Record<PersonKey, string>>;

export type Caller = { uid: string; email: string; owner: boolean };
export type VisionPayload = {
  viewer: PersonKey; real: PersonKey; canSwitch: boolean; people: PersonKey[];
  cap: CapTable | null; emails?: Emails; // emails: the owner only
};

async function stored(db: Firestore): Promise<{ cap: CapTable | null; emails: Emails }> {
  const d = (await db.doc(DOC).get()).data();
  return { cap: (d?.cap as CapTable) ?? null, emails: (d?.emails as Emails) ?? {} };
}

// `as` lets the owner look at the model as another person to check what they see; anyone else's `as` is ignored.
export async function visionFor(db: Firestore, c: Caller, as?: string | null): Promise<VisionPayload | null> {
  const { cap, emails } = await stored(db);
  const real = personFor(c, setting("VISION_PEOPLE"), emails);
  if (!real) return null;
  const viewer: PersonKey = c.owner && as && (FOUNDERS as string[]).includes(as) ? (as as PersonKey) : real;
  return { viewer, real, canSwitch: c.owner, people: c.owner ? FOUNDERS : [], cap, ...(c.owner ? { emails } : {}) };
}

export class VisionError extends Error { constructor(message: string, public status = 400) { super(message); } }

// The owner saves the cap table and the co-founders' sign-in emails.
export async function saveCapTable(db: Firestore, c: Caller, raw: { cap?: unknown; emails?: Record<string, unknown> }) {
  if (!c.owner) throw new VisionError("Only the owner can change the cap table.", 403);
  let cap: CapTable;
  try { cap = cleanCapTable(raw.cap); } catch (e) { throw new VisionError((e as Error).message); }
  const emails: Emails = {};
  for (const p of COFOUNDERS) {
    const e = String(raw.emails?.[p] ?? "").trim().toLowerCase();
    if (!e) continue;
    if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new VisionError("That sign-in email doesn't look right.");
    emails[p] = e;
  }
  if (emails.emmanuela && emails.emmanuela === emails.pearl) throw new VisionError("Each co-founder needs their own sign-in email.");
  await db.doc(DOC).set({ cap, emails, updatedBy: c.uid, updatedAt: FieldValue.serverTimestamp() });
}
