import { resolveAuthorUsername } from "./journals-directory";

// Whose name a journal goes out under. Kept apart from components/NoteForm.tsx (which loads the browser's Firebase) so the
// maintenance fix (lib/backfills.ts) and the tests can use it.

// The identities an admin can publish under from Admin → Journals. Kept identical to Precheks' own author_role text on purpose:
// this writes into the shared `notes` document, and Precheks renders author_role verbatim on its own note pages. NotesApp's own
// framing of these two people (Founder/CEO, Guest Writer) is applied at the UI level only, in lib/admin.ts +
// app/u/[username]/page.tsx, never written back into shared data.
export const ADMIN_IDENTITIES = [
  {
    name: "Chimdinma Onwuegbu",
    role: "Founder & Lead Consultant",
    avatar: "/images/headshots/chimdinma-onwuegbu-2-professional.jpeg",
  },
  {
    name: "Emmanuel Adams",
    role: "Business Development Lead",
    avatar: "/images/headshots/emmanuel-adams-1.jpeg",
  },
  {
    // @na-notesapp: everything cross-posted from the official social handles. Unlike the other two, this is a genuinely new
    // identity (not one Precheks already has), so there's no "keep it identical to Precheks" constraint on its role text.
    name: "NotesApp",
    role: "Official Channel",
    avatar: "/images/brand/notesapp-icon.webp",
  },
] as const;

const IDENTITY_NAMES: string[] = ADMIN_IDENTITIES.map((a) => a.name);
const IDENTITY_USERNAMES: string[] = ADMIN_IDENTITIES.map((a) => resolveAuthorUsername(a.name)).filter((u): u is string => !!u);

export function isAdminIdentity(n: { author?: string; authorUsername?: string }): boolean {
  return (!!n.authorUsername && IDENTITY_USERNAMES.includes(n.authorUsername)) || (!!n.author && IDENTITY_NAMES.includes(n.author));
}

// True when a journal belongs to a member or an organisation, not to one of the admin identities above. An admin who opens one
// from Admin → Journals (to fix it, or to publish it for them) keeps its byline: the writer's name, @username, picture and
// account stay on it. Before v0.249.1 the admin editor wrote its own picked identity over them.
export function keepsWritersByline(n: { author?: string; authorUid?: string; authorUsername?: string; writerUid?: string } | undefined): boolean {
  if (!n) return false;
  if (n.writerUid) return true; // written for an organisation by a team member
  if (n.authorUsername) return !IDENTITY_USERNAMES.includes(n.authorUsername);
  if (n.author) return !IDENTITY_NAMES.includes(n.author);
  return !!n.authorUid;
}

// The maintenance fix for journals already published under an admin identity by mistake: a journal whose account (authorUid)
// is a member's, but whose byline is an admin identity's, gets its writer's byline back from their profile as it is now. The
// founders' own accounts (whose profile has that identity's username) are left alone.
export type BylineNote = { author?: string; authorUid?: string; authorUsername?: string; author_role?: string; author_avatar?: string; writerUid?: string };
export type BylineProfile = { username: string; displayName: string; avatar: string; roleLabel: string; organisation: boolean };
export type BylinePlan = { set: Record<string, string>; unsure: string[] };

export async function planBylineRepair(n: BylineNote, profileOf: (uid: string) => Promise<BylineProfile | null>): Promise<BylinePlan> {
  if (!n.authorUid || !isAdminIdentity(n)) return { set: {}, unsure: [] };
  const p = await profileOf(n.authorUid);
  if (!p) return { set: {}, unsure: [`shown as "${n.author ?? n.authorUsername}" but its account has no profile`] };
  if (p.username && (p.username === n.authorUsername || (!n.authorUsername && p.displayName === n.author))) return { set: {}, unsure: [] };
  if (!p.username) return { set: {}, unsure: [`shown as "${n.author ?? n.authorUsername}" but its account has no username`] };
  const want = {
    author: p.displayName || p.username,
    authorUsername: p.username,
    author_avatar: p.avatar,
    author_role: n.writerUid || p.organisation ? "Organisation channel" : p.roleLabel,
  };
  const set = Object.fromEntries(Object.entries(want).filter(([k, v]) => (n as Record<string, unknown>)[k] !== v));
  return { set, unsure: [] };
}
