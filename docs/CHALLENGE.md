# #1MillionNairaNotesAppChallenge (v0.275.0)

The rules as decided are in `docs/BUILD_LOG.md` ("Planned: #1MillionNairaNotesAppChallenge") and on `/challenge`. This is how they are built.
Owner's ask, 19 Dec 2026: "can we activate the million naira challenge? Build anything needed that is not built." And: "lives can start on
ClockIt-Na or cube or any place on notesapp that allows live to start... all count."

**It is built and switched off.** Nothing counts, nobody can enrol, and the banner, home hero and `/challenge` say "coming soon" until a
super admin presses **Open the challenge** in Admin → Growth → **#1MillionNaira Challenge** (`/admin/challenge`).

## How it works

- **Settings** (`serverConfig/challenge`, `lib/challenge.ts` `DEFAULT_CHALLENGE`): `open` (the switch), `autoGrant` (off), and every number
  from the decided rules: 100,000 views and 10,000 new followers to unlock, 2,000 counted viewers in one live, 5 minutes, 7-day account age,
  10 paid winners a Lagos calendar month, 30-day claim window, 7-day cash hold, ₦250,000 credit + ₦500,000 cash + ₦250,000 followers' pool
  (₦5,000 to ₦25,000 each), one free badge month, bot score 3 flagged / 5 held out, review above 25%, pause above 50%. Super admins edit them.
- **Enrolling** (`/profile/challenge`, `POST /api/challenge {action:"enrol"}`): adults only, verified email, a username, not suspended.
- **Views** (`allTimeViews`, counted and stored by `lib/view-totals-server.ts`, the same total members see on their profile): the daily owner rollup (`ownerViews`: journals, profile, store items, courses), Media posts, NotesCube videos and
  NotesDrama series, all-time.
- **New followers** (`recountEntry`): follows of the influencer since enrolling, each decided once in `challengeEntries/{uid}/followers`:
  the account was created after enrolling and came through the influencer's `/r/` link or followed within 24 hours of signing up; it is
  at least 7 days old with a verified email (waits while newer); not a teen, child, suspended or linked account; then the bot score. At the
  bar, every counted follower is checked as still following. The cron recounts enrolled influencers hourly; the dashboard has Count again.
- **Lives** (every live is a room in `lib/rooms-server.ts`, so a live started from the profile, ClockIt-Na, NotesCube, Notes Live or a
  community counts the same): a relay listener's beat adds watch time to their `people/` doc (`watchMs`, no extra write); leaving keeps it in
  `communityRooms/{id}/watchTime/{uid}`; rooms on the live-rooms worker already keep `listenTime`. The host's beat decides once whether the
  live is a challenge live (`challenge` on the room) and then counts it every 5 minutes: the raw number watching 5+ minutes until it reaches
  the bar, then every viewer is checked. The room shows "🏆 1,240 / 2,000 counted". At the end, `endRoom` keeps the watch time and the last
  minutes' comments (`keepAtEnd`) before `people/` and `chat/` are deleted, and the cron does the final count with the pick list.
- **Counted viewer:** signed in (guests never count), at least 7 days old when the live started, not the host, a teen, a child, suspended or
  linked (same payout bank account), and a bot score under 5. Points: throwaway email 5, unverified email 5, empty profile 2, a burst of 20+
  sign-ups from the influencer's link within 10 minutes 3, watch time identical to 50+ accounts 3, the same comment 3+ times 2.
- **The win** (`recordWin`): the first live to reach the bar; the first `monthlySlots` of the month by the time they reached it are paid, one
  win per influencer ever. Later ones that month are recorded as **waitlisted** (not paid; the influencer can still win another month).
  Over 25% flagged or held out → **review** (prizes wait); over 50% held out → the influencer is **paused** too.
- **Prizes** (`challengePrizes`): the influencer's credit (₦250,000 NotesApp Credit + a gold ✔ month) and cash (₦500,000), and each picked
  follower's Bonus Credits (+ a maroon ✔ month). Each waits for the identity check (Dojah NIN + face match: a passed gold identity
  application counts, otherwise **Check my identity** on the dashboard opens the Dojah widget with no deposit, and the webhook records it on
  `challengeIdentity/{uid}`). Then:
  - credit and follower prizes: **Finance grants** each one in the admin page (or they grant themselves once `autoGrant` is switched on);
  - cash: **never automatic.** After the identity check and the 7-day hold, Finance presses **Approve cash**, which writes a held ledger
    entry (`ledger/challenge_<prize>`, kind `challenge`, `needsApproval`); Finance then releases it in Admin → Payments like any payout.
  - a prize not claimed within 30 days expires; an admin can cancel any unpaid prize.
- **Picks** (`savePicks`): from followers who watched 5+ minutes and scored 0 to 2, ranked by shares, then likes, then comments in the last
  5 minutes of the live; ₦5,000 to ₦25,000 each, up to ₦250,000; once, within 30 days.
- **Dashboard:** numbers only (bars, pending, a "not counted" number, this month's places, wins, prizes and days left), never who wasn't
  counted or why. **Admin:** every flagged, held-out and ineligible viewer with the reasons, Clear / Send to review / Cancel win, Announce
  on `/challenge`, Pause / Disqualify / Restore an influencer with the reason, Recount, Grant, Approve cash, Cancel prize, and a log.

Collections are all server-only (no client rule): `challengeEntries` (+`followers`), `challengeMonths`, `challengeWins` (+`viewers`),
`challengePrizes`, `challengeIdentity`, `challengeLog`, and in rooms `watchTime/` and `challenge/`. No new Firestore indexes.

## Total views (v0.302.0)

Adams, 24 Dec 2026: "there should be total view counters on each platform and overall view counts on all platform shown at notesapp main
profile". `lib/view-totals.ts` (what each part is) and `lib/view-totals-server.ts` (the counting). `viewTotals/{uid}` (server only) keeps
`{ parts, total, at, reads }`: the profile's `/api/profile/platforms` call, the ClockIt-Na profile, the NotesCube channel and the NotesDrama
profile read that one document, and the challenge's recount writes it, so all of them and the dashboard show one number. A visit counts
again when it's over 15 minutes old (5 Firestore sums, one read per 1,000 documents each), or over 3 hours when the count read more than
100 documents because the indexes aren't deployed. The first visit fills it; there's no backfill. Hidden with everything else someone
can't see (`mediaPageVisible`), and never shown at 0. People watching a live aren't views and aren't in it.
**Deploy:** `firebase deploy --only firestore` (five indexes, and a deny-all rule for `viewTotals`). It works before the deploy.
Tests: `npm run test:challenge` and `npm run test:challenge-server` run `tests/view-totals/`.

## Not checked yet (the platform doesn't collect them)

A device id per account (the "same device as more than 3 accounts" rule and one counted viewer per device), the sign-up network range
("more than 5 accounts from one /24 in 24 hours"), a shared phone, recovery email or card with the influencer, and more than 5 likes,
shares or comments within 10 seconds (likes and shares are kept once per person). Views include an owner viewing their own journals
(the owner rollup doesn't leave them out). Each needs its own build before it can count.

## Decisions for the owner

1. Live video is already open to every adult member (v0.255.0), so passing the bars now means "your lives start to count" rather than
   "the LIVE button turns on" (the page says so).
2. A live that reaches the bar after the month's 10 places are taken is recorded but not paid, and doesn't use the influencer's one win.
3. ~~Bonus Credits on calls~~ Decided (owner, 20 Dec 2026): Bonus Credits may pay for games (Notes Life's game money, all NotesApp's) and for
   any paid call whose whole price goes to NotesApp. Pay-per-minute calls pay the creator, so they stay credit only; no NotesApp-only paid
   call exists yet. `/challenge` now says boosts, badges, advert banners and games.
4. Bonus Credits expire after 90 days, like other Bonus Credits.
5. ~~VAT~~ Decided (owner, 20 Dec 2026): "Winner's get paid minus vat 7.5%". The cash goes to the ledger as ₦462,500 (`vatKobo` ₦37,500
   kept back; `vatPct` in the settings). Credits and Bonus Credits are not reduced. Other tax treatment still with the accountant.
6. Whether credits and badges should grant themselves after the identity check (`autoGrant`, off for now).

## Going live

1. Merge, deploy. No rules or index changes to deploy.
2. Dojah: `NEXT_PUBLIC_DOJAH_WIDGET_PERSONAL` and `DOJAH_WEBHOOK_SECRET` must be set (they are for the gold badge).
3. Admin → Growth → #1MillionNaira Challenge → **Open the challenge** (super admin). The banner, hero and `/challenge` change within 5 minutes.
4. Update the roadmap's "coming soon" line and announce it.

Tests: `npm run test:challenge` (the rules), `npm run test:challenge-server` (end to end on the emulator).

## Playbook check (22 Dec 2026)

Adams shared the "₦1,000,000 Challenge" launch playbook (22 Dec 2026, written without knowing the challenge's shape). Against what's built:

- **Payment and payout blockers (NA-SEC-01, 04, 05, 07, 08):** covered for the challenge. Prizes never touch a payment webhook or a
  client-supplied reference: credits and badges are written by our own server in one transaction with a fixed wallet line id (granted
  once), and the cash is a held `challenge` ledger entry with `needsApproval`, which the payout run never sends (`kind` "challenge" is not
  in its due list; `AUTO_PAYOUTS` is opt-in with a per-run cap since v0.262.2). Enrol and picks are rate-limited through the shared store.
- **Moderation (fail closed), built in v0.299.2:** lives never pass through the content checker, so the challenge didn't depend on it
  failing open. Now a winning live is checked as it wins and again at the final count (`winHoldReasons`): its title and poster through
  the checker in a mode that acts on nothing (`checkOnly`), an end by Trust & safety, the host stopped from going live, open reports on the
  host. Anything found, a check that couldn't run, or checks switched off sends the win to review; its prizes wait for a person.
- **Good standing at payout, built in v0.299.2:** every grant and cash approval checks again (`standingReasons`): not suspended, posting
  not paused or closed, no content strike still counting, no open report, not stopped from going live, not paused or disqualified in the
  challenge. The prize waits (within its claim window); the admin page shows why, the member sees that it waits.
- **Verification hold:** built (identity check, 7-day cash hold, Finance approves and releases).
- **Daily caps:** not needed as written: the bars count people once (a follower once, a viewer once per live), not actions.
- **Decided 23 Dec 2026 (Adams: "Add all four"), built in v0.301.0:** a 14-day dispute window to the address on the Contact page;
  staff, contractors and their households can't win (accounts with the `admin` or `staff` role can't enrol, aren't counted as viewers or
  followers, and fail the good-standing check; contractors and households aren't marked on accounts, so a person checks before paying);
  confirmed wins are still granted and paid if the challenge is paused or ended; and the device and network signals below.
- **Still open:** the accountant's answer on prize tax beyond 7.5% VAT.

### Spotting linked accounts (built in v0.301.0, `lib/account-signals.ts`, `lib/account-signals-server.ts`)

Once a day per browser, the growth "seen" report (`components/GrowthBeat.tsx` → `/api/growth`) sends the browser's device id; the server
keeps it only as an HMAC (key derived from `ACCOUNT_DATA_KEY`, else `EMAIL_LINK_SECRET`, else `CRON_SECRET`; with none set nothing is
kept). For an account made in the last 24 hours it also keeps the sign-up network range, scrambled with the day in the key. The challenge
reads them in `deviceSignals` (lib/challenge-server.ts). Accounts deleted take their records with them (`eraseSeen`).
**Deploy:** `firebase deploy --only firestore` (rules for `accountDevices`, `deviceAccounts`, `signupNetworks`; TTL on the last two's
`expireAt`), then the app. The Privacy Policy paragraph is in place; `LEGAL_VERSION` is unchanged (the owner bumps it when they publish).

The proposal as approved:

1. **Device:** the browser already keeps a random device id (`lib/device.ts`, used for view-only purchases). Send it, hashed with a server
   secret, on sign-up and sign-in into `accountDevices/{uid}` (server-only), at most 10 per account, each dropped 90 days after it was last
   seen. Use: "same device as more than 3 accounts" (+3 points) and "same device as the influencer" (linked, not counted), as decided.
2. **Sign-up network:** at sign-up keep the network range (the IPv4 /24 or IPv6 /48), hashed with a secret that changes every day, with
   the sign-up time, for 30 days. Use: "more than 5 accounts from one range within 24 hours" (+2 points). No full address is kept.
3. **Privacy:** both are personal data under the NDPA 2023. The privacy notice needs a paragraph (fraud prevention, legitimate interest,
   what is kept and for how long), no member ever sees another member's devices or networks, and the dashboard still shows numbers only.
   Neither changes what anyone sees until the challenge uses it.

### Gifts toward the win (built in v0.326.0, off by default)

Adams, 27 Dec 2026: "Toward the ₦1m too", then "Build it that way" (₦500 a viewer, at most 500 of the 2,000, no self-gifting).
With `giftsCount` on (Admin → Growth → Challenge, super admins), `countLive` also reads the gifts sent during the live
(`gifts` where `liveId` is the room) and, with `giftCandidates`, takes everyone who gifted the host at least `giftViewerKobo` (₦500)
and didn't already count by watching, biggest givers first. Each goes through the same account checks as a viewer (host, staff,
linked by bank or device, new account, teen, suspended, bot score); at most `giftViewersMax` (500) count in one live, the rest are kept
as `gift_cap`. Viewer rows carry `via: "gift"`; the room gets `challengeByGift`. /challenge shows the gifts rule only while it is on.
Nothing to deploy beyond the app (a single-field query). A lawyer's view on FCCPC registration is advised before switching it on.
