# 🎬 Viewing centres

Owner, 30 Dec 2026: "can we allow viewings centres volunteer as s biewing center world over and allow such connections direct 1080p access...
they can decide to produce a volunteer for feedback and interviews of people in that viewing center so Nigerians or people with the nations
interest can easily gather there, participate and even be on audio or video that joins the main live with their permissions", and "Viewing
center invites are mostly for outside Nigeria not in Nigeria". Samples approved the same day ("Build it").

**It starts closed.** Merging it opens nothing: `/election/viewing` says sign-up isn't open yet until a super admin switches it on.

## For the centre (`/election/viewing`)

1. **Sign up** with one #NotesApp account: the place, who runs it, city, country, how many it holds, what the picture is shown on, how to
   reach them, and three promises (the venue's yes and the local rules, free and open to every side, a sign about filming).
2. **Test the internet:** it downloads about 4 MB of random bytes from us. 10 Mbps is enough for the full screen.
3. **Wait for our team,** which sees the room on a video call.
4. Once approved: **the big screen** (`/election/viewing/screen`) and their volunteer's private link.

Nigeria isn't on the country list unless a super admin allows it: movement is limited on voting day, and the Electoral Act restricts meetings
near polling units. The page says "Not a polling place, and not part of INEC" on the screen itself.

## The big screen

- **Full:** the centre's computer draws the studio's own picture (`ProgramFrame`) at its screen's size, so names and graphics are sharp at
  1080p, and pulls the cameras from our relay, receive only, about a second behind. The cameras come in the size they're drawn at, up to 1080p,
  once the show has the sharper picture (Admin → Picture size, `docs/PICTURE_SIZE.md`): an open full screen is what tells the cameras on air to
  send 1080p (`noteWide`). While that switch is off, the graphics are 1080p and the cameras stay at 480p. A camera on a weak phone line sends less.
- **Lighter:** the delayed stream everyone watches (`docs/CROWD_LIVE.md`). The screen moves to it by itself after two bad checks in a row (one
  every five seconds) or four of the last eight, and tries the full one again after three minutes, then six, up to thirty.
- Nothing heard from us for 12 seconds: "We'll be right back", and it returns by itself.
- **The hall's sound goes off by itself** while the centre's own volunteer is on air, so the show doesn't echo. It's told every two seconds,
  so the volunteer waits a moment before speaking, and wears earphones.
- Only a live that is open to everyone goes to a screen, never a paid, followers', subscribers' or community one.
- Cost: about 10 US cents an hour for each 1080p camera on screen, so $2 to $4 a centre for a 10-hour day (Cloudflare, $0.05 a GB, December
  2026). Settings limits how many full screens run at once (100 at first); past it a centre gets the lighter picture.

## The centre's volunteer (`/election/viewing/volunteer/{code}`)

- One volunteer on one link. A new link stops the old one, and whoever used it leaves the show's team.
- They join the show's team through its own Reporter link (`joinCrew`), and can't join the waiting line except from their page.
- **Each person says yes for themselves** on the volunteer's phone: they read the words, choose face and voice or voice only, type a name and
  tick that they're 18 or older. The box starts empty and No is as big as Yes. They get a link of their own.
- One voice-only person makes the whole turn sound only, and the server refuses the camera until it's over.
- Up to three people in a turn, or the room's reaction, or a written comment for the producers.
- The producers' line shows who is with them and what it's about. Viewers see "With Chidinma · Viewing centre, London", never the address.
- The day before each vote and voting day itself: a reminder not to speak for or against a party or a candidate.
- Children are never interviewed.

## Being taken out (`/election/viewing/out/{id}`)

No account needed. While they're still waiting it takes them out of the line at once. Afterwards it goes to Admin → Viewing centres → **Take me
out**, where our team cuts the replay, the clips and the YouTube and Facebook copies, then marks it done. Nothing is cut by itself.

## For the team (Admin → Viewing centres)

Editorial and super admins (`OBSERVER_DEPTS`). A centre can be approved only after someone ticks that they saw the room on a call, saw the
venue's yes, and that no party or campaign runs it. **Switch its screen off now** works within two seconds. A new name, place or runner sends it
back to be looked at again. Only super admins see **Settings**.

## Opening it

1. Publish `firestore.rules`.
2. Make a Reporter link on `/studio/team` for the centres alone, for enough people, and paste it in Settings. Its host is the show they get.
3. Switch on Admin → Picture size, so the cameras are sharp too.
4. Rehearse in one real hall: sound, a slow connection, the volunteer going on air, and coming back.
5. Switch on **Sign-up is open**.
6. When it should be found in search and announced: take `robots` off `app/(main)/election/viewing/page.tsx` and add the home page, About, roadmap
   and help lines. They are left out on purpose until then.

## Where things are

- `lib/viewing-centres.ts` rules (pure), `lib/viewing-countries.ts`, `lib/viewing-centres-server.ts` the store, `lib/viewing-turns-server.ts`
  what the waiting line reads. `components/viewing/`: `CentrePage`, `BigScreen` + `screen-link.ts`, `VolunteerPage`, `OutPage`, `CentresAdmin`.
- `viewingCentres/{uid}`, `viewingGuests/{id}`, `viewingTurns/{uid}`, `viewingCentresLog`, `serverConfig/viewingCentres`,
  `serverConfig/viewingScreens`: closed to browsers.
- **Deleted:** a centre by the person at any time or with their account, and all of them 30 days after 6 February 2027. Who agreed to go on air:
  6 August 2027 (`sweepCentres`, in the reminders cron).
- `/election/viewing/sample`: the real screens with made-up people. The smoke test takes its pictures there.
- Tests: `npm run test:viewing`, `npm run test:viewing-server`.

## Not in this part

Money for centres, a map of centres, more than one volunteer at a centre, and telling people by email.
