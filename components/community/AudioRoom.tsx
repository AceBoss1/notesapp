"use client";

import { challengeRoomLine } from "@/lib/challenge";
import { chatSourceOf, clientChatSource, onClockit, showsSources } from "@/lib/live-destinations";
import SourceMark from "@/components/lives/SourceMark";
import ShareIcon from "@/components/share/ShareIcon";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import LiveEntrance from "@/components/fans/LiveEntrance";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { addDoc, collection, doc, limitToLast, onSnapshot, orderBy, query, setDoc, updateDoc, where } from "firebase/firestore";
import { db } from "@/lib/firebase";
import Avatar from "@/components/Avatar";
import { MicIcon } from "@/components/calls/CallViews";
import { duration } from "@/lib/calls";
import {
  DEFAULT_ROOM_FIGURES, ROOM_BEAT_MS, ROOM_CHAT_MAX, ROOM_SPEAKERS_MAX, linksFor, listenerCount, listenersOf, pullsFor, roomRole, stageOf,
  COMMUNITY_MOD_PERMS, PRO_ON_AIR_MAX, emptySeats, isCameraSeat, onAirOf, producesShow, inviteFor, isMicMuted, isRoomMod, mayActOn, permsOf, seatAction, stageModeOf,
  type ModLogEntry, type ModPerm, type RoomChat, type RoomDoc, type RoomFigures, type RoomLink, type RoomLinkKind, type RoomMode, type StageMode,
} from "@/lib/rooms";
import { ModSheet, ModeSwitch, Seat, StageModeChoice, type ModPick, type StaffRow } from "./StageControls";
import { AUDIO_ONLY_KEY, CHALLENGE_POSTER, anyVideo, canVideo, chooseAudioOnly, minutesLeftText, videoConstraints, videoEncoding, FACING_KEY, mirrorSelf, otherFacing, storedFacing, type Facing, videoPullsFor, type HostLive, type NetInfo, type PosterSource } from "@/lib/rooms-live";
import { CAM_SIZE_EVERY_MS, RID, SAVER_TEXT, SEAT_BEAT_MS, VIEW_KEY, camSizeOf, isWide, lineTooWeak, sendingText, sendsFull, sendsSharp, sentSize, sharpConstraints, sharpEncodings, sizesFor, startsBig, type InboundRow, type NetLike, type SentRow, type ViewSize } from "@/lib/picture-size";
import { uploadToR2 } from "@/lib/upload";
import { ago, capi, field } from "./api";
import { RECORDING_HELP, RECORDING_NOTICE, isRecorded, recordingNotice, recordingPrompt, type RecordingFigures } from "@/lib/live-recording";
import { useLiveChannel, type LiveChannel } from "./useLiveChannel";
import { AWAY_KEY, noteAway, useAwayLive } from "@/components/lives/useAwayLive";
import type { LiveHand } from "@/lib/live-rooms";
import StageGifts from "@/components/gifts/StageGifts";
import { useSongs } from "@/lib/sounds-client";
import { SongTag } from "@/components/media/SongPicker";
import FollowButton from "@/components/FollowButton";
import PersonActions from "@/components/gifts/PersonActions";
import ProgramFrame from "@/components/studio/ProgramFrame";
import ProgramDesk from "@/components/studio/ProgramDesk";
import SoundPanel from "@/components/studio/SoundPanel";
import { cueFor, inTeam, talkPullsFor, talkingTo, teamOf } from "@/lib/talkback";
import TalkbackPanel from "@/components/studio/TalkbackPanel";
import { CameraFiles } from "@/components/studio/CameraFilesPanel";
import { useCameraRecorder } from "@/components/studio/useCameraRecorder";
import { gb } from "@/lib/camera-recordings";
import TalkbackOverlay from "@/components/studio/TalkbackOverlay";
import CrowdCard from "@/components/studio/CrowdCard";
import PlatformComments from "@/components/studio/PlatformComments";
import ScorePanel from "@/components/studio/ScorePanel";
import { CameraCodeSheet, CameraSeat } from "@/components/studio/PhoneCameras";
import SaverBar from "@/components/studio/SaverBar";
import ScreensSheet from "@/components/studio/ScreensSheet";
import { Moments } from "@/components/studio/MomentsPanel";
import { reelAt } from "@/lib/studio-moments";
import { Standby } from "@/components/studio/StandbyPanel";
import { standbyTitle } from "@/lib/studio-standby";
import { centreTitle } from "@/lib/viewing-centres";
import { Callers } from "@/components/studio/CallersPanel";
import CallInLayer, { CallerSeat } from "@/components/studio/CallIn";
import { CallerSafety, DangerBanner } from "@/components/studio/Safety";
import type { SafetyRow } from "@/lib/studio-safety";
import CrewManager from "@/components/studio/CrewManager";
import AppFeeds from "@/components/studio/AppFeeds";
import CutVideo from "@/components/studio/CutVideo";
import { FeedBar, InputSheet, useFeeds } from "@/components/studio/InputFeeds";
import { cropsOf, updateStrap, wantsCam, wantsMic, type Crop } from "@/lib/studio-crew";
import StudioShell, { Backstage, Icon, LayoutBar, PRODUCT, Sheet, SettingRow, ring, type BackstagePerson, type Control } from "@/components/studio/StudioShell";
import { BannersPanel, BrandPanel, EmptyNote, MediaPanel, OnAirQueue, Toggle, useDesk } from "@/components/studio/StudioPanels";
import { useLiveSubtitles } from "@/components/studio/useLiveSubtitles";
import { saveTidyPrefs, tidyPrefs } from "@/lib/moments-tidy-client";
import { studioOf, studioOn, type StudioLayout } from "@/lib/studio";
import { gainOf, holdBack, latencyFrom, mixOf } from "@/lib/studio-mix";
import { createPortal } from "react-dom";
import GiftButton from "@/components/GiftButton";
import GiftShowWatcher from "@/components/GiftShowWatcher";
import ReportDialog from "@/components/moments/ReportDialog";
import { useHearts, usePopCorners } from "@/components/lives/LivePopularity";
import LivePlayer, { FollowPlus, type PlayerLine, type PlayerMore, type PlayerPerson } from "@/components/lives/LivePlayer";
import { BattleBar, BattleSetup, BattleStage, showsBattleStage, type BattleGiftTo } from "@/components/lives/LiveWars";
import { FORMAT_LABEL, isBattleKind } from "@/lib/live-wars";
import { GameCapture, GameSheet, GameStage, showsGameStage } from "@/components/lives/LiveGames";
import { creatorLink } from "@/lib/referrals";

// Audio rooms (lib/rooms.ts): the live rooms on a community's Home, and the room itself. A room runs in the mode it opened with:
// - "p2p": on stage, phones connect to each other; each listener connects to the host, whose phone mixes the stage (Web Audio) into the
//   one stream it sends them.
// - "relay": one connection per person to the Cloudflare relay. The host and speakers send their microphone up once (push); everyone
//   receives the other stage microphones from the relay (pull). Every step goes through /api/community/rooms (action "relay"), which
//   checks who may send and receive; the browser never holds Cloudflare's token or anyone's session.
// - Live mode (relay rooms, lib/rooms-live.ts): the host (and speakers, if the host allows) can turn a camera on as a second track on the
//   same connection, capped by the settings, and off again without reconnecting. While no camera is up, everyone sees the host's poster
//   (a picture, never video). A viewer on Audio only never pulls the cameras. The host's beat brings their video minutes and prompts.

type Ice = { urls: string | string[]; username?: string; credential?: string }[];
type Card = { id: string; title: string; hostName: string; listening: number; speakers: string[]; recorded?: boolean; faces: { name: string; avatar: string }[] };
type RelayRes = { answer?: RTCSessionDescriptionInit; offer?: RTCSessionDescriptionInit | null; renegotiate?: boolean; tracks?: { uid: string; mid: string; kind?: "audio" | "video" | "talk"; two?: true }[]; host?: HostLive };
type VideoCfg = { on: boolean; kbps: number; fps: number; height: number };
// Audio only, from this device's choice or its connection (lib/rooms-live.ts chooseAudioOnly). Storage can be missing: then the default.
const readAudioOnly = () => {
  let stored: string | null = null;
  try { stored = localStorage.getItem(AUDIO_ONLY_KEY); } catch { /* private window */ }
  const net = typeof navigator !== "undefined" ? (navigator as Navigator & { connection?: NetInfo }).connection : undefined;
  return chooseAudioOnly(stored, net);
};
type RecChoice = RecordingFigures & { canRecord: boolean };

export function RoomsCard({ cid, canHost, onOpen, startOpen }: { cid: string; canHost: boolean; onOpen: (id: string, title?: string) => void; startOpen?: boolean }) {
  const [rooms, setRooms] = useState<Card[] | null>(null);
  const [figures, setFigures] = useState<RoomFigures>(DEFAULT_ROOM_FIGURES);
  const [title, setTitle] = useState("");
  const [open, setOpen] = useState(!!startOpen && canHost); // ?start=room (Go live, /lives/start)
  const scrolled = useRef(false);
  const [err, setErr] = useState("");
  const [poster, setPoster] = useState<{ source: PosterSource; url?: string; preview?: string }>({ source: "none" });
    // Recording (lib/live-recording.ts): off by default; hidden with a note while the recorder isn't set up; ticked and fixed when forced.
  const [rec, setRec] = useState<RecChoice | null>(null);
  const [record, setRecord] = useState(false);
  // The stage (lib/rooms.ts "Stage seats"): the mode the room opens in, and the moderators named for it with their permissions.
  const [stageMode, setStageMode] = useState<StageMode>("approve");
  const [mods, setMods] = useState<ModPick[]>([]);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [modsOpen, setModsOpen] = useState(false);
    const load = useCallback(() => capi<{ rooms: Card[]; figures?: RoomFigures; recording?: RecChoice | null; staff?: StaffRow[] }>(`/api/community/rooms?cid=${cid}`).then((d) => { setRooms(d.rooms); if (d.figures) setFigures(d.figures); setRec(d.recording ?? null); setStaff(d.staff ?? []); }).catch(() => setRooms([])), [cid]);
  useEffect(() => { load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [load]);
  if (rooms === null || (!rooms.length && !canHost)) return null;
  return (
    <section ref={(el) => { if (el && startOpen && !scrolled.current) { scrolled.current = true; el.scrollIntoView({ block: "start", behavior: "smooth" }); } }} className="scroll-mt-24 overflow-hidden rounded-2xl border border-rule bg-card" aria-labelledby="rooms-h">
      <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-crimson-deep to-crimson px-4 py-3 text-paper">
        <p id="rooms-h" className="flex items-center gap-2 font-ui text-sm font-bold"><span aria-hidden className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-paper/70" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-paper" /></span>Audio rooms</p>
        {canHost && !open && <button type="button" onClick={() => setOpen(true)} className="rounded-full bg-paper/15 px-3 py-1 font-ui text-xs font-semibold hover:bg-paper/25">+ Start a room</button>}
      </div>
      {open && (
        <form className="flex flex-wrap items-center gap-2 border-b border-rule p-4" onSubmit={async (e) => {
          e.preventDefault(); setErr("");
          try { const r = await capi<{ id: string }>("/api/community/rooms", { action: "start", cid, title, record: !!rec?.forced || (record && !!rec?.canRecord), stageMode, mods: mods.map((m) => ({ who: m.who, perms: m.perms })), ...(poster.source !== "none" ? { poster: { source: poster.source, url: poster.url } } : {}) }); setOpen(false); setTitle(""); setPoster({ source: "none" }); setMods([]); onOpen(r.id, title); }
          catch (x) { setErr(x instanceof Error ? x.message : "Couldn't start the room."); }
        }}>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="What's it about? e.g. Sunday Q&A" aria-label="Room name" className={`${field} min-w-0 flex-1`} />
          <button className="btn-primary !px-4 !py-2 text-xs" disabled={title.trim().length < 3}>Go live</button>
          <button type="button" className="text-xs text-slate underline" onClick={() => setOpen(false)}>Cancel</button>
          {err && <p className="w-full text-sm text-crimson" role="alert">{err}</p>}
          <div className="w-full"><PosterChoice value={poster} onChange={setPoster} onError={setErr} light /></div>
          <StageModeChoice value={stageMode} onChange={setStageMode} />
          <div className="flex w-full flex-wrap items-center gap-2 text-xs text-slate">
            <span>Moderators:</span>
            {mods.map((m) => <span key={m.who} className="rounded-full border border-rule px-2.5 py-0.5 text-ink">{m.name}</span>)}
            <button type="button" onClick={() => setModsOpen(true)} className="rounded-full border border-rule px-3 py-1 font-ui font-semibold text-ink">{mods.length ? "Change" : "+ Add moderator"}</button>
          </div>
          {modsOpen && <ModSheet light staff={staff} value={mods} onClose={() => setModsOpen(false)} saveLabel="Done" onSave={(l) => { setMods(l); setModsOpen(false); }} />}
          {rec?.canRecord && figures.relay
            ? <label className="flex w-full items-start gap-2 text-xs text-ink"><input type="checkbox" checked={rec.forced || record} disabled={rec.forced} onChange={(e) => setRecord(e.target.checked)} className="mt-0.5 h-4 w-4 accent-crimson" />
                <span><b>Record this live</b>{rec.forced ? " (every live is recorded for safety for now)" : ""}. Everyone who joins is told, speakers agree before their mic goes on, and you agree too. Kept {rec.keepDays} days, then deleted unless you publish the replay. <a href={RECORDING_HELP} className="underline" target="_blank" rel="noreferrer">More</a></span></label>
            : <p className="w-full text-xs text-slate">{rec && !rec.available ? "Recording isn't available yet." : rec && !figures.relay ? "Recording needs the relay, which isn't on yet." : ""}</p>}
          <p className="w-full text-xs text-slate">You host: up to {ROOM_SPEAKERS_MAX} members on stage with you; everyone else listens{stageMode === "solo" ? "" : stageMode === "open" ? " and can take an empty seat" : " and can ask for a seat"}. Up to {figures.listeners.toLocaleString("en-GB")} listeners{figures.relay ? "" : " for now"}. {rec?.forced || record ? "This live will be recorded." : "Nothing is recorded."}{figures.relay && figures.live?.video ? ` You can turn video on during the room (${figures.live.budgetMinutes} video minutes a live); the poster shows while it's off.` : ""}</p>
        </form>
      )}
      {rooms.length ? (
        <ul className="divide-y divide-rule">
          {rooms.map((r) => (
            <li key={r.id} className="flex items-center gap-3 p-4">
              <div className="min-w-0 flex-1">
                <p className="truncate font-ui text-sm font-bold text-ink">{r.title}</p>
                <p className="text-xs text-slate">with {r.hostName}{r.speakers.length ? ` +${r.speakers.length} on stage` : ""} · {r.listening} in the room{r.recorded ? <span className="text-crimson"> · ● Recorded</span> : null}</p>
                <span className="mt-2 flex -space-x-2">{r.faces.map((f, i) => <Avatar key={i} src={f.avatar} alt={f.name} size={28} className="!h-7 !w-7 rounded-full ring-2 ring-card" />)}</span>
              </div>
              <button type="button" onClick={() => onOpen(r.id, r.title)} className="btn-primary !px-4 !py-2 text-xs">Join</button>
            </li>
          ))}
        </ul>
      ) : !open && <p className="p-4 text-sm text-slate">No room is live. Start one for a Q&amp;A, a prayer meeting or a quick catch-up: people listen, and you choose who speaks.</p>}
    </section>
  );
}

type Conn = { pc: RTCPeerConnection; kind: RoomLinkKind; peerAt: string; stream: MediaStream | null };

// skin "feed": inside Notes Live's swipe feed (components/lives/LiveFeed.tsx). Viewers get the full-screen TikTok-style player
// (components/lives/LivePlayer.tsx); the host, speakers, moderators and anyone invited up get this room as it has always been.
// preview: the live's card from the feed, shown while the room loads. onClose: the feed's ×. onDone gets why the room closed.
// "17:02": when a camera joined, for the team's backstage tiles.
const clock = (iso?: string) => { const t = iso ? new Date(iso) : null; return t && !isNaN(t.getTime()) ? t.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : undefined; };
export type FeedPreview = { hostName: string; hostUsername: string; hostAvatar: string; poster: string; watching: number };
// startNote: something the server said as the live opened (it isn't recorded, so it isn't going out to a channel the host chose).
export function RoomScreen({ id, me, title, onDone, skin, preview, onClose, startNote }: { id: string; me: string; title?: string; onDone: (message?: string) => void; skin?: "feed"; preview?: FeedPreview; onClose?: () => void; startNote?: string }) {
  const [room, setRoom] = useState<RoomDoc | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [levels, setLevels] = useState<Record<string, boolean>>({});
  const [muted, setMuted] = useState(false);
  const [note, setNote] = useState(startNote ?? "");
  const [secs, setSecs] = useState(0);
  const [busy, setBusy] = useState("");
  const leaveRef = useRef<(m?: string) => void>(() => {});
  // Media Studio Pro sound (lib/studio-mix.ts): the relay connection and each received track's receiver, for sync and delay reports.
  const rpcRef = useRef<RTCPeerConnection | null>(null);
  const receiversRef = useRef(new Map<string, RTCRtpReceiver>());
  // The host back from stepping away (lib/rooms-server.ts joinRoom awayMs): the welcome-back sheet, and their mic starts off.
  const [back, setBack] = useState<number | null>(null);
  const backRef = useRef(false);
  const myAway = useAwayLive().live; // my own live I stepped away from, while I'm in someone else's
  const micRef = useRef<MediaStream | null>(null); // for the mute button
  const userMutedRef = useRef(false); // my own mute button
  const [hush, setHush] = useState<{ on: boolean; seat: string }>({ on: false, seat: "" }); // near trouble, or on air hidden: this phone plays nothing (components/studio/CallIn.tsx)
  const silencedRef = useRef(false); // turned off by the host or a moderator
  const [chatOpen, setChatOpen] = useState(false); // the chat sheet on phones (always beside the room on a computer)
  const [unread, setUnread] = useState(0);
  const [mode, setMode] = useState<RoomMode>("p2p");
  const [cap, setCap] = useState(0); // how many may listen in this room (from the setting, sent on join)
  // Relay rooms on the live-rooms worker: the chat, the live count and raised hands over one WebSocket (useLiveChannel.ts); off, or
  // while it can't connect, everything below falls back to the room doc and Firestore as before.
  const live = useLiveChannel(id, me, room);
  const liveUpRef = useRef(false); liveUpRef.current = live.status === "live";
  const [edgeHands, setEdgeHands] = useState<Record<string, LiveHand> | null>(null); // the host's beat: hands the worker reported
  useEffect(() => { if (/removed/i.test(live.gone)) leaveRef.current(live.gone); }, [live.gone]);
  // Live mode: the cameras I receive, my own camera (a preview), the camera limits, Audio only, and the host's minutes and prompt.
  const [videos, setVideos] = useState<Record<string, MediaStream>>({});
  const [myCam, setMyCam] = useState<MediaStream | null>(null);
  const [videoCfg, setVideoCfg] = useState<VideoCfg>({ on: false, kbps: 0, fps: 0, height: 0 });
  const [audioOnly, setAudioOnly] = useState(false);
  const audioOnlyRef = useRef(false);
  // 720p in a live approved for it (lib/picture-size.ts): this viewer took one of its places. sharpRef is what the pulls below read.
  const [sharpView, setSharpView] = useState(false);
  const sharpRef = useRef(false);
  const weakRef = useRef(() => {});
  const [mySize, setMySize] = useState<number | null>(null); // what my own camera is really sending
  const [hostLive, setHostLive] = useState<HostLive | null>(null);
  const [prompt, setPrompt] = useState<HostLive["prompt"]>(null);
  const [posterOpen, setPosterOpen] = useState(false);
  // Music (lib/songs.ts): the host plays NotesApp Sounds into their microphone mix, so listeners and the recording hear it.
  const [musicOpen, setMusicOpen] = useState(false);
  // Media Live Studio PRO (components/studio/StudioShell.tsx): the studio view over the room for the host, editors and moderators who put
  // comments on air. null: open by itself while the studio is on; true/false: they chose the studio or the classic room view.
  const [shellPref, setShellPref] = useState<boolean | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [myScreen, setMyScreen] = useState(false);
  // Front or back camera (lib/rooms-live.ts Facing): the last choice on this device; Flip shows once the phone has more than one camera.
  const [facing, setFacing] = useState<Facing>("user");
  const facingRef = useRef<Facing>("user"); facingRef.current = facing;
  const [canFlip, setCanFlip] = useState(false);
  useEffect(() => { try { setFacing(storedFacing(localStorage.getItem(FACING_KEY))); } catch { /* private window */ } }, []);
  const [songOn, setSongOn] = useState("");
  const [songVol, setSongVol] = useState(0.5);
  const songVolRef = useRef(0.5); songVolRef.current = songVol;
  const songs = useSongs(); // house songs and approved artist songs
  const songsRef = useRef(songs); songsRef.current = songs;
  const songRef = useRef<{ play: (id: string) => boolean; stop: () => void; volume: (v: number) => void }>({ play: () => false, stop: () => {}, volume: () => {} });
  // Talkback (lib/talkback.ts): my talkback voice on the relay (press: on while held), and the voices talking to me.
  const talkRef = useRef<{ press: (on: boolean) => Promise<void> }>({ press: async () => {} });
  const [talkStreams, setTalkStreams] = useState<Record<string, MediaStream>>({});
  const liveRef = useRef<{ startVideo: (screen?: boolean | MediaStream) => Promise<void>; stopVideo: (tell?: boolean) => Promise<void>; flip: () => Promise<void>; resync: () => void }>({ startVideo: async () => {}, stopVideo: async () => {}, flip: async () => {}, resync: () => {} });
  const tookLive = useCallback((h: HostLive | undefined) => { if (!h) return; setHostLive(h); if (h.prompt) setPrompt(h.prompt); }, []);
  useEffect(() => { const a = readAudioOnly(); audioOnlyRef.current = a; setAudioOnly(a); }, []);

  useEffect(() => {
    let over = false, ice: Ice = [], myAt = "", micOn = false;
    let mic: MediaStream | null = null;
    const conns = new Map<string, Conn>();
    const unsubs: (() => void)[] = [];
    let latest: RoomDoc | null = null;
    // The host's mix for listeners: their own microphone and everyone else on stage, as one stream.
    let ctx: AudioContext | null = null, mixOut: MediaStreamAudioDestinationNode | null = null;
    const mixIn = new Map<string, MediaStreamAudioSourceNode>();
    // The host's own send: their microphone plus the song they're playing, mixed into one track (what goes up and into the p2p mix).
    // rawMic is the microphone alone: mute and the talking ring work on it, so muting never stops the music.
    let rawMic: MediaStream | null = null, sendOut: MediaStreamAudioDestinationNode | null = null, songGain: GainNode | null = null, songEl: HTMLAudioElement | null = null, songSrc: MediaElementAudioSourceNode | null = null;
    const meters = new Map<string, AnalyserNode>();
    // Relay rooms: my one connection to Cloudflare, what I send, and what I receive (by the mid Cloudflare gave each track).
    let relayMode = false, rpc: RTCPeerConnection | null = null, fresh = true, pushed: RTCRtpTransceiver | null = null;
    const relayStreams = new Map<string, MediaStream>();
    // Talkback: my own talk track (silent until I press Talk), and the talk voices I receive, by mid.
    let talkTx: RTCRtpTransceiver | null = null, talkTrack: MediaStreamTrack | null = null, talking = false;
    const talkMids = new Set<string>();
    const tpulled = new Map<string, { uid: string; mid: string }>();
    const talkMap = new Map<string, MediaStream>();
    const showTalk = () => setTalkStreams(Object.fromEntries(talkMap));
    // Relay rooms: a listener is in the room while their people doc exists (lib/rooms.ts); the stage is in the room doc. Moving on or off
    // stage swaps one for the other, so "gone from both" is only believed after a few seconds.
    let meHere = false, goneTimer: ReturnType<typeof setTimeout> | undefined;
    const inRoomNow = (r: RoomDoc) => !!r.joined?.[me] || meHere;
    const checkGone = () => {
      clearTimeout(goneTimer);
      if (!latest || inRoomNow(latest)) return;
      goneTimer = setTimeout(() => { if (latest && !inRoomNow(latest)) finish("You left the room."); }, 4000);
    };
    const midToUid = new Map<string, string>();
    const pulled = new Map<string, { uid: string; mid: string }>(); // "uid@when they went up" → the track I receive
    // Live mode: the cameras I receive (keyed like pulled), and mine.
    const vpulled = new Map<string, { uid: string; mid: string; two?: boolean; size?: ViewSize; sent?: number }>();
    const videoMap = new Map<string, MediaStream>();
    const showVideo = () => setVideos(Object.fromEntries(videoMap));
    let camScreen = false; // my video track is my screen, not my camera (Notes Live Studio, lib/studio.ts)
    let camTwo = false; // my camera goes up in several sizes (lib/picture-size.ts)
    let camSent: number | null = null, camTold: number | null = null; // what it's really sending, and what the room was last told
    let cam: MediaStream | null = null, camTx: RTCRtpTransceiver | null = null, camAt = 0, vcfg: VideoCfg = { on: false, kbps: 0, fps: 0, height: 0 };
    const show = () => setStreams({ ...Object.fromEntries([...conns].filter(([, c]) => c.stream).map(([u, c]) => [u, c.stream!])), ...Object.fromEntries(relayStreams) });
    const audio = () => {
      if (!ctx) { ctx = new AudioContext(); mixOut = ctx.createMediaStreamDestination(); }
      void ctx.resume().catch(() => {});
      return ctx;
    };
    const meter = (uid: string, s: MediaStream) => {
      const a = audio(); const node = a.createAnalyser(); node.fftSize = 256;
      a.createMediaStreamSource(s).connect(node); meters.set(uid, node);
    };
    const mix = (uid: string, s: MediaStream | null) => {
      mixIn.get(uid)?.disconnect(); mixIn.delete(uid);
      if (s && latest && roomRole(latest, me) === "host" && !isMicMuted(latest, uid)) { const src = audio().createMediaStreamSource(s); src.connect(mixOut!); mixIn.set(uid, src); }
    };
    const drop = (uid: string) => { const c = conns.get(uid); if (!c) return; c.pc.close(); conns.delete(uid); mix(uid, null); meters.delete(uid); show(); };
    const finish = (message = "") => {
      if (over) return;
      over = true;
      unsubs.forEach((u) => u()); clearInterval(beat); clearInterval(tick); clearInterval(levelTimer); clearTimeout(goneTimer);
      conns.forEach((c) => c.pc.close()); conns.clear();
      rpc?.close(); rpc = null; rpcRef.current = null; receiversRef.current.clear();
      songEl?.pause(); songEl = null;
      rawMic?.getTracks().forEach((t) => t.stop());
      mic?.getTracks().forEach((t) => t.stop());
      cam?.getTracks().forEach((t) => t.stop()); cam = null;
      talkTrack?.stop(); talkTrack = null;
      void ctx?.close().catch(() => {});
      setNote(message || "You left the room.");
      setTimeout(() => onDone(message), message ? 1800 : 300);
    };
    // The host leaving steps away (the live keeps going with their picture and mic off) unless the Admin switch is off; the bar on every
    // page brings them back (components/lives/AwayLiveBar.tsx).
    const leave = (message = "") => {
      const hosting = !!latest && roomRole(latest, me) === "host";
      if (!over) capi<{ away?: boolean }>("/api/community/rooms", { action: "leave", id }).then((x) => { if (x.away) noteAway(true); }).catch(() => {});
      finish(message || (hosting ? "You stepped away. Your live keeps going with your picture and your mic off: tap Back on the bar to return." : ""));
    };
    leaveRef.current = leave;

    // My microphone, on stage only.
    const ensureMic = async () => {
      if (mic) return mic;
      const raw = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      rawMic = raw; micRef.current = raw; setMuted(false); userMutedRef.current = false;
      if (backRef.current) { raw.getAudioTracks().forEach((t) => { t.enabled = false; }); setMuted(true); userMutedRef.current = true; } // back from away: mic off until they tap
      if (silencedRef.current) raw.getAudioTracks().forEach((t) => { t.enabled = false; });
      meter(me, raw);
      mic = raw;
      if (latest && roomRole(latest, me) === "host") {
        const a = audio();
        sendOut = a.createMediaStreamDestination();
        a.createMediaStreamSource(raw).connect(sendOut);
        songGain = a.createGain(); songGain.gain.value = songVolRef.current; songGain.connect(sendOut);
        const monitor = a.createGain(); monitor.gain.value = 0.5; songGain.connect(monitor); monitor.connect(a.destination); // the host hears it too
        mic = sendOut.stream;
      }
      return mic;
    };
    const stopSong = () => { songEl?.pause(); setSongOn(""); };
    const stopMic = () => {
      stopSong();
      rawMic?.getTracks().forEach((t) => t.stop()); rawMic = null;
      mic?.getTracks().forEach((t) => t.stop()); mic = null; micRef.current = null; meters.delete(me); mixIn.get(me)?.disconnect(); mixIn.delete(me);
      songGain?.disconnect(); songGain = null; sendOut = null;
    };
    // Music: one <audio> for the whole live (a media element can only be wired into Web Audio once). A song that ends moves on to the next.
    songRef.current = {
      play: (songId) => {
        const s = songsRef.current.find((x) => x.id === songId);
        if (!s || !songGain || !ctx) return false;
        if (!songEl) {
          songEl = new Audio(); songEl.preload = "auto";
          songSrc = ctx.createMediaElementSource(songEl);
          songEl.onended = () => { const list = songsRef.current; const i = list.findIndex((x) => x.src === songEl?.getAttribute("src")); const nx = list[(i + 1) % list.length]; if (nx) songRef.current.play(nx.id); };
        }
        songSrc?.disconnect(); songSrc?.connect(songGain);
        songEl.src = s.src; songEl.currentTime = 0;
        void ctx.resume().catch(() => {});
        void songEl.play().catch(() => setNote("The song couldn't start. Tap Play again."));
        setSongOn(s.id);
        capi("/api/community/rooms", { action: "song", id, songId: s.id }).catch(() => {});
        return true;
      },
      stop: () => { stopSong(); capi("/api/community/rooms", { action: "song", id, songId: "" }).catch(() => {}); },
      volume: (v) => { if (songGain && ctx) songGain.gain.setTargetAtTime(v, ctx.currentTime, 0.05); },
    };

    const wire = (uid: string, kind: RoomLinkKind, peerAt: string, linkId: string, isOffer: boolean) => {
      drop(uid);
      const pc = new RTCPeerConnection({ iceServers: ice });
      const c: Conn = { pc, kind, peerAt, stream: null };
      conns.set(uid, c);
      if (kind === "stage" && mic) mic.getAudioTracks().forEach((t) => pc.addTrack(t, mic!));
      if (kind === "listen" && isOffer && mixOut) mixOut.stream.getAudioTracks().forEach((t) => pc.addTrack(t, mixOut!.stream));
      pc.ontrack = (e) => { c.stream = e.streams[0]; if (kind === "stage") { mix(uid, c.stream); meter(uid, c.stream); } show(); };
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed") drop(uid); };
      const queued: RTCIceCandidateInit[] = [];
      const addRemote = async (x: RTCIceCandidateInit) => { if (!pc.remoteDescription) queued.push(x); else await pc.addIceCandidate(x).catch(() => {}); };
      const flush = async () => { while (queued.length && pc.remoteDescription) await pc.addIceCandidate(queued.shift()!).catch(() => {}); };
      const sub = (side: "fromCandidates" | "toCandidates") => collection(db, "communityRooms", id, "links", linkId, side);
      pc.onicecandidate = (e) => { if (e.candidate) addDoc(sub(isOffer ? "fromCandidates" : "toCandidates"), e.candidate.toJSON()).catch(() => {}); };
      unsubs.push(onSnapshot(sub(isOffer ? "toCandidates" : "fromCandidates"), (s) => s.docChanges().forEach((ch) => { if (ch.type === "added") void addRemote(ch.doc.data() as RTCIceCandidateInit); }), () => {}));
      return { pc, flush };
    };
    const offerTo = async (uid: string, kind: RoomLinkKind, peerAt: string) => {
      if (kind === "stage") await ensureMic();
      const placeholder = doc(collection(db, "communityRooms", id, "links"));
      const { pc, flush } = wire(uid, kind, peerAt, placeholder.id, true);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await setDoc(placeholder, { from: me, to: uid, at: new Date().toISOString(), kind, offer: { type: offer.type, sdp: offer.sdp ?? "" } } satisfies RoomLink);
      unsubs.push(onSnapshot(placeholder, async (s) => {
        const l = s.data() as RoomLink | undefined;
        if (l?.answer && !pc.remoteDescription) { await pc.setRemoteDescription(l.answer as RTCSessionDescriptionInit).catch(() => drop(uid)); await flush(); }
      }, () => {}));
    };
    const answer = async (linkId: string, l: RoomLink, peerAt: string) => {
      if (l.kind === "stage") await ensureMic();
      const { pc, flush } = wire(l.from, l.kind, peerAt, linkId, false);
      await pc.setRemoteDescription(l.offer as RTCSessionDescriptionInit);
      await flush();
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      await updateDoc(doc(db, "communityRooms", id, "links", linkId), { answer: { type: a.type, sdp: a.sdp ?? "" } });
    };

    // ── The relay ──
    // Steps with Cloudflare one at a time (each SDP exchange must finish before the next), through our server.
    let queue: Promise<unknown> = Promise.resolve();
    const serial = <T,>(fn: () => Promise<T>): Promise<T> => { const p = queue.then(fn, fn); queue = p.catch(() => {}); return p; };
    const relay = async (body: Record<string, unknown>): Promise<RelayRes> => {
      const r = await capi<RelayRes>("/api/community/rooms", { action: "relay", id, ...body, ...(fresh ? { fresh: true } : {}) });
      fresh = false; // the server opened my session: later steps use it
      return r;
    };
    const relayPc = () => {
      if (rpc) return rpc;
      const pc = new RTCPeerConnection({ iceServers: ice, bundlePolicy: "max-bundle" });
      pc.ontrack = (e) => {
        const uid = e.transceiver?.mid ? midToUid.get(e.transceiver.mid) : undefined;
        if (!uid) return;
        const st = new MediaStream([e.track]);
        if (talkMids.has(e.transceiver.mid!)) { talkMap.set(uid, st); showTalk(); return; } // a talkback voice: heard, never mixed or recorded
        receiversRef.current.set(`${e.track.kind}:${uid}`, e.receiver);
        if (e.track.kind === "video") { videoMap.set(uid, st); showVideo(); return; }
        relayStreams.set(uid, st); meters.delete(uid); meter(uid, st); show();
      };
      pc.onconnectionstatechange = () => { if (pc.connectionState === "failed" && !over) setNote("Lost the connection to the room's relay. Leave and join again."); };
      rpc = pc; rpcRef.current = pc;
      return pc;
    };
    // On stage: my microphone goes up once.
    const startPush = () => serial(async () => {
      const track = mic?.getAudioTracks()[0];
      if (pushed || !track || over) return;
      const pc = relayPc();
      const tx = pc.addTransceiver(track, { direction: "sendonly" });
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      try {
        const r = await relay({ op: "push", offer: { type: offer.type, sdp: offer.sdp ?? "" }, mid: tx.mid });
        if (r.answer) await pc.setRemoteDescription(r.answer);
        pushed = tx;
      } catch (e) {
        await tx.sender.replaceTrack(null).catch(() => {});
        throw e;
      }
    });
    // Off stage: stop sending (the server cuts it at Cloudflare too).
    const stopPush = () => serial(async () => {
      if (!pushed) return;
      await pushed.sender.replaceTrack(null).catch(() => {});
      pushed = null;
      if (!over) await relay({ op: "unpush" }).catch(() => {});
    });
    // Receive the other stage microphones that are up (lib/rooms.ts pullsFor); let go of the ones that aren't.
    const relaySync = (r: RoomDoc) => serial(async () => {
      if (over) return;
      const want = pullsFor(r, me);
      const keys = new Set(want.map((w) => w.key));
      const gone = [...pulled].filter(([k]) => !keys.has(k));
      for (const [k, v] of gone) { pulled.delete(k); midToUid.delete(v.mid); relayStreams.delete(v.uid); meters.delete(v.uid); }
      if (gone.length) { show(); await relay({ op: "close", mids: gone.map(([, v]) => v.mid) }).catch(() => {}); }
      const add = want.filter((w) => !pulled.has(w.key));
      if (!add.length) return;
      const res = await relay({ op: "pull", uids: add.map((a) => a.uid) }).catch(() => null); // someone just stepped down: tried again on the next change
      if (!res?.tracks?.length) return;
      for (const t of res.tracks) { const w = add.find((a) => a.uid === t.uid); if (w) { pulled.set(w.key, t); midToUid.set(t.mid, t.uid); } }
      await takeOffer(res);
    }).catch(() => {});
    // Cloudflare's offer after a pull: answered on the same connection.
    const takeOffer = async (res: RelayRes) => {
      const pc = relayPc();
      if (!res.offer) return;
      await pc.setRemoteDescription(res.offer);
      const a = await pc.createAnswer();
      await pc.setLocalDescription(a);
      if (res.renegotiate) await relay({ op: "answer", answer: { type: a.type, sdp: a.sdp ?? "" } });
    };
    // Live mode: the cameras up on stage (none on Audio only, lib/rooms-live.ts videoPullsFor); the same steps as the microphones.
    const videoSync = (r: RoomDoc) => serial(async () => {
      if (over) return;
      const want = videoPullsFor(r, me, audioOnlyRef.current);
      const keys = new Set(want.map((w) => w.key));
      const gone = [...vpulled].filter(([k]) => !keys.has(k));
      for (const [k, v] of gone) { vpulled.delete(k); midToUid.delete(v.mid); videoMap.delete(v.uid); }
      if (gone.length) { showVideo(); await relay({ op: "close", mids: gone.map(([, v]) => v.mid) }).catch(() => {}); }
      // Whose 720p to ask for: the camera that fills the picture, while I'm on 720p. Asked again when that camera starts sending more.
      const sizes = sharpRef.current && r.sharp && !r.saver ? sizesFor(studioOn(r) ? studioOf(r) : null, onAirOf(r), r.hostUid, 1280, "big") : {}, of = (u: string): ViewSize => sizes[u] ?? "small";
      const change = [...vpulled.values()].filter((v) => v.two && ((v.size ?? "small") !== of(v.uid) || (v.size === "big" && (r.camSize?.[v.uid] ?? 0) > (v.sent ?? 0))));
      if (change.length) await relay({ op: "size", tracks: change.map((v) => ({ mid: v.mid, size: of(v.uid) })) }).then(() => change.forEach((v) => { v.size = of(v.uid); v.sent = r.camSize?.[v.uid]; })).catch(() => {});
      const add = want.filter((w) => !vpulled.has(w.key));
      if (!add.length) return;
      relayPc();
      const res = await relay({ op: "pull", uids: add.map((a) => a.uid), video: true, sizes }).catch(() => null);
      if (!res?.tracks?.length) return;
      for (const t of res.tracks) { const w = add.find((a) => a.uid === t.uid); if (w) { vpulled.set(w.key, { uid: t.uid, mid: t.mid, two: t.two, size: of(t.uid), sent: r.camSize?.[t.uid] }); midToUid.set(t.mid, t.uid); } }
      await takeOffer(res);
    }).catch(() => {});
    const camera = (f: Facing) => (latest && sendsSharp(latest, me) ? sharpConstraints(isWide(latest) ? 1080 : 720, f) : videoConstraints({ videoHeight: vcfg.height, videoFps: vcfg.fps }, f));
    // The bigger sizes start and stop with the live's approval, a producer's (or my own) say, and a 1080p screen watching, without the camera
    // going down: the camera itself is asked for more or less, and each size is set from what it then gives.
    let tuned = "";
    const tuneVideo = async (r: RoomDoc) => {
      if (!camTx || !camTwo || !cam) return;
      const big = sendsSharp(r, me), full = sendsFull(r, me, onAirOf(r).includes(me)), key = `${big}${full}${facingRef.current}`;
      if (key === tuned) return;
      tuned = key;
      const track = cam.getVideoTracks()[0];
      if (big) await track.applyConstraints(sharpConstraints(full ? 1080 : 720)).catch(() => {});
      const now = track.getSettings(), next = sharpEncodings(vcfg, Math.min(now.width ?? 0, now.height ?? 0), { big, full });
      const p = camTx.sender.getParameters();
      for (const e of p.encodings ?? []) { const n = next?.find((x) => x.rid === e.rid); if (n) { e.active = n.active !== false; e.scaleResolutionDownBy = n.scaleResolutionDownBy; } }
      await camTx.sender.setParameters(p);
    };
    // What my camera is really sending, told to the room when it changes and stays changed, so the producer sees it. And, when I watch at 720p,
    // whether my line carries it: if not I'm back on 480p, and told so.
    let inbound: InboundRow | null = null;
    const measure = async () => {
      if (over || !rpc) return;
      const rows: SentRow[] = [], got: InboundRow = { lost: 0, got: 0, freezes: 0 };
      (await rpc.getStats()).forEach((x) => {
        if (x.type === "outbound-rtp" && x.kind === "video") rows.push(x as SentRow);
        if (x.type === "inbound-rtp" && x.kind === "video") { got.lost += Math.max(0, x.packetsLost ?? 0); got.got += x.packetsReceived ?? 0; got.freezes += x.freezeCount ?? 0; }
      });
      if (sharpRef.current && inbound && lineTooWeak(inbound, got)) weakRef.current();
      inbound = got;
      if (!camTx || !latest?.sharp) { camSent = camTold = null; setMySize(null); return; }
      const size = sentSize(rows), steady = size !== null && size === camSent;
      camSent = size;
      setMySize(size);
      if (steady && size !== camTold) await capi("/api/community/rooms", { action: "sharp", op: "sent", id, size }).then(() => { camTold = size; }).catch(() => {});
    };
    const measuring = setInterval(() => void measure().catch(() => {}), CAM_SIZE_EVERY_MS);
    unsubs.push(() => clearInterval(measuring));
    // My camera: a second track on the same connection, capped by the settings; off again without reconnecting.
    const startVideo = (src: boolean | MediaStream = false) => serial(async () => {
      if (camTx || over || !relayMode) return;
      // screen: the same video track carries a window or the whole screen instead of the camera (the studio shows it whole).
      // A stream: one made on this page instead, as Stream a game's canvas games are (components/lives/LiveGames.tsx GameCapture: the
      // game and the host's camera drawn together, since phones can't share their screen).
      const screen = src === true;
      const stream = typeof src === "object" ? src : screen ? await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: vcfg.fps || 15 }, audio: false })
        : await navigator.mediaDevices.getUserMedia({ video: camera(facingRef.current) });
      const pc = relayPc();
      // Approved for 720p: the camera goes up in several sizes. Everyone receives the small one, as in any live, unless they ask for more.
      const track = stream.getVideoTracks()[0], size = track.getSettings();
      const two = latest?.sharp && src === false ? sharpEncodings(vcfg, Math.min(size.width ?? 0, size.height ?? 0), { big: sendsSharp(latest, me), full: sendsFull(latest, me, onAirOf(latest).includes(me)) }) : null;
      const tx = pc.addTransceiver(track, { direction: "sendonly", streams: [stream], sendEncodings: two ?? [videoEncoding({ videoKbps: vcfg.kbps, videoFps: vcfg.fps })] });
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const r = await relay({ op: "video", offer: { type: offer.type, sdp: offer.sdp ?? "" }, mid: tx.mid });
        if (r.answer) await pc.setRemoteDescription(r.answer);
        cam = stream; camTx = tx; camTwo = !!two; tuned = ""; camSent = camTold = null; camAt = Date.now(); setMyCam(stream); tookLive(r.host);
        // A second camera on this device: offer Flip (the labels only fill in once the camera is allowed, as it now is).
        if (!screen && typeof src !== "object") void navigator.mediaDevices.enumerateDevices().then((d) => setCanFlip(d.filter((x) => x.kind === "videoinput").length > 1)).catch(() => {});
        camScreen = screen; setMyScreen(screen);
        if (screen) {
          stream.getVideoTracks()[0].addEventListener("ended", () => { void stopVideo(); }); // "Stop sharing" in the browser's own bar
          void capi("/api/community/rooms", { action: "studio", id, op: "screen", on: true }).catch(() => {});
        }
      } catch (e) {
        await tx.sender.replaceTrack(null).catch(() => {});
        stream.getTracks().forEach((t) => t.stop());
        throw e;
      }
    });
    // tell: false when the server already took it down (the budget, or off the stage).
    const stopVideo = (tell = true) => serial(async () => {
      if (!camTx) return;
      await camTx.sender.replaceTrack(null).catch(() => {});
      camTx = null; cam?.getTracks().forEach((t) => t.stop()); cam = null; setMyCam(null);
      if (camScreen) { camScreen = false; setMyScreen(false); if (!over) void capi("/api/community/rooms", { action: "studio", id, op: "screen", on: false }).catch(() => {}); }
      if (tell && !over) tookLive((await relay({ op: "unvideo" }).catch(() => null as RelayRes | null))?.host);
    });
    // Front ↔ back: the new camera's track takes the old one's place on the same sender, so nobody reconnects and the live doesn't blink off.
    const flip = () => serial(async () => {
      if (!camTx || !cam || camScreen || over) return;
      const next = otherFacing(facingRef.current);
      const fresh = await navigator.mediaDevices.getUserMedia({ video: camera(next) });
      try { await camTx.sender.replaceTrack(fresh.getVideoTracks()[0]); }
      catch (e) { fresh.getTracks().forEach((t) => t.stop()); throw e; }
      cam.getTracks().forEach((t) => t.stop());
      cam = fresh; setMyCam(fresh);
      facingRef.current = next; setFacing(next);
      try { localStorage.setItem(FACING_KEY, next); } catch { /* private window */ }
    });
    // Talkback: my talk track goes up once (silent), then each press opens it; my own microphone on air goes quiet while I talk back.
    const ensureTalk = () => serial(async () => {
      if (talkTx || over || !relayMode) return;
      const track = rawMic?.getAudioTracks()[0]?.clone() ?? (await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })).getAudioTracks()[0];
      track.enabled = false;
      const pc = relayPc();
      const tx = pc.addTransceiver(track, { direction: "sendonly" });
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const r = await relay({ op: "talkup", offer: { type: offer.type, sdp: offer.sdp ?? "" }, mid: tx.mid });
        if (r.answer) await pc.setRemoteDescription(r.answer);
        talkTx = tx; talkTrack = track;
      } catch (e) { await tx.sender.replaceTrack(null).catch(() => {}); track.stop(); throw e; }
    });
    talkRef.current = {
      press: async (on) => {
        if (on) {
          if (!relayMode) throw new Error("Talking needs the relay. Use cues instead.");
          await ensureTalk();
          if (!talkTrack) throw new Error("Allow the microphone to talk back.");
          talking = true; talkTrack.enabled = true;
          rawMic?.getAudioTracks().forEach((t) => { t.enabled = false; }); // off air while I talk back
        } else if (talking) {
          talking = false; if (talkTrack) talkTrack.enabled = false;
          if (!userMutedRef.current && !silencedRef.current) rawMic?.getAudioTracks().forEach((t) => { t.enabled = true; });
        }
      },
    };
    // The talk voices aimed at me now (lib/talkback.ts talkPullsFor): pulled when someone presses Talk to me, let go when they stop.
    const talkSync = (r: RoomDoc) => serial(async () => {
      if (over || !r.pro) return;
      const want = talkPullsFor(r, me);
      const keys = new Set(want.map((w) => w.key));
      const gone = [...tpulled].filter(([k]) => !keys.has(k));
      for (const [k, v] of gone) { tpulled.delete(k); midToUid.delete(v.mid); talkMids.delete(v.mid); talkMap.delete(v.uid); }
      if (gone.length) { showTalk(); await relay({ op: "close", mids: gone.map(([, v]) => v.mid) }).catch(() => {}); }
      const add = want.filter((w) => !tpulled.has(w.key));
      if (!add.length) return;
      relayPc();
      const res = await relay({ op: "pull", uids: add.map((a) => a.uid), talk: true }).catch(() => null);
      if (!res?.tracks?.length) return;
      for (const t of res.tracks) { const w = add.find((a) => a.uid === t.uid); if (w) { tpulled.set(w.key, t); midToUid.set(t.mid, t.uid); talkMids.add(t.mid); } }
      await takeOffer(res);
    }).catch(() => {});
    liveRef.current = { startVideo, stopVideo, flip, resync: () => { if (latest && relayMode) void videoSync(latest); } };
    const relayReconcile = async (r: RoomDoc) => {
      // A recorded room: a speaker's microphone waits for their one-tap agreement (the server refuses it until then too).
      // A speaker whose microphone the host or a moderator turned off doesn't send it (the server refuses it and unpublishes it too).
      const onStage = roomRole(r, me) !== "listener" && recordingPrompt(r, me) !== "consent" && !isMicMuted(r, me) && wantsMic(r.callers?.[me]?.want); // a caller on video only sends no sound
      if (onStage && !micOn) {
        micOn = true;
        try { await ensureMic(); await startPush(); }
        catch (e) { setNote(e instanceof Error && !/Permission|NotAllowed/i.test(e.name + e.message) ? e.message : "Allow the microphone to speak."); }
      }
      if (!onStage && micOn) { micOn = false; await stopPush(); stopMic(); }
      // My camera taken down by the server (the budget ran out, the host turned speakers' video off, or I left the stage).
      if (camTx && Date.now() - camAt > 5000 && !r.videoOn?.[me]) void stopVideo(false);
      void tuneVideo(r).catch(() => {});
      void relaySync(r);
      void videoSync(r);
      void talkSync(r);
    };

    // The connections I should have now (lib/rooms.ts linksFor): wrong ones are closed, missing ones I start are offered; the ones the
    // other side starts arrive as links to me (below).
    const reconcile = async (r: RoomDoc) => {
      const want = linksFor(r, me);
      const onStage = roomRole(r, me) !== "listener";
      if (onStage && !micOn) { micOn = true; await ensureMic().catch(() => { setNote("Allow the microphone to speak."); }); if (roomRole(r, me) === "host") { audio(); if (mic) { const src = audio().createMediaStreamSource(mic); src.connect(mixOut!); mixIn.set(me, src); } } }
      if (!onStage && micOn) { micOn = false; stopMic(); }
      // Turned off by the host or a moderator (lib/rooms.ts micMuted): phone to phone there's no server in the sound's path, so every
      // phone keeps it: mine stops sending, the host's mix leaves that speaker out (listeners hear only the mix), and the other
      // speakers' phones don't play them (RemoteAudio below).
      silencedRef.current = isMicMuted(r, me);
      rawMic?.getAudioTracks().forEach((t) => { t.enabled = !silencedRef.current && !userMutedRef.current; });
      if (roomRole(r, me) === "host") for (const [u, c] of conns) {
        if (c.kind !== "stage" || !c.stream) continue;
        const want = !isMicMuted(r, u);
        if (want && !mixIn.has(u)) mix(u, c.stream);
        if (!want && mixIn.has(u)) mix(u, null);
      }
      for (const [u, c] of conns) {
        const w = want.find((x) => x.peer === u);
        if (!w || w.kind !== c.kind || (r.joined[u]?.at ?? "") !== c.peerAt) drop(u);
      }
      for (const w of want) if (w.offer && !conns.has(w.peer)) void offerTo(w.peer, w.kind, r.joined[w.peer]?.at ?? "").catch(() => drop(w.peer));
    };

    let beat: ReturnType<typeof setInterval> | undefined, tick: ReturnType<typeof setInterval> | undefined, levelTimer: ReturnType<typeof setInterval> | undefined;
    (async () => {
      try {
        const r = await capi<{ iceServers: Ice; mode?: RoomMode; cap?: number; video?: VideoCfg; awayMs?: number }>("/api/community/rooms", { action: "join", id });
        ice = r.iceServers;
        if (typeof r.awayMs === "number") { backRef.current = true; setBack(r.awayMs); noteAway(false); }
        if (r.video) { vcfg = r.video; setVideoCfg(r.video); }
        relayMode = r.mode === "relay"; setMode(relayMode ? "relay" : "p2p"); setCap(r.cap ?? 0);
      } catch (e) { finish(e instanceof Error ? e.message : "Couldn't join the room."); return; }
      if (over) return;
      let first = true;
      if (relayMode) unsubs.push(onSnapshot(doc(db, "communityRooms", id, "people", me), (s) => { meHere = s.exists(); checkGone(); }, () => {}));
      unsubs.push(onSnapshot(doc(db, "communityRooms", id), (s) => {
        const r = s.data() as RoomDoc | undefined;
        if (!r || r.status !== "live") { finish("The room has ended."); return; }
        if (!relayMode && !r.joined?.[me]) { if (!first) finish("You left the room."); return; }
        latest = r; setRoom(r);
        if (relayMode) checkGone();
        if (first) {
          first = false; myAt = r.joined[me]?.at ?? new Date().toISOString();
          const t0 = Date.parse(r.createdAt); tick = setInterval(() => setSecs(Math.round((Date.now() - t0) / 1000)), 1000);
          if (!relayMode) unsubs.push(onSnapshot(query(collection(db, "communityRooms", id, "links"), where("to", "==", me)), (snap) => snap.docChanges().forEach((ch) => {
            const l = ch.doc.data() as RoomLink;
            if (ch.type !== "added" || !l.offer || l.answer || Date.parse(l.at) < Date.parse(myAt) - 30_000 || !latest) return;
            const w = linksFor(latest, me).find((x) => x.peer === l.from && x.kind === l.kind && !x.offer);
            if (w) void answer(ch.doc.id, l, latest.joined[l.from]?.at ?? "").catch(() => drop(l.from));
          }), () => {}));
        }
        void (relayMode ? relayReconcile(r) : reconcile(r));
      }, () => finish("The room has ended.")));
      beat = setInterval(() => {
        // A listener connected to the live-rooms worker doesn't heartbeat: the worker says they're here (and tells them when it ends).
        const skip = liveUpRef.current && !!latest && roomRole(latest, me) === "listener";
        if (!skip) capi<{ live: boolean; host?: HostLive; hands?: Record<string, LiveHand> }>("/api/community/rooms", { action: "beat", id }).then((x) => { if (!x.live) finish("The room has ended."); tookLive(x.host); setEdgeHands(x.hands ?? null); }).catch(() => {});
        if (relayMode && latest) { void relaySync(latest); void videoSync(latest); void tuneVideo(latest).catch(() => {}); } // picks up a pull that failed in a race
      }, ROOM_BEAT_MS);
      // Who is talking: a ring round their picture while their sound is above a whisper.
      const buf = new Uint8Array(128);
      levelTimer = setInterval(() => {
        const next: Record<string, boolean> = {};
        meters.forEach((a, u) => { a.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128)); next[u] = peak > 10; });
        setLevels(next);
      }, 250);
    })();
    // The host closing the tab or the app: the live waits for them (lib/rooms.ts awaySince), and this phone remembers to show the bar.
    const onHide = () => { if (latest && roomRole(latest, me) === "host") { try { localStorage.setItem(AWAY_KEY, "1"); } catch { /* private mode */ } } };
    window.addEventListener("pagehide", onHide);
    return () => { window.removeEventListener("pagehide", onHide); if (!over) leave(); };
    // One room per screen: everything is set up once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [liked, setLiked] = useState(false);
  // The live's own link: a profile live's lobby, a paid live's page, or the community with ?room=.
  // The usual share sheet (components/share/ShareToNotesApp.tsx ShareMenu): another app or the link. A live has no Moments/Journals card.
  const [sharing, setSharing] = useState(false);
  const shareLive = async () => setSharing(true);
  const liveHost = room?.profile ? room.profile.hostUsername || room.hostUsername : undefined; // their name goes on the links they share (creatorLink)
  const livePath = room?.profile ? `/live/${id}` : room?.paid ? `/lives/${room.paid.eventId}` : room?.cid ? `/c/${encodeURIComponent(room.cid)}?room=${encodeURIComponent(id)}` : `/live/${id}`;
  const act = async <T = unknown,>(body: Record<string, unknown>, tag = ""): Promise<T | null> => { setBusy(tag); try { return await capi<T>("/api/community/rooms", { id, ...body }); } catch (e) { setNote(e instanceof Error ? e.message : "Couldn't do that."); setTimeout(() => setNote(""), 3500); return null; } finally { setBusy(""); } };
  const role = room ? roomRole(room, me) : "listener";
  // Media Studio Pro (lib/rooms.ts onAirOf): everyone with a seat is `seated`; viewers see only who is on air, producers see backstage too.
  const seated = room ? stageOf(room) : [];
  const producer = !!room && producesShow(room, me);
  const onAir = room ? onAirOf(room) : [];
  const stage = room?.pro && !producer ? onAir : seated;
  const backstageMe = !!room?.pro && seated.includes(me) && !onAir.includes(me);
  const relayRoom = room?.mode === "relay";
  const listeners = room && !relayRoom ? listenersOf(room) : []; // phone to phone: the list; on the relay, the count and "People here"
  const listening = live.count ?? (room ? listenerCount(room) : 0);
  const full = cap > 0 && listening >= cap;
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [camBusy, setCamBusy] = useState(false);
  // The budget ran out: my camera goes down when the grace ends (the server takes it down then too).
  const graceUntil = hostLive?.graceUntil ?? null;
  useEffect(() => {
    if (!graceUntil || !myCam) return;
    const t = setTimeout(() => void liveRef.current.stopVideo().catch(() => {}), Math.max(0, Date.parse(graceUntil) - Date.now()));
    return () => clearTimeout(t);
  }, [graceUntil, myCam]);
  // Hands: over the socket; while it's down, the ones the worker reported (on the host's beat) with any raised through the server.
  const liveHands = live.hands ?? (edgeHands ? { ...edgeHands, ...Object.fromEntries(Object.entries(room?.handInfo ?? {}).filter(([u]) => room?.hands?.[u]).map(([u, h]) => [u, { ...h, at: room!.hands[u] }])) } : null);
  const who = (u: string) => room?.joined[u] ?? liveHands?.[u] ?? room?.handInfo?.[u];
  const hands = liveHands ? Object.entries(liveHands).filter(([u]) => !seated.includes(u)).map(([u, h]) => [u, h.at] as [string, string]).sort((a, b) => a[1].localeCompare(b[1]))
    : room ? Object.entries(room.hands ?? {}).filter(([u]) => (relayRoom ? !seated.includes(u) && !!room.handInfo?.[u] : listeners.includes(u))).sort((a, b) => a[1].localeCompare(b[1])) : [];
  const handUp = live.hands ? !!live.hands[me] : !!room?.hands?.[me];
  const silenced = !!room && isMicMuted(room, me);
  const toggleMute = () => { if (silenced) return; const m = !muted; userMutedRef.current = m; micRef.current?.getAudioTracks().forEach((t) => { t.enabled = !m; }); setMuted(m); };
  // Automatic subtitles (docs/STUDIO_SUBTITLES.md): while the editor has them on and I am on stage with mine on, my own microphone
  // is written down on this device and my lines posted to the room. Muting myself is told to the room, so a lone voice has no name.
  const sub = room && studioOn(room) ? studioOf(room).subs : null;
  const onStage = seated.includes(me);
  const subsMine = !!sub?.on && onStage && !sub.off.includes(me) && !silenced;
  const subtitles = useLiveSubtitles({ roomId: id, on: subsMine, micRef, lang: sub?.lang ?? "en", say: (text, ms) => capi("/api/community/rooms", { id, action: "studio", op: "say", text, ms }) });
  const toldQuiet = !!sub?.quiet.includes(me);
  useEffect(() => {
    if (!sub?.on || !onStage || toldQuiet === muted) return;
    capi("/api/community/rooms", { id, action: "studio", op: "mymic", quiet: muted }).catch(() => {});
  }, [sub?.on, onStage, toldQuiet, muted, id]);
  const [cc, setCc] = useState(true);
  useEffect(() => { setCc(tidyPrefs().cc); }, []);
  // Live mode.
  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(""), 3000); };
  // The stage (lib/rooms.ts "Stage seats"): my permissions (the host all, a moderator what the host ticked), the mode, the seats.
  const perms: ModPerm[] = room ? permsOf(room, me) : [];
  const may = (p: ModPerm) => perms.includes(p);
  const smode: StageMode = room ? stageModeOf(room) : "approve";
  const free = room ? emptySeats(room) : 0;
  const seat = room ? seatAction(room, me) : "none";
  const myInvite = room ? inviteFor(room, me) : null;
  const over = (u: string) => !!room && mayActOn(room, me, u);
  const [modsOpen, setModsOpen] = useState(false);
  const [staff, setStaff] = useState<StaffRow[]>([]);
  const [log, setLog] = useState<ModLogEntry[] | null>(null);
  const askSeat = async () => {
    if (seat === "take") { const r = await act<{ requested?: boolean }>({ action: "seat" }, "seat"); if (r?.requested) flash("Your request went to the host: in teen mode, the host or a moderator lets you up."); }
    else if (seat === "request" && !handUp) { if (!live.raise(true)) await act({ action: "hand", up: true }); }
  };
  const unconsented = (u: string) => !!room?.recording?.on && !!room.speakers.includes(u) && !room.consent?.[u];
  // A host's or moderator's menu on a speaker: only the controls they hold, never on the host or a moderator with as much say.
  const speakerActions = (u: string) => {
    if (!room || u === me || !over(u)) return [];
    const out: { label: string; run: () => void }[] = [];
    if (may("mic")) out.push(isMicMuted(room, u) ? { label: "Turn mic back on", run: () => void act({ action: "mic", uid: u, on: false }, u) } : { label: "Turn mic off", run: () => void act({ action: "mic", uid: u, on: true }, u) });
    if (may("camera") && room.videoOn?.[u]) out.push({ label: "Camera off", run: () => void act({ action: "camoff", uid: u }, u) });
    if (may("consent") && unconsented(u)) out.push({ label: "Remind to agree", run: () => void act({ action: "consentask", uid: u }, u) });
    if (may("down") || (may("consent") && unconsented(u))) out.push({ label: "Bring down", run: () => void act({ action: "speaker", uid: u, on: false }, u) });
    if (may("ban")) out.push({ label: "Remove from live", run: () => { if (confirm(`Remove ${room.joined[u]?.name ?? "them"} from this live?`)) void act({ action: "ban", uid: u }, u); } });
    return out;
  };
  const listenerActions = (u: string, name: string) => {
    if (!room || u === me || !over(u)) return [];
    const out: { label: string; run: () => void }[] = [];
    if (may("invite")) out.push({ label: "Invite on stage", run: () => void act<{ invited?: boolean }>({ action: "invite", uid: u }, u).then((r) => { if (r?.invited) flash(`Invitation sent to ${name}.`); }) });
    if (may("ban")) out.push({ label: "Remove from live", run: () => { if (confirm(`Remove ${name} from this live?`)) void act({ action: "ban", uid: u }, u); } });
    return out;
  };
  const openMods = async () => {
    setModsOpen(true);
    if (room) capi<{ staff?: StaffRow[] }>(`/api/community/rooms?cid=${room.cid}`).then((d) => setStaff(d.staff ?? [])).catch(() => {});
  };
  const mayVideo = !!room && relayRoom && videoCfg.on && canVideo(room, me, { videoOn: 1 });
  const videoUp = !!room && anyVideo(room);
  const toggleVideo = async () => {
    setCamBusy(true);
    try { if (myCam) await liveRef.current.stopVideo(); else await liveRef.current.startVideo(); }
    catch (e) { flash(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? "Allow the camera to turn video on." : e instanceof Error ? e.message : "Couldn't turn video on."); }
    finally { setCamBusy(false); }
  };
  const flipCamera = async () => {
    setCamBusy(true);
    try { await liveRef.current.flip(); }
    catch (e) { flash(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? "Allow the camera to switch it." : "Couldn't switch the camera."); }
    finally { setCamBusy(false); }
  };
  // Notes Live Studio: my screen in place of my camera, on the same video track (one or the other at a time).
  const toggleScreen = async () => {
    setCamBusy(true);
    try {
      if (myCam) await liveRef.current.stopVideo();
      if (!myScreen) await liveRef.current.startVideo(true);
    } catch (e) { flash(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? "Sharing was cancelled." : e instanceof Error ? e.message : "Couldn't share the screen."); }
    finally { setCamBusy(false); }
  };
  // Every camera down: mine, and the speakers' (by taking back their permission to use video).
  const backToAudio = async () => {
    if (myCam) await liveRef.current.stopVideo().catch(() => {});
    if (room?.stageVideo && room.speakers.some((u) => room.videoOn?.[u])) await act({ action: "stagevideo", on: false });
  };
  const toggleAudioOnly = () => {
    const a = !audioOnly; audioOnlyRef.current = a; setAudioOnly(a);
    try { localStorage.setItem(AUDIO_ONLY_KEY, a ? "1" : "0"); } catch { /* remembered for this visit only */ }
    liveRef.current.resync();
  };

  // My picture, 480p or 720p (lib/picture-size.ts): wantBig is what I chose, or what my connection suggests; sharpView is what I'm getting. When
  // everyone is put on 480p the picture carries on in the small size, and 720p comes back by itself, not for all in the same second.
  const canSharp = room?.sharp?.size === "online" && relayRoom && videoUp && !audioOnly && role === "listener";
  const saving = canSharp && !!room?.saver;
  const [wantBig, setWantBig] = useState(false);
  useEffect(() => {
    let stored: string | null = null;
    try { stored = localStorage.getItem(VIEW_KEY); } catch { /* private window */ }
    setWantBig(startsBig(stored, (navigator as unknown as { connection?: NetLike }).connection));
  }, []);
  const getBig = useRef(async (on: boolean) => { void on; });
  getBig.current = async (on: boolean) => {
    if (!on && sharpRef.current) { sharpRef.current = false; setSharpView(false); liveRef.current.resync(); }
    const got = await capi<{ on: boolean }>("/api/community/rooms", { action: "sharp", op: "view", id, on }).catch(() => ({ on: false }));
    if (sharpRef.current !== got.on) { sharpRef.current = got.on; setSharpView(got.on); liveRef.current.resync(); }
  };
  const setSharp = (on: boolean) => {
    try { localStorage.setItem(VIEW_KEY, on ? "720" : "480"); } catch { /* private window */ }
    setWantBig(on);
    if (on && saving) flash(SAVER_TEXT);
  };
  weakRef.current = () => { setWantBig(false); flash("Your connection is having trouble with 720p, so you're on 480p. You can switch back."); };
  const wasSaving = useRef(false);
  useEffect(() => {
    if (!canSharp || !wantBig || saving) {
      if (saving) wasSaving.current = true;
      if (sharpRef.current) void getBig.current(false);
      return;
    }
    const first = setTimeout(() => void getBig.current(true), wasSaving.current ? Math.random() * 60_000 : 0);
    wasSaving.current = false;
    const t = setInterval(() => void getBig.current(true), SEAT_BEAT_MS);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [canSharp, wantBig, saving, id]);
  // What the person sending is told: their size, what it uses, and that 480p can still go on air.
  const usual = videoCfg.kbps || undefined;
  const sending = !!room?.sharp && !!myCam && !myScreen && mySize ? {
    size: mySize, held: room.sharpSeats?.[me] === false, onHold: (on: boolean) => void act({ action: "sharp", op: "seat", uid: me, on: !on }, "hold"),
    text: sendingText(mySize, room.sharpSeats?.[me] === false, usual),
  } : null;

  // What both views show: the stage's sound, the moderators sheet, an invitation to the stage, the recording question, the share sheet.
  const reelOn = !!room?.pro && role === "listener" && !!reelAt(studioOf(room).reel); // quiet hours: the saved moments' own sound, not the stage's
  const audios = Object.entries(streams).map(([u, s]) => <RemoteAudio key={u} stream={s} muted={hush.on || reelOn || u === hush.seat || (!!room && isMicMuted(room, u))} volume={room?.pro ? gainOf(mixOf(room), u) : 1} />);
  const modSheet = (modsOpen && room && (
        <ModSheet staff={staff} busy={busy === "mods"} onClose={() => setModsOpen(false)}
          value={Object.entries(room.mods ?? {}).map(([u, m]) => ({ who: u, name: m.name, avatar: m.avatar, perms: m.perms ?? [] }))}
          onSave={(l) => void act({ action: "mods", mods: l.map((m) => ({ who: m.who, perms: m.perms })) }, "mods").then((r) => { if (r) setModsOpen(false); })} />
      ));
  // Back from stepping away: how long, and the mic and camera are off until they tap (the sample, 25 Dec 2026).
  const welcomeCard = (room && back !== null && role === "host" && (
        <div data-welcome-back className="mx-5 mb-3 rounded-2xl bg-white p-4 text-ink shadow-2xl" role="dialog" aria-label="Welcome back">
          <p className="font-ui text-base font-bold">Welcome back 👋</p>
          <p className="mt-1 text-sm text-ink/75">You were away for {Math.max(1, Math.round(back / 60_000))} minute{Math.round(back / 60_000) > 1 ? "s" : ""}. Your mic and camera are off here: tap to turn them on.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={() => { if (muted) toggleMute(); setBack(null); backRef.current = false; }} className="flex-1 rounded-full bg-ink px-4 py-2.5 font-ui text-sm font-bold text-white">🎙 Mic on</button>
            {mode === "relay" && videoCfg.on && <button type="button" onClick={() => { if (muted) toggleMute(); void liveRef.current.startVideo(); setBack(null); backRef.current = false; }} className="flex-1 rounded-full bg-crimson px-4 py-2.5 font-ui text-sm font-bold text-white">📷 Camera on</button>}
            <button type="button" onClick={() => { setBack(null); backRef.current = false; }} className="rounded-full px-3 py-2.5 font-ui text-xs text-ink/60">Not yet</button>
          </div>
        </div>
      ));
  // Viewers while the host has stepped away: their picture stays, with this line (lib/rooms.ts RoomDoc.away).
  // Media Studio Pro: waiting backstage, the producer sees and hears this person; viewers don't, until they're taken on air.
  const awayNote = backstageMe && !producer ? "You're backstage: the producer can see and hear you. Viewers see you once you're put on air."
    : room?.away && role !== "host" ? `${room.hostName || "The host"} stepped away · back soon` : "";
  const inviteCard = (room && myInvite && role === "listener" && (
        <div className="mx-5 mb-3 rounded-2xl bg-white/[0.1] p-4" role="alertdialog" aria-label="Invitation to the stage">
          <p className="font-ui text-sm font-bold">🎙 {myInvite.byName} invited you on stage</p>
          <p className="mt-1 text-xs text-white/70">{isRecorded(room) ? "This live is recorded: you'll be asked to agree before your mic goes on." : "Your mic goes on when you come up; you can mute it any time."}</p>
          {myAway && <p data-away-invite className="mt-1 text-xs text-white/70">Your own live keeps going while you&apos;re here, with your picture showing and your mic off, so your camera and mic are free to use here.</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy === "invited"} onClick={() => act({ action: "invited", yes: true }, "invited")} className="rounded-full bg-white px-4 py-2 font-ui text-xs font-bold text-ink">Come up</button>
            <button type="button" onClick={() => act({ action: "invited", yes: false })} className="rounded-full bg-white/10 px-4 py-2 font-ui text-xs hover:bg-white/20">Not now</button>
          </div>
        </div>
      ));
  const consentCard = (room && recordingPrompt(room, me) === "consent" && (
        <div className="mx-5 mb-3 rounded-2xl bg-white/[0.08] p-4" role="alertdialog" aria-label={RECORDING_NOTICE}>
          <p className="font-ui text-sm font-bold">{RECORDING_NOTICE}</p>
          {room.consentAsk?.[me] && <p className="mt-1 text-xs font-semibold text-[#FFB4A2]">A moderator is waiting for your answer.</p>}
          <p className="mt-1 text-xs text-white/70">You&apos;re on stage. If you speak, your voice is in the recording, which the host may publish as a replay. <a href={RECORDING_HELP} target="_blank" rel="noreferrer" className="underline">More</a></p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" disabled={busy === "consent"} onClick={() => act({ action: "consent" }, "consent")} className="rounded-full bg-white px-4 py-2 font-ui text-xs font-bold text-ink">I agree, turn my mic on</button>
            <button type="button" onClick={() => act({ action: "speaker", uid: me, on: false })} className="rounded-full bg-white/10 px-4 py-2 font-ui text-xs hover:bg-white/20">Back to listening</button>
          </div>
        </div>
      ));
  const shareMenu = sharing && <ShareMenu shareRef={null} url={creatorLink(typeof window === "undefined" ? livePath : `${window.location.origin}${livePath}`, liveHost)} title={room?.title ?? "Live on #NotesApp"} onClose={() => setSharing(false)} onShared={() => void act({ action: "event", kind: "share" })} />;
  const subsBar = sub?.on && (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-white/[0.06] px-3 py-2 text-xs text-white/75">
      {onStage ? (
        <span className="min-w-0 flex-1">
          {sub.off.includes(me) ? "Your subtitles are off." : silenced ? "Your microphone is off, so you aren't subtitled." : subtitles.error ? subtitles.error : <>💬 <b className="text-white">Your words are being subtitled.</b> Only your own microphone, a few seconds behind. Nothing is kept.</>}
        </span>
      ) : <span className="min-w-0 flex-1">Subtitles are automatic. They can be a few seconds late and may have mistakes.</span>}
      {onStage && !silenced && <button type="button" onClick={() => void act({ action: "studio", op: "mysubs", off: !sub.off.includes(me) })} className="shrink-0 rounded-full border border-white/40 px-3 py-1 font-ui font-bold text-white">{sub.off.includes(me) ? "Turn mine on" : "Turn mine off"}</button>}
      <button type="button" onClick={() => { setCc(!cc); saveTidyPrefs({ cc: !cc }); }} aria-pressed={cc} aria-label={cc ? "Hide subtitles on my screen" : "Show subtitles on my screen"} className={`shrink-0 rounded-full px-3 py-1 font-ui font-extrabold ${cc ? "bg-white text-ink" : "border border-white/40 text-white/60 line-through"}`}>CC</button>
    </div>
  );

  // ── Media Live Studio PRO (components/studio/StudioShell.tsx) ──
  // The studio view, StreamYard's way round: the programme in the middle, layouts under it, backstage, the controls, and the sidebar.
  // Who sees it: the host (also while the studio is off, as a preview with Go live with studio), and while it's on, editors ("studio")
  // and moderators who put comments on air ("onair"). Everyone else keeps the room as it was; the server still checks every step.
  const [classic, setClassic] = useState(false); // Notes Live feed: "Full room view" (before any early return: hooks keep their order)
  // A ClockIt-Na live's popularity and fans (components/lives/LivePopularity.tsx) on this screen and in the studio; the feed's player has its own.
  const corners = usePopCorners({ id, on: !!room?.profile && !room.profile.meetingId && onClockit(room.profile) && room.status === "live" && (skin !== "feed" || role !== "listener" || classic), host: room?.hostName ?? "", username: room?.profile?.hostUsername ?? "", crew: role !== "listener", isHost: role === "host", float: "page" });
  // ClockIt-Na live wars (components/lives/LiveWars.tsx): the host's Start a round sheet, and the side a viewer chose to gift.
  const [battleSetup, setBattleSetup] = useState(false);
  const [battleGift, setBattleGift] = useState<Parameters<BattleGiftTo>[0] | null>(null);
  // Stream a game (components/lives/LiveGames.tsx): the host's game sheet. A canvas game the host plays goes out as their video
  // (GameCapture), in place of their camera; stopping it brings nothing back on by itself (they turn the camera on as usual).
  const [gameSheet, setGameSheet] = useState(false);
  const gameStream = async (st: MediaStream) => {
    if (myCam) await liveRef.current.stopVideo();
    await liveRef.current.startVideo(st);
  };
  const stopGame = () => { void liveRef.current.stopVideo().catch(() => {}); void act({ action: "game", op: "stop" }); };
  const capture = role === "host" && room?.game?.how === "video" && room.status === "live"
    ? <GameCapture room={room} me={me} canVideo={!!mayVideo} onStream={gameStream} onStop={stopGame} /> : null;
  const deskOn = !!room && studioOn(room);
  const desk = useDesk((body) => act(body, "studio"), flash, { offAir: !deskOn, host: role === "host" });
  const mayDesk = role === "host" || may("studio") || may("onair");
  // Media Studio Pro: the producer's next shot, on their own screen only, until Take (components/studio/ProgramDesk.tsx).
  const [nextShot, setNextShot] = useState<string[] | null>(null);
  const [pvLayout, setPvLayout] = useState<StudioLayout | null>(null);
  const [camLink, setCamLink] = useState(""); // the producer's phone-camera QR (components/studio/PhoneCameras.tsx)
  // A phone that opened the live from a producer's QR code (?cam=): take the camera seat once, then turn the camera on.
  const camTried = useRef(false);
  useEffect(() => {
    if (!room?.pro || room.status !== "live" || camTried.current || typeof window === "undefined") return;
    const code = new URLSearchParams(window.location.search).get("cam");
    if (!code) return;
    camTried.current = true;
    if (room.hostUid === me) return;
    void act({ action: "camjoin", code }, "cam");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.pro, room?.status]);
  const cameraSeat = !!room && isCameraSeat(room, me) && role === "speaker";
  // A caller a producer brought in (lib/studio-crew.ts): they get their own simple screen, and their camera follows how they chose to come in.
  const caller = role === "speaker" && !producer && !cameraSeat ? room?.callers?.[me] ?? null : null;
  const callerCam = !!caller && wantsCam(caller.want) && mayVideo && recordingPrompt(room!, me) !== "consent";
  useEffect(() => {
    if (!caller) return;
    if (callerCam && !myCam && !camBusy) void toggleVideo();
    if (!wantsCam(caller.want) && myCam) void liveRef.current.stopVideo().catch(() => {});
  // Once for each choice: a camera the producer or the budget took down isn't turned back on by itself.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callerCam, caller?.want]);
  // Extra feeds this screen sends (components/studio/InputFeeds.tsx), and the sheets for them and for the host's team.
  const { feeds, add: addFeed } = useFeeds();
  const [feedSheet, setFeedSheet] = useState(false);
  const [screensOpen, setScreensOpen] = useState(false); // the links to the finished picture (lib/screen-link.ts)
  const [newFeed, setNewFeed] = useState(""), feedShown = useCallback(() => setNewFeed(""), []);
  const crops = useMemo(() => cropsOf(room), [room]);
  const [phoneAs, setPhoneAs] = useState<"camera" | "call">("camera");
  const [crewOpen, setCrewOpen] = useState(false);
  const [freshUpdates, setFreshUpdates] = useState(0);
  const [inTrouble, setInTrouble] = useState<SafetyRow[]>([]);
  // Sync (1C): hold each received camera back so all line up with the latest (holdBack), through the browser's playout delay.
  const mixKey = room?.pro ? JSON.stringify(room.mix ?? null) + onAir.join(",") : "";
  useEffect(() => {
    if (!room?.pro) return;
    const hold = holdBack(mixOf(room), onAir); // backstage isn't sent to viewers, so it doesn't set the wait
    receiversRef.current.forEach((rcv, k) => {
      const uid = k.slice(k.indexOf(":") + 1);
      try { (rcv as RTCRtpReceiver & { jitterBufferTarget?: number }).jitterBufferTarget = hold[uid] ?? 0; } catch { /* not supported: plays as it comes */ }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mixKey, videos, streams]);
  // My own delay to the relay, reported every 20 seconds while I have a seat in a Pro live (the server writes only real changes).
  useEffect(() => {
    if (!room?.pro || !seated.includes(me) || room.status !== "live") return;
    const t = setInterval(async () => {
      const pc = rpcRef.current;
      if (!pc) return;
      let rtt: number | null = null;
      (await pc.getStats().catch(() => new Map())).forEach((s: { type?: string; roundTripTime?: number; kind?: string }) => {
        if (s.type === "remote-inbound-rtp" && typeof s.roundTripTime === "number" && (rtt === null || s.kind === "video")) rtt = s.roundTripTime;
      });
      const ms = latencyFrom(rtt);
      if (ms !== null) void capi("/api/community/rooms", { id, action: "mix", op: "lat", ms }).catch(() => {});
    }, 20_000);
    return () => clearInterval(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.pro, room?.status, seated.includes(me)]);
  const showShell = !!room && mayDesk && (deskOn || role === "host") && (shellPref ?? deskOn);
  // Talkback (lib/talkback.ts): the voices talking to me play here (never mixed or recorded); a team member who isn't producing sees who is
  // talking, the producer's cue and Hold to answer; producers have the Talkback tab instead.
  const teamTalk = !!room?.pro && room.status === "live" && inTeam(room, me);
  const talkName = (u: string) => (room?.camLabels?.[u]?.label || room?.joined[u]?.name) ?? (u === room?.hostUid ? room?.hostName ?? "The host" : "Someone");
  const talkPress = async (on: boolean, to: string[] | "all" = "all") => {
    if (on) {
      await talkRef.current.press(true);
      try { await capi("/api/community/rooms", { action: "talk", id, op: "on", to }); }
      catch (e) { await talkRef.current.press(false); throw e; }
    } else {
      await capi("/api/community/rooms", { action: "talk", id, op: "off" }).catch(() => {});
      await talkRef.current.press(false);
    }
  };
  // Every camera's own recording (lib/camera-recordings.ts): this phone records its camera while the producer has it switched on.
  const camRecOn = !!room?.pro && room.status === "live" && !!room.camRec?.on && seated.includes(me);
  const camRec = useCameraRecorder({ roomId: id, active: camRecOn, where: room?.camRec?.where ?? "server", cam: myCam, mic: micRef.current, label: room?.camLabels?.[me]?.label ?? "" });
  const camRecLayer = (camRec.on || camRec.error || camRec.saved) ? (
    <div className="fixed left-3 top-20 z-40 max-w-[16rem] rounded-xl bg-black/70 px-3 py-2 font-ui text-[11px] text-white backdrop-blur" role="status" data-camrec>
      {camRec.on && <p><span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-[#E5122F]" />Recording {camRec.where === "server" ? "to our server" : "on this phone"} · {gb(camRec.bytes)}</p>}
      {camRec.error && <p className="mt-0.5 text-[#FF8A8A]">{camRec.error}</p>}
      {camRec.saved && <p className="mt-0.5">Your recording is ready. <a href={camRec.saved.url} download={camRec.saved.name} className="font-bold underline">Save it to this phone</a> · <button type="button" onClick={camRec.dismiss} className="underline">Close</button></p>}
    </div>
  ) : null;
  const talkingIn = teamTalk && room ? talkingTo(room, me) : [];
  const myCue = teamTalk && room ? cueFor(room, me) : null;
  const talkLayer = teamTalk && room ? (
    <>
      {camRecLayer}
      {Object.entries(talkStreams).filter(([u]) => talkingIn.some((t) => t.from === u)).map(([u, s]) => <RemoteAudio key={`talk-${u}`} stream={s} />)}
      {!producesShow(room, me) && <TalkbackOverlay voice={room.mode === "relay"} cueFrom={myCue ? talkName(myCue.by) : ""} cue={myCue}
        talking={talkingIn[0] ? { name: talkName(talkingIn[0].from), toAll: talkingIn[0].to.length > 1 } : null}
        onAnswer={(on) => talkPress(on)} onAck={() => void capi("/api/community/rooms", { action: "talk", id, op: "ack" }).catch(() => {})} />}
    </>
  ) : null;
  // A camera-only seat: the phone's own picture and a few buttons, nothing else (no programme sound, so phones in one hall don't howl).
  if (cameraSeat && room) {
    return <><CameraSeat title={room.title ?? title ?? "the live"} onAir={onAir.includes(me)} stream={myCam} mirror={mirrorSelf(facing, false)} muted={muted || silenced}
      busy={camBusy} canFlip={canFlip} facing={facing} onCamera={() => void toggleVideo()} onMute={toggleMute} onFlip={() => void flipCamera()}
      onLeave={() => void act({ action: "speaker", uid: me, on: false })} note={note || (silenced ? "The producer turned your mic off." : "")} sending={sending} />{talkLayer}</>;
  }
  if (caller && room) {
    return (
      <>
        <CallerSeat centre={caller.centre} title={room.title ?? title ?? "the live"} onAir={onAir.includes(me)} want={caller.want} stream={myCam} mirror={mirrorSelf(facing, myScreen)} muted={muted} silenced={silenced} busy={camBusy || busy === "want"} canFlip={canFlip} note={note} recorded={isRecorded(room)} sending={sending}
          dock={room.line?.safety ? <CallerSafety roomId={id} recorded={isRecorded(room)} stopHere={() => { userMutedRef.current = true; micRef.current?.getAudioTracks().forEach((t) => { t.enabled = false; }); setMuted(true); void liveRef.current.stopVideo().catch(() => {}); }} /> : undefined}
          onWant={(want) => void act({ action: "caller_want", want }, "want")} onMute={toggleMute} onFlip={() => void flipCamera()} onLeave={() => void act({ action: "speaker", uid: me, on: false })}
          onUpdate={async (text, photo) => { await capi("/api/studio/crew", { action: "update", id, text, photo }); flash("Your update went to the producers."); }}>
          {consentCard && <div className="absolute inset-x-0 bottom-24 z-10 mx-auto max-w-md rounded-2xl bg-ink/95 pt-3">{consentCard}</div>}
        </CallerSeat>
        {audios}
        {talkLayer}
      </>
    );
  }
  // Viewers of a Media Studio Pro live: Call in, their place in the line, and updates to the producers.
  const callIn = room?.pro && room.status === "live" && role === "listener" && !producer ? <CallInLayer roomId={id} title={room.title ?? title ?? "the live"} line={room.line} flash={flash} onAir={onAir} recorded={isRecorded(room)} onHush={(on, seat) => setHush({ on, seat })} /> : null;
  if (showShell && room) {
    const studio = studioOf(room);
    const canEdit = may("studio");
    const nameOf = (u: string) => room.joined[u]?.name ?? (u === room.hostUid ? room.hostName : "Guest");
    const guestLink = creatorLink(typeof window === "undefined" ? livePath : `${window.location.origin}${livePath}`, liveHost);
    const invite = async () => {
      try { await navigator.clipboard.writeText(guestLink); flash("Guest link copied. Guests open it and ask for a seat; you add them to the stage."); }
      catch { setSharing(true); }
    };
    const focusUid = studio.focus || room.hostUid;
    const pro = !!room.pro && canEdit;
    const pv = (nextShot ?? onAir).filter((u) => seated.includes(u));
    const newCam = async (as: "camera" | "call" = phoneAs) => {
      setPhoneAs(as);
      const r = await act<{ code: string }>({ action: "camcode" }, "cam");
      if (r?.code) setCamLink(`${window.location.origin}${livePath}${livePath.includes("?") ? "&" : "?"}cam=${encodeURIComponent(r.code)}`);
    };
    const take = async (uids: string[], layout?: StudioLayout) => {
      if (await desk.run("take", { op: "take", uids, ...(layout ? { layout } : {}) })) { setNextShot(null); setPvLayout(null); }
    };
    const focusing = deskOn && ["solo", "spotlight", "pip", "quarter"].includes(studio.layout) && stage.length > 1;
    // Beside another report, for a camera that would look soft across the whole screen (lib/picture-size.ts): side by side, or in a quarter.
    const besideWhom = (u: string) => [studio.screen, focusUid, ...onAir].find((x) => !!x && x !== u && onAir.includes(x));
    const showBeside = async (u: string, layout: "auto" | "quarter") => {
      const lead = besideWhom(u);
      if (!lead) return;
      if (layout === "quarter" && focusUid !== lead) await desk.set("focus", { focus: lead });
      if (layout === "auto" && studio.focus) await desk.set("focus", { focus: "" });
      await take([lead, u], layout);
    };
    // A feed from an app says nothing about itself, so its size is read from the picture that arrives.
    const sizeOf = (u: string) => {
      if (!room.sharp || !room.videoOn?.[u]) return undefined;
      const t = room.inputs?.[u] ? videos[u]?.getVideoTracks()[0]?.getSettings() : undefined;
      return room.camSize?.[u] ?? camSizeOf(t?.width ?? 0, t?.height ?? 0) ?? undefined;
    };
    const people: BackstagePerson[] = [
      ...stage.map((u): BackstagePerson => {
        const removeAction = u !== me && may("down") && over(u);
        const primary = u === me && role === "speaker" ? { label: "Leave the stage", run: () => void act({ action: "speaker", uid: me, on: false }) }
          : removeAction ? { label: "Remove from stage", run: () => void act({ action: "speaker", uid: u, on: false }, u) } : undefined;
        return {
          uid: u, name: u === me ? `${nameOf(u)} (you)` : nameOf(u), avatar: room.joined[u]?.avatar ?? "",
          stream: u === me ? myCam : audioOnly ? null : videos[u] ?? null, mirror: u === me && mirrorSelf(facing, myScreen),
          onStage: !room.pro || onAir.includes(u), badge: room.pro ? (onAir.includes(u) ? "On air" : pv.includes(u) ? "In preview" : "Backstage") : u === room.hostUid ? "Host" : isRoomMod(room, u) ? "Moderator" : "Speaker", micOff: isMicMuted(room, u),
          talking: !!levels[u] && !isMicMuted(room, u), size: producer ? sizeOf(u) : undefined, focus: focusing && focusUid === u, busy: busy === u, primary,
          ...(pro ? { label: room.camLabels?.[u]?.label, added: clock(room.cams?.[u] ?? room.joined[u]?.at) } : {}),
          actions: [
            ...(pro ? (pv.includes(u) ? [{ label: "Remove from preview", run: () => setNextShot(pv.filter((x) => x !== u)) }]
              : pv.length < PRO_ON_AIR_MAX ? [{ label: "Add to preview", run: () => setNextShot([...pv, u]) }] : []) : []),
            ...(pro ? (onAir.includes(u) ? [{ label: "Take off air now", run: () => void take(onAir.filter((x) => x !== u)) }]
              : onAir.length < PRO_ON_AIR_MAX ? [{ label: "Put on air now", run: () => void take([...onAir, u]) }] : []) : []),
            ...(pro && deskOn && besideWhom(u) ? [{ label: `Side by side with ${nameOf(besideWhom(u)!)}`, run: () => void showBeside(u, "auto") }, { label: `Quarter inset on ${nameOf(besideWhom(u)!)}`, run: () => void showBeside(u, "quarter") }] : []),
            ...(canEdit && deskOn && stage.length > 1 ? [{ label: "Put in focus", run: () => void desk.set("focus", { focus: u === room.hostUid ? "" : u }) }] : []),
            ...(pro ? [{ label: room.camLabels?.[u] ? "Change this camera's label" : "Label this camera", run: () => {
              const v = window.prompt("A label only your team sees, e.g. Camera 2 · Couple", room.camLabels?.[u]?.label ?? "");
              if (v !== null) void desk.run("label", { op: "label", uid: u, label: v });
            } }] : []),
            ...(room.sharp && producer && !room.inputs?.[u] ? [{ label: room.sharpSeats?.[u] === false ? "Let this camera send 720p" : "Hold this camera at 480p", run: () => void act({ action: "sharp", op: "seat", uid: u, on: room.sharpSeats?.[u] === false }, u) }] : []),
            ...(canEdit && deskOn && !pro ? [{ label: "Name in the lower third", run: () => void desk.set("lower", { lower: { name: nameOf(u), on: true } }) }] : []),
            ...speakerActions(u).filter((a) => !(removeAction && a.label === "Bring down")).map((a) => ({ ...a, label: a.label === "Bring down" ? "Remove from stage" : a.label, danger: /Bring down|Remove/.test(a.label) })),
          ],
        };
      }),
      ...(may("approve") ? hands.map(([u]): BackstagePerson => ({
        uid: u, name: who(u)?.name ?? "Someone", avatar: who(u)?.avatar ?? "", stream: null, onStage: false, waiting: "Hand up", badge: "Asked to come on stage", busy: busy === u,
        primary: { label: "Add to stage", run: () => void act({ action: "speaker", uid: u, on: true }, u) },
        actions: [{ label: "Add to stage", run: () => void act({ action: "speaker", uid: u, on: true }, u) }, { label: "Decline", run: () => void act({ action: "decline", uid: u }, u), danger: true }],
      })) : []),
    ];
    const camOn = !!myCam && !myScreen;
    const camClick = async () => {
      if (!myScreen) return toggleVideo();
      setCamBusy(true); // from my screen back to my camera
      try { await liveRef.current.stopVideo(); await liveRef.current.startVideo(); }
      catch (e) { flash(e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message) ? "Allow the camera to turn video on." : e instanceof Error ? e.message : "Couldn't turn video on."); }
      finally { setCamBusy(false); }
    };
    const controls: Control[] = [
      ...(role !== "listener"
        ? [{ id: "mic", label: muted || silenced ? "Unmute" : "Mic", icon: muted || silenced ? "micOff" : "mic", off: muted || silenced, pressed: muted || silenced, disabled: silenced, tip: silenced ? "Your mic was turned off by the host" : muted ? "Turn your microphone on" : "Mute your microphone", onClick: toggleMute }]
        : handUp ? [{ id: "seat", label: "Cancel", icon: "minus", active: true, tip: "Cancel your request for a seat", onClick: () => { if (!live.raise(false)) void act({ action: "hand", up: false }); } }]
        : seat !== "none" ? [{ id: "seat", label: seat === "take" ? "Take seat" : "Ask seat", icon: "plus", tip: seat === "take" ? "Take a seat on stage" : "Ask for a seat on stage", disabled: busy === "seat", onClick: () => void askSeat() }]
        : []),
      ...(mayVideo ? [{ id: "cam", label: camOn ? "Cam" : "Cam off", icon: camOn ? "cam" : "camOff", off: !camOn, pressed: camOn, disabled: camBusy, tip: camOn ? "Turn your camera off" : "Turn your camera on", onClick: () => void camClick() }] : []),
      ...(camOn && canFlip ? [{ id: "flip", label: facing === "user" ? "Back cam" : "Front cam", icon: "flip", disabled: camBusy, tip: facing === "user" ? "Switch to the back camera" : "Switch to the front camera", onClick: () => void flipCamera() }] : []),
      ...(mayVideo && deskOn && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia
        ? [{ id: "screen", label: myScreen ? "Stop share" : "Share", icon: "screen", active: myScreen, pressed: myScreen, disabled: camBusy, tip: myScreen ? "Stop sharing your screen" : "Share your screen", onClick: () => void toggleScreen() }] : []),
      { id: "invite", label: "Invite", icon: "invite", tip: "Copy the guest link", onClick: () => void invite() },
      ...(pro ? [{ id: "phonecam", label: "Phone", icon: "cam", tip: "Add a phone camera with a QR code", onClick: () => void newCam("camera") }] : []),
      ...(pro && relayRoom ? [{ id: "feed", label: "Add feed", icon: "plus", tip: "A WhatsApp call, a drone's screen, a phone line or this computer's sound", onClick: () => setFeedSheet(true) }] : []),
      ...(pro && relayRoom && producer ? [{ id: "screens", label: "Screens", icon: "screen", tip: "The finished picture for an LED screen or OBS", onClick: () => setScreensOpen(true) }] : []),
      { id: "settings", label: "Settings", icon: "settings", expanded: settingsOpen, tip: "Studio settings", onClick: () => setSettingsOpen(true) },
      { id: "leave", label: "Leave", icon: "leave", danger: true, tip: "Leave the studio and the live", onClick: () => leaveRef.current() },
    ];
    const locked = !deskOn;
    const noDesk = <EmptyNote icon="lock" title="The host and editors run this">Ask the host to name you an editor (the <b>Editor</b> preset) to change the graphics.</EmptyNote>;
    const music = role === "host" && (
      <div className="m-3 mt-0 rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs">
        <p className="font-ui text-sm font-bold">Music · NotesApp Sounds</p>
        <p className="mt-0.5 text-white/55">Plays through your mic to everyone here{isRecorded(room) ? " and into the recording" : ""}. Your mute button mutes only your voice.</p>
        <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
          {songs.map((s) => (
            <li key={s.id} className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={s.cover} alt="" className="h-9 w-9 rounded-lg object-cover" />
              <span className="min-w-0 flex-1"><b className="block truncate font-ui text-sm">{s.title}</b><span className="text-white/60">{s.artist}</span></span>
              {songOn === s.id
                ? <button type="button" onClick={() => songRef.current.stop()} className={`rounded-full bg-white px-3 py-1.5 font-ui font-bold text-ink ${ring}`}>■ Stop</button>
                : <button type="button" onClick={() => { if (!songRef.current.play(s.id)) flash("Music plays once your mic is on."); }} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20 ${ring}`}>▶ Play</button>}
            </li>
          ))}
        </ul>
        <label className="mt-2 flex items-center gap-2 text-white/70">Music volume
          <input type="range" min={0} max={100} value={Math.round(songVol * 100)} onChange={(e) => { const v = Number(e.target.value) / 100; setSongVol(v); songRef.current.volume(v); }} className="w-40 accent-white" aria-label="Music volume" /></label>
      </div>
    );
    const quiet = (uid: string, b: Record<string, unknown>) => capi("/api/studio/crew", { action: "quiet", id, uid, ...b }).then(() => true).catch((e) => { flash(e instanceof Error ? e.message : "It didn't send."); return false; });
    const notices = [
      inTrouble.length > 0 && <DangerBanner key="danger" rows={inTrouble} onSend={(uid, text) => quiet(uid, { text })} onSeen={(uid) => void quiet(uid, { seen: true }).then((ok) => { if (ok) setInTrouble((l) => l.filter((x) => x.uid !== uid)); })} />,
      note && <p key="note" className="rounded-lg bg-white/10 px-3 py-2 text-xs" role="status">{note}</p>,
      role === "host" && prompt && !(prompt.kind === "drop" && myCam) && !(prompt.kind !== "drop" && !videoUp) && (
        <div key="prompt" className="flex flex-wrap items-center gap-2 rounded-lg bg-[#FFB4A2]/15 px-3 py-2" role="status">
          <p className="min-w-0 flex-1 text-xs">{prompt.text}</p>
          {prompt.kind === "drop" && <button type="button" disabled={camBusy} onClick={() => { setPrompt(null); void toggleVideo(); }} className="rounded-full bg-white px-3 py-1 font-ui text-xs font-bold text-ink">Turn video on</button>}
          {prompt.kind !== "drop" && <button type="button" disabled={camBusy} onClick={() => { setPrompt(null); void backToAudio(); }} className="rounded-full bg-white px-3 py-1 font-ui text-xs font-bold text-ink">{prompt.kind === "budget" ? "Turn video off now" : "Back to audio"}</button>}
          {prompt.kind !== "budget" && <button type="button" onClick={() => setPrompt(null)} className="text-xs text-white/60 underline">{prompt.kind === "drop" ? "Not now" : "Keep video"}</button>}
        </div>
      ),
      role === "host" && room.recording?.status === "failed" && <p key="rec" className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-xs text-[#FFB4A2]" role="status">{room.recording.why}</p>,
      role === "host" && room.note && <p key="rnote" className="rounded-lg bg-[#E5383B]/15 px-3 py-2 text-xs text-[#FFB4A2]" role="status">{room.note}</p>,
    ].filter(Boolean);
    return (
      <>
      {camLink && <CameraCodeSheet key={phoneAs} startAs={phoneAs} link={camLink} callLink={`${window.location.origin}/studio/device/${encodeURIComponent(id)}?code=${encodeURIComponent(new URL(camLink).searchParams.get("cam") ?? "")}`} seatsLeft={emptySeats(room)} onNew={() => void newCam()} onClose={() => setCamLink("")} />}
        <StudioShell
          title={room.title ?? title ?? "Live"}
          destination={<>
            <span className="flex items-center gap-1"><span className="h-1.5 w-1.5 rounded-full bg-[#35C27A]" />NotesApp Live · {room.communityName || (room.profile ? `@${room.profile.hostUsername}` : room.paid ? "Paid live" : "Live")}</span>
            <span className="rounded-full border border-dashed border-white/25 px-2 py-px text-white/50" title="Sending the same programme to LinkedIn Live is being built">LinkedIn Live · coming soon</span>
            {role === "host" && relayRoom && videoCfg.on && hostLive && <span>🎥 {hostLive.election ? "Election coverage: no limit on video minutes" : hostLive.staffPass ? "Staff test pass: video minutes aren't counted" : hostLive.sharp ? "Approved for 720p: its own hours count, not video minutes" : minutesLeftText(hostLive.minutesLeft)}</span>}
            {room.song && <span className="flex items-center gap-1">♪ <SongTag songId={room.song.id} newTab /></span>}
          </>}
          status={{ live: true, time: duration(secs), viewers: `${listening.toLocaleString("en-GB")} watching`, recording: isRecorded(room) && room.recording?.status === "on" }}
          topExtra={<>
            {corners && <span className="flex items-center gap-2">{corners.left}{corners.right}{corners.sheet}</span>}
            {!deskOn && <span className="rounded-full border border-[#F5B83D]/50 px-2.5 py-1 font-ui text-[11px] font-bold text-[#FFD98A]">Studio preview · graphics off air</span>}
            {!!room.likes && <span className="text-[11px] text-white/60" aria-label={`${room.likes} likes`}>❤️ {room.likes.toLocaleString("en-GB")}</span>}
            <button type="button" onClick={() => void shareLive()} aria-label="Share the live" title="Share the live" className={`rounded-lg bg-white/10 p-2 hover:bg-white/20 ${ring}`}><Icon name="share" className="h-4 w-4" /></button>
          </>}
          primary={!deskOn && role === "host"
            ? <button type="button" disabled={desk.busy === "on"} onClick={() => void desk.run("on", { op: "on", on: true })} className={`rounded-lg bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold shadow-[0_0_0_3px_rgba(229,18,47,0.25)] hover:bg-[#c90f28] disabled:opacity-50 ${ring}`}>Go live with studio</button>
            : may("end") ? <button type="button" onClick={() => { if (confirm("End the broadcast for everyone?")) void act({ action: "end" }); }} className={`rounded-lg bg-[#E5122F] px-4 py-2 font-ui text-sm font-bold hover:bg-[#c90f28] ${ring}`}>End broadcast</button> : undefined}
          notice={notices.length ? <div className="space-y-2">{notices}</div> : undefined}
          stage={<div className="relative">
            <ProgramFrame studio={studio} stage={room.pro ? onAir : stage} hostUid={room.hostUid} me={me} videos={audioOnly ? {} : videos} myCam={myCam} talking={levels} crops={crops}
              person={(u) => ({ name: nameOf(u), avatar: room.joined[u]?.avatar ?? "" })}
              sub={(u) => (u === room.hostUid ? "Host" : isRoomMod(room, u) ? "Moderator" : centreTitle(room.callers?.[u]?.centre) || standbyTitle(room.callers?.[u]?.standby))} badge={(u) => !!room.callers?.[u]?.badge} pro={!!room.pro} reelSound={role === "listener"} hideSubs={!cc} />
            {room.pro && <span className="pointer-events-none absolute right-2 top-2 z-20 rounded bg-[#E5122F] px-1.5 py-0.5 font-ui text-[10px] font-extrabold tracking-wide">PROGRAM</span>}
            {/* Getting ready: what's set shows here only, until the studio goes on air. */}
            {!deskOn && <span className="pointer-events-none absolute left-2 top-2 z-20 rounded bg-[#F5B83D] px-1.5 py-0.5 font-ui text-[10px] font-extrabold tracking-wide text-ink" data-studio-preview>ONLY YOU SEE THIS</span>}
          </div>}
          belowStage={pro || subsBar || (room.profile && role === "host") || room.battle || showsGameStage(room) ? <>
            {pro && <ProgramDesk studio={studio} preview={pv} onAir={onAir} backstage={seated.length - onAir.length} hostUid={room.hostUid} me={me}
              person={(u) => ({ name: nameOf(u), avatar: room.joined[u]?.avatar ?? "" })} videos={audioOnly ? {} : videos} myCam={myCam}
              layout={pvLayout ?? studio.layout} setLayout={setPvLayout} busy={desk.busy === "take"} onTake={() => void take(pv, pvLayout ?? undefined)}
              onClear={() => { setNextShot(null); setPvLayout(null); }} crops={crops} />}
            {pro && <FeedBar feeds={feeds} />}
            {pro && producesShow(room, me) && <AppFeeds roomId={id} room={room} videos={videos} open={newFeed} onOpened={feedShown} flash={flash} />}
            {subsBar}
            {/* Stream a game: the board under the programme (the studio's programme keeps the cameras). */}
            {showsGameStage(room) && <div className="mt-2 rounded-2xl bg-[#101a15] p-3"><GameStage id={id} room={room} me={me} videos={audioOnly ? {} : videos} myCam={myCam} onSetup={role === "host" ? () => setGameSheet(true) : undefined} /></div>}
            {room.profile && role === "host" && !room.game && <button type="button" onClick={() => setGameSheet(true)} className="ml-2 mt-2 rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-white/20" data-stream-game>🎮 Stream a game</button>}
            {/* ClockIt-Na live wars (components/lives/LiveWars.tsx): the bar under the programme, and the host's Start a round. */}
            {room.battle && <div className="mt-2"><BattleBar id={id} room={room} me={me} dark={false} onNextRound={() => setBattleSetup(true)} /></div>}
            {room.profile && role === "host" && !room.battle && <button type="button" onClick={() => setBattleSetup(true)} className="mt-2 rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-white/20" data-live-wars>⚔️ Live wars</button>}
            {battleSetup && <BattleSetup id={id} room={room} onClose={() => setBattleSetup(false)} />}
            {gameSheet && <GameSheet id={id} room={room} onClose={() => setGameSheet(false)} />}
            {capture}
          </> : undefined}
          layoutBar={<LayoutBar layout={studio.layout} disabled={!canEdit || locked} busy={desk.busy === "layout"} onPick={canEdit ? (l) => void desk.set("layout", { layout: l }) : undefined} screen={studio.screen ? nameOf(studio.screen) : ""} />}
          backstage={<>{room.sharp?.size === "online" && producer && <SaverBar saver={room.saver} busy={busy === "saver"} onChange={(on) => void act({ action: "sharp", op: "saver", on }, "saver")} />}<Backstage people={people} empty={free} onInvite={() => void invite()} inviteHint="An empty seat" /></>}
          controls={controls}
          tabs={[
            {
              id: "comments", label: "Comments", icon: "comments", body: (
                <div className="flex min-h-0 flex-1 flex-col">
                  {may("onair") && deskOn && <div className="flex-none border-b border-white/10 p-3"><OnAirQueue studio={studio} desk={desk} /></div>}
                  {(role === "host" || may("onair")) && room.profile && <CrowdCard id={id} here={listening} />}
                  {(role === "host" || may("onair")) && room.profile && <div className="flex-none border-b border-white/10 p-3"><PlatformComments connected={{ youtube: room.profile.youtube?.videoId, facebook: room.profile.facebook?.videoId }}
                    onConnect={(platform, link) => capi("/api/lives", { action: "comments_connect", id, platform, link })} /></div>}
                  <RoomChatPanel embedded id={id} me={me} room={room} relay={relayRoom} live={live} perms={[...perms, ...(live.you?.mod ? COMMUNITY_MOD_PERMS : [])]} act={act} open onClose={() => {}} onNew={() => {}} remove={(mid) => act({ action: "unchat", messageId: mid })} />
                </div>
              ),
            },
            ...(room.pro && producesShow(room, me) ? [{ id: "callers", label: "Callers", icon: "phone" as const, badge: (room.line?.n ?? 0) + freshUpdates, body: <Callers roomId={id} at={room.line?.at ?? ""} onTrouble={setInTrouble} onFresh={setFreshUpdates} seatsFree={free} mayStage={may("approve")} mayShow={canEdit && deskOn} host={role === "host"} flash={flash}
              seated={Object.entries(room.callers ?? {}).filter(([u]) => room.speakers.includes(u)).map(([u, c]) => ({ uid: u, name: nameOf(u), place: c.place, onAir: onAir.includes(u), ...(c.centre ? { centre: c.centre } : {}) }))}
              onTeam={() => setCrewOpen(true)} onShow={(u) => { const s = updateStrap(u); void desk.set("lower", { lower: { kicker: s.kicker, head: s.head, style: "headline", on: true } }).then(() => flash("On screen as provisional. Turn it off under Banners.")); }} /> }] : []),
            ...(room.pro && producesShow(room, me) ? [{ id: "standby", label: "Standby", icon: "standby" as const, body: <Standby roomId={id} mayStage={may("approve")} host={role === "host"} onTeam={() => setCrewOpen(true)} flash={flash} /> }] : []),
            ...(room.pro && producesShow(room, me) ? [{ id: "moments", label: "Moments", icon: "moment" as const, body: <Moments roomId={id} reel={studio.reel} mayPlay={canEdit && deskOn} flash={flash}
              cams={seated.map((u) => ({ uid: u, label: [room.camLabels?.[u]?.label, nameOf(u)].filter(Boolean)[0] ?? "Camera", where: room.inputs?.[u]?.kind === "hidden" ? nameOf(u).replace(/^Reporter in (the field)?/, "") : "", video: u === me ? !!myCam : !!videos[u] }))}
              cropOf={(u) => crops[u]} videoOf={(u) => (u === me ? myCam : videos[u] ?? null)} audioOf={(u) => (u === me ? micRef.current : streams[u] ?? null)} /> }] : []),
            { id: "banners", label: "Banners", icon: "banners", body: canEdit ? <BannersPanel studio={studio} stage={stage} nameOf={nameOf} desk={desk} locked={locked} labelOf={(u) => room.camLabels?.[u]?.label ?? ""} /> : noDesk },
            { id: "brand", label: "Brand", icon: "brand", body: canEdit ? <BrandPanel studio={studio} desk={desk} onError={flash} locked={locked} pro={!!room.pro} /> : noDesk },
            ...(pro ? [{ id: "score", label: "Score", icon: "score" as const, body: <ScorePanel score={studio.score} rundown={studio.rundown} busy={desk.busy === "score" || desk.busy === "rundown"}
              onScore={(patch) => void desk.run("score", { op: "score", patch })} onRundown={(patch) => void desk.run("rundown", { op: "rundown", patch })} /> }] : []),
            ...(room.pro && producesShow(room, me) ? [{ id: "camfiles", label: "Camera files", icon: "rec" as const, body: <CameraFiles roomId={id} canSet /> }] : []),
            ...(room.pro && producesShow(room, me) ? [{ id: "talkback", label: "Talkback", icon: "headset" as const, badge: talkingIn.length, body: <TalkbackPanel voice={room.mode === "relay"}
              people={teamOf(room).filter((u) => u !== me).map((u) => ({ uid: u, name: talkName(u), note: onAir.includes(u) ? "On air" : room.speakers.includes(u) ? "Backstage" : "Team" }))}
              talkingToMe={talkingIn.map((t) => ({ from: t.from, name: talkName(t.from), at: t.at }))}
              cues={Object.entries(room.cues ?? {}).filter(([, c]) => c.by === me).map(([u, c]) => ({ uid: u, name: talkName(u), ...c })).sort((a, b) => b.at.localeCompare(a.at))}
              onPress={talkPress} onCue={(to, text) => capi("/api/community/rooms", { action: "talk", id, op: "cue", to, text })} /> }] : []),
            ...(pro ? [{ id: "sound", label: "Sound", icon: "mic" as const, body: <SoundPanel mix={mixOf(room)} people={seated.map((u) => ({ uid: u, name: nameOf(u) }))} onAir={onAir} busy={false}
              onChange={(patch) => void act({ action: "mix", op: "set", patch })} /> }] : []),
            { id: "media", label: "Media", icon: "media", body: <>{canEdit ? <MediaPanel studio={studio} desk={desk} onError={flash} locked={locked} /> : !music && noDesk}{music}</> },
            {
              id: "people", label: "People", icon: "people", badge: may("approve") ? hands.length : 0, body: (
                <div className="space-y-4 p-3 text-xs">
                  {may("mode") ? <ModeSwitch value={smode} busy={busy === "mode"} onChange={(m) => void act({ action: "stagemode", mode: m }, "mode")} />
                    : <p className="text-white/55">{smode === "solo" ? "The host is keeping the stage for now." : smode === "open" ? "Open stage: viewers can take an empty seat." : "Viewers ask for a seat; you add them from backstage."}</p>}
                  <p className="text-white/60">{stage.length} on stage · {listening.toLocaleString("en-GB")}{cap ? ` of ${cap.toLocaleString("en-GB")}` : ""} watching{room.guests ? ` · ${room.guests.toLocaleString("en-GB")} as guests` : ""}{full ? " (full)" : ""} · {mode === "relay" ? "through the relay" : "phone to phone"}</p>
                  {role === "host" && (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={() => void openMods()} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20 ${ring}`}>🛡 Editors and moderators{room.mods && Object.keys(room.mods).length ? ` · ${Object.keys(room.mods).length}` : ""}</button>
                      {room.mods && Object.keys(room.mods).length > 0 && <button type="button" onClick={() => act<{ log: ModLogEntry[] }>({ action: "modlog" }).then((r) => setLog(r?.log ?? []))} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20 ${ring}`}>📋 Moderators&apos; log</button>}
                    </div>
                  )}
                  {log && (
                    <div className="rounded-xl bg-white/[0.04] p-3">
                      <div className="flex items-center justify-between"><p className="font-ui text-sm font-bold">Moderators&apos; log</p><button type="button" onClick={() => setLog(null)} className="text-white/60 underline">Hide</button></div>
                      <ul className="mt-2 space-y-1 text-white/75">
                        {log.map((e, i) => <li key={i}><span className="text-white/45">{ago(e.at)}</span> · <b>{e.byName}</b>: {e.action}{e.targetName ? ` (${e.targetName})` : ""}</li>)}
                        {!log.length && <li className="text-white/50">Nothing yet.</li>}
                      </ul>
                    </div>
                  )}
                  {room.profile?.gifts !== false && <StageGifts roomId={id} hostUid={room.hostUid} stage={stage} me={me} joined={room.joined} />}
                  {relayRoom
                    ? <RoomPeople id={id} me={me} busy={busy} actionsFor={listenerActions} onClose={() => {}} />
                    : (
                      <ul className="grid grid-cols-4 gap-3">
                        {listeners.map((u) => <Person key={u} name={u === me ? "You" : room.joined[u]?.name ?? "Someone"} avatar={room.joined[u]?.avatar ?? ""} hand={!!room.hands?.[u]} actions={listenerActions(u, room.joined[u]?.name ?? "them")} busy={busy === u} />)}
                        {!listeners.length && <li className="col-span-4 text-white/50">Nobody is listening yet.</li>}
                      </ul>
                    )}
                </div>
              ),
            },
            {
              id: "recording", label: "Recording", icon: "rec", body: isRecorded(room) ? (
                <div className="space-y-3 p-3 text-xs">
                  <p className="flex items-center gap-2 rounded-lg bg-[#E5383B]/15 px-3 py-2 font-semibold text-[#FFB4A2]" role="status"><span className="h-2 w-2 animate-pulse rounded-full bg-[#FF4D4D]" />{recordingNotice(room)}{room.paid?.record === "safety" ? " for safety review only (no replay)" : ""}</p>
                  <p className="text-white/60">Everyone who joins is told; speakers agree before their mic goes on. The recording has the stage&apos;s sound; the studio&apos;s graphics aren&apos;t in it yet.</p>
                  {room.recording?.status === "failed" && <p className="text-[#FFB4A2]">{room.recording.why}</p>}
                  <a href={RECORDING_HELP} target="_blank" rel="noreferrer" className="inline-block underline">What this means</a>
                </div>
              ) : <EmptyNote icon="rec" title="This live isn't recorded">Recording is chosen when a live starts (<b>Record this live</b> on Go live). Nothing from this live is kept.</EmptyNote>,
            },
          ]}
          overlay={<>
            {screensOpen && <ScreensSheet roomId={id} onClose={() => setScreensOpen(false)} />}
            {feedSheet && <InputSheet roomId={id} recorded={isRecorded(room)} onClose={() => setFeedSheet(false)} onAdded={(f) => { addFeed(f); setFeedSheet(false); flash(`${f.link.label} is backstage.`); }} onPhone={() => { setFeedSheet(false); void newCam("call"); }} onApp={(seat) => { setFeedSheet(false); setNewFeed(seat); }} />}
            {crewOpen && (
              <div className="fixed inset-0 z-[150] flex items-end justify-center bg-black/60 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Your team" onClick={() => setCrewOpen(false)}>
                <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-card p-5" onClick={(e) => e.stopPropagation()}>
                  <div className="mb-3 flex items-center justify-between"><p className="font-ui text-lg font-bold text-ink">Your team</p><button type="button" onClick={() => setCrewOpen(false)} className="rounded-full bg-ink/10 px-3 py-1.5 font-ui text-xs font-semibold text-ink">Close</button></div>
                  <CrewManager />
                </div>
              </div>
            )}
            {settingsOpen && (
              <Sheet title="Studio settings" onClose={() => setSettingsOpen(false)}>
                {role === "host" && deskOn && <SettingRow label="Studio graphics on air" hint="Off takes the room back to the plain live; what you set up is kept"><Toggle label="Studio graphics on air" on disabled={desk.busy === "on"} onChange={() => void desk.run("on", { op: "on", on: false })} /></SettingRow>}
                {role === "host" && <SettingRow label="Editors and moderators" hint="Who runs the graphics and the comments"><button type="button" onClick={() => { setSettingsOpen(false); void openMods(); }} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-white/20 ${ring}`}>Choose</button></SettingRow>}
                {may("video") && relayRoom && videoCfg.on && <SettingRow label="Speakers can turn video on" hint="Their camera, or a shared screen"><Toggle label="Speakers can turn video on" on={room.stageVideo === true} onChange={(v) => void act({ action: "stagevideo", on: v })} /></SettingRow>}
                {relayRoom && !myCam && <SettingRow label="Audio only" hint="Data saver: don't download the cameras"><Toggle label="Audio only" on={audioOnly} onChange={toggleAudioOnly} /></SettingRow>}
                {sub?.on && <SettingRow label="Subtitles on my screen" hint="Only changes what you see (CC)"><Toggle label="Subtitles on my screen" on={cc} onChange={(v) => { setCc(v); saveTidyPrefs({ cc: v }); }} /></SettingRow>}
                {may("poster") && (
                  <SettingRow label="Poster" hint="Shown while every camera is off"><button type="button" onClick={() => setPosterOpen((v) => !v)} aria-expanded={posterOpen} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-white/20 ${ring}`}>Change</button></SettingRow>
                )}
                {may("poster") && posterOpen && <div className="pb-3"><PosterChoice value={{ source: "none" }} onError={flash} onChange={(p) => { setPosterOpen(false); void act({ action: "poster", source: p.source, url: p.url }); }} /></div>}
                <SettingRow label="Classic room view" hint="The room as listeners see it; come back with the studio button"><button type="button" onClick={() => { setSettingsOpen(false); setShellPref(false); }} className={`rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs font-semibold hover:bg-white/20 ${ring}`}>Switch</button></SettingRow>
              </Sheet>
            )}
            {(welcomeCard || inviteCard || consentCard) && <div className="fixed inset-x-0 bottom-24 z-[135] mx-auto w-full max-w-md">{welcomeCard}{inviteCard}{consentCard}</div>}
            {shareMenu}
            {modSheet}
            <LiveEntrance entrance={room.entrance} />
            {audios}
            {talkLayer}
          </>}
        />
      </>
    );
  }

  // Notes Live's feed: a viewer watches in the full-screen player. Anyone with a job in the room (on stage, a moderator, invited up)
  // gets the room as it has always been, and so does a viewer who taps "Full room view".
  const popBar = corners && <div className="flex items-center justify-between gap-2 px-5 pt-3" data-pop-corners><span className="min-w-0">{corners.left}</span><span className="shrink-0">{corners.right}</span>{corners.sheet}</div>;
  const feedView = skin === "feed" && !classic && (!room || (role === "listener" && !perms.length && !live.you?.mod && !myInvite));
  const programme = room && !studioOn(room) && showsGameStage(room) ? (
    <GameStage id={id} room={room} me={me} videos={audioOnly ? {} : videos} myCam={myCam} feed className="absolute inset-0" />
  ) : room && !studioOn(room) && showsBattleStage(room) ? (
    <BattleStage id={id} room={room} me={me} videos={audioOnly ? {} : videos} myCam={myCam} feed className="absolute inset-0" />
  ) : room && studioOn(room) ? (
    <div className="w-full">
      <ProgramFrame studio={studioOf(room)} stage={stage} hostUid={room.hostUid} me={me} videos={audioOnly ? {} : videos} myCam={myCam} talking={levels} crops={crops}
        person={(u) => ({ name: room.joined[u]?.name ?? (u === room.hostUid ? room.hostName : "Guest"), avatar: room.joined[u]?.avatar ?? "" })}
        sub={(u) => (u === room.hostUid ? "Host" : isRoomMod(room, u) ? "Moderator" : centreTitle(room.callers?.[u]?.centre) || standbyTitle(room.callers?.[u]?.standby))} badge={(u) => !!room.callers?.[u]?.badge} pro={!!room.pro} reelSound={role === "listener"} hideSubs={!cc} />
    </div>
  ) : null;
  if (feedView) {
    return (
      <>{callIn}<FeedRoom id={id} me={me} room={room} title={room?.title ?? title ?? ""} preview={preview} note={note} live={live} listening={listening}
        videos={audioOnly ? {} : videos} streams={streams} screen={programme} stage={stage} relay={relayRoom} audioOnly={audioOnly} toggleAudioOnly={toggleAudioOnly} sharp={canSharp ? { on: sharpView, saving, set: setSharp } : undefined}
        liked={liked} like={() => { if (!liked) { setLiked(true); void act({ action: "event", kind: "like" }); } }}
        livePath={livePath} act={act} onClose={onClose} onClassic={() => setClassic(true)}
        seat={seat} handUp={handUp} askSeat={() => void askSeat()} cancelSeat={() => { if (!live.raise(false)) void act({ action: "hand", up: false }); }} /></>
    );
  }

  return (
    <div className="fixed inset-0 z-[130] flex bg-ink text-white" role="dialog" aria-modal="true" aria-label={`Audio room: ${room?.title ?? title ?? ""}`}
      style={{ backgroundImage: "radial-gradient(ellipse 80% 55% at 50% 0%, rgba(122,3,40,0.55) 0%, rgba(26,18,16,0) 70%)" }}>
      <div className="flex min-w-0 flex-1 flex-col">
      <header className="flex items-start justify-between gap-3 px-5 pt-[calc(env(safe-area-inset-top)_+_1rem)]">
        <div className="min-w-0">
          <p className="font-ui text-[11px] font-semibold uppercase tracking-[0.25em] text-white/55">{room?.communityName || (room?.profile ? `@${room.profile.hostUsername}` : room?.paid ? "Paid live" : "Audio room")} · <span className="text-[#FF6B6B]">● Live</span> {room ? duration(secs) : ""}</p>
          <h1 className="mt-1 font-display text-2xl leading-tight sm:text-3xl">{room?.title ?? title ?? "Joining…"}</h1>
          <p className="mt-1 text-xs text-white/50" aria-live="polite">{note || (room ? `${stage.length} on stage · ${listening.toLocaleString("en-GB")}${cap ? ` of ${cap.toLocaleString("en-GB")}` : ""} listening${room?.guests ? ` · ${room.guests.toLocaleString("en-GB")} as guests` : ""}${full ? " (full)" : ""} · ${mode === "relay" ? "through the relay" : "phone to phone"}${room && isRecorded(room) ? "" : ", nothing recorded"}` : "Connecting…")}</p>
          {challengeRoomLine(room) ? <p className="mt-1 text-xs text-white/70">🏆 {challengeRoomLine(room)}</p> : null}
          {room && isRecorded(room) && <p className="mt-2 inline-flex items-center gap-2 rounded-full bg-[#E5383B]/20 px-3 py-1 text-xs font-semibold text-[#FFB4A2]" role="status"><span aria-hidden>●</span>{recordingNotice(room)}{room.paid?.record === "safety" ? " for safety review only (no replay)" : ""}. <a href={RECORDING_HELP} target="_blank" rel="noreferrer" className="underline">What this means</a></p>}
          {role === "host" && room?.recording?.status === "failed" && <p className="mt-1 text-xs text-[#FFB4A2]" role="status">{room.recording.why}</p>}
          {role === "host" && room?.note && <p className="mt-1 text-xs text-[#FFB4A2]" role="status">{room.note}</p>}
          {role === "host" && relayRoom && videoCfg.on && hostLive && <p className="mt-1 text-xs text-white/60">🎥 {hostLive.election ? "Election coverage: no limit on video minutes" : hostLive.staffPass ? "Staff test pass: video minutes aren't counted" : hostLive.sharp ? "Approved for 720p: its own hours count, not video minutes" : minutesLeftText(hostLive.minutesLeft)}</p>}
          {room?.song && <p className="mt-2 flex items-center gap-2 text-xs font-semibold" role="status">Now playing: <SongTag songId={room.song.id} newTab /></p>}
          {/* A live from a profile (lib/profile-lives-server.ts): follow the host without leaving. */}
          {role !== "host" && (room?.profile?.hostUsername || room?.hostUsername) && <div className="mt-2 inline-block rounded-full bg-white p-0.5"><FollowButton username={(room.profile?.hostUsername || room.hostUsername)!} onFollow={() => void act({ action: "event", kind: "follow" })} /></div>}
          {role !== "host" && room?.hostBooks && room.hostUsername && <a href={`/u/${room.hostUsername}#book`} target="_blank" rel="noopener noreferrer" className="mt-2 inline-block rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink">📅 Book a session with {room.hostName}</a>}
        </div>
        <span className="flex shrink-0 flex-col items-end gap-2">
          <button type="button" onClick={() => leaveRef.current()} className="shrink-0 rounded-full bg-white/10 px-4 py-2 font-ui text-xs font-semibold hover:bg-white/20">Leave quietly</button>
          {skin === "feed" && classic && role === "listener" && <button type="button" onClick={() => setClassic(false)} className="shrink-0 rounded-full bg-white px-4 py-2 font-ui text-xs font-bold text-ink">↩ Back to Notes Live</button>}
        </span>
      </header>
      {popBar}

      <div className="flex-1 overflow-y-auto px-5 pb-6 pt-6">
        {role === "host" && prompt && !(prompt.kind === "drop" && myCam) && !(prompt.kind !== "drop" && !videoUp) && (
          <div className="mb-4 flex flex-wrap items-center gap-2 rounded-2xl bg-[#FFB4A2]/15 p-3" role="status">
            <p className="min-w-0 flex-1 text-sm">{prompt.text}</p>
            {prompt.kind === "drop" && <button type="button" disabled={camBusy} onClick={() => { setPrompt(null); void toggleVideo(); }} className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink">Turn video on</button>}
            {prompt.kind !== "drop" && <button type="button" disabled={camBusy} onClick={() => { setPrompt(null); void backToAudio(); }} className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink">{prompt.kind === "budget" ? "Turn video off now" : "Back to audio"}</button>}
            {prompt.kind !== "budget" && <button type="button" onClick={() => setPrompt(null)} className="text-xs text-white/60 underline">{prompt.kind === "drop" ? "Not now" : "Keep video"}</button>}
          </div>
        )}
        {room && studioOn(room) && (
          <div className="mx-auto mb-5 w-full max-w-5xl">
            <ProgramFrame studio={studioOf(room)} stage={stage} hostUid={room.hostUid} me={me} videos={audioOnly ? {} : videos} myCam={myCam} talking={levels} crops={crops}
              person={(u) => ({ name: room.joined[u]?.name ?? (u === room.hostUid ? room.hostName : "Guest"), avatar: room.joined[u]?.avatar ?? "" })}
              sub={(u) => (u === room.hostUid ? "Host" : isRoomMod(room, u) ? "Moderator" : centreTitle(room.callers?.[u]?.centre) || standbyTitle(room.callers?.[u]?.standby))} badge={(u) => !!room.callers?.[u]?.badge} pro={!!room.pro} reelSound={role === "listener"} hideSubs={!cc} />
            {subsBar}
          </div>
        )}
        {/* ClockIt-Na live wars: the bar (or a challenge's goal), then the two creators side by side while a war runs. */}
        {room?.battle && <div className="mx-auto mb-3 w-full max-w-3xl"><BattleBar id={id} room={room} me={me} onGift={setBattleGift} onNextRound={() => setBattleSetup(true)} /></div>}
        {room && !studioOn(room) && showsBattleStage(room) && <div className="mx-auto mb-6 aspect-[2/1] w-full max-w-3xl overflow-hidden rounded-2xl"><BattleStage id={id} room={room} me={me} videos={audioOnly ? {} : videos} myCam={myCam} /></div>}
        {role === "host" && room?.profile && !room.battle && isBattleKind(room.format) && (
          <div className="mx-auto mb-4 flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl bg-white/[0.07] p-3 text-sm" role="status">
            <p className="min-w-0 flex-1">{room.format === "goal" ? "🎯 Gifting challenge: set your goal and time, then start." : `⚔️ ${FORMAT_LABEL[room.format]}: invite another creator on stage, then start a round once their camera is on.`}</p>
            <button type="button" onClick={() => setBattleSetup(true)} className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink">Start a round</button>
          </div>
        )}
        {/* Stream a game: the board, with the players' camera tiles (the host's camera is in its tile, so the plain screen isn't shown). */}
        {room && showsGameStage(room) && <div className="mx-auto mb-5 w-full max-w-xl rounded-2xl bg-[#101a15] p-3 sm:p-4"><GameStage id={id} room={room} me={me} videos={audioOnly ? {} : videos} myCam={myCam} onSetup={role === "host" ? () => setGameSheet(true) : undefined} /></div>}
        {role === "host" && room?.profile && !room.game && room.format === "game" && (
          <div className="mx-auto mb-4 flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl bg-white/[0.07] p-3 text-sm" role="status">
            <p className="min-w-0 flex-1">🎮 Stream a game: choose the game, who you play and what sits in the corner.</p>
            <button type="button" onClick={() => setGameSheet(true)} className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink">Choose a game</button>
          </div>
        )}
        {room && !studioOn(room) && !showsBattleStage(room) && !showsGameStage(room) && (relayRoom || room.poster) && (
          <LiveScreen crops={crops} mirrorMe={mirrorSelf(facing, myScreen)} videos={videos} myCam={myCam} poster={room.poster ?? ""} audioOnly={audioOnly} videoUp={videoUp} nameOf={(u) => (u === me ? "You" : room.joined[u]?.name ?? "")} />
        )}
        {room && (role === "host" || may("poster") || may("video") || may("studio") || may("onair")) && (
          <div className="mb-4 flex flex-wrap items-center gap-3 text-xs">
            {(role === "host" || ((may("studio") || may("onair")) && studioOn(room))) && <button type="button" onClick={() => setShellPref(true)} className={`rounded-full px-3 py-1.5 font-ui font-semibold ${studioOn(room) ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`}>🎬 {PRODUCT}{studioOn(room) ? " · on" : ""}</button>}
            {role === "host" && room.profile && <button type="button" onClick={() => setBattleSetup(true)} className="rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20" data-live-wars>⚔️ Live wars</button>}
            {role === "host" && room.profile && <button type="button" onClick={() => setGameSheet(true)} className={`rounded-full px-3 py-1.5 font-ui font-semibold ${room.game ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`} data-stream-game>🎮 {room.game ? `${room.game.title} · on` : "Stream a game"}</button>}
            {role === "host" && <button type="button" onClick={() => void openMods()} className="rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20">🛡 Moderators{room.mods && Object.keys(room.mods).length ? ` · ${Object.keys(room.mods).length}` : ""}</button>}
            {role === "host" && room.mods && Object.keys(room.mods).length > 0 && <button type="button" onClick={() => act<{ log: ModLogEntry[] }>({ action: "modlog" }).then((r) => setLog(r?.log ?? []))} className="rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20">📋 Moderators&apos; log</button>}
            {role === "host" && <button type="button" onClick={() => setMusicOpen((v) => !v)} aria-expanded={musicOpen} className={`rounded-full px-3 py-1.5 font-ui font-semibold ${songOn ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`}>🎵 Music{songOn ? " · on" : ""}</button>}
            {may("poster") && <button type="button" onClick={() => setPosterOpen((v) => !v)} className="rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20">🖼 Poster</button>}
            {may("video") && relayRoom && videoCfg.on && (
              <label className="flex items-center gap-2 text-white/70"><input type="checkbox" checked={room?.stageVideo === true} onChange={(e) => act({ action: "stagevideo", on: e.target.checked })} className="h-4 w-4" />Speakers can turn video on</label>
            )}
            {role === "host" && musicOpen && (
              <div className="w-full rounded-2xl bg-white/[0.06] p-3">
                <p className="font-ui text-sm font-bold">NotesApp Sounds</p>
                <p className="mt-0.5 text-white/60">Plays through your mic to everyone here{isRecorded(room) ? " and into the recording" : ""}. Your mute button mutes only your voice.</p>
                <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto">
                  {songs.map((s) => (
                    <li key={s.id} className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={s.cover} alt="" className="h-9 w-9 rounded-lg object-cover" />
                      <span className="min-w-0 flex-1"><b className="block truncate font-ui text-sm">{s.title}</b><span className="text-white/60">{s.artist}</span></span>
                      {songOn === s.id
                        ? <button type="button" onClick={() => songRef.current.stop()} className="rounded-full bg-white px-3 py-1.5 font-ui font-bold text-ink">■ Stop</button>
                        : <button type="button" onClick={() => { if (!songRef.current.play(s.id)) flash("Music plays once your mic is on."); }} className="rounded-full bg-white/10 px-3 py-1.5 font-ui font-semibold hover:bg-white/20">▶ Play</button>}
                    </li>
                  ))}
                </ul>
                <label className="mt-2 flex items-center gap-2 text-white/70">Music volume
                  <input type="range" min={0} max={100} value={Math.round(songVol * 100)} onChange={(e) => { const v = Number(e.target.value) / 100; setSongVol(v); songRef.current.volume(v); }} className="w-40 accent-white" aria-label="Music volume" /></label>
              </div>
            )}
            {posterOpen && <div className="w-full"><PosterChoice value={{ source: "none" }} onError={flash} onChange={(p) => { setPosterOpen(false); void act({ action: "poster", source: p.source, url: p.url }); }} /></div>}
          </div>
        )}
        {log && (
          <div className="mb-4 rounded-2xl bg-white/[0.06] p-4">
            <div className="flex items-center justify-between"><p className="font-ui text-sm font-bold">Moderators&apos; log</p><button type="button" onClick={() => setLog(null)} className="text-xs text-white/60 underline">Hide</button></div>
            <ul className="mt-2 space-y-1 text-xs text-white/75">
              {log.map((e, i) => <li key={i}><span className="text-white/45">{ago(e.at)}</span> · <b>{e.byName}</b>: {e.action}{e.targetName ? ` (${e.targetName})` : ""}</li>)}
              {!log.length && <li className="text-white/50">Nothing yet.</li>}
            </ul>
          </div>
        )}
        {room && may("mode") ? <ModeSwitch value={smode} busy={busy === "mode"} onChange={(m) => void act({ action: "stagemode", mode: m }, "mode")} />
          : room && <p className="mb-3 text-xs text-white/50">{smode === "solo" ? "The host is keeping the stage for now." : smode === "open" ? "Open stage: tap + on an empty seat to come up." : "Tap + on an empty seat to ask to come up."}</p>}
        <p className="font-ui text-xs font-semibold uppercase tracking-[0.2em] text-white/45">On stage</p>
        <ul className="mt-3 grid grid-cols-3 gap-4 sm:grid-cols-5">
          {stage.map((u) => (
            <Person key={u} name={u === me ? "You" : room!.joined[u]?.name ?? "Someone"} avatar={room!.joined[u]?.avatar ?? ""} big talking={!!levels[u] && !isMicMuted(room!, u)} micOff={isMicMuted(room!, u)}
              badge={u === room!.hostUid ? "Host" : isRoomMod(room!, u) ? "Moderator" : "Speaker"} actions={speakerActions(u)} busy={busy === u} />
          ))}
          {Array.from({ length: free }, (_, i) => <Seat key={`seat-${i}`} plus={seat !== "none" && !handUp} asked={handUp && i === 0} busy={busy === "seat"} onTap={() => void askSeat()} />)}
        </ul>
        {room && room.profile?.gifts !== false && <StageGifts roomId={id} hostUid={room.hostUid} stage={stage} me={me} joined={room.joined} />}
        {room && may("approve") && hands.length > 0 && (
          <div className="mt-8 rounded-2xl bg-white/[0.06] p-4">
            <p className="font-ui text-sm font-bold">✋ Seat requests · {hands.length}</p>
            <ul className="mt-3 space-y-2">
              {hands.map(([u]) => (
                <li key={u} className="flex items-center gap-3">
                  <Avatar src={who(u)?.avatar ?? ""} alt="" size={36} className="!h-9 !w-9 rounded-full" />
                  <span className="min-w-0 flex-1 truncate text-sm">{who(u)?.name}</span>
                  <button type="button" disabled={busy === u || room.speakers.length >= ROOM_SPEAKERS_MAX} onClick={() => act({ action: "speaker", uid: u, on: true }, u)} className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink disabled:opacity-40">Approve</button>
                  <button type="button" disabled={busy === u} onClick={() => act({ action: "decline", uid: u }, u)} className="rounded-full bg-white/10 px-3 py-1.5 font-ui text-xs hover:bg-white/20">Decline</button>
                </li>
              ))}
            </ul>
            {room.speakers.length >= ROOM_SPEAKERS_MAX && <p className="mt-2 text-xs text-white/55">Every seat is taken ({ROOM_SPEAKERS_MAX} besides the host). Bring someone down first.</p>}
          </div>
        )}
        <p className="mt-8 font-ui text-xs font-semibold uppercase tracking-[0.2em] text-white/45">Listening · {listening.toLocaleString("en-GB")}{cap ? ` of ${cap.toLocaleString("en-GB")}` : ""}{room?.guests ? ` · ${room.guests.toLocaleString("en-GB")} as guests` : ""}{full ? " · the room is full" : ""}</p>
        {relayRoom && (
          peopleOpen
            ? <RoomPeople id={id} me={me} busy={busy} actionsFor={listenerActions} onClose={() => setPeopleOpen(false)} />
            : <button type="button" onClick={() => setPeopleOpen(true)} className="mt-3 rounded-full bg-white/10 px-4 py-2 font-ui text-xs font-semibold hover:bg-white/20">People here</button>
        )}
        <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-8">
          {listeners.map((u) => (
            <Person key={u} name={u === me ? "You" : room!.joined[u]?.name ?? "Someone"} avatar={room!.joined[u]?.avatar ?? ""} hand={!!room!.hands?.[u]}
              actions={listenerActions(u, room!.joined[u]?.name ?? "them")} busy={busy === u} />
          ))}
        </ul>
      </div>

      {audios}
      {talkLayer}
      {callIn}
      {modSheet}
      {awayNote && <p data-away-note className="mx-5 mb-3 rounded-2xl bg-white/[0.1] px-4 py-3 text-center font-ui text-sm font-semibold">🌙 {awayNote}</p>}
      {welcomeCard}
      {inviteCard}
      <LiveEntrance entrance={room?.entrance} />

      {consentCard}

      <footer className="flex items-center justify-center gap-4 border-t border-white/10 px-5 pb-[calc(env(safe-area-inset-bottom)_+_1rem)] pt-4">
        {role === "listener" ? (
          handUp ? <button type="button" onClick={() => { if (!live.raise(false)) void act({ action: "hand", up: false }); }} className="rounded-full bg-white px-5 py-3 font-ui text-sm font-bold text-ink">✋ Seat requested · cancel</button>
            : seat === "take" ? <button type="button" disabled={busy === "seat"} onClick={() => void askSeat()} className="rounded-full bg-white/10 px-5 py-3 font-ui text-sm font-bold hover:bg-white/20">＋ Take a seat</button>
            : seat === "request" ? <button type="button" onClick={() => void askSeat()} className="rounded-full bg-white/10 px-5 py-3 font-ui text-sm font-bold hover:bg-white/20">✋ Ask for a seat</button>
            : <p className="px-2 text-xs text-white/50">{smode === "solo" ? "Listening: the host is keeping the stage for now." : "Every seat on stage is taken."}</p>
        ) : (
          <>
            <MuteButton muted={muted || silenced} locked={silenced} onToggle={toggleMute} />
            {mayVideo && <button type="button" disabled={camBusy} onClick={() => void toggleVideo()} aria-pressed={!!myCam} className={`rounded-full px-4 py-3 font-ui text-sm font-semibold ${myCam ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"} disabled:opacity-40`}>{myCam && !myScreen ? "🎥 Video off" : "🎥 Video"}</button>}
            {myCam && !myScreen && canFlip && <button type="button" disabled={camBusy} onClick={() => void flipCamera()} aria-label={facing === "user" ? "Switch to the back camera" : "Switch to the front camera"} className="rounded-full bg-white/10 px-4 py-3 font-ui text-sm font-semibold hover:bg-white/20 disabled:opacity-40">🔄 {facing === "user" ? "Back" : "Front"}</button>}
            {mayVideo && room && studioOn(room) && typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia && <button type="button" disabled={camBusy} onClick={() => void toggleScreen()} aria-pressed={myScreen} className={`rounded-full px-4 py-3 font-ui text-sm font-semibold ${myScreen ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"} disabled:opacity-40`}>{myScreen ? "🖥 Stop sharing" : "🖥 Share screen"}</button>}
            {role === "speaker" && <button type="button" onClick={() => act({ action: "speaker", uid: me, on: false })} className="rounded-full bg-white/10 px-4 py-3 font-ui text-sm hover:bg-white/20">Back to listening</button>}
          </>
        )}
        {canSharp && (
          <span role="group" aria-label="Picture" title={saving ? SAVER_TEXT : "480p uses about 0.3 GB an hour, 720p about 0.9 GB"} className="flex rounded-full bg-white/10 p-1 font-ui text-sm">
            {[false, true].map((on) => <button key={String(on)} type="button" onClick={() => setSharp(on)} aria-pressed={sharpView === on} disabled={on && saving} className={`rounded-full px-3 py-2 disabled:opacity-40 ${sharpView === on ? "bg-white font-bold text-ink" : "hover:bg-white/10"}`}>{on ? "720p" : "480p"}</button>)}
          </span>
        )}
        {saving && <p className="basis-full text-center text-xs text-white/70" role="status">{SAVER_TEXT}</p>}
        {relayRoom && !myCam && <button type="button" onClick={toggleAudioOnly} aria-pressed={audioOnly} title="Data saver: don't download video" className={`rounded-full px-4 py-3 font-ui text-sm ${audioOnly ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`}>{audioOnly ? "🔈 Audio only" : "📺 Video when on"}</button>}
        {/* ❤️ Like (once; the count is everyone's) and ↗ Share (the link): each puts a line in the chat (lib/room-events-server.ts). */}
        {role !== "host" && <button type="button" disabled={liked} onClick={() => { setLiked(true); void act<{ likes?: number }>({ action: "event", kind: "like" }); }} aria-pressed={liked} aria-label="Like the live" className={`flex h-12 items-center gap-1.5 rounded-full px-4 font-ui text-sm font-semibold ${liked ? "bg-white text-[#E5383B]" : "bg-white/10 hover:bg-white/20"}`}>{liked ? "❤️" : "🤍"}{room?.likes ? <span>{room.likes.toLocaleString("en-GB")}</span> : null}</button>}
        {role === "host" && !!room?.likes && <span className="flex h-12 items-center gap-1.5 rounded-full bg-white/10 px-4 font-ui text-sm font-semibold" aria-label={`${room.likes} likes`}>❤️ {room.likes.toLocaleString("en-GB")}</span>}
        <button type="button" onClick={() => void shareLive()} aria-label="Share the live" className="flex h-12 items-center gap-1.5 rounded-full bg-white/10 px-4 font-ui text-sm font-semibold hover:bg-white/20"><ShareIcon className="h-4 w-4" />Share</button>
        {shareMenu}
        <button type="button" onClick={() => { setChatOpen(true); setUnread(0); }} aria-label={`Chat${unread ? `, ${unread} new` : ""}`} className="relative flex h-12 items-center gap-2 rounded-full bg-white/10 px-4 font-ui text-sm font-semibold hover:bg-white/20 lg:hidden">
          💬 Chat{unread > 0 && <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-[#E5383B] px-1 text-[10px] font-bold">{unread}</span>}
        </button>
        {may("end") && <button type="button" onClick={() => confirm("End the room for everyone?") && act({ action: "end" })} className="rounded-full bg-[#E5383B] px-5 py-3 font-ui text-sm font-bold hover:bg-[#D12F32]">End room</button>}
      </footer>
      </div>
      {room && (
        <aside className={`${chatOpen ? "fixed inset-x-0 bottom-0 z-10 flex h-[75vh] rounded-t-3xl shadow-2xl" : "hidden"} flex-col border-white/10 bg-[#211816] lg:static lg:flex lg:h-auto lg:w-96 lg:rounded-none lg:border-l lg:shadow-none`} aria-label="Room chat">
          <RoomChatPanel id={id} me={me} room={room} relay={relayRoom} live={live} perms={[...perms, ...(live.you?.mod ? COMMUNITY_MOD_PERMS : [])]} act={act} open={chatOpen} onClose={() => setChatOpen(false)} onNew={() => { if (!chatOpen) setUnread((n) => n + 1); }} remove={(mid) => act({ action: "unchat", messageId: mid })} />
        </aside>
      )}
      {battleSetup && room && createPortal(<BattleSetup id={id} room={room} onClose={() => setBattleSetup(false)} />, document.body)}
      {gameSheet && room && createPortal(<GameSheet id={id} room={room} onClose={() => setGameSheet(false)} />, document.body)}
      {capture}
      {battleGift && createPortal(<GiftButton sheetOnly onClose={() => setBattleGift(null)} publisherUid={battleGift.uid} username={battleGift.username || undefined} toName={battleGift.name} toKind={battleGift.kind} context="live" liveId={id} />, document.body)}
    </div>
  );
}

// A viewer's room inside Notes Live's feed, drawn by the full-screen player (components/lives/LivePlayer.tsx). Everything it does goes
// through the same room as the classic screen above: the chat (over the live-rooms socket, or Firestore), likes, shares and follows as
// room events, gifts with the live's id, a seat on stage. Moderating and hosting stay in the classic screen.
function FeedRoom({ sharp, id, me, room, title, preview, note, live, listening, videos, streams, screen, stage, relay, audioOnly, toggleAudioOnly, liked, like, livePath, act, onClose, onClassic, seat, handUp, askSeat, cancelSeat }: {
  id: string; me: string; room: RoomDoc | null; title: string; preview?: FeedPreview; note: string; live: LiveChannel; listening: number;
  videos: Record<string, MediaStream>; streams: Record<string, MediaStream>; screen: React.ReactNode; stage: string[]; relay: boolean;
  sharp?: { on: boolean; saving: boolean; set: (on: boolean) => void };
  audioOnly: boolean; toggleAudioOnly: () => void; liked: boolean; like: () => void; livePath: string;
  act: <T = unknown>(body: Record<string, unknown>, tag?: string) => Promise<T | null>; onClose?: () => void; onClassic: () => void;
  seat: ReturnType<typeof seatAction>; handUp: boolean; askSeat: () => void; cancelSeat: () => void;
}) {
  const [fsMsgs, setMsgs] = useState<(RoomChat & { id: string })[]>([]);
  // Only once I'm in the room: the chat is for people in it, and a listener refused before that never tries again.
  const inside = !!room && (relay || !!room.joined[me]);
  useEffect(() => (live.on || !inside ? undefined : onSnapshot(query(collection(db, "communityRooms", id, "chat"), orderBy("at"), limitToLast(60)), (s) => setMsgs(s.docs.map((d) => ({ ...(d.data() as RoomChat), id: d.id }))), () => {})), [id, live.on, inside]);
  const [gift, setGift] = useState<{ uid: string; name: string; username?: string; kind: "host" | "speaker" } | null>(null);
  const [sharing, setSharing] = useState(false);
  const [reporting, setReporting] = useState(false); // 🚩 Report this live (v0.255.0): a "person" report on the host, with the live as where
  const msgs = live.on ? live.msgs : fsMsgs;
  const lines: PlayerLine[] = msgs.map((m) => ({ id: m.id, name: m.ev ? "" : m.from === me ? "You" : m.name, text: m.text, ...(m.ev ? { ev: m.ev } : {}), ...(!m.ev && showsSources(room?.profile) ? { src: chatSourceOf(m) } : {}) }));
  const hostUsername = room?.profile?.hostUsername || room?.hostUsername || preview?.hostUsername || "";
  const host = { name: room?.hostName || preview?.hostName || "", username: hostUsername, avatar: (room && room.joined[room.hostUid]?.avatar) || preview?.hostAvatar || "" };
  const main = stage.find((u) => videos[u]);
  const extra = stage.filter((u) => u !== main && videos[u]).map((u) => ({ key: u, stream: videos[u], label: room?.joined[u]?.name ?? "" }));
  const faces: PlayerPerson[] = room ? stage.map((u) => ({ key: u, name: room.joined[u]?.name ?? "Someone", avatar: room.joined[u]?.avatar ?? "", badge: u === room.hostUid ? "Host" : "On stage" })) : [];
  const giftsOn = !!room && room.profile?.gifts !== false && room.hostUid !== me;
  async function send(t: string): Promise<boolean> {
    // The same three ways as the room's chat panel: the live-rooms socket, the server (relay rooms), or the chat collection.
    if (live.send(t)) return true;
    if (relay) { try { await capi("/api/community/rooms", { action: "chat", id, text: t, src: clientChatSource() }); return true; } catch { return false; } }
    const mine = room?.joined[me];
    if (!mine) return false;
    try { await addDoc(collection(db, "communityRooms", id, "chat"), { from: me, name: mine.name, avatar: mine.avatar, text: t, at: new Date().toISOString() } satisfies RoomChat); return true; }
    catch { return false; }
  }
  const loadViewers = async (): Promise<PlayerPerson[]> => {
    if (!room) return [];
    if (!relay) return listenersOf(room).map((u) => ({ key: u, name: u === me ? "You" : room.joined[u]?.name ?? "Someone", avatar: room.joined[u]?.avatar ?? "" }));
    const r = await capi<{ people: { uid: string; name: string; avatar: string }[] }>("/api/community/rooms", { action: "people", id, after: null });
    return r.people.map((p) => ({ key: p.uid, name: p.uid === me ? "You" : p.name, avatar: p.avatar }));
  };
  // Popularity (components/lives/LivePopularity.tsx): the two corners and the board they open, and this viewer's hearts, sent in batches.
  const popOn = !!room?.profile && !room.profile.meetingId;
  const corners = usePopCorners({ id, on: popOn && onClockit(room?.profile), host: host.name, username: hostUsername });
  const heart = useHearts(id, popOn && !!room && room.hostUid !== me);
  const slow = relay && (live.status === "live" ? live.slow : room?.chatSlow ?? 0) > 0 ? `Slow mode: one comment every ${live.status === "live" ? live.slow : room?.chatSlow} seconds.` : "";
  const more: PlayerMore[] = [
    ...(handUp ? [{ label: "✋ Seat requested · cancel", onClick: cancelSeat }] : seat === "take" ? [{ label: "＋ Take a seat on stage", onClick: askSeat }] : seat === "request" ? [{ label: "✋ Ask to come on stage", onClick: askSeat }] : []),
    ...(giftsOn && room ? room.speakers.filter((u) => u !== me).map((u) => ({ label: `🎁 Gift ${room.joined[u]?.name ?? "a speaker"}`, onClick: () => setGift({ uid: u, name: room.joined[u]?.name ?? "them", kind: "speaker" }) })) : []),
    ...(sharp ? [{ label: "Picture: 480p (about 0.3 GB an hour)", onClick: () => sharp.set(false), pressed: !sharp.on }, { label: sharp.saving ? "Picture: 720p, back when it's less busy" : "Picture: 720p (about 0.9 GB an hour)", onClick: () => sharp.set(true), pressed: sharp.on }] : []),
    ...(relay ? [{ label: "🔈 Audio only (data saver)", onClick: toggleAudioOnly, pressed: audioOnly }] : []),
    { label: "🗂 Full room view: stage, chat, people, report", onClick: onClassic },
    ...(room && room.hostUid !== me ? [{ label: "🚩 Report this live", onClick: () => setReporting(true) }] : []),
    { label: "🎟 Paid lives", href: "/lives/paid" },
  ];
  return (
    <LivePlayer title={title || "Live"} host={host} watching={room ? listening + (room.guests ?? 0) : preview?.watching ?? 0} likes={room?.likes ?? 0}
      video={main ? videos[main] : null} poster={room ? room.poster ?? "" : preview?.poster ?? ""} extraVideos={extra} screen={screen}
      sounds={Object.entries(streams).map(([u, s]) => ({ key: u, stream: s, muted: !!room && isMicMuted(room, u) }))}
      lines={lines} pinned={room?.pinned?.text} badge={challengeRoomLine(room) ?? undefined} faces={faces} loadViewers={room ? loadViewers : undefined}
      follow={hostUsername && room?.hostUid !== me ? <FollowPlus username={hostUsername} onFollow={() => void act({ action: "event", kind: "follow" })} /> : null}
      onClose={onClose} liked={liked} onLike={() => { like(); heart(); }} corners={corners} battle={showsBattleStage(room)}
      onGift={giftsOn && room ? () => setGift({ uid: room.hostUid, name: host.name, username: hostUsername || undefined, kind: "host" }) : undefined}
      onShare={() => setSharing(true)} more={more}
      comment={{ kind: "input", send, maxLength: ROOM_CHAT_MAX, note: live.you?.muted ? "The host has muted you in this chat." : live.err || slow }}
      status={note || (room ? "" : "Joining…")}
      notice={room && (isRecorded(room) || room.away) ? <div className="flex flex-col items-start gap-1.5">
        {isRecorded(room) && <p className="inline-flex items-center gap-1.5 rounded-full bg-black/45 px-2.5 py-1 text-[11px] text-[#FFB4A2]" role="status"><span aria-hidden>●</span>{recordingNotice(room)}</p>}
        {room.away && <p data-away-note className="rounded-full bg-black/60 px-3.5 py-1.5 font-ui text-sm font-semibold text-white backdrop-blur" role="status">🌙 {room.hostName || "The host"} stepped away · back soon</p>}
      </div> : null}>
      {room && <LiveEntrance entrance={room.entrance} />}
      {/* ClockIt-Na live wars: the bar under the header; a viewer picks a side by gifting it (components/lives/LiveWars.tsx). */}
      {room?.battle && <div className="pointer-events-none absolute inset-x-3 top-[calc(env(safe-area-inset-top)_+_var(--lp-below,4rem))] z-10"><BattleBar id={id} room={room} me={me} onGift={giftsOn ? (s) => setGift({ uid: s.uid, name: s.name, username: s.username || undefined, kind: s.kind }) : undefined} /></div>}
      {room && <GiftShowWatcher uid={room.hostUid} toName={host.name} />}
      {gift && createPortal(<GiftButton sheetOnly onClose={() => setGift(null)} publisherUid={gift.uid} username={gift.username} toName={gift.name} toKind={gift.kind} context="live" liveId={id} />, document.body)}
      {reporting && room && createPortal(<ReportDialog kind="person" targetId={room.hostUid} extra={{ where: "a live", href: livePath, text: room.title }} onClose={() => setReporting(false)} />, document.body)}
      {sharing && <ShareMenu shareRef={null} url={creatorLink(`${window.location.origin}${livePath}`, room?.profile ? room.profile.hostUsername || room.hostUsername : undefined)} title={room?.title ?? "Live on #NotesApp"} onClose={() => setSharing(false)} onShared={() => void act({ action: "event", kind: "share" })} />}
    </LivePlayer>
  );
}

// The room's chat (lib/rooms.ts): everyone in the room types here while it's on; host and speakers are marked. The newest stays in view.
// On the live-rooms worker (live.on) the messages come over the room's WebSocket instead of a live read of the chat collection.
// perms: what I hold here (lib/rooms.ts MOD_PERMS, with the community moderators' chat powers): remove messages, mute in the chat,
// remove from the live, slow mode, pin. Each control shows only to those who hold it, and never against someone with as much say.
function RoomChatPanel({ id, me, room, relay, live, perms, act, open, onClose, onNew, remove, embedded }: { id: string; me: string; room: RoomDoc; relay: boolean; live: LiveChannel; perms: ModPerm[]; act: (body: Record<string, unknown>, tag?: string) => Promise<unknown>; open: boolean; onClose: () => void; onNew: () => void; remove: (messageId: string) => void; embedded?: boolean }) {
  const canRemove = perms.includes("chatRemove"), canMute = perms.includes("chatMute"), canBan = perms.includes("ban"), canPin = perms.includes("pin"), canSlow = perms.includes("slow");
  // Notes Live Studio (lib/studio.ts): put this comment on the programme, or keep it in the on-air queue.
  const canAir = perms.includes("onair") && studioOn(room);
  const onAirId = room.studio?.comment?.id;
  const air = (m: { id: string; from: string; name: string; avatar: string; text: string; src?: string }, op: "comment" | "queue") => void act({ action: "studio", op, message: { id: m.id, from: m.from, name: m.name, avatar: m.avatar, text: m.text, src: m.src } });
  const over = (u: string) => mayActOn(room, me, u, perms);
  const [pinText, setPinText] = useState("");
  const [pinOpen, setPinOpen] = useState(false);
  const [fsMsgs, setMsgs] = useState<(RoomChat & { id: string })[]>([]);
  // Slow mode switching on or off shows as a line too, from the room's own signal (the same for everyone in the room).
  const slowOn = relay && (live.status === "live" ? live.slow : room.chatSlow ?? 0) > 0;
  const [slowLines, setSlowLines] = useState<(RoomChat & { id: string })[]>([]);
  const prevSlow = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevSlow.current !== null && prevSlow.current !== slowOn) {
      const at = new Date().toISOString();
      setSlowLines((l) => [...l, { id: `slow_${at}`, from: "", name: "", avatar: "", text: slowOn ? "#Slow mode is on" : "#Slow mode is off", at, ev: "slow" }]);
    }
    prevSlow.current = slowOn;
  }, [slowOn]);
  const msgs = [...(live.on ? live.msgs : fsMsgs), ...slowLines].sort((a, b) => a.at.localeCompare(b.at));
  // LinkedIn Live (docs/CUBE_LIVE.md): the host's chat brings new LinkedIn comments in every 10 seconds (our server reads LinkedIn).
  const linkedinOn = room.status === "live" && room.hostUid === me && !!room.profile?.linkedin?.postUrn;
  // Media Studio Pro: YouTube and Facebook comments (lib/platform-comments-server.ts). The host's and the team's chats ask; the server reads
  // each platform at most as often as it allows, whoever asks, so several producers never bring a comment in twice.
  const platformsOn = room.status === "live" && (room.hostUid === me || perms.includes("onair")) && !!(room.profile?.youtube || room.profile?.facebook);
  useEffect(() => {
    if (!platformsOn) return;
    const pull = () => { void capi("/api/lives", { action: "comments_sync", id }).catch(() => {}); };
    pull();
    const t = window.setInterval(pull, 8_000);
    return () => window.clearInterval(t);
  }, [platformsOn, id]);
  useEffect(() => {
    if (!linkedinOn) return;
    const pull = () => { void capi("/api/lives", { action: "linkedin_sync", id }).catch(() => {}); };
    pull();
    const t = window.setInterval(pull, 10_000);
    return () => window.clearInterval(t);
  }, [linkedinOn, id]);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null); // others' messages already counted (null until the first load, which isn't "new")
  const onNewRef = useRef(onNew); onNewRef.current = onNew;
  const countNew = useCallback((list: { id: string; from: string; ev?: string }[]) => {
    if (!seen.current && !list.length) return; // still loading: the first messages aren't "new"
    const theirs = list.filter((m) => m.from !== me && !(m as { ev?: string }).ev).map((m) => m.id); // event lines don't count as unread
    if (seen.current) for (const mid of theirs) if (!seen.current.has(mid)) onNewRef.current();
    seen.current = new Set([...(seen.current ?? []), ...theirs]);
  }, [me]);
  useEffect(() => { if (live.on) countNew(live.msgs); }, [live.on, live.msgs, countNew]);
  useEffect(() => (live.on ? undefined : onSnapshot(query(collection(db, "communityRooms", id, "chat"), orderBy("at"), limitToLast(100)), (s) => {
    const list = s.docs.map((d) => ({ ...(d.data() as RoomChat), id: d.id }));
    countNew(list);
    setMsgs(list);
  }, () => {})), [id, live.on, countNew]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [msgs.length, open]);
  const mine = room.joined[me];
  async function send(e: React.FormEvent) {
    e.preventDefault();
    const t = text.trim();
    if (!t || (!mine && !relay)) return;
    setText(""); setErr("");
    // On the live-rooms worker, over the socket (slow mode and limits are held there); through the server while it's reconnecting.
    if (live.send(t.slice(0, ROOM_CHAT_MAX))) return;
    // Relay rooms: through the server, which holds slow mode in big rooms (lib/rooms-server.ts sendRoomChat).
    if (relay) { try { await capi("/api/community/rooms", { action: "chat", id, text: t.slice(0, ROOM_CHAT_MAX), src: clientChatSource() }); } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't send. Try again."); setText(t); } return; }
    if (!mine) return;
    try { await addDoc(collection(db, "communityRooms", id, "chat"), { from: me, name: mine.name, avatar: mine.avatar, text: t.slice(0, ROOM_CHAT_MAX), at: new Date().toISOString() } satisfies RoomChat); }
    catch { setErr("Couldn't send. Try again."); setText(t); }
  }
  const badge = (u: string) => (u === room.hostUid ? "Host" : room.speakers.includes(u) ? "Speaker" : "");
  return (
    <>
      {!embedded && (
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <p className="font-ui text-sm font-bold">Room chat</p>
          <button type="button" onClick={onClose} className="rounded-full px-2 text-xl text-white/60 hover:text-white lg:hidden" aria-label="Close the chat">×</button>
        </div>
      )}
      {room.pinned && (
        <div className="flex items-start gap-2 border-b border-white/10 bg-white/[0.06] px-4 py-2.5 text-sm">
          <span aria-hidden>📌</span>
          <p className="min-w-0 flex-1 whitespace-pre-line break-words"><span className="text-white/90">{room.pinned.text}</span><span className="block text-[11px] text-white/45">Pinned by {room.pinned.by === me ? "you" : room.pinned.byName}</span></p>
          {canPin && <button type="button" onClick={() => void act({ action: "pin", text: "" })} className="text-[11px] text-white/50 hover:text-white">Unpin</button>}
        </div>
      )}
      {canPin && (pinOpen
        ? <form className="flex gap-2 border-b border-white/10 px-4 py-2" onSubmit={(e) => { e.preventDefault(); if (pinText.trim()) void act({ action: "pin", text: pinText.trim() }).then(() => { setPinText(""); setPinOpen(false); }); }}>
            <input value={pinText} onChange={(e) => setPinText(e.target.value)} maxLength={ROOM_CHAT_MAX} placeholder="An announcement for everyone" aria-label="Pin an announcement" className="min-w-0 flex-1 rounded-full bg-white/10 px-3 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none" />
            <button className="rounded-full bg-white px-3 py-1.5 font-ui text-xs font-bold text-ink" disabled={!pinText.trim()}>Pin</button>
          </form>
        : <button type="button" onClick={() => setPinOpen(true)} className="border-b border-white/10 px-4 py-1.5 text-left text-[11px] text-white/50 hover:text-white">📌 Pin an announcement</button>)}
      <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
        {!msgs.length && <p className="pt-6 text-center text-sm text-white/45">Say hello, ask a question, or send an amen. Everyone in the room sees it while the room is on.</p>}
        {msgs.map((m) => m.ev ? (
          // What happened in the live (joined, gifted, liked, shared, followed, burst mode, slow mode): a divider, like the day lines in Messages.
          <div key={m.id} className="flex items-center gap-3 py-0.5" role="note" data-room-event={m.ev}>
            <span className="h-px flex-1 bg-white/15" />
            <span className="max-w-[80%] text-center font-mono text-[10.5px] uppercase leading-snug tracking-[0.14em] text-white/55">{m.text}</span>
            <span className="h-px flex-1 bg-white/15" />
          </div>
        ) : (
          <div key={m.id} className="group flex gap-2.5">
            <Avatar src={m.avatar} alt="" size={30} className="!h-[30px] !w-[30px] shrink-0 rounded-full" />
            <div className="min-w-0 flex-1">
              <p className="font-ui text-xs">{showsSources(room.profile) && <SourceMark src={chatSourceOf(m)} className="mr-1.5" />}<span className="font-bold text-white/90">{m.from === me ? "You" : m.name}</span>{m.from !== me && room.profile?.gifts !== false && !/^(linkedin|youtube|facebook):/.test(m.from) && <span className="ml-1 inline-block align-middle"><PersonActions uid={m.from} name={m.name} toKind={m.from === room.hostUid ? "host" : room.speakers.includes(m.from) ? "speaker" : "commenter"} context="live" liveId={id} where="a live's chat" text={m.text} dark compact /></span>}{badge(m.from) && <span className="ml-1.5 rounded bg-white/10 px-1.5 py-px text-[10px] uppercase tracking-wide text-white/60">{badge(m.from)}</span>}<span className="ml-1.5 text-white/35">{ago(m.at)}</span></p>
              <p className="whitespace-pre-line break-words text-sm text-white/85">{m.text}</p>
            </div>
            {(canPin || canAir || (m.from !== me && over(m.from) && (canRemove || canMute || canBan))) && (
              <span className={`flex flex-col items-end gap-0.5 self-start focus-within:opacity-100 group-hover:opacity-100 ${canAir ? "opacity-70" : "opacity-0"}`}>
                {canAir && (onAirId === m.id
                  ? <button type="button" onClick={() => void act({ action: "studio", op: "comment", message: null })} className="rounded bg-[#E5122F] px-1.5 py-0.5 text-[10px] font-extrabold text-white">ON AIR · take off</button>
                  : <button type="button" onClick={() => air(m, "comment")} className="rounded bg-white px-1.5 py-0.5 text-[10px] font-extrabold text-ink">Show on stage</button>)}
                {canAir && onAirId !== m.id && <button type="button" onClick={() => air(m, "queue")} className="text-[11px] text-white/40 hover:text-white">Queue</button>}
                {canPin && <button type="button" onClick={() => void act({ action: "pin", text: m.text })} className="text-[11px] text-white/40 hover:text-white">Pin</button>}
                {m.from !== me && over(m.from) && canRemove && <button type="button" onClick={() => { if (!live.remove(m.id)) remove(m.id); }} className="text-[11px] text-white/40 hover:text-white">Remove</button>}
                {m.from !== me && over(m.from) && canMute && live.status === "live" && (live.mutedList.includes(m.from)
                  ? <button type="button" onClick={() => live.mute(m.from, false)} className="text-[11px] text-white/40 hover:text-white">Unmute</button>
                  : <button type="button" onClick={() => live.mute(m.from, true)} className="text-[11px] text-white/40 hover:text-white">Mute</button>)}
                {m.from !== me && over(m.from) && canBan && <button type="button" onClick={() => { if (confirm(`Remove ${m.name} from this live?`)) void act({ action: "ban", uid: m.from }); }} className="text-[11px] text-white/40 hover:text-white">Remove from live</button>}
              </span>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="flex items-center gap-2 border-t border-white/10 p-3 pb-[calc(env(safe-area-inset-bottom)_+_0.75rem)]">
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={ROOM_CHAT_MAX} placeholder="Drop a note in the room…" aria-label="Drop a note in the room" className="min-w-0 flex-1 rounded-full bg-white/10 px-4 py-2.5 text-sm text-white placeholder:text-white/40 focus:bg-white/15 focus:outline-none" />
        <button className="rounded-full bg-white px-4 py-2.5 font-ui text-sm font-bold text-ink disabled:opacity-40" disabled={!text.trim()}>Send</button>
      </form>
      {relay && (live.status === "live" ? live.slow : room.chatSlow ?? 0) > 0 && room.hostUid !== me && !room.speakers.includes(me) && <p className="px-4 pb-2 text-xs text-white/45">Slow mode: one message every {live.status === "live" ? live.slow : room.chatSlow} seconds each.</p>}
      {live.status === "live" && canSlow && (
        <p className="flex items-center gap-2 px-4 pb-2 text-xs text-white/55">Slow mode{live.hostSlow === null ? ` (automatic${live.slow ? ": on" : ": off"})` : live.hostSlow ? ": on" : ": off"}
          <button type="button" onClick={() => live.setSlow(live.hostSlow === true ? false : live.hostSlow === false ? null : true)} className="rounded-full bg-white/10 px-2 py-0.5 font-semibold hover:bg-white/20">{live.hostSlow === true ? "Turn off" : live.hostSlow === false ? "Automatic" : "Turn on"}</button>
        </p>
      )}
      {live.you?.muted && <p className="px-4 pb-2 text-xs text-white/45">The host has muted you in this chat.</p>}
      {canMute && live.status === "live" && live.mutedList.length > 0 && (
        <p className="flex flex-wrap items-center gap-1.5 px-4 pb-2 text-xs text-white/55">Muted in the chat:
          {live.mutedList.map((u) => <button key={u} type="button" onClick={() => live.mute(u, false)} className="rounded-full bg-white/10 px-2 py-0.5 hover:bg-white/20" aria-label={`Unmute ${msgs.find((x) => x.from === u)?.name ?? "them"}`}>{msgs.find((x) => x.from === u)?.name ?? "Someone"} · Unmute</button>)}
        </p>
      )}
      {live.status === "fallback" && <p className="px-4 pb-2 text-xs text-white/45">Reconnecting the live chat… new messages show every few seconds meanwhile.</p>}
      {(err || live.err) && <p className="px-4 pb-2 text-xs text-[#FF6B6B]" role="alert">{err || live.err}</p>}
    </>
  );
}

// Relay rooms: who is listening, a page at a time from the server (a big room's listeners aren't on the room doc). The host can invite
// anyone here to speak.
function RoomPeople({ id, me, busy, actionsFor, onClose }: { id: string; me: string; busy: string; actionsFor: (uid: string, name: string) => { label: string; run: () => void }[]; onClose: () => void }) {
  const [people, setPeople] = useState<{ uid: string; name: string; avatar: string; hand: boolean }[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (after: string | null) => {
    setLoading(true);
    try {
      const r = await capi<{ people: typeof people; next: string | null }>("/api/community/rooms", { action: "people", id, after });
      setPeople((p) => (after ? [...p, ...r.people] : r.people)); setNext(r.next);
    } catch { /* the count above still shows */ } finally { setLoading(false); }
  }, [id]);
  useEffect(() => { void load(null); }, [load]);
  return (
    <div className="mt-3 rounded-2xl bg-white/[0.06] p-4">
      <div className="flex items-center justify-between"><p className="font-ui text-sm font-bold">People here</p><button type="button" onClick={onClose} className="text-xs text-white/60 underline">Hide</button></div>
      <ul className="mt-3 grid grid-cols-4 gap-3 sm:grid-cols-8">
        {people.map((p) => (
          <Person key={p.uid} name={p.uid === me ? "You" : p.name} avatar={p.avatar} hand={p.hand}
            actions={actionsFor(p.uid, p.name)} busy={busy === p.uid} />
        ))}
      </ul>
      {next && <button type="button" disabled={loading} onClick={() => load(next)} className="mt-3 rounded-full bg-white/10 px-4 py-2 font-ui text-xs font-semibold hover:bg-white/20 disabled:opacity-40">More</button>}
      {!loading && !people.length && <p className="text-xs text-white/50">Nobody is listening yet.</p>}
    </div>
  );
}

// Mute switches the microphone's track off (on stage only); listeners have no microphone at all.
// locked: the host or a moderator turned it off; it stays off until they turn it back on.
function MuteButton({ muted, locked, onToggle }: { muted: boolean; locked?: boolean; onToggle: () => void }) {
  return (
    <span className="flex flex-col items-center">
      <button type="button" onClick={onToggle} disabled={locked} aria-pressed={muted} aria-label={locked ? "Your mic was turned off by the host" : muted ? "Unmute" : "Mute"} className={`flex h-14 w-14 items-center justify-center rounded-full text-xl ${muted ? "bg-white text-ink" : "bg-white/[0.12] hover:bg-white/20"} disabled:opacity-70`}><MicIcon off={muted} /></button>
      {locked && <span className="mt-1 text-[10px] text-white/55">Turned off by the host</span>}
    </span>
  );
}

// muted: a speaker the host or a moderator turned off (phone to phone, every phone leaves their sound out).
function RemoteAudio({ stream, muted, volume = 1 }: { stream: MediaStream; muted?: boolean; volume?: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream; }, [stream]);
  useEffect(() => { if (ref.current) ref.current.volume = Math.min(1, Math.max(0, volume)); }, [volume]);
  return <audio ref={ref} autoPlay muted={muted} className="hidden" />;
}

export function Person({ name, avatar, big, talking, badge, hand, micOff, actions = [], busy, startOpen }: { name: string; avatar: string; big?: boolean; talking?: boolean; badge?: string; hand?: boolean; micOff?: boolean; actions?: { label: string; run: () => void }[]; busy?: boolean; startOpen?: boolean }) {
  const [menu, setMenu] = useState(!!startOpen);
  return (
    <li className="relative flex flex-col items-center text-center">
      <button type="button" disabled={!actions.length} aria-haspopup={actions.length ? "menu" : undefined} aria-expanded={actions.length ? menu : undefined} onClick={() => setMenu((v) => !v)} className={`relative rounded-full transition ${talking ? "ring-4 ring-[#4ADE80] ring-offset-2 ring-offset-ink" : "ring-2 ring-white/10"}`}>
        <Avatar src={avatar} alt="" size={big ? 72 : 48} className={`${big ? "!h-16 !w-16 sm:!h-20 sm:!w-20" : "!h-12 !w-12"} rounded-full`} />
        {hand && <span className="absolute -right-1 -top-1 text-lg" aria-label="Hand raised">✋</span>}
        {micOff && <span className="absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-[#E5383B] text-white ring-2 ring-ink" aria-label="Mic turned off"><MicIcon off /></span>}
      </button>
      <span className={`mt-1.5 line-clamp-1 font-ui ${big ? "text-sm" : "text-[11px]"} text-white/90`}>{name}</span>
      {badge && <span className="font-ui text-[10px] uppercase tracking-wide text-white/45">{badge}</span>}
      {menu && actions.length > 0 && (
        <div role="menu" className="absolute top-full z-20 mt-1 flex min-w-[10rem] flex-col overflow-hidden rounded-2xl bg-white py-1 text-left shadow-xl">
          {actions.map((a) => (
            <button key={a.label} role="menuitem" type="button" disabled={busy} onClick={() => { setMenu(false); a.run(); }} className={`whitespace-nowrap px-4 py-2 text-left font-ui text-xs font-semibold hover:bg-black/5 ${/Remove/.test(a.label) ? "text-red-700" : "text-ink"}`}>{a.label}</button>
          ))}
        </div>
      )}
    </li>
  );
}

// Live mode: the cameras up on stage, or the poster while none is (or on Audio only). A poster is only a picture.
function LiveScreen({ crops, mirrorMe, videos, myCam, poster, audioOnly, videoUp, nameOf }: { crops: Record<string, Crop>; mirrorMe: boolean; videos: Record<string, MediaStream>; myCam: MediaStream | null; poster: string; audioOnly: boolean; videoUp: boolean; nameOf: (uid: string) => string }) {
  const tiles = [...Object.entries(videos), ...(myCam ? [["me", myCam] as [string, MediaStream]] : [])];
  if (tiles.length && !(audioOnly && !myCam)) {
    return (
      <div className={`mb-6 grid gap-2 ${tiles.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
        {tiles.map(([u, st]) => <VideoTile key={u} stream={st} crop={crops[u]} mine={u === "me" && mirrorMe} label={u === "me" ? "You" : nameOf(u)} />)}
      </div>
    );
  }
  if (!poster && !(audioOnly && videoUp)) return null;
  return (
    <div className="relative mb-6 overflow-hidden rounded-2xl bg-white/[0.06]">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {poster ? <img src={poster} alt="The room's poster" className="max-h-[45vh] w-full object-cover" /> : <div className="h-40" />}
      {audioOnly && videoUp && <p className="absolute inset-x-0 bottom-0 bg-black/55 px-3 py-2 text-xs">Video is on. You&apos;re on Audio only to save data: tap 🔈 Audio only to watch.</p>}
    </div>
  );
}

function VideoTile({ stream, crop, mine, label }: { stream: MediaStream; crop?: Crop; mine: boolean; label: string }) {
  return (
    <div className="relative overflow-hidden rounded-2xl bg-black">
      <div className="relative aspect-video w-full"><CutVideo stream={stream} crop={crop} mirror={mine} /></div>
      {label && <span className="absolute bottom-2 left-2 rounded bg-black/55 px-2 py-0.5 font-ui text-[11px]">{label}</span>}
    </div>
  );
}

// The poster: upload a picture (made WebP and kept in our storage, like any upload), the profile picture, the challenge art, or none.
export function PosterChoice({ value, onChange, onError, light }: { value: { source: PosterSource; url?: string; preview?: string }; onChange: (p: { source: PosterSource; url?: string; preview?: string }) => void; onError: (m: string) => void; light?: boolean }) {
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const chip = (on: boolean) => `rounded-full px-3 py-1 font-ui text-xs font-semibold ${light ? (on ? "bg-crimson text-paper" : "border border-rule text-ink") : on ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`;
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try { const url = await uploadToR2(f, "poster"); onChange({ source: "upload", url, preview: url }); }
    catch (e) { onError(e instanceof Error ? e.message : "Couldn't upload the poster."); }
    finally { setBusy(false); if (file.current) file.current.value = ""; }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className={`text-xs ${light ? "text-slate" : "text-white/60"}`}>Poster (shown while video is off):</span>
      <button type="button" disabled={busy} onClick={() => file.current?.click()} className={chip(value.source === "upload")}>{busy ? "Uploading…" : "Upload"}</button>
      <button type="button" onClick={() => onChange({ source: "profile" })} className={chip(value.source === "profile")}>My profile picture</button>
      <button type="button" onClick={() => onChange({ source: "challenge", preview: CHALLENGE_POSTER })} className={chip(value.source === "challenge")}>Challenge art</button>
      <button type="button" onClick={() => onChange({ source: "none" })} className={chip(value.source === "none")}>None</button>
      <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {value.preview && <img src={value.preview} alt="" className="h-10 w-16 rounded object-cover" />}
    </div>
  );
}
