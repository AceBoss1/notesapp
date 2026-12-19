import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";

// One delivery of a payment provider's webhook is handled once (security audit NA-SEC-01, 19 Dec 2026). Providers send the same event
// again when we answered with an error or too slowly, and sometimes twice at once. Before any side effect the handler claims the event
// in webhookEvents/{id} (server-only in firestore.rules):
//   - first time: claimed ("processing"), handled, then marked "done";
//   - already "done": nothing is done again, and the provider gets 200 so it stops sending it;
//   - another delivery is handling it right now: "busy", answered with an error so the provider tries again later (by then it's done,
//     or the claim was given up because that delivery failed);
//   - handling failed: the claim is removed, so the provider's next try handles it from the start.
// The money code underneath is idempotent too (payments/{ref} goes pending → paid once; renewals create their ledger/tierCharges entry
// in the same transaction); this is the guard in front of all of it. `expireAt` is for a Firestore TTL policy (optional).

const STALE_MS = 5 * 60_000; // a claim left "processing" this long belongs to a delivery that died: the next one takes over
const KEEP_DAYS = 30;

// The event's id: the provider's own id when it sends one, else a hash of the exact body (a resend carries the same body).
export function webhookEventId(provider: string, parts: { id?: unknown; event?: unknown; reference?: unknown; status?: unknown }, rawBody: string): string {
  const clean = (v: unknown) => String(v ?? "").replace(/[^A-Za-z0-9_.-]/g, "").slice(0, 80);
  const own = clean(parts.id);
  const tail = own ? `${clean(parts.event)}_${own}` : `${clean(parts.event)}_${clean(parts.reference)}_${clean(parts.status)}_${createHash("sha256").update(rawBody).digest("hex").slice(0, 24)}`;
  return `${clean(provider)}_${tail}`.slice(0, 300);
}

export type Claim = { state: "claimed" | "done" | "busy"; finish: () => Promise<void>; release: () => Promise<void> };

export async function claimWebhookEvent(db: Firestore, id: string, info: Record<string, unknown> = {}, now = new Date()): Promise<Claim> {
  const ref = db.doc(`webhookEvents/${id}`);
  const finish = async () => { await ref.update({ status: "done", doneAt: new Date().toISOString() }); };
  const release = async () => { await ref.delete().catch((e) => console.error("[webhook] couldn't release claim", id, e)); };
  const noop = async () => {};
  const state = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    if (cur?.status === "done") return "done" as const;
    if (cur?.status === "processing" && now.getTime() - Date.parse(String(cur.claimedAt)) < STALE_MS) return "busy" as const;
    t.set(ref, { ...info, status: "processing", claimedAt: now.toISOString(), expireAt: new Date(now.getTime() + KEEP_DAYS * 86_400_000) });
    return "claimed" as const;
  });
  return state === "claimed" ? { state, finish, release } : { state, finish: noop, release: noop };
}
