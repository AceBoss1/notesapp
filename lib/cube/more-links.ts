import type { CubeIconName } from "@/components/cube/icons";

// The More button at the end of NotesCube's tab slider, and "More from #NotesApp" in the rail (Adams, 15 Dec 2026: "Add a more button on
// the sliders amd add important tabs, even add arcade and more from NotesApp"), like YouTube's More menu (Playables, Charts, Gaming,
// Memberships, then YouTube Music, Kids and so on). Three groups: NotesCube's own places, a few kinds of video to explore, and the rest
// of #NotesApp. NotesCube links are /cube/… paths; the #NotesApp ones are main-site paths, put after the main site's address on the page
// (on cube.<domain> they belong to the main site).
export type CubeMoreLink = { href: string; label: string; icon: CubeIconName };

export const CUBE_MORE_PLACES: CubeMoreLink[] = [
  { href: "/cube/you", label: "You", icon: "channel" },
  { href: "/cube/subscriptions", label: "Subscriptions", icon: "subs" },
  { href: "/cube/library?list=history", label: "History", icon: "history" },
  { href: "/cube/library?list=watch-later", label: "Watch later", icon: "clock" },
  { href: "/cube/library?list=liked", label: "Liked videos", icon: "like" },
  { href: "/cube/you#playlists", label: "Playlists", icon: "playlist" },
  { href: "/cube/studio", label: "NotesCube Studio", icon: "studio" },
  { href: "/cube/studio/upload", label: "Upload", icon: "upload" },
];

// Kinds of video, each a category on Home (the chips' own links).
export const CUBE_MORE_EXPLORE: { category: string; label: string; icon: CubeIconName }[] = [
  { category: "Music", label: "Music", icon: "music" },
  { category: "Gaming", label: "Gaming", icon: "arcade" },
  { category: "Podcasts", label: "Podcasts", icon: "headphones" },
  { category: "Nollywood", label: "Nollywood", icon: "play" },
  { category: "News", label: "News", icon: "globe" },
  { category: "Sports", label: "Sports", icon: "trending" },
  { category: "Education", label: "Learning", icon: "library" },
];

// The rest of #NotesApp (lib/account-menu.ts "More from #NotesApp"), main-site paths.
export const CUBE_MORE_NOTESAPP: CubeMoreLink[] = [
  { href: "/arcade", label: "Notes Arcade", icon: "arcade" },
  { href: "/drama", label: "NotesDrama", icon: "play" },
  // Owner, 21 Dec 2026: "ClockIt-Na and the million naira challenge added to 'More from #NotesApp' for now".
  { href: "/clockit", label: "ClockIt-Na", icon: "clock" },
  { href: "/challenge", label: "#1MillionNairaNotesAppChallenge", icon: "sparkle" },
  { href: "/lives", label: "Notes Live", icon: "live" },
  { href: "/sounds", label: "Sounds", icon: "music" },
  { href: "/academy", label: "Academy", icon: "library" },
  { href: "/exam-prep", label: "Exam Prep", icon: "edit" },
  { href: "/nana", label: "Nana", icon: "comment" },
  { href: "/life", label: "Notes Life", icon: "globe" },
  { href: "/jobs", label: "Notes Jobs", icon: "studio" },
];
