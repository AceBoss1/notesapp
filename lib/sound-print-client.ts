"use client";

import { PRINT_MAX_SECONDS, PRINT_QUERY_KEYS, computePrint, encodePrint, printKeys } from "./sound-print";

// The print of a video's sound, read on the device before posting (lib/sound-print.ts). The server uses it to tell whether the audio is
// already an Original sound in NotesApp Sounds (lib/original-sounds-server.ts). Never throws: a browser that can't read the file's sound
// just sends no print (the video still posts; its sound is then added without the check).
export type PrintResult = { soundPrint?: string; soundKeys?: number[]; silent?: boolean };
// Only for a video that may give its sound (for everyone, its own sound, shares and remixes on); anything else gets {} at once.
export const mayGiveSound = (o: { songId?: string; audience: string; allowShares: boolean }) => !o.songId && o.audience === "everyone" && o.allowShares;
export async function printOfVideo(file: Blob): Promise<PrintResult> {
  try {
    const Ctx: typeof AudioContext | undefined = typeof window === "undefined" ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx || file.size > 300 * 1024 * 1024) return {};
    const ctx = new Ctx();
    try {
      const buf = await ctx.decodeAudioData(await file.arrayBuffer());
      const n = Math.min(buf.length, Math.ceil(PRINT_MAX_SECONDS * buf.sampleRate));
      const mono = new Float32Array(n);
      for (let c = 0; c < buf.numberOfChannels; c++) { const ch = buf.getChannelData(c); for (let i = 0; i < n; i++) mono[i] += ch[i] / buf.numberOfChannels; }
      const p = computePrint(mono, buf.sampleRate);
      return p.silent ? { silent: true } : { soundPrint: encodePrint(p.frames), soundKeys: printKeys(p.frames, p.reliability, PRINT_QUERY_KEYS) };
    } finally { void ctx.close().catch(() => {}); }
  } catch {
    return {}; // no sound track, or a format this browser can't decode
  }
}
