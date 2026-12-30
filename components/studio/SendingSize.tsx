"use client";
// What a volunteer's phone says about its own picture in a live approved for 720p (lib/picture-size.ts): the size it's really sending, what that
// uses of their data, and a way to hold it at 480p. A phone whose network can't carry 720p stays on air at 480p; the producer decides how to show it.
import { softFull } from "@/lib/picture-size";

export type Sending = { size: number; held: boolean; text: string; onHold: (on: boolean) => void };
export default function SendingSize({ s, className = "" }: { s: Sending; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-2.5 gap-y-2 rounded-lg bg-black/75 px-3 py-2.5 text-left text-xs text-white ${className}`} role="status" data-sending-size>
      <span className={`shrink-0 rounded px-1.5 py-0.5 font-ui font-extrabold ${softFull(s.size) ? "bg-[#F5B83D] text-ink" : "bg-[#22633B]"}`}>{s.size}p</span>
      <span className="min-w-0 flex-1 basis-32">{s.text}</span>
      {(s.held || !softFull(s.size)) && <button type="button" onClick={() => s.onHold(!s.held)} className="ml-auto shrink-0 rounded-full bg-white/20 px-3 py-1.5 font-ui font-bold">{s.held ? "Send 720p" : "Save data"}</button>}
    </div>
  );
}
