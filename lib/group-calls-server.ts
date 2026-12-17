import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MessageError } from "./messages-server";
import { sendPush, type PushPayload } from "./push-server";
import { isCallKind } from "./calls";
import { groupCallText, joinPlan, modeOf, needsRelay, present, type GroupCallDoc, type GroupCallMode, type GroupRelayRecord } from "./group-calls";
import { RelayError, cleanSdp, relayClient, relayConfigured, type RelayClient } from "./rooms-relay-server";

// Group calls (lib/group-calls.ts). The server starts, joins, keeps and ends them. Phone to phone, the devices connect to each other through
// groupCalls/{id}/links, which the security rules let only the two people of each connection read and write. On the relay, every step a
// browser takes with Cloudflare passes through groupRelayStep below (the Cloudflare token never leaves the server).

// relay / relayOk: the Cloudflare Realtime client and whether it's set up (lib/rooms-relay-server.ts); tests pass stand-ins.
export type GroupCallDeps = { push: (uid: string, p: PushPayload) => Promise<number>; relay: () => RelayClient; relayOk: () => boolean };
const defaultDeps = (db: Firestore): GroupCallDeps => ({ push: (uid, p) => sendPush(db, uid, p), relay: () => relayClient(), relayOk: relayConfigured });
const withDefaults = (db: Firestore, deps?: Partial<GroupCallDeps>): GroupCallDeps => ({ ...defaultDeps(db), ...(deps ?? {}) });

async function personOf(db: Firestore, uid: string) {
  const u = (await db.doc(`users/${uid}`).get()).data();
  if (!u || u.suspended === true) throw new MessageError(403, "Your account can't make calls right now.");
  return { name: String(u.displayName ?? "A member"), avatar: String(u.avatar ?? "") };
}

// Starts a call in a group chat (or, if one is already going there, joins it). Every other member is rung.
export async function startGroupCall(db: Firestore, uid: string, cid: unknown, kind: unknown, now = new Date(), partial?: Partial<GroupCallDeps>): Promise<{ id: string; joined: boolean; mode: GroupCallMode }> {
  const deps = withDefaults(db, partial);
  if (!isCallKind(kind)) throw new MessageError(400, "Choose a voice or video call.");
  const convRef = db.doc(`conversations/${String(cid ?? "")}`);
  const conv = (await convRef.get()).data();
  if (!conv || conv.kind !== "group" || !(conv.participants as string[]).includes(uid)) throw new MessageError(404, "That group wasn't found.");
  const me = await personOf(db, uid);
  // One call per group at a time: a live one is joined instead (one nobody is still in is closed first).
  const live = conv.liveCall as { id: string } | undefined;
  if (live?.id) {
    const c = (await db.doc(`groupCalls/${live.id}`).get()).data() as GroupCallDoc | undefined;
    if (c?.status === "live" && present(c, now.getTime()).length) { const j = await joinGroupCall(db, uid, live.id, now, deps); return { id: live.id, joined: j.ok, mode: j.mode }; }
    if (c?.status === "live") await endGroupCall(db, live.id, now);
  }
  const id = `${now.getTime()}_${randomBytes(5).toString("hex")}`;
  const at = now.toISOString();
  const title = String(conv.title ?? "Group");
  const doc: GroupCallDoc = {
    cid: convRef.id, kind, title, startedBy: uid, startedByName: me.name, memberUids: [...(conv.participants as string[])],
    joined: { [uid]: { ...me, at, seen: at } }, status: "live", createdAt: at, peak: 1, mode: "direct",
  };
  await db.doc(`groupCalls/${id}`).set(doc);
  await convRef.set({ liveCall: { id, kind } }, { merge: true });
  const others = doc.memberUids.filter((u) => u !== uid);
  await Promise.all(others.map((u) => deps.push(u, { title: `Group ${kind === "video" ? "video" : "voice"} call`, body: `${me.name} started a call in ${title}`, url: `/messages/${convRef.id}?join=${id}`, ttl: 45, urgency: "high" }).catch(() => 0)));
  return { id, joined: true, mode: "direct" };
}

// Joins a live call: only the group's members, and only while there's room (lib/group-calls.ts joinPlan). The person who takes a call past
// phone to phone (a 4th on video, a 6th talking) moves it onto the relay, once Cloudflare has answered; if the relay isn't set up or doesn't
// answer, the call stays phone to phone with the old limits (6 talking, 4 on video).
export async function joinGroupCall(db: Firestore, uid: string, id: unknown, now = new Date(), partial?: Partial<GroupCallDeps>): Promise<{ ok: true; others: string[]; mode: GroupCallMode }> {
  const deps = withDefaults(db, partial);
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const me = await personOf(db, uid);
  // Before moving a call onto the relay, Cloudflare is asked for a session (free; one nobody connects to expires by itself), like a relay
  // room at its start (lib/rooms-server.ts). Asked only when this join would need the relay.
  let relayOk = deps.relayOk();
  if (relayOk) {
    const pre = (await ref.get()).data() as GroupCallDoc | undefined;
    const others = pre ? present(pre, now.getTime()).filter((u) => u !== uid).length : 0;
    if (pre && modeOf(pre) === "direct" && needsRelay(pre.kind, others + 1)) {
      try { await deps.relay().newSession(); }
      catch (e) { relayOk = false; console.warn("[group-calls] relay unavailable, the call stays phone to phone:", e instanceof RelayError ? e.why : "could not reach Cloudflare"); }
    }
  }
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, "That call wasn't found.");
    if (c.status !== "live" || !present(c, now.getTime()).length) throw new MessageError(410, "The call has ended.");
    const here = present(c, now.getTime()).filter((u) => u !== uid);
    const plan = joinPlan(c, here.length, relayOk);
    if (plan.full) throw new MessageError(409, `The call is full: ${plan.cap} people can be on a group ${c.kind === "video" ? "video" : "voice"} call.`);
    const at = now.toISOString();
    // People who left without saying so (their app closed) are dropped as someone joins.
    const gone = Object.keys(c.joined).filter((u) => u !== uid && !here.includes(u));
    t.update(ref, {
      [`joined.${uid}`]: { ...me, at, seen: at }, peak: Math.max(c.peak ?? 1, here.length + 1),
      ...Object.fromEntries(gone.map((u) => [`joined.${u}`, FieldValue.delete()])),
      ...(plan.switch ? { mode: "relay", relayAt: at, relayed: {} } : modeOf(c) === "relay" ? Object.fromEntries([uid, ...gone].map((u) => [`relayed.${u}`, FieldValue.delete()])) : {}),
    });
    return { ok: true as const, others: here, mode: plan.relay ? "relay" as const : "direct" as const };
  });
}

// "Still here" every 20 seconds while in the call.
export async function beatGroupCall(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ live: boolean }> {
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const c = (await ref.get()).data() as GroupCallDoc | undefined;
  if (!c || c.status !== "live" || !c.joined?.[uid]) return { live: false };
  await ref.update({ [`joined.${uid}.seen`]: now.toISOString() });
  return { live: true };
}

// Leaving; the last one out ends the call.
export async function leaveGroupCall(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ ended: boolean }> {
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const left = await db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, "That call wasn't found.");
    if (c.status !== "live") return { last: false };
    if (c.joined?.[uid]) t.update(ref, { [`joined.${uid}`]: FieldValue.delete(), ...(modeOf(c) === "relay" ? { [`relayed.${uid}`]: FieldValue.delete() } : {}) });
    return { last: present(c, now.getTime()).filter((u) => u !== uid).length === 0 };
  });
  // On the relay, their Cloudflare record goes (their session closes when their browser does); the others stop receiving them.
  await ref.collection("relay").doc(uid).delete().catch(() => {});
  if (left.last) await endGroupCall(db, ref.id, now);
  return { ended: left.last };
}

// Ends a call once: the line in the group chat ("Group voice call · 12:03 · 4 people") and the connection details are cleared.
export async function endGroupCall(db: Firestore, id: string, now = new Date()): Promise<void> {
  const ref = db.doc(`groupCalls/${id}`);
  const c = await db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || c.status !== "live") return null;
    const seconds = Math.max(0, Math.round((now.getTime() - Date.parse(c.createdAt)) / 1000));
    t.update(ref, { status: "ended", endedAt: now.toISOString(), seconds, joined: {}, ...(modeOf(c) === "relay" ? { relayed: {} } : {}) });
    return { ...c, seconds };
  });
  if (!c) return;
  const convRef = db.doc(`conversations/${c.cid}`);
  const at = now.toISOString();
  const messageId = `${String(now.getTime()).padStart(13, "0")}_${randomBytes(4).toString("hex")}`;
  const peak = c.peak ?? 1;
  await db.runTransaction(async (t) => {
    const conv = (await t.get(convRef)).data();
    if (!conv) return;
    t.set(convRef.collection("messages").doc(messageId), { from: c.startedBy, text: "", call: { kind: c.kind, outcome: "ended", seconds: c.seconds, group: true, peak }, createdAt: at });
    t.set(convRef, { lastMessage: { from: c.startedBy, text: `📞 ${groupCallText(c.kind, c.seconds, peak)}`, at }, lastMessageAt: at, ...((conv.liveCall as { id?: string } | undefined)?.id === id ? { liveCall: FieldValue.delete() } : {}) }, { merge: true });
  });
  await clearLinks(db, id).catch(() => {});
  await clearRelay(db, id).catch(() => {});
}

async function clearRelay(db: Firestore, id: string) {
  const snap = await db.collection(`groupCalls/${id}/relay`).limit(400).get();
  if (snap.empty) return;
  const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit();
}

// ── The relay (calls with mode "relay"): every step a browser takes with Cloudflare passes through here ──
// One Cloudflare session per person per page load (one RTCPeerConnection): the browser says fresh on its first step, and a new session is
// opened for it. Only someone in the call (a member, heard from recently) takes a step; they send only their own tracks, through their own
// session, and receive only people who are in the same call. Steps:
//   push  { offer, audioMid, videoMid? } → { answer }   my microphone (and camera, on a video call) go up once; `relayed` marks it
//   pull  { uids } → { offer?, renegotiate, tracks: [{ uid, mid, kind }] }   receive others in the call who are sending
//   answer { answer }                                    my answer to Cloudflare's offer after a pull
//   close { mids }                                       stop receiving those tracks (someone left)
export type GroupRelayResult = { answer?: { type: string; sdp: string }; offer?: { type: string; sdp: string } | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind: "audio" | "video" }[]; ok?: true };

export async function groupRelayStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date(), partial?: Partial<GroupCallDeps>): Promise<GroupRelayResult> {
  const deps = withDefaults(db, partial);
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const c = (await ref.get()).data() as GroupCallDoc | undefined;
  if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, "That call wasn't found.");
  if (c.status !== "live") throw new MessageError(410, "The call has ended.");
  if (modeOf(c) !== "relay") throw new MessageError(409, "This call runs phone to phone.");
  const here = present(c, now.getTime());
  if (!here.includes(uid)) throw new MessageError(409, "Join the call first.");
  const mineRef = ref.collection("relay").doc(uid);
  const relay = deps.relay();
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
        const audioMid = midOf(body.audioMid), videoMid = c.kind === "video" ? midOf(body.videoMid) : "";
        if (!offer || !audioMid) throw new MessageError(400, "The microphone's offer is missing.");
        if (c.kind === "video" && !videoMid) throw new MessageError(400, "The camera's offer is missing.");
        const sessionId = await session();
        const stamp = now.getTime().toString(36), base = uid.slice(0, 40);
        const audio = { trackName: `${base}-a-${stamp}`, mid: audioMid };
        const video = videoMid ? { trackName: `${base}-v-${stamp}`, mid: videoMid } : null;
        const res = await relay.push(sessionId, offer, [audio, ...(video ? [video] : [])]);
        await mineRef.set({ audio, video }, { merge: true });
        // Marked as sending only if they are still in the call (they may have left meanwhile).
        const still = await db.runTransaction(async (t) => {
          const cur = (await t.get(ref)).data() as GroupCallDoc | undefined;
          if (!cur || cur.status !== "live" || !present(cur, now.getTime()).includes(uid)) return false;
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
        const allowed = [...new Set(want)].filter((u) => u !== uid && here.includes(u) && !!c.relayed?.[u]);
        if (!allowed.length) throw new MessageError(409, "Nobody else in the call is sending right now.");
        const records = await db.getAll(...allowed.map((u) => ref.collection("relay").doc(u)));
        const from = records.flatMap((d, i) => {
          const rec = d.data() as GroupRelayRecord | undefined;
          if (!rec?.sessionId) return [];
          return ([["audio", rec.audio], ["video", c.kind === "video" ? rec.video : null]] as const)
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
      console.warn("[group-calls] relay step failed:", body.op, e.why);
      throw new MessageError(502, "The relay didn't answer. Leave the call and join again in a moment.");
    }
    throw e;
  }
}

async function clearLinks(db: Firestore, id: string) {
  const links = await db.collection(`groupCalls/${id}/links`).limit(200).get();
  for (const l of links.docs) {
    for (const sub of ["fromCandidates", "toCandidates"]) {
      const snap = await l.ref.collection(sub).limit(400).get();
      if (snap.empty) continue;
      const b = db.batch(); snap.docs.forEach((d) => b.delete(d.ref)); await b.commit();
    }
    await l.ref.delete();
  }
}
