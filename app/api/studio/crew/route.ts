import { NextRequest, NextResponse } from "next/server";
import { CommunityError } from "@/lib/community-server";
import { getAdminDb, verifySignedInRequest } from "@/lib/firebase-admin";
import { MessageError } from "@/lib/messages-server";
import { authed, fail as failOther } from "@/lib/moments-api";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import {
  answerCallUp, askGroups, callUp, crewView, joinCrew, joinLine, leaveLine, lineStep, lineView, linkGroup, makeLink, myLine, readInvite, reportersFor, sendUpdate, setLineOpen,
  answerSafety, inDanger, quietly, reporterId, setMember, setReady, setSafety, unlinkGroup, updateDone, updateShown, withdrawLink,
} from "@/lib/studio-crew-server";
import { leadCall, leadPick, leadQuiet, leadUpdate, leadView } from "@/lib/studio-lead-server";
import { momentsView } from "@/lib/studio-moments-server";
import { standbyView } from "@/lib/studio-standby-server";
import { myBadge, showBadge } from "@/lib/election-badge-server";
import { removeInput } from "@/lib/rooms-server";

export const dynamic = "force-dynamic";
const noStore = { headers: { "Cache-Control": "no-store" } };
const fail = (err: unknown, what: string) => (err instanceof CommunityError || err instanceof MessageError ? NextResponse.json({ error: err.message }, { status: err.status }) : failOther(err, what));

// Media Studio Pro's callers, waiting line and reporters' team (lib/studio-crew-server.ts; who may do what is checked there).
// (view=moments → producers: saved moments and quiet hours, lib/studio-moments-server.ts)
// GET ?code= → what a volunteer's private link offers (works signed out: only the host's name, the access and whether it still works)
//     ?mine=1 → the host's links, requests, team and NotesChat groups
//     ?room=&view=line → producers: who is waiting, and the situation updates · view=people → producers: the team · view=me → my place in the line · view=standby → producers: standby guests
//     and their time on air · view=badge → my election badge
// POST { action, … } → the host: link_make, link_off { code, out }, member { uid, do, … }, group_link { cid }, group_off { cid }
//      a volunteer: join { code, state, place, device, stops }, ready { code, on }
//      in a live (id): line_open { open } · line_join { want, place } · line_leave · line_up / line_drop / line_back { uid } · call_up { uid } ·
//      safety_on { on } · safety { around, camera, sound, state } · danger · quiet { uid, text?, ask?, seen? } · hidden_down { seat } (lib/studio-safety.ts)
//      id_check { code } · badge_show { on } (lib/election-badge.ts) · update_shown { updateId }
//      a state's lead (lib/studio-lead-server.ts): lead_call / lead_pick { uid, on?, note } · lead_update { updateId, on?, note } · lead_quiet { uid, text?, ask? } (GET view=lead → their state)
//      answer { callId, yes } · update { text, photo, place } · update_done { updateId, done } · ask { text, cid? }
export async function GET(req: NextRequest) {
  try {
    const db = getAdminDb(), q = req.nextUrl.searchParams;
    if (q.get("code")) {
      const limited = await rateLimit(req, "crew-code", clientIp(req), 120, 600);
      if (limited) return limited;
      const uid = (await verifySignedInRequest(req.headers.get("authorization")?.replace(/^Bearer\s+/i, "")).catch(() => null))?.uid ?? null;
      return NextResponse.json(await readInvite(db, uid, q.get("code")), noStore);
    }
    const me = await authed(req, "messages", false);
    if (q.get("mine")) return NextResponse.json(await crewView(db, me.uid), noStore);
    const room = q.get("room");
    switch (q.get("view")) {
      case "line": return NextResponse.json(await lineView(db, me.uid, room), noStore);
      case "people": return NextResponse.json(await reportersFor(db, me.uid, room), noStore);
      case "moments": return NextResponse.json(await momentsView(db, me.uid, room), noStore);
      case "standby": return NextResponse.json(await standbyView(db, me.uid, room), noStore);
      case "lead": return NextResponse.json(await leadView(db, me.uid, room), noStore);
      case "badge": return NextResponse.json(await myBadge(db, me.uid), noStore);
      case "me": return NextResponse.json(await myLine(db, me.uid, room), noStore);
      default: throw new CommunityError(400, "Unknown view.");
    }
  } catch (err) {
    return fail(err, "Couldn't load the callers");
  }
}

// How often each step may be taken, per member (times, seconds).
const PACE: Record<string, [number, number]> = {
  link_make: [40, 3600], join: [20, 600], group_link: [20, 3600], line_join: [20, 600], call_up: [120, 600], lead_call: [60, 600], update: [30, 600], ask: [12, 600], id_check: [6, 3600],
};
export async function POST(req: NextRequest) {
  try {
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const action = String(b.action ?? "");
    // Joining a team and making links need a verified email, like sending a message.
    const me = await authed(req, "messages", ["join", "link_make", "group_link"].includes(action));
    const pace = PACE[action] ?? [240, 600];
    const limited = await rateLimit(req, `crew-${action in PACE ? action : "step"}`, me.uid, pace[0], pace[1]);
    if (limited) return limited;
    const db = getAdminDb(), uid = me.uid;
    switch (action) {
      case "link_make": return NextResponse.json(await makeLink(db, uid, b));
      case "link_off": return NextResponse.json(await withdrawLink(db, uid, b.code, b.out));
      case "member": return NextResponse.json(await setMember(db, uid, b));
      case "group_link": return NextResponse.json(await linkGroup(db, uid, b.cid));
      case "group_off": return NextResponse.json(await unlinkGroup(db, uid, b.cid));
      case "join": return NextResponse.json(await joinCrew(db, uid, b));
      case "ready": return NextResponse.json(await setReady(db, uid, b.code, b.on));
      case "line_open": return NextResponse.json(await setLineOpen(db, uid, b.id, b.open));
      case "line_join": return NextResponse.json(await joinLine(db, uid, b.id, b));
      case "line_leave": return NextResponse.json(await leaveLine(db, uid, b.id));
      case "line_up": return NextResponse.json(await lineStep(db, uid, b.id, b.uid, "up"));
      case "line_drop": return NextResponse.json(await lineStep(db, uid, b.id, b.uid, "drop"));
      case "line_back": return NextResponse.json(await lineStep(db, uid, b.id, b.uid, "back"));
      case "call_up": return NextResponse.json(await callUp(db, uid, b.id, b.uid));
      case "answer": return NextResponse.json(await answerCallUp(db, uid, b.callId, b.yes !== false));
      case "update": return NextResponse.json(await sendUpdate(db, uid, b.id, b));
      case "update_shown": return NextResponse.json(await updateShown(db, uid, b.id, b.updateId));
      case "safety_on": return NextResponse.json(await setSafety(db, uid, b.id, b.on));
      case "safety": return NextResponse.json(await answerSafety(db, uid, b.id, b));
      case "danger": return NextResponse.json(await inDanger(db, uid, b.id));
      case "quiet": return NextResponse.json(await quietly(db, uid, b.id, b.uid, { text: b.text, ask: b.ask === true, seen: b.seen === true }));
      case "hidden_down": return NextResponse.json(await removeInput(db, uid, b.id, b.seat));
      case "id_check": return NextResponse.json(await reporterId(db, uid, b.code));
      case "badge_show": return NextResponse.json(await showBadge(db, uid, b.on));
      case "lead_call": return NextResponse.json(await leadCall(db, uid, b.id, b.uid, b.note));
      case "lead_pick": return NextResponse.json(await leadPick(db, uid, b.id, b.uid, b.on, b.note));
      case "lead_update": return NextResponse.json(await leadUpdate(db, uid, b.id, b.updateId, b.on, b.note));
      case "lead_quiet": return NextResponse.json(await leadQuiet(db, uid, b.id, b.uid, { text: b.text, ask: b.ask === true }));
      case "update_done": return NextResponse.json(await updateDone(db, uid, b.id, b.updateId, b.done));
      case "ask": return NextResponse.json(await askGroups(db, uid, b.id, b.text, b.cid));
      default: throw new CommunityError(400, "Unknown action.");
    }
  } catch (err) {
    return fail(err, "Couldn't do that");
  }
}
