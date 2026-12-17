"use client";
import Link from "@/components/IntentLink";
import { usePathname } from "next/navigation";
import { useDramaHref } from "./links";

// NotesDrama's tab bar along the bottom (Adams, 17 Dec 2026: sample looks): Home, Discover, Library, Create and Me. It shows on those
// pages only; the player and the studio have their own controls.
export const dramaPath = (path: string) => path.replace(/^\/drama(?=\/|$)/, "") || "/";
const TABS = [
  { to: "/", label: "Home", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1v-8.5Z" },
  { to: "/discover", label: "Discover", icon: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm3.5 5.5-2 5-5 2 2-5 5-2Z" },
  { to: "/studio", label: "Create", icon: "M12 5v14M5 12h14" },
  { to: "/library", label: "Library", icon: "M5 4h4v16H5zM11 4h4v16h-4zM17 5l3 .8-3.6 14.4-3-.8z" },
  { to: "/me", label: "Me", icon: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0" },
] as const;
export const NAV_PAGES = ["/", "/discover", "/library", "/me"];
export default function DramaNav() {
  const href = useDramaHref();
  const p = dramaPath(usePathname() || "/");
  if (!NAV_PAGES.includes(p)) return null;
  return (
    <nav aria-label="NotesDrama" data-drama-nav className="fixed inset-x-0 bottom-0 z-30 border-t border-white/10 bg-[#0b0505]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur">
      <ul className="mx-auto flex max-w-lg">
        {TABS.map((t) => {
          const on = p === t.to;
          const create = t.to === "/studio";
          return (
            <li key={t.to} className="flex-1">
              <Link href={href(t.to === "/" ? "/drama" : `/drama${t.to}`)} aria-current={on ? "page" : undefined}
                className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium ${on ? "text-[#e8cf8a]" : "text-white/60"}`}>
                <span className={create ? "grid h-7 w-10 place-items-center rounded-full bg-[#9b1b1b] text-white" : ""}>
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={create ? 2.4 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={t.icon} /></svg>
                </span>
                {t.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
