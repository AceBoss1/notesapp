import type { Firestore } from "firebase-admin/firestore";
import { relationOf } from "./media-server";
import { mediaPageVisible, mediaVisible, type MediaPostDoc, type Relation } from "./media-rules";
import { pickPlatforms, type PlatformFrom, type PlatformLink } from "./platform-links";
import { viewTotals } from "./view-totals-server";
import type { ViewTotals } from "./view-totals";

// A member's other #NotesApp profiles, read for one viewer (lib/platform-links.ts has the rules). A few small reads, in parallel, and only
// for the surfaces the page isn't already: one ClockIt-Na page (at most CLOCKIT_PEEK posts), the NotesCube channel's doc, and one
// published NotesDrama series. The checks are the ones each surface already makes:
// - no links for a suspended member or a child profile (every surface 404s them);
// - a teen's (or anyone who hears only from people they follow), or across a block either way: only the #NotesApp profile link
//   (lib/media-rules.ts mediaPageVisible, as the ClockIt-Na profile, the NotesCube channel and the NotesDrama profile rule);
// - ClockIt-Na: a ready ClockIt (a video, or a photo ClockIt) this viewer may see by its audience (mediaVisible), as the ClockIt-Na
//   profile counts them;
// - NotesCube: the channel has a video (cubeChannels/{uid}.videos);
// - NotesDrama: a published series (dramaSeries ownerUid and status, equality only, so no composite index).
type Person = { uid: string; username: string };
export type PlatformOwner = { uid: string; username: string; u: Record<string, unknown> };

export const CLOCKIT_PEEK = 10;

const isClockit = (p: MediaPostDoc | undefined): p is MediaPostDoc => !!p && p.kind === "video" && p.status === "ready" && !!p.video;

export async function platformLinks(db: Firestore, owner: PlatformOwner, rel: Relation, from: PlatformFrom): Promise<PlatformLink[]> {
  const { uid, u } = owner;
  const shown = !!owner.username && u.suspended !== true && u.kid !== true;
  if (!shown) return [];
  const visible = mediaPageVisible(u, rel);
  const none = { clockit: false, cube: false, drama: false };
  if (!visible) return pickPlatforms({ username: owner.username, from, shown, visible, has: none });
  const [clockit, cube, drama] = await Promise.all([
    from === "clockit" ? false : db.collection("mediaPosts").where("ownerUid", "==", uid).where("kind", "==", "video").where("status", "==", "ready").limit(CLOCKIT_PEEK).get()
      .then((s) => s.docs.some((d) => { const p = d.data() as MediaPostDoc; return isClockit(p) && mediaVisible({ owner: u, audience: p.audience, status: p.status, rel }); })),
    from === "cube" ? false : db.doc(`cubeChannels/${uid}`).get().then((s) => Number(s.data()?.videos) > 0),
    from === "drama" ? false : db.collection("dramaSeries").where("ownerUid", "==", uid).where("status", "==", "published").limit(1).get().then((s) => !s.empty),
  ]);
  return pickPlatforms({ username: owner.username, from, shown, visible, has: { clockit, cube, drama } });
}

// The same, starting from a username or a uid (the #NotesApp profile and a chat's contact info, which have no relation read yet).
export async function platformLinksFor(db: Firestore, viewer: Person | null, who: { username: string } | { uid: string }, from: PlatformFrom, now = new Date()): Promise<PlatformLink[]> {
  const found = await ownerFor(db, viewer, who, now);
  return found ? platformLinks(db, found.owner, found.rel, from) : [];
}
// The #NotesApp profile's one call: the links, and their total views on every platform (lib/view-totals.ts) when this viewer may see what
// they post. `self`: it's their own profile, and they may enter the challenge (not a teen's).
export async function profileExtras(db: Firestore, viewer: Person | null, username: string, now = new Date()): Promise<{ platforms: PlatformLink[]; views: ViewTotals | null; self: boolean }> {
  const found = await ownerFor(db, viewer, { username }, now);
  if (!found) return { platforms: [], views: null, self: false };
  const { owner, rel } = found;
  const seen = owner.u.suspended !== true && owner.u.kid !== true && mediaPageVisible(owner.u, rel);
  const [platforms, views] = await Promise.all([platformLinks(db, owner, rel, "notesapp"), seen ? viewTotals(db, owner.uid, now) : null]);
  return { platforms, views, self: rel.self && owner.u.teen !== true };
}
async function ownerFor(db: Firestore, viewer: Person | null, who: { username: string } | { uid: string }, now: Date): Promise<{ owner: PlatformOwner; rel: Relation } | null> {
  let uid = "";
  if ("uid" in who) uid = who.uid;
  else {
    const name = String(who.username ?? "").replace(/^@/, "").trim().toLowerCase();
    if (!/^[a-z0-9._-]{1,40}$/.test(name)) return null;
    uid = String((await db.doc(`usernames/${name}`).get()).data()?.uid ?? "");
  }
  if (!uid || uid.includes("/")) return null;
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || !u.username) return null;
  const owner = { uid, username: String(u.username), u };
  return { owner, rel: await relationOf(db, viewer, owner, now) };
}
