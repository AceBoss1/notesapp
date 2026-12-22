"use client";

import Link from "@/components/IntentLink";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { noteCubePage } from "@/lib/cube/nav-ref";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import Avatar from "@/components/Avatar";
import { signOut } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useMember } from "@/lib/member-client";
import { useFamilyUrl } from "@/lib/use-family-url";
import { CUBE_TAGLINE } from "@/lib/cube/types";
import { cubeHref } from "@/lib/cube/format";
import { CubeIcon, type CubeIconName } from "./icons";
import { CubeWordmark } from "./ui";
import { AccountsSheet, rememberAccount } from "./CubeYou";
import { useIncognito } from "./useIncognito";
import { MoreFromNotesApp } from "./CubeMore";
import CubeBell from "./CubeBell";
import { HeaderSnow, SantaSky } from "@/components/ChristmasHeader";

// The frame every NotesCube page sits in (owner, 2 Dec 2026: "scaffold our own version of youtube (just youtube not youtube shorts
// yet)"). NotesCube is a sub-product with its own look and address, like Notes Arcade (components/games/ArcadeShell.tsx): its own top
// bar, side rail and footer, and none of the main site's header. The look follows the logo: near-black, maroon, gold, with a quiet
// African-pattern texture drawn in CSS (no picture to download) on the top bar and the rail. Always dark: data-theme-off keeps the
// site's Night overrides (app/globals.css) off these pages, which have their own colours.
//   Computer: top bar (menu, logo, search, Upload, the member) + a rail that folds to icons (remembered in this browser).
//   Phone: the same bar with a search button, a drawer from the menu button, and tabs along the bottom.
type NavItem = { href: string; label: string; icon: CubeIconName; match: (path: string, tab: string, list: string) => boolean };

const MAIN_NAV: NavItem[] = [
  { href: "/cube", label: "Home", icon: "home", match: (p, t) => p === "/cube" && (t === "" || t === "home" || t === "latest") },
  { href: "/cube?tab=trending", label: "Trending", icon: "trending", match: (p, t) => p === "/cube" && t === "trending" },
  { href: "/cube/subscriptions", label: "Subscriptions", icon: "subs", match: (p) => p.startsWith("/cube/subscriptions") },
];
const LIBRARY_NAV: NavItem[] = [
  { href: "/cube/library", label: "Library", icon: "library", match: (p, _t, l) => p === "/cube/library" && (l === "" || l === "library") },
  { href: "/cube/library?list=history", label: "History", icon: "history", match: (p, _t, l) => p === "/cube/library" && l === "history" },
  { href: "/cube/library?list=liked", label: "Liked videos", icon: "like", match: (p, _t, l) => p === "/cube/library" && l === "liked" },
  { href: "/cube/library?list=watch-later", label: "Watch later", icon: "clock", match: (p, _t, l) => p === "/cube/library" && l === "watch-later" },
];
const RAIL_KEY = "notescube:rail";

export default function CubeShell({ children }: { children: ReactNode }) {
  return (
    <div className="cube-root" data-theme-off>
      <Suspense fallback={<Frame tab="" list="" q="">{children}</Frame>}>
        <WithParams>{children}</WithParams>
      </Suspense>
      <CubeStyles />
    </div>
  );
}

// The rail needs ?tab= and ?list= to show which item is open; reading them needs a Suspense boundary on statically built pages.
function WithParams({ children }: { children: ReactNode }) {
  const sp = useSearchParams();
  return <Frame tab={sp.get("tab") || ""} list={sp.get("list") || ""} q={sp.get("q") || ""}>{children}</Frame>;
}

function Frame({ tab, list, q, children }: { tab: string; list: string; q: string; children: ReactNode }) {
  // On cube.<domain> the address bar has the short paths (/watch/x, rewritten to /cube/watch/x by middleware.ts), and usePathname
  // gives what the address bar shows; the rail and tabs compare against the /cube/… form, so put the prefix back.
  const raw = usePathname() || "/";
  const path = raw === "/cube" || raw.startsWith("/cube/") ? raw : raw === "/" ? "/cube" : `/cube${raw}`;
  const { user, profile } = useMember();
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [phoneSearch, setPhoneSearch] = useState(false);
  const mainSite = useFamilyUrl("main");

  useEffect(() => { try { setCollapsed(localStorage.getItem(RAIL_KEY) === "1"); } catch { /* private mode: open rail */ } }, []);
  useEffect(() => { setDrawer(false); setPhoneSearch(false); }, [path, tab, list]);
  useEffect(() => { noteCubePage(window.location.href); }, [raw, tab, list, q]);
  // Remembered on this browser for the Accounts switcher (components/cube/CubeYou.tsx): name, username and picture only.
  useEffect(() => {
    if (user && profile?.username) rememberAccount({ uid: user.uid, username: profile.username, name: profile.displayName || profile.username, avatar: profile.avatar || "" });
  }, [user, profile]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  function toggleMenu() {
    // On a computer the button folds the rail; on a phone (no rail) it opens the drawer.
    if (window.matchMedia("(min-width: 1024px)").matches) {
      setCollapsed((c) => { try { localStorage.setItem(RAIL_KEY, c ? "0" : "1"); } catch { /* ignore */ } return !c; });
    } else setDrawer((d) => !d);
  }

  const channelHref = profile?.username ? cubeHref.channel(profile.username) : "/cube/studio";
  const youNav: NavItem[] = [
    { href: "/cube/you", label: "You", icon: "library", match: (p) => p === "/cube/you" },
    { href: channelHref, label: "Your channel", icon: "channel", match: (p) => !!profile?.username && p === channelHref },
    { href: "/cube/studio", label: "Studio", icon: "studio", match: (p) => p.startsWith("/cube/studio") },
  ];

  return (
    <>
      <a href="#cube-main" className="cube-skip">Skip to content</a>
      <header className="cube-top">
        <HeaderSnow />
        <div className="relative flex h-14 items-center gap-2 px-2 sm:gap-3 sm:px-4">
          <button type="button" onClick={toggleMenu} className="cube-iconbtn" aria-label="Menu" aria-expanded={drawer}>
            <CubeIcon name="menu" />
          </button>
          <Link href="/cube" className="cube-focus shrink-0 rounded-lg" aria-label="NotesCube home">
            <CubeWordmark size={28} />
          </Link>
          <div className="hidden min-w-0 flex-1 justify-center md:flex"><SearchBox key={`d${q}`} initial={path === "/cube/search" ? q : ""} /></div>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            {/* The responsive hiding sits on a wrapper: .cube-btn / .cube-iconbtn set their own display, which would win over Tailwind's hidden. */}
            <span className="md:hidden"><button type="button" className="cube-iconbtn" aria-label="Search" aria-expanded={phoneSearch} onClick={() => setPhoneSearch((s) => !s)}>
              <CubeIcon name="search" />
            </button></span>
            <span className="hidden sm:inline-flex"><Link href="/cube/studio/upload" className="cube-btn cube-btn-ghost !py-1.5" aria-label="Upload a video or audio">
              <CubeIcon name="upload" size={20} /> <span>Upload</span>
            </Link></span>
            <span className="sm:hidden"><Link href="/cube/studio/upload" className="cube-iconbtn" aria-label="Upload a video or audio"><CubeIcon name="upload" /></Link></span>
            {user && <CubeBell uid={user.uid} />}
            <MemberButton user={user} profile={profile} channelHref={channelHref} />
          </div>
        </div>
        {phoneSearch && <div className="relative px-3 pb-3 md:hidden"><SearchBox autoFocus initial={path === "/cube/search" ? q : ""} /></div>}
        <div className="cube-band relative" aria-hidden="true" />
      </header>
      <SantaSky look="cube" />

      <div className="flex">
        <nav aria-label="NotesCube" className={`cube-rail hidden lg:block ${collapsed ? "w-[76px]" : "w-60"}`}>
          <RailLinks groups={[MAIN_NAV, LIBRARY_NAV, youNav]} path={path} tab={tab} list={list} collapsed={collapsed} />
          {!collapsed && <MoreFromNotesApp mainSite={mainSite} />}
          {!collapsed && <RailFooter mainSite={mainSite} />}
        </nav>

        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="NotesCube menu">
            <button type="button" className="absolute inset-0 bg-black/70" aria-label="Close menu" onClick={() => setDrawer(false)} />
            <nav aria-label="NotesCube" className="cube-rail relative h-full w-72 max-w-[85vw] overflow-y-auto !top-0 !h-full">
              <div className="flex h-14 items-center gap-2 px-2">
                <button type="button" onClick={() => setDrawer(false)} className="cube-iconbtn" aria-label="Close menu" autoFocus><CubeIcon name="close" /></button>
                <CubeWordmark size={26} />
              </div>
              <RailLinks groups={[MAIN_NAV, LIBRARY_NAV, youNav]} path={path} tab={tab} list={list} collapsed={false} />
              <MoreFromNotesApp mainSite={mainSite} />
              <RailFooter mainSite={mainSite} />
            </nav>
          </div>
        )}

        <main id="cube-main" className="min-w-0 flex-1 pb-24 lg:pb-8">
          {children}
          <footer className="mx-auto mt-10 max-w-[1600px] px-4 text-[12px] text-[#7d7d7d] lg:hidden">
            <p className="cube-tagline">{CUBE_TAGLINE}</p>
            <p className="mt-1">NotesCube is part of <a href={mainSite} className="cube-focus rounded text-[#d4a64a] hover:underline">#NotesApp</a>.</p>
          </footer>
        </main>
      </div>

      <nav aria-label="NotesCube tabs" className="cube-tabs lg:hidden">
        {[
          { ...MAIN_NAV[0] },
          { ...MAIN_NAV[1] },
          { href: "/cube/studio/upload", label: "Upload", icon: "upload" as const, match: (p: string) => p === "/cube/studio/upload" },
          { ...MAIN_NAV[2], label: "Subs" },
          { href: "/cube/you", label: "You", icon: "library" as const, match: (p: string) => p === "/cube/you" || p.startsWith("/cube/library") || p === "/cube/playlist" },
        ].map((n) => {
          const on = n.match(path, tab, list);
          // The You tab shows the member's picture once signed in, as YouTube's does.
          if (n.href === "/cube/you" && user) {
            return (
              <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={`cube-focus flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10.5px] ${on ? "text-white" : "text-[#9a9a9a]"}`}>
                <Avatar src={profile?.avatar || user.photoURL || ""} alt="" size={24} className={on ? "!border-white" : "!border-[#555]"} />
                <span className="truncate">{n.label}</span>
              </Link>
            );
          }
          return (
            <Link key={n.href} href={n.href} aria-current={on ? "page" : undefined} className={`cube-focus flex min-w-0 flex-1 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[10.5px] ${on ? "text-white" : "text-[#9a9a9a]"}`}>
              <span className={n.icon === "upload" ? "flex h-7 w-10 items-center justify-center rounded-full bg-[#7A0328] text-white" : ""}><CubeIcon name={n.icon} size={n.icon === "upload" ? 20 : 22} filled={on && n.icon !== "upload"} /></span>
              <span className="truncate">{n.label}</span>
            </Link>
          );
        })}
      </nav>
    </>
  );
}

function RailLinks({ groups, path, tab, list, collapsed }: { groups: NavItem[][]; path: string; tab: string; list: string; collapsed: boolean }) {
  const titles = ["", "Library", "You"];
  return (
    <>
      {groups.map((g, gi) => (
        <div key={gi} className={`px-2 py-2 ${gi ? "border-t border-[#222]" : ""}`}>
          {!collapsed && titles[gi] ? <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[.12em] text-[#d4a64a]">{titles[gi]}</p> : null}
          {(collapsed && gi === 1 ? g.slice(0, 1) : g).map((n) => {
            const on = n.match(path, tab, list);
            return (
              <Link key={n.href + n.label} href={n.href} aria-current={on ? "page" : undefined} title={collapsed ? n.label : undefined}
                className={`cube-focus flex items-center rounded-xl text-[14px] ${collapsed ? "flex-col gap-1 px-1 py-3 text-[10px]" : "gap-5 px-3 py-2.5"} ${on ? "bg-[#7A0328]/35 font-semibold text-white" : "text-[#d6d6d6] hover:bg-white/5"}`}>
                <CubeIcon name={n.icon} size={22} className={on ? "text-[#d4a64a]" : ""} />
                <span className={collapsed ? "w-full truncate text-center" : "truncate"}>{n.label}</span>
              </Link>
            );
          })}
        </div>
      ))}
    </>
  );
}

function RailFooter({ mainSite }: { mainSite: string }) {
  return (
    <div className="border-t border-[#222] px-5 py-4 text-[12px] leading-relaxed text-[#7d7d7d]">
      <p className="cube-tagline">{CUBE_TAGLINE}</p>
      <p className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
        <a href={mainSite} className="cube-focus rounded hover:text-white">#NotesApp</a>
        <a href={`${mainSite}/terms`} className="cube-focus rounded hover:text-white">Terms</a>
        <a href={`${mainSite}/privacy`} className="cube-focus rounded hover:text-white">Privacy</a>
        <a href={`${mainSite}/help`} className="cube-focus rounded hover:text-white">Help</a>
      </p>
      <p className="mt-2">© 2026 #NotesApp</p>
    </div>
  );
}

function SearchBox({ autoFocus = false, initial }: { autoFocus?: boolean; initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);
  return (
    <form role="search" className="flex w-full max-w-[600px]" onSubmit={(e) => { e.preventDefault(); const t = q.trim(); if (t) router.push(cubeHref.search(t)); }}>
      <label htmlFor={autoFocus ? "cube-q-phone" : "cube-q"} className="sr-only">Search NotesCube</label>
      <input ref={input} id={autoFocus ? "cube-q-phone" : "cube-q"} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" maxLength={120}
        className="h-10 min-w-0 flex-1 rounded-l-full border border-[#303030] bg-[#121212] px-4 text-[15px] text-white placeholder:text-[#7d7d7d] focus:border-[#d4a64a] focus:outline-none" />
      <button type="submit" aria-label="Search" className="cube-focus flex h-10 w-14 items-center justify-center rounded-r-full border border-l-0 border-[#303030] bg-[#222] text-white hover:bg-[#2c2c2c]">
        <CubeIcon name="search" size={20} />
      </button>
    </form>
  );
}

function MemberButton({ user, profile, channelHref }: { user: ReturnType<typeof useMember>["user"]; profile: ReturnType<typeof useMember>["profile"]; channelHref: string }) {
  const [open, setOpen] = useState(false);
  const [accounts, setAccounts] = useState(false);
  const incognito = useIncognito();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  if (user === undefined) return <span className="cube-shimmer h-8 w-8 rounded-full" aria-hidden="true" />;
  if (!user) {
    return (
      <Link href="/login?next=%2Fcube" aria-label="Sign in" className="cube-btn cube-btn-outline !px-2.5 !py-1.5 text-[13px]" onClick={(e) => { e.currentTarget.href = `/login?next=${encodeURIComponent(location.pathname + location.search)}`; }}>
        <CubeIcon name="channel" size={18} /> <span className="hidden min-[400px]:inline">Sign in</span>
      </Link>
    );
  }
  const name = profile?.displayName || user.displayName || "You";
  return (
    <div ref={box} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} className="cube-focus rounded-full" aria-label={incognito.on ? `Your account, ${name}, incognito` : `Your account, ${name}`} aria-expanded={open} aria-haspopup="menu">
        {incognito.on
          ? <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[#555] bg-[#222] text-white"><CubeIcon name="incognito" size={20} /></span>
          : <Avatar src={profile?.avatar || user.photoURL || ""} alt="" size={32} className="!border-[#d4a64a]/60" />}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-xl border border-[#2a2a2a] bg-[#181818] py-2 shadow-2xl">
          <div className="flex items-center gap-3 px-4 py-2">
            <Avatar src={profile?.avatar || user.photoURL || ""} alt="" size={40} className="!border-[#2a2a2a]" />
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-white">{name}</p>
              {profile?.username ? <p className="truncate text-xs text-[#a3a3a3]">@{profile.username}</p> : null}
            </div>
          </div>
          <div className="my-1 border-t border-[#2a2a2a]" />
          <Link role="menuitem" href="/cube/you" onClick={() => setOpen(false)} className="cube-menuitem"><CubeIcon name="library" size={20} /> You</Link>
          <Link role="menuitem" href={channelHref} onClick={() => setOpen(false)} className="cube-menuitem"><CubeIcon name="channel" size={20} /> Your channel</Link>
          <Link role="menuitem" href="/cube/studio" onClick={() => setOpen(false)} className="cube-menuitem"><CubeIcon name="studio" size={20} /> NotesCube Studio</Link>
          <Link role="menuitem" href="/cube/studio/analytics" onClick={() => setOpen(false)} className="cube-menuitem"><CubeIcon name="chart" size={20} /> Analytics</Link>
          <Link role="menuitem" href="/cube/library?list=history" onClick={() => setOpen(false)} className="cube-menuitem"><CubeIcon name="history" size={20} /> History</Link>
          <button type="button" role="menuitem" onClick={() => { setOpen(false); setAccounts(true); }} className="cube-menuitem w-full text-left"><CubeIcon name="switch" size={20} /> Switch account</button>
          {incognito.allowed && (
            <button type="button" role="menuitem" onClick={() => { setOpen(false); incognito.set(!incognito.on); }} className="cube-menuitem w-full text-left">
              <CubeIcon name="incognito" size={20} /> {incognito.on ? "Turn off Incognito" : "Turn on Incognito"}
            </button>
          )}
          <button type="button" role="menuitem" onClick={() => { setOpen(false); void signOut(auth); }} className="cube-menuitem w-full text-left"><CubeIcon name="signout" size={20} /> Sign out</button>
        </div>
      )}
      {accounts && <AccountsSheet onClose={() => setAccounts(false)} />}
    </div>
  );
}

// NotesCube's colours and shared classes. Tokens follow the logo: #0b0b0b ground, maroon #7A0328/#9b1035, gold #d4a64a.
function CubeStyles() {
  return (
    <style jsx global>{`
      html:has(.cube-root), body:has(.cube-root) { background:#0b0b0b; }
      .cube-root { --cube-bg:#0b0b0b; --cube-maroon:#7A0328; --cube-maroon-2:#9b1035; --cube-gold:#d4a64a; min-height:100vh; background:var(--cube-bg); color:#f1f1f1; color-scheme:dark; font-family:Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif; overflow-x:clip; }
      .cube-root ::selection { background:#7A0328; color:#fff; }
      /* A quiet African-pattern texture: gold and maroon diagonals crossing into small diamonds, like a woven cloth seen from afar. */
      .cube-pattern { background-color:#140b0e; background-image:repeating-linear-gradient(45deg, rgba(212,166,74,.10) 0 1.5px, transparent 1.5px 12px), repeating-linear-gradient(-45deg, rgba(155,16,53,.32) 0 1.5px, transparent 1.5px 12px); }
      .cube-cover-day { background-color:#fbf6f2; background-image:url("/images/patterns/africa-day.svg"), linear-gradient(135deg, #fbf6f2 0%, #f6e8e0 55%, #f1dfd2 100%); background-size:560px 560px, 100% 100%; }
      .cube-cover-night { background-color:#3e0517; background-image:url("/images/patterns/africa-night.svg"), linear-gradient(135deg, #5a0820 0%, #3e0517 55%, #2a030f 100%); background-size:560px 560px, 100% 100%; }
      .cube-top { position:sticky; top:0; z-index:40; background-color:rgba(11,11,11,.96); background-image:repeating-linear-gradient(45deg, rgba(212,166,74,.045) 0 1px, transparent 1px 14px), repeating-linear-gradient(-45deg, rgba(122,3,40,.12) 0 1px, transparent 1px 14px); backdrop-filter:blur(8px); }
      /* The band under the top bar: a strip of kente-like blocks in the logo's colours. */
      .cube-band { height:3px; background:repeating-linear-gradient(90deg, #7A0328 0 28px, #d4a64a 28px 34px, #0b0b0b 34px 40px, #9b1035 40px 64px, #d4a64a 64px 68px, #0b0b0b 68px 76px); opacity:.85; }
      :where(.cube-rail) { position:sticky; top:59px; height:calc(100vh - 59px); overflow-y:auto; flex-shrink:0; background-color:#0d0d0d; background-image:linear-gradient(180deg, rgba(13,13,13,.0), rgba(13,13,13,.9) 55%), repeating-linear-gradient(45deg, rgba(212,166,74,.05) 0 1px, transparent 1px 16px), repeating-linear-gradient(-45deg, rgba(122,3,40,.14) 0 1px, transparent 1px 16px); border-right:1px solid #1c1c1c; scrollbar-width:thin; transition:width .18s; }
      :where(.cube-tabs) { position:fixed; inset:auto 0 0 0; z-index:40; display:flex; gap:2px; padding:4px 6px calc(4px + env(safe-area-inset-bottom)); background:rgba(11,11,11,.97); border-top:1px solid #222; }
      .cube-tagline { color:#d4a64a; font-size:11px; font-weight:700; letter-spacing:.14em; text-transform:uppercase; }
      :where(.cube-grid) { display:grid; gap:28px 16px; grid-template-columns:repeat(auto-fill, minmax(min(100%, 280px), 1fr)); }
      @media (min-width:1800px) { .cube-grid { grid-template-columns:repeat(5, minmax(0,1fr)); } }
      .cube-shimmer { background:linear-gradient(90deg, #1a1a1a 0%, #262626 50%, #1a1a1a 100%); background-size:200% 100%; animation:cube-shimmer 1.3s ease-in-out infinite; }
      @keyframes cube-shimmer { from { background-position:200% 0; } to { background-position:-200% 0; } }
      .cube-focus:focus-visible, .cube-iconbtn:focus-visible, .cube-btn:focus-visible, .cube-chip:focus-visible, .cube-menuitem:focus-visible { outline:2px solid #d4a64a; outline-offset:2px; }
      .cube-iconbtn { display:inline-flex; align-items:center; justify-content:center; width:40px; height:40px; border-radius:999px; color:#f1f1f1; flex-shrink:0; }
      .cube-iconbtn:hover { background:rgba(255,255,255,.08); }
      .cube-btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; border-radius:999px; padding:8px 16px; font-size:14px; font-weight:600; line-height:1.2; white-space:nowrap; transition:background .15s, color .15s, border-color .15s; }
      .cube-btn:disabled { opacity:.45; cursor:not-allowed; }
      .cube-btn-maroon { background:#7A0328; color:#fff; }
      .cube-btn-maroon:hover:not(:disabled) { background:#9b1035; }
      .cube-btn-gold { background:#d4a64a; color:#1a1206; }
      .cube-btn-gold:hover:not(:disabled) { background:#e2b95f; }
      .cube-btn-white { background:#f1f1f1; color:#0b0b0b; }
      .cube-btn-white:hover:not(:disabled) { background:#fff; }
      .cube-btn-ghost { background:#222; color:#f1f1f1; }
      .cube-btn-ghost:hover:not(:disabled) { background:#2e2e2e; }
      .cube-btn-outline { border:1px solid #3a3a3a; color:#e8d2a0; }
      .cube-btn-outline:hover { background:rgba(212,166,74,.1); border-color:#d4a64a; }
      .cube-chip { flex-shrink:0; border-radius:10px; padding:6px 12px; font-size:14px; font-weight:500; background:#222; color:#f1f1f1; white-space:nowrap; }
      .cube-chip:hover { background:#2e2e2e; }
      .cube-chip[aria-pressed="true"], .cube-chip[aria-current="page"], .cube-chip[aria-selected="true"] { background:#f1f1f1; color:#0b0b0b; }
      .cube-menuitem { display:flex; align-items:center; gap:14px; padding:9px 16px; font-size:14px; color:#e5e5e5; }
      .cube-menuitem:hover { background:rgba(255,255,255,.06); }
      .cube-input { width:100%; border-radius:10px; border:1px solid #333; background:#121212; padding:10px 12px; font-size:15px; color:#fff; }
      .cube-input::placeholder { color:#6f6f6f; }
      .cube-input:focus { outline:none; border-color:#d4a64a; box-shadow:0 0 0 3px rgba(212,166,74,.18); }
      .cube-label { display:block; margin-bottom:6px; font-size:13px; font-weight:600; color:#d6d6d6; }
      .cube-card { border:1px solid #232323; background:#121212; border-radius:16px; }
      .cube-skip { position:absolute; left:-9999px; top:8px; z-index:60; border-radius:8px; background:#d4a64a; color:#1a1206; padding:8px 12px; font-weight:700; }
      .cube-skip:focus { left:8px; }
      .cube-scroll-x { overflow-x:auto; scrollbar-width:none; }
      .cube-scroll-x::-webkit-scrollbar { display:none; }
      @media (prefers-reduced-motion:reduce) { .cube-shimmer { animation:none; } .cube-rail { transition:none; } }
    `}</style>
  );
}
