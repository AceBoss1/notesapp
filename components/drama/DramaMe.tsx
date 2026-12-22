"use client";
import Link from "@/components/IntentLink";
import { useEffect, useState } from "react";
import { jobsApi, useAuthUser } from "@/components/jobs/useAuthUser";
import { dramaProfileHref } from "@/lib/drama-profile";
import { DRAMA_LANGUAGES } from "@/lib/drama";
import { PREF_KEYS, SPEEDS, readSetting, readSpeed, settingOn, speedLabel, writeSetting } from "@/lib/drama-home";
import { useDramaHref } from "./links";
import { nairaShort, useBalance } from "./dramaData";
import CaptionSettings from "@/components/captions/CaptionSettings";

// Me (Adams, 17 Dec 2026: sample looks): who's signed in, their NotesApp Credit with Top up, their shelves, invites and series, and
// NotesDrama's settings for this device (reading speed, captions, autoplay, sound, the language shown first), then help and the legal
// pages. Account changes, deleting it included, stay on #NotesApp's own account page.
const SOUND_PREF = "notesdrama-sound"; // the player's own key: "read" = start without sound
export default function DramaMe() {
  const user = useAuthUser();
  const href = useDramaHref();
  const kobo = useBalance(user);
  const [speed, setSpeed] = useState(1);
  const [autoplay, setAutoplay] = useState(true);
  const [sound, setSound] = useState(true);
  const [lang, setLang] = useState("");
  // Your @username, for the link to your NotesDrama profile (the author card's own lookup: /api/drama?author=).
  const [username, setUsername] = useState("");
  useEffect(() => {
    if (!user) return;
    jobsApi<{ author: { username: string | null } }>(user, `/api/drama?author=${encodeURIComponent(user.uid)}`).then((j) => setUsername(j.author.username ?? "")).catch(() => setUsername(""));
  }, [user]);
  useEffect(() => {
    setSpeed(readSpeed()); setAutoplay(settingOn(PREF_KEYS.autoplay));
    setSound(readSetting(SOUND_PREF) !== "read"); setLang(readSetting(PREF_KEYS.lang) ?? "");
  }, []);
  const name = user?.displayName || user?.email?.split("@")[0] || "";
  const links: { label: string; to: string; main?: boolean; note?: string }[] = [
    { label: "History", to: "/drama/library?tab=history" },
    { label: "Saved", to: "/drama/library" },
    { label: "Invite friends", to: "/profile/referrals", main: true, note: "Earn when friends you invite join" },
    { label: "My series", to: "/drama/studio" },
    { label: "Analytics", to: "/drama/analytics" },
    ...(username ? [{ label: "My NotesDrama profile", to: dramaProfileHref(username), note: "Your series, fans and gifts, as others see them" }] : []),
  ];
  return (
    <div className="mx-auto max-w-xl px-4 pb-28 pt-4" data-drama-me>
      <section className="flex items-center gap-4">
        {user?.photoURL
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={user.photoURL} alt="" className="h-16 w-16 rounded-full object-cover" />
          : <span aria-hidden className="grid h-16 w-16 place-items-center rounded-full bg-[#9b1b1b] text-2xl font-bold text-white">{(name || "?").charAt(0).toUpperCase()}</span>}
        <div className="min-w-0">
          {user ? <>
            <p className="truncate text-lg font-bold text-white">{name}</p>
            <a href="/profile/account" className="text-sm text-[#d8b45a]">Your #NotesApp account ›</a>
          </> : user === null ? <>
            <p className="text-lg font-bold text-white">Welcome to NotesDrama</p>
            <Link href={`/login?next=${encodeURIComponent(href("/drama/me"))}`} className="mt-1 inline-block rounded-full bg-[#9b1b1b] px-4 py-1.5 text-sm font-semibold text-white">Sign in</Link>
          </> : <p className="text-sm text-white/60">Loading…</p>}
        </div>
      </section>

      {user && (
        <section className="mt-6 rounded-3xl border border-[#d8b45a]/30 bg-gradient-to-br from-[#2a1d08] to-[#120808] p-5" data-me-balance>
          <p className="text-xs uppercase tracking-widest text-[#d8b45a]">NotesApp Credit</p>
          <p className="mt-1 text-3xl font-bold text-white">{kobo === null ? "–" : nairaShort(kobo)}</p>
          <p className="mt-1 text-xs text-white/55">Unlocks episodes when paying opens; Bonus Credits count and go first.</p>
          <div className="mt-4 flex gap-2">
            <a href="/profile/wallet" className="rounded-full bg-[#d8b45a] px-4 py-1.5 text-sm font-semibold text-black">Top up</a>
            <a href="/profile/wallet" className="rounded-full border border-white/25 px-4 py-1.5 text-sm text-white">Wallet</a>
          </div>
        </section>
      )}

      <ul className="mt-6 divide-y divide-white/10 rounded-2xl border border-white/10">
        {links.map((l) => {
          const inner = <><span className="flex-1"><span className="block text-sm font-semibold text-white">{l.label}</span>{l.note && <span className="block text-[11px] text-white/50">{l.note}</span>}</span><span aria-hidden className="text-white/40">›</span></>;
          return <li key={l.label}>{l.main ? <a href={l.to} className="flex items-center gap-3 px-4 py-3">{inner}</a> : <Link href={href(l.to)} className="flex items-center gap-3 px-4 py-3">{inner}</Link>}</li>;
        })}
      </ul>

      <h2 className="mt-8 text-xs uppercase tracking-widest text-white/50">Watching on this device</h2>
      <ul className="mt-2 divide-y divide-white/10 rounded-2xl border border-white/10" data-me-settings>
        <li className="px-4 py-3">
          <p className="text-sm font-semibold text-white">Reading speed</p>
          <p className="text-[11px] text-white/50">How fast the voices read when you listen.</p>
          <div className="mt-2 flex gap-2">
            {SPEEDS.map((s) => <button key={s} type="button" aria-pressed={speed === s} onClick={() => { setSpeed(s); writeSetting(PREF_KEYS.speed, String(s)); }} className={`rounded-full px-3 py-1 text-xs font-semibold ${speed === s ? "bg-[#d8b45a] text-black" : "border border-white/20 text-white/75"}`}>{speedLabel(s)}</button>)}
          </div>
        </li>
        <Toggle label="Start with sound" note="Dramas start reading aloud as they open. Off: read the lines yourself." on={sound} set={(v) => { setSound(v); try { if (v) localStorage.removeItem(SOUND_PREF); else localStorage.setItem(SOUND_PREF, "read"); } catch { /* private mode */ } }} />
        <Toggle label="Play the next episode" note="When listening, carry on into the next episode by itself." on={autoplay} set={(v) => { setAutoplay(v); writeSetting(PREF_KEYS.autoplay, v ? "1" : "0"); }} />
        <li className="flex items-center gap-3 px-4 py-3">
          <span className="flex-1"><span className="block text-sm font-semibold text-white">Language first</span><span className="block text-[11px] text-white/50">Dramas in this language show first on Home and Discover.</span></span>
          <select value={lang} onChange={(e) => { setLang(e.target.value); writeSetting(PREF_KEYS.lang, e.target.value); }} aria-label="Language first" className="rounded-lg border border-white/20 bg-[#120808] px-2 py-1 text-sm text-white">
            <option value="">Any</option>
            {Object.entries(DRAMA_LANGUAGES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </li>
      </ul>

      {/* Captions (Adams, 18 Dec 2026): the same settings as everywhere on NotesApp, kept on the account (lib/caption-prefs.ts). */}
      <h2 className="mt-8 text-xs uppercase tracking-widest text-white/50">Captions</h2>
      <div className="mt-2" data-me-captions><CaptionSettings title={false} /></div>

      <h2 className="mt-8 text-xs uppercase tracking-widest text-white/50">Help and rules</h2>
      <ul className="mt-2 divide-y divide-white/10 rounded-2xl border border-white/10">
        {[["Help", "/help"], ["Contact us", "/contact"], ["Content rules", "/content-rules"], ["Terms", "/terms"], ["Privacy", "/privacy"]].map(([label, to]) => (
          <li key={to}><a href={to} className="flex items-center gap-3 px-4 py-3 text-sm text-white">{label}<span aria-hidden className="ml-auto text-white/40">›</span></a></li>
        ))}
      </ul>
      <p className="mt-6 text-center text-[11px] text-white/40">NotesDrama is part of #NotesApp. To change or delete your account, open <a href="/profile/account" className="underline">your account page</a>.</p>
    </div>
  );
}
function Toggle({ label, note, on, set }: { label: string; note: string; on: boolean; set: (v: boolean) => void }) {
  return (
    <li className="flex items-center gap-3 px-4 py-3">
      <span className="flex-1"><span className="block text-sm font-semibold text-white">{label}</span><span className="block text-[11px] text-white/50">{note}</span></span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-[#d8b45a]" : "bg-white/20"}`}>
        <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} />
      </button>
    </li>
  );
}
