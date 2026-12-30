// A member's place in a host's team (lib/studio-crew.ts), for the room's own door (lib/rooms-server.ts) without a circle of imports.
import type { Firestore } from "firebase-admin/firestore";
import { memberId, type CrewMember } from "./studio-crew";

export async function crewMemberOf(db: Firestore, hostUid: string, uid: string): Promise<CrewMember | null> {
  if (!hostUid || !uid || hostUid === uid || uid.includes("/")) return null;
  const m = (await db.doc(`studioCrew/${memberId(hostUid, uid)}`).get()).data() as CrewMember | undefined;
  return m?.status === "in" ? m : null;
}
