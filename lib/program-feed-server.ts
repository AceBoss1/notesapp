import type { Firestore } from "firebase-admin/firestore";
import { CommunityError } from "./community-server";
import { cleanViewSize, simulcastFor, type ViewSize } from "./picture-size";
import { isMicMuted, onAirOf, pullsFor, type RoomDoc, type RoomRelayRecord } from "./rooms";
import { videoPullsFor } from "./rooms-live";
import { RelayError, cleanSdp, type RelayClient } from "./rooms-relay-server";
import { studioOf, studioOn } from "./studio";
import { cropsOf } from "./studio-crew";
import { standbyTitle } from "./studio-standby";
import { gainOf, mixOf } from "./studio-mix";
import { centreTitle } from "./viewing-centres";

// A live's programme for a page that only receives it and is nobody in the live: the recorder (lib/live-recording-server.ts), and the 1080p
// screens and OBS (lib/screen-link-server.ts). What it needs to draw the picture, and its steps with Cloudflare: pull, answer, close, size.
// seat: its Cloudflare session record, communityRooms/{id}/relay/{seat}. most: the biggest size of a camera it may be sent.
export function programState(r: RoomDoc, seat: string, now = new Date()) {
  const poster = typeof r.poster === "string" ? r.poster : "";
  return {
    live: r.status === "live", mode: r.mode, title: r.title, communityName: r.communityName, hostName: r.hostName, poster,
    stage: onAirOf(r, now.getTime()).filter((u) => r.joined?.[u]).map((u) => ({ uid: u, name: r.joined[u].name, avatar: r.joined[u].avatar ?? "", ...(u === r.hostUid ? { sub: "Host" } : r.mods?.[u] ? { sub: "Moderator" } : r.callers?.[u]?.standby ? { sub: standbyTitle(r.callers[u].standby) } : r.callers?.[u]?.centre ? { sub: centreTitle(r.callers[u].centre) } : {}), ...(r.callers?.[u]?.badge ? { badge: true } : {}) })),
    pro: r.pro === true,
    // Media Studio Pro's picture (lib/studio.ts): drawn by the recorder page for what goes out, just as viewers in the live see it.
    studio: studioOn(r) ? studioOf(r) : null, crops: cropsOf(r),
    pulls: r.status === "live" ? pullsFor(r, seat, now.getTime()) : [],
    videoPulls: r.status === "live" && r.mode === "relay" ? videoPullsFor(r, seat, false, now.getTime()) : [],
    hostUid: r.hostUid, sharp: !!r.sharp, camSize: r.camSize ?? {}, gains: Object.fromEntries(onAirOf(r, now.getTime()).map((u) => [u, isMicMuted(r, u) ? 0 : gainOf(mixOf(r), u)])),
  };
}
export type ProgramState = ReturnType<typeof programState>;

export async function programRelay(db: Firestore, ref: FirebaseFirestore.DocumentReference, r: RoomDoc, me: { seat: string; most: ViewSize }, body: Record<string, unknown>, relay: RelayClient, now = new Date()) {
  if (r.status !== "live" || r.mode !== "relay") throw new CommunityError(410, "The room has ended.");
  const mine = ref.collection("relay").doc(me.seat);
  try {
    switch (body.op) {
      case "pull": {
        const video = body.video === true;
        const want = (Array.isArray(body.uids) ? body.uids : []).map(String).slice(0, 10);
        const stage = new Set((video ? videoPullsFor(r, me.seat, false, now.getTime()) : pullsFor(r, me.seat, now.getTime())).map((p) => p.uid));
        const allowed = want.filter((u) => stage.has(u));
        const records = allowed.length ? await db.getAll(...allowed.map((u) => ref.collection("relay").doc(u))) : [];
        const from = records.flatMap((d, i) => {
          const x = d.data() as RoomRelayRecord | undefined;
          const track = video ? x?.video?.trackName : x?.push?.trackName;
          return x?.sessionId && track ? [{ uid: allowed[i], sessionId: String(x.sessionId), trackName: String(track), two: video && x.video?.two === true }] : [];
        });
        if (!from.length) throw new CommunityError(409, video ? "Nobody on stage has video on right now." : "Nobody on stage is sending sound right now.");
        const sizes = (body.sizes && typeof body.sizes === "object" ? body.sizes : {}) as Record<string, unknown>;
        let sessionId = String((await mine.get()).data()?.sessionId ?? "");
        if (!sessionId || body.fresh === true) { sessionId = await relay.newSession(); await mine.set({ sessionId, at: now.toISOString(), push: null }); }
        const res = await relay.pull(sessionId, from.map((f) => ({ sessionId: f.sessionId, trackName: f.trackName, ...(f.two ? { simulcast: simulcastFor(cleanViewSize(sizes[f.uid], me.most)) } : {}) })));
        const tracks = res.tracks.flatMap((t) => { const f = from.find((x) => x.trackName === t.trackName); return f && t.mid && !t.errorCode ? [{ uid: f.uid, mid: t.mid, ...(video ? { kind: "video" as const } : {}), ...(f.two ? { two: true as const } : {}) }] : []; });
        return { offer: res.offer, renegotiate: res.renegotiate, tracks };
      }
      case "answer": {
        const answer = cleanSdp(body.answer, "answer");
        const sessionId = String((await mine.get()).data()?.sessionId ?? "");
        if (!answer || !sessionId) throw new CommunityError(400, "The answer is missing.");
        await relay.renegotiate(sessionId, answer);
        return { ok: true };
      }
      case "close": {
        const mids = (Array.isArray(body.mids) ? body.mids : []).map((m) => String(m).slice(0, 32)).filter(Boolean).slice(0, 20);
        const sessionId = String((await mine.get()).data()?.sessionId ?? "");
        if (sessionId && mids.length) await relay.close(sessionId, mids);
        return { ok: true };
      }
      case "size": {
        const list = (Array.isArray(body.tracks) ? body.tracks : []).slice(0, 10).map((t) => ({ mid: String((t as { mid?: unknown })?.mid ?? "").slice(0, 32), simulcast: simulcastFor(cleanViewSize((t as { size?: unknown })?.size, me.most)) })).filter((t) => t.mid);
        const sessionId = String((await mine.get()).data()?.sessionId ?? "");
        if (sessionId && list.length) await relay.size?.(sessionId, list);
        return { ok: true };
      }
      default: throw new CommunityError(400, "This screen can only receive.");
    }
  } catch (e) {
    if (e instanceof RelayError) throw new CommunityError(502, `The relay didn't answer: ${e.why}`);
    throw e;
  }
}
