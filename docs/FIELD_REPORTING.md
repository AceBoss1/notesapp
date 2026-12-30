# 🎙️ Live Field Reporting

Adams, 30 Dec 2026: "portal extra with training videos and training courses ... by Emmanuel Adams, free certificate and also they get free
election badge and 3 month free gold badge verified by Dojah ... that is the only promise, okay add 3 months pro account as well. And 10,000
naira bonus credits". Then: "they are badges and in platform usage credits for appreciating the ones who actually participated... passed through
course without participation earns only certificate"; "only for people who are selected"; "Selected people get the course certificate free,
others pay for only notesapp certificate fee, because it remains free from me". Samples approved the same day ("Build it").

**Merging gives nobody anything.** The course arrives as a draft, and the pack is switched off.

## The course

"Live Field Reporting: Elections and Public Events" (`/academy/live-field-reporting`): 12 lessons in four modules and a quiz of 15 questions, 12 to
pass. The words are in `lib/course-seeds-reporting.ts`, with where they were checked. It's an ordinary seeded course (`docs/COURSES.md`), so
Emmanuel edits it like any other, and seeding it again rewrites the lessons but keeps his recordings.

- It says that a volunteer isn't an INEC official, that only INEC announces results, and that the certificate isn't accreditation.
- **It never mentions a reward.** `tests/field-reporting` fails if it does.
- Left out until a lawyer has answered: filming discreetly, and showing any polling unit's figures.

**Six short videos** (`lib/course-media.ts` `CLIPS`): 36 to 43 seconds, words on the screen, no sound, under 600 KB each, and nothing is downloaded until
someone taps play. The same words are listed under each video. To change one, edit `CLIPS` and run `python3 scripts/course-clips.py`.

**Eight places for Emmanuel's own recordings** (`SHOTS`): what to film, where, for how long and what to say. He films on his phone, puts it on
YouTube as unlisted, and pastes the link in Admin → Live Field Reporting. Only tutors see the empty box in a lesson. We never make a video that looks
or sounds like him.

## The certificate

`quote` in `lib/certificates-server.ts`, for this course only (`seedKey: "event-reporting"`, which only our seeding writes):

- **Selected on the observers' portal** (`electionObservers/{uid}.status` is `chosen`): free.
- **Everyone else:** #NotesApp's own certificate fee, with no teacher's margin whatever Your academy says. The usual late fee after a week applies.
- The observers' records are deleted 30 days after the last vote, so finishing the course while selected leaves `volunteer: true` on the enrolment and
  the certificate stays free.
- **Paid first, selected later:** the fee goes back once as NotesApp Credit, with a message, and the certificate stays valid (`returnFee`). It runs when
  they open the course's page and once a day.

## The Volunteer Appreciation Pack

The name is in one place: `PACK_NAME` in `lib/field-reporting.ts`. It's for someone who was **selected, passed the course, took part and has a passed
Dojah check**. Passing the course alone earns only the certificate.

| In it | How it works |
|---|---|
| The 2027 Volunteer Election Reporter badge | Already theirs while they report (`lib/election-badge.ts`), and theirs to show on their profile from 7 February |
| Gold ✓ for 3 months | `goldUntil`, ends by itself |
| Pro for 3 months | Rides on the trial fields like a promo plan (`trialSource: "promo:volunteers"`), ends by itself with the usual reminder |
| ₦10,000 in Bonus Credits | One lot for 90 days. Boosts, adverts, games and drama episodes. Never gifts, calls or cash |

- **Nobody sees it while it's off**, and only selected people see it when it's on. "Open my pack" starts everything at once, one time.
- **Already paying** for Pro (or more) or gold: those months wait and start by themselves when that ends, for up to a year. Free months they already
  have are added to. Pro or gold with no end date: nothing to add.
- **One for each person and phone number.** The phone's fingerprint is deleted after 8 March 2027.
- **Took part** means they went on air with the badge or a producer showed their update. Someone hidden for safety isn't recorded that way, so a super
  admin can mark them by name in Admin → Live Field Reporting → People. It's logged.
- Not for organisations, suspended accounts, teens or kids. A free Standard account switches to Free Basic first.
- Switching it off stops new packs. People who opened one keep it.

**The cost if all 372 open one:** up to ₦1,116,000 of real money (Dojah's checks at ₦900 each, ₦334,800; Pro's extra AI use, ₦781,200), and about
₦11.9 million at our normal prices. Pro's live video isn't counted: it depends on how long people stream.

## The rule to ask a lawyer about

INEC's guidelines for observers (a 2014 copy, the newest we found) say that they must not accept gifts or favours that might influence their work.
So the pack opens on 7 February, the day after the last vote, and Admin warns in red if an earlier day is chosen. **Ask the lawyer before announcing
it or switching it on**, since telling observers about it before the vote may raise the same question as giving it.

## Opening it

1. Admin → Academy → Seed courses → **Live Field Reporting** → Seed this course. Read it, then publish it. For the portal, paste its address in Admin →
   Observers → Settings → Training.
2. Add the recordings as they're ready. The course works without them.
3. Once it's published, add it to the home page, About and the help article on Notes Academy, and take "Next:" off the roadmap.
4. Publish `firestore.rules` (three new server-only collections).
5. After the lawyer's answer: add a line about the pack to the privacy page (what someone opened, and the phone number's fingerprint until 8 March), check
   the limits in Admin → Live Field Reporting, and switch it on.

## Tests

`npm run test:field-reporting` (the words, the videos, the rules and the screens) and `npm run test:field-reporting-server` (against the Firestore emulator).
