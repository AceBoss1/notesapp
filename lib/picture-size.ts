// Sharper live video (owner, 30 Dec 2026: "can we also set 1080 for streams that go only to a live led stream in event not to Internet
// viewers ... maybe we select accounts that can have these features and approve them"; and later that day: "give a choice of view... 480 for slow
// connections and 720 for good connections... if our end suffers it pushes everyone to 480", "volunteer cameras input should be least 720p or
// 1080p", "If volunteer cant hold 720p... it would be allowed in with 480p"). Pure and client-safe; the server side is
// lib/picture-size-server.ts and the page is Admin → Picture size. docs/PICTURE_SIZE.md.
//
// Every live's cameras are held to Admin → Limits (480p by default). In an approved live every camera, the host's, a reporter's, a caller's or a
// phone's, goes up in up to three sizes at once (WebRTC simulcast: one track, three pictures), and the relay hands each screen the one it asks for:
//   - small: the usual 480p. Everyone's, unless they choose otherwise.
//   - big: 720p, for viewers who choose it and for what goes out (YouTube, Facebook, OBS, the crowd page).
//   - full: 1080p, only while an approved screen is watching (an event's LED screen, a viewing centre). Nobody else can ask for it.
// A phone whose network can't carry the bigger ones drops them by itself and stays on air; the producer sees each camera's size.
// When our side is under strain (`saver` below) every viewer gets the small one, and nobody's picture stops. Nothing changes for anyone while
// the switch is off, and it starts off. When an approval ends, the bigger sizes stop and the live carries on.
//
// serverConfig/pictureSize (server-only) holds the switches and the list; pictureSizeLog every change; pictureUse/{uid} the hours used.
import { layoutFor, programTiles, type StudioState } from "./studio";

export const PICTURE_SIZES = ["online", "screen"] as const;
export type PictureSize = (typeof PICTURE_SIZES)[number];
export const isPictureSize = (v: unknown): v is PictureSize => (PICTURE_SIZES as readonly unknown[]).includes(v);
// The big picture for each: its height and the most it may use.
export type Sharp = { height: number; kbps: number };
export const SHARP: Record<PictureSize, Sharp> = { online: { height: 720, kbps: 2_000 }, screen: { height: 1080, kbps: 4_500 } };
export const SIZE_LABEL: Record<PictureSize, string> = { online: "720p online", screen: "1080p screens" };

export type PictureEntry = { uid: string; label: string; sizes: PictureSize[]; from: string; until: string; hours: number; at: string; byEmail?: string; off?: boolean };
// usd: what one live's 720p viewing may cost an hour before its viewers move to 480p. saver: every live's viewers on 480p now.
// recorder: the crowd page moves to 480p when the recorder falls behind.
export type PictureConfig = { on: boolean; election: boolean; usd: number; recorder: boolean; saver: boolean; entries: PictureEntry[]; at?: string; byEmail?: string };
export const PICTURE_OFF: PictureConfig = { on: false, election: true, usd: 5, recorder: true, saver: false, entries: [] };
export const PICTURE_ENTRIES_MAX = 300;
export const PICTURE_USD_MAX = 20;
export const PICTURE_HOURS_MAX = 1_000;
export const PICTURE_DAYS_MAX = 366;
const DAY_MS = 86_400_000;

// ── Who has it ──
// The hours used under one approval. for: the approval's own time, so approving again starts from nothing.
export type PictureUse = { for: string; usedMs: number; at?: string; room?: string };
export const usedMsOf = (e: Pick<PictureEntry, "at">, u: PictureUse | null | undefined) => (u && u.for === e.at ? Math.max(0, u.usedMs) : 0);
export const hoursLeftMs = (e: Pick<PictureEntry, "at" | "hours">, u: PictureUse | null | undefined) => Math.max(0, e.hours * 3_600_000 - usedMsOf(e, u));
export type EntryState = "on" | "soon" | "off" | "ended" | "used";
export function entryState(e: PictureEntry, u: PictureUse | null | undefined, now = Date.now()): EntryState {
  if (e.off) return "off";
  if (now >= Date.parse(e.until)) return "ended";
  if (hoursLeftMs(e, u) <= 0) return "used";
  return now < Date.parse(e.from) ? "soon" : "on";
}
// What a live may send now. by: "account" uses up the approval's hours; "election" (the election list, 720p only) has none.
export type Approved = Sharp & { size: PictureSize; by: "account" | "election" };
export function approvedFor(c: PictureConfig | null | undefined, uid: string, size: PictureSize, o: { election?: boolean; use?: PictureUse | null }, now = Date.now()): Approved | null {
  if (!c?.on) return null;
  if (size === "online" && c.election && o.election) return { ...SHARP[size], size, by: "election" };
  const e = c.entries.find((x) => x.uid === uid);
  return e && e.sizes.includes(size) && entryState(e, o.use, now) === "on" ? { ...SHARP[size], size, by: "account" } : null;
}

// ── In a live ──
// The room carries `sharp` while its cameras may send the bigger sizes (server-written). sharpSeats[uid] false: held to 480p, by a producer or by
// the person sending, whose data it is. wideAt: when an approved 1080p screen last said it's watching. camSize: what each camera is really sending.
type SharpRoom = { hostUid: string; sharp?: Approved | null; sharpSeats?: Record<string, boolean>; wideAt?: string };
export const sendsSharp = (r: SharpRoom, uid: string) => !!r.sharp && r.sharpSeats?.[uid] !== false;
export const WIDE_BEAT_MS = 60_000, WIDE_GONE_MS = 180_000;
export const isWide = (r: Pick<SharpRoom, "sharp" | "wideAt">, now = Date.now()) => !!r.sharp && !!r.wideAt && now - Date.parse(r.wideAt) < WIDE_GONE_MS;
// 1080p goes up only from a camera that's on air, while a screen that may show it is watching: it's the sender's data.
export const sendsFull = (r: SharpRoom, uid: string, onAir: boolean, now = Date.now()) => onAir && sendsSharp(r, uid) && isWide(r, now);

export type ViewSize = "small" | "big" | "full";
// The three pictures on one track. Named so that the biggest comes first in the alphabet, which is how the relay ranks them when it has to pick
// another (Cloudflare's "asciibetical"); listed small first, so a phone short of upload drops the biggest first and keeps the small.
export const RID: Record<ViewSize, string> = { full: "a", big: "b", small: "c" };
export type SmallCap = { kbps: number; fps: number; height: number };
// shortSide: what the camera gives now. The three are always agreed when the camera goes up, whatever is sent at first, so that a size can start
// or stop later without the camera going down. null: this camera has nothing more to give, so it sends one size, as everywhere else.
// The part of the browser's RTCRtpEncodingParameters used here, written out: the live-rooms worker shares this file and has no browser types.
export type Encoding = { rid?: string; active?: boolean; maxBitrate?: number; maxFramerate?: number; scaleResolutionDownBy?: number };
export function sharpEncodings(small: SmallCap, shortSide: number, on: { big: boolean; full: boolean }): (Encoding & { rid: string })[] | null {
  if (shortSide <= small.height * 1.1) return null;
  const fps = Math.max(small.fps, 25), room = (h: number) => shortSide > h * 0.9;
  return [
    { rid: RID.small, scaleResolutionDownBy: Math.max(1, shortSide / small.height), maxBitrate: small.kbps * 1000, maxFramerate: small.fps },
    { rid: RID.big, scaleResolutionDownBy: Math.max(1, shortSide / SHARP.online.height), maxBitrate: SHARP.online.kbps * 1000, maxFramerate: fps, active: on.big },
    { rid: RID.full, scaleResolutionDownBy: Math.max(1, shortSide / SHARP.screen.height), maxBitrate: SHARP.screen.kbps * 1000, maxFramerate: fps, active: on.full && room(SHARP.screen.height) },
  ];
}
export const sharpConstraints = (height: number, facing?: string) => ({
  width: { ideal: Math.round((height * 16) / 9) }, height: { ideal: height, max: height }, frameRate: { ideal: 25, max: 30 }, ...(facing ? { facingMode: { ideal: facing } } : {}),
});
// What the relay is asked for (Cloudflare Realtime SFU, simulcast). Small and big never climb by themselves: nobody gets, or costs, more than
// they asked for. A 1080p screen steps down by itself on a bad line.
export type Simulcast = { preferredRid: string; priorityOrdering: "none" | "asciibetical"; ridNotAvailable: "asciibetical" };
export const simulcastFor = (size: ViewSize): Simulcast => ({ preferredRid: RID[size], priorityOrdering: size === "full" ? "asciibetical" : "none", ridNotAvailable: "asciibetical" });
export const cleanViewSize = (v: unknown, most: ViewSize = "full"): ViewSize => (v === "full" ? most : v === "big" && most !== "small" ? "big" : "small");

// Which size each camera is worth, from how wide it's drawn in the programme (components/studio/program.css: the tiles share about 95% of the
// frame). frame: 1280 for a viewer's 720p and what we send out, 1920 for a 1080p screen. Two people side by side get about 600 of 1,280 pixels
// each, which 480p already fills.
export function sizesFor(studio: Pick<StudioState, "layout" | "focus" | "screen"> | null | undefined, onAir: readonly string[], hostUid: string, frame: 1280 | 1920, most: ViewSize): Record<string, ViewSize> {
  const tiles = studio ? programTiles(studio, onAir, hostUid) : [...onAir], n = tiles.length;
  const layout = studio ? layoutFor(studio.layout, n, !!studio.screen) : n <= 1 ? "solo" : "grid";
  const share = (i: number) => (layout === "solo" ? 1 : layout === "spotlight" ? (i ? 0.3 : 0.7) : layout === "pip" ? (i ? 0.16 : 1) : layout === "quarter" ? (i ? 0.4 : 1) : layout === "row" ? 1 / n : n <= 4 ? 0.5 : 0.33);
  return Object.fromEntries(tiles.map((u, i) => { const px = share(i) * frame * 0.95; return [u, cleanViewSize(px <= 820 ? "small" : px <= 1300 ? "big" : "full", most)]; }));
}

// ── What each camera is really sending ──
// Read by the sender's own browser from its connection (RTCOutboundRtpStreamStats, one row for each size), and written to the room when it changes.
export type SentRow = { rid?: string; frameHeight?: number; frameWidth?: number; framesPerSecond?: number };
export const CAM_SIZES = [1080, 720, 480, 240] as const;
export type CamSize = (typeof CAM_SIZES)[number];
export const isCamSize = (v: unknown): v is CamSize => (CAM_SIZES as readonly unknown[]).includes(v);
// The nearest name for a picture's short side, a little under counting as that size (a phone sends 704 lines for 720p).
export const camSizeOf = (w: number, h: number): CamSize | null => { const s = Math.min(w, h); return s <= 0 ? null : CAM_SIZES.find((x) => s >= x * 0.85) ?? 240; };
export function sentSize(rows: readonly SentRow[]): CamSize | null {
  const going = rows.filter((r) => (r.framesPerSecond ?? 0) >= 5).map((r) => camSizeOf(r.frameWidth ?? 0, r.frameHeight ?? 0)).filter((x): x is CamSize => !!x);
  return going.length ? (Math.max(...going) as CamSize) : null;
}
export const CAM_SIZE_EVERY_MS = 10_000; // the same answer twice, this far apart, before the producer is told of a change
export const softFull = (size: number | undefined) => !!size && size < 720;

// ── The viewer's choice ──
// 480p or 720p, remembered on the device. With no choice made, a connection known to be good starts at 720p; a slow one, mobile data (it's their
// money) and one the browser says nothing about start at 480p.
export type NetLike = { effectiveType?: string; saveData?: boolean; type?: string; downlink?: number } | null | undefined;
export const VIEW_KEY = "rooms.view";
export function startsBig(stored: string | null | undefined, net: NetLike): boolean {
  if (stored === "720" || stored === "480") return stored === "720";
  return !!net && !net.saveData && net.type !== "cellular" && net.effectiveType === "4g" && (net.downlink ?? 0) >= 5;
}
// A 720p viewer whose line can't carry it goes to 480p by themselves: more than this share of the packets lost, or the picture freezing.
export type InboundRow = { lost: number; got: number; freezes: number };
export const lineTooWeak = (was: InboundRow, is: InboundRow) => { const got = is.got - was.got, lost = is.lost - was.lost; return got + lost > 200 && (lost / (got + lost) > 0.05 || is.freezes - was.freezes >= 2); };

// ── When our side is under strain ──
// room.saver: this live's viewers are on 480p for now. cost: their 720p viewing passed Admin's hourly figure; producer: the live's own switch;
// admin: every live at once. (The recorder falling behind only touches the crowd page: lib/crowd.ts.) n: how many were watching then.
export type Saver = { at: string; why: "cost" | "producer" | "admin"; n?: number };
export const SAVER_TEXT = "A lot of people are watching, so everyone is on 480p for now. 720p comes back by itself.";
// Back to 720p once a fifth of them have left; with no count to go by, after half an hour.
export const saverOver = (s: Saver, listening: number | undefined, now: number) => s.why === "cost" && (s.n && listening !== undefined ? listening <= s.n * 0.8 : now - Date.parse(s.at) > 30 * 60_000);

// ── The people in the live who are on 720p ──
// communityRooms/{id}/live/sharp: { seats: { uid: when last said } }. Said again every SEAT_BEAT_MS; one not heard from for SEAT_GONE_MS has gone.
export const SEAT_BEAT_MS = 8 * 60_000, SEAT_GONE_MS = 18 * 60_000;
export const seatsNow = (seats: Record<string, string> | null | undefined, now: number) => Object.fromEntries(Object.entries(seats ?? {}).filter(([, at]) => now - Date.parse(at) < SEAT_GONE_MS));
// How many can watch one 720p camera for that much an hour.
export const seatsFor = (usd: number) => Math.floor(usd / usdPerHour(SHARP.online.kbps) + 1e-9);

// ── What a super admin sends ──
export type EntryInput = { sizes?: unknown; from?: unknown; until?: unknown; hours?: unknown };
export function cleanEntry(i: EntryInput, now = Date.now()): { ok: true; sizes: PictureSize[]; from: string; until: string; hours: number } | { ok: false; error: string } {
  const sizes = PICTURE_SIZES.filter((s) => Array.isArray(i.sizes) && i.sizes.includes(s));
  if (!sizes.length) return { ok: false, error: "Choose 720p online, 1080p screens, or both." };
  const from = Date.parse(String(i.from ?? "")), until = Date.parse(String(i.until ?? "")), hours = Number(i.hours);
  if (!Number.isFinite(from) || !Number.isFinite(until)) return { ok: false, error: "Choose when it starts and ends." };
  if (until <= from) return { ok: false, error: "It must end after it starts." };
  if (until <= now) return { ok: false, error: "The end has passed already." };
  if (until - from > PICTURE_DAYS_MAX * DAY_MS) return { ok: false, error: "One approval can run for at most a year." };
  if (!Number.isInteger(hours) || hours < 1 || hours > PICTURE_HOURS_MAX) return { ok: false, error: `Hours go from 1 to ${PICTURE_HOURS_MAX.toLocaleString("en-GB")}.` };
  return { ok: true, sizes, from: new Date(from).toISOString(), until: new Date(until).toISOString(), hours };
}
export type SwitchInput = { on?: unknown; election?: unknown; usd?: unknown; recorder?: unknown; saver?: unknown };
export type Switches = Pick<PictureConfig, "on" | "election" | "usd" | "recorder" | "saver">;
export function cleanSwitches(i: SwitchInput, cur: PictureConfig): ({ ok: true } & Switches) | { ok: false; error: string } {
  const usd = i.usd === undefined ? cur.usd : Number(i.usd), flag = (k: "on" | "election" | "recorder" | "saver") => (i[k] === undefined ? cur[k] : i[k] === true);
  if (!Number.isFinite(usd) || usd < 0 || usd > PICTURE_USD_MAX) return { ok: false, error: `Choose from $0 to $${PICTURE_USD_MAX} an hour.` };
  return { ok: true, on: flag("on"), election: flag("election"), usd: Math.round(usd * 100) / 100, recorder: flag("recorder"), saver: flag("saver") };
}

// ── What it costs ── (the relay's price: Cloudflare Realtime SFU, $0.05 a GB sent out after 1,000 GB a month free; read 30 Dec 2026)
export const RELAY_USD_PER_GB = 0.05;
export const gbPerHour = (kbps: number) => (kbps * 3_600) / 8 / 1e6;
export const usdPerHour = (kbps: number) => gbPerHour(kbps) * RELAY_USD_PER_GB;
// What a volunteer's phone sends in an hour, and the upload it needs (a third more than it sends, so that it holds): their sound, and every size
// up to the one named, since a phone at 720p sends 480p too.
const SOUND_KBPS = 40;
export function sendingNeeds(size: 480 | 720 | 1080, small = 600): { gb: number; mbps: number } {
  const kbps = SOUND_KBPS + small + (size >= 720 ? SHARP.online.kbps : 0) + (size >= 1080 ? SHARP.screen.kbps : 0);
  return { gb: gbPerHour(kbps), mbps: Math.ceil(kbps / 0.75 / 1000) };
}

// What a volunteer's phone says about its own picture (components/studio/SendingSize.tsx). small: the usual size's bitrate, from Admin.
export const sendingText = (size: number, held: boolean, small?: number) => (softFull(size)
  ? held ? "You're sending 480p, to save data." : "You're sending 480p. It can still go on air. For 720p, move to a stronger signal or WiFi."
  : `You're sending ${size}p. That's about ${sendingNeeds(size >= 1080 ? 1080 : 720, small).gb.toFixed(1)} GB an hour of your data.`);
