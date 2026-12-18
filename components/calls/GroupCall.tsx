"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ModeButtons, useFullscreen, useVideoPip } from "@/components/video/ScreenModes";
import { addDoc, collection, doc, onSnapshot, query, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/moments-client";
import Avatar from "@/components/Avatar";
import { CameraIcon, CrossIcon, MicIcon, SoundSheet, SpeakerIcon } from "@/components/calls/CallViews";
import { duration, safetyCode, sdpFingerprint, type CallKind } from "@/lib/calls";
import { micConstraints } from "@/lib/call-audio";
import { applySink, useCallAudio } from "@/components/calls/useCallAudio";
import {
  GROUP_BEAT_MS, GROUP_CALL_MAX, GROUP_ENDED, GROUP_FULL_NOW, GROUP_REJOIN_FAILED, GROUP_REJOIN_TRIES, GROUP_RELAY_MAX, allEncrypt, keyMembers, keyTags,
  keyTurnMs, modeOf, needsRekey, nextEpoch, present, rejoinFailure, relayPullsFor, type GroupCallDoc, type GroupKeyShare, type GroupLink,
} from "@/lib/group-calls";
import { codeChanged, hasTurn, restartsPair } from "@/lib/ice-recovery";
import { candidateSink, watchRecovery } from "@/components/calls/ice-recovery-client";
import { newIdentity, newMediaKey, pairWrapKey, relaySafetyCode, shareAad, unwrapMediaKey, wrapMediaKey, type Identity } from "@/lib/e2ee-keys";
import { FrameCrypto, e2eeConfig, e2eeSupport, preferVp8, vp8Offer } from "@/components/calls/e2ee-client";

// Group calls in a group chat (lib/group-calls.ts): a small call connects everyone straight to everyone else (phone to phone); a bigger
// one runs through the Cloudflare relay, with one connection per phone (mode "relay"). When the server moves a call onto the relay, every
// phone here closes its direct connections and reconnects through it. Either way the call is end-to-end encrypted: phone to phone by
// WebRTC itself, on the relay by this phone encrypting every frame with a key only the people in the call have (lib/e2ee-keys.ts,
// components/calls/e2ee-client.ts). CallManager keeps the list of live calls in my groups (for ringing, and for the Join button in the
// chat) and opens this screen.

export type LiveGroupCall = GroupCallDoc & { id: string };
let live: LiveGroupCall[] = [];
const subs = new Set<() => void>();
export function setLiveGroupCalls(list: LiveGroupCall[]) { live = list; subs.forEach((f) => f()); }
const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useLiveGroupCalls = () => useSyncExternalStore(subscribe, () => live, () => live);

export const GROUP_CALL_EVENT = "na-group-call";
export type GroupStart = { cid: string; title: string; kind: CallKind; id?: string };
// Start a call in a group (or join its live one): from the chat header, a call line, or a ringing card.
export const openGroupCall = (s: GroupStart) => window.dispatchEvent(new CustomEvent<GroupStart>(GROUP_CALL_EVENT, { detail: s }));

type Ice = { urls: string | string[]; username?: string; credential?: string }[];
// reconnecting: the connection to this person dropped and is being restarted (lib/ice-recovery.ts); stopRecovery ends that watch.
type Peer = { pc: RTCPeerConnection; stream: MediaStream | null; code: string; linkId: string; reconnecting?: boolean; stopRecovery?: () => void };
// The server's answer to a relay step (lib/group-calls-server.ts groupRelayStep).
type RelayRes = { answer?: RTCSessionDescriptionInit; offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind: "audio" | "video" }[] };
// Whether this browser can encrypt frames on the relay (checked once).
const E2EE = typeof window === "undefined" ? null : e2eeSupport();

export function GroupCallScreen({ start, me, onDone }: { start: GroupStart; me: string; onDone: () => void }) {
  const kind = start.kind;
  const [id, setId] = useState(start.id ?? "");
  const [call, setCall] = useState<GroupCallDoc | null>(null);
  const [peers, setPeers] = useState<Record<string, { stream: MediaStream | null; code: string; reconnecting?: boolean }>>({});
  const [note, setNote] = useState("");
  const [muted, setMuted] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const [secs, setSecs] = useState(0);
  const [codeFor, setCodeFor] = useState("");
  const [onRelay, setOnRelay] = useState(false);
  const [moved, setMoved] = useState(false); // the call moved onto the relay while I was in it
  const [rejoiningUi, setRejoiningUi] = useState(false); // I dropped out (a bad network) and am being put back into the call
  const [canEncrypt] = useState(() => !!E2EE);
  const local = useRef<MediaStream | null>(null);
  const localVideo = useRef<HTMLVideoElement>(null);
  const leaveRef = useRef<() => void>(() => {});
  const connsRef = useRef<Map<string, Peer>>(new Map());
  const relayRef = useRef<RTCPeerConnection | null>(null);
  // Where the sound plays (earpiece on voice calls, speaker on video) and which microphone, for every person in the call: lib/call-audio.ts.
  const [micOn, setMicOn] = useState(false);
  const [soundOpen, setSoundOpen] = useState(false);
  const sound = useCallAudio({ kind, ready: micOn, stream: local, senders: () => [...[...connsRef.current.values()].map((p) => p.pc), ...(relayRef.current ? [relayRef.current] : [])].flatMap((pc) => pc.getSenders()), muted });

  useEffect(() => {
    let over = false, callId = start.id ?? "", myAt = "";
    let ice: Ice = [];
    const conns = new Map<string, Peer>();
    connsRef.current = conns;
    const unsubs: (() => void)[] = [];
    let beat: ReturnType<typeof setTimeout> | undefined, tick: ReturnType<typeof setInterval> | undefined, rejoinTimer: ReturnType<typeof setTimeout> | undefined;
    // On the relay: my one connection to Cloudflare, whether my microphone (and camera) went up, and what I receive (by the mid Cloudflare
    // gave each track). Every frame is encrypted here before it goes up and decrypted when it comes down (frames), with the media key the
    // people in the call agree on (lib/e2ee-keys.ts); the safety code with each person comes from our two public keys (relayCodes).
    let relayMode = false, rpc: RTCPeerConnection | null = null, fresh = true, pushed = false;
    const relayStreams = new Map<string, MediaStream>();
    const relayCodes = new Map<string, { pub: string; code: string }>();
    const midToUid = new Map<string, string>();
    const pulled = new Map<string, { uid: string; mids: string[] }>(); // "uid@when they went up" → the tracks I receive from them
    let ident: Identity | null = null, frames: FrameCrypto | null = null, latest: GroupCallDoc | null = null;
    const decrypting = new WeakSet<RTCRtpReceiver>();
    const show = () => setPeers({
      ...Object.fromEntries([...conns].map(([u, p]) => [u, { stream: p.stream, code: p.code, reconnecting: p.reconnecting }])),
      ...(relayMode ? Object.fromEntries([...new Set([...relayStreams.keys(), ...relayCodes.keys()])].map((u) => [u, { stream: relayStreams.get(u) ?? null, code: relayCodes.get(u)?.code ?? "" }])) : {}),
    });

    const drop = (uid: string) => { const p = conns.get(uid); if (!p) return; p.stopRecovery?.(); p.pc.close(); conns.delete(uid); show(); };
    const finish = (message = "") => {
      if (over) return;
      over = true;
      unsubs.forEach((u) => u()); clearTimeout(beat); clearInterval(tick); clearTimeout(rejoinTimer);
      conns.forEach((p) => { p.stopRecovery?.(); p.pc.close(); }); conns.clear();
      rpc?.close(); rpc = null; relayRef.current = null;
      frames?.close(); frames = null;
      local.current?.getTracks().forEach((t) => t.stop());
      setNote(message || "You left the call.");
      setTimeout(onDone, message ? 1800 : 300);
    };
    const leave = (message = "") => { if (callId && !over) api("/api/calls/group", { body: { action: "leave", id: callId } }).catch(() => {}); finish(message); };
    leaveRef.current = () => leave();

    // "Still here", now (lib/group-calls-server.ts beatGroupCall): the server's time of it, or "" when it didn't get through.
    const beatNow = () => api<{ live: boolean; at?: string; rejoin?: boolean }>("/api/calls/group", { body: { action: "beat", id: callId } })
      .then((r) => { if (r.rejoin) rejoin(); return r.live ? r.at ?? "" : ""; }).catch(() => "");

    // ── A dropping phone-to-phone call moves onto the relay (lib/ice-recovery.ts step 4) ──
    // When my connection to someone drops I check in at once (dropMark: the server's time of it), and again when it's still down a few
    // seconds later (stuck). If they've checked in after my mark, they're still in the call and it's the connection that failed, not their
    // app that closed: I ask the server to move the whole call onto the relay (end-to-end encrypted), only when every browser here can
    // encrypt frames. If it can't move (no relay), the connection keeps trying as before and, when nothing works, is dialled again.
    const dropMark = new Map<string, string>(), stuckOn = new Set<string>();
    let moveAsked = false;
    const tryMove = () => {
      const c = latest;
      if (moveAsked || relayMode || over || !ident || !c || !allEncrypt(c, present(c))) return;
      for (const u of stuckOn) {
        const mark = dropMark.get(u), seen = c.joined?.[u]?.seen;
        if (!conns.get(u)?.reconnecting || !mark || !seen || seen <= mark) continue;
        moveAsked = true;
        api("/api/calls/group", { body: { action: "relay", id: callId, op: "move", with: u } }).catch(() => {});
        return;
      }
    };
    // A connection that dropped for good (or never connected) is dialled again, by the smaller uid of the two, while both are in the call:
    // without this, two people whose link failed stayed in the call without hearing each other.
    const redials = new Map<string, number>();
    const redial = (uid: string) => {
      if (relayMode || over || !restartsPair(me, uid) || (redials.get(uid) ?? 0) >= 3) return;
      redials.set(uid, (redials.get(uid) ?? 0) + 1);
      setTimeout(() => {
        if (over || relayMode || conns.has(uid) || !latest || !present(latest).includes(uid)) return;
        void connect(uid, undefined, new Date().toISOString()).catch(() => drop(uid));
      }, 2000);
    };

    // One connection to one person. `offer` when I'm the newcomer (or dialling again: `at` is then now, so they take it); otherwise the
    // link (with their offer) is answered. Once connected, a drop is recovered (lib/ice-recovery.ts): of the two, the smaller uid restarts
    // ICE through the link, the other answers; the relay is forced only when direct restarts fail; a call that can move onto our relay
    // does so when the drop lasts (above); the connection goes only when nothing works (under 30 seconds), and is dialled again.
    const connect = async (uid: string, link?: { id: string; data: GroupLink }, at?: string) => {
      if (relayMode) return; // the call moved onto the relay: no more direct connections
      drop(uid);
      const pc = new RTCPeerConnection({ iceServers: ice });
      const peer: Peer = { pc, stream: null, code: "", linkId: link?.id ?? "" };
      conns.set(uid, peer);
      local.current!.getTracks().forEach((t) => pc.addTrack(t, local.current!));
      pc.ontrack = (e) => { peer.stream = e.streams[0]; show(); };
      const sink = candidateSink(pc);
      const addRemote = (c: RTCIceCandidateInit) => sink.add(c);
      const flush = () => sink.flush();
      // The safety code with this person. A restart keeps the same certificates, so it shouldn't change; if it does, it's shown again.
      const recode = () => {
        const a = sdpFingerprint(pc.localDescription?.sdp), b = sdpFingerprint(pc.remoteDescription?.sdp);
        if (a && b) safetyCode(a, b).then((c) => { if (codeChanged(peer.code, c)) setCodeFor(uid); peer.code = c; show(); }).catch(() => {});
      };
      let recovery: ReturnType<typeof watchRecovery> | null = null;
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          recode();
          if (!recovery && peer.linkId) {
            const linkRef = doc(db, "groupCalls", callId, "links", peer.linkId);
            recovery = watchRecovery({
              pc, me, drives: restartsPair(me, uid), canRelay: () => hasTurn(ice),
              freshIce: async () => { const r = await api<{ iceServers: Ice }>("/api/calls"); ice = r.iceServers; return r.iceServers; },
              sendOffer: (r) => updateDoc(linkRef, { restart: r }),
              sendAnswer: (a) => updateDoc(linkRef, { restartAnswer: a }),
              flush, onRecovered: recode,
              onReconnecting: (on) => {
                peer.reconnecting = on; show();
                if (on) void beatNow().then((t) => { if (t) dropMark.set(uid, t); });
                else { dropMark.delete(uid); stuckOn.delete(uid); }
              },
              onStuck: () => { stuckOn.add(uid); void beatNow().then(tryMove); },
              onGiveUp: () => { drop(uid); redial(uid); },
            });
            peer.stopRecovery = () => recovery?.stop();
          }
          redials.delete(uid);
        } else if (pc.connectionState === "failed" && !recovery) { drop(uid); redial(uid); } // never connected: dialled again
      };
      // Both sides follow the link: the answer (for the newcomer), then any restart and its answer.
      const onLink = async (l: GroupLink | undefined) => {
        if (!l) return;
        if (!link && l.answer && !pc.remoteDescription) { await pc.setRemoteDescription(l.answer as RTCSessionDescriptionInit).catch(() => drop(uid)); await flush(); return; }
        await recovery?.onSignal(l.restart, l.restartAnswer);
      };
      const linkCol = collection(db, "groupCalls", callId, "links");
      if (!link) {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const ref = await addDoc(linkCol, { from: me, to: uid, at: at ?? myAt, offer: { type: offer.type, sdp: offer.sdp ?? "" } });
        peer.linkId = ref.id;
        pc.onicecandidate = (e) => { if (e.candidate) addDoc(collection(db, "groupCalls", callId, "links", ref.id, "fromCandidates"), e.candidate.toJSON()).catch(() => {}); };
        unsubs.push(onSnapshot(collection(db, "groupCalls", callId, "links", ref.id, "toCandidates"), (s) => s.docChanges().forEach((ch) => { if (ch.type === "added") void addRemote(ch.doc.data() as RTCIceCandidateInit); })));
        unsubs.push(onSnapshot(doc(db, "groupCalls", callId, "links", ref.id), (s) => { void onLink(s.data() as GroupLink | undefined); }, () => {}));
      } else {
        pc.onicecandidate = (e) => { if (e.candidate) addDoc(collection(db, "groupCalls", callId, "links", link.id, "toCandidates"), e.candidate.toJSON()).catch(() => {}); };
        unsubs.push(onSnapshot(collection(db, "groupCalls", callId, "links", link.id, "fromCandidates"), (s) => s.docChanges().forEach((ch) => { if (ch.type === "added") void addRemote(ch.doc.data() as RTCIceCandidateInit); })));
        await pc.setRemoteDescription(link.data.offer as RTCSessionDescriptionInit);
        await flush();
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await updateDoc(doc(db, "groupCalls", callId, "links", link.id), { answer: { type: answer.type, sdp: answer.sdp ?? "" } });
        unsubs.push(onSnapshot(doc(db, "groupCalls", callId, "links", link.id), (s) => { void onLink(s.data() as GroupLink | undefined); }, () => {}));
      }
    };

    // ── The relay ──
    // Steps with Cloudflare one at a time (each SDP exchange must finish before the next), through our server, as in audio rooms.
    let queue: Promise<unknown> = Promise.resolve();
    const serial = <T,>(fn: () => Promise<T>): Promise<T> => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
    const relay = async (body: Record<string, unknown>): Promise<RelayRes> => {
      const media = body.op === "push" || body.op === "pull";
      const r = await api<RelayRes>("/api/calls/group", { body: { action: "relay", id: callId, ...body, ...(fresh && media ? { fresh: true } : {}) } });
      if (media) fresh = false; // the server opened my session: later steps use it
      return r;
    };
    const relayPc = () => {
      if (rpc) return rpc;
      const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: "max-bundle", ...(E2EE ? e2eeConfig(E2EE) : {}) });
      pc.ontrack = (e) => {
        // Decrypted from the first frame (each receiver once: Cloudflare may reuse a connection slot for someone new).
        if (frames && !decrypting.has(e.receiver)) { decrypting.add(e.receiver); try { frames.decrypt(e.receiver, e.track.kind === "video" ? "video" : "audio"); } catch { /* set already */ } }
        const uid = e.transceiver?.mid ? midToUid.get(e.transceiver.mid) : undefined;
        if (!uid) return;
        // One stream per person (their sound, and their camera on a video call), made anew so their tile picks up the new track.
        const old = relayStreams.get(uid);
        relayStreams.set(uid, new MediaStream([...(old?.getTracks() ?? []).filter((t) => t.kind !== e.track.kind), e.track]));
        show();
      };
      pc.onconnectionstatechange = () => { if (pc === rpc && pc.connectionState === "failed" && !over) setNote("Lost the connection to the call's relay. Leave and join again."); };
      rpc = pc; relayRef.current = pc;
      return pc;
    };
    // My microphone (and camera, on a video call) go up once.
    const startPush = () => serial(async () => {
      const mic = local.current?.getAudioTracks()[0];
      if (pushed || over || !mic) return;
      if (!frames) throw new Error("This browser can't encrypt calls on our relay. Update your browser or app to join.");
      const pc = relayPc();
      const ta = pc.addTransceiver(mic, { direction: "sendonly" });
      frames.encrypt(ta.sender, "audio"); // before the offer: no frame leaves unencrypted (none leaves at all until a key comes)
      const cam = kind === "video" ? local.current?.getVideoTracks()[0] : undefined;
      const tv = cam ? pc.addTransceiver(cam, { direction: "sendonly" }) : null;
      const vp8 = tv ? preferVp8(tv) : true;
      if (tv) frames.encrypt(tv.sender, "video");
      const made = await pc.createOffer();
      const offer = vp8 ? made : vp8Offer(made);
      await pc.setLocalDescription(offer);
      const r = await relay({ op: "push", offer: { type: offer.type, sdp: offer.sdp ?? "" }, audioMid: ta.mid, ...(tv ? { videoMid: tv.mid } : {}) });
      if (r.answer) await pc.setRemoteDescription(r.answer);
      pushed = true;
    });
    // Cloudflare's offer after a pull: answered on the same connection.
    const takeOffer = async (res: RelayRes) => {
      if (!res.offer) return;
      const pc = relayPc();
      await pc.setRemoteDescription(res.offer);
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      if (res.renegotiate) await relay({ op: "answer", answer: { type: a.type, sdp: a.sdp ?? "" } });
    };
    // Receive everyone else in the call who is sending (lib/group-calls.ts relayPullsFor); let go of anyone who left.
    const relaySync = (c: GroupCallDoc) => serial(async () => {
      if (over || !relayMode) return;
      const want = relayPullsFor(c, me);
      const keys = new Set(want.map((w) => w.key));
      const gone = [...pulled].filter(([k]) => !keys.has(k));
      for (const [k, v] of gone) { pulled.delete(k); v.mids.forEach((m) => midToUid.delete(m)); relayStreams.delete(v.uid); }
      if (gone.length) { show(); await relay({ op: "close", mids: gone.flatMap(([, v]) => v.mids) }).catch(() => {}); }
      const add = want.filter((w) => !pulled.has(w.key));
      if (!add.length) return;
      const res = await relay({ op: "pull", uids: add.map((a) => a.uid) }).catch(() => null); // someone just left: tried again on the next change
      if (!res?.tracks?.length) return;
      for (const w of add) {
        const mids = res.tracks.filter((t) => t.uid === w.uid).map((t) => t.mid);
        if (!mids.length) continue;
        pulled.set(w.key, { uid: w.uid, mids }); mids.forEach((m) => midToUid.set(m, w.uid));
      }
      await takeOffer(res);
    }).catch(() => {});
    // ── The media key on the relay (lib/e2ee-keys.ts) ──
    // When the people in the call change, the first of them (by uid) makes a new key and sends it, wrapped for each other person, through
    // the server; the others wait their turn in case the first one's app has closed (lib/group-calls.ts keyTurnMs). I take the key sent to
    // me (groupCalls/{id}/keys/{me}) with the sender's public key as the call shows it, the same one our safety code comes from.
    const wrapKeys = new Map<string, Promise<CryptoKey>>();
    const wrapKeyFor = (pub: string) => {
      let k = wrapKeys.get(pub);
      if (!k) { k = pairWrapKey(ident!.privateKey, pub, callId); wrapKeys.set(pub, k); k.catch(() => wrapKeys.delete(pub)); }
      return k;
    };
    // lastKeyAt: when the key I send with was made (the server's clock), so a key that arrives late never replaces a newer one.
    let sharing = false, rekeyDueSince = 0, myShare: (GroupKeyShare & { seen?: boolean }) | null = null, lastKeyAt = "", sharedFor = "";
    const keyer = async () => {
      const c = latest;
      if (!relayMode || over || !c || !ident || !frames || sharing) return;
      const now = Date.now();
      if (!needsRekey(c, now)) { rekeyDueSince = 0; return; }
      const tags = keyTags(c, now).join("|");
      if (tags === sharedFor) return; // mine is on its way to the call doc
      if (!rekeyDueSince) rekeyDueSince = now;
      const turn = keyTurnMs(c, me, now);
      if (turn === null || now - rekeyDueSince < turn) return;
      sharing = true;
      try {
        const epoch = nextEpoch(c), raw = newMediaKey();
        const keys = await Promise.all(keyMembers(c, now).filter((u) => u !== me).map(async (u) => {
          const pub = c.e2ee![u].pub;
          return { uid: u, pub, ...(await wrapMediaKey(await wrapKeyFor(pub), raw, shareAad(callId, epoch, me, u))) };
        }));
        const r = await relay({ op: "share", epoch, keys }) as RelayRes & { at?: string };
        const at = r.at ?? "";
        frames?.setKey(epoch, raw, at >= lastKeyAt);
        if (at >= lastKeyAt) lastKeyAt = at;
        sharedFor = tags;
      } catch { /* someone else's key won, or the people changed: tried again on the next change */ }
      finally { sharing = false; }
    };
    const openShare = async () => {
      const s = myShare, c = latest;
      if (!s || s.seen || !c || !ident || !frames || s.by === me) return;
      const pub = c.e2ee?.[s.by]?.pub;
      if (!pub) return; // the call doc hasn't caught up yet: tried again on its next change
      try {
        const raw = await unwrapMediaKey(await wrapKeyFor(pub), s.wrapped, s.iv, shareAad(callId, s.epoch, s.by, me));
        s.seen = true;
        frames?.setKey(s.epoch, raw, s.at >= lastKeyAt);
        if (s.at >= lastKeyAt) lastKeyAt = s.at;
      } catch { /* not for my key (I rejoined), or the sender's key changed: wait for the next one */ }
    };
    // The safety code with each person on the relay, from our two public keys.
    const recodeRelay = (c: GroupCallDoc) => {
      if (!ident) return;
      for (const [u, p] of Object.entries(c.e2ee ?? {})) {
        if (u === me || relayCodes.get(u)?.pub === p.pub) continue;
        relaySafetyCode(ident.pub, p.pub).then((code) => {
          const had = relayCodes.get(u)?.code ?? "";
          relayCodes.set(u, { pub: p.pub, code });
          if (codeChanged(had, code)) setCodeFor(u);
          show();
        }).catch(() => {});
      }
    };

    // Onto the relay (when I join a call that's on it, or when the server moves the call there): direct connections close, my microphone
    // (and camera) go up encrypted, and I receive the others. If my tracks can't go up, I leave rather than sit in a call nobody hears.
    const goRelay = (switched: boolean) => {
      if (relayMode) return;
      relayMode = true; setOnRelay(true); if (switched) setMoved(true);
      [...conns.keys()].forEach(drop);
      if (E2EE && ident) {
        frames = new FrameCrypto(E2EE);
        unsubs.push(onSnapshot(doc(db, "groupCalls", callId, "keys", me), (s) => {
          const k = s.data() as GroupKeyShare | undefined;
          if (k && (!myShare || k.at !== myShare.at || k.epoch !== myShare.epoch)) { myShare = k; void openShare(); }
        }, () => {}));
        const keyTimer = setInterval(() => { void keyer(); }, 1000);
        unsubs.push(() => clearInterval(keyTimer));
      }
      startPush().catch((e) => leave(e instanceof Error && e.message ? e.message : "Couldn't connect to the call's relay."));
    };

    // ── Dropping out and getting back in (lib/group-calls.ts stayState) ──
    // When my check-ins didn't reach the server for a minute (a bad network), I was dropped from the call as someone joined. The call goes
    // on, and my phone is still on this screen, so I join again (through every check a join has: room, and the relay's encryption) as
    // soon as the call doc or a check-in shows it, without the person doing anything. One attempt at a time; a network that is still
    // down is tried again until it comes back, anything else the server turns down a few times (GROUP_REJOIN_TRIES) and I give up.
    // The call's timer keeps running throughout.
    let rejoining = false, rejoinFails = 0;
    const rejoin = () => {
      if (over || rejoining || !callId) return;
      rejoining = true; setRejoiningUi(true);
      clearTimeout(rejoinTimer);
      api<{ others: string[]; iceServers: Ice }>("/api/calls/group", { body: { action: "join", id: callId, ...(ident ? { pub: ident.pub } : {}) } })
        .then((r) => {
          ice = r.iceServers;
          // Back in: the call doc now shows me with a new join time (cameBack). If it somehow doesn't come, I may try again.
          rejoinTimer = setTimeout(() => { rejoining = false; }, 15_000);
        })
        .catch((e) => {
          if (over) return;
          const why = rejoinFailure(e instanceof Error ? e.message : "");
          if (why === "ended") { finish(GROUP_ENDED); return; }
          if (why === "full") { finish(GROUP_FULL_NOW); return; }
          if (why === "blocked") { finish((e as Error).message); return; }
          // A request that never reached the server (fetch throws a TypeError) isn't counted: the network is still coming back.
          if (!(e instanceof TypeError) && ++rejoinFails >= GROUP_REJOIN_TRIES) { finish(GROUP_REJOIN_FAILED); return; }
          rejoining = false;
          rejoinTimer = setTimeout(rejoin, 4_000);
        });
    };
    // The call doc shows me back in with a new join time: like someone joining late. Phone to phone, my old connections go and I offer to
    // everyone in the call (whoever joins later offers, and the others take offers made after they joined); on the relay, my connection to
    // it starts afresh: my microphone (and camera) go up again, the others receive me again, and the key leader makes a new media key that
    // includes me (my public key has a new time: lib/group-calls.ts needsRekey).
    const cameBack = (c: GroupCallDoc) => {
      myAt = c.joined[me].at;
      rejoining = false; rejoinFails = 0; clearTimeout(rejoinTimer); setRejoiningUi(false);
      setNote(""); // e.g. "Lost the connection to the call's relay": it's being made again
      if (modeOf(c) === "relay") {
        if (!relayMode) return; // the call moved onto the relay while I was out: the snapshot's goRelay takes me there
        [...pulled.values()].forEach((v) => { v.mids.forEach((m) => midToUid.delete(m)); relayStreams.delete(v.uid); });
        pulled.clear(); midToUid.clear(); relayStreams.clear();
        const old = rpc; rpc = null; relayRef.current = null; old?.close();
        pushed = false; fresh = true; sharedFor = ""; rekeyDueSince = 0;
        show();
        startPush().catch((e) => leave(e instanceof Error && e.message ? e.message : "Couldn't connect to the call's relay."));
        return;
      }
      [...conns.keys()].forEach(drop);
      redials.clear(); dropMark.clear(); stuckOn.clear(); moveAsked = false;
      present(c).filter((u) => u !== me).forEach((u) => { void connect(u).catch(() => drop(u)); });
    };

    (async () => {
      // My key pair for this call (end-to-end encryption on the relay): made before joining, so the server has my public key from the start.
      if (E2EE) ident = await newIdentity().catch(() => null);
      try {
        local.current = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(), video: kind === "video" ? { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 15 } } : false });
        if (localVideo.current && kind === "video") localVideo.current.srcObject = local.current;
        if (!over) setMicOn(true);
      } catch { finish(kind === "video" ? "Allow the camera and microphone to join video calls." : "Allow the microphone to join calls."); return; }
      if (over) return;
      try {
        let others: string[] = [];
        if (!callId) {
          const r = await api<{ id: string; joined: boolean; iceServers: Ice }>("/api/calls/group", { body: { action: "start", cid: start.cid, kind, ...(ident ? { pub: ident.pub } : {}) } });
          callId = r.id; ice = r.iceServers;
        } else {
          const r = await api<{ others: string[]; iceServers: Ice }>("/api/calls/group", { body: { action: "join", id: callId, ...(ident ? { pub: ident.pub } : {}) } });
          others = r.others; ice = r.iceServers;
        }
        if (over) { leave(); return; }
        setId(callId);
        let first = true;
        unsubs.push(onSnapshot(doc(db, "groupCalls", callId), (s) => {
          const c = s.data() as GroupCallDoc | undefined;
          if (!c || c.status !== "live") { finish(GROUP_ENDED); return; }
          setCall(c);
          latest = c;
          // Not in the call: I was dropped for not checking in (a bad network) and am put back in (the server decides whether the call
          // goes on and has room, by its own clock), or I left myself (on another device).
          if (!c.joined?.[me]) { if (!first) { if (c.dropped?.[me]) rejoin(); else finish("You left the call."); } return; }
          if (!first && c.joined[me].at !== myAt) cameBack(c);
          if (modeOf(c) === "relay") {
            goRelay(!first);
            if (first) { first = false; myAt = c.joined[me].at; const t0 = Date.now(); tick = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000); }
            recodeRelay(c);
            void openShare(); void keyer();
            void relaySync(c);
            return;
          }
          if (first) {
            first = false; myAt = c.joined[me].at;
            // Joining a call that was already going (a start that found one is also a join): I offer to everyone already in it.
            const here = present(c).filter((u) => u !== me);
            if (!others.length) others = here;
            others.forEach((u) => { void connect(u).catch(() => drop(u)); });
            const t0 = Date.now(); tick = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000);
            // People who join after me offer to me.
            unsubs.push(onSnapshot(query(collection(db, "groupCalls", callId, "links"), where("to", "==", me)), (snap) => snap.docChanges().forEach((ch) => {
              const l = ch.doc.data() as GroupLink;
              if (ch.type === "added" && !relayMode && l.offer && !l.answer && l.at > myAt) void connect(l.from, { id: ch.doc.id, data: l }).catch(() => drop(l.from));
            }), () => {}));
          }
          // Someone left (or was dropped for not checking in): their connection goes. Someone only quiet for a while (no check-in for a
          // minute: a bad network) keeps theirs, which recovers on its own (or is dialled again) when their network comes back; if their app
          // closed, it fails and goes by itself.
          [...conns.keys()].forEach((u) => { if (!c.joined?.[u]) drop(u); });
          tryMove();
        }, () => finish(GROUP_ENDED)));
        // Checking in every 20 seconds; one that doesn't get through (a weak network) is tried again after 5, so a bad patch doesn't make
        // the others think I've left (60 seconds without one).
        const beatLoop = (ms: number) => {
          beat = setTimeout(() => {
            api<{ live: boolean; rejoin?: boolean }>("/api/calls/group", { body: { action: "beat", id: callId } })
              .then((r) => {
                // Not live: the call is over, or I'm out of it without having been dropped (I left on another device).
                if (!r.live) { const c = latest; finish(c?.status === "live" && !c.joined?.[me] && !c.dropped?.[me] ? "You left the call." : GROUP_ENDED); return; }
                if (r.rejoin) rejoin(); // dropped for not checking in, while the call goes on: back in
                beatLoop(GROUP_BEAT_MS);
              })
              .catch(() => { if (!over) beatLoop(5_000); });
          }, ms);
        };
        beatLoop(GROUP_BEAT_MS);
      } catch (e) {
        finish(e instanceof Error ? e.message : "Couldn't join the call.");
      }
    })();
    return () => { if (!over) leave(); };
    // One call per screen: everything is set up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMute = useCallback(() => { const m = !muted; local.current?.getAudioTracks().forEach((t) => { t.enabled = !m; }); setMuted(m); }, [muted]);
  const toggleCam = useCallback(() => { const c = !camOff; local.current?.getVideoTracks().forEach((t) => { t.enabled = !c; }); setCamOff(c); }, [camOff]);
  const people = call ? present(call).filter((u) => u !== me) : [];
  const count = people.length + 1;
  const status = note || (!id || !call ? "Connecting…" : rejoiningUi ? "Reconnecting…" : people.length ? `${duration(secs)} · ${count} people` : "Waiting for others to join…");
  const tiles = kind === "video" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-3";
  // Picture-in-picture (Adams, 18 Dec 2026) shows the first person in the call whose camera is on; full screen is the whole call.
  const box = useRef<HTMLDivElement>(null);
  const theirVideo = () => Array.from(box.current?.querySelectorAll("video") ?? []).find((v) => v !== localVideo.current && v.srcObject instanceof MediaStream && v.srcObject.getVideoTracks().some((t) => t.readyState === "live")) ?? null;
  const pip = useVideoPip(theirVideo, kind === "video" && people.length > 0);
  const full = useFullscreen(box);

  return (
    <div ref={box} className="fixed inset-0 z-[130] flex flex-col overflow-hidden bg-ink text-white" role="dialog" aria-modal="true" aria-label={`Group ${kind === "video" ? "video" : "voice"} call in ${start.title}`}
      style={{ backgroundImage: "radial-gradient(ellipse 70% 55% at 50% 55%, rgba(78,1,25,0.8) 0%, rgba(78,1,25,0.3) 45%, rgba(26,18,16,0) 78%)" }}>
      <div className="px-6 pt-[calc(env(safe-area-inset-top)_+_1.25rem)] text-center">
        <p className="font-display text-2xl leading-tight lg:text-3xl">{start.title}</p>
        <p className="mt-1 font-mono text-sm text-white/60" aria-live="polite">{status}</p>
        <p className="mt-1 font-ui text-xs text-white/45">{onRelay
          ? `Free group call · through our relay · up to ${GROUP_RELAY_MAX[kind]} people · end-to-end encrypted`
          : "Free group call · phone to phone · end-to-end encrypted"}</p>
        {moved && !note && <p className="mt-1 font-ui text-xs text-white/60">The call moved onto our relay and is still end-to-end encrypted. Tap someone&apos;s picture to compare your safety code.</p>}
        {!canEncrypt && !onRelay && !note && <p className="mt-1 font-ui text-xs text-white/60">This browser can&apos;t encrypt calls on our relay, so this call stays phone to phone (up to {GROUP_CALL_MAX[kind]} people). Update your browser or app for bigger calls.</p>}
      </div>
      <div className={`grid flex-1 content-center gap-3 overflow-y-auto p-4 ${tiles}`}>
        <Tile name="You" kind={kind} stream={null} videoRef={localVideo} mirror muted={muted} avatar={call?.joined?.[me]?.avatar ?? ""} />
        {people.map((u) => (
          <Tile key={u} name={call?.joined?.[u]?.name ?? "Someone"} avatar={call?.joined?.[u]?.avatar ?? ""} kind={kind} stream={peers[u]?.stream ?? null}
            sinkId={sound.sinkId} code={peers[u]?.code ?? ""} showCode={codeFor === u} onTap={() => setCodeFor((v) => (v === u ? "" : u))} reconnecting={!!peers[u]?.reconnecting} />
        ))}
      </div>
      <ModeButtons pip={pip} full={kind === "video" ? full : undefined} className="absolute left-4 top-[calc(env(safe-area-inset-top)_+_1.25rem)] z-30" />
      {soundOpen && sound.available && <SoundSheet sound={sound} onClose={() => setSoundOpen(false)} />}
      <div className="flex items-center justify-center gap-5 px-4 pb-[calc(env(safe-area-inset-bottom)_+_1.75rem)] pt-2">
        <Round label={muted ? "Unmute" : "Mute"} pressed={muted} onClick={toggleMute}><MicIcon off={muted} /></Round>
        {sound.available && <Round label="Choose where the sound plays and which microphone" pressed={soundOpen} onClick={() => setSoundOpen((v) => !v)}><SpeakerIcon /></Round>}
        {kind === "video" && <Round label={camOff ? "Turn camera on" : "Turn camera off"} pressed={camOff} onClick={toggleCam}><CameraIcon off={camOff} /></Round>}
        <button type="button" onClick={() => leaveRef.current()} aria-label="Leave the call" title="Leave the call" className="flex h-16 w-16 items-center justify-center rounded-full bg-[#E5383B] hover:bg-[#D12F32]"><CrossIcon className="h-7 w-7" /></button>
      </div>
    </div>
  );
}

function Round({ label, pressed, onClick, children }: { label: string; pressed: boolean; onClick: () => void; children: React.ReactNode }) {
  return <button type="button" onClick={onClick} aria-label={label} title={label} aria-pressed={pressed} className={`flex h-14 w-14 items-center justify-center rounded-full text-xl ${pressed ? "bg-white text-ink" : "bg-white/[0.12] hover:bg-white/20"}`}>{children}</button>;
}

// One person in the call: their video (or picture, on a voice call), their name, and the safety code with them on a tap.
// Their sound always plays through an <audio> element (their video, if any, is muted), so the chosen speaker applies to everyone.
function Tile({ name, avatar, kind, stream, videoRef, mirror, muted, sinkId = "", code, showCode, onTap, reconnecting }: {
  name: string; avatar: string; kind: CallKind; stream: MediaStream | null; videoRef?: React.RefObject<HTMLVideoElement>; mirror?: boolean; muted?: boolean;
  sinkId?: string; code?: string; showCode?: boolean; onTap?: () => void; reconnecting?: boolean;
}) {
  const media = useRef<HTMLVideoElement>(null);
  const sound = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    [media.current, sound.current].forEach((el) => { if (el && stream && el.srcObject !== stream) el.srcObject = stream; });
  }, [stream]);
  useEffect(() => { applySink(sound.current, sinkId); }, [sinkId, stream]);
  const video = kind === "video";
  return (
    <button type="button" onClick={onTap} disabled={!onTap} className={`relative overflow-hidden rounded-2xl bg-white/10 text-left ${video ? "aspect-video" : "flex aspect-square flex-col items-center justify-center p-3"}`}>
      {video
        ? <video ref={videoRef ?? media} autoPlay playsInline muted className="h-full w-full object-cover" style={mirror ? { transform: "scaleX(-1)" } : undefined} />
        : <Avatar src={avatar} alt="" size={72} className="!h-16 !w-16" />}
      {!videoRef && <audio ref={sound} autoPlay className="hidden" />}
      <span className={`${video ? "absolute bottom-2 left-2 rounded-full bg-black/50 px-2 py-0.5" : "mt-2"} font-ui text-xs`}>{name}{muted ? " · muted" : ""}{reconnecting ? " · reconnecting…" : !videoRef && !stream ? " · connecting…" : ""}</span>
      {code && !showCode && <span className="absolute right-2 top-2 rounded-full bg-black/40 px-2 py-0.5 font-ui text-[10px] text-white/70">🔒 code</span>}
      {code && showCode && (
        <span className="absolute inset-x-2 top-2 rounded-xl bg-black/70 px-3 py-2 font-ui text-[11px] text-white/80">
          <span className="block font-mono text-base text-white">{code}</span>{name.split(" ")[0]} sees this code for you. If it matches, nobody else can listen in.
        </span>
      )}
    </button>
  );
}
