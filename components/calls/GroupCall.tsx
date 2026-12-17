"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { addDoc, collection, doc, onSnapshot, query, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { api } from "@/lib/moments-client";
import Avatar from "@/components/Avatar";
import { CameraIcon, CrossIcon, MicIcon, SoundSheet, SpeakerIcon } from "@/components/calls/CallViews";
import { duration, safetyCode, sdpFingerprint, type CallKind } from "@/lib/calls";
import { micConstraints } from "@/lib/call-audio";
import { applySink, useCallAudio } from "@/components/calls/useCallAudio";
import { GROUP_BEAT_MS, GROUP_RELAY_MAX, modeOf, present, relayPullsFor, type GroupCallDoc, type GroupLink } from "@/lib/group-calls";
import { codeChanged, hasTurn, restartsPair } from "@/lib/ice-recovery";
import { candidateSink, watchRecovery } from "@/components/calls/ice-recovery-client";

// Group calls in a group chat (lib/group-calls.ts): a small call connects everyone straight to everyone else (phone to phone); a bigger
// one runs through the Cloudflare relay, with one connection per phone (mode "relay"). When the server moves a call onto the relay, every
// phone here closes its direct connections and reconnects through it. CallManager keeps the list of live calls in my groups (for ringing,
// and for the Join button in the chat) and opens this screen.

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
    let beat: ReturnType<typeof setInterval> | undefined, tick: ReturnType<typeof setInterval> | undefined;
    // On the relay: my one connection to Cloudflare, whether my microphone (and camera) went up, and what I receive (by the mid Cloudflare
    // gave each track). There's no safety code on the relay: the call is encrypted on the way, but the relay is in the middle.
    let relayMode = false, rpc: RTCPeerConnection | null = null, fresh = true, pushed = false;
    const relayStreams = new Map<string, MediaStream>();
    const midToUid = new Map<string, string>();
    const pulled = new Map<string, { uid: string; mids: string[] }>(); // "uid@when they went up" → the tracks I receive from them
    const show = () => setPeers({
      ...Object.fromEntries([...conns].map(([u, p]) => [u, { stream: p.stream, code: p.code, reconnecting: p.reconnecting }])),
      ...Object.fromEntries([...relayStreams].map(([u, st]) => [u, { stream: st, code: "" }])),
    });

    const drop = (uid: string) => { const p = conns.get(uid); if (!p) return; p.stopRecovery?.(); p.pc.close(); conns.delete(uid); show(); };
    const finish = (message = "") => {
      if (over) return;
      over = true;
      unsubs.forEach((u) => u()); clearInterval(beat); clearInterval(tick);
      conns.forEach((p) => { p.stopRecovery?.(); p.pc.close(); }); conns.clear();
      rpc?.close(); rpc = null; relayRef.current = null;
      local.current?.getTracks().forEach((t) => t.stop());
      setNote(message || "You left the call.");
      setTimeout(onDone, message ? 1800 : 300);
    };
    const leave = (message = "") => { if (callId && !over) api("/api/calls/group", { body: { action: "leave", id: callId } }).catch(() => {}); finish(message); };
    leaveRef.current = () => leave();

    // One connection to one person. `offer` when I'm the newcomer; otherwise the link (with their offer) is answered. Once connected, a
    // drop is recovered (lib/ice-recovery.ts): of the two, the smaller uid restarts ICE through the link, the other answers; the relay is
    // forced only when direct restarts fail; the connection goes only when nothing works (under 30 seconds).
    const connect = async (uid: string, link?: { id: string; data: GroupLink }) => {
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
              flush, onReconnecting: (on) => { peer.reconnecting = on; show(); }, onRecovered: recode,
              onGiveUp: () => drop(uid),
            });
            peer.stopRecovery = () => recovery?.stop();
          }
        } else if (pc.connectionState === "failed" && !recovery) drop(uid); // never connected: nothing to recover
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
        const ref = await addDoc(linkCol, { from: me, to: uid, at: myAt, offer: { type: offer.type, sdp: offer.sdp ?? "" } });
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
      const r = await api<RelayRes>("/api/calls/group", { body: { action: "relay", id: callId, ...body, ...(fresh ? { fresh: true } : {}) } });
      fresh = false; // the server opened my session: later steps use it
      return r;
    };
    const relayPc = () => {
      if (rpc) return rpc;
      const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: "max-bundle" });
      pc.ontrack = (e) => {
        const uid = e.transceiver?.mid ? midToUid.get(e.transceiver.mid) : undefined;
        if (!uid) return;
        // One stream per person (their sound, and their camera on a video call), made anew so their tile picks up the new track.
        const old = relayStreams.get(uid);
        relayStreams.set(uid, new MediaStream([...(old?.getTracks() ?? []).filter((t) => t.kind !== e.track.kind), e.track]));
        show();
      };
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && !over) setNote("Lost the connection to the call's relay. Leave and join again."); };
      rpc = pc; relayRef.current = pc;
      return pc;
    };
    // My microphone (and camera, on a video call) go up once.
    const startPush = () => serial(async () => {
      const mic = local.current?.getAudioTracks()[0];
      if (pushed || over || !mic) return;
      const pc = relayPc();
      const ta = pc.addTransceiver(mic, { direction: "sendonly" });
      const cam = kind === "video" ? local.current?.getVideoTracks()[0] : undefined;
      const tv = cam ? pc.addTransceiver(cam, { direction: "sendonly" }) : null;
      const offer = await pc.createOffer();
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
    // Onto the relay (when I join a call that's on it, or when the server moves the call there): direct connections close, my microphone
    // (and camera) go up, and I receive the others. If my tracks can't go up, I leave rather than sit in a call nobody hears.
    const goRelay = (switched: boolean) => {
      if (relayMode) return;
      relayMode = true; setOnRelay(true); if (switched) setMoved(true);
      [...conns.keys()].forEach(drop);
      startPush().catch((e) => leave(e instanceof Error && e.message ? e.message : "Couldn't connect to the call's relay."));
    };

    (async () => {
      try {
        local.current = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(), video: kind === "video" ? { facingMode: "user", width: { ideal: 480 }, height: { ideal: 360 }, frameRate: { ideal: 15 } } : false });
        if (localVideo.current && kind === "video") localVideo.current.srcObject = local.current;
        if (!over) setMicOn(true);
      } catch { finish(kind === "video" ? "Allow the camera and microphone to join video calls." : "Allow the microphone to join calls."); return; }
      if (over) return;
      try {
        let others: string[] = [];
        if (!callId) {
          const r = await api<{ id: string; joined: boolean; iceServers: Ice }>("/api/calls/group", { body: { action: "start", cid: start.cid, kind } });
          callId = r.id; ice = r.iceServers;
        } else {
          const r = await api<{ others: string[]; iceServers: Ice }>("/api/calls/group", { body: { action: "join", id: callId } });
          others = r.others; ice = r.iceServers;
        }
        if (over) { leave(); return; }
        setId(callId);
        let first = true;
        unsubs.push(onSnapshot(doc(db, "groupCalls", callId), (s) => {
          const c = s.data() as GroupCallDoc | undefined;
          if (!c || c.status !== "live") { finish("The call has ended."); return; }
          setCall(c);
          if (!c.joined?.[me]) { if (!first) finish("You left the call."); return; }
          if (modeOf(c) === "relay") {
            goRelay(!first);
            if (first) { first = false; myAt = c.joined[me].at; const t0 = Date.now(); tick = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000); }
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
          // Someone left (or their app closed): their connection goes.
          const now = present(c);
          [...conns.keys()].forEach((u) => { if (!now.includes(u)) drop(u); });
        }, () => finish("The call has ended.")));
        beat = setInterval(() => { api<{ live: boolean }>("/api/calls/group", { body: { action: "beat", id: callId } }).then((r) => { if (!r.live) finish("The call has ended."); }).catch(() => {}); }, GROUP_BEAT_MS);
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
  const status = note || (!id || !call ? "Connecting…" : people.length ? `${duration(secs)} · ${count} people` : "Waiting for others to join…");
  const tiles = kind === "video" ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-2 sm:grid-cols-3";

  return (
    <div className="fixed inset-0 z-[130] flex flex-col overflow-hidden bg-ink text-white" role="dialog" aria-modal="true" aria-label={`Group ${kind === "video" ? "video" : "voice"} call in ${start.title}`}
      style={{ backgroundImage: "radial-gradient(ellipse 70% 55% at 50% 55%, rgba(78,1,25,0.8) 0%, rgba(78,1,25,0.3) 45%, rgba(26,18,16,0) 78%)" }}>
      <div className="px-6 pt-[calc(env(safe-area-inset-top)_+_1.25rem)] text-center">
        <p className="font-display text-2xl leading-tight lg:text-3xl">{start.title}</p>
        <p className="mt-1 font-mono text-sm text-white/60" aria-live="polite">{status}</p>
        <p className="mt-1 font-ui text-xs text-white/45">{onRelay
          ? `Free group call · through our relay · up to ${GROUP_RELAY_MAX[kind]} people · encrypted on the way`
          : "Free group call · phone to phone · end-to-end encrypted"}</p>
        {moved && !note && <p className="mt-1 font-ui text-xs text-white/60">More people joined, so the call now runs through our relay.</p>}
      </div>
      <div className={`grid flex-1 content-center gap-3 overflow-y-auto p-4 ${tiles}`}>
        <Tile name="You" kind={kind} stream={null} videoRef={localVideo} mirror muted={muted} avatar={call?.joined?.[me]?.avatar ?? ""} />
        {people.map((u) => (
          <Tile key={u} name={call?.joined?.[u]?.name ?? "Someone"} avatar={call?.joined?.[u]?.avatar ?? ""} kind={kind} stream={peers[u]?.stream ?? null}
            sinkId={sound.sinkId} code={peers[u]?.code ?? ""} showCode={codeFor === u} onTap={() => setCodeFor((v) => (v === u ? "" : u))} reconnecting={!!peers[u]?.reconnecting} />
        ))}
      </div>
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
