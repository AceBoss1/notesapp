import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { DRAMA_DOC_MAX, DRAMA_SCRIPT_MAX, cleanMusic, cleanStory, emptyStory, episodeCoverOf, parseScript, publishProblem, storyBytes, storyChars, type DramaCharacter } from "./drama";
import { DRAMA_SEED_COVER_TYPES, DRAMA_SEED_SHOWS, mergeSayings, seedSeasonId, type DramaSeedShow } from "./drama-seeds";
import { deleteSeries, imageDone, imageStart, memberName, realMediaDeps, type MediaDeps } from "./drama-server";
import { SONGS } from "./songs";

// Admin → NotesDrama, "Seed dramas" (lib/drama-seeds.ts says what and why). Super admins and the owner only (app/api/admin/drama-seeds).
// Each season is a series of its own owned by the show's author, with a fixed id, linked to its Season 1 (lib/drama-server.ts seasons):
// seeding again rewrites the same seasons in place, keeps their views, prices and publish date, and keeps any voice, role or look the
// author set for a character since. The cover goes up the way the editor's does (imageStart/imageDone), and isn't sent again when the
// same picture is already there. The author's older copies of the same show are deleted only when the admin ticks it, after seeding.
export class DramaSeedError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
const COL = "dramaSeries";

export type DramaSeedSeasonPlan = { season: number; id: string; exists: boolean; status?: string; episodes?: number; hasCover?: boolean; coverHash?: string };
export type DramaSeedOld = { id: string; title: string; episodes: number; status: string; createdAt: string };
export type DramaSeedPlan = {
  key: string; title: string; seasons: number; ownerUsername: string; ownerFound: boolean; ownerName?: string; music?: string;
  plan: DramaSeedSeasonPlan[]; old: DramaSeedOld[]; blocked?: string;
};

const showOf = (key: unknown, shows: DramaSeedShow[]) => {
  const s = shows.find((x) => x.key === key);
  if (!s) throw new DramaSeedError("Which drama?", 400);
  return s;
};
const seasonNo = (show: DramaSeedShow, n: unknown) => {
  const v = Number(n);
  if (!Number.isInteger(v) || v < 1 || v > show.seasons) throw new DramaSeedError(`${show.title} has seasons 1 to ${show.seasons}.`, 400);
  return v;
};
async function ownerOf(db: Firestore, username: string): Promise<{ uid: string; name: string } | null> {
  const u = username.trim().replace(/^@/, "").toLowerCase();
  const byDoc = String((await db.doc(`usernames/${u}`).get()).data()?.uid ?? "");
  const uid = byDoc || (await db.collection("users").where("username", "==", u).limit(1).get()).docs[0]?.id || "";
  return uid ? { uid, name: await memberName(db, uid) } : null;
}
async function needOwner(db: Firestore, show: DramaSeedShow) {
  const o = await ownerOf(db, show.ownerUsername);
  if (!o) throw new DramaSeedError(`No member has the username @${show.ownerUsername}, so ${show.title} can't be seeded.`, 404);
  return o;
}
const sameTitle = (a: unknown, b: string) => String(a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
// The author's other series with the show's title that no seed made: the copies "Delete the old one" removes.
async function oldCopies(db: Firestore, uid: string, show: DramaSeedShow): Promise<DramaSeedOld[]> {
  const q = await db.collection(COL).where("ownerUid", "==", uid).limit(60).get();
  return q.docs
    .filter((d) => sameTitle(d.data().title, show.title) && !d.data().seedKey && !d.id.startsWith(`${show.key}-s`))
    .map((d) => ({ id: d.id, title: String(d.data().title), episodes: Array.isArray(d.data().episodes) ? d.data().episodes.length : 0, status: String(d.data().status ?? "draft"), createdAt: String(d.data().createdAt ?? "") }));
}

export async function planDramaSeeds(db: Firestore, shows: DramaSeedShow[] = DRAMA_SEED_SHOWS): Promise<DramaSeedPlan[]> {
  return Promise.all(shows.map(async (show) => {
    const owner = await ownerOf(db, show.ownerUsername);
    const song = show.music ? SONGS.find((x) => x.id === show.music!.song) : undefined;
    const plan = await Promise.all(Array.from({ length: show.seasons }, async (_, i) => {
      const id = seedSeasonId(show.key, i + 1);
      const d = (await db.collection(COL).doc(id).get()).data();
      return d
        ? { season: i + 1, id, exists: true, status: String(d.status ?? "draft"), episodes: Array.isArray(d.episodes) ? d.episodes.length : 0, hasCover: d.coverMine === true, ...(typeof d.seedCover === "string" ? { coverHash: d.seedCover } : {}) }
        : { season: i + 1, id, exists: false };
    }));
    const taken = owner ? null : `No member has the username @${show.ownerUsername}.`;
    const theirs = owner ? (await Promise.all(plan.filter((p) => p.exists).map(async (p) => (await db.collection(COL).doc(p.id).get()).data()?.ownerUid === owner.uid))).every(Boolean) : true;
    return {
      key: show.key, title: show.title, seasons: show.seasons, ownerUsername: show.ownerUsername, ownerFound: !!owner, ...(owner ? { ownerName: owner.name } : {}),
      ...(song ? { music: song.title } : {}), plan, old: owner ? await oldCopies(db, owner.uid, show) : [],
      ...(taken ? { blocked: taken } : !theirs ? { blocked: `A season's address is already used by another member's series, so ${show.title} can't be seeded.` } : {}),
    };
  }));
}

// One season from its text: laid out word for word (lib/drama.ts parseScript), checked that nothing was dropped and that it fits, then
// written. Season 2 onward needs its Season 1 seeded first.
export async function seedDramaSeason(db: Firestore, input: { key?: unknown; season?: unknown; text?: unknown; publish?: unknown }, now = new Date(), shows: DramaSeedShow[] = DRAMA_SEED_SHOWS) {
  const show = showOf(input.key, shows);
  const n = seasonNo(show, input.season);
  const text = typeof input.text === "string" ? input.text : "";
  if (text.trim().length < 40) throw new DramaSeedError(`Season ${n} of ${show.title} is empty.`, 400);
  if (text.length > DRAMA_SCRIPT_MAX) throw new DramaSeedError(`Season ${n} of ${show.title} is longer than one series takes (${DRAMA_SCRIPT_MAX.toLocaleString("en-GB")} characters).`, 413);
  const owner = await needOwner(db, show);
  const id = seedSeasonId(show.key, n);
  const ref = db.collection(COL).doc(id);
  const old = (await ref.get()).data();
  if (old && old.ownerUid !== owner.uid) throw new DramaSeedError(`${id} is another member's series, so it wasn't changed.`, 409);
  const first = seedSeasonId(show.key, 1);
  if (n > 1) {
    const s1 = (await db.collection(COL).doc(first).get()).data();
    if (!s1 || s1.ownerUid !== owner.uid) throw new DramaSeedError(`Seed Season 1 of ${show.title} first.`, 409);
  }

  const parsed = parseScript(text, { ...emptyStory(show.genre, show.language), title: show.title });
  const story = { ...parsed, title: show.title, logline: show.logline, genre: show.genre, language: show.language };
  const given = text.replace(/^\s*Episode\s+\d+\s*:/gim, "").replace(/\s+/g, "").length, kept = storyChars(story);
  if (!story.episodes.length || kept < given * 0.97)
    throw new DramaSeedError(`Season ${n} of ${show.title} didn't lay out whole (${Math.round((100 * kept) / Math.max(1, given))}% of its words), so it wasn't saved.`, 422);
  // What the author set for a character since (a voice, an age, a role, a look) stays.
  if (old) {
    const before = new Map(cleanStory(old).characters.map((c) => [c.name.toLowerCase(), c]));
    story.characters = story.characters.map((c): DramaCharacter => {
      const b = before.get(c.name.toLowerCase());
      return b ? { ...c, ...(b.role ? { role: b.role } : {}), ...(b.look ? { look: b.look } : {}), ...(b.voice ? { voice: b.voice } : {}), ...(b.age ? { age: b.age } : {}) } : c;
    });
  }
  // How to say words: the show's list, with the writer's own changes kept (theirs wins for the same word), and each scene's own list.
  story.sayings = mergeSayings(old ? cleanStory(old).sayings ?? [] : [], show.sayings ?? []);
  if (old) {
    const before = cleanStory(old).episodes;
    // An episode cover the writer drew or uploaded stays too (Adams, 15 Dec 2026).
    story.episodes = story.episodes.map((e, i) => ({ ...e, ...episodeCoverOf(before[i]), scenes: e.scenes.map((sc, j) => {
      const keep = before[i]?.scenes[j]?.sayings;
      return keep?.length ? { ...sc, sayings: keep } : sc;
    }) }));
  }
  const bytes = storyBytes(story);
  if (bytes > DRAMA_DOC_MAX) throw new DramaSeedError(`Season ${n} of ${show.title} is too big for one series (${Math.round(bytes / 1000)} KB).`, 413);
  const problem = publishProblem(story);
  if (problem) throw new DramaSeedError(`Season ${n} of ${show.title}: ${problem}`, 422);

  const song = show.music ? SONGS.find((x) => x.id === show.music!.song) : undefined;
  const music = song && show.music
    ? cleanMusic({ song: song.id, from: show.music.from, to: Math.min(show.music.to, song.durationSec), title: song.title, artist: song.artist, by: song.ownerUsername, src: song.src, length: song.durationSec })
    : null;
  const at = now.toISOString();
  const publish = input.publish === true;
  const status = publish ? "published" : old?.status === "published" ? "published" : "draft";
  await ref.set({
    ...story, ...(music ? { music } : {}), ownerUid: owner.uid, ownerName: owner.name, idea: show.logline, assist: "none", source: "story", seedKey: show.key,
    status, updatedAt: at, ...(old ? {} : { createdAt: at, views: 0 }),
    ...(status === "published" && !old?.publishedAt ? { publishedAt: at } : {}),
    ...(n > 1 ? { seasonOf: first, season: n } : { seasonOf: FieldValue.delete(), season: FieldValue.delete() }),
  }, { merge: true });
  return { id, season: n, created: !old, status, episodes: story.episodes.length, scenes: story.episodes.reduce((a, e) => a + e.scenes.length, 0), characters: story.characters.length, kb: Math.round(bytes / 1000) };
}

// The season's cover, as the editor uploads one: an upload address, then "done". Skipped when the same picture is already its cover.
export async function seedCoverStart(db: Firestore, input: { key?: unknown; season?: unknown; type?: unknown; size?: unknown; hash?: unknown }, deps: MediaDeps = realMediaDeps(), now = new Date(), shows: DramaSeedShow[] = DRAMA_SEED_SHOWS) {
  const show = showOf(input.key, shows);
  const n = seasonNo(show, input.season);
  const hash = typeof input.hash === "string" && /^[a-f0-9]{64}$/.test(input.hash) ? input.hash : "";
  if (!(DRAMA_SEED_COVER_TYPES as readonly string[]).includes(String(input.type))) throw new DramaSeedError("Covers can be JPEG, PNG or WebP.", 400);
  const owner = await needOwner(db, show);
  const id = seedSeasonId(show.key, n);
  const d = (await db.collection(COL).doc(id).get()).data();
  if (!d || d.ownerUid !== owner.uid) throw new DramaSeedError(`Seed Season ${n} of ${show.title} before its cover.`, 409);
  if (hash && d.seedCover === hash && d.coverMine === true) return { skip: true as const };
  return imageStart(db, owner.uid, id, { kind: "cover" }, { type: input.type, size: input.size }, deps, now);
}
export async function seedCoverDone(db: Firestore, input: { key?: unknown; season?: unknown; uploadId?: unknown; hash?: unknown }, deps: MediaDeps = realMediaDeps(), now = new Date(), shows: DramaSeedShow[] = DRAMA_SEED_SHOWS) {
  const show = showOf(input.key, shows);
  const n = seasonNo(show, input.season);
  const owner = await needOwner(db, show);
  const s = await imageDone(db, owner.uid, input.uploadId, deps, now);
  if (s.id !== seedSeasonId(show.key, n)) throw new DramaSeedError("That upload was for another season.", 409);
  const hash = typeof input.hash === "string" && /^[a-f0-9]{64}$/.test(input.hash) ? input.hash : "";
  if (hash) await db.collection(COL).doc(s.id).set({ seedCover: hash }, { merge: true });
  return { id: s.id, cover: s.cover };
}

// The author's older copies of the show (same title, not seeded): deleted only when the admin ticks it, and only once Season 1 is there.
export async function deleteOldCopies(db: Firestore, input: { key?: unknown }, deps: MediaDeps = realMediaDeps(), shows: DramaSeedShow[] = DRAMA_SEED_SHOWS) {
  const show = showOf(input.key, shows);
  const owner = await needOwner(db, show);
  const s1 = (await db.collection(COL).doc(seedSeasonId(show.key, 1)).get()).data();
  if (!s1 || s1.ownerUid !== owner.uid) throw new DramaSeedError(`Seed Season 1 of ${show.title} before deleting the old copy.`, 409);
  const old = await oldCopies(db, owner.uid, show);
  for (const o of old) await deleteSeries(db, owner.uid, o.id, deps);
  return { deleted: old.map((o) => o.id) };
}
