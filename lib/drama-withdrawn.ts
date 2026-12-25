// Withdrawn stories (15 Dec 2026). Yolo Yolo, under any season, spelling or added words, centres on the sexual abuse of a 16-year-old;
// NotesApp doesn't carry it in any form, rewritten or not. A series with that title is never shown, listed, shared, published, handed
// over, seeded or edited, for anyone, its creator included. Its creator can still delete it. Kept in its own file so the share cards and
// the feed can check it without loading the rest of lib/drama.ts.
export function withdrawnStory(title: unknown): boolean {
  return String(title ?? "").toLowerCase().replace(/[^a-z]/g, "").includes("yoloyolo");
}

export const WITHDRAWN_MESSAGE = "This story can't be on NotesDrama. You can delete it from your studio.";
