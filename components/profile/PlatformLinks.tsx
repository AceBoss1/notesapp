"use client";

import { useEffect, useState, type ReactNode } from "react";
import { PLATFORM_LABEL, offSiteHref, type PlatformKey, type PlatformLink } from "@/lib/platform-links";

// A member's other #NotesApp profiles as a row of pills (lib/platform-links.ts has the rules, lib/platform-links-server.ts the reads): the
// #NotesApp profile, ClockIt-Na, the NotesCube channel and NotesDrama, each with its own icon. `tone` gives each surface its own look:
// "notesapp" and "chat" follow Day and Night (the site's colour tokens), "clockit", "cube" and "drama" are the dark surfaces' own.
// On drama.<domain> and cube.<domain> the links go to the main site of the visitor's own family (offSiteHref).
export type PlatformTone = "notesapp" | "chat" | "clockit" | "cube" | "drama";

export const PLATFORM_ICON: Record<PlatformKey, string> = {
  notesapp: "/images/brand/icon-192.png",
  clockit: "/images/brand/clockit-icon-192.png",
  cube: "/images/brand/notescube-icon-192.png",
  drama: "/drama/icon-64.png",
};

const TONE: Record<PlatformTone, string> = {
  notesapp: "inline-flex items-center gap-1.5 rounded-full border border-rule bg-card px-2.5 py-1 font-ui text-xs font-semibold text-ink hover:border-crimson",
  chat: "inline-flex items-center gap-1.5 rounded-full border border-rule bg-paper px-2.5 py-1 font-ui text-xs font-semibold text-ink hover:border-crimson",
  clockit: "inline-flex items-center gap-1.5 rounded-full border border-[#3a2c31] bg-[#1d1719] px-3 py-1.5 font-ui text-xs font-bold text-white hover:border-[#e8859f]",
  cube: "cube-focus inline-flex items-center gap-1.5 rounded-full border border-[#3a3a3a] bg-[#1f1f1f] px-3 py-1.5 text-[13px] font-semibold text-[#f1f1f1] hover:bg-[#2a2a2a]",
  drama: "inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] px-3 py-1.5 text-xs font-semibold hover:border-[#d8b45a]/70",
};

// The visitor's host, once in the browser (the server renders site paths).
export function useOffSiteHref() {
  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.hostname), []);
  return (path: string) => offSiteHref(host, path);
}

export default function PlatformLinks({ links, tone, className = "", children, label }: {
  links: PlatformLink[]; tone: PlatformTone; className?: string; children?: ReactNode; label?: string;
}) {
  const off = useOffSiteHref();
  if (!links.length && !children) return null;
  return (
    <div role="group" aria-label={label ?? "Their other profiles on #NotesApp"} className={`flex flex-wrap items-center gap-2 ${className}`} data-platform-links>
      {links.map((l) => (
        <a key={l.key} href={off(l.href)} className={TONE[tone]} data-platform={l.key} {...(l.key === "notesapp" ? { "data-notesapp-profile": "" } : {})}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={PLATFORM_ICON[l.key]} alt="" width={16} height={16} className="h-4 w-4 shrink-0 rounded" />
          {PLATFORM_LABEL[l.key]} <span aria-hidden="true">›</span>
        </a>
      ))}
      {children}
    </div>
  );
}
