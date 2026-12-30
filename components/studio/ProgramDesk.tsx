"use client";
// Media Studio Pro, Preview and Program (docs/MEDIA_STUDIO_PRO.md 1B; owner, 27 Dec 2026: "Phones can produce and edit too, with fewer
// controls: Preview and Take"). The producer builds the next shot in Preview (only on their own screen), then Take puts it on air for
// everyone in one step (rooms-server studioStep "take"). Same panel on a laptop and a phone: Preview beside or under the Program.
import ProgramFrame from "./ProgramFrame";
import type { Crop } from "@/lib/studio-crew";
import { PRO_ON_AIR_MAX } from "@/lib/rooms";
import { STUDIO_LAYOUTS, type StudioLayout, type StudioState } from "@/lib/studio";
import type { ProgramPerson } from "./ProgramFrame";

export default function ProgramDesk({ studio, preview, onAir, backstage, hostUid, me, person, videos, myCam, layout, setLayout, busy, onTake, onClear, crops }: {
  studio: StudioState; preview: string[]; onAir: string[]; backstage: number; hostUid: string; me: string;
  person: (uid: string) => ProgramPerson; videos: Record<string, MediaStream>; myCam: MediaStream | null;
  layout: StudioLayout; setLayout: (l: StudioLayout) => void; busy: boolean; onTake: () => void; onClear: () => void; crops?: Record<string, Crop>;
}) {
  const same = preview.length === onAir.length && preview.every((u, i) => u === onAir[i]) && layout === studio.layout;
  return (
    <section aria-label="Preview and Take" className="mt-2 rounded-xl border border-[#35C27A]/30 bg-[#35C27A]/[0.06] p-2.5" data-program-desk>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded bg-[#35C27A] px-1.5 py-0.5 font-ui text-[10px] font-extrabold tracking-wide text-ink">PREVIEW</span>
        <span className="text-[11px] text-white/60">Only you see this. {onAir.length} of {PRO_ON_AIR_MAX} on air · {backstage} backstage</span>
      </div>
      <div className="mt-2 grid gap-2.5 sm:grid-cols-[minmax(0,260px)_1fr]">
        <div className="overflow-hidden rounded-lg ring-2 ring-[#35C27A]/60">
          {preview.length
            ? <ProgramFrame studio={{ ...studio, layout }} stage={preview} hostUid={hostUid} me={me} person={person} videos={videos} myCam={myCam} crops={crops} hideSubs />
            : <div className="flex aspect-video items-center justify-center bg-black/40 p-3 text-center text-[11px] text-white/50">Tap “Add to preview” on anyone below to build the next shot.</div>}
        </div>
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap gap-1" role="group" aria-label="Preview layout">
            {STUDIO_LAYOUTS.map((l) => (
              <button key={l.id} type="button" onClick={() => setLayout(l.id)} aria-pressed={layout === l.id}
                className={`rounded-md px-2 py-1 font-ui text-[11px] font-semibold ${layout === l.id ? "bg-white text-ink" : "bg-white/10 hover:bg-white/20"}`}>{l.label}</button>
            ))}
          </div>
          <p className="text-[11px] text-white/60">{preview.length ? `In preview: ${preview.map((u) => person(u).name).join(", ")}` : "Nobody in preview yet."}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || same || !preview.length} onClick={onTake} className="rounded-lg bg-[#E5122F] px-4 py-2 font-ui text-sm font-extrabold tracking-wide hover:bg-[#c90f28] disabled:opacity-40" data-take>TAKE ▶</button>
            <button type="button" onClick={onClear} className="rounded-lg bg-white/10 px-3 py-2 font-ui text-xs font-semibold hover:bg-white/20">Copy what&apos;s on air</button>
          </div>
        </div>
      </div>
    </section>
  );
}
