import { FieldValue, type DocumentReference, type Firestore } from "firebase-admin/firestore";
import { randomBytes } from "crypto";
import { MessageError } from "./messages-server";
import { sendPush, type PushPayload } from "./push-server";
import { isCallKind } from "./calls";
import {
  E2EE_NEEDED, GROUP_ENDED, GROUP_NOT_FOUND, GROUP_RELAY_MAX, allEncrypt, groupCallText, groupFullText, joinPlan, keyMembers, keyTags, modeOf,
  needsRelay, nextEpoch, present, stayState, type GroupCallDoc, type GroupCallMode, type GroupKeyShare,
} from "./group-calls";
import { RelayError, relayClient, relayConfigured, type RelayClient } from "./rooms-relay-server";
import { clearRelayRecords, relayStep, type RelayStepResult } from "./relay-steps-server";
import { isPublicKey, isWrapIv, isWrapped } from "./e2ee-keys";

// Group calls (lib/group-calls.ts). The server starts, joins, keeps and ends them. Phone to phone, the devices connect to each other through
// groupCalls/{id}/links, which the security rules let only the two people of each connection read and write. On the relay, every step a
// browser takes with Cloudflare passes through groupRelayStep below (the Cloudflare token never leaves the server), and the media is
// end-to-end encrypted by the browsers (lib/e2ee-keys.ts): the server only passes on public keys and wrapped keys it can't open.

// Someone whose browser can't encrypt frames can't be on the relay: E2EE_NEEDED (lib/group-calls.ts).
export { E2EE_NEEDED };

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
// pub: my public key for this call (lib/e2ee-keys.ts), from a browser that can encrypt frames; without one I can't be on the relay.
export type JoinExtra = { pub?: unknown };

export async function startGroupCall(db: Firestore, uid: string, cid: unknown, kind: unknown, now = new Date(), partial?: Partial<GroupCallDeps>, extra: JoinExtra = {}): Promise<{ id: string; joined: boolean; mode: GroupCallMode }> {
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
    if (c?.status === "live" && present(c, now.getTime()).length) { const j = await joinGroupCall(db, uid, live.id, now, deps, extra); return { id: live.id, joined: j.ok, mode: j.mode }; }
    if (c?.status === "live") await endGroupCall(db, live.id, now);
  }
  const id = `${now.getTime()}_${randomBytes(5).toString("hex")}`;
  const at = now.toISOString();
  const title = String(conv.title ?? "Group");
  const doc: GroupCallDoc = {
    cid: convRef.id, kind, title, startedBy: uid, startedByName: me.name, memberUids: [...(conv.participants as string[])],
    joined: { [uid]: { ...me, at, seen: at } }, status: "live", createdAt: at, peak: 1, mode: "direct",
    ...(isPublicKey(extra.pub) ? { e2ee: { [uid]: { pub: extra.pub, at } } } : {}),
  };
  await db.doc(`groupCalls/${id}`).set(doc);
  await convRef.set({ liveCall: { id, kind } }, { merge: true });
  const others = doc.memberUids.filter((u) => u !== uid);
  await Promise.all(others.map((u) => deps.push(u, { title: `Group ${kind === "video" ? "video" : "voice"} call`, body: `${me.name} started a call in ${title}`, url: `/messages/${convRef.id}?join=${id}`, ttl: 45, urgency: "high" }).catch(() => 0)));
  return { id, joined: true, mode: "direct" };
}

// Joins a live call: only the group's members, and only while there's room (lib/group-calls.ts joinPlan). The person who takes a call past
// phone to phone (a 4th on video, a 6th talking) moves it onto the relay, once Cloudflare has answered; if the relay isn't set up or doesn't
// answer, the call stays phone to phone with the old limits (6 talking, 4 on video). The relay is end-to-end encrypted, so the switch also
// needs every browser in the call (the newcomer's too) to be able to encrypt frames (a public key); otherwise it stays phone to phone too.
// Someone without one can't join a call that is already on the relay (E2EE_NEEDED).
export async function joinGroupCall(db: Firestore, uid: string, id: unknown, now = new Date(), partial?: Partial<GroupCallDeps>, extra: JoinExtra = {}): Promise<{ ok: true; others: string[]; mode: GroupCallMode }> {
  const deps = withDefaults(db, partial);
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const me = await personOf(db, uid);
  const pub = isPublicKey(extra.pub) ? extra.pub : null;
  // Before moving a call onto the relay, Cloudflare is asked for a session (free; one nobody connects to expires by itself), like a relay
  // room at its start (lib/rooms-server.ts). Asked only when this join would need the relay.
  let relayOk = deps.relayOk() && !!pub;
  if (relayOk) {
    const pre = (await ref.get()).data() as GroupCallDoc | undefined;
    const others = pre ? present(pre, now.getTime()).filter((u) => u !== uid) : [];
    if (pre && modeOf(pre) === "direct" && !allEncrypt(pre, others)) relayOk = false;
    else if (pre && modeOf(pre) === "direct" && needsRelay(pre.kind, others.length + 1)) {
      try { await deps.relay().newSession(); }
      catch (e) { relayOk = false; console.warn("[group-calls] relay unavailable, the call stays phone to phone:", e instanceof RelayError ? e.why : "could not reach Cloudflare"); }
    }
  }
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, GROUP_NOT_FOUND);
    if (c.status !== "live" || !present(c, now.getTime()).length) throw new MessageError(410, GROUP_ENDED);
    const here = present(c, now.getTime()).filter((u) => u !== uid);
    if (modeOf(c) === "relay" && !pub) throw new MessageError(409, E2EE_NEEDED);
    const plan = joinPlan(c, here.length, relayOk && allEncrypt(c, here));
    if (plan.full) throw new MessageError(409, groupFullText(c.kind, plan.cap));
    const at = now.toISOString();
    // People who left without saying so (their app closed, or their network is down) are dropped as someone joins. They are marked as
    // dropped: if it was the network, their phone puts them back in when it comes back (beatGroupCall, lib/group-calls.ts stayState).
    const gone = Object.keys(c.joined).filter((u) => u !== uid && !here.includes(u));
    t.update(ref, {
      [`joined.${uid}`]: { ...me, at, seen: at }, peak: Math.max(c.peak ?? 1, here.length + 1),
      ...(c.dropped?.[uid] ? { [`dropped.${uid}`]: FieldValue.delete() } : {}),
      ...Object.fromEntries(gone.flatMap((u) => [[`joined.${u}`, FieldValue.delete()], [`dropped.${u}`, at]])),
      // My public key for this call (a new one each time I join), or none; people who left lose theirs.
      [`e2ee.${uid}`]: pub ? { pub, at } : FieldValue.delete(),
      ...Object.fromEntries(gone.filter((u) => c.e2ee?.[u]).map((u) => [`e2ee.${u}`, FieldValue.delete()])),
      ...(plan.switch ? { mode: "relay", relayAt: at, relayed: {} } : modeOf(c) === "relay" ? Object.fromEntries([uid, ...gone].map((u) => [`relayed.${u}`, FieldValue.delete()])) : {}),
    });
    return { ok: true as const, others: here, mode: plan.relay ? "relay" as const : "direct" as const };
  });
}

// "Still here" every 20 seconds while in the call.
// at: the server's time of it (a phone whose connection dropped checks in at once and compares: lib/group-calls.ts, GroupCall.tsx).
// Someone dropped for not checking in (a bad network) while the call goes on gets rejoin: their phone joins again (lib/group-calls.ts
// stayState); someone not in it otherwise (who left, or never joined) or a call that is over gets live: false.
export async function beatGroupCall(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ live: boolean; at?: string; rejoin?: true }> {
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const c = (await ref.get()).data() as GroupCallDoc | undefined;
  const state = stayState(c, uid, now.getTime());
  if (state === "rejoin") return { live: true, rejoin: true };
  if (state !== "in") return { live: false };
  const at = now.toISOString();
  await ref.update({ [`joined.${uid}.seen`]: at });
  return { live: true, at };
}

// Leaving; the last one out ends the call.
export async function leaveGroupCall(db: Firestore, uid: string, id: unknown, now = new Date()): Promise<{ ended: boolean }> {
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const left = await db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, GROUP_NOT_FOUND);
    if (c.status !== "live") return { last: false };
    if (c.joined?.[uid]) t.update(ref, { [`joined.${uid}`]: FieldValue.delete(), ...(c.e2ee?.[uid] ? { [`e2ee.${uid}`]: FieldValue.delete() } : {}), ...(modeOf(c) === "relay" ? { [`relayed.${uid}`]: FieldValue.delete() } : {}) });
    // Leaving after being dropped (a bad network): they chose to go, so another phone of theirs still on the call screen isn't put back in.
    else if (c.dropped?.[uid]) t.update(ref, { [`dropped.${uid}`]: FieldValue.delete() });
    return { last: present(c, now.getTime()).filter((u) => u !== uid).length === 0 };
  });
  // On the relay, their Cloudflare record goes (their session closes when their browser does); the others stop receiving them. Their
  // wrapped key goes too; the key leader makes a new one for the people still in the call (lib/group-calls.ts needsRekey).
  await ref.collection("relay").doc(uid).delete().catch(() => {});
  await ref.collection("keys").doc(uid).delete().catch(() => {});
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
    t.update(ref, { status: "ended", endedAt: now.toISOString(), seconds, joined: {}, ...(modeOf(c) === "relay" ? { relayed: {} } : {}), ...(c.e2ee ? { e2ee: {}, e2eeKey: FieldValue.delete() } : {}) });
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
  await clearRelayRecords(db, ref).catch(() => {});
  await clearRelayRecords(db, ref, "keys").catch(() => {});
}

// ── The relay (calls with mode "relay"): every step a browser takes with Cloudflare passes through here ──
// Only someone in the call (a member, heard from recently) takes a step. Besides the media steps (lib/relay-steps-server.ts):
//   move  { with? } → { mode }   a phone-to-phone call whose connection to someone dropped and didn't come back moves onto the relay
//   share { epoch, keys: [{ uid, pub, wrapped, iv }] } → { ok, epoch, at }   the key leader sends the new media key, wrapped for each person
export type GroupRelayResult = RelayStepResult & { mode?: GroupCallMode; epoch?: number; at?: string };

export async function groupRelayStep(db: Firestore, uid: string, id: unknown, body: Record<string, unknown>, now = new Date(), partial?: Partial<GroupCallDeps>): Promise<GroupRelayResult> {
  const deps = withDefaults(db, partial);
  const ref = db.doc(`groupCalls/${String(id ?? "")}`);
  const c = (await ref.get()).data() as GroupCallDoc | undefined;
  if (!c || !c.memberUids.includes(uid)) throw new MessageError(404, GROUP_NOT_FOUND);
  if (c.status !== "live") throw new MessageError(410, GROUP_ENDED);
  if (body.op === "move") return moveGroupCallToRelay(db, uid, ref, c, body, now, deps);
  if (modeOf(c) !== "relay") throw new MessageError(409, "This call runs phone to phone.");
  const here = present(c, now.getTime());
  if (!here.includes(uid)) throw new MessageError(409, "Join the call first.");
  if (body.op === "share") return shareGroupKey(db, uid, ref, body, now);
  return relayStep(db, {
    ref, uid, video: c.kind === "video", log: "group-calls",
    mayPull: (want) => want.filter((u) => here.includes(u) && !!c.relayed?.[u]),
    stillIn: (cur) => { const d = cur as GroupCallDoc | undefined; return !!d && d.status === "live" && present(d, now.getTime()).includes(uid); },
  }, body, deps.relay(), now);
}

// A dropping call (Part 2 of the relay, owner 18 Dec 2026: "immediately it starts dropping it tries to switch to relay and it takes the
// participants"): someone whose direct connection to another person failed and didn't come back within a few seconds asks to move the
// whole call onto the relay, the same switch as a join that takes the call past phone to phone. Only when the relay is set up and answers,
// and only when every browser in the call can encrypt frames; otherwise the call stays phone to phone and keeps trying as before.
async function moveGroupCallToRelay(db: Firestore, uid: string, ref: DocumentReference, c: GroupCallDoc, body: Record<string, unknown>, now: Date, deps: GroupCallDeps): Promise<GroupRelayResult> {
  if (modeOf(c) === "relay") return { mode: "relay" };
  const here = present(c, now.getTime());
  if (!here.includes(uid)) throw new MessageError(409, "Join the call first.");
  const other = String(body.with ?? "");
  if (other && !here.includes(other)) throw new MessageError(409, "They've left the call.");
  if (!deps.relayOk()) throw new MessageError(503, "The relay isn't available.");
  if (!allEncrypt(c, here)) throw new MessageError(409, "Someone's browser in this call can't use the encrypted relay, so the call stays phone to phone.");
  try { await deps.relay().newSession(); }
  catch (e) {
    console.warn("[group-calls] relay unavailable for a dropping call:", e instanceof RelayError ? e.why : "could not reach Cloudflare");
    throw new MessageError(502, "The relay didn't answer.");
  }
  return db.runTransaction(async (t) => {
    const cur = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!cur || cur.status !== "live") throw new MessageError(410, GROUP_ENDED);
    if (modeOf(cur) === "relay") return { mode: "relay" as const };
    const now2 = present(cur, now.getTime());
    if (!now2.includes(uid)) throw new MessageError(409, "Join the call first.");
    if (!allEncrypt(cur, now2)) throw new MessageError(409, "Someone's browser in this call can't use the encrypted relay, so the call stays phone to phone.");
    t.update(ref, { mode: "relay", relayAt: now.toISOString(), relayed: {} });
    return { mode: "relay" as const };
  });
}

// A new media key, wrapped for each other person (lib/e2ee-keys.ts). The server can't open it: it checks that the sender is one of the
// people it's for, that the key id is the next one (so two people making a key at once can't both win), and that it covers exactly the
// people in the call with the public keys the call shows, then gives each their own copy (groupCalls/{id}/keys/{uid}, which only they
// can read). The key leader (lib/group-calls.ts keyLeader) makes it straight away; the others only after a wait, in case the leader's app
// has closed without leaving.
async function shareGroupKey(db: Firestore, uid: string, ref: DocumentReference, body: Record<string, unknown>, now: Date): Promise<GroupRelayResult> {
  const given = (Array.isArray(body.keys) ? body.keys : []).slice(0, GROUP_RELAY_MAX.audio + 1).map((k) => (k && typeof k === "object" ? k as Record<string, unknown> : {}));
  const keys = given.map((k) => ({ uid: String(k.uid ?? ""), pub: k.pub, wrapped: k.wrapped, iv: k.iv }));
  if (!keys.length || keys.some((k) => !k.uid || !isPublicKey(k.pub) || !isWrapped(k.wrapped) || !isWrapIv(k.iv))) throw new MessageError(400, "The key is missing.");
  const epoch = Number(body.epoch);
  return db.runTransaction(async (t) => {
    const c = (await t.get(ref)).data() as GroupCallDoc | undefined;
    if (!c || c.status !== "live" || modeOf(c) !== "relay") throw new MessageError(409, "The call isn't on the relay.");
    const t0 = now.getTime();
    if (!Number.isInteger(epoch) || epoch !== nextEpoch(c)) throw new MessageError(409, "The key changed meanwhile.");
    const members = keyMembers(c, t0);
    if (!members.includes(uid)) throw new MessageError(409, "Join the call first.");
    const others = members.filter((u) => u !== uid);
    if ([...new Set(keys.map((k) => k.uid))].sort().join("|") !== others.join("|") || keys.length !== others.length) throw new MessageError(409, "The people in the call changed.");
    if (keys.some((k) => c.e2ee?.[k.uid]?.pub !== k.pub)) throw new MessageError(409, "The people in the call changed.");
    const at = now.toISOString();
    t.update(ref, { e2eeKey: { epoch, by: uid, members: keyTags(c, t0), at } });
    for (const k of keys) t.set(ref.collection("keys").doc(k.uid), { epoch, by: uid, wrapped: k.wrapped as string, iv: k.iv as string, at } satisfies GroupKeyShare);
    return { ok: true as const, epoch, at };
  });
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
