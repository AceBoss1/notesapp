# 🙋 The election observers' portal

Owner, 30 Dec 2026: "many election observer have it already.. we just have to open a petal for them to enroll, pick the ones with qualified
equipment, get trained with how to use them to give us the best... tag their devices already and have a proposed itinerary if they're on a
moving track". Samples approved the same day ("Build it").

**It starts closed.** Merging it opens nothing: `/election/observers` says "Enrolment isn't open yet" until a super admin switches it on.

## For the observer (`/election/observers`)

Eight steps on one page. The next one opens as each is done.

1. **Enrol.** Their observer group from INEC's list, its contact person, state and local government, which vote, languages, one place or on
   the move, nights, and whether the group agreed that they speak on air. One #NotesApp account, and the page says so.
2. **Test your phone.** The back camera, the microphone and the upload speed. Nothing it films or hears is sent; the speed test sends
   750 KB of random bytes that the server counts and drops. Live video needs a 480-line picture, sound and 1.5 Mbps.
3. **Wait to be chosen.**
4. **Identity check** by Dojah: the election reporter's badge's own check and record (`lib/election-badge-server.ts`), started here before
   they join. We get passed or not passed.
5. **Training:** five short lessons and ten questions, 8 to pass. The answers are on the server only.
6. **Practice call:** they choose a time the team put up. A producer calls on NotesChat and looks at the INEC tag. No picture or number is kept.
7. **Devices and stops:** each phone gets a tag (LA-014-A), and people on the move give their planned stops. Nobody is tracked. An emergency
   contact is optional.
8. **Join the team** through the show's own volunteer link (`joinCrew`, `lib/studio-crew-server.ts`), with the place, tags and stops filled
   in. The place is the local government, never the polling unit.

## For the team (Admin → Observers)

Editorial and super admins (`OBSERVER_DEPTS`). Nobody can be chosen until their group is on INEC's list, someone wrote down the group's own
yes, and the phone is tested. Without the group's yes to speaking, the access is Updates only. **Ask** sends the person a notification.
**Where you have people** shows each state against how many the team wants, and the next stop of everyone on the move.

Only super admins see **Settings**: the switch, the closing time (8 January, 11:59 PM), identity checks (off at first, because Dojah charges for each),
the team's two links, practice call times, how many people each state needs, and groups INEC adds later.

## Opening it

1. A lawyer's answer on whether an accredited observer may report for #NotesApp, and the partner groups' written yes. INEC's guide (a 2014
   copy) tells field observers not to comment to the media before their group does.
2. Publish `firestore.rules`.
3. Put the show's host on Admin → Election coverage and switch it on, or nobody's badge shows.
4. Make the Reporter and Updates only links on `/studio/team` (their "how many people" must cover everyone chosen) and paste them in Settings.
5. Add practice call times, check Dojah's balance, then switch on identity checks.
6. Switch on **Enrolment is open**.
7. When it should be found in search and announced: take `robots` off `app/(main)/election/observers/page.tsx` and add the home page, About,
   roadmap and help lines. They are left out on purpose until then.

## Where things are

- `lib/election-observers.ts` rules (pure), `lib/election-observers-server.ts` the store, `lib/election-training.ts` lessons and questions,
  `lib/inec-observer-groups.ts` INEC's list (311 rows, December 2026).
- `electionObservers/{uid}`, `electionObserversLog`, `serverConfig/electionObservers`, `serverConfig/electionObserverTags`: closed to browsers.
- **Deleted:** by the person at any time, with their account, and everyone's 30 days after 6 February 2027 (`sweepObservers`, in the
  reminders cron). A place in the show's team and the badge's pass or fail follow their own rules.
- Never asked for: a NIN or other ID number, a voter's card, a picture or number of the INEC tag, which party someone supports, a home address, a live location.
- `/election/observers/sample`: the real screens with made-up people. The smoke test takes its pictures there.
- Tests: `npm run test:observers`, `npm run test:observers-server`.

## Not in this part

A lead for each state, late check-in warnings, training videos, and telling people by email.
