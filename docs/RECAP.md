# Recaps: your month and your year on #NotesApp (v0.306.0)

Owner, 24 Dec 2026: monthly and yearly creator recap, shared as a picture or a short video with a #NotesApp sound.

- **Page:** `/profile/recap` (`components/recap/RecapApp.tsx`), in the account menu as **My recap**. Month and Year tabs; only the
  member sees it. `?period=2026-11` or `?period=2026` opens one (the bell links there).
- **Rules:** `lib/recap.ts` (periods from January 2026, the default period, adding a year up, the lines on the picture).
- **Numbers:** `lib/recap-server.ts` `computeMonth`, from what is already kept:
  - views: `ownerViews/{uid}_{yyyymmdd}` (journals, profile and site, items, courses), ClickIt-Na `mediaPosts/{id}/views` in the month
    (40 latest posts), NotesCube: total views of the videos published in the month (NotesCube keeps no daily views);
  - new followers: `follows` (username, followedAt), those still following; accounts followed: `follows` (followerUid);
  - reactions: `notifications` type like (journals, NotesCube, NotesDrama, pictures) plus ClickIt-Na `reactions` in the month;
  - published: notes (date), mediaPosts (createdAt), cubeVideos (publishedAt); top 3 by views in the month.
  - A finished month is kept at `recaps/{uid}_{yyyy-mm}` (worked out once); this month is live. A year sums its months.
- **API:** `GET /api/recap?period=&pictures=1` (own account only). `GET /api/recap/picture?u=` serves our bucket's pictures and Stream
  posters from our own site so the canvas can be saved (no other hosts).
- **Picture:** 1080 × 1350 canvas (`components/recap/draw.ts` `drawCard`), Web Share or download.
- **Video:** `components/recap/RecapVideo.tsx`: up to 12 of the member's pictures (top posts first), a house sound from `lib/songs.ts`
  (same-site, so WebAudio can record it), 15 or 30 s, 720 × 1280, canvas + MediaRecorder (H.264 MP4 where the browser can, else
  WebM). Nothing is uploaded; Share opens the phone's share sheet (WhatsApp, Instagram, TikTok, ClickIt-Na), or Download.
  Posting straight into ClickIt-Na from the recap is not built yet: they share or upload the file.
- **Bell:** `sendRecapBells` in the reminders cron (`recapBells` job): from 9 AM Lagos two days before the month ends
  (`RECAP_READY_DAYS` in `lib/recap.ts`: 30 December, 29 November, 27 February or 28 in a leap year), to everyone who has published in
  the month; with December's also the year's. Owner, 28 Dec 2026: "available and ready 2 days before not on the new date". One pass a
  day (`recapBellPass`), so those who first publish after it hear the next morning, the last of them on the 1st. The numbers stay live
  and marked "so far" until the month ends. Fixed ids `recap_<period>_<uid>`, so never twice; progress in `recapRuns/{yyyy-mm}`
  (`pass`, `cursor`, `passDone`, `done`).
- **Tests:** `npm run test:recap`, `npm run test:recap-server` (both in CI).
