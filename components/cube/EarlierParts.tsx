import Link from "@/components/IntentLink";
import { cubeHref } from "@/lib/cube/format";
import type { SavedPart } from "@/lib/crowd-server";

// Under an election live on NotesCube: the hours already saved while it goes on (lib/live-recording.ts ELECTION_SAVE_HOURS).
export default function EarlierParts({ parts }: { parts: SavedPart[] }) {
  if (!parts.length) return null;
  return (
    <section aria-labelledby="cube-earlier" className="mx-auto max-w-5xl px-3 pb-12 sm:px-5" data-cube-earlier>
      <div className="rounded-2xl border border-white/25 p-4">
        <h2 id="cube-earlier" className="font-bold text-white">Earlier in this live</h2>
        <ul className="mt-1 divide-y divide-white/15">{parts.map((p) => <li key={p.id}><Link href={cubeHref.watch(p.id)} className="cube-focus block break-words py-2.5 text-sm text-white hover:underline">{p.title}</Link></li>)}</ul>
      </div>
    </section>
  );
}
