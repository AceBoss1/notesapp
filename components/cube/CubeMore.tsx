"use client";

import Link from "@/components/IntentLink";
import { useEffect, useRef, useState } from "react";
import { useFamilyUrl } from "@/lib/use-family-url";
import { cubeHref } from "@/lib/cube/format";
import { CUBE_MORE_EXPLORE, CUBE_MORE_NOTESAPP, CUBE_MORE_PLACES } from "@/lib/cube/more-links";
import { CubeIcon } from "./icons";

// The More button that ends NotesCube's tab slider (Adams, 15 Dec 2026: "Add a more button on the sliders ... even add arcade and more
// from NotesApp"; lib/cube/more-links.ts has the links). It stays in view beside the slider, which scrolls, and opens a panel: your
// places on NotesCube, kinds of video to explore, and the rest of #NotesApp. Closes on Escape, a tap outside or a link.
export function CubeMoreButton({ tab }: { tab: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const mainSite = useFamilyUrl("main");
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  const item = "cube-focus flex items-center gap-3 rounded-xl px-3 py-2 text-[14px] text-[#e6e6e6] hover:bg-white/5";
  return (
    <div ref={box} className="relative shrink-0">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog" className="cube-chip inline-flex items-center gap-1.5 !bg-transparent ring-1 ring-[#333]">
        <CubeIcon name="more" size={18} /> More
      </button>
      {open && (
        <div role="dialog" aria-label="More" className="absolute right-0 top-11 z-50 max-h-[70vh] w-[min(92vw,560px)] overflow-y-auto rounded-2xl border border-[#2a2a2a] bg-[#181818] p-3 shadow-2xl">
          <div className="grid gap-3 sm:grid-cols-3">
            <section aria-labelledby="cube-more-you">
              <h2 id="cube-more-you" className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]">NotesCube</h2>
              {CUBE_MORE_PLACES.map((l) => (
                <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className={item}><CubeIcon name={l.icon} size={20} /> {l.label}</Link>
              ))}
            </section>
            <section aria-labelledby="cube-more-explore">
              <h2 id="cube-more-explore" className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]">Explore</h2>
              {CUBE_MORE_EXPLORE.map((l) => (
                <Link key={l.category} href={cubeHref.home(tab, l.category)} onClick={() => setOpen(false)} className={item}><CubeIcon name={l.icon} size={20} /> {l.label}</Link>
              ))}
            </section>
            <section aria-labelledby="cube-more-notesapp">
              <h2 id="cube-more-notesapp" className="px-3 pb-1 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]">More from #NotesApp</h2>
              {CUBE_MORE_NOTESAPP.map((l) => (
                <a key={l.href} href={`${mainSite}${l.href}`} onClick={() => setOpen(false)} className={item}><CubeIcon name={l.icon} size={20} /> {l.label}</a>
              ))}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}

// "More from #NotesApp" in the rail and the phone drawer, as YouTube's rail ends with "More from YouTube".
export function MoreFromNotesApp({ mainSite }: { mainSite: string }) {
  return (
    <div className="border-t border-[#222] px-2 py-2">
      <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]">More from #NotesApp</p>
      {CUBE_MORE_NOTESAPP.map((l) => (
        <a key={l.href} href={`${mainSite}${l.href}`} className="cube-focus flex items-center gap-5 rounded-xl px-3 py-2.5 text-[14px] text-[#d6d6d6] hover:bg-white/5">
          <CubeIcon name={l.icon} size={22} /> <span className="truncate">{l.label}</span>
        </a>
      ))}
    </div>
  );
}
