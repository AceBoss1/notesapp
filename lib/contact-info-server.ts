import type { Firestore } from "firebase-admin/firestore";
import { isKidUid } from "./kids";
import { GROUP_MEMBERS_MAX, isGroupId } from "./messages-rules";
import { MessageError } from "./messages-server";
import { platformLinksFor } from "./platform-links-server";
import type { PlatformLink } from "./platform-links";

// Server-only. What the contact info panel (components/messages/ContactInfo.tsx) needs from the server for a one-to-one chat:
//   common:  the groups you're both in (you can already see every member of a group you're in, so this shows you nothing new), with the
//            first few names in each, like "Ada, Tunde, You";
//   addable: your groups where you're an admin and they aren't in it yet, for "Add to a group" (adding still goes through the usual
//            checks in lib/groups-server.ts: a follow either way, no block, teen rules, bans);
//   platforms: their profiles on #NotesApp (lib/platform-links.ts): the #NotesApp profile, and ClockIt-Na, NotesCube and NotesDrama once
//            they have something there, with each profile's own rules (none for a suspended member; across a block or for a teen who
//            doesn't follow you back, only the #NotesApp profile).
// It reads only your own conversations.

export type GroupRow = { id: string; title: string; avatar?: string; team: boolean; members: number; names?: string[] };
export type ContactInfo = { common: GroupRow[]; addable: GroupRow[]; platforms?: PlatformLink[] };

const NAMES_IN_ROW = 3;
const SCAN_MAX = 1000;

export async function contactInfo(db: Firestore, me: string, cid: string): Promise<ContactInfo> {
  if (isKidUid(me)) throw new MessageError(403, "A child profile can't do that.");
  if (!cid || cid.includes("/") || isGroupId(cid)) throw new MessageError(400, "That isn't a one-to-one chat.");
  const conv = (await db.doc(`conversations/${cid}`).get()).data();
  const parts = (conv?.participants as string[] | undefined) ?? [];
  if (!conv || conv.kind === "group" || !parts.includes(me)) throw new MessageError(404, "That chat wasn't found.");
  const other = parts.find((p) => p !== me);
  if (!other) return { common: [], addable: [] };

  const platforms = db.doc(`users/${me}`).get()
    .then((s) => platformLinksFor(db, { uid: me, username: String(s.data()?.username ?? "") }, { uid: other }, "messages"))
    .catch(() => [] as PlatformLink[]);
  const snap = await db.collection("conversations").where("participants", "array-contains", me).select("kind", "scope", "title", "avatar", "participants", "adminUids", "bannedUids").limit(SCAN_MAX).get();
  const common: (GroupRow & { uids: string[] })[] = [];
  const addable: GroupRow[] = [];
  for (const d of snap.docs) {
    const g = d.data();
    if (g.kind !== "group") continue;
    const members = (g.participants as string[] | undefined) ?? [];
    const row = { id: d.id, title: String(g.title ?? "Group"), ...(g.avatar ? { avatar: String(g.avatar) } : {}), team: g.scope === "team", members: members.length };
    if (members.includes(other)) {
      // them first, then up to two more, you last
      const rest = members.filter((u) => u !== other && u !== me).slice(0, NAMES_IN_ROW - 1);
      common.push({ ...row, uids: [other, ...rest] });
    } else if (g.scope !== "team" && ((g.adminUids as string[] | undefined) ?? []).includes(me) && !((g.bannedUids as string[] | undefined) ?? []).includes(other) && members.length < GROUP_MEMBERS_MAX) {
      addable.push(row);
    }
  }
  const want = Array.from(new Set(common.flatMap((c) => c.uids))).slice(0, 60);
  const docs = want.length ? await db.getAll(...want.map((u) => db.doc(`users/${u}`))) : [];
  const name = new Map(docs.map((s) => [s.id, String(s.data()?.displayName ?? "").split(" ")[0] || "Member"]));
  const byTitle = (a: GroupRow, b: GroupRow) => a.title.localeCompare(b.title);
  return {
    common: common.map(({ uids, ...c }) => ({ ...c, names: [...uids.map((u) => name.get(u) ?? "Member"), "You"] })).sort(byTitle),
    addable: addable.sort(byTitle),
    platforms: await platforms,
  };
}
