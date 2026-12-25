"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import Avatar from "@/components/Avatar";
import { useMember } from "@/lib/member-client";
import { useFamilyUrl } from "@/lib/use-family-url";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref, formatSubscribers } from "@/lib/cube/format";
import type { CubeChannel, CubePlaylist, CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { NewPlaylistForm, PlaylistTile } from "./CubePlaylists";
import { CubeError, CubeSignIn, RowSkeletons, VideoCard, CubeLayer } from "./ui";
import { useIncognito } from "./useIncognito";
import { isKidUid } from "@/lib/kids";

// NotesCube's You page, /cube/you (Adams, 15 Dec 2026: "logged in profile on NotesCube is yet to open", with YouTube's You page): who is
// signed in with View channel, the Accounts switcher, History in a row, then Playlists (Watch later, Liked videos, your own) and Your
// videos. All of it is the member's own, so the page is a cached shell that loads it in the browser with their token, and every API
// answer it reads says no-store (app/api/cube/me/**). Guests are asked to sign in.

// ---- Accounts on this device ----
// #NotesApp has one sign-in at a time, so "switching" is signing out and in again, as on YouTube when an account isn't linked. To make
// that one tap, the accounts that signed in to NotesCube on this browser are remembered here: name, username and picture only (no email,
// nothing secret), and any of them can be forgotten.
export type CubeKnownAccount = { uid: string; username: string; name: string; avatar: string };
const KNOWN_KEY = "notescube:accounts";
export function knownAccounts(): CubeKnownAccount[] {
  try {
    const v = JSON.parse(localStorage.getItem(KNOWN_KEY) || "[]");
    return Array.isArray(v) ? v.filter((a) => a && typeof a.uid === "string" && typeof a.username === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
export function rememberAccount(a: CubeKnownAccount) {
  try {
    const rest = knownAccounts().filter((x) => x.uid !== a.uid);
    localStorage.setItem(KNOWN_KEY, JSON.stringify([{ uid: a.uid, username: a.username, name: a.name, avatar: a.avatar }, ...rest].slice(0, 5)));
  } catch { /* private mode: nothing remembered */ }
}
function forgetAccount(uid: string) {
  try { localStorage.setItem(KNOWN_KEY, JSON.stringify(knownAccounts().filter((x) => x.uid !== uid))); } catch { /* ignore */ }
}
// Sign out, then sign in again and come back to the You page.
export async function switchAccount(next = "/cube/you") {
  await signOut(auth).catch(() => {});
  location.href = `/login?next=${encodeURIComponent(next)}`;
}

type Managed = { uid: string; username: string; name: string; avatar: string; org: boolean; role: "admin" | "writer" | "manager" | "cashier" };
const ROLE: Record<Managed["role"], string> = { admin: "Admin", writer: "Writer", manager: "Manager", cashier: "Cashier" };

// The Accounts sheet (YouTube's Accounts: the account with a tick, Edit channel, other accounts, Add account, Manage, Sign out).
export function AccountsSheet({ onClose }: { onClose: () => void }) {
  const { user, profile } = useMember();
  const mainSite = useFamilyUrl("main");
  const [managed, setManaged] = useState<Managed[] | null>(null);
  const [known, setKnown] = useState<CubeKnownAccount[]>([]);
  const incognito = useIncognito();
  useEffect(() => { setKnown(knownAccounts().filter((a) => a.uid !== user?.uid)); }, [user]);
  useEffect(() => {
    if (!user) return;
    let live = true;
    cubeApi<{ accounts?: Managed[] }>("/api/account/managed", { signedIn: true })
      .then((r) => { if (live) setManaged(Array.isArray(r.accounts) ? r.accounts : []); })
      .catch(() => { if (live) setManaged([]); });
    return () => { live = false; };
  }, [user]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  if (!user) return null;
  const name = profile?.displayName || user.displayName || "You";
  const org = profile?.accountKind === "organisation";
  const row = "cube-focus flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-[14px] text-[#e6e6e6] hover:bg-white/5";
  const heading = "px-3 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]";

  return (
    <CubeLayer>
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="cube-accounts-title">
      <button type="button" className="absolute inset-0 bg-black/70" aria-label="Close" onClick={onClose} />
      <div className="relative max-h-[85vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#2a2a2a] bg-[#181818] p-3 shadow-2xl sm:rounded-2xl">
        <div className="flex items-center px-2 pb-1">
          <h2 id="cube-accounts-title" className="text-[17px] font-semibold text-white">Accounts</h2>
          <button type="button" onClick={onClose} className="cube-iconbtn ml-auto" aria-label="Close" autoFocus><CubeIcon name="close" size={20} /></button>
        </div>

        <div className="rounded-xl bg-white/[.04] p-1">
          <div className="flex items-center gap-3 px-3 py-2.5">
            <Avatar src={profile?.avatar || user.photoURL || ""} alt="" size={40} square={org} className="!border-[#2a2a2a]" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-white">{name}</p>
              {profile?.username && <p className="truncate text-[13px] text-[#a3a3a3]">@{profile.username}</p>}
            </div>
            <CubeIcon name="check" size={20} className="text-[#d4a64a]" />
          </div>
          <Link href="/cube/studio" onClick={onClose} className={row}><CubeIcon name="edit" size={20} /> Edit channel</Link>
        </div>

        {managed && managed.length > 0 && (
          <>
            <p className={heading}>Organisations and businesses you help run</p>
            {managed.map((m) => (
              <Link key={m.uid} href={cubeHref.channel(m.username)} onClick={onClose} className={row}>
                <Avatar src={m.avatar} alt="" size={32} square={m.org} className="!border-[#2a2a2a]" />
                <span className="min-w-0 flex-1"><span className="block truncate">{m.name}</span><span className="block truncate text-[12px] text-[#a3a3a3]">@{m.username}</span></span>
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-[#cfcfcf]">{ROLE[m.role]}</span>
              </Link>
            ))}
          </>
        )}

        {known.length > 0 && (
          <>
            <p className={heading}>Also used on this device</p>
            {known.map((a) => (
              <div key={a.uid} className="flex items-center">
                <button type="button" onClick={() => switchAccount()} className={`${row} flex-1`} aria-label={`Switch to @${a.username}. You'll sign out of this account first.`}>
                  <Avatar src={a.avatar} alt="" size={32} className="!border-[#2a2a2a]" />
                  <span className="min-w-0 flex-1"><span className="block truncate">{a.name}</span><span className="block truncate text-[12px] text-[#a3a3a3]">@{a.username}</span></span>
                  <CubeIcon name="switch" size={18} className="text-[#8f8f8f]" />
                </button>
                <button type="button" onClick={() => { forgetAccount(a.uid); setKnown((k) => k.filter((x) => x.uid !== a.uid)); }} className="cube-iconbtn" aria-label={`Forget @${a.username} on this device`}>
                  <CubeIcon name="close" size={16} />
                </button>
              </div>
            ))}
            <p className="px-3 pb-1 text-[12px] text-[#8f8f8f]">Switching signs you out of this account first, then you sign in to the other one.</p>
          </>
        )}

        <div className="mt-2 border-t border-[#2a2a2a] pt-2">
          <button type="button" onClick={() => switchAccount()} className={row}><CubeIcon name="plus" size={20} /> Add or switch account</button>
          {/* Child profiles live on #NotesApp's Family page (lib/kids.ts): a parent adds one there and NotesCube follows it (no 18+, no
              Studio, no Incognito). Not offered from a child profile. */}
          {user && !isKidUid(user.uid) && <a href={`${mainSite}/profile/family`} className={row}><CubeIcon name="child" size={20} /> Add a child account</a>}
          {incognito.allowed && (
            <button type="button" onClick={() => { incognito.set(!incognito.on); onClose(); }} className={row} aria-pressed={incognito.on}>
              <CubeIcon name="incognito" size={20} />
              <span>{incognito.on ? "Turn off Incognito" : "Turn on Incognito"}<span className="block text-[12px] text-[#8f8f8f]">{incognito.on ? "What you watch is being kept out of your history." : "What you watch isn't added to your history. It turns off after an hour unused."}</span></span>
            </button>
          )}
          <a href={`${mainSite}/profile/account`} className={row}><CubeIcon name="settings" size={20} /> Manage your #NotesApp account</a>
          <button type="button" onClick={async () => { await signOut(auth).catch(() => {}); onClose(); }} className={row}><CubeIcon name="signout" size={20} /> Sign out</button>
        </div>
      </div>
    </div>
    </CubeLayer>
  );
}

// ---- The page ----
export default function CubeYou() {
  const { user, profile } = useMember();
  const mainSite = useFamilyUrl("main");
  const [accounts, setAccounts] = useState(false);
  const incognito = useIncognito();
  const [channel, setChannel] = useState<CubeChannel | null>(null);
  const [history, setHistory] = useState<CubeVideoView[] | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [counts, setCounts] = useState<{ later?: number; liked?: number; laterPic?: string; likedPic?: string }>({});
  const [lists, setLists] = useState<CubePlaylist[] | null>(null);
  const [listsError, setListsError] = useState("");
  const [making, setMaking] = useState(false);

  const loadHistory = useCallback(async () => {
    setHistoryError("");
    try {
      const r = await cubeApi<{ videos: CubeVideoView[] }>("/api/cube/me/library?list=history", { signedIn: true });
      setHistory(r.videos ?? []);
    } catch (e) {
      setHistoryError((e as Error).message);
    }
  }, []);
  const loadLists = useCallback(async () => {
    setListsError("");
    const pic = (v?: CubeVideoView) => v?.thumbnail || v?.playback?.poster;
    try {
      const [later, liked, mine] = await Promise.all([
        cubeApi<{ videos: CubeVideoView[] }>("/api/cube/me/library?list=watch-later", { signedIn: true }),
        cubeApi<{ videos: CubeVideoView[] }>("/api/cube/me/library?list=liked", { signedIn: true }),
        cubeApi<{ playlists: CubePlaylist[] }>("/api/cube/me/playlists", { signedIn: true }),
      ]);
      setCounts({ later: later.videos?.length ?? 0, liked: liked.videos?.length ?? 0, laterPic: pic(later.videos?.[0]), likedPic: pic(liked.videos?.[0]) });
      setLists(mine.playlists ?? []);
    } catch (e) {
      setListsError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    loadHistory();
    loadLists();
  }, [user, loadHistory, loadLists]);
  useEffect(() => {
    if (!user || !profile?.username) return;
    rememberAccount({ uid: user.uid, username: profile.username, name: profile.displayName || profile.username, avatar: profile.avatar || "" });
    cubeApi<{ channel: CubeChannel }>(`/api/cube/channels/${encodeURIComponent(profile.username)}`).then((r) => setChannel(r.channel)).catch(() => setChannel(null));
  }, [user, profile]);
  useEffect(() => {
    // /cube/you#playlists (the More menu's Playlists) lands on the section once it's drawn.
    if (lists && location.hash === "#playlists") document.getElementById("playlists")?.scrollIntoView();
  }, [lists]);

  if (user === null) return <CubeSignIn title="You">Sign in to see your channel, your history, the videos you saved and your playlists.</CubeSignIn>;
  if (user === undefined) return <div className="mx-auto max-w-[1100px] px-3 py-6 sm:px-6"><RowSkeletons count={4} /></div>;

  const name = profile?.displayName || user.displayName || "You";
  const org = profile?.accountKind === "organisation";
  const channelHref = profile?.username ? cubeHref.channel(profile.username) : "/cube/studio";
  const now = new Date();
  const sectionHead = (id: string, title: string, href?: string) => (
    <div className="mb-3 flex items-center gap-3">
      <h2 id={id} className="text-[18px] font-semibold text-white">{title}</h2>
      {href && <Link href={href} className="cube-btn cube-btn-outline ml-auto !py-1.5 text-[13px]">See all</Link>}
    </div>
  );

  return (
    <div className="mx-auto max-w-[1100px] px-3 py-4 sm:px-6">
      <div className="mb-4 flex items-center gap-2">
        <button type="button" onClick={() => setAccounts(true)} aria-haspopup="dialog" className="cube-btn cube-btn-ghost !py-1.5 text-[14px]">
          <CubeIcon name="switch" size={18} /> Accounts <CubeIcon name="chevron" size={16} />
        </button>
        <span className="ml-auto flex items-center gap-1">
          <Link href="/cube/search" className="cube-iconbtn" aria-label="Search NotesCube"><CubeIcon name="search" /></Link>
          <a href={`${mainSite}/profile/account`} className="cube-iconbtn" aria-label="Settings"><CubeIcon name="settings" /></a>
        </span>
      </div>

      {incognito.on && (
        <div className="mb-4 flex items-center gap-3 rounded-xl border border-[#2a2a2a] bg-[#181818] px-4 py-3" role="status">
          <CubeIcon name="incognito" size={24} />
          <p className="min-w-0 flex-1 text-[14px] text-[#e6e6e6]">You're incognito. What you watch isn't added to your history, and it turns off after an hour unused.</p>
          <button type="button" onClick={() => incognito.set(false)} className="cube-btn cube-btn-outline !py-1.5 text-[13px]">Turn off</button>
        </div>
      )}

      <header className="flex items-center gap-4">
        <Avatar src={profile?.avatar || user.photoURL || ""} alt="" size={88} square={org} className="!border-[#d4a64a]/50" />
        <div className="min-w-0">
          <h1 className="truncate text-[24px] font-bold text-white sm:text-[28px]">{name}</h1>
          <p className="truncate text-[14px] text-[#a3a3a3]">
            {profile?.username ? `@${profile.username}` : "Choose a username on #NotesApp to get a channel"}
            {channel ? ` · ${formatSubscribers(channel.subscribers)} · ${channel.videos} ${channel.videos === 1 ? "video" : "videos"}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Link href={channelHref} className="cube-btn cube-btn-white !py-1.5 text-[13px]">View channel</Link>
            <Link href="/cube/studio" className="cube-btn cube-btn-ghost !py-1.5 text-[13px]"><CubeIcon name="studio" size={18} /> Studio</Link>
          </div>
        </div>
      </header>

      <section className="mt-8" aria-labelledby="cube-you-history">
        {sectionHead("cube-you-history", "History", "/cube/library?list=history")}
        {historyError ? <CubeError message={historyError} onRetry={loadHistory} /> : history === null ? <RowSkeletons count={1} /> : history.length === 0 ? (
          <p className="rounded-xl bg-[#141414] px-4 py-5 text-[14px] text-[#a3a3a3]">Videos you watch show here. Only you can see your history.</p>
        ) : (
          <div className="cube-scroll-x -mx-3 flex gap-3 px-3 pb-1">
            {history.slice(0, 12).map((v) => <div key={v.id} className="w-60 shrink-0 sm:w-64"><VideoCard v={v} now={now} /></div>)}
          </div>
        )}
      </section>

      <section id="playlists" className="mt-8 scroll-mt-20" aria-labelledby="cube-you-playlists">
        <div className="mb-3 flex items-center gap-3">
          <h2 id="cube-you-playlists" className="text-[18px] font-semibold text-white">Playlists</h2>
          <button type="button" onClick={() => setMaking((m) => !m)} aria-expanded={making} className="cube-btn cube-btn-ghost ml-auto !py-1.5 text-[13px]"><CubeIcon name="plus" size={18} /> New playlist</button>
        </div>
        {making && (
          <div className="mb-4 max-w-sm rounded-xl bg-[#141414] p-4">
            <NewPlaylistForm onCancel={() => setMaking(false)} onMade={(p) => { setLists((l) => [p, ...(l ?? [])]); setMaking(false); }} />
          </div>
        )}
        {listsError ? <CubeError message={listsError} onRetry={loadLists} /> : (
          <div className="cube-scroll-x -mx-3 flex gap-3 px-3 pb-1">
            <PlaylistTile href="/cube/library?list=watch-later" title="Watch later" count={counts.later} thumbnail={counts.laterPic} icon="clock" note="Private" />
            <PlaylistTile href="/cube/library?list=liked" title="Liked videos" count={counts.liked} thumbnail={counts.likedPic} icon="like" note="Private" />
            {(lists ?? []).map((p) => <PlaylistTile key={p.id} href={cubeHref.playlist(p.id)} title={p.title} count={p.count} thumbnail={p.thumbnail} />)}
          </div>
        )}
      </section>

      <nav className="mt-8 border-t border-[#222] pt-3" aria-label="More of yours">
        {[
          { href: "/cube/studio", label: "Your videos", icon: "studio" as const },
          { href: "/cube/studio/analytics", label: "Channel analytics", icon: "trending" as const },
          { href: "/cube/subscriptions", label: "Subscriptions", icon: "subs" as const },
          { href: "/cube/studio/upload", label: "Upload a video or audio", icon: "upload" as const },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="cube-focus flex items-center gap-4 rounded-xl px-3 py-3 text-[15px] text-[#e6e6e6] hover:bg-white/5"><CubeIcon name={l.icon} size={22} /> {l.label}</Link>
        ))}
        <a href={`${mainSite}/help`} className="cube-focus flex items-center gap-4 rounded-xl px-3 py-3 text-[15px] text-[#e6e6e6] hover:bg-white/5"><CubeIcon name="help" size={22} /> Help</a>
      </nav>
      <p className="mt-4 flex gap-4 px-3 text-[12px] text-[#7d7d7d]">
        <a href={`${mainSite}/privacy`} className="cube-focus rounded hover:text-white">Privacy</a>
        <a href={`${mainSite}/terms`} className="cube-focus rounded hover:text-white">Terms</a>
      </p>

      {accounts && <AccountsSheet onClose={() => setAccounts(false)} />}
    </div>
  );
}
