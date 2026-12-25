// Line icons for the frame (header, bottom tabs, sidebar). 24px grid, drawn in currentColor.
type P = { className?: string };
const I = ({ className = "h-6 w-6", children }: P & { children: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{children}</svg>
);

export const HomeIcon = (p: P) => <I {...p}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /></I>;
export const ExploreIcon = (p: P) => <I {...p}><circle cx="11" cy="11" r="6.5" /><path d="m20 20-4.2-4.2" /></I>;
export const TrendingIcon = (p: P) => <I {...p}><path d="M4 17 10 11l4 4 6-7" /><path d="M15 8h5v5" /></I>;
export const MarketIcon = (p: P) => <I {...p}><path d="M4 9h16l-1 11H5L4 9Z" /><path d="M8.5 9V7a3.5 3.5 0 0 1 7 0v2" /></I>;
export const AcademyIcon = (p: P) => <I {...p}><path d="M1.5 9 12 4.8 22.5 9 12 13.2 1.5 9Z" /><path d="M7 11.2v4.4c0 1.4 2.2 2.6 5 2.6s5-1.2 5-2.6v-4.4" /><path d="M12 9 4.6 11.3v4.5" /><circle cx="12" cy="9" r="0.9" fill="currentColor" stroke="none" /><path d="M3.9 15.8h1.4l.5 3.4H3.4l.5-3.4Z" fill="currentColor" /></I>;
// NotesChat's mark (owner, 25 Dec 2026: "will replace messaging icon on the whole platform"), the square two-bubble mark of
// public/images/brand/noteschat-mark.svg drawn in currentColor, so it's crimson when active and grey when not.
export const MessagesIcon = ({ className = "h-6 w-6" }: P) => (
  <svg viewBox="-6 -6 196 192" className={className} aria-hidden="true" data-noteschat-icon>
    <rect x="72" y="0" width="112" height="100" rx="26" fill="currentColor" fillOpacity={0.16} stroke="currentColor" strokeWidth={13} />
    <path d="M8 144H40L12 180Z" fill="currentColor" />
    <rect x="0" y="48" width="124" height="108" rx="26" fill="var(--nc-face, #fff)" stroke="currentColor" strokeWidth={13} />
    <text x="62" y="102" dy="0.35em" textAnchor="middle" fontSize="62" letterSpacing="-1.6" fontWeight={800} fontFamily="Inter, Arial, sans-serif" fill="currentColor">na</text>
  </svg>
);
export const SavedIcon = (p: P) => <I {...p}><path d="M6.5 3.5h11v17l-5.5-4-5.5 4v-17Z" /></I>;
export const ProfileIcon = (p: P) => <I {...p}><circle cx="12" cy="8.5" r="3.8" /><path d="M4.5 20.5c1.3-3.6 4.2-5.5 7.5-5.5s6.2 1.9 7.5 5.5" /></I>;
export const BellIcon = (p: P) => <I {...p}><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></I>;
export const PenIcon = (p: P) => <I {...p}><path d="m14.5 5.5 4 4L8 20H4v-4L14.5 5.5Z" /><path d="m12.5 7.5 4 4" /></I>;
export const MenuIcon = (p: P) => <I {...p}><path d="M4 7h16M4 12h16M4 17h16" /></I>;
export const CloseIcon = (p: P) => <I {...p}><path d="M6 6l12 12M18 6 6 18" /></I>;
