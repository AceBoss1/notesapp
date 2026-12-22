"use client";

import Link from "@/components/IntentLink";
import { useMember } from "@/lib/member-client";
import { MESSAGES_LIVE } from "@/lib/moments-rules";
import { CLOCKIT_CREATE_PATH } from "@/lib/clockit";
import { clockitProfileHref } from "@/lib/clockit-profile";
import { MessagesIcon, ProfileIcon } from "@/components/shell/icons";
import ClockitMark from "./ClockitMark";
import SeasonalHat from "@/components/SeasonalHat";

// ClockIt-Na's own bar along the bottom (Adams, 21 Dec 2026: TikTok's opening screen, "they can have inbox which is shared with whole of
// notesapp, replace friends with any other important tab... maybe analytics"; then "there has to be a way to get back to either notesapp
// home or profile"; then "analytics should change to clockit-na logo and should open this rather"): Home (#NotesApp's own home, the Feed,
// with the #NotesApp mark), ClockIt-Na (its logo: For you from the top; Analytics stays in the studio and on your profile), + (make a ClockIt), Inbox (the same Messages inbox as the rest of #NotesApp, with its unread count) and Profile. Signed out, the ones
// that need an account go to sign-in and come back.
// Profile opens your ClockIt-Na profile (Adams, 21 Dec 2026: "opening profile on clockit-na should actually open clockit-na profile which
// would then have a link to open the notesapp profile"); profileHere lights it while that's the page.
export default function ClockitBar({ onClockit, here, profileHere = false }: { onClockit: () => void; here: boolean; profileHere?: boolean }) {
  const { user, profile, unreadDms } = useMember();
  const login = (to: string) => `/login?next=${encodeURIComponent(to)}`;
  const signedIn = !!user;
  const me = profile ? clockitProfileHref(profile.username) : user ? "/profile/edit" : login("/clockit");
  const cell = "flex min-w-0 flex-1 flex-col items-center gap-0.5 py-1.5 font-ui text-[10.5px] font-semibold";
  return (
    <nav aria-label="ClockIt-Na" className="flex shrink-0 items-stretch border-t border-white/10 bg-black pb-[env(safe-area-inset-bottom)] text-white/70" data-clockit-bar>
      <Link href={NOTESAPP_HOME} aria-label="#NotesApp home" className={`${cell} hover:text-white`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <span className="relative"><img src="/images/brand/icon-192.png" alt="" width={24} height={24} className="h-6 w-6 rounded-[6px]" /><SeasonalHat /></span>Home
      </Link>
      <button type="button" onClick={onClockit} aria-current={here ? "page" : undefined} className={`${cell} ${here ? "text-white" : "hover:text-white"}`}>
        <span className="relative"><ClockitMark className="h-6 w-6" /><SeasonalHat fit="hand" /></span>ClockIt-Na
      </button>
      <div className="flex flex-1 items-center justify-center">
        <Link href={signedIn ? CLOCKIT_CREATE_PATH : login(CLOCKIT_CREATE_PATH)} aria-label="Make a ClockIt"
          className="grid h-8 w-12 place-items-center rounded-[10px] bg-gradient-to-r from-[#e5122f] to-crimson-bright font-ui text-2xl font-bold leading-none text-white shadow-md hover:opacity-90">+</Link>
      </div>
      {MESSAGES_LIVE && (
        <Link href={signedIn ? "/messages" : login("/messages")} className={`${cell} relative hover:text-white`}>
          <MessagesIcon className="h-6 w-6" />Inbox
          {!!unreadDms && <span className="absolute right-[calc(50%-1.3rem)] top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#e5122f] px-1 font-mono text-[9px] font-bold text-white">{unreadDms > 9 ? "9+" : unreadDms}</span>}
        </Link>
      )}
      <Link href={me} aria-current={profileHere ? "page" : undefined} className={`${cell} ${profileHere ? "text-white" : "hover:text-white"}`}><ProfileIcon className="h-6 w-6" />Profile</Link>
    </nav>
  );
}

// Where Home goes: #NotesApp's home feed, the same place as Feed in the main bar.
export const NOTESAPP_HOME = "/journals";
