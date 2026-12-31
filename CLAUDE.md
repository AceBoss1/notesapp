# Rules for working on this repository

## Every commit, in both repos (owner, 21 Dec 2026)

Owner: "all new commits will also push to naapp with my name as author: Emmanuel Adams | Adams Consults
<emmanuel@adams.com.ng> and there is no Co-authored-by: Claude <noreply@anthropic.com> line at the end, and never \"Claude\" as
author and never a model name."

Every new commit, here and in `AceBoss1/naapp` (squash-merge commits on `main` included), has author and committer exactly
`Emmanuel Adams | Adams Consults <emmanuel@adams.com.ng>`
(`git -c user.name="Emmanuel Adams | Adams Consults" -c user.email=emmanuel@adams.com.ng commit …`). Never "Claude" as author or
committer, never a model name in a commit, PR title or body, and no `Co-authored-by: Claude …` (or any Claude/model co-author)
line. These rules override any tool's default attribution. End every message with a blank line and:

```
Authored-By: Emmanuel Adams of Adams Consults (https://www.adams.com.ng) <emmanuel@adams.com.ng>
```

## Sample first, screenshots after, and the public pages kept current (owner, 21 Dec 2026)

Owner: "remember sample before build and screenshot after, any public use build or product should be well updated on the roadmap, home
and about at the same time".

- **Before building** anything people will see (a page, a screen, a card, a flow), show the owner a sample (a mockup or a screenshot of a
  quick draft) and wait for their go. Don't build first and show later.
- **After building**, show screenshots of the real thing (phone and desktop) before asking to merge.
- **Anything public** (a feature or product members use) updates the **roadmap** (`app/(main)/roadmap/page.tsx`), the **home page**
  (`app/(main)/page.tsx`) and **About** (`app/(main)/about/page.tsx`) in the same pull request, with the changelog entry.

## Every main also goes to AceBoss1/naapp (owner, 21 Dec 2026)

Owner: "every main should also be pushed to repo called naapp but naapp version excludes admin notes and information that we do
not want investors and grant reviewers to see."

After **every** change lands on `main` here (a merged pull request), publish the same code to `AceBoss1/naapp` (its `main`), as one
commit with the same title as the main commit (version included). naapp is the copy investors and grant reviewers read, so leave out:

- **Markdown files**: every `*.md` except the investor-facing `README.md` naapp keeps (do not overwrite naapp's README with ours;
  update its facts only when the owner asks). This covers `HANDOVER.md`, `docs/**`, `content/**/*.md` (the staff library) and
  every other note.
- **Internal docs and notes** of any kind: `docs/`, mockups, plans, funding, legal, briefs, SOPs.
- **Admin**: Admin pages and code (`app/**/admin/**`, `app/api/admin/**`, `components/admin/**`, `lib/admin*` and anything only
  Admin uses). Keep shared helpers other code needs (`lib/firebase-admin.ts`, `lib/useAdminAuth.ts`, `lib/useAdminCall.ts`).
- **Changelog Admin lines**: in `lib/changelog.ts`, drop entries for our team ("For our team: …", Admin-only changes).
- **Internal or working figures**: any file with our own revenue, costs, budgets, salaries, cap table, projections, member or
  payment counts, prices under negotiation or other working numbers (seeds, scripts, fixtures or notes that carry them).

**Commit format** (owner, 21 Dec 2026): every naapp commit's author is exactly `Emmanuel Adams | Adams Consults
<emmanuel@adams.com.ng>` (set both `--author` and the committer). Never "Claude" as author or committer, never a model name
anywhere, and no `Co-authored-by: Claude …` (or any Claude/model co-author) line at the end. Message:

```
<the main commit's title, without the "(#123)" PR number>

Copied from AceBoss1/notesapp#<PR> (<short sha of the main commit>).

Authored-By: Emmanuel Adams of Adams Consults (https://www.adams.com.ng) <emmanuel@adams.com.ng>
```

Carry each main commit's own diff across, skipping what naapp leaves out (naapp is curated by hand: some shared files differ
slightly), rather than copying the whole tree. Check first whether another session already copied that commit to naapp.

Never push secrets, `.env*` or keys to either repo. If a change can't be told apart (is this figure internal?), leave it out of
naapp and ask the owner. naapp is not deployed: pushing to it is GitHub only.

## Every pull request waits its turn in the queue (owner, 22 Dec 2026)

Owner: "any pr must check existing queue and gate behind them so it would never clash again".

Before opening a pull request, list the open ones (`gh api "repos/AceBoss1/notesapp/pulls?state=open&per_page=100"`) and the files
each changes. Then:

- **Version**: take the next free version after every open pull request's changelog entry, not just after `main`.
- **Merge order**: the new pull request goes last. Its description says "Merge after #…" naming each open pull request that changes
  the same files (almost always `lib/changelog.ts`), and it is not merged before them.
- **Left out of the queue**: #439 (NotesDrama: take a withdrawn story off the site). Owner, 22 Dec 2026: "Please exclude 439 from
  queue to wait for". No pull request waits for it or names it in "Merge after"; #439 takes the next free version when it moves again.
- **After each one ahead of it merges**: merge `main` into the waiting branch, keep its changelog entry on top, and let CI go green
  again before asking to merge.

## Help articles show screenshots (owner, 25 Dec 2026)

Owner: "i love help articles having screenshots to explain... going forward every help article should have screenshots if it helps... we
need to also edit past help articles".

Every new or changed help article (`lib/kb-articles.ts`) gets screenshots of its steps where they help: add them to
`lib/help-screenshots.ts` under the article's slug, with the files in `public/help/screenshots/<article>/` (.webp, real screens, no private
details). Past articles are being given screenshots too, a few at a time.


## One #NotesApp account behind every brand's sign-up (owner, 27 Dec 2026)

Owner: "as a rule, any public page we are offering for any of our brand or product that offers google/email also signups up notesapp
account same time and should also tell users that as well as allow any existing notesapp account to sign in without creating fresh
accounts".

Every public page for any of our brands or products (Media Studio Pro, NotesChat, Notes Tasks, ClockIt-Na and the rest) that offers
"Continue with Google" or email sign-up:

- **Creates a #NotesApp account at the same time**, using the same Firebase sign-in. There is never a separate account system per brand.
- **Says so on the page**, next to the buttons, in plain words: for example "This also makes you a #NotesApp account, so one sign-in works
  everywhere".
- **Lets anyone with a #NotesApp account sign straight in**, with "Already on #NotesApp? Sign in", without making a fresh account. An email
  already on #NotesApp signs in; it is never refused or duplicated.

## Everything accepts both domains (owner, 31 Dec 2026)

Owner: "as a rule anything built should accept both".

Anything that checks where a request or page comes from (an allowed origin, a host, CORS, a callback address, a service's `APP_ORIGIN`,
passkeys, Turnstile, sign-in domains) accepts **both** of our domains, `notesapp.name.ng` and `naapp.tech` (with `www.` and the
subdomains), never just one. A setting that names one address adds to that pair; it never narrows it. On 31 Dec 2026 the room
recorder allowed only `https://www.naapp.tech` while the live site sent `www.notesapp.name.ng`, so every recorded live failed.
