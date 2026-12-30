// WHIP (RFC 9725), the way screen-sharing and streaming apps send video over WebRTC: one POST with the app's offer, answered with ours.
// These are the parts that only read or change the text of an offer or an answer; lib/studio-feeds-server.ts does the rest.
// Pure and tested in tests/studio/feeds.test.ts.

export type OfferPart = { kind: string; mid: string; lines: string[] };
const linesOf = (sdp: string) => sdp.replace(/\r\n?/g, "\n").split("\n").filter((l) => l !== "");
const join = (l: string[]) => `${l.join("\r\n")}\r\n`;
export function partsOf(sdp: string): { head: string[]; parts: OfferPart[] } {
  const head: string[] = [], parts: OfferPart[] = [];
  for (const l of linesOf(sdp)) {
    if (l.startsWith("m=")) parts.push({ kind: l.slice(2).split(" ")[0], mid: "", lines: [l] });
    else if (parts.length) { const p = parts[parts.length - 1]; p.lines.push(l); if (l.startsWith("a=mid:")) p.mid = l.slice(6).trim(); }
    else head.push(l);
  }
  return { head, parts };
}

// What viewers' phones and browsers can't all play: H.265 and AV1. They're taken out of the offer, so the app picks H.264 or VP8.
const CANT_PLAY = /^(h265|hevc|av1x?)$/i;
export function playable(sdp: string): { sdp: string; mid: string; sound: string; ok: boolean } {
  const { head, parts } = partsOf(sdp);
  const video = parts.find((p) => p.kind === "video"), sound = parts.find((p) => p.kind === "audio");
  if (!video?.mid) return { sdp, mid: "", sound: "", ok: false };
  const codec = new Map<string, string>(), apt = new Map<string, string>();
  for (const l of video.lines) {
    const m = /^a=rtpmap:(\d+) ([^/]+)/.exec(l); if (m) codec.set(m[1], m[2]);
    const f = /^a=fmtp:(\d+) .*?\bapt=(\d+)/.exec(l); if (f) apt.set(f[1], f[2]);
  }
  const bad = (pt: string) => CANT_PLAY.test(codec.get(pt) ?? "") || (apt.has(pt) && CANT_PLAY.test(codec.get(apt.get(pt)!) ?? ""));
  const m = video.lines[0].split(" "), keep = m.slice(3).filter((pt) => !bad(pt));
  const ok = keep.some((pt) => /^(h264|vp8|vp9)$/i.test(codec.get(pt) ?? ""));
  if (!ok) return { sdp, mid: video.mid, sound: sound?.mid ?? "", ok };
  const lines = [[...m.slice(0, 3), ...keep].join(" "), ...video.lines.slice(1).filter((l) => { const x = /^a=(?:rtpmap|fmtp|rtcp-fb):(\d+)/.exec(l); return !x || !bad(x[1]); })];
  return { sdp: join([...head, ...parts.flatMap((p) => (p === video ? lines : p.lines))]), mid: video.mid, sound: sound?.mid ?? "", ok };
}

// Our limit for a camera, written into the answer (b=AS, in kilobits a second): the app keeps under it whatever it is set to.
export function capped(sdp: string, kbps: number): string {
  const { head, parts } = partsOf(sdp);
  const at = (l: string[]) => { const c = l.findIndex((x) => x.startsWith("c=")); return c > 0 ? c + 1 : 1; };
  return join([...head, ...parts.flatMap((p) => {
    if (p.kind !== "video") return p.lines;
    const l = p.lines.filter((x) => !x.startsWith("b="));
    l.splice(at(l), 0, `b=AS:${Math.round(kbps)}`);
    return l;
  })]);
}

// A link that sets the app up by itself: Larix's own format (softvelum.com/larix/grove). Video only, H.264, no larger than we take.
export function larixLink(o: { url: string; key: string; name: string; kbps: number; fps: number; height: number }): string {
  const q: [string, string][] = [
    ["conn[][url]", o.url], ["conn[][name]", o.name], ["conn[][mode]", "v"], ["conn[][token]", o.key], ["conn[][active]", "on"],
    ["enc[vid][res]", `${Math.round((o.height * 16) / 9)}x${o.height}`], ["enc[vid][fps]", String(o.fps)], ["enc[vid][bitrate]", String(o.kbps)], ["enc[vid][format]", "avc"], ["enc[vid][keyframe]", "2"],
  ];
  return `larix://set/v1?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}
export const LARIX = { android: "https://play.google.com/store/apps/details?id=com.wmspanel.larix_screencaster", iphone: "https://apps.apple.com/app/larix-screencaster/id1477313005", freeMinutes: 5 };
