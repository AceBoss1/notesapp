// A live's finished picture on one screen, by a private link (owner, 30 Dec 2026: "set 1080 for streams that go only to a live led stream in
// event", "for 1080p we are sending 1 stream max via obs ... and we are sending 720 while obs upscales it to 1080p", "viewer centres we give
// 1080p"). Pure and client-safe; the server side is lib/screen-link-server.ts, the page /rooms/screen/{key} (components/studio/ScreenPage.tsx).
// docs/EVENT_SCREEN.md.
//
// The page draws the programme itself at the size of the screen it's on, so names and titles are sharp at 1080p, and receives the cameras over
// the relay. Whoever has the link sees the programme and hears it, and nothing else. Three uses:
//   - screen: an LED screen at an event, with cameras plugged into that computer as well, which go on working with no internet. 1080p; the
//     host's account must be approved for it (lib/picture-size.ts).
//   - centre: an approved viewing centre. 1080p, on its own account's approval.
//   - obs: the picture for OBS, which sends it to YouTube, Facebook or LinkedIn at 1080p. Cameras come at 720p, and OBS's page enlarges them.
import type { ViewSize } from "./picture-size";

export const SCREEN_USES = ["screen", "obs", "centre"] as const;
export type ScreenUse = (typeof SCREEN_USES)[number];
export const isScreenUse = (v: unknown): v is ScreenUse => (SCREEN_USES as readonly unknown[]).includes(v);
export const SCREEN_MOST: Record<ScreenUse, ViewSize> = { screen: "full", centre: "full", obs: "big" };
export const SCREEN_KEY = /^[a-z2-9]{24}$/;
export const SCREEN_POLL_MS = 2_000;
export const SCREEN_SEEN_MS = 20_000; // how often a screen's "I'm here" is written
export const SCREEN_GONE_MS = 60_000;
export const screenOpen = (seenAt: string | undefined, now = Date.now()) => !!seenAt && now - Date.parse(seenAt) < SCREEN_GONE_MS;
export const SCREEN_NEEDS = "This account isn't approved for 1080p screens. A super admin can approve it in Admin → Picture size.";

// ── On the event's computer ──
// Cameras plugged into it are extra tiles, named "local:<n>". pick: 0 is what the producer has on air; 1 to 9 one camera full screen, plugged-in
// ones first, in the order they were added. Works with no internet, since none of it leaves the computer.
export const isLocal = (u: string) => u.startsWith("local:");
export type ScreenCam = { uid: string; name: string; local: boolean };
export const camsFor = (local: readonly { uid: string; name: string }[], onAir: readonly { uid: string; name: string }[]): ScreenCam[] =>
  [...local.map((c) => ({ ...c, local: true })), ...onAir.map((c) => ({ uid: c.uid, name: c.name, local: false }))].slice(0, 9);
// What the hall sees now. offline: nothing has come from the live for a few seconds. A camera that comes over the internet has frozen by then, so
// the first plugged-in camera takes its place until the internet is back.
export function shownOn(pick: string, cams: readonly ScreenCam[], offline: boolean): { solo: string | null; standIn: boolean } {
  const chosen = cams.find((c) => c.uid === pick), local = cams.find((c) => c.local);
  if (offline && !chosen?.local && local) return { solo: local.uid, standIn: true };
  return { solo: chosen?.uid ?? null, standIn: false };
}
export const OFFLINE_AFTER_MS = 8_000;

// ── OBS ──
// What the computer running OBS needs to send, from OBS's own advice to keep the bitrate to three quarters of the upload
// (obsproject.com/kb/stream-connection-troubleshooting). 6,000 kbps is LinkedIn's and Facebook's most, and enough for YouTube at 1080p.
export const OBS_KBPS = 6_000;
export const obsUpload = (platforms: number) => Math.ceil(((OBS_KBPS + 160) * platforms) / 0.75 / 1_000);
