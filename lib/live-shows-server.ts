// Go live with Media Studio Pro, the server side (lib/live-shows.ts, docs/MEDIA_STUDIO_PRO.md). A show is `liveShows/{id}`, read and
// written only through POST /api/lives (firestore.rules keeps browsers out). Nothing about a show is public, and nobody is told anything
// until the host presses Go on air: that starts an ordinary profile live with the show's settings, its team as the live's moderators, and
// its graphics on air.
import type { Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { r2PublicUrl } from "./r2";
import { POSTER_FOLDER } from "./rooms-live";
import { getRoomSettings } from "./rooms-server";
import { ELECTION_MODS_MAX } from "./election-coverage";
import { isElectionHost } from "./election-coverage-server";
import { pictureFor } from "./picture-size-server";
import { goLiveCheck, startProfileLive } from "./profile-lives-server";
import { STUDIO_FOLDER, applyStudioPatch, cleanLine, ownStudioFile, studioAllowed, studioOf } from "./studio";
import { LIVE_CATEGORIES } from "./live-popularity";
import { crewProducers } from "./studio-crew-server";
import {
  ROLE_PERMS, SHOWS_MAX, SHOW_TEAM_MAX, cleanAudience, cleanTeam, cleanWhere, newShow, showChecklist, suiteOf, suiteStudio, teamMods, type ShowDoc, type ShowView,
} from "./live-shows";

const ID = /^[A-Za-z0-9_-]{6,40}$/;
const col = (db: Firestore) => db.collection("liveShows");

async function ownShow(db: Firestore, uid: string, id: unknown): Promise<{ ref: FirebaseFirestore.DocumentReference; s: ShowDoc }> {
  if (!ID.test(String(id ?? ""))) throw new CommunityError(404, "That show wasn't found.");
  const ref = col(db).doc(String(id));
  const s = (await ref.get()).data() as ShowDoc | undefined;
  // Someone else's show reads as not found: nothing about it is given away.
  if (!s || s.hostUid !== uid) throw new CommunityError(404, "That show wasn't found.");
  return { ref, s: { ...s, studio: studioOf(s) } };
}
const view = (id: string, s: ShowDoc): ShowView & { ready: ReturnType<typeof showChecklist> } => ({ id, ...s, studio: studioOf(s), ready: showChecklist({ ...s, studio: studioOf(s) }) });

// The shows a member is getting ready (newest first), for Go live's list.
export async function myShows(db: Firestore, uid: string): Promise<{ id: string; title: string; suite: string; updatedAt: string }[]> {
  const snap = await col(db).where("hostUid", "==", uid).limit(40).get();
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as ShowDoc) })).filter((s) => s.status === "draft")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, SHOWS_MAX).map((s) => ({ id: s.id, title: s.title, suite: s.suite, updatedAt: s.updatedAt }));
}

export async function createShow(db: Firestore, uid: string, input: { title?: unknown; clockit?: unknown }, now = new Date()) {
  const gate = await goLiveCheck(db, uid, now);
  if (!gate.ok) throw new CommunityError(403, gate.why);
  if ((await myShows(db, uid)).length >= SHOWS_MAX) throw new CommunityError(400, `You have ${SHOWS_MAX} shows getting ready. Go on air with one, or delete one first.`);
  const ref = col(db).doc();
  const s = newShow(uid, cleanLine(input.title, 120), now, input.clockit !== false);
  await ref.set(s);
  return { show: view(ref.id, s) };
}

export async function readShow(db: Firestore, uid: string, id: unknown) {
  const { ref, s } = await ownShow(db, uid, id);
  return { show: view(ref.id, s), screenOk: !!(await pictureFor(db, uid, undefined, new Date(), "screen")) }; // may be shown only on an event's screen (lib/screen-link.ts)
}

// Saves what the host changed, field by field. `studio` is a patch of the graphics, cleaned exactly as on air (lib/studio.ts).
export async function saveShow(db: Firestore, uid: string, id: unknown, b: Record<string, unknown>, now = new Date()) {
  const { ref, s } = await ownShow(db, uid, id);
  if (s.status !== "draft") throw new CommunityError(409, "This show has gone on air.");
  const next: ShowDoc = { ...s };
  if ("title" in b) next.title = cleanLine(b.title, 120);
  if ("audience" in b) next.audience = cleanAudience(b.audience, s.audience);
  if ("category" in b) next.category = (LIVE_CATEGORIES as readonly string[]).includes(String(b.category)) ? String(b.category) : "";
  for (const k of ["gifts", "notify", "guests", "record"] as const) if (typeof b[k] === "boolean") next[k] = b[k] as boolean;
  if ("where" in b) next.where = cleanWhere(b.where, s.where);
  if (next.audience !== "everyone") next.where = { ...next.where, cube: false };
  if (next.audience === "screen") { next.where = { ...next.where, clockit: false, streams: [] }; next.notify = next.gifts = next.record = false; }
  if ("team" in b) {
    const t = cleanTeam(b.team);
    if (!t.ok) throw new CommunityError(400, t.error);
    next.team = t.team;
  }
  if (b.checked && typeof b.checked === "object") {
    const c = b.checked as Record<string, unknown>;
    next.checked = { ...s.checked, ...(typeof c.cameras === "boolean" ? { cameras: c.cameras } : {}), ...(typeof c.sound === "boolean" ? { sound: c.sound } : {}) };
  }
  if ("suite" in b) {
    const suite = suiteOf(b.suite);
    next.suite = suite?.id ?? "";
    if (suite) next.studio = suiteStudio(next.studio, suite, next.title);
  }
  if (b.studio !== undefined) {
    let base = "";
    try { base = r2PublicUrl(""); } catch { /* no storage set up: every file is refused */ }
    const out = applyStudioPatch(next.studio, b.studio, { file: (url) => ownStudioFile(url, base, uid, [POSTER_FOLDER, STUDIO_FOLDER]), stage: [uid] });
    if (!out.ok) throw new CommunityError(400, out.error);
    next.studio = { ...out.studio, on: false };
  }
  next.updatedAt = now.toISOString();
  await ref.set(next);
  return { show: view(ref.id, next) };
}

export async function deleteShow(db: Firestore, uid: string, id: unknown) {
  const { ref, s } = await ownShow(db, uid, id);
  if (s.status !== "draft") throw new CommunityError(409, "This show has gone on air.");
  await ref.delete();
  return { ok: true };
}

// Go on air: an ordinary profile live with everything the show holds. The graphics go on air straight away (the studio switched on) when
// the host may use the studio (Admin → Limits → Media Live Studio PRO: every host); otherwise the live starts without them and says why.
export async function airShow(db: Firestore, uid: string, id: unknown, now = new Date(), start = startProfileLive) {
  const { ref, s } = await ownShow(db, uid, id);
  if (s.status !== "draft") {
    if (s.roomId) return { id: s.roomId, already: true };
    throw new CommunityError(409, "This show has gone on air.");
  }
  if (s.title.trim().length < 3) throw new CommunityError(400, "Give your show a title first, like Tolu & Femi's Wedding.");
  // Producers in the host's reporters' team (lib/studio-crew.ts) help run every show, after the people named for this one.
  const named = teamMods(s.team);
  const mods = [...named, ...(await crewProducers(db, uid).catch(() => [])).map((who) => ({ who, perms: ROLE_PERMS.producer }))].slice(0, (await isElectionHost(db, uid, now)) ? ELECTION_MODS_MAX : SHOW_TEAM_MAX);
  const r = await start(db, uid, {
    title: s.title, audience: s.audience, gifts: s.gifts, notify: s.notify, guests: s.guests, record: s.record,
    destinations: { clockit: s.where.clockit, cube: s.where.cube, linkedin: false }, ...(s.where.streams.length ? { streams: s.where.streams } : {}),
    ...(s.category ? { category: s.category } : {}), ...(mods.length ? { mods } : {}),
  }, now);
  const everyone = (await getRoomSettings(db)).studioEveryone === 1;
  const room = db.doc(`communityRooms/${r.id}`);
  const doc = (await room.get()).data() as { staffPass?: boolean } | undefined;
  const allowed = studioAllowed(doc ?? {}, everyone);
  // A Pro live: 9 on air and 12 backstage; the host starts alone on air, and everyone who joins the stage waits backstage until taken.
  // Cameras carry no names in a Media Studio Pro show (owner, 27 Dec 2026): names go on screen from the straps saved in Banners.
  await room.update({ pro: true, program: [uid], stageVideo: true, ...(allowed ? { studio: { ...s.studio, tileNames: false, on: true, at: now.toISOString() } } : { "studio.tileNames": false }) });
  await ref.update({ status: "aired", roomId: r.id, updatedAt: now.toISOString() });
  const note = allowed ? r.note : `${r.note ? `${r.note} ` : ""}Your graphics are saved, but the studio isn't open to every host right now.`.trim();
  return { ...r, ...(note ? { note } : {}) };
}
