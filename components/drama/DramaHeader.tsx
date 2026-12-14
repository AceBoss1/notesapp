"use client";
import Link from "@/components/IntentLink";
import { usePathname } from "next/navigation";
import { useAuthUser } from "@/components/jobs/useAuthUser";
import { useDramaHref } from "./links";

// NotesDrama's own header (no #NotesApp site chrome): the icon on phones, the icon and wordmark on computers, Create and sign-in.
// Hidden in the player, which is full screen.
export default function DramaHeader() {
  const user = useAuthUser();
  const href = useDramaHref();
  const path = usePathname() || "";
  if (/^\/drama\/(?!studio)[^/]+$/.test(path)) return null;
  return (
    <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0b0505]/90 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-5xl items-center gap-3 px-4">
        <Link href={href("/drama")} className="flex items-center gap-2" aria-label="NotesDrama home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/drama/icon-64.png" alt="" width={36} height={36} className="h-9 w-9" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/drama/wordmark.png" alt="NotesDrama" className="hidden h-7 w-auto sm:block" />
          <span className="text-lg font-bold sm:hidden">Notes<span className="text-[#e2463f]">Drama</span></span>
        </Link>
        <span className="flex-1" />
        <Link href={href("/drama/studio")} className="rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">Create</Link>
        {user === null && <Link href={`/login?next=${encodeURIComponent(href("/drama/studio"))}`} className="text-sm text-white/80">Sign in</Link>}
      </div>
    </header>
  );
}
