import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { guestUnlockKeyOf, isBotRequest, newGuestId, setGuestCookie, viewVisitor } from "@/lib/guest-viewers-server";
import { WalletError } from "@/lib/wallet-server";
import { answerHandover, cancelHandover, myHandovers, offerHandover } from "@/lib/drama-handover-server";
import {
  DramaError, countView, dramaAuthor, dramaAuthorByUsername, createSeries, dramaAnalytics, dramaOverview, recordProgress, deleteSeries, develop, drawEpisodeCover, drawScene, getSeries, imageDone, imageStart, listMine, removeMedia, listPublished, memberName, myList, myHistory, dramaHome, setInList, paidUnlock, saveSeries, setPublished, setSeason, videoDone, videoStart, watchSeries, watchedAd,
} from "@/lib/drama-server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

// NotesDrama (docs/NOTES_DRAMA.md).
// GET                      → { series: DramaCard[] } the published feed
// GET ?mine=1              → { series: DramaCard[] } the signed-in creator's own (drafts too)
// GET ?username=<username> → { author: DramaAuthor } the same card by @username (a profile's NotesDrama tab)
// GET ?author=<ownerUid>   → { author: DramaAuthor } the creator's card: name, @username, picture, short bio and their published dramas
// GET ?id=<id>[&view=1]    → { series, access, parts, paidLive, mine } for watching: locked episodes without their content
//                            (lib/drama-unlock.ts); view=1 counts a watch
// GET ?id=<id>&edit=1      → { series } everything, for its creator's editor
// GET ?id=<id>&analytics=1[&days=30] → DramaAnalytics, for its creator (lib/drama-server.ts)
// GET ?analytics=all       → { series: DramaOverviewRow[] } the creator's series side by side
// GET ?handovers=1        → { incoming, outgoing } series offered to this member and by them (lib/drama-handover-server.ts)
// GET ?list=1              → { series: DramaListCard[] } the signed-in member's My list, with how far they got (also Saved)
// GET ?history=1           → { series: DramaHistoryCard[] } what the signed-in member has watched, newest first (Library, Continue watching)
// GET ?home=1              → { series: DramaHomeCard[] } the published dramas with their plays for the top charts and their saves
// POST (Authorization: Bearer <ID token>) { action, … }:
//   create  { source: idea|story|video, idea, script, title, genre, language, assist, episodes, agree } → { series, notice? }
//           (agree: the NotesDrama story rule, needed whenever Nana helps)
//           (idea: Nana develops it unless assist is "none"; story: laid out as written, then Nana fills/polishes only if asked;
//            video: empty episodes to upload into)
//   video-start { id, episode, durationSec, size, name } → { uploadId, uploadURL }  (the browser posts the file to uploadURL)
//   video-done  { uploadId }                             → { series }
//   (video-start with { scene } is a clip for one scene rather than the whole episode)
//   image-start { id, target: { kind: "cover" } | { kind: "image", episode, scene } | { kind: "episode-cover", episode }, type, size } → { uploadId, uploadUrl }
//                (the browser PUTs the file to uploadUrl with that Content-Type)
//   image-done  { uploadId }                             → { series }
//   media-remove { id, target: { kind: "cover" | "image" | "scene-video" | "episode-video" | "episode-cover", episode?, scene? } } → { series }
//                (takes it off the series and deletes the file)
//   season { id, of, season } → { series }  (Season `season` (2–20) of the creator's series `of`; of "" makes it a drama of its own again)
//   handover { id, to: "@username" } → { handover }; handover-cancel { id }; handover-answer { id, accept } → { accepted, moved }
//   save    { id, series }                               → { series }
//   develop { id, level: full|outline|fill|polish, agree } → { series, notice? }  (agree: the story rule, once per series)
//   draw    { id, episode, scene }                        → { series, left }    a scene picture (Cloudflare Workers AI)
//   draw    { id, episode, cover: true }                  → { series, left }    an episode's cover, drawn the same way
//   mylist  { id, add: boolean }                         → { inList } add a series to My list, or take it off
//   ad      { id, episode }                              → as GET ?id: one unlock ad watched for that episode. Signed-out visitors too
//                                                          (no Authorization): their unlocks go on a guest cookie, set on their first ad
//   unlock  { id, episode | part }                       → as GET ?id, plus paid: paid from NotesApp Credit / Bonus Credits
//   progress { id, episode, done }                       → { progress } an episode started / finished (guests too: plays only)
//   publish | unpublish | delete { id }
const NO_STORE = { "Cache-Control": "no-store" };
const who = (req: NextRequest) => verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null);
const fail = (err: unknown) => {
  if (err instanceof DramaError || err instanceof WalletError) return NextResponse.json({ error: err.message }, { status: err.status, headers: NO_STORE });
  const f = friendlyMessage(err, "NotesDrama couldn't do that just now. Please try again.");
  return NextResponse.json({ error: f.message }, { status: f.status, headers: NO_STORE });
};

export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const p = req.nextUrl.searchParams;
    const id = p.get("id");
    if (id) {
      const user = await who(req);
      if (p.get("analytics") === "1") {
        if (!user) return NextResponse.json({ error: "Sign in to see your analytics." }, { status: 401, headers: NO_STORE });
        return NextResponse.json(await dramaAnalytics(db, user.uid, id, Number(p.get("days")) || 30), { headers: NO_STORE });
      }
      if (p.get("edit") === "1") {
        const series = await getSeries(db, id, user?.uid);
        if (series.ownerUid !== user?.uid) throw new DramaError(404, "That series wasn't found.");
        return NextResponse.json({ series, mine: true }, { headers: NO_STORE });
      }
      // A signed-out visitor sees the episodes they opened with ads on this device (lib/guest-viewers.ts), and every visitor's view counts
      // once a day; crawlers and link previews never count.
      const w = await watchSeries(db, id, user?.uid, undefined, user ? null : guestUnlockKeyOf(req));
      if (p.get("view") === "1" && w.series.status === "published" && w.series.ownerUid !== user?.uid && !isBotRequest(req)) await countView(db, id, undefined, viewVisitor(req, user?.uid));
      return NextResponse.json({ ...w, mine: !!user && user.uid === w.series.ownerUid }, { headers: NO_STORE });
    }
    // Background music a writer can pick: NotesApp Sounds songs offered for NotesDrama.
    if (p.get("music") === "1") {
      const { listDramaMusic } = await import("@/lib/sounds-server");
      const { r2PublicUrl } = await import("@/lib/r2");
      const songs = (await listDramaMusic(db, { publicUrl: r2PublicUrl })).map((s) => ({ id: s.id, title: s.title, artist: s.artist, by: s.ownerUsername, src: s.src, length: s.durationSec }));
      return NextResponse.json({ songs }, { headers: { "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600" } });
    }
    if (p.get("analytics") === "all") {
      const user = await who(req);
      if (!user) return NextResponse.json({ error: "Sign in to see your analytics." }, { status: 401, headers: NO_STORE });
      return NextResponse.json({ series: await dramaOverview(db, user.uid) }, { headers: NO_STORE });
    }
    if (p.get("history")) {
      const user = await who(req);
      if (!user) return NextResponse.json({ error: "Sign in to see what you've watched." }, { status: 401, headers: NO_STORE });
      return NextResponse.json({ series: await myHistory(db, user.uid) }, { headers: NO_STORE });
    }
    if (p.get("home")) return NextResponse.json({ series: await dramaHome(db) }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
    if (p.get("list")) {
      const user = await who(req);
      if (!user) return NextResponse.json({ error: "Sign in to see your list." }, { status: 401, headers: NO_STORE });
      return NextResponse.json({ series: await myList(db, user.uid) }, { headers: NO_STORE });
    }
    const byName = p.get("username");
    if (byName) {
      const user = await who(req);
      return NextResponse.json({ author: await dramaAuthorByUsername(db, byName, user?.uid) }, { headers: NO_STORE });
    }
    const author = p.get("author");
    if (author) {
      const user = await who(req);
      return NextResponse.json({ author: await dramaAuthor(db, author, user?.uid) }, { headers: NO_STORE });
    }
    if (p.get("handovers")) {
      const user = await who(req);
      if (!user) return NextResponse.json({ error: "Sign in to see hand-overs." }, { status: 401, headers: NO_STORE });
      return NextResponse.json(await myHandovers(db, user.uid), { headers: NO_STORE });
    }
    if (p.get("mine")) {
      const user = await who(req);
      if (!user) return NextResponse.json({ error: "Sign in to see your series." }, { status: 401, headers: NO_STORE });
      return NextResponse.json({ series: await listMine(db, user.uid) }, { headers: NO_STORE });
    }
    return NextResponse.json({ series: await listPublished(db) }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (err) { return fail(err); }
}

export async function POST(req: NextRequest) {
  try {
    const user = await who(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const db = getAdminDb();
    const id = String(body.id ?? "");
    // An episode started or finished, for the episode list (watched / not yet) and the creator's analytics. Guests count as plays only.
    if (body.action === "progress") {
      if (!user && isBotRequest(req)) return NextResponse.json({ progress: null }, { headers: NO_STORE });
      const limited = await rateLimit(req, "drama-progress", user?.uid ?? clientIp(req), 600, 3600);
      if (limited) return limited;
      return NextResponse.json({ progress: await recordProgress(db, user?.uid ?? null, id, body.episode, body.done, undefined, user ? null : guestUnlockKeyOf(req)) }, { headers: NO_STORE });
    }
    // A signed-out visitor unlocking an episode with ads (Adams, 18 Dec 2026: they "can watch ad unlocked ones"). Their unlocks are kept on
    // this device's guest cookie, made on their first ad. Crawlers and scripts are turned away; paying stays for members.
    if (!user && body.action === "ad") {
      if (isBotRequest(req)) return NextResponse.json({ error: "Sign in to unlock episodes." }, { status: 403, headers: NO_STORE });
      const limited = await rateLimit(req, "drama-ad-guest", clientIp(req), 300, 3600);
      if (limited) return limited;
      const known = guestUnlockKeyOf(req);
      const fresh = known ? null : newGuestId();
      const res = NextResponse.json(await watchedAd(db, null, id, body.episode, undefined, known ?? fresh!.key), { headers: NO_STORE });
      if (fresh) setGuestCookie(req, res, fresh.id);
      return res;
    }
    if (!user && body.action === "unlock") return NextResponse.json({ error: "Sign in to unlock episodes with NotesApp Credit." }, { status: 401, headers: NO_STORE });
    if (!user) return NextResponse.json({ error: "Sign in to create on NotesDrama." }, { status: 401, headers: NO_STORE });
    switch (body.action) {
      case "create": {
        if (!user.emailVerified) throw new DramaError(403, "Verify your NotesApp email before creating a series.");
        const limited = await rateLimit(req, "drama-create", user.uid, 10, 3600);
        if (limited) return limited;
        return NextResponse.json(await createSeries(db, { uid: user.uid, name: await memberName(db, user.uid) }, body), { headers: NO_STORE });
      }
      // A member turned on Listen mode in a published series with background music: one play of that song (once a day), for its artist.
      case "music-play": {
        const limited = await rateLimit(req, "drama-music", user.uid, 120, 3600);
        if (limited) return limited;
        const series = await getSeries(db, id, user.uid);
        const { countDramaPlay } = await import("@/lib/sounds-server");
        const counted = series.status === "published" && !!series.music && (await countDramaPlay(db, user.uid, series.music.song));
        return NextResponse.json({ counted }, { headers: NO_STORE });
      }
      case "save":
        return NextResponse.json({ series: await saveSeries(db, user.uid, id, body.series) }, { headers: NO_STORE });
      case "develop": {
        const limited = await rateLimit(req, "drama-develop", user.uid, 20, 3600);
        if (limited) return limited;
        return NextResponse.json(await develop(db, user.uid, id, body.level, undefined, undefined, body.agree === true), { headers: NO_STORE });
      }
      case "draw": {
        const limited = await rateLimit(req, "drama-draw", user.uid, 30, 3600);
        if (limited) return limited;
        return NextResponse.json(body.cover === true ? await drawEpisodeCover(db, user.uid, id, body.episode) : await drawScene(db, user.uid, id, body.episode, body.scene), { headers: NO_STORE });
      }
      case "video-start": {
        const limited = await rateLimit(req, "drama-video", user.uid, 30, 3600);
        if (limited) return limited;
        return NextResponse.json(await videoStart(db, user.uid, id, body.episode, body), { headers: NO_STORE });
      }
      case "video-done":
        return NextResponse.json({ series: await videoDone(db, user.uid, body.uploadId) }, { headers: NO_STORE });
      case "image-start": {
        const limited = await rateLimit(req, "drama-image", user.uid, 60, 3600);
        if (limited) return limited;
        return NextResponse.json(await imageStart(db, user.uid, id, body.target, body), { headers: NO_STORE });
      }
      case "image-done":
        return NextResponse.json({ series: await imageDone(db, user.uid, body.uploadId) }, { headers: NO_STORE });
      case "media-remove": {
        const limited = await rateLimit(req, "drama-media-remove", user.uid, 120, 3600);
        if (limited) return limited;
        return NextResponse.json({ series: await removeMedia(db, user.uid, id, body.target) }, { headers: NO_STORE });
      }
      case "mylist": {
        const limited = await rateLimit(req, "drama-list", user.uid, 120, 3600);
        if (limited) return limited;
        return NextResponse.json(await setInList(db, user.uid, id, body.add), { headers: NO_STORE });
      }
      case "ad": {
        const limited = await rateLimit(req, "drama-ad", user.uid, 600, 3600);
        if (limited) return limited;
        return NextResponse.json(await watchedAd(db, user.uid, id, body.episode), { headers: NO_STORE });
      }
      case "unlock": {
        const limited = await rateLimit(req, "drama-unlock", user.uid, 60, 3600);
        if (limited) return limited;
        return NextResponse.json(await paidUnlock(db, user.uid, id, body), { headers: NO_STORE });
      }
      case "season":
        return NextResponse.json({ series: await setSeason(db, user.uid, id, body.of, body.season) }, { headers: NO_STORE });
      case "publish":
      case "unpublish":
        return NextResponse.json({ series: await setPublished(db, user.uid, id, body.action === "publish") }, { headers: NO_STORE });
      // Handing a series over to another writer (lib/drama-handover-server.ts): offer, cancel, and the other writer's answer.
      case "handover": {
        const limited = await rateLimit(req, "drama-handover", user.uid, 20, 3600);
        if (limited) return limited;
        return NextResponse.json({ handover: await offerHandover(db, user.uid, id, body.to) }, { headers: NO_STORE });
      }
      case "handover-cancel":
        await cancelHandover(db, user.uid, id);
        return NextResponse.json({ ok: true }, { headers: NO_STORE });
      case "handover-answer":
        return NextResponse.json(await answerHandover(db, user.uid, id, body.accept), { headers: NO_STORE });
      case "delete":
        await deleteSeries(db, user.uid, id);
        return NextResponse.json({ ok: true }, { headers: NO_STORE });
      default:
        throw new DramaError(400, "Unknown action.");
    }
  } catch (err) { return fail(err); }
}
