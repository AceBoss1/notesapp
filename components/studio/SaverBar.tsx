"use client";
// The producer's switch for a live's viewers (lib/picture-size.ts Saver): everyone on 480p for now, without anybody's picture stopping. Cameras
// keep sending what they send, and what goes out to YouTube, Facebook and an approved screen isn't changed.
import type { Saver } from "@/lib/picture-size";

const WHY: Record<Saver["why"], string> = {
  cost: "Moved to 480p by itself: their 720p viewing reached the hourly limit set in Admin. It goes back once a fifth of them have left.",
  producer: "Switched on by a producer.",
  admin: "An admin has put every live on 480p for now.",
};
export default function SaverBar({ saver, busy, onChange }: { saver?: Saver; busy: boolean; onChange: (on: boolean) => void }) {
  const on = !!saver;
  return (
    <div className="mb-2 flex items-center gap-3 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-2" data-saver={saver?.why ?? "off"}>
      <p className="min-w-0 flex-1 text-xs"><b className="font-ui text-sm">Put all viewers on 480p</b><span className="block text-white/65">{saver ? WHY[saver.why] : "For this live only. Nobody's picture stops."}</span></p>
      <button type="button" role="switch" aria-checked={on} aria-label="Put all viewers on 480p" disabled={busy || saver?.why === "admin"} onClick={() => onChange(!on)} className={`relative h-6 w-11 shrink-0 rounded-full transition disabled:opacity-50 ${on ? "bg-[#E5122F]" : "bg-white/25"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} />
      </button>
    </div>
  );
}
