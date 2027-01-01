import { sweepChallenge } from "@/lib/challenge-server";
import { sweepValentine } from "@/lib/valentine-server";
import { sweepObservers, warnLate } from "@/lib/election-observers-server";
import { sweepPacks } from "@/lib/field-reporting-server";
import { sweepCentres } from "@/lib/viewing-centres-server";
import { sweepPaidLives } from "@/lib/live-tickets-server";
import { sweepPpm } from "@/lib/ppm-server";
import { sweepTasks } from "@/lib/tasks-server";
import { remindExpiringCoupons } from "@/lib/discounts-server";
import { NextRequest, NextResponse } from "next/server";
import { getAdminDb, getUserEmail } from "@/lib/firebase-admin";
import { sendEmail, sendHeldEmails } from "@/lib/email";
import { formatSlot } from "@/lib/booking-time";
import { expireTiers, sendTrialNudges } from "@/lib/tier-billing";
import { releaseDueOrders, releaseExpiredReservations } from "@/lib/orders-server";
import { autoReleasePayouts } from "@/lib/payouts";
import { reconcilePaylonyPayouts } from "@/lib/paylony-payouts";
import { sweepExpiredMoments, sweepMomentCopies, sweepStaleAudio } from "@/lib/moments-server";
import { sweepProcessingVideos } from "@/lib/media-server";
import { makeLiveHighlights } from "@/lib/live-highlights-server";
import { mediaDeps } from "@/lib/media-api";
import { runBackfill } from "@/lib/media-mark-backfill";
import { sweepMessageUploads } from "@/lib/messages-server";
import { sweepMessageRequests } from "@/lib/message-edits";
import { deleteObject, privateFilesConfigured } from "@/lib/private-files";
import { sweepDisappeared } from "@/lib/disappearing-server";
import { sweepDeletedGroups } from "@/lib/group-owner-server";
import { sweepDeletedCommunities } from "@/lib/community-owner-server";
import { sendReportsDigest, liftExpiredSuspensions } from "@/lib/reports-server";
import { recheckQueued } from "@/lib/content-checks-server";
import { publishScheduledNotes } from "@/lib/scheduled-posts-server";
import { momentDeps } from "@/lib/moments-api";
import { sendMorningSummaries, sendWorkReminders } from "@/lib/team-server";
import { sendGrantReminders } from "@/lib/grants-server";
import { sendDueReminders } from "@/lib/dues-server";
import { sendMonthlyDigests } from "@/lib/digest-server";
import { sendRecapBells } from "@/lib/recap-server";
import { continueAnnouncements } from "@/lib/announcements-server";
import { announceReleases } from "@/lib/discord";
import { setting } from "@/lib/config";
import { syncOrcidSites } from "@/lib/publications-server";
import { sendAnnouncements, sendEventReminders } from "@/lib/events-server";
import { sendMeetingReminders } from "@/lib/meetings-server";
import { sendScheduledCallReminders } from "@/lib/scheduled-calls-server";
import { sendInviteJobs } from "@/lib/event-invites-server";
import { sendInterviewReminders } from "@/lib/interviews-server";
import { sendRatesReminder, sendRenewReminders } from "@/lib/global-pay-server";
import { fridayNudges, sweepTimers } from "@/lib/time-server";
import { sendInvoiceReminders } from "@/lib/invoices-server";
import { sendKidReports } from "@/lib/kids-server";
import { birthdayBells } from "@/lib/young-server";
import { cycleBells } from "@/lib/cycle-server";
import { trackJob } from "@/lib/ops-metrics-server";
import { settleEndedPromotions } from "@/lib/promo-settle-server";
import { remindAdMatchLots } from "@/lib/ad-match-server";
import { monthlyBooksReports } from "@/lib/books-report-server";
import { sweepHolds } from "@/lib/hotel-server";
import { monthlyReferralReports } from "@/lib/referral-report-server";
import { sweepRecordings, transcribeReplays } from "@/lib/live-recording-server";
import { sweepStudioMoments } from "@/lib/studio-moments-server";
import { sweepCameraRecordings } from "@/lib/camera-recordings-server";
import { publishCubeReplays } from "@/lib/cube/replays-server";
import { cubeDeps } from "@/lib/cube/api";
import { runDue as nanaJobsDue } from "@/lib/nana-jobs-server";
import { liveDeps as nanaJobsDeps } from "@/lib/nana-jobs-api";
import { withReturn } from "@/lib/growth";
import { calendarBells, weekAheadEmails } from "@/lib/my-calendar-server";
import { sweepUpcoming } from "@/lib/cube/upcoming-server";
import { plannerBells } from "@/lib/planner-server";
import { complianceReminders } from "@/lib/org-hub-server";

// Run every ~15 minutes by an external scheduler with
//   Authorization: Bearer $CRON_SECRET
// (Vercel Cron on a Pro plan sends that header automatically when
// CRON_SECRET is set; on Hobby use a free pinger such as cron-job.org —
// Vercel Hobby only allows daily crons, too coarse for 1-hour reminders).
// Reads request headers/query, so it must never be prerendered at build time.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300; // many jobs, and a batch of the one-off NotesApp mark re-marking (about 20 seconds) while it runs

export async function GET(req: NextRequest) {
  const secret = setting("CRON_SECRET");
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  // Counted when it starts and when it finishes (opsDaily): a start with no finish is a run the time limit cut off, the
  // admin dashboard's Stage 1 number (lib/ops-metrics.ts).
  return trackJob(getAdminDb(), () => run());
}

async function run() {
  const db = getAdminDb();
  // Each job is isolated so one failure can't stop the others, and is recorded for /status.
  const failed: string[] = [];
  const job = (name: string, fn: () => Promise<number>) =>
    fn().catch((e) => (console.error(`${name} failed`, e), failed.push(name), 0));
  // First, because it's quick and nothing waits on it: new releases to the Discord #announcements channel (lib/discord.ts). At the end of
  // the run it was cut off by the 5-minute limit whenever the jobs before it ran long.
  await job("discordChangelog", () => announceReleases(db).then((v) => v.length));
  // Someone late to check in on an election day: they're asked, and the team is told at 20 and 40 minutes (lib/election-checkins.ts). Early in
  // the run for the same reason; it reads one settings record on every other day.
  await job("observerCheckIns", () => warnLate(db));
  const now = Date.now();
  const soon = new Date(now + 25 * 3_600_000).toISOString();
  // Range on one field only — no composite index needed; status/flags filtered below.
  const snap = await db.collection("bookings")
    .where("startsAt", ">=", new Date(now).toISOString())
    .where("startsAt", "<=", soon)
    .get();

  let sent = 0;
  for (const doc of snap.docs) {
    const b = doc.data();
    if (b.status !== "confirmed") continue;
    const hoursLeft = (new Date(b.startsAt).getTime() - now) / 3_600_000;
    const flag = hoursLeft <= 1 ? "reminder1Sent" : hoursLeft <= 24 ? "reminder24Sent" : null;
    if (!flag || b[flag]) continue;
    // A 1-hour reminder also covers the 24-hour one for late bookings.
    const label = flag === "reminder1Sent" ? "starts in about 1 hour" : "is tomorrow";
    const when = `${b.date} at ${formatSlot(b.slot)} (WAT)`;
    const pubEmail = await getUserEmail(b.publisherUid);
    const text = `Reminder: your ${b.minutes}-minute #NotesApp session with @${b.username} ${label} — ${when}.`;
    const results = await Promise.all([
      sendEmail({ to: b.clientEmail, bell: { uid: b.clientUid, type: "booking", linkHref: withReturn("/bookings", "reminder") }, subject: `Reminder: session ${when}`, text }),
      pubEmail ? sendEmail({ to: pubEmail, bell: { uid: b.publisherUid, type: "booking", linkHref: withReturn("/bookings", "reminder") }, subject: `Reminder: session ${when}`, text }) : Promise.resolve(true),
    ]);
    if (results.every(Boolean)) {
      await doc.ref.update(flag === "reminder1Sent" ? { reminder1Sent: true, reminder24Sent: true } : { reminder24Sent: true });
      sent++;
    }
  }
  // Same scheduler run also downgrades lapsed Pro/Business plans, releases store
  // orders whose 7 "delivered" days passed without a buyer reply, and gives back
  // stock reserved by checkouts that were never paid (job, above).
  // This route runs every 15 minutes. Jobs that send at most one message a day per item read their whole list each run, so they run
  // once an hour instead (the first run in each hour): a reminder can be up to an hour later, never twice (Query insights, 9 Nov 2026:
  // the work board alone was ~7,800 reads a day).
  const firstRunThisHour = new Date().getUTCMinutes() < 15;
  const hourly = (name: string, fn: () => Promise<number>) => (firstRunThisHour ? job(name, fn) : Promise.resolve(0));
  const expired = await job("expireTiers", expireTiers);
  // The one nudge after a "not yet" trial (lib/trial-earnings.ts): once a day, at 9am in Lagos.
  if (firstRunThisHour && new Date().getUTCHours() === 8) await job("trialNudges", () => sendTrialNudges(db));
  const released = await job("releaseDueOrders", releaseDueOrders);
  const unreserved = await job("releaseExpiredReservations", releaseExpiredReservations);
  await job("hotelHolds", () => sweepHolds(db)); // Hotel kit: unpaid bookings and orders past their hold are released (lib/hotel-server.ts)
  // ...and pays publishers for sessions that ended PAYOUT_HOLD_HOURS ago with no problem reported.
  const paidOut = await job("autoReleasePayouts", () => autoReleasePayouts());
  // Ended boosts and adverts: the undelivered share refunded pro rata, the way the member paid, as the help and Terms promise
  // (lib/promo-settle-server.ts). Each is settled once.
  await job("settlePromotions", () => settleEndedPromotions(db));
  await hourly("adMatchReminders", () => remindAdMatchLots(db)); // ad match: matched Bonus Credits ending soon (lib/ad-match-server.ts)
  // Moments past their 24, 48 or 72 hours are deleted with their files (reads already refuse them).
  await job("mediaVideos", async () => sweepProcessingVideos(db, mediaDeps())); // Media videos Stream has finished (or rejected), pictures still being marked
  // The one-off re-marking of what was posted before the NotesApp mark (Admin → Limits): a batch per tick while an admin has it running.
  await job("markBackfill", async () => { const r = await runBackfill(db, mediaDeps(), { budgetMs: 20_000 }); return r.status === "running" ? 1 : 0; });
  await job("sweepExpiredMoments", async () => (await sweepExpiredMoments(db, momentDeps)) + (await sweepStaleAudio(db, momentDeps)) + (await sweepMomentCopies(db, momentDeps)));
  // One email a day to the team about open reports (nothing when there are none).
  await job("sweepMessageRequests", () => sweepMessageRequests(db));
  // Live recordings: past their keep days (Admin → Limits → Live recording) and not published, deleted; a recording the recorder never
  // finished is finished from what arrived; queued replay transcripts, a few at a time (lib/live-recording-server.ts).
  await job("recordings", async () => { const r = await sweepRecordings(db); return r.deleted + r.finished; });
  await job("studio-moments", () => sweepStudioMoments(db)); // saved moments past their 30 days
  await job("camera-recordings", async () => { const r = await sweepCameraRecordings(db); return r.deleted + r.closed; });
  // #1MillionNairaNotesAppChallenge (lib/challenge-server.ts): lives that ended counted, prizes moved on or expired, influencers recounted.
  await job("challenge", () => sweepChallenge(db));
  // The Valentine creator challenge (lib/valentine-server.ts): creators counted again, the show's reminders, who watched deleted afterwards.
  await job("valentine", () => sweepValentine(db));
  // The election observers' portal: everyone's details deleted 30 days after the last vote (lib/election-observers-server.ts).
  await job("volunteerPacks", () => sweepPacks(db)); // before sweepObservers: it needs to know who was selected (lib/field-reporting-server.ts)
  await job("electionObservers", () => sweepObservers(db));
  // Viewing centres: sign-ups deleted 30 days after the last vote, the people who went on air after six months (lib/viewing-centres-server.ts).
  await job("viewingCentres", () => sweepCentres(db));
  await job("replayTranscripts", () => transcribeReplays(db));
  // Public replays saved to NotesCube: published once Stream has them ready, content checks first (lib/cube/replays-server.ts).
  await job("cubeReplays", () => publishCubeReplays(db, cubeDeps()));
  // Lives that went out to ClockIt-Na: once their replay is public on NotesCube, a highlight clip posted to ClockIt-Na (lib/live-highlights-server.ts).
  await job("liveHighlights", () => makeLiveHighlights(db));
  await job("sweepMessageUploads", () => (privateFilesConfigured() ? sweepMessageUploads(db, deleteObject) : Promise.resolve(0)));
  await job("liftExpiredSuspensions", () => liftExpiredSuspensions(db));
  await job("contentRechecks", () => recheckQueued(db)); // AI content checks: posts published while the checker couldn't answer
  await job("scheduledPosts", async () => { const r = await publishScheduledNotes(db); return r.published + r.stopped; }); // "Publish later" journals that are due (lib/scheduled-posts-server.ts)
  await job("orgCompliance", () => complianceReminders(db)); // Team hub compliance items 7 days away or overdue (lib/org-hub-server.ts)
  await job("reportsDigest", async () => ((await sendReportsDigest(db)) ? 1 : 0));
  // From 07:00 Lagos time, once a day: the team's morning summary (their day, decisions, blockers, queues, milestones, meetings).
  await job("teamMorningSummary", () => sendMorningSummaries(db));
  // Grants and free-period plans: 30, 14, 7, 3, 1 and 0 days before they end, to finance and the owner.
  await hourly("grantReminders", () => sendGrantReminders(db));
  // Expenses due (bills and renewals entered by finance): 14, 7, 3, 1 and 0 days ahead, and once when overdue.
  await job("dueReminders", () => sendDueReminders(db));
  // Work board deadlines: to each item's owner 3 days and 1 day before, on the day, and once when overdue.
  await hourly("workReminders", () => sendWorkReminders(db));
  // Team time: timers whose "still working?" went unanswered (or that ran to midnight) stop, the check-in bell goes out once per
  // check, and on Fridays from 4 PM Lagos, one reminder to submit the week's timesheet (lib/time-server.ts).
  await job("timeTimers", async () => { const r = await sweepTimers(db); return r.stopped + r.asked; });
  await job("timeFridayNudge", () => fridayNudges(db));
  // Client invoices: one reminder to the client 3 days after the due date (lib/invoices-server.ts).
  await job("invoiceReminders", () => sendInvoiceReminders(db));
  // Kids mode: Sundays from 5 PM Lagos, each parent gets their child's week on Naija Exam Prep, once (lib/kids-server.ts).
  await job("kidReports", () => sendKidReports(db));
  // Teen mode: on an 18th birthday, one bell to the "You're 18 now" screen (lib/young-server.ts).
  await job("birthday18", () => birthdayBells(db));
  // My Cycle: the optional check-in reminder (from 7 PM Lagos) and "may be late" note, as bells that never say what they're about.
  await job("cycleBells", () => cycleBells(db));
  // The first week of each month from 5 PM Lagos on the 1st, in batches across runs, within the month's email limit, once it's switched
  // on (lib/digest-server.ts).
  await job("monthlyDigest", () => sendMonthlyDigests(db));
  // Recaps: from 9 AM Lagos two days before the month ends, "Your December on #NotesApp is ready" to everyone who published in it (and
  // the year, with December's); those who first publish after that hear the next morning, the last of them on the 1st.
  await job("recapBells", () => sendRecapBells(db));
  // Admin → Announcements: one more batch of an announcement left half-sent (the admin closed the page), until it's done.
  await job("announcements", () => continueAnnouncements(db));
  // Events: reminders 24 hours and 1 hour before each start to everyone going or interested (lib/events-server.ts).
  await job("eventReminders", () => sendEventReminders(db));
  await job("eventAnnouncements", () => sendAnnouncements(db)); // a new public event, to the host's followers, in batches
  await job("meetingReminders", () => sendMeetingReminders(db)); // meetings: a day and an hour before, to everyone with a seat
  // Disappearing messages: each message whose timer is up goes, with its files and kept copies (lib/disappearing-server.ts).
  await job("disappearing", async () => (await sweepDisappeared(db, new Date(), privateFilesConfigured() ? deleteObject : undefined)).deleted);
  // Groups and communities their owner deleted, whose clearing was cut short (lib/group-owner-server.ts, lib/community-owner-server.ts).
  await job("deletedGroups", async () => { const rm = privateFilesConfigured() ? deleteObject : undefined; return (await sweepDeletedCommunities(db, rm)) + (await sweepDeletedGroups(db, rm)); });
  await job("scheduledCalls", () => sendScheduledCallReminders(db)); // calls scheduled in Messages: one reminder in the 15 minutes before (lib/scheduled-calls-server.ts)
  await job("inviteJobs", () => sendInviteJobs(db)); // event and meeting invitations still to send, in batches
  await job("interviewReminders", () => sendInterviewReminders(db)); // job interviews: a day and an hour before (lib/interviews-server.ts)
  await job("globalRenewals", () => sendRenewReminders(db)); // subscriptions paid in another currency: a bell 3 days before the month ends
  await job("ratesReminder", async () => ((await sendRatesReminder(db)) ? 1 : 0)); // Finance: exchange rates 36 hours old (and 48, when paying in other currencies pauses)
  // Paid lives (lib/live-tickets-server.ts): reminders to ticket holders a day and an hour before; a live the host never opened is
  // cancelled after Admin's no-show minutes and everyone refunded to NotesApp Credit.
  await job("paidLives", () => sweepPaidLives(db));
  // NotesCube premieres and scheduled lives (lib/cube/upcoming-server.ts): about an hour before, to people who tapped Remind me, then as it
  // starts, to them and (a public premiere) subscribers with the bell on.
  await job("cubeUpcoming", () => sweepUpcoming(db));
  // Pay-per-minute sessions (lib/ppm-server.ts): a call whose phones went quiet, or whose held minutes ran out and weren't topped up,
  // is ended and charged on the server's meter; a session whose call never started is ended and the hold given back.
  await job("ppmSessions", () => sweepPpm(db));
  // Notes Tasks: unreviewed work approved and paid after its review days, workers past their time, tasks past their closing date.
  await job("tasks", () => sweepTasks(db));
  // My Calendar (lib/my-calendar-server.ts), only what nothing else sends: a short bell before sessions and per-minute calls (her choice,
  // 10 minutes by default), an hour before an event for ticket holders not already reminded as going, and the day before a hotel check-in;
  // then, on Mondays from 7 AM Lagos, the optional week-ahead email, a few per run.
  await job("calendarBells", () => calendarBells(db));
  await job("weekAhead", () => weekAheadEmails(db));
  // Notes Planner (lib/planner-server.ts): today's moves each morning and the Sunday review, at the hours she chose, as bells that
  // say only that the Planner is ready.
  await job("plannerBells", () => plannerBells(db));
  await job("couponReminders", () => remindExpiringCoupons(db)); // saved coupons ending within 3 days: one bell a day each
  // The 1st of each month from 08:00 Lagos, in batches: last month's referrals report to members who had activity (lib/referral-report-server.ts).
  await job("referralReports", () => monthlyReferralReports(db));
  // The 1st of each month from 08:00 Lagos, in batches: last month's Business books summary to sellers whose books had entries (lib/books-report-server.ts).
  await job("booksReports", () => monthlyBooksReports(db));
  // Researchers who linked ORCID with sync on: their new works are added to their site's Publications (lib/publications-server.ts).
  await job("syncOrcidSites", () => syncOrcidSites(db));
  // Nana Jobs: members' daily shortlists at the hour each chose, a few per run within a time limit (lib/nana-jobs-server.ts). The shared
  // pool they read is collected once a day by /api/cron/nana-jobs.
  await job("nanaJobs", () => nanaJobsDue(db, nanaJobsDeps(), { max: 3, budgetMs: 60_000 }));
  await job("reconcilePaylonyPayouts", () => reconcilePaylonyPayouts().then((r) => r.paid + r.failed));
  // Single emails held past a day's Resend limit (lib/email.ts): oldest first, within today's limit, last so the jobs above go first.
  await job("heldEmails", () => sendHeldEmails());
  // Heartbeat read by /status ("Scheduled jobs"); server-only collection, no client rules.
  await db.collection("cronRuns").doc("reminders").set({ at: new Date().toISOString(), ok: failed.length === 0, failed }).catch((e) => console.error("cron heartbeat failed", e));
  return NextResponse.json({ checked: snap.size, sent, expiredPlans: expired, releasedOrders: released, unreservedCheckouts: unreserved, payoutsStarted: paidOut });
}
