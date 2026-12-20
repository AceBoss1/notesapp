// The chats row at the top of the #NotesApp share sheet (components/share/ShareToChats.tsx; Adams, 19 Dec 2026: "This share should first
// list NotesApp contacts you're in chats with before any other app"). Pure, for the test.

export type ShareChat = { id: string; kind: "direct" | "group"; lastAt?: string; with?: { uid: string; username: string; displayName: string; avatar: string; official?: boolean; isOrg?: boolean } };
export type ChatContact = { cid: string; uid: string; username: string; name: string; avatar: string; isOrg?: boolean };

export const SHARE_CHATS_MAX = 30;

// The people to show: one-to-one chats with a member (not the NotesApp channel, not a group), the most recent chat first, at most 30.
export function chatContacts(chats: ShareChat[]): ChatContact[] {
  return chats
    .filter((c) => c.kind === "direct" && c.with?.uid && c.with.username && !c.with.official)
    .sort((a, b) => ((a.lastAt ?? "") < (b.lastAt ?? "") ? 1 : (a.lastAt ?? "") > (b.lastAt ?? "") ? -1 : 0))
    .slice(0, SHARE_CHATS_MAX)
    .map((c) => ({ cid: c.id, uid: c.with!.uid, username: c.with!.username, name: c.with!.displayName || `@${c.with!.username}`, avatar: c.with!.avatar, ...(c.with!.isOrg ? { isOrg: true } : {}) }));
}
