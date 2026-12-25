import type { Firestore } from "firebase-admin/firestore";

// Server-only. Takes a "Needs you" bell (lib/notice-groups.ts pinFields) down once what it asked for is done somewhere else: the order was
// confirmed, the bank account was added, the suspension was lifted. It's marked read, as opening it would. Two equality filters, so no
// composite index. Never throws: a bell must not undo what it was about.
export async function clearPins(db: Firestore, uid: string | null | undefined, key: string): Promise<number> {
  if (!uid) return 0;
  try {
    const snap = await db.collection("notifications").where("recipientUid", "==", uid).where("pinKey", "==", key).limit(50).get();
    const open = snap.docs.filter((d) => d.data().read !== true);
    if (!open.length) return 0;
    const batch = db.batch();
    open.forEach((d) => batch.update(d.ref, { read: true }));
    await batch.commit();
    return open.length;
  } catch (e) {
    console.error("[bell] couldn't clear", key, e);
    return 0;
  }
}
