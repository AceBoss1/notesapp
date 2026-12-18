# Cron worker

The site's scheduled jobs on Cloudflare Cron Triggers (docs/CLOUDFLARE_MOVE.md, stage 2), in place of cron-job.org and the
`vercel.json` crons. It has no address of its own: on each schedule it calls the site's job addresses, the same way cron-job.org does
today (`GET` with `Authorization: Bearer <CRON_SECRET>`), logs each job's status code and time (never the secret), and runs every job
of a schedule on its own, so one failing or timing out never stops the others.

| Schedule (UTC) | Calls | Today |
|---|---|---|
| `7,22,37,52 * * * *` (every 15 minutes) | `/api/cron/reminders` and `/api/cron/agents` | cron-job.org every 15 minutes; `agents` also daily at 06:05 by Vercel Cron |
| `27 3 * * *` (daily, 03:27) | `/api/cron/nana-jobs` | Vercel Cron daily at 03:20 |
| `*/5 * * * *` (every 5 minutes) | `/api/status` (no secret) | cron-job.org every 5 minutes |

The times are today's moved 7 minutes later, so that during the day both run (below) the old scheduler and this one never start the
same job at the same moment. The address is `SITE_URL` in `wrangler.toml` (`https://www.notesapp.name.ng`; every one of our domains
serves the same deployment, so `https://www.naapp.tech` works the same). Which jobs each schedule calls is `src/jobs.ts`; keep it in
step with `wrangler.toml` (`npm run test:cron-worker` from the repository root checks both and type-checks this folder).

## Before the first deploy (owner)

1. GitHub → the repository → Settings → Secrets and variables → Actions → **New repository secret**: name `CRON_SECRET`, value the
   same as `CRON_SECRET` in Vercel (Vercel → the project → Settings → Environment Variables). `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID` are already there from stage 1; the token's Workers Scripts: Edit is all this worker needs.

Without the GitHub secret the workflow still deploys, with a warning, and the worker skips the three `/api/cron/*` jobs (it logs
"CRON_SECRET is not set on the worker") until it has one. To set it without GitHub, from this folder:
`npx wrangler@4.40.0 secret put CRON_SECRET` and paste the value.

## Deploying

GitHub → Actions → **Deploy cron** → Run workflow. It runs by hand only, so merging this code changes nothing until someone runs it.
By hand, from this folder: `npx wrangler@4.40.0 deploy`.

Check it worked, after the next quarter past (or 7, 22, 37, 52 minutes past) the hour:

- Cloudflare → Workers & Pages → **notesapp-cron** → Logs: lines like `[cron] reminders: 200 in 8123 ms`. Or, from this folder,
  `npx wrangler@4.40.0 tail`.
- The site's /status → **Scheduled jobs** stays Operational.

A `401` means the worker's `CRON_SECRET` isn't the same as Vercel's: set it again (above). A `403` or a challenge page means Vercel's
firewall turned the worker away (Vercel → Firewall): allow requests to `/api/cron/*` and `/api/status` with the user agent
`NotesApp-Cron-Worker`. A `524` after 100 seconds means the site's address goes through Cloudflare's proxy, which stops waiting after
100 seconds; the job itself carries on to the end on Vercel, so /status is the place to check.

## Running alongside the old schedulers for a day

Keep cron-job.org and the `vercel.json` crons running for the first day. Each job then runs twice as often for that day, which these
routes are built for:

- **reminders**: it already runs every 15 minutes over the same items, so its jobs mark what they've done (booking reminders are
  flagged per booking once sent, payouts are claimed in a transaction, the morning summary keeps a per-day marker) and a run 7 minutes
  after another finds nothing new to send. Two runs at the very same moment could both send a booking reminder, because the flag is
  written after the email; the 7-minute offset is there to stop that. The extra runs cost Firestore reads for that day.
- **agents**: safe even at the same moment: each queued event is claimed in a transaction, and each proposal has a key that keeps it
  to once.
- **nana-jobs**: collecting the shared pool again just rewrites the same day's pool; each member's run moves their next run to
  tomorrow before it starts, so a second run finds no one due. The cost is one more fetch of the job feeds.
- **status**: only reads, and keeps its answer for 60 seconds.

## After a day of good runs (owner)

1. **cron-job.org**: console.cron-job.org → Cronjobs → for each NotesApp job (reminders, agents, the status check), switch **Enabled**
   off. Pause rather than delete for a week, so they can be switched back on.
2. **vercel.json**: remove the `"crons"` list (Claude can do this in a follow-up pull request), merge it, and let Vercel deploy. Until
   then Vercel keeps calling `agents` at 06:05 and `nana-jobs` at 03:20 as well, which is harmless (above).

## Undo

Switch the cron-job.org jobs back on (and put the `vercel.json` crons back if they were removed), then Cloudflare → Workers & Pages →
**notesapp-cron** → Settings → Trigger Events → remove the cron triggers, or delete the worker.
