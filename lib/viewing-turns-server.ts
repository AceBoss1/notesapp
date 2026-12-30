// A viewing centre volunteer's turn, read by the waiting line (lib/studio-crew-server.ts): who is with them and agreed to go on air. Apart from
// lib/viewing-centres-server.ts, which writes it, so the two don't import each other. viewingTurns/{volunteer's uid} is server-only.
import type { Firestore } from "firebase-admin/firestore";
import type { CrewMember } from "./studio-crew";
import { TURN_MS, markOf, type CentreMark, type Turn } from "./viewing-centres";

export const turnRef = (db: Firestore, uid: string) => db.doc(`viewingTurns/${uid}`);
export async function turnOf(db: Firestore, uid: string, room: string, now = new Date()): Promise<Turn | null> {
  const t = (await turnRef(db, uid).get()).data() as Turn | undefined;
  return t && t.room === room && now.getTime() - Date.parse(t.at) < TURN_MS ? t : null;
}
// What goes with a volunteer into the line and on air, or null for anyone else in the team. gone: they have no turn, so they can't come on.
export async function centreMark(db: Firestore, m: Pick<CrewMember, "uid" | "centre" | "place" | "status"> | undefined, room: string, cur: CentreMark | undefined, now = new Date()): Promise<{ mark: CentreMark | null; gone: boolean }> {
  if (m?.status !== "in" || !m.centre) return { mark: null, gone: false };
  const t = await turnOf(db, m.uid, room, now), mark = t ? markOf(t, m.place) : cur ?? null;
  return { mark, gone: !mark };
}
