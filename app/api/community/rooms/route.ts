import { camRecStep } from "@/lib/camera-recordings-server";
import { checkFeeds, feedCode, feedServer, setFeedCrop } from "@/lib/studio-feeds-server";
import { screenLink } from "@/lib/screen-link-server";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/firebase-admin";
import { rateLimit } from "@/lib/rate-limit";
import { authed, fail as failOther } from "@/lib/moments-api";
import { iceServers } from "@/lib/calls-server";
import { momentStep } from "@/lib/studio-moments-server";
import { goHidden } from "@/lib/studio-crew-server";
import { safeToSend } from "@/lib/studio-safety-server";
import { CommunityError } from "@/lib/community-server";
import { consentToRecording, recordingChoice } from "@/lib/live-recording-server";
import { mintLiveToken } from "@/lib/live-rooms-server";
import { battleStep, sendTaps } from "@/lib/live-wars-server";
import { gameStep } from "@/lib/live-games-server";
import { sendHearts } from "@/lib/live-popularity-server";
import { placeFromHeaders } from "@/lib/visit-places";
import {
  addInput, removeInput, seatFor, setCallerWant, answerInvite, camCode, camJoin, mixStep, talkStep, askConsent, banFromLive, beatRoom, cameraOff, closeRoom, declineRequest, inviteToStage, joinRoom, leaveRoom, liveRoomFigures, liveRooms, liveVideoConfig, muteSpeaker,
  pinMessage, raiseHand, relayStep, removeChat, roomLiveStatus, roomModLog, roomPeople, roomStaff, sendRoomChat, setPoster, setRoomMods, setRoomSong, setSpeaker, setStageMode, setStageVideo, startRoom, takeSeat,
 markRoomEvent, sharpStep, studioStep, myAwayLive } from "@/lib/rooms-server";

export const dynamic = "force-dynamic";
const fail = (err: unknown, fallback: string) => (err instanceof CommunityError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, fallback));

// Audio rooms in a community (lib/rooms.ts).
// GET ?cid= → { rooms, figures, recording } (live rooms, for members; figures: what a room opened now holds, from Admin → Limits;
//      recording: whether this host can switch recording on, and the keep days: lib/live-recording.ts)
// POST { action: "start", …, record } (record: the host's recording switch) · { action: "consent", id } (a speaker agrees to speak on the
//      record, before their microphone goes up)
// POST { action: "start", cid, title } → { id, mode, note?, iceServers } · { action: "join", id } → { mode, cap, iceServers } · { action: "beat", id } → { live }
//      { action: "leave", id, end? } (the host: steps away, or end: true ends it) · { action: "away" } → { live, hosting } (your live you stepped away from) · { action: "hand", id, up } · { action: "speaker", id, uid, on } · { action: "end", id } · { action: "unchat", id, messageId }
//      { action: "relay", id, op, … } → relay rooms only: the browser's steps with Cloudflare, checked and passed on by the server
//        (lib/rooms-server.ts relayStep; the Cloudflare token never leaves the server)
//      { action: "people", id, after? } → { people, next } (relay rooms: who is listening, a page at a time)
//      { action: "chat", id, text } (relay rooms: the chat goes through the server, with slow mode in big rooms)
//      Live mode (lib/rooms-live.ts): start and join also carry video (the camera's limits from the settings); start takes poster?
//      { source, url? }. { action: "poster", id, source: "upload" | "profile" | "challenge" | "none", url? } (host) ·
//      { action: "song", id, songId } (host: a NotesApp Sounds song is playing in their mix, or "" when it stops: lib/songs.ts) ·
//      { action: "stagevideo", id, on } (host: speakers may use video) · { action: "live", id } → the host's minutes and prompt.
//      Cameras go up and down through "relay" (ops video / unvideo; pull with video: true).
//      The stage (lib/rooms.ts "Stage seats"): start also takes stageMode ("solo" | "approve" | "open") and mods ([uid or @username,
//      or { who, perms }]); GET also returns staff (the community's moderators and admins, for the form).
//      { action: "seat", id } (a listener's + on an empty seat) · { action: "invite", id, uid } · { action: "invited", id, yes } (the
//      invited person answers) · { action: "decline", id, uid } (a request) · { action: "mic", id, uid, on } (a speaker's microphone off
//      or on) · { action: "stagemode", id, mode } · { action: "mods", id, mods } (host) · { action: "camoff", id, uid } ·
//      { action: "ban", id, uid } (out of this live) · { action: "pin", id, text } · { action: "consentask", id, uid } ·
//      { action: "modlog", id } → { log } (host). Each needs its permission (lib/rooms.ts MOD_PERMS), checked in lib/rooms-server.ts.
//      { action: "battle", id, op, … } and { action: "taps", id, side, n }: ClockIt-Na live wars (lib/live-wars-server.ts)
//      { action: "game", id, op, … }: Stream a game (lib/live-games-server.ts: setup, invite, answer, move, nana, vote, resign, again, stop)
//      { action: "livetoken", id } → { url, token, exp } (relay rooms on the live-rooms worker: a 10-minute token for the room's
//        WebSocket, for someone already in the room; lib/live-rooms-server.ts)
export async function GET(req: NextRequest) {
  try {
    const me = await authed(req, "messages", false);
    const db = getAdminDb();
    const cid = String(req.nextUrl.searchParams.get("cid") ?? "");
    const [rooms, figures, recording, staff] = await Promise.all([liveRooms(db, me.uid, cid), liveRoomFigures(db), recordingChoice(db, me.uid).catch(() => null), roomStaff(db, me.uid, cid).catch(() => [])]);
    return NextResponse.json({ rooms, figures, recording, staff }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load the rooms");
  }
}
export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const me = await authed(req, "messages", body.action === "start");
    const db = getAdminDb();
    switch (body.action) {
      case "start": {
        const limited = await rateLimit(req, "room-start", me.uid, 20, 3600);
        if (limited) return limited;
        const poster = body.poster && typeof body.poster === "object" ? body.poster : undefined;
        return NextResponse.json({ ...(await startRoom(db, me.uid, body.cid, body.title, undefined, undefined, poster, { record: body.record === true, stageMode: body.stageMode, mods: body.mods })), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      }
      case "join": return NextResponse.json({ ...(await joinRoom(db, me.uid, body.id, undefined, placeFromHeaders((n) => req.headers.get(n)))), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      case "consent": return NextResponse.json(await consentToRecording(db, me.uid, body.id));
      // seat: an input feed of mine (lib/studio-crew.ts RoomInput) rather than me.
      case "beat": return NextResponse.json(await beatRoom(db, await seatFor(db, me.uid, body.id, body.seat), body.id));
      case "leave": return NextResponse.json(await leaveRoom(db, me.uid, body.id, undefined, undefined, { end: body.end === true }));
      case "away": return NextResponse.json(await myAwayLive(db, me.uid), { headers: { "Cache-Control": "no-store" } });
      case "hand": await raiseHand(db, me.uid, body.id, body.up); return NextResponse.json({ ok: true });
      case "speaker": return NextResponse.json(await setSpeaker(db, me.uid, body.id, body.uid, body.on));
      case "end": await closeRoom(db, me.uid, body.id); return NextResponse.json({ ok: true });
      case "relay": {
        const limited = await rateLimit(req, "room-relay", me.uid, 240, 600);
        if (limited) return limited;
        const seat = await seatFor(db, me.uid, body.id, body.seat);
        // A caller's own safety answers hold here too, whatever their phone asks for (lib/studio-safety-server.ts).
        if (body.op === "push" || body.op === "video") await safeToSend(db, String(body.id), me.uid, seat, body.op);
        return NextResponse.json(await relayStep(db, seat, body.id, body));
      }
      // Media Studio Pro: extra seats for a producer's own devices (lib/rooms-server.ts addInput), and a caller adding or dropping sound or video.
      case "hidden_add": return NextResponse.json({ ...(await goHidden(db, me.uid, body.id, body.want)), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      case "input_add": {
        const limited = await rateLimit(req, "room-input", me.uid, 30, 600);
        if (limited) return limited;
        return NextResponse.json({ ...(await addInput(db, me.uid, body.id, body)), iceServers: await iceServers(), video: await liveVideoConfig(db, body.id) });
      }
      case "input_remove": return NextResponse.json(await removeInput(db, me.uid, body.id, body.seat));
      // Feeds an app on a phone sends (lib/studio-feeds-server.ts): its code, the frame round it, and whether it still arrives.
      case "feed_code": return NextResponse.json(await feedCode(db, me.uid, body.id, body.seat, body.fresh === true));
      case "feed_server": return NextResponse.json({ on: !!(await feedServer(db)) });
      case "feed_crop": return NextResponse.json(await setFeedCrop(db, me.uid, body.id, body.seat, body.crop));
      // The programme on one screen (lib/screen-link-server.ts): { use: "screen" | "obs", fresh? } → its private link, and whether it's open now.
      case "screen_link": return NextResponse.json(await screenLink(db, me.uid, body.id, body.use, body.fresh === true));
      case "feed_check": return NextResponse.json(await checkFeeds(db, me.uid, body.id));
      // 720p in an approved live (lib/picture-size.ts): { op: "view", on } (a viewer's choice) · { op: "seat", uid, on } (a producer, or the sender:
      // on false holds that camera at 480p) · { op: "saver", on } (a producer: every viewer on 480p) · { op: "sent", size, seat? } (a camera's own).
      case "sharp": {
        const limited = await rateLimit(req, "room-sharp", me.uid, 60, 600);
        if (limited) return limited;
        return NextResponse.json(await sharpStep(db, body.op === "sent" ? await seatFor(db, me.uid, body.id, body.seat) : me.uid, body.id, body));
      }
      case "caller_want": return NextResponse.json(await setCallerWant(db, me.uid, body.id, body.want));
      case "people": return NextResponse.json(await roomPeople(db, me.uid, body.id, body.after));
      case "chat": {
        const limited = await rateLimit(req, "room-chat", me.uid, 30, 60);
        if (limited) return limited;
        return NextResponse.json(await sendRoomChat(db, me.uid, body.id, body.text, undefined, body.src));
      }
      // ❤️ Like, ↗ Share, Follow: a line in the chat once per person (lib/rooms-server.ts markRoomEvent).
      case "event": {
        const limited = await rateLimit(req, "room-event", me.uid, 30, 600);
        if (limited) return limited;
        return NextResponse.json(await markRoomEvent(db, me.uid, body.id, body.kind));
      }
      case "poster": return NextResponse.json(await setPoster(db, me.uid, body.id, body.source, body.url));
      case "song": return NextResponse.json(await setRoomSong(db, me.uid, body.id, body.songId));
      case "stagevideo": return NextResponse.json(await setStageVideo(db, me.uid, body.id, body.on));
      case "live": return NextResponse.json(await roomLiveStatus(db, me.uid, body.id));
      case "livetoken": {
        const limited = await rateLimit(req, "room-live", me.uid, 30, 600);
        if (limited) return limited;
        return NextResponse.json(await mintLiveToken(db, me.uid, body.id), { headers: { "Cache-Control": "no-store" } });
      }
      case "unchat": await removeChat(db, me.uid, body.id, body.messageId); return NextResponse.json({ ok: true });
      case "seat": return NextResponse.json(await takeSeat(db, me.uid, body.id));
      case "invite": {
        const limited = await rateLimit(req, "room-invite", me.uid, 30, 600);
        if (limited) return limited;
        return NextResponse.json(await inviteToStage(db, me.uid, body.id, body.uid));
      }
      case "invited": return NextResponse.json(await answerInvite(db, me.uid, body.id, body.yes));
      // Media Studio Pro: phone cameras by QR (lib/rooms-server.ts camCode / camJoin).
      case "camcode": {
        const limited = await rateLimit(req, "room-camcode", me.uid, 20, 600);
        if (limited) return limited;
        return NextResponse.json(await camCode(db, me.uid, body.id));
      }
      // Media Studio Pro sound (lib/rooms-server.ts mixStep): the producer's mixer, and each camera's own delay report.
      // Media Studio Pro: every camera's own recording (lib/camera-recordings-server.ts).
      case "camrec": {
        const limited = await rateLimit(req, "room-camrec", me.uid, 900, 600);
        if (limited) return limited;
        return NextResponse.json(await camRecStep(db, me.uid, body.id, body));
      }
      case "talk": {
        const limited = await rateLimit(req, "room-talk", me.uid, 400, 600);
        if (limited) return limited;
        return NextResponse.json(await talkStep(db, me.uid, body.id, body));
      }
      case "mix": {
        const limited = body.op === "lat" ? await rateLimit(req, "room-lat", me.uid, 120, 600) : await rateLimit(req, "room-mix", me.uid, 240, 600);
        if (limited) return limited;
        return NextResponse.json(await mixStep(db, me.uid, body.id, body));
      }
      case "camjoin": {
        const limited = await rateLimit(req, "room-camjoin", me.uid, 20, 600);
        if (limited) return limited;
        return NextResponse.json(await camJoin(db, me.uid, body.id, body.code));
      }
      case "decline": return NextResponse.json(await declineRequest(db, me.uid, body.id, body.uid));
      case "mic": return NextResponse.json(await muteSpeaker(db, me.uid, body.id, body.uid, body.on));
      case "stagemode": return NextResponse.json(await setStageMode(db, me.uid, body.id, body.mode));
      case "mods": return NextResponse.json(await setRoomMods(db, me.uid, body.id, body.mods));
      case "camoff": return NextResponse.json(await cameraOff(db, me.uid, body.id, body.uid));
      case "ban": return NextResponse.json(await banFromLive(db, me.uid, body.id, body.uid));
      case "pin": return NextResponse.json(await pinMessage(db, me.uid, body.id, body.text));
      case "consentask": return NextResponse.json(await askConsent(db, me.uid, body.id, body.uid));
      case "modlog": return NextResponse.json(await roomModLog(db, me.uid, body.id), { headers: { "Cache-Control": "no-store" } });
      // Notes Live Studio (lib/studio.ts): the broadcast graphics, comments on air, clips. { action: "studio", id, op, … }.
      // Media Studio Pro's saved moments and quiet hours (lib/studio-moments-server.ts).
      case "moment": {
        const limited = await rateLimit(req, "room-moment", me.uid, 200, 600);
        if (limited) return limited;
        return NextResponse.json(await momentStep(db, me.uid, body.id, body));
      }
      case "studio": {
        // A speaker's subtitle lines come every few seconds, so they have their own, larger allowance.
        const limited = body.op === "say" ? await rateLimit(req, "room-subs", me.uid, 400, 600) : await rateLimit(req, "room-studio", me.uid, 120, 600);
        if (limited) return limited;
        return NextResponse.json(await studioStep(db, me.uid, body.id, body));
      }
      // ClockIt-Na live wars (lib/live-wars-server.ts): { action: "battle", id, op: "start" | "finish" | "clear", … } (the host starts and
      // clears; anyone may finish once the time is up) · { action: "taps", id, side, n } (Tap wars: a viewer's taps, about once a second).
      case "battle": {
        const limited = await rateLimit(req, "room-battle", me.uid, 60, 600);
        if (limited) return limited;
        return NextResponse.json(await battleStep(db, me.uid, body.id, body));
      }
      case "taps": {
        // About one a second from each viewer; the server also keeps each to TAP_RATE taps a second whatever they send.
        const limited = await rateLimit(req, "room-taps", me.uid, 400, 300);
        if (limited) return limited;
        return NextResponse.json(await sendTaps(db, me.uid, body.id, body.side, body.n));
      }
      // Popularity (lib/live-popularity-server.ts): { action: "hearts", id, n }, a viewer's hearts in a batch about every ten seconds.
      case "hearts": {
        const limited = await rateLimit(req, "room-hearts", me.uid, 90, 600);
        if (limited) return limited;
        return NextResponse.json(await sendHearts(db, me.uid, body.id, body.n));
      }
      // Stream a game (lib/live-games-server.ts): { action: "game", id, op, … }. A viewer's vote has its own allowance (one counts per move
      // anyway); Nana's reply runs the Arcade's search, so it's kept to a pace a real game never reaches.
      case "game": {
        const limited = body.op === "vote" ? await rateLimit(req, "room-game-vote", me.uid, 40, 300)
          : body.op === "nana" ? await rateLimit(req, "room-game-nana", me.uid, 60, 300)
          : await rateLimit(req, "room-game", me.uid, 240, 600);
        if (limited) return limited;
        return NextResponse.json(await gameStep(db, me.uid, body.id, body));
      }
      default: throw new CommunityError(400, "Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't do that in the room");
  }
}
