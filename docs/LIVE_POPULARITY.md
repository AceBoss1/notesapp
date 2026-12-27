# Live popularity: which lives everyone sees first

Adams, 27 Dec 2026: "a live popularity point is used, measured by taps and comments, reaction, shares, gift … the higher a live goes, the
more visible they are made to every notesapp user online or comes online". Sample approved the same day ("Build it"). The rules are
`lib/live-popularity.ts` (pure), the server is `lib/live-popularity-server.ts`, the screens are `components/lives/LivePopularity.tsx`
and `components/lives/TopLiveBar.tsx`. Built in v0.327.0.

## The points

A live's points are what different people did in it in the last 10 minutes. Each person can add only so much in that time:

| What | Points | Most a person adds |
|---|---|---|
| Taps (hearts, Tap wars taps) | 1 for 20 | 5 |
| Comments | 2 each, repeats don't count | 6 |
| ❤️ on the live | 2 | 2 |
| Share | 8 | 8 |
| Gift | 10, 15 from ₦1,000, 20 from ₦10,000 | 20 |

- **Gifts count in every live, the ₦1 million challenge's included** (Adams, 27 Dec 2026: "Gifts should count... no one has monopoly of
  lifters, everyone can bring their own gifters"). Together they are at most a fifth of a live's points (`popGiftPct` in Admin), so more
  gifters beat one large gift, and a gift in an empty live lifts nothing.
- Nothing from the host, people on stage or the live's moderators, suspended or child accounts, or an account whose email isn't confirmed.
  Accounts under 7 days old (by the sign-in system's own date) count half and are at most a fifth of the points.
- Kept for lives from a profile (ClockIt-Na and NotesCube included). Not for meetings, community rooms or paid lives.

## Where it shows

1. **The order** of Live now everywhere: the feed, Explore, ClockIt-Na's live row, Notes Live and NotesCube (its own lives first, as
   before). Most points first; nobody has points: by how many are watching, as before. Every fourth place goes to a small, very active
   live (**Rising**: `popSmallMax` watching or fewer, five or more people active). A live by someone you blocked, or who blocked you, is
   left out.
2. **Top left of a ClockIt-Na live**: its points and place. Tapped, it opens **Popular lives** floating over the live, which keeps
   playing: Everyone, the live's category, and its state if the host chose to show it. The host's opens on **Your points**: what brought
   them in and what the next place takes. A followers' or subscribers' live has points and no place, and is on nobody's board.
3. **Top right of a ClockIt-Na live**: the creator's top fans **on ClockIt-Na**, drawn by the same component as the Top fans page
   (`components/fans/FanList.tsx`).
4. **The top live** is offered to members online in a bar at the top of the page: 1,000 points and 50 different people at least, not full,
   title and poster passed by the content checks (a check that can't answer counts as not passed), host not stopped by Trust & safety and
   without three open reports. Each live has one turn of 15 minutes. A member sees it at most twice a day, never as a push, email or
   bell, and not in a live, a call, on ClockIt-Na, while booking or signing in. Never to children, teen mode, or across a block.

All the numbers are in **Admin → Limits → Live popularity** (also Admin → Lives). Turning `popOn` off puts the old order back.

## Category and state

Go live asks what the live is about (optional) and has **Show my state and rank me there**, off until the host turns it on for that live.
We never fill the state in from a phone, an address or a profile, and it isn't remembered for next time.

## ClockIt-Na's own fans

`clockitFanScores/{creatorUid}_{fanUid}`, the same points and daily caps as `fanScores`: comments and reactions on ClockIt-Na videos;
comments, ❤️ and shares in lives on ClockIt-Na; gifts there at 1 point per ₦100. Actions count from v0.327.0 on. Gifts from before are
counted the first time a creator's board opens (`clockitFanSeeds/{uid}`), each once (`gifts/{id}.clockitFan`). An anonymous gift is left
out, so the board never gives the sender away. The Top fans page and live entrances keep the list across #NotesApp.

## How it's kept

- `communityRooms/{id}/pop/{uid}`: a person's last ten minutes and what their points are worth. `popShards`: counters by minute over ten
  documents. `liveScores/{id}`: the points now, written on the host's heartbeat (about every 20 seconds). All go when the live ends.
- Hearts are sent by the browser in batches every 10 seconds (`{ action: "hearts" }`), and not at all once a person's taps are full.
  The live-rooms worker is unchanged: comments are counted as its batches arrive.
- `/api/lives/popularity` is the same for everyone and cached at the edge for 15 seconds; watchers ask every 20.

## To deploy

`firebase deploy --only firestore:rules,firestore:indexes`. Until then it works: Firestore already refuses a path with no rule, and the fan
list is sorted by the server until its index is ready.

Pictures of the real screens: `docs/mockups/live-popularity-built` and `public/help/screenshots/live-popularity`.

Tests: `npm run test:live-popularity`, `npm run test:live-popularity-server` (emulator).
