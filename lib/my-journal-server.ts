import type { Firestore } from "firebase-admin/firestore";

// My journal (/write): every entry a member has a hand in, drafts included, read on the server (GET /api/write/mine).
// Before v0.249.1 the page read them from the browser, and only some of them: nothing at all once a member's publishing plan
// ended (their drafts were still there, just hidden behind "Start publishing"), a team member's posts for an organisation only
// while that organisation could still publish, never the drafts they were invited to co-author, and one entry with no text
// broke the whole list. Now it's all three kinds, always, and an odd entry can't hide the rest.
//   own      → authorUid is the member (their own journal)
//   team     → writerUid is the member (written for an organisation)
//   coauthor → the member accepted an invitation to co-author it (coAuthorUids)

export type MyEntryKind = "own" | "team" | "coauthor";
export type MyEntry = {
  id: string;
  kind: MyEntryKind;
  slug: string;
  title: string;
  date: string;
  status: "draft" | "published";
  author: string;
  authorUid: string;
  writerUid: string;
  publishAt: string;
  scheduleError: string;
  viewCount: number;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const iso = (v: unknown): string => {
  if (typeof v === "string") return v;
  const t = v as { toDate?: () => Date; seconds?: number } | null;
  if (t && typeof t.toDate === "function") return t.toDate().toISOString();
  if (t && typeof t.seconds === "number") return new Date(t.seconds * 1000).toISOString();
  return "";
};
const millis = (s: string) => {
  const t = Date.parse(s);
  return Number.isNaN(t) ? 0 : t;
};

export function toMyEntry(id: string, kind: MyEntryKind, x: Record<string, unknown>): MyEntry {
  return {
    id,
    kind,
    slug: str(x.slug),
    title: str(x.title).trim() || "(untitled)",
    date: iso(x.date),
    status: x.status === "published" ? "published" : "draft",
    author: str(x.author),
    authorUid: str(x.authorUid),
    writerUid: str(x.writerUid),
    publishAt: str(x.publishAt),
    scheduleError: str(x.scheduleError),
    viewCount: typeof x.viewCount === "number" ? x.viewCount : 0,
  };
}

// Own first, then team, then co-authored, each entry once; newest first. Drafts and scheduled ones come before published ones of
// the same age only by date, as before.
export function mergeMyEntries(groups: { kind: MyEntryKind; docs: { id: string; data: Record<string, unknown> }[] }[]): MyEntry[] {
  const seen = new Set<string>();
  const out: MyEntry[] = [];
  for (const g of groups) {
    for (const d of g.docs) {
      if (seen.has(d.id)) continue;
      seen.add(d.id);
      out.push(toMyEntry(d.id, g.kind, d.data));
    }
  }
  return out.sort((a, b) => millis(b.date) - millis(a.date));
}

const LIMIT = 1000;

export async function myEntries(db: Firestore, uid: string): Promise<MyEntry[]> {
  const notes = db.collection("notes");
  const [own, team, co] = await Promise.all([
    notes.where("authorUid", "==", uid).limit(LIMIT).get(),
    notes.where("writerUid", "==", uid).limit(LIMIT).get(),
    notes.where("coAuthorUids", "array-contains", uid).limit(LIMIT).get(),
  ]);
  const docs = (s: FirebaseFirestore.QuerySnapshot) => s.docs.map((d) => ({ id: d.id, data: d.data() as Record<string, unknown> }));
  return mergeMyEntries([
    { kind: "own", docs: docs(own) },
    { kind: "team", docs: docs(team) },
    { kind: "coauthor", docs: docs(co) },
  ]);
}
