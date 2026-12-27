# The Valentine creator challenge: "Love did what?"

Adams, 27 Dec 2026: a promotion that gives creators useful things and grows a real user base; stories about what love made you do, "good or
bad"; a closing show with a musician and fan battles; "Build it". The plan, the samples he approved and the lawyer's questions are in his
document "Valentine creator challenge: the plan".

<<<<<<< HEAD
## Before anything is switched on
Everything is off. `shown` off: every /valentine page answers "not found", and the home page, About, the roadmap and the sitemap say nothing.
1. A lawyer checks the draft rules (`lib/valentine-rules.ts`) and says how the promotion is registered. Showing the pages announces the
   prizes, so registration comes first.
2. Three judges are named (Admin → Growth → Valentine challenge → Dates, numbers and judges). Judges can't enter.
3. Call each number in `components/valentine/Help.tsx`. They were read on 27 Dec 2026 from the Lagos agency's own page and findahelpline.com.
4. A super admin presses **Show the pages**, then **Open entries**. **Mention the ₦1m challenge** is a third switch: use it once that one is open.
=======
## What's on now
`shown` is on (Adams, 27 Dec 2026: "the valentine challenge page should be visible only not available for anyone to start yet"): /valentine
says what's coming, and one line on the home page, About and the roadmap links to it. Nobody can enter: the page has no way in and
`enter` refuses it. It names no prizes, dates, points or rules, and GET /api/valentine doesn't send them; every other /valentine page answers
"not found". Off (Admin → Growth → Valentine challenge → **Hide the page**), nothing on the site mentions it.

## Before the prizes, dates and rules are shown
1. A lawyer checks the draft rules (`lib/valentine-rules.ts`) and says how the promotion is registered. Showing the details announces the
   prizes, so registration comes first.
2. Three judges are named (Admin → Growth → Valentine challenge → Dates, numbers and judges). Judges can't enter.
3. Call each number in `components/valentine/Help.tsx`. They were read on 27 Dec 2026 from the Lagos agency's own page and findahelpline.com.
4. A super admin presses **Show the prizes, dates and rules**, then **Open entries**. **Mention the ₦1m challenge** is a third switch: use it once that one is open.
>>>>>>> push/valentine-visible

## How it works
- **Enter** (`/valentine/enter`): a ClockIt or NotesCube video or a live, by its creator, that everyone can see, with one of the three tags, from
  after opening. Three promises, never ticked for anyone. Up to three stories. Adults only; no staff, no judges.
- **Points** (`lib/valentine.ts`): each real person once per creator. Watched 1, liked 1, commented 2, a new member who stayed 25.
- **A new member** came through the creator's link (`/r/name`, or `?by=name`, which share links on ClockIt-Na, NotesCube, Media and lives now
  carry: `creatorLink`), confirmed their email, has a username and a name or photo, came back on two later days (`growthMembers.seenDays`,
  Lagos days) and did something. Until then they show as waiting.
- **Who doesn't count:** the creator, under-18s, staff, suspended and linked accounts, and likely fakes: the ₦1m challenge's own checks.
- **What's kept:** ClockIts keep their viewers already. NotesCube views and lives don't, so entered ones write `valentineEntries/{id}/kept`,
  deleted two weeks after the winners' day.
- **Counting:** the reminders cron, each creator every three hours; the first count after the closing count is final.
- **"This story is about me":** a link under every entered story; anyone can send it, signed in or not. The team hides, keeps or takes down.
- **The show** (`/valentine/show`): name the leading four, go live, bring two on stage and choose "I'm presenting" in the battle set-up
  (`pickSides` in lib/live-wars.ts). Battles never add challenge points. The champion gets `users/{uid}.fansChampion`.
- **Winners:** proposed by the count, named by a super admin once every check is clear, then announced. Finance gives credit (Bonus Credits)
  and the plan (it rides on the trial fields and ends by itself); the team marks the kit and the Hail-Na message.
- **At most** ₦490,000 of Bonus Credits: 3 × ₦50,000, 2 × ₦20,000 and 30 × ₦10,000.

## Tests
`npm run test:valentine` and `npm run test:valentine-server` (the Firestore emulator).
