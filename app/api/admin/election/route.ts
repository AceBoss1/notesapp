import { NextRequest, NextResponse } from "next/server";
import { friendlyMessage } from "@/lib/api-errors";
import { AccessError, getAdminDb, verifyAdminAccess } from "@/lib/firebase-admin";
import { isSuper } from "@/lib/admin-access";
import { ElectionError, addElectionEntry, electionLog, getElectionCoverage, removeElectionEntry, saveElection, saveElectionLinks, saveElectionPromos, saveElectionSaves, saveElectionTube } from "@/lib/election-coverage-server";
import { checkTube, crowdReady, setTube, standbyUrl, writeStandby } from "@/lib/crowd-server";
import { cleanTube, tubeSays } from "@/lib/crowd-tube";
import { CommunityError } from "@/lib/community-server";
import { ELECTION_SITE } from "@/lib/election-coverage";
import { getRoomSettings } from "@/lib/rooms-server";
import { getRecordingSettings } from "@/lib/live-recording-server";

export const dynamic = "force-dynamic";
const bearer = (req: NextRequest) => req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

// Admin → Election coverage (lib/election-coverage.ts), super admins only. GET → { coverage, log, usual, recordingHours }. POST { action: "save", on?, dates? },
// { action: "links", links } (where else it's live: YouTube, Facebook, LinkedIn), { action: "check" } (is Cloudflare ready for a crowd?),
// { action: "tube", on, link } (the crowd watches our YouTube live in YouTube's own player, lib/crowd-tube.ts; checked with YouTube first),
// { action: "promos", promos } (what viewers see under the picture, lib/crowd-promos.ts), { action: "add", what } (a @username, or a live's or a group's link) or { action: "remove", kind, id }. Every change is logged.
async function superCaller(req: NextRequest) {
  const a = await verifyAdminAccess(bearer(req));
  if (!isSuper(a.access)) throw new AccessError("Your role doesn't include this area");
  return { uid: a.uid, email: a.email, super: true };
}
const fail = (err: unknown, fallback: string) => {
  if (err instanceof ElectionError || err instanceof CommunityError) return NextResponse.json({ error: err.message }, { status: err.status });
  const f = friendlyMessage(err, fallback);
  return NextResponse.json({ error: f.message }, { status: f.status });
};

export async function GET(req: NextRequest) {
  try {
    await superCaller(req);
    const db = getAdminDb();
    const [coverage, log, rooms, rec] = await Promise.all([getElectionCoverage(db, 0), electionLog(db), getRoomSettings(db), getRecordingSettings(db)]);
    return NextResponse.json({
      coverage, log, recordingHours: rec.maxHours, standby: standbyUrl(),
      usual: { videoBudgetMinutes: rooms.videoBudgetMinutes, relayListeners: rooms.relayListeners, hostAwayMinutes: rooms.hostAwayMinutes },
    });
  } catch (err) {
    return fail(err, "Couldn't load election coverage");
  }
}

export async function POST(req: NextRequest) {
  try {
    const me = await superCaller(req);
    const body = await req.json().catch(() => ({}));
    const db = getAdminDb();
    if (body.action === "check") return NextResponse.json({ ready: await crowdReady(ELECTION_SITE) });
    if (body.action === "saves") return NextResponse.json({ coverage: await saveElectionSaves(db, me, body.on), log: await electionLog(db) });
    if (body.action === "tube") {
      const t = cleanTube(body), check = t.ok && t.tube.on ? await checkTube(t.tube.id) : null;
      const saved = await saveElectionTube(db, me, body);
      await setTube(db, saved.tube);
      return NextResponse.json({ coverage: saved, log: await electionLog(db), tubeSays: check ? tubeSays(check) : "" });
    }
    const coverage = body.action === "links" ? await saveElectionLinks(db, me, body.links)
      : body.action === "promos" ? await saveElectionPromos(db, me, body.promos) : body.action === "add" ? await addElectionEntry(db, me, body.what)
      : body.action === "remove" ? await removeElectionEntry(db, me, body.kind, body.id)
      : body.action === "save" ? await saveElection(db, me, body) : null;
    if (!coverage) return NextResponse.json({ error: "Which change?" }, { status: 400 });
    // The backup page is a file of its own, so it's written again whenever its links may have changed.
    if (body.action === "links" || body.action === "save") await writeStandby(db, undefined, coverage.links).catch((e) => console.error("[crowd] standby", e));
    return NextResponse.json({ coverage, log: await electionLog(db) });
  } catch (err) {
    return fail(err, "Couldn't save election coverage");
  }
}
