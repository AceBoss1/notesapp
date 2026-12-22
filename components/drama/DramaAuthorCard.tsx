"use client";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { useEffect, useState } from "react";
import { jobsApi } from "@/components/jobs/useAuthUser";
import { DEFAULT_AVATAR } from "@/lib/admin";
import type { DramaAuthor, DramaCard } from "@/lib/drama";
import { useDramaHref, useOffDramaHref } from "./links";
import { dramaProfileHref } from "@/lib/drama-profile";
import { listenTime } from "@/lib/drama-voice";

// The author card (owner, 14 Dec 2026): tapping "by <name>" on a drama opens a short profile in a sheet: picture, name with the
// same badges NotesApp shows beside every name, a short bio, a link to their NotesApp profile, and their other dramas. Their picture and name
// open their NotesDrama profile (/drama/u/<username>; Adams, 22 Dec 2026), as does the gold button.
type AuthUser = Parameters<typeof jobsApi>[0];
export default function DramaAuthorCard({ user, ownerUid, ownerName, current, onClose }: {
  user: AuthUser; ownerUid: string; ownerName: string; current: string; onClose: () => void;
}) {
  const href = useDramaHref();
  const off = useOffDramaHref();
  const [a, setA] = useState<DramaAuthor | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    jobsApi<{ author: DramaAuthor }>(user, `/api/drama?author=${encodeURIComponent(ownerUid)}`)
      .then((j) => setA(j.author)).catch((e: Error) => setError(e.message));
  }, [user, ownerUid]);
  const others: DramaCard[] = (a?.series ?? []).filter((s) => s.id !== current);
  return (
    <div className="absolute inset-0 z-30 flex flex-col justify-end bg-black/60" onClick={onClose} data-author-card>
      <div role="dialog" aria-label={`About ${a?.name ?? ownerName}`} className="max-h-[82%] overflow-y-auto rounded-t-3xl border-t border-white/10 bg-[#120808] px-4 pb-6 pt-3" onClick={(e) => e.stopPropagation()}>
        <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-white/20" />
        <div className="flex items-start gap-3">
          {a?.username
            ? <Link href={href(dramaProfileHref(a.username))} onClick={onClose} aria-label={`${a.name}'s NotesDrama profile`} data-author-avatar><Avatar src={a.avatar || DEFAULT_AVATAR} alt="" size={56} /></Link>
            : <Avatar src={a?.avatar || DEFAULT_AVATAR} alt="" size={56} />}
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center text-lg font-bold text-white">
              {a?.username ? <Link href={href(dramaProfileHref(a.username))} onClick={onClose} className="hover:underline">{a.name}</Link> : <span>{a?.name ?? ownerName}</span>}
              {a?.username && <NameBadgeIcons username={a.username} size={16} onDark />}
            </p>
            {a?.username && <p className="text-xs text-white/55">@{a.username}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white/10 text-white">×</button>
        </div>
        {!a && !error && <p className="mt-4 text-sm text-white/60">Loading…</p>}
        {error && <p role="alert" className="mt-4 text-sm text-red-300">{error}</p>}
        {a?.bio && <p className="mt-3 text-sm text-white/80">{a.bio}</p>}
        {a?.username && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Link href={href(dramaProfileHref(a.username))} onClick={onClose} data-author-drama-profile className="inline-block rounded-full bg-[#d8b45a] px-4 py-1.5 text-sm font-semibold text-black">Open NotesDrama profile</Link>
            <a href={off(`/u/${a.username}`)} data-author-profile className="inline-block rounded-full bg-white px-4 py-1.5 text-sm font-semibold text-black">View NotesApp profile</a>
          </div>
        )}
        {a && (
          <div className="mt-5 border-t border-white/10 pt-4">
            <p className="text-xs uppercase tracking-widest text-[#d8b45a]">{others.length ? `More dramas by ${a.name}` : `No other dramas by ${a.name} yet`}</p>
            {others.length > 0 && (
              <ul className="mt-3 grid grid-cols-3 gap-2" aria-label={`Dramas by ${a.name}`}>
                {others.map((s) => (
                  <li key={s.id}>
                    <Link href={href(`/drama/${s.id}`)} onClick={onClose} className="block">
                      <span className="block aspect-[3/4] overflow-hidden rounded-xl bg-white/[0.06]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {s.cover ? <img src={s.cover} alt="" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center p-2 text-center text-xs text-white/60">{s.title}</span>}
                      </span>
                      <span className="mt-1 block truncate text-xs font-semibold text-white">{s.title}</span>
                      <span className="block text-[10px] text-white/50">{s.episodes} episodes{s.listenSec ? ` · ${listenTime(s.listenSec)}` : ""}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
