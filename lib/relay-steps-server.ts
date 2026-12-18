import type { DocumentData, DocumentReference, Firestore } from "firebase-admin/firestore";
import { MessageError } from "./messages-server";
import { RelayError, cleanSdp, type RelayClient } from "./rooms-relay-server";
import type { GroupRelayRecord } from "./group-calls";

// The steps a browser takes with the Cloudflare relay during a call, shared by group calls (lib/group-calls-server.ts groupRelayStep)
// and one-to-one calls that moved onto the relay (lib/calls-server.ts callRelayStep). The caller has already checked who may take a step.
// One Cloudflare session per person per page load (one RTCPeerConnection): the browser says fresh on its first step, and a new session
// is opened for it. Each person sends only their own tracks, through their own session, and receives only people the caller allows.
// The media itself is end-to-end encrypted by the browsers (lib/e2ee-frame.ts): Cloudflare and we only ever see ciphertext.
//   push  { offer, audioMid, videoMid? } → { answer }   my microphone (and camera, on a video call) go up once; `relayed` marks it
//   pull  { uids } → { offer?, renegotiate, tracks: [{ uid, mid, kind }] }   receive others who are sending
//   answer { answer }                                    my answer to Cloudflare's offer after a pull
//   close { mids }                                       stop receiving those tracks (someone left)
// Each person's session and track names: {call}/relay/{uid} (GroupRelayRecord), which the security rules keep server-only.
export type RelayStepResult = { answer?: { type: string; sdp: string }; offer?: { type: string; sdp: string } | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind: "audio" | "video" }[]; ok?: true };

export type RelayStepCtx = {
  ref: DocumentReference; // the call
  uid: string;
  video: boolean; // a video call: a camera goes up too
  mayPull: (want: string[]) => string[]; // of the people asked for, those I may receive now (in the call, sending, not me)
  stillIn: (call: DocumentData | undefined) => boolean; // read again when marking me as sending: am I still in the call?
  log: string;
};

export async function relayStep(db: Firestore, ctx: RelayStepCtx, body: Record<string, unknown>, relay: RelayClient, now = new Date()): Promise<RelayStepResult> {
  const { ref, uid } = ctx;
  const mineRef = ref.collection("relay").doc(uid);
  const at = now.toISOString();
  const session = async (): Promise<string> => {
    const cur = (await mineRef.get()).data() as GroupRelayRecord | undefined;
    if (cur?.sessionId && body.fresh !== true) return cur.sessionId;
    const sessionId = await relay.newSession();
    await mineRef.set({ sessionId, at, audio: null, video: null } satisfies GroupRelayRecord);
    return sessionId;
  };
  const midOf = (v: unknown) => String(v ?? "").slice(0, 32);
  try {
    switch (body.op) {
      case "push": {
        const offer = cleanSdp(body.offer, "offer");
        const audioMid = midOf(body.audioMid), videoMid = ctx.video ? midOf(body.videoMid) : "";
        if (!offer || !audioMid) throw new MessageError(400, "The microphone's offer is missing.");
        if (ctx.video && !videoMid) throw new MessageError(400, "The camera's offer is missing.");
        const sessionId = await session();
        const stamp = now.getTime().toString(36), base = uid.slice(0, 40);
        const audio = { trackName: `${base}-a-${stamp}`, mid: audioMid };
        const video = videoMid ? { trackName: `${base}-v-${stamp}`, mid: videoMid } : null;
        const res = await relay.push(sessionId, offer, [audio, ...(video ? [video] : [])]);
        await mineRef.set({ audio, video }, { merge: true });
        // Marked as sending only if they are still in the call (they may have left meanwhile).
        const still = await db.runTransaction(async (t) => {
          const cur = (await t.get(ref)).data();
          if (!ctx.stillIn(cur)) return false;
          t.update(ref, { [`relayed.${uid}`]: at });
          return true;
        });
        if (!still) {
          await relay.close(sessionId, [audio.mid, ...(video ? [video.mid] : [])]).catch(() => {});
          throw new MessageError(409, "You've left the call.");
        }
        return { answer: res.answer };
      }
      case "pull": {
        const want = (Array.isArray(body.uids) ? body.uids : []).map(String).slice(0, 40);
        const allowed = ctx.mayPull([...new Set(want)].filter((u) => u !== uid));
        if (!allowed.length) throw new MessageError(409, "Nobody else in the call is sending right now.");
        const records = await db.getAll(...allowed.map((u) => ref.collection("relay").doc(u)));
        const from = records.flatMap((d, i) => {
          const rec = d.data() as GroupRelayRecord | undefined;
          if (!rec?.sessionId) return [];
          return ([["audio", rec.audio], ["video", ctx.video ? rec.video : null]] as const)
            .flatMap(([kind, tr]) => (tr?.trackName ? [{ uid: allowed[i], kind, sessionId: rec.sessionId, trackName: tr.trackName }] : []));
        });
        if (!from.length) throw new MessageError(409, "Nobody else in the call is sending right now.");
        const sessionId = await session();
        const res = await relay.pull(sessionId, from.map((f) => ({ sessionId: f.sessionId, trackName: f.trackName })));
        const tracks = res.tracks.flatMap((t) => {
          const f = from.find((x) => x.trackName === t.trackName);
          return f && t.mid && !t.errorCode ? [{ uid: f.uid, mid: t.mid, kind: f.kind }] : [];
        });
        return { offer: res.offer, renegotiate: res.renegotiate, tracks };
      }
      case "answer": {
        const answer = cleanSdp(body.answer, "answer");
        if (!answer) throw new MessageError(400, "The answer is missing.");
        const cur = (await mineRef.get()).data() as GroupRelayRecord | undefined;
        if (!cur?.sessionId) throw new MessageError(409, "Join the call again.");
        await relay.renegotiate(cur.sessionId, answer);
        return { ok: true };
      }
      case "close": {
        const mids = (Array.isArray(body.mids) ? body.mids : []).map(midOf).filter(Boolean).slice(0, 40);
        const cur = (await mineRef.get()).data() as GroupRelayRecord | undefined;
        if (!cur?.sessionId || !mids.length) return { ok: true };
        await relay.close(cur.sessionId, mids);
        return { ok: true };
      }
      default: throw new MessageError(400, "Unknown relay step.");
    }
  } catch (e) {
    if (e instanceof RelayError) {
      console.warn(`[${ctx.log}] relay step failed:`, body.op, e.why);
      throw new MessageError(502, "The relay didn't answer. Leave the call and join again in a moment.");
    }
    throw e;
  }
}

// Removes the call's session records (the sessions themselves close when the browsers do).
export async function clearRelayRecords(db: Firestore, ref: DocumentReference, sub = "relay") {
  const snap = await ref.collection(sub).limit(400).get();
  if (snap.empty) return;
  const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit();
}
