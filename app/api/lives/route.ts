import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { goLiveCheck, liveNow, profileLiveLobby, profileLiveOf, profileLiveSummary, startProfileLive, withHostPlaces } from "@/lib/profile-lives-server";
import { rateLimit } from "@/lib/rate-limit";
import { blockedWith } from "@/lib/live-popularity-server";
import { linkedinLiveStatus, syncLinkedInComments } from "@/lib/linkedin-live-server";
import { connectPlatformComments, platformCommentsStatus, syncPlatformComments } from "@/lib/platform-comments-server";
import { removeStreamKey, saveStreamKey, streamsView } from "@/lib/stream-destinations-server";
import { CommunityError } from "@/lib/community-server";
import { airShow, createShow, deleteShow, myShows, readShow, saveShow } from "@/lib/live-shows-server";
import { iceServers } from "@/lib/calls-server";
import { liveVideoConfig } from "@/lib/rooms-server";
import {
  LiveEventError, cancelLiveEvent, createLiveEvent, enterPaidLive, hostLives, liveLobby, myLiveTickets, paidFigures, startPaidLive, upcomingLives,
} from "@/lib/live-tickets-server";

export const dynamic = "force-dynamic";
const viewer = async (req: NextRequest) => (await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null))?.uid ?? null;
const fail = (err: unknown, what: string) => {
  if (err instanceof LiveEventError || err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, what);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

// Paid lives (lib/live-tickets.ts, lib/live-tickets-server.ts).
// GET ?figures=1 → { figures } (the late window, the discount cap, the no-show minutes and the commission share, from Admin)
// GET ?id= → the lobby (the live, the price band now and what this viewer would pay, their ticket) · GET → { upcoming, mine, hosting }
// POST { action: "create", title, description?, startsAt, earlyUntil, earlyNaira, normalNaira, lateNaira, audience, record, poster? }
//      { action: "start", id, stageMode?, mods? } (the host opens the room) → { roomId, mode, iceServers, video }
//      { action: "enter", id } (the door: a ticket holder gets the room) → { roomId } · { action: "cancel", id } (the host; everyone refunded)
// Buying a ticket is a checkout: POST /api/paystack/initialize { kind: "live_ticket", eventId }.
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb();
    const q = req.nextUrl.searchParams;
    if (q.get("figures")) return NextResponse.json({ figures: await paidFigures(db) }, { headers: { "Cache-Control": "public, s-maxage=60" } });
    const uid = await viewer(req);
    // ?golive=1 → { show }: the 🔴 Go live button, for #NotesApp team accounts while the staff test pass is on (Admin → Limits; owner,
    // 7 Nov 2026: "only for the team after I turn it on in admin"). Everyone else doesn't see it yet.
    // ?destinations=1 → where a live can go out (docs/CUBE_LIVE.md): NotesCube always; LinkedIn only once it's connected.
    if (q.get("destinations")) return NextResponse.json({ cube: true, linkedin: linkedinLiveStatus() }, { headers: { "Cache-Control": "no-store" } });
    // ?streams=1 → the host's own Facebook, YouTube and other stream channels (docs/MEDIA_STUDIO_PRO.md): which have a saved key (shown as
    // its last four only), and whether they can be used yet.
    if (q.get("streams")) {
      if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
      return NextResponse.json(await streamsView(db, uid), { headers: { "Cache-Control": "no-store" } });
    }
    // Go live with Media Studio Pro (lib/live-shows-server.ts): ?shows=1 → the host's shows getting ready · ?show=<id> → one of them.
    if (q.get("shows") || q.get("show")) {
      if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
      return NextResponse.json(q.get("show") ? await readShow(db, uid, q.get("show")) : { shows: await myShows(db, uid) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (q.get("golive")) {
      const gate = uid ? await goLiveCheck(db, uid).catch(() => ({ ok: false as const, why: "" })) : { ok: false as const, why: "" };
      return NextResponse.json(gate.ok ? { show: true } : { show: false, ...(gate.why ? { why: gate.why } : {}) }, { headers: { "Cache-Control": "no-store" } });
    }
    // Free lives from profiles (lib/profile-lives-server.ts): ?live_now=1 (public ones on now) · ?profile=<username> (that member's live, if
    // any, and whether this viewer may join) · ?live=<roomId> (its lobby) · ?summary=<roomId> (the host's summary).
    const noStore = { headers: { "Cache-Control": "no-store" } };
    if (q.get("live_now")) {
      // Nobody sees a live by someone they blocked, or who blocked them.
      const [lives, hidden] = await Promise.all([liveNow(db, 50), uid ? blockedWith(db, uid).catch(() => new Set<string>()) : new Set<string>()]);
      return NextResponse.json({ lives: await withHostPlaces(db, lives.filter((l) => !hidden.has(l.hostUid)).slice(0, 20)).catch(() => lives.filter((l) => !hidden.has(l.hostUid)).slice(0, 20)) }, noStore);
    }
    if (q.get("profile")) return NextResponse.json({ live: await profileLiveOf(db, String(q.get("profile")), uid) }, noStore);
    if (q.get("live")) {
      const l = await profileLiveLobby(db, String(q.get("live")), uid);
      return l ? NextResponse.json(l, noStore) : NextResponse.json({ error: "That live wasn't found." }, { status: 404 });
    }
    if (q.get("summary")) {
      if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
      return NextResponse.json({ summary: await profileLiveSummary(db, uid, String(q.get("summary"))) }, noStore);
    }
    if (q.get("id")) return NextResponse.json(await liveLobby(db, q.get("id"), uid), { headers: { "Cache-Control": "no-store" } });
    const [upcoming, mine, hosting] = await Promise.all([upcomingLives(db), uid ? myLiveTickets(db, uid) : [], uid ? hostLives(db, uid) : []]);
    return NextResponse.json({ upcoming, mine, hosting }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return fail(err, "Couldn't load paid lives");
  }
}

export async function POST(req: NextRequest) {
  try {
    const uid = await viewer(req);
    if (!uid) return NextResponse.json({ error: "Sign in first." }, { status: 401 });
    const limited = await rateLimit(req, "lives", uid, 120, 3600);
    if (limited) return limited;
    const db = getAdminDb();
    const b = await req.json().catch(() => ({}));
    switch (b.action) {
      case "create": return NextResponse.json({ event: await createLiveEvent(db, uid, b) });
      // A free live from the member's profile (every member who may go live, goLiveCheck): opens the room, tells followers.
      case "go_live": return NextResponse.json({ ...(await startProfileLive(db, uid, b)), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      case "start": return NextResponse.json({ ...(await startPaidLive(db, uid, b.id, undefined, undefined, { stageMode: b.stageMode, mods: b.mods })), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      // The host's room, every few seconds while a LinkedIn live is on: new LinkedIn comments into the chat (lib/linkedin-live-server.ts).
      // The host's stream keys (lib/stream-destinations-server.ts): save one (kind, key, url for another stream address) or remove it.
      // Go live with Media Studio Pro: set a show up off air, then Go on air (opens the room like go_live, with the show's graphics on).
      case "show_create": return NextResponse.json(await createShow(db, uid, b));
      case "show_save": return NextResponse.json(await saveShow(db, uid, b.id, b));
      case "show_delete": return NextResponse.json(await deleteShow(db, uid, b.id));
      case "show_air": return NextResponse.json({ ...(await airShow(db, uid, b.id)), iceServers: await iceServers(), video: await liveVideoConfig(db) });
      case "stream_key_save": return NextResponse.json(await saveStreamKey(db, uid, b));
      case "stream_key_remove": return NextResponse.json(await removeStreamKey(db, uid, b.kind));
      case "linkedin_sync": return NextResponse.json(await syncLinkedInComments(db, uid, b.id));
      // Media Studio Pro: comments from the creator's YouTube and Facebook lives (lib/platform-comments-server.ts).
      case "comments_status": return NextResponse.json(platformCommentsStatus());
      case "comments_connect": {
        const limited = await rateLimit(req, "comments-connect", uid, 20, 600);
        if (limited) return limited;
        return NextResponse.json(await connectPlatformComments(db, uid, b.id, b.platform, b.link));
      }
      case "comments_sync": {
        const limited = await rateLimit(req, "comments-sync", uid, 240, 600);
        if (limited) return limited;
        return NextResponse.json(await syncPlatformComments(db, uid, b.id));
      }
      case "enter": return NextResponse.json(await enterPaidLive(db, uid, b.id));
      case "cancel": return NextResponse.json(await cancelLiveEvent(db, uid, b.id));
      default: return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
