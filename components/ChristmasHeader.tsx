"use client";

import { usePathname } from "next/navigation";

// The Christmas header (Adams, 22 Dec 2026: "animated Christmas snow and horse riding santa ... on the header ... can we do same",
// "lasting all through the Xmas every year same as the cap", "I hope this animated header runs on all notesapp platform"). It is on while
// the page carries data-season="xmas" (lib/seasonal-looks.ts: 20 December to 5 January every year, Lagos time), so it comes and goes by
// itself with the caps. Styles: "Christmas header" in app/globals.css. Pictures: scripts/christmas-header.mjs. They are CSS backgrounds of
// hidden elements outside the season, so nothing is downloaded then. Everything moves with `transform` only, which the phone's graphics
// chip does, and holds still with reduced motion. Nothing here takes a tap.

const Snow = () => <div className="xmas-snow"><i /><i /></div>;
const Santa = () => <div className="xmas-flight"><div className="xmas-bob"><div className="xmas-sleigh"><i /></div></div></div>;

// Snow behind a header's logo, search and buttons: the header's first child. The header is positioned, and so is what comes after it.
// `wide` reaches the window's edges from a header inside a padded page (Notes Arcade), and brings its own night-green ground.
export function HeaderSnow({ wide = false }: { wide?: boolean }) {
  return <div aria-hidden className={`season-xmas xmas-layer ${wide ? "xmas-wide xmas-arcade" : ""}`}><Snow /></div>;
}

// Santa's sky: a short band under the header that scrolls away with the page, in each platform's own colours. Not where the page fills the
// window (ClockIt-Na has SantaOverVideo), is for writing, or opens on a video.
const NO_SKY = /^\/(messages|write|admin|clockit|cube\/watch|watch)(\/|$)/;
export function SantaSky({ look = "notesapp" }: { look?: "notesapp" | "arcade" | "drama" | "cube" }) {
  if (NO_SKY.test(usePathname() || "/")) return null;
  return (
    <div aria-hidden className={`season-xmas xmas-sky xmas-${look} ${look === "arcade" ? "xmas-wide" : ""}`} data-santa-sky={look}>
      <Snow /><Santa />
      <svg className="xmas-hills" viewBox="0 0 400 20" preserveAspectRatio="none"><path d="M0 12C50 2 95 3 150 11C205 18 250 6 300 6C345 6 375 14 400 10V20H0Z" /></svg>
    </div>
  );
}

// ClockIt-Na is one full-screen video, so its snow and Santa pass over the top of it, behind the tabs and buttons, and fade out below them.
export function SantaOverVideo() {
  return <div aria-hidden className="season-xmas xmas-over" data-santa-sky="clockit"><Snow /><Santa /></div>;
}
