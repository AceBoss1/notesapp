import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateContent } from "../content-checks-server";
import { sendPushToMany } from "../push-server";
import { CUBE_LIVE_OPEN_EARLY_MS, type CubeVideoDoc, type CubeVideoView } from "./types";
import {
  CUBE_BELL_FANOUT_MAX, CubeError, cleanCategory, cleanDescription, cleanPicture, cleanStartsAt, cleanTitle, comingUp, cubeWatchHref, isPublished,
  liveStateOf, scheduledVisibility, type CubeViewer,
} from "./rules";
import { formatStart } from "./format";
import { ensureChannel, orIndexless, recountVideos, snapVideo, toVideoDoc, videoTerms, type CubeVideoStored } from "./core-server";
import { cards } from "./feed-server";
import { visibleVideo } from "./watch-server";
import { ringBell, type CubeDeps } from "./studio-server";

// Premieres and scheduled lives on NotesCube (Adams, 19 Dec 2026: "one should be able to schedule a live with a cover image and link is
// generated for the live so people can start liking commenting sharing and subscribing to the live. Same also a movie or video, one can
// schedule a video drop date like a premiere whereby they upload their movie or series or video with covers and links are generated so
// people can start engagement").
//
// Both are cubeVideos docs with `startsAt`, so the watch page, likes, comments, shares, gifts and Subscribe work on them from the moment
// they are scheduled (rules.ts canSee: they are published), while they stay out of the feeds, search and channel lists until their time
// (rules.ts listable) and show in their own "Coming up" rows instead (upcoming() below).
//   A premiere: a finished video or audio, published with a start time (studio-server.ts publishVideo with startsAt). It needs a cover of
//     its own (a Stream frame would give its player address away early). It plays from startsAt; publishedAt is startsAt, so it lands in
//     "latest" at its time. Release now (reschedule with now) brings it forward.
//   A scheduled live (kind "live", scheduleLive below): a title, words, a cover and a time, no file. From 15 minutes before its time the host
//     goes live from it (Notes Live, /lives/start?to=cube&scheduled=<id>; lib/profile-lives-server.ts startProfileLive), which links the
//     room (liveRoomId); its page then sends people into the live, and after it ends to its replay on NotesCube, when there is one.
// Remind me: cubeReminders/{uid}_{videoId} { uid, videoId, at }, counted on the video (`reminders`). Bells (sweepUpcoming, from the
// 15-minute reminders job): about an hour before, to people with a reminder; then once in the 15 minutes before its time (a premiere) or
// until the host goes live (a live), to people with a reminder and, for a public premiere, subscribers with the bell on. A move tells
// people with a reminder the new time. Subscribers with the bell on also hear once when it is scheduled (studio-server.ts ringBell).

const LAGOS = "Africa/Lagos";
const REMIND_MAX = 5_000;
type Push = (db: Firestore, uids: string[], p: { title: string; body: string; url: string }) => Promise<number>;
const realPush: Push = (db, uids, p) => sendPushToMany(db, uids, p);

async function ownItem(db: Firestore, uid: string, id: string): Promise<CubeVideoStored> {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new CubeError(404, "That video wasn't found.");
  const v = snapVideo(await db.doc(`cubeVideos/${id}`).get());
  if (!v || v.channelUid !== uid || v.status === "removed") throw new CubeError(404, "That video wasn't found.");
  return v;
}

// ── Schedule a live ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Who may: whoever may go live on #NotesApp now (goLiveCheck: 18 and over, not suspended or stopped from going live, Go live switched on),
// passed in by the route so this file doesn't pull in the rooms. The words and the cover go through the content checks first.
export async function scheduleLive(
  db: Firestore, me: CubeViewer, input: { title?: unknown; description?: unknown; category?: unknown; thumbnail?: unknown; startsAt?: unknown; visibility?: unknown },
  deps: Pick<CubeDeps, "mediaBase">, mayGoLive: { ok: true } | { ok: false; why: string }, now = new Date(),
): Promise<{ video: CubeVideoDoc }> {
  if (me.kid || me.teen) throw new CubeError(403, "Going live is for members 18 and over. Teen-mode and child accounts can still watch lives.");
  if (me.suspended) throw new CubeError(403, "Your account can't go live right now.");
  if (!mayGoLive.ok) throw new CubeError(403, mayGoLive.why);
  if (!me.username) throw new CubeError(400, "Finish setting up your profile first.");
  const title = cleanTitle(input.title), description = cleanDescription(input.description);
  const category = input.category === undefined || input.category === "" ? "Other" : cleanCategory(input.category);
  const thumbnail = cleanPicture(input.thumbnail, deps.mediaBase, "cover picture");
  if (!thumbnail) throw new CubeError(400, "Add a cover picture: it is what people see and share before the live starts.");
  const startsAt = cleanStartsAt(input.startsAt, now), visibility = scheduledVisibility(input.visibility);
  const pending = (await db.collection("cubeVideos").where("channelUid", "==", me.uid).where("kind", "==", "live").limit(60).get()).docs
    .map((d) => snapVideo(d)!).filter((v) => v.status !== "removed" && comingUp(v, now));
  if (pending.length >= 20) throw new CubeError(429, "You have 20 lives coming up already. Go live with one, or delete one, before scheduling another.");
  const channel = await ensureChannel(db, me.uid, now);
  const ref = db.collection("cubeVideos").doc();
  const at = now.toISOString();
  const doc: CubeVideoStored = {
    id: ref.id, channelUid: me.uid, kind: "live", title, description, tags: [], category, visibility, status: "ready", thumbnail,
    views: 0, likes: 0, dislikes: 0, comments: 0, reminders: 0, createdAt: at, updatedAt: at, startsAt, scheduledAt: at,
    young: !!channel.young, searchTerms: videoTerms({ title, tags: [] }, channel), channelName: channel.name, channelUsername: channel.username,
  };
  // Saved unpublished first, so a check that holds it for review has a document to publish later ("restore").
  await ref.set(doc);
  await gateContent(db, {
    uid: me.uid, kind: "cube_video", label: title, text: [title, description].filter(Boolean).join("\n"), pictures: [thumbnail], path: `cubeVideos/${ref.id}`,
    where: { href: cubeWatchHref(ref.id) }, restore: { update: { publishedAt: at } }, takedown: { update: { status: "failed", failedReason: "Taken down: our content check found something that breaks the rules. See your account page to ask for a review." } },
  });
  await ref.update({ publishedAt: at });
  const saved = { ...doc, publishedAt: at };
  if (visibility === "public") await ringBell(db, saved, now).catch(() => 0);
  return { video: toVideoDoc(saved) };
}

// ── Move it, or release a premiere now ──────────────────────────────────────────────────────────────────────────────────────────
// A premiere waiting or a live not started yet gets a new time (people with a reminder are told); `now` releases a premiere at once
// (people with a reminder and bell subscribers hear it is premiering).
export async function reschedule(db: Firestore, me: CubeViewer, id: string, input: { startsAt?: unknown; now?: unknown }, now = new Date(), push: Push = realPush): Promise<{ video: CubeVideoDoc }> {
  if (me.suspended || me.kid) throw new CubeError(403, "Your account can't change videos right now.");
  const v = await ownItem(db, me.uid, id);
  if (!v.startsAt || !isPublished(v) || !comingUp(v, now)) throw new CubeError(409, v.kind === "live" && v.liveRoomId ? "This live has started already." : "This isn't scheduled any more.");
  const ref = db.doc(`cubeVideos/${id}`);
  const at = now.toISOString();
  if (input.now === true) {
    if (v.kind === "live") throw new CubeError(400, "Go live from it instead: Go live now.");
    const patch = { startsAt: at, publishedAt: at, updatedAt: at, scheduledAt: at, soonBelled: true, hourBelled: true };
    await ref.update(patch);
    const saved = { ...v, ...patch };
    await recountVideos(db, me.uid);
    await tellStarting(db, saved, now, push).catch(() => 0);
    return { video: toVideoDoc(saved) };
  }
  const startsAt = cleanStartsAt(input.startsAt, now);
  if (startsAt === v.startsAt) return { video: toVideoDoc(v) };
  const patch: Record<string, unknown> = { startsAt, scheduledAt: at, updatedAt: at, hourBelled: false, soonBelled: false, ...(v.kind === "live" ? {} : { publishedAt: startsAt }) };
  await ref.update(patch);
  const saved = { ...v, ...patch } as CubeVideoStored;
  const what = v.kind === "live" ? "The live" : "The premiere";
  await remindAll(db, saved, `${what} “${v.title}” has moved to ${formatStart(startsAt, LAGOS)}.`, now).catch(() => 0);
  return { video: toVideoDoc(saved) };
}

// ── Remind me ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function setReminder(db: Firestore, viewer: CubeViewer, id: string, on: unknown, now = new Date()): Promise<{ reminded: boolean; reminders: number }> {
  if (typeof on !== "boolean") throw new CubeError(400, "Remind me: on or off.");
  if (viewer.kid && on) throw new CubeError(403, "Reminders aren't part of a child profile.");
  const { v } = await visibleVideo(db, viewer, id);
  if (on && !comingUp(v, now)) throw new CubeError(409, v.kind === "live" ? "This live has started or ended." : "This has premiered already. You can watch it now.");
  const rref = db.doc(`cubeReminders/${viewer.uid}_${id}`), vref = db.doc(`cubeVideos/${id}`);
  return db.runTransaction(async (t) => {
    const [r, vd] = await Promise.all([t.get(rref), t.get(vref)]);
    let reminders = Number(vd.data()?.reminders ?? 0);
    if (on && !r.exists) { t.set(rref, { uid: viewer.uid, videoId: id, at: now.toISOString() }); reminders++; t.update(vref, { reminders: FieldValue.increment(1) }); }
    if (!on && r.exists) { t.delete(rref); reminders = Math.max(0, reminders - 1); t.update(vref, { reminders: FieldValue.increment(-1) }); }
    return { reminded: on, reminders: Math.max(0, reminders) };
  });
}
export async function hasReminder(db: Firestore, uid: string, id: string): Promise<boolean> {
  return (await db.doc(`cubeReminders/${uid}_${id}`).get()).exists;
}

// ── What a scheduled live is now (the watch page) ───────────────────────────────────────────────────────────────────────────────
// Its room's status, and the replay on NotesCube (lib/live-recording-server.ts replayToCube) once there is one this viewer may watch.
export async function liveExtras(db: Firestore, viewer: CubeViewer | null, v: CubeVideoStored, now = new Date()): Promise<Pick<CubeVideoView, "liveState" | "replayId">> {
  if (v.kind !== "live") return {};
  if (!v.liveRoomId) return { liveState: liveStateOf(v, null, now) };
  const room = (await db.doc(`communityRooms/${v.liveRoomId}`).get()).data();
  const state = liveStateOf(v, room?.status === "live" ? "live" : "ended", now);
  if (state !== "ended" || !room?.recording?.rid) return { liveState: state };
  const replay = String((await db.doc(`roomRecordings/${room.recording.rid}`).get()).data()?.cubeVideoId ?? "");
  if (!replay) return { liveState: state };
  const ok = await visibleVideo(db, viewer, replay).then((x) => isPublished(x.v)).catch(() => false);
  return { liveState: state, ...(ok ? { replayId: replay } : {}) };
}

// ── Going live from a scheduled live (lib/profile-lives-server.ts startProfileLive) ────────────────────────────────────────────
// Before the room is made: it is the host's, not started, not missed, and its time is at most CUBE_LIVE_OPEN_EARLY_MS away. Its title and
// cover become the live's (unless the host typed another title or picked another poster).
export async function scheduledLiveFor(db: Firestore, hostUid: string, id: unknown, now = new Date()): Promise<CubeVideoStored> {
  const v = await ownItem(db, hostUid, String(id ?? "")).catch(() => { throw new CubeError(404, "That scheduled live wasn't found."); });
  if (v.kind !== "live" || !isPublished(v)) throw new CubeError(404, "That scheduled live wasn't found.");
  if (v.liveRoomId) throw new CubeError(409, "You've gone live from this one already. Schedule another, or go live without one.");
  if (!comingUp(v, now)) throw new CubeError(409, "This live's time has passed. Schedule it again, or go live without it.");
  if (Date.parse(v.startsAt!) - now.getTime() > CUBE_LIVE_OPEN_EARLY_MS) throw new CubeError(409, `You can go live from this from 15 minutes before its time (${formatStart(v.startsAt, LAGOS)}).`);
  return v;
}
// After the room is made: the room is linked (claimed once, in a transaction), and people with a reminder who don't follow the host (they
// were told already, lib/profile-lives-server.ts tellFollowers) hear that it is live, with a link to its NotesCube page.
export async function linkScheduledLive(db: Firestore, v: CubeVideoStored, roomId: string, hostUsername: string, now = new Date(), push: Push = realPush): Promise<number> {
  const ref = db.doc(`cubeVideos/${v.id}`);
  const first = await db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    if (!cur || cur.liveRoomId) return false;
    t.update(ref, { liveRoomId: roomId, liveStartedAt: now.toISOString(), soonBelled: true, hourBelled: true, updatedAt: now.toISOString() });
    return true;
  });
  if (!first) return 0;
  const uids = await reminderUids(db, v.id);
  if (!uids.length) return 0;
  const follows = hostUsername ? await db.getAll(...uids.map((u) => db.doc(`follows/${u}_${hostUsername}`))) : [];
  const told = new Set(follows.filter((f) => f.exists).map((f) => f.id.split("_")[0]));
  const to = uids.filter((u) => !told.has(u));
  const name = v.channelName || hostUsername;
  await bells(db, to, `${name} is live: ${v.title}`, cubeWatchHref(v.id), now);
  await push(db, to, { title: `🔴 ${name} is live`, body: v.title, url: cubeWatchHref(v.id) }).catch(() => 0);
  return to.length;
}

// ── Coming up ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Premieres waiting and lives not yet started, soonest first: everyone's (Home), one channel's (its page), or my subscriptions'. Public
// only (unlisted ones are for people with the link), never a young owner's, never 18+ for guests, kids or teens; suspended owners drop out.
export async function upcoming(db: Firestore, viewer: CubeViewer | null, input: { channel?: unknown; subs?: unknown }, now = new Date()): Promise<{ videos: CubeVideoView[] }> {
  const from = new Date(now.getTime() - 7 * 3_600_000).toISOString();
  let found: CubeVideoStored[] = [];
  const channel = typeof input.channel === "string" ? input.channel.replace(/^@/, "").trim().toLowerCase() : "";
  if (channel) {
    if (!/^[a-z0-9._-]{1,40}$/.test(channel)) return { videos: [] };
    const uid = String((await db.doc(`usernames/${channel}`).get()).data()?.uid ?? "");
    if (!uid) return { videos: [] };
    found = await byChannels(db, [uid], from);
  } else if (input.subs === "1" || input.subs === true) {
    if (!viewer) throw new CubeError(401, "Sign in first.");
    const subs = await db.collection("cubeSubs").where("subscriberUid", "==", viewer.uid).limit(200).get();
    found = await byChannels(db, subs.docs.map((d) => String(d.data().channelUid ?? "")).filter(Boolean), from);
  } else {
    found = (await db.collection("cubeVideos").where("startsAt", ">=", from).orderBy("startsAt").limit(200).get()).docs.map((d) => snapVideo(d)!);
  }
  const ok = found.filter((v) => v.status === "ready" && isPublished(v) && v.visibility === "public" && !v.young && comingUp(v, now)
    && !(v.ageRestricted && (!viewer || viewer.teen || viewer.kid)));
  ok.sort((a, b) => String(a.startsAt).localeCompare(String(b.startsAt)) || a.id.localeCompare(b.id));
  return { videos: await cards(db, ok.slice(0, 24), viewer) };
}
async function byChannels(db: Firestore, uids: string[], from: string): Promise<CubeVideoStored[]> {
  const out: CubeVideoStored[] = [];
  for (let i = 0; i < uids.length; i += 30) {
    const some = uids.slice(i, i + 30);
    out.push(...await orIndexless("coming up", async () => (await db.collection("cubeVideos").where("channelUid", "in", some).where("startsAt", ">=", from)
      .orderBy("startsAt").limit(100).get()).docs.map((d) => snapVideo(d)!), async () => (await db.collection("cubeVideos").where("channelUid", "in", some).limit(500).get()).docs
      .map((d) => snapVideo(d)!).filter((v) => !!v.startsAt && v.startsAt >= from)));
  }
  return out;
}

// ── The bells (the 15-minute reminders job, app/api/cron/reminders) ─────────────────────────────────────────────────────────────
// Everything starting within the next 70 minutes (and lives up to their missed time): the hour-before bell to people with a reminder (only
// when it was scheduled more than an hour ahead), then the starting bell. Each goes out once per time (hourBelled, soonBelled; a move resets them).
export async function sweepUpcoming(db: Firestore, now = new Date(), push: Push = realPush): Promise<number> {
  const snap = await db.collection("cubeVideos").where("startsAt", ">=", new Date(now.getTime() - 7 * 3_600_000).toISOString())
    .where("startsAt", "<=", new Date(now.getTime() + 70 * 60_000).toISOString()).limit(300).get();
  let sent = 0;
  for (const d of snap.docs) {
    const v = snapVideo(d)!;
    const left = Date.parse(v.startsAt!) - now.getTime();
    // A live until the host goes live (or it is missed); a premiere until an hour after its time, in case a round of this job was missed.
    const due = v.kind === "live" ? comingUp(v, now) : left > -3_600_000;
    if (v.status !== "ready" || !isPublished(v) || v.visibility === "private" || v.soonBelled || !due) continue;
    const ref = db.doc(`cubeVideos/${v.id}`);
    try {
      if (left <= 15 * 60_000) {
        if (!(await claim(db, ref, "soonBelled"))) continue;
        sent += await tellStarting(db, v, now, push);
      } else if (!v.hourBelled && Date.parse(v.startsAt!) - Date.parse(v.scheduledAt ?? v.createdAt) > 75 * 60_000) {
        if (!(await claim(db, ref, "hourBelled"))) continue;
        const what = v.kind === "live" ? `${v.channelName || "A channel"} goes live in about an hour: ${v.title}` : `${v.channelName || "A channel"} premieres in about an hour: ${v.title}`;
        sent += await remindAll(db, v, what, now);
      }
    } catch (e) {
      console.error("[cube] upcoming bell", v.id, e);
    }
  }
  return sent;
}
async function claim(db: Firestore, ref: FirebaseFirestore.DocumentReference, field: "hourBelled" | "soonBelled"): Promise<boolean> {
  return db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data();
    if (!cur || cur[field] === true) return false;
    t.update(ref, { [field]: true, ...(field === "soonBelled" ? { hourBelled: true } : {}) });
    return true;
  });
}

// The starting bell: people with a reminder, and for a public premiere (not a young owner's) the channel's subscribers with the bell on
// (not 18+ ones for teens or kids), once each, with a push where they turned pushes on.
async function tellStarting(db: Firestore, v: CubeVideoStored, now: Date, push: Push): Promise<number> {
  const name = v.channelName || "A channel";
  const started = Date.parse(v.startsAt!) <= now.getTime() + 60_000;
  const text = v.kind === "live" ? `${name} goes live soon: ${v.title}` : started ? `${name} is premiering now: ${v.title}` : `${name} premieres in a few minutes: ${v.title}`;
  const uids = new Set(await reminderUids(db, v.id));
  if (v.kind !== "live" && v.visibility === "public" && !v.young) {
    const subs = await db.collection("cubeSubs").where("channelUid", "==", v.channelUid).where("bell", "==", true).limit(CUBE_BELL_FANOUT_MAX).get();
    let more = subs.docs.map((d) => String(d.data().subscriberUid ?? "")).filter(Boolean);
    if (v.ageRestricted && more.length) more = await adultsOnly(db, more);
    more.forEach((u) => uids.add(u));
  }
  uids.delete(v.channelUid);
  const to = [...uids];
  await bells(db, to, text, cubeWatchHref(v.id), now);
  await push(db, to, { title: v.kind === "live" ? `🔴 ${name} goes live soon` : `🎬 ${name}`, body: v.kind === "live" ? v.title : `${started ? "Premiering now" : "Premieres soon"}: ${v.title}`, url: cubeWatchHref(v.id) }).catch(() => 0);
  return to.length;
}
async function remindAll(db: Firestore, v: CubeVideoStored, text: string, now: Date): Promise<number> {
  const to = (await reminderUids(db, v.id)).filter((u) => u !== v.channelUid);
  await bells(db, to, text, cubeWatchHref(v.id), now);
  return to.length;
}
async function reminderUids(db: Firestore, videoId: string): Promise<string[]> {
  const snap = await db.collection("cubeReminders").where("videoId", "==", videoId).limit(REMIND_MAX).get();
  return snap.docs.map((d) => String(d.data().uid ?? "")).filter(Boolean);
}
async function adultsOnly(db: Firestore, uids: string[]): Promise<string[]> {
  const ok: string[] = [];
  for (let i = 0; i < uids.length; i += 300) {
    const users = await db.getAll(...uids.slice(i, i + 300).map((u) => db.doc(`users/${u}`)));
    users.forEach((u) => { const d = u.data(); if (d && d.teen !== true && d.kid !== true) ok.push(u.id); });
  }
  return ok;
}
async function bells(db: Firestore, uids: string[], message: string, linkHref: string, now: Date): Promise<void> {
  const at = now.toISOString();
  for (let i = 0; i < uids.length; i += 400) {
    const batch = db.batch();
    for (const uid of uids.slice(i, i + 400)) batch.set(db.collection("notifications").doc(), { recipientUid: uid, type: "event", message: message.slice(0, 280), read: false, createdAt: at, linkHref });
    await batch.commit();
  }
}
