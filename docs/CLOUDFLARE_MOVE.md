# Moving #NotesApp from Vercel to Cloudflare, step by step

The owner, 17 Dec 2026: "move the whole site to Cloudflare… gradually start moving things little by little", after the Cloudflare for
Startups credits arrived (US$100,000, Tier 2, 12 months) and Vercel's bill and the site's speed both got worse.

## What the credits pay for (cloudflare.com/startups, read 17 Dec 2026)

- **Covered:** Workers, Durable Objects, Workflows, KV, D1, Queues, Vectorize, Pages, Images, Stream, Cache Reserve, Argo, and R2 up
  to US$5,000 (the Tier 2 cap).
- **Not covered:** Workers AI (for startups joining from 1 December), AI Gateway ("temporarily"), domain registration. Realtime
  (TURN and the audio-room relay), Containers and Email Service aren't on the list.

## Will it be faster?

Partly. Cloudflare has data centres in Lagos and Abuja; Vercel's nearest is Cape Town. So everything that can be served without
asking the database (pictures, scripts, fonts, cached public pages) gets closer to readers. A page that reads Firestore is only as
quick as the trip between where the code runs and where Firestore lives, and moving the code to Cloudflare doesn't move Firestore.
Two things set that trip today: Vercel → Settings → Functions → **Function Region**, and the Firestore database's location (Firebase
console → Firestore → the database's details). They should be the same part of the world; if Vercel runs in Washington (iad1, its
default) and Firestore is in Europe, every page crosses the Atlantic several times.

## Why it can't be one jump

1. **Next.js 14.** Cloudflare's adapter for Next.js (OpenNext) supports Next.js 15 and 16 only. The site is on 14.2.
2. **firebase-admin.** 680 files on the server use it, and it doesn't run on Cloudflare Workers. The server needs a Firestore layer
   that does (Firestore's REST API, or the client SDK with a service-account token) before the app itself can move.
3. **Picture work in functions.** The NotesApp mark and resizing use Next's own codecs (squoosh) inside Vercel functions.

So the plan moves the pieces that don't need any of that first, and ends with the app itself.

## The stages

| # | What moves | What readers notice | What it takes off Vercel | Risk |
|---|---|---|---|---|
| 0 | Function region next to Firestore (owner, Vercel settings) | Every signed-in page quicker if they're far apart | Nothing (speed only) | None; can be changed back |
| 1 | **Pictures**: smaller WebP/AVIF copies from Cloudflare's Lagos data centres (`workers/media-images`, this PR) | Pictures load faster, less data on phones | Nothing directly (pictures already skip Vercel) | Low; undo by removing one route |
| 2 | **Scheduled jobs** (cron-job.org and Vercel crons → Workers Cron Triggers, `workers/cron`) and a **bot check** (Turnstile) on comments and job, careers, Ventures and Partner Network applications (built; both off until the owner steps below) | Fewer bot comments and applications | The cron-job.org and Vercel Cron dependency; fewer function runs from bots | Low; each undone in the dashboard |
| 3 | The NotesApp mark and picture resizing on upload → a Worker with Cloudflare Images | Uploads finish sooner | The heaviest function time (squoosh) | Medium |
| 4 | Next.js 14 → 15, still on Vercel | Nothing (same site) | Nothing | Medium; tested on staging |
| 5 | A Workers-friendly Firestore layer in place of firebase-admin, route by route, still on Vercel | Nothing | Nothing | High; done in small pieces with tests |
| 6 | The app on Workers at a test address next to Vercel, then the domains switched over | Public pages cached in Lagos | The whole Vercel bill | High; Vercel stays ready to switch back |

Which of stages 2 and 3 comes first should follow Vercel → Usage: whichever line is largest (function duration, image
optimisation, data transfer, ISR writes) is the one to take off first.

## Stage 1 owner steps

`workers/media-images/README.md`: enable Images → Transformations on `notesapp.name.ng`, give the GitHub Actions Cloudflare token
**Workers Routes: Edit** on that zone, then run Actions → **Deploy media images**.

**Then take next/image off Vercel's bill** (owner, 21 Dec 2026: "my vercel bill is becoming outrageous"). Pages that show members'
pictures with next/image (avatars, featured images, comment pictures) used Vercel's image optimisation, which Vercel bills per picture.
With `NEXT_PUBLIC_MEDIA_IMAGES` on, a media-bucket picture there goes to the media-images worker instead (`mediaLoader` for client
components, `mediaImage()` for server components, both in `lib/media-image.ts`; the rule is `mediaLoaderFrom` in
`lib/media-sizes.ts`). Our own `/images` files and other sites' pictures still go through Vercel as before (few, and cached).

1. Check the worker first: open any picture address from the site with `?w=256` on the end; the response has a `cf-resized` header.
2. Vercel → Settings → Environment Variables (Production): `NEXT_PUBLIC_MEDIA_IMAGES` = `on`, then **Redeploy**.
3. Check: on a journal page, the featured picture's address is `media.notesapp.name.ng/…?w=…`, not `/_next/image?…`. Vercel → Usage →
   Image Optimization should flatten over the next days.

Undo: remove the variable and redeploy (or Vercel → Deployments → the previous one → **Instant Rollback**).

## Vercel's build bill (22 Dec 2026)

Vercel → Usage for December (to the 22nd): **US$38.06**, of which **Build CPU Minutes US$28.78** (137 hours), functions US$4.15,
ISR US$2.96, observability US$1.25, image optimisation US$0.34. GitHub's record shows **219 Vercel builds** this month: 103
production and 116 previews of fix/feat branches (`vercel.json` only switched off `claude/*` and `push/*`). So the bill is the builds,
not the site's traffic.

- **Done in code:** `vercel.json` → `ignoreCommand` runs `scripts/vercel-ignore-build.sh`: no preview builds (CI already builds and
  smoke-tests every pull request; `VERCEL_BUILD_PREVIEWS=1` in Vercel turns them back on), and no production build for a main commit
  that only changes notes, docs, tests, workers or CI.
- **Owner, Vercel → Settings → Build and Deployment → Build Machine:** choose **Standard** if it says Enhanced or Turbo (those bill
  far more CPU minutes for the same build). Also check **On-Demand Concurrent Builds** is off.
- **Hobby (free) isn't an option for #NotesApp:** Vercel's Hobby plan is for personal, non-commercial projects only, and the site
  takes payments. The floor on Vercel is Pro (US$20 a month, which includes US$20 of usage). With the builds cut, usage should fall
  inside that, so the bill should go back to about US$20. Leaving Vercel completely is stage 6.
- **Built (v0.293.2): build on GitHub, deploy the finished build.** Vercel → Usage, the cycle to date (owner, 22 Dec 2026): Build CPU
  Minutes **US$28.53 of US$52.65**, so builds are still most of the bill. GitHub Actions minutes are free on a public repository, so
  **Deploy to Vercel** (`.github/workflows/deploy-vercel.yml`) builds main on GitHub and sends Vercel only the result, as in Vercel's
  guide "How can I use GitHub Actions with Vercel": `vercel pull --environment=production` (the production settings and project
  settings), `vercel build --prod`, `vercel deploy --prebuilt --prod`. Vercel doesn't build a prebuilt deployment, so it bills no build
  minutes for it.
  - **When it deploys:** every push to main, unless the push changes only notes, docs, tests, workers or CI. That list is
    `scripts/site-unchanged.sh`, which Vercel's ignore step also uses, so the two can't drift. A newer push cancels a run still going;
    the next run then deploys whatever happens (it deploys whenever the run before it didn't finish green), so a change is never left
    out. Run by hand (Actions → Deploy to Vercel → Run workflow, on main), it always deploys.
  - **Until the secrets are added** it says so and stops, green, and Vercel keeps building main itself as now. Merging changes nothing.
  - **The ignore step and prebuilt deployments:** Vercel's guide says the Ignored Build Step "applies to Git builds on Vercel", and
    `--prebuilt` uploads an output that Vercel doesn't build, so `scripts/vercel-ignore-build.sh` never runs for GitHub's deploys and
    can't skip them. It still runs for the git-triggered builds Vercel starts on each push, which is what the switch below stops.
  - **The switch:** with `VERCEL_BUILDS_ON_GITHUB=1` in Vercel (Production), the ignore step skips every git-triggered production
    build. This doesn't use `vercel.json`'s `"main": false`, which would stop Vercel's deploys before GitHub's are working. A skipped
    build may still use a few seconds of build time (Vercel runs the ignore step once the build starts); once GitHub's deploys have
    run well for a while, `"main": false` under `git.deploymentEnabled` in `vercel.json` stops those too.
  - **Settings stored as Secret in Vercel:** Vercel never hands back a variable stored as **Secret** (its docs: Secret values are
    write-only after saving), so `vercel pull` can bring one back empty. Vercel's docs don't say whether a prebuilt deployment still
    gets the real values at run time. So the step **Check every setting came back** stops the run before building if any production
    setting came back empty, and names the keys (never the values). Nothing is deployed and the live site stays as it was. If it
    stops: either store those keys as **Config** in Vercel (readable by team members; fine for ids and addresses, a judgement call
    for keys such as `FIREBASE_SERVICE_ACCOUNT_KEY` or payment secrets), or leave Vercel building main itself and disable this
    workflow. Don't set `VERCEL_BUILDS_ON_GITHUB` until a run has gone green and the site checked out.
  - **The Firebase admin key (22 Dec 2026):** the first real run got all 97 settings back with a value, but
    `FIREBASE_SERVICE_ACCOUNT_KEY` came back as a stand-in, not the key, so every page that reads Firestore while building failed
    (`isn't valid JSON`). Vercel's own builds still had the real key. The fix keeps the key stored as Secret in Vercel: save the
    same key once more as the **`production` environment secret** `FIREBASE_SERVICE_ACCOUNT_KEY` on GitHub, and the step **Firebase
    key for the build** writes it over the stand-in for that run only (never printed; `.vercel/` is deleted at the end). If that
    GitHub secret is missing or isn't the real key, **Check every setting came back** stops the run before building.
  - **Secrets on a public repository:** `vercel pull` brings every readable production setting onto GitHub's runner, into
    `.vercel/`. Nothing prints them, nothing is uploaded as an artifact, and `.vercel/` is deleted at the end of every run. The job
    runs only for pushes to this repository's main and by hand on main: never for pull requests or forks (GitHub gives forks and
    pull requests from forks no secrets anyway). Logs are public, so never add a step that prints the environment or `.vercel/`.
  - **Who can reach the Vercel token:** only people with write access to the repository can push to main or run the workflow, and
    anyone with write access could also add a workflow of their own. So the three secrets go in the **`production` environment**,
    not the repository: with **Deployment branches** set to **main** only, a job can read them only when it runs on main in that
    environment, which a workflow on any other branch can't do. Adding **Required reviewers** to the environment makes every
    deploy wait for a click, which is safer but means each change waits for you; leave it off unless more people get write access.
    The narrowest token Vercel offers is one scoped to the team that owns the project (it can deploy and change any project in that
    team), with the shortest expiry you're happy to renew: 90 days is a sensible middle. If it ever leaks, delete it in Vercel →
    Account Settings → Tokens and make a new one; the CLI is pinned so an update can't change what runs with it.

  **Owner steps, in order:**

  1. Vercel → **Account Settings** → **Tokens** → **Create**: scope it to the team that owns the #NotesApp project; expiry 90 days
     (put a reminder to renew it). Where Vercel offers it, scope it to just the #NotesApp project instead, which is narrower.
     Copy it straight into step 3, nowhere else.
  2. The ids: Vercel → the project → **Settings** → **General** → **Project ID**, and the team's **Settings** → **General** → **Team
     ID**. (Or run `npx vercel link` in the project folder on your computer and read `projectId` and `orgId` in
     `.vercel/project.json`.)
  3. GitHub → the repository → **Settings** → **Environments** → **production** (create it if it isn't there; GitHub may list
     Vercel's own as "Production", which is a different name). Set **Deployment branches and tags** to **Selected branches** →
     `main`. Then under **Environment secrets** → **Add secret**, three times: `VERCEL_TOKEN` = the token, `VERCEL_ORG_ID` = the
     Team ID, `VERCEL_PROJECT_ID` = the Project ID, and a fourth, `FIREBASE_SERVICE_ACCOUNT_KEY` = the whole service account JSON
     (the same one saved in Vercel; Firebase Console → Project settings → Service accounts → Generate new private key makes a new
     one if you don't have the file, and then update Vercel's copy too). Not as repository secrets.
  4. GitHub → **Actions** → **Deploy to Vercel** → **Run workflow** (branch main). If it stops at **Check every setting came back**, see "Settings stored as Secret" above. When it's green, open the site and check it (sign in, a journal, the shop, a payment page); Vercel
     → Deployments shows the new production deployment with no build time.
  5. Then Vercel → the project → **Settings** → **Environment Variables**: `VERCEL_BUILDS_ON_GITHUB` = `1`, **Production** only, so
     Vercel stops building main itself. Undo: remove it (Vercel then builds the next main commit as before; Deploy to Vercel can stay
     or be disabled under Actions).

## Where it stands (22 Dec 2026)

| Stage | Code | Live |
|---|---|---|
| 0 Function region | Not needed | Owner to check |
| 1 Pictures (worker) | Built | No: **Deploy media images** has never been run |
| 1 next/image through Cloudflare | Built (`NEXT_PUBLIC_MEDIA_IMAGES`) | Off until stage 1 is live |
| 2 Scheduled jobs (worker) | Built | Yes: **Deploy cron** ran on 23 Dec 2026; the `vercel.json` crons were removed on 25 Dec 2026 (v0.307.1) |
| 2 Turnstile | Built | Off until the keys are set |
| Outage alert (in the cron worker) | Built (v0.296.2) | Off until `ALERT_EMAIL_TO` is set: `workers/cron/README.md`, "The outage alert" |
| Email on Cloudflare | Built | Off until `CLOUDFLARE_EMAIL_API_TOKEN` is set |
| Builds on GitHub, not Vercel (Deploy to Vercel) | Built | No: needs the VERCEL_TOKEN, VERCEL_ORG_ID and VERCEL_PROJECT_ID secrets, then `VERCEL_BUILDS_ON_GITHUB=1` in Vercel ("Vercel's build bill") |
| 3 The NotesApp mark on uploads (worker) | Built (v0.300.0, `workers/media-mark`) | No: **Deploy media mark** has never been run; off until `MEDIA_MARK_URL` and `MEDIA_MARK_SECRET` are set in Vercel (`workers/media-mark/README.md`) |
| 4 to 6 | Not started | |

The repository's `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub secrets work (Deploy live rooms ran on 21 Dec), so the
deploys only wait on the dashboard steps below. Order of the move (owner, 21 Dec 2026): "we are moving first things covered by the
$100,000 cloudflare grant". Stages 1 to 6 all run on Workers, Images and R2, which the credits cover; Email Service, Realtime and
Workers AI are not covered and stay as they are.

## Stage 3: the NotesApp mark on uploads (22 Dec 2026)

Built as `workers/media-mark` (v0.300.0). The site still draws the two marks for each picture, as small PNGs in the same places
(`markOverlays` in `lib/media-watermark.tsx`), so they look exactly as before; the worker lays them on with Cloudflare Images and
encodes the picture, which was the heavy part of the Vercel function. `lib/media-mark-cloudflare.ts` sends each picture there when
`MEDIA_MARK_URL` and `MEDIA_MARK_SECRET` are set, and marks it the old way when they aren't, when the picture is AVIF or unreadable,
or when the worker fails or sends back the wrong size or format. So the switch can't break uploads, and it is undone by removing
`MEDIA_MARK_URL`. Two differences: a phone photo with an EXIF orientation now comes out upright (the old way didn't turn it), with the
marks placed for that; and Cloudflare keeps a copyright tag where the old way dropped all metadata. Resizing on upload isn't part of it:
pictures are kept at their uploaded size and made smaller when shown (stage 1). Owner steps: `workers/media-mark/README.md`.

What it saves: a few dollars of Vercel function time a month (functions were US$4.15 of December's bill to the 22nd). What it's for:
uploads finish sooner, and the app can't move to Workers (stage 6) while marking needs Node's codecs.

## Deploys and rolling back on Cloudflare

- **How we deploy:** GitHub Actions (`.github/workflows/deploy-*.yml`) runs `wrangler deploy` for each worker, by hand from the
  Actions tab, so the owner chooses when. Cloudflare's own **Workers Builds** (connect the repository; deploys on every push, preview
  addresses for branches) is the other option and is what stage 6 should use for the app itself.
- **Every deploy is a version.** To go back: Cloudflare → Workers & Pages → the worker → **Deployments** → pick an earlier one →
  **Rollback**, or `npx wrangler@4.40.0 rollback` in the worker's folder. It takes seconds and doesn't rebuild. It brings back the
  code and settings, not data (Firestore, KV, D1 and Durable Object storage stay as they are).
- **Gradual rollouts:** `wrangler versions upload` then `wrangler versions deploy` sends a share of traffic (say 10%) to the new
  version first.
- **Until stage 6, Vercel stays the safety net:** each stage has its own undo (above), and at stage 6 the domains can be pointed back
  at Vercel.

## Stage 2 owner steps

Both parts are off until these are done; merging the code changes nothing for members.

**Bot check (Turnstile).** It guards posting a comment (and a reply) and sending a job, careers, Ventures or Partner Network
application. Sign-up and sign-in aren't covered: they happen in the browser with Firebase and post nothing to our API first, so there
is nothing of ours to check them on (that would need Firebase's own App Check or blocking functions, a separate piece of work).

1. Cloudflare dashboard → **Turnstile** → **Add widget**. Name: `NotesApp`. Hostnames: `notesapp.name.ng`, `naapp.tech` and
   `notesapp.ng` (each covers its subdomains: `www.`, `app.`, `life.` and the rest). Widget mode: **Managed**. Pre-clearance: No.
   Create, then copy the **Site Key** and the **Secret Key**.
2. Vercel → the project → Settings → Environment Variables (Production): `NEXT_PUBLIC_TURNSTILE_SITE_KEY` = the site key,
   `TURNSTILE_SECRET_KEY` = the secret key (mark it Sensitive). Then **Redeploy** (the site key is built into the pages).
3. Check: open any journal while signed in; a small Cloudflare check appears above **Post Comment** and the comment posts as before.

Either setting unset turns it off again (redeploy after). On members' own domains, previews and localhost there is no check (the
widget only runs on the hostnames above). If Cloudflare can't be reached, comments and applications go through and the server logs
it, so an outage never locks anyone out. More: `lib/turnstile.ts`, `docs/ENVIRONMENT.md` ("Bot check").

**Scheduled jobs.** `workers/cron/README.md` has the details.

1. GitHub → the repository → Settings → Secrets and variables → Actions → **New repository secret**: `CRON_SECRET`, the same value as
   `CRON_SECRET` in Vercel. Vercel doesn't show a Sensitive value again: if nobody has it, make a new one (a password manager, or
   `openssl rand -hex 32`), put it in Vercel (CRON_SECRET → Edit, then Redeploy) and in GitHub, then pause the cron-job.org jobs
   straight away (they still send the old one and would be refused).
2. GitHub → Actions → **Deploy cron** → Run workflow. Within 15 minutes, Cloudflare → Workers & Pages → **notesapp-cron** → Logs shows
   lines like `[cron] reminders: 200 in … ms`.
3. After a day of good runs: pause the cron-job.org jobs (reminders, agents, the status check: switch **Enabled** off) and remove the
   `"crons"` list from `vercel.json` (Claude can do that in a follow-up pull request). Running both for that day is harmless: the
   worker runs 7 minutes after the old times, and each job only does what's still due (`workers/cron/README.md`, "Running alongside").

## Email on Cloudflare

The owner, 18 Dec 2026, to keep email free: "100 daily should accommodate our daily use if newsletters and daily and weekly team hub
are not sent so we stop teamhub mails and leave them on bells. Newsletters becomes monthly and Cloudflare will be used for it."
`lib/email-route.ts` decides which service sends each email:

- **Single** emails (bookings, receipts, sign-in links, alerts and the rest) go through **Resend** only, up to `RESEND_DAILY_LIMIT` a
  day (default 100, Resend's free plan; counted per Lagos day in `serverConfig/emailDaily`). Past it a single email is **held**: the
  bell still arrives at once, and the email waits in `emailHeld` (server only) for the reminders cron to send it on a later run, oldest
  first, inside that day's 100. A held email older than 3 days is dropped. Single mail never moves to Cloudflare by itself, so it can't
  eat the newsletter's month.
- **Priority** single emails (payment receipts and order, booking and ticket confirmations, payouts on their way, booking changes,
  sign-in, password-reset and verification links, a parent's confirmation link, the account-deleted notice) aren't held: past the
  day's 100 they go through Cloudflare within the month's limit, and past that too through Resend anyway (Resend's own cap refuses them
  if the day is really full, so this costs nothing).
- **Bulk** (the Monthly Digest, announcements, the monthly referrals and Business books reports, a new event to the host's followers,
  event and meeting invitation batches, the Monday week ahead) goes through **Cloudflare Email Service**, a little spaced out, up to
  `CLOUDFLARE_EMAIL_MONTHLY_LIMIT` a month (default 3,000; counted per Lagos calendar month in `serverConfig/emailMonthly`). Once the
  month's limit is reached, bulk email stops for the rest of the month. The Monthly Digest remembers where it stopped
  (`digestRuns/{YYYY-MM}`): next month's run starts after the last member it reached, goes round to the start and ends there.
- Fallbacks only where they keep to the limits: Resend full → a priority email tries Cloudflare once (within the month), any other single
  email is held; Cloudflare refused or unreachable → a single email tries Resend once; bulk never moves to Resend.
- Until `CLOUDFLARE_EMAIL_API_TOKEN` is set, everything goes through Resend, bulk included, inside the same daily limit, so the free
  plan can't be overrun either. Keep the Monthly Digest off until Cloudflare is set up: without it, the digest shares the 100 a day.
- The Team hub's morning summary and work deadline reminders are bells only now (no email). The log says which service sent each email,
  or that it was held or capped (Vercel → Logs, `[email]`).

Unsubscribe headers (one-click List-Unsubscribe) go through Cloudflare too: they're on its list of allowed headers.

**Costs: none extra.** The account is already on **Workers Paid** (US$5 a month, paid for the Workers we run anyway), which includes
3,000 Email Service emails a month; past that Cloudflare charges US$0.35 per 1,000, which `CLOUDFLARE_EMAIL_MONTHLY_LIMIT` (3,000) stops
us reaching. Resend stays on its free plan (100 a day, 3,000 a month): `RESEND_DAILY_LIMIT` (100) keeps us inside the day; in a 31-day
month 100 a day could in theory pass 3,000, and then Resend refuses the rest, which are held like any single email. Email Service is in
beta and isn't on the startup credits' list. New accounts start with a small daily sending limit; past it Cloudflare answers "too many".

**Owner steps** (merging the code changes nothing until step 4, except that single emails past 100 a day are now held instead of
failing at Resend, and the Team hub's emails become bells):

1. Cloudflare dashboard → the account: check it's on the **Workers Paid** plan (it is; nothing to buy).
2. **Compute** → **Email Service** → **Email Sending** → **Onboard Domain**, for the domain in `EMAIL_FROM` (the part after the @).
   Add the DNS records it shows (automatic when the domain's DNS is on Cloudflare) and wait until it says the domain is ready.
3. **Create an API token** (Manage account → Account API Tokens, or My Profile → API Tokens) → Custom token, permission **Account →
   Email Sending → Edit**, for this account only. Copy it.
4. Vercel → the project → Settings → Environment Variables (Production): `CLOUDFLARE_EMAIL_API_TOKEN` = the token (mark it
   Sensitive). The account id is the one already in `CLOUDFLARE_ACCOUNT_ID` (or `R2_ACCOUNT_ID`). Leave `RESEND_DAILY_LIMIT` (100) and
   `CLOUDFLARE_EMAIL_MONTHLY_LIMIT` (3,000) unset to keep the defaults. Then **Redeploy**.
5. Check: `/status` shows **Email on Cloudflare** as working, with how many of this month's 3,000 have gone, and **Email** with how many
   of today's 100 have gone through Resend and how many are held. Admin → Monthly digest shows the emails left this month; **Send me a
   test** there (it counts as one); Vercel → Logs shows `sent via cloudflare (bulk)`.
6. Admin → Monthly digest → **Turn on**: it sends from 5 PM Lagos time on the 1st, for the first week of the month.
7. Optional, before a big announcement: ask for a higher daily limit under **Manage account** → **Settings** → **Limits** (the monthly
   limit here still applies).

To go back to Resend only, remove `CLOUDFLARE_EMAIL_API_TOKEN` and redeploy (bulk then shares Resend's 100 a day).
