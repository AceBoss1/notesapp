import type { MetadataRoute } from "next";
import { getAllNotes } from "@/lib/firestore-notes";
import { getAllUsers } from "@/lib/users";
import { CHANNEL_JOURNALS } from "@/lib/journals-directory";
import { NOTESAPP_POSTS } from "@/lib/notesapp-posts";
import { SITE } from "@/lib/site";
import { getAcademy } from "@/lib/courses-server";
import { ACADEMY_LIVE } from "@/lib/courses";
import { CUBE_HOME_URL, PREP_URL } from "@/lib/host";
import { EXAM_IDS } from "@/lib/exam-prep";
import { ARCADE_GAMES } from "@/lib/arcade/catalogue";
import { getAdminDb } from "@/lib/firebase-admin";
import { valentineSettings } from "@/lib/valentine-server";
import { sitemapTournaments, withTimeout } from "@/lib/arcade/tournament-share-server";

// The Valentine challenge's pages, only once they are switched on.
<<<<<<< HEAD
const valentineShown = async () => { try { return (await valentineSettings(getAdminDb())).shown; } catch { return false; } };
=======
const valentinePaths = async () => { try { const s = await valentineSettings(getAdminDb()); return !s.shown ? [] : s.details ? ["", "/show", "/rules"] : [""]; } catch { return []; } };
>>>>>>> push/valentine-visible
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const staticPages: MetadataRoute.Sitemap = [
    { url: `${SITE.url}/`, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE.url}/journals`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE.url}/explore`, changeFrequency: "daily", priority: 0.6 },
    { url: `${SITE.url}/shop`, changeFrequency: "daily", priority: 0.7 },
    ...(ACADEMY_LIVE ? [{ url: `${SITE.url}/academy`, changeFrequency: "daily" as const, priority: 0.7 }] : []),
    { url: `${SITE.url}/pricing`, changeFrequency: "monthly", priority: 0.7 },
    // Naija Exam Prep lives on its own address (lib/host.ts PREP_HOST)
    { url: PREP_URL, changeFrequency: "weekly", priority: 0.8 },
    ...EXAM_IDS.map((e) => ({ url: `${PREP_URL}/${e}`, changeFrequency: "weekly" as const, priority: 0.7 })),
    { url: `${SITE.url}/boost`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/badges`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/gifts`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/coauthoring`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/trending`, changeFrequency: "hourly", priority: 0.6 },
    { url: `${SITE.url}/status`, changeFrequency: "hourly", priority: 0.2 },
    { url: `${SITE.url}/docs`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/changelog`, changeFrequency: "weekly", priority: 0.3 },
    { url: `${SITE.url}/security`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/careers`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE.url}/partners`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE.url}/partners/directory`, changeFrequency: "daily", priority: 0.5 },
    { url: `${SITE.url}/anya`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE.url}/terms`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE.url}/privacy`, changeFrequency: "yearly", priority: 0.2 },
    { url: `${SITE.url}/booking`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/merchstore`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE.url}/brand`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/about`, changeFrequency: "monthly", priority: 0.6 },
    { url: `${SITE.url}/roadmap`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/domains`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/community`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/events`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/teams`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/help`, changeFrequency: "weekly", priority: 0.5 },
    { url: `${SITE.url}/nana`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/challenge`, changeFrequency: "monthly", priority: 0.4 },
<<<<<<< HEAD
    ...(await valentineShown() ? ["", "/show", "/rules"].map((p) => ({ url: `${SITE.url}/valentine${p}`, changeFrequency: "daily" as const, priority: 0.5 })) : []),
=======
    ...(await valentinePaths()).map((p) => ({ url: `${SITE.url}/valentine${p}`, changeFrequency: "daily" as const, priority: 0.5 })),
>>>>>>> push/valentine-visible
    { url: `${SITE.url}/certificates`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/calls`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/life`, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE.url}/life/partners`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/arcade`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/arcade/partners`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/arcade/tournaments`, changeFrequency: "daily", priority: 0.5 },
    // NotesCube, #NotesApp's own video platform (owner, 2 Dec 2026), at its own address like Exam Prep (owner: "NotesCube should stand
    // alone like arcade and life, it should be cube.naapp.tech"); /cube on the main site until that address is set up.
    { url: CUBE_HOME_URL, changeFrequency: "daily", priority: 0.5 },
    ...ARCADE_GAMES.map((g) => ({ url: `${SITE.url}${g.path}`, changeFrequency: "monthly" as const, priority: 0.4 })),
    { url: `${SITE.url}/advertise`, changeFrequency: "monthly", priority: 0.5 },

    { url: `${SITE.url}/advertise/specifications`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/organisations`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${SITE.url}/store-selling`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/books`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/hotels`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/logistics`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${SITE.url}/track`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${SITE.url}/contact`, changeFrequency: "yearly", priority: 0.5 },
  ];

  // @notesapp's 5 hardcoded posts — real URLs, not in Firestore, so
  // they need to be added by hand rather than via getAllNotes().
  const notesappPostPages: MetadataRoute.Sitemap = NOTESAPP_POSTS.map((p) => ({
    url: `${SITE.url}/u/notesapp/posts/${p.slug}`,
    changeFrequency: "yearly",
    priority: 0.3,
  }));

  let notePages: MetadataRoute.Sitemap = [];
  let profilePages: MetadataRoute.Sitemap = [];

  try {
    const notes = await getAllNotes({ publishedOnly: true });
    notePages = notes.map((n) => ({
      url: `${SITE.url}/journals/${n.slug}`,
      lastModified: n.date ? new Date(n.date) : undefined,
      changeFrequency: "monthly",
      priority: 0.7,
    }));
  } catch {
    // Firestore unreachable at build time — sitemap still ships with
    // static pages; /journals/[slug] pages are still crawlable via
    // /journals itself.
  }

  try {
    const users = await getAllUsers();
    const channelUsernames = new Set(CHANNEL_JOURNALS.map((c) => c.username));
    profilePages = [
      // Both synthetic channels — no `users` doc, so getAllUsers()
      // never returns them.
      ...CHANNEL_JOURNALS.map((c) => ({
        url: `${SITE.url}/u/${c.username}`,
        changeFrequency: "weekly" as const,
        priority: 0.5,
      })),
      ...users
        .filter((u) => !channelUsernames.has(u.username))
        .map((u) => ({
          url: `${SITE.url}/u/${u.username}`,
          changeFrequency: "monthly" as const,
          priority: 0.4,
        })),
    ];
  } catch {
    // same fallback as above
  }

  // Published Notes Academy courses (getAcademy is cached and never throws).
  const coursePages: MetadataRoute.Sitemap = ACADEMY_LIVE
    ? (await getAcademy()).map((c) => ({ url: `${SITE.url}/academy/${c.slug}`, lastModified: c.publishedAt ? new Date(c.publishedAt) : undefined, changeFrequency: "weekly" as const, priority: 0.6 }))
    : [];

  // Every public Notes Arcade tournament (owner, 24 Nov 2026: "share cards and sitemap entries for each tournament"; §2 "in the sitemap").
  // Drafts never. Like the other Arcade pages, on the main address (/arcade/…), not arcade.<domain>. A build without Firestore, or a slow
  // one, gives none rather than failing or hanging the build.
  const tournaments = await withTimeout((async () => sitemapTournaments(getAdminDb()))(), 4000);
  const tournamentPages: MetadataRoute.Sitemap = (tournaments ?? []).map((t) => ({
    url: `${SITE.url}/arcade/tournaments/${t.id}`, lastModified: t.updatedAt ? new Date(t.updatedAt) : undefined, changeFrequency: "daily" as const, priority: 0.5,
  }));

  return [...staticPages, ...notesappPostPages, ...notePages, ...coursePages, ...tournamentPages, ...profilePages];
}
