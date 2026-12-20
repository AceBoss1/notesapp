// The chats row of the #NotesApp share sheet (lib/share-chats.ts). Pure. Run: npm run test:share → "SHARE CHATS OK".
import assert from "node:assert/strict";
import { SHARE_CHATS_MAX, chatContacts, type ShareChat } from "../../lib/share-chats";

const person = (uid: string, extra: Partial<NonNullable<ShareChat["with"]>> = {}) => ({ uid, username: uid, displayName: `Name ${uid}`, avatar: `/${uid}.webp`, ...extra });
const chats: ShareChat[] = [
  { id: "c1", kind: "direct", lastAt: "2026-12-18T10:00:00Z", with: person("ada") },
  { id: "c2", kind: "direct", lastAt: "2026-12-19T09:00:00Z", with: person("acme", { isOrg: true }) },
  { id: "g1", kind: "group", lastAt: "2026-12-19T12:00:00Z" },
  { id: "c3", kind: "direct", lastAt: "2026-12-19T11:00:00Z", with: person("na-notesapp", { official: true }) },
  { id: "c4", kind: "direct", lastAt: "2026-12-17T08:00:00Z", with: person("bisi", { displayName: "" }) },
  { id: "c5", kind: "direct", lastAt: "2026-12-19T13:00:00Z", with: { uid: "x", username: "", displayName: "No handle", avatar: "" } },
];
const row = chatContacts(chats);
// Most recent first; no groups, no NotesApp channel, no one without a handle; an organisation is marked for its square picture.
assert.deepEqual(row.map((c) => c.username), ["acme", "ada", "bisi"]);
assert.deepEqual(row[0], { cid: "c2", uid: "acme", username: "acme", name: "Name acme", avatar: "/acme.webp", isOrg: true });
assert.equal(row[1].isOrg, undefined);
assert.equal(row[2].name, "@bisi", "no name: the handle");
// At most 30.
const many: ShareChat[] = Array.from({ length: 40 }, (_, i) => ({ id: `m${i}`, kind: "direct", lastAt: `2026-12-${String(1 + (i % 28)).padStart(2, "0")}T00:00:00Z`, with: person(`u${i}`) }));
assert.equal(chatContacts(many).length, SHARE_CHATS_MAX);
assert.deepEqual(chatContacts([]), []);

console.log("SHARE CHATS OK");
