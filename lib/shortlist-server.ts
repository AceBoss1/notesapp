import type { Firestore } from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";
import { setting } from "@/lib/config";
import { canReviewHiring, type Access } from "./admin-access";
import { hiringTeamFor } from "./jobs-server";
import { AiDown, aiCandidates, gemModel, realDeps, type AiSource, type Completion, type NanaDeps } from "./nana-server";
import { costKobo, type Usage } from "./nana-gems";
import { memberTier, meterCharge, meterCheck, nanaStatus, type Meter } from "./nana-meter";
import { currentPricing } from "./pricing";
import type { AccountTier } from "./users";
import {
  FREE_MONTHLY, READABLE, SHORTLIST_SYSTEM, checked, cleanMust, estimateTokens, parseCheck, shortlistPrompt, splitRequirements,
  type Bill, type NanaCheck, type RunResult, type ShortlistKind, type ShortlistPerson, type ShortlistState,
} from "./shortlist";

// Shortlist with Nana-HR on the server (lib/shortlist.ts has the rules). Collections, all server-only (firestore.rules):
//   jobApplications | careerApplications/{id}.shortlist  what Nana-HR found in that application; goes when the application does
//   shortlistRuns/{kind}_{jobId}      the must-haves the hiring team ticked, and who is running it now (one run at a time)
//   shortlistUsage/{orgUid}_{YYYY-MM} how many applications a Free organisation has had read this month (FREE_MONTHLY are included)
//   shortlistUsage/day_{YYYY-MM-DD}   how many were read on #NotesApp's AI account that day (NANA_SHORTLIST_DAILY)
// A run is the screen asking for one batch after another (run() below), so a list of hundreds never outlives a request, and closing the
// page just pauses it. What's been read stays read: changing the must-haves only regroups people and costs nothing.
//
// Who pays: the organisation, not the person who pressed the button. Its own connected AI account if it has one; otherwise ours, from its
// plan's Nana allowance and then its Nana credit. On the Free plans the first FREE_MONTHLY applications a month are included, and after
// that its Nana credit or the 1st of next month. #NotesApp's own roles are the team's.
export class ShortlistError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export type ShortlistViewer = { uid: string; access?: Access | null };
const APPS = { job: "jobApplications", career: "careerApplications" } as const;
const RUNS = "shortlistRuns", USAGE = "shortlistUsage";
export const BATCH = 24, AT_ONCE = 6;
const BUDGET_MS = 35_000, LEASE_MS = 75_000, GAP_MS = 10_000; // a batch starts no new reading after 35 seconds; a stopped run frees up by itself
const dailyLimit = () => Math.max(1, Number(setting("NANA_SHORTLIST_DAILY")) || 5000);
const isFree = (t: AccountTier) => t === "standard" || t === "basic";

const lagos = (now: Date) => new Date(now.getTime() + 3_600_000);
const monthOf = (now: Date) => lagos(now).toISOString().slice(0, 7);
const nextMonth = (now: Date) => { const l = lagos(now); return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth() + 1, 1) - 3_600_000); };
const dayText = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Lagos" });

type AppDoc = FirebaseFirestore.DocumentData & { shortlist?: NanaCheck };
type Ctx = { kind: ShortlistKind; jobId: string; org: string; orgUid: string | null; ask: string[]; people: string[]; run: FirebaseFirestore.DocumentReference; uid: string };

// The hiring team only: for a job on NotesJob, the organisation and the people its owner put in HR; for our own roles, whoever reviews hiring.
async function open(db: Firestore, v: ShortlistViewer, kind: unknown, jobId: unknown): Promise<Ctx> {
  if ((kind !== "job" && kind !== "career") || typeof jobId !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(jobId)) throw new ShortlistError("Which job?");
  if (kind === "career" && !canReviewHiring(v.access)) throw new ShortlistError("Only whoever reviews hiring can do that.", 403);
  const job = (await db.doc(`${kind === "job" ? "jobs" : "careerRoles"}/${jobId}`).get()).data();
  if (!job) throw new ShortlistError("That job isn't there any more.", 404);
  let org = "#NotesApp", orgUid: string | null = null;
  if (kind === "job") {
    const t = await hiringTeamFor(db, { uid: v.uid }, job.orgUid).catch(() => { throw new ShortlistError("Only the organisation's hiring team can do that.", 403); });
    org = String(t.org.displayName || t.org.username); orgUid = t.orgUid;
  }
  const { ask, people } = splitRequirements(job.requirements);
  return { kind, jobId, org, orgUid, ask, people, run: db.doc(`${RUNS}/${kind}_${jobId}`), uid: v.uid };
}

// Nana-HR reads an application only if its applicant was told she may: on NotesJob, those who agreed to the wording of 27 Dec 2026
// (nanaOk); on our own roles, everyone (their form always said so). Never one whose applicant asked for people only.
const mayRead = (kind: ShortlistKind, a: AppDoc) => a.noNana !== true && (kind === "career" || !!a.nanaOk);
async function applications(db: Firestore, c: Ctx) {
  const snap = await db.collection(APPS[c.kind]).where(c.kind === "job" ? "jobId" : "roleId", "==", c.jobId).get();
  return snap.docs.map((d) => ({ id: d.id, ref: d.ref, a: d.data() as AppDoc })).filter((x) => READABLE.includes(String(x.a.status)))
    .sort((x, y) => (String(x.a.createdAt) < String(y.a.createdAt) ? -1 : 1)); // by the day they applied, never by merit
}
type Row = Awaited<ReturnType<typeof applications>>[number];
const waiting = (c: Ctx, rows: Row[]) => (c.ask.length ? rows.filter((x) => mayRead(c.kind, x.a) && !checked(x.a.shortlist, c.ask)) : []);

const freeUsed = async (db: Firestore, orgUid: string, now: Date) => Number((await db.doc(`${USAGE}/${orgUid}_${monthOf(now)}`).get()).data()?.count) || 0;
async function billFor(db: Firestore, c: Ctx, todo: Row[], now: Date): Promise<Bill> {
  if (!c.orgUid) return { mode: "team" };
  if ((await aiCandidates(db, c.orgUid)).some((x) => x.source === "own")) return { mode: "own" };
  const s = await nanaStatus(db, c.orgUid, now);
  const n = currentPricing().nana;
  const est = (x: Row) => costKobo(estimateTokens(String(x.a.coverNote ?? "").length, c.ask.length) as Usage, n.rates.pearl, n.usdKobo);
  const cost = (rows: Row[]) => rows.reduce((t, x) => t + est(x), 0);
  if (!isFree(s.tier)) return { mode: "plan", leftKobo: s.leftKobo, creditKobo: s.creditKobo, estKobo: cost(todo), resets: s.resetsAt };
  const freeLeft = Math.max(0, FREE_MONTHLY - Math.max(0, await freeUsed(db, c.orgUid, now)));
  return { mode: "free", freeLeft, creditKobo: s.creditKobo, estKobo: cost(todo.slice(freeLeft)), resets: nextMonth(now).toISOString() };
}

export async function shortlistState(db: Firestore, v: ShortlistViewer, kind: unknown, jobId: unknown, now = new Date()): Promise<ShortlistState> {
  const c = await open(db, v, kind, jobId);
  const [rows, run] = await Promise.all([applications(db, c), c.run.get()]);
  const todo = waiting(c, rows);
  const people = rows.map(({ id, a }): ShortlistPerson => {
    const may = mayRead(c.kind, a);
    return {
      id, name: String(a.name ?? ""), status: String(a.status), createdAt: String(a.createdAt), links: Array.isArray(a.links) ? a.links.map(String) : [],
      ...(a.test === true ? { test: true } : {}), ...(may ? {} : { off: true }), ...(may && checked(a.shortlist, c.ask) ? { check: a.shortlist } : {}),
    };
  });
  const must = run.data()?.must;
  return { org: c.org, people, ask: c.ask, forPeople: c.people, must: Array.isArray(must) ? cleanMust(must, c.ask) : null, toRead: todo.length, bill: await billFor(db, c, todo, now) };
}

// The must-haves, shared by the whole hiring team.
export async function setMust(db: Firestore, v: ShortlistViewer, kind: unknown, jobId: unknown, must: unknown): Promise<{ must: string[] }> {
  const c = await open(db, v, kind, jobId);
  if (!c.ask.length) throw new ShortlistError("Add what you're looking for to the job first: Nana-HR checks applications against it.", 409);
  const m = cleanMust(must, c.ask);
  await c.run.set({ must: m, orgUid: c.orgUid ?? "notesapp" }, { merge: true });
  return { must: m };
}

// Up to `want` of a counter that stops at `max`, taken at once for a batch (one write, not one for each application); what a batch
// doesn't use is given back when it ends.
async function take(db: Firestore, path: string, want: number, max: number, extra: Record<string, unknown>): Promise<number> {
  const ref = db.doc(path);
  return db.runTransaction(async (t) => {
    const n = Math.max(0, Number((await t.get(ref)).data()?.count) || 0), got = Math.max(0, Math.min(want, max - n));
    if (got) t.set(ref, { ...extra, count: n + got }, { merge: true });
    return got;
  });
}
const giveBack = async (db: Firestore, path: string, n: number) => { if (n > 0) await db.doc(path).update({ count: FieldValue.increment(-n) }); };

// free and today: how many this batch may still read as part of the month's included ones, and on our account today.
type Payer = { sources: AiSource[]; tier: AccountTier | null; free: number; today: number };
class Stop extends Error {}
// One call to the model, paid as the rules above say. Throws Stop with what to tell the hiring team when nothing can pay for it.
async function read(db: Firestore, c: Ctx, p: Payer, deps: NanaDeps, user: string): Promise<Completion> {
  const now = deps.now();
  const ask = (apiKey: string) => deps.complete({ apiKey, system: [{ type: "text", text: SHORTLIST_SYSTEM }], messages: [{ role: "user", content: user }], maxTokens: 3000, model: gemModel("pearl"), effort: "low" });
  let why = "Nana-HR is busy right now. Try again in a minute: what she has read is kept.";
  for (const s of p.sources) {
    if (s.source === "own") {
      try { return await ask(s.apiKey); } catch (e) {
        if (!(e instanceof AiDown)) throw e;
        if (e.kind === "auth" || e.kind === "billing") why = `${c.org}'s connected AI account didn't work (its key was refused or it's out of credit). Check it on the Nana page.`;
        continue;
      }
    }
    let meter: Meter | null = null, free = false;
    if (c.orgUid && p.tier) {
      const base = { uid: c.orgUid, tier: p.tier, gem: "pearl", effort: "low" } as const;
      if (isFree(p.tier)) {
        free = p.free > 0;
        if (free) p.free--;
        meter = { ...base, pay: free ? "included" : "credit" };
        let ok = await meterCheck(db, meter, now);
        if (!ok.ok && free) { p.free++; free = false; meter = { ...base, pay: "credit" }; ok = await meterCheck(db, meter, now); }
        if (!ok.ok && p.free > 0) { why = "Free readings are paused for everyone until next month. Nana credit still works."; continue; }
        if (!ok.ok) { why = `${c.org} has used this month's ${FREE_MONTHLY} free applications. Add Nana credit to go on now, or wait for the next ${FREE_MONTHLY} on ${dayText(nextMonth(now))}.`; continue; }
      } else {
        meter = base;
        const ok = await meterCheck(db, meter, now);
        if (!ok.ok) { why = `${c.org}'s Nana allowance is used up. It refreshes on ${dayText(new Date((await nanaStatus(db, c.orgUid, now, p.tier)).resetsAt))}, or add Nana credit to go on now.`; continue; }
      }
    }
    if (p.today < 1) {
      if (free) p.free++;
      why = "Nana-HR has read all she can today across #NotesApp. Carry on tomorrow: what she has read is kept.";
      continue;
    }
    p.today--;
    try {
      const done = await ask(s.apiKey);
      if (meter) await meterCharge(db, meter, done.usage, now).catch((e) => console.error("[shortlist] metering failed", e instanceof Error ? e.message : e));
      return done;
    } catch (e) {
      p.today++;
      if (free) p.free++;
      if (!(e instanceof AiDown)) throw e;
    }
  }
  throw new Stop(why);
}

// Reads the next batch. The screen calls it until nothing is left or it says why it stopped. `runId` is the screen's own, so a second
// person (or a second tab) can't read, and pay for, the same applications at the same time.
export async function runShortlist(db: Firestore, v: ShortlistViewer, kind: unknown, jobId: unknown, runId: unknown, deps: NanaDeps = realDeps()): Promise<RunResult> {
  const c = await open(db, v, kind, jobId);
  if (typeof runId !== "string" || !/^[A-Za-z0-9-]{8,60}$/.test(runId)) throw new ShortlistError("Start the shortlist again.");
  if (!c.ask.length) throw new ShortlistError("Add what you're looking for to the job first: Nana-HR checks applications against it.", 409);
  const started = Date.now();
  await db.runTransaction(async (t) => {
    const r = (await t.get(c.run)).data();
    if (r?.lease && r.lease !== runId && Number(r.leaseUntil) > started) throw new ShortlistError("Someone on your team is running this shortlist now. It shows here when it's done.", 409);
    t.set(c.run, { lease: runId, leaseUntil: started + LEASE_MS, orgUid: c.orgUid ?? "notesapp", lastRunAt: deps.now().toISOString(), lastRunBy: c.uid }, { merge: true });
  });
  const todo = waiting(c, await applications(db, c));
  const batch = todo.slice(0, BATCH);
  const now = deps.now(), month = `${USAGE}/${c.orgUid}_${monthOf(now)}`, day = `${USAGE}/day_${lagos(now).toISOString().slice(0, 10)}`;
  const p: Payer = { sources: [], tier: null, free: 0, today: 0 };
  let done = 0, stopped: string | undefined;
  try {
    p.sources = await aiCandidates(db, c.orgUid ?? c.uid);
    if (c.orgUid) p.tier = await memberTier(db, c.orgUid);
    if (batch.length && p.sources.some((x) => x.source === "platform")) {
      p.today = await take(db, day, batch.length, dailyLimit(), { day: day.slice(-10) });
      if (c.orgUid && p.tier && isFree(p.tier)) p.free = await take(db, month, batch.length, FREE_MONTHLY, { orgUid: c.orgUid, month: monthOf(now) });
    }
    if (!p.sources.length) throw new Stop("Nana-HR isn't available right now. Try again later.");
    const queue = [...batch];
    const worker = async () => {
      for (;;) {
        const x = queue[0];
        if (!x || stopped || Date.now() - started > BUDGET_MS) return;
        queue.shift();
        const { user, text } = shortlistPrompt(c.ask, { coverNote: String(x.a.coverNote ?? ""), city: String(x.a.city ?? ""), links: x.a.links }, [String(x.a.name ?? ""), String(x.a.username ?? "")]);
        try {
          const out = await read(db, c, p, deps, user);
          const at = deps.now().toISOString();
          // An answer she declined or that can't be read isn't held against anyone: a person reads that application.
          const check: NanaCheck = (!out.refused && parseCheck(out.text, c.ask, text, at, x.a.links?.length ?? 0)) || { at, items: [], why: "", unread: true };
          // Only if the application is still there and still theirs to be read (they may have withdrawn, or it moved on, meanwhile).
          await db.runTransaction(async (t) => {
            const cur = (await t.get(x.ref)).data();
            if (cur && cur.createdAt === x.a.createdAt && READABLE.includes(String(cur.status)) && mayRead(c.kind, cur)) t.update(x.ref, { shortlist: check });
          });
          done++;
        } catch (e) {
          if (e instanceof Stop) { stopped ??= e.message; return; }
          throw e;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, batch.length) }, worker));
  } catch (e) {
    if (e instanceof Stop) stopped = e.message; else throw e;
  } finally {
    const left = todo.length - done;
    await Promise.all([giveBack(db, day, p.today), giveBack(db, month, p.free)]).catch((e) => console.error("[shortlist] counts not given back", e instanceof Error ? e.message : e));
    await c.run.set({ leaseUntil: left && !stopped ? Date.now() + GAP_MS : 0 }, { merge: true }).catch(() => {});
  }
  return { read: done, left: todo.length - done, ...(stopped ? { stopped } : {}) };
}
