// NotesCube's line icons (owner, 2 Dec 2026). One stroke set, drawn on a 24-unit grid, coloured by the text around them; no emoji, so they
// look the same on every phone. Decorative by default (aria-hidden): the button or link around one carries the words.
const PATHS = {
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  home: <path d="M4 11.5 12 5l8 6.5V20h-5.5v-5h-5v5H4z" />,
  trending: <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.6 2.4 3C11 9 11 6 12 3z" />,
  subs: <><rect x="3.5" y="7" width="17" height="12.5" rx="2" /><path d="M7 4.5h10M10.5 10.5v5.5l4.5-2.75z" /></>,
  library: <><rect x="3.5" y="4" width="13" height="13" rx="2" /><path d="M20.5 8v12h-12M8.5 8l4.5 2.5L8.5 13z" /></>,
  history: <><path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4h4" /><path d="M12 8v4.5l3 2" /></>,
  like: <path d="M7.5 20H5a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 5 11h2.5m0 9V11m0 9h9.2a2 2 0 0 0 2-1.7l1.1-6.5a2 2 0 0 0-2-2.3H14V5.8A2.3 2.3 0 0 0 11.7 3.5L7.5 11" />,
  dislike: <path d="M16.5 4H19a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 19 13h-2.5m0-9v9m0-9H7.3a2 2 0 0 0-2 1.7L4.2 12.2a2 2 0 0 0 2 2.3H10v3.7a2.3 2.3 0 0 0 2.3 2.3l4.2-7.5" />,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  channel: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 20c.8-3.7 3.6-5.5 7-5.5s6.2 1.8 7 5.5" /></>,
  studio: <><rect x="3.5" y="6" width="17" height="13" rx="2" /><path d="M3.5 10h17M7.5 6l2 4M12.5 6l2 4M17.5 6l2 4" /></>,
  upload: <><rect x="3.5" y="5.5" width="13" height="13" rx="2" /><path d="m16.5 10 4-2.5v9l-4-2.5M10 9v6M7 12h6" /></>,
  search: <><circle cx="10.5" cy="10.5" r="6" /><path d="m15 15 5 5" /></>,
  bell: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" />,
  bellOn: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0" /><path d="M3 9a8 8 0 0 1 2.5-5M21 9a8 8 0 0 0-2.5-5" /></>,
  share: <path d="M14 5l6 6-6 6M20 11h-9a6 6 0 0 0-6 6v1" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  back: <path d="M15 5l-7 7 7 7" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  headphones: <><path d="M4 15v-3a8 8 0 0 1 16 0v3" /><rect x="3.5" y="14" width="4.5" height="6.5" rx="1.5" /><rect x="16" y="14" width="4.5" height="6.5" rx="1.5" /></>,
  image: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="m4 18 5-5 3.5 3.5L15 14l5 5" /></>,
  edit: <path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" />,
  trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" />,
  comment: <path d="M4.5 18.5V6A1.5 1.5 0 0 1 6 4.5h12A1.5 1.5 0 0 1 19.5 6v9a1.5 1.5 0 0 1-1.5 1.5H8z" />,
  sort: <path d="M4 7h16M7 12h10M10 17h4" />,
  link: <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>,
  globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5z" /></>,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  playlist: <path d="M4 6.5h12M4 11h12M4 15.5h7M15 14v6.5l5-3.25z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  more: <><circle cx="5.5" cy="12" r="1.2" /><circle cx="12" cy="12" r="1.2" /><circle cx="18.5" cy="12" r="1.2" /></>,
  apps: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>,
  arcade: <><rect x="3.5" y="8" width="17" height="10" rx="4" /><path d="M8 11v4M6 13h4" /><circle cx="15.5" cy="12" r=".9" /><circle cx="17.5" cy="14.5" r=".9" /></>,
  live: <><circle cx="12" cy="12" r="2.2" /><path d="M8 8a5.6 5.6 0 0 0 0 8M16 8a5.6 5.6 0 0 1 0 8M5.2 5.2a9.6 9.6 0 0 0 0 13.6M18.8 5.2a9.6 9.6 0 0 1 0 13.6" /></>,
  music: <><path d="M9 17.5V5.5l10-2v12" /><circle cx="6.5" cy="17.5" r="2.5" /><circle cx="16.5" cy="15.5" r="2.5" /></>,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4 18 18M6 18l1.6-1.6M16.4 7.6 18 6" /></>,
  switch: <path d="M7 4 4 7l3 3M4 7h12M17 20l3-3-3-3M20 17H8" />,
  signout: <path d="M14 4.5H6A1.5 1.5 0 0 0 4.5 6v12A1.5 1.5 0 0 0 6 19.5h8M10 12h10M17 8.5l3.5 3.5-3.5 3.5" />,
  incognito: <path d="M3 11h18M6 11l1.6-5.2A1.5 1.5 0 0 1 9 4.8h6a1.5 1.5 0 0 1 1.4 1L18 11M7 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM17 19a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM9.5 16.5h5" />,
  child: <path d="M12 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 21v-6.5L6 11l3-1.5h6l3 1.5-2 3.5V21M12 14v7" />,
  chevron: <path d="m6 9 6 6 6-6" />,
  sparkle: <path d="M12 3.5 13.8 9 19.5 10.8 13.8 12.6 12 18.5 10.2 12.6 4.5 10.8 10.2 9zM18.5 3.5v3M17 5h3" />,
  chart: <><path d="M4 20h16" /><path d="M7 16v-5M12 16V7M17 16v-8" /></>,
  megaphone: <path d="M4 10v4h3l7 4V6l-7 4zM17 9.5a3.5 3.5 0 0 1 0 5" />,
  help: <><circle cx="12" cy="12" r="8.5" /><path d="M9.6 9.5a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.7M12 16.8v.2" /></>,
} as const;
export type CubeIconName = keyof typeof PATHS;

export function CubeIcon({ name, size = 22, className = "", filled = false }: { name: CubeIconName; size?: number; className?: string; filled?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={`shrink-0 ${className}`}>
      {PATHS[name]}
    </svg>
  );
}
