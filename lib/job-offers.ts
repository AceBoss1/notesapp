import { JobsError, type JobType } from "./jobs";

// Offer letters and contracts on Notes Jobs (owner, 10 Dec 2026: NotesApp should back "send offers, offer letters and contracts").
// The hiring team fills in the terms; #NotesApp writes the document from them, in plain words, with nothing invented: a term that
// wasn't given says so ("to be agreed") instead of being guessed. The firm sends it, the applicant reads it on Your job search and
// accepts by typing their full name, or declines. Accepting marks the application Hired (and invites them to the team as staff).
// The document is fixed when it is sent, so what was accepted is what was sent. It is not legal advice: the firm is told to have its
// own terms checked, and the help article says so.

export const OFFER_KINDS = ["employment", "contract"] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];
export const OFFER_KIND_LABEL: Record<OfferKind, string> = { employment: "Offer of employment", contract: "Contract for services" };
// Contract and volunteer jobs start as a contract for services; the rest as an offer of employment. The firm can switch.
export const offerKindFor = (t: JobType): OfferKind => (t === "contract" || t === "volunteer" ? "contract" : "employment");

export const OFFER_PAY_PERIODS = ["month", "year", "day", "hour", "project", "none"] as const;
export type OfferPayPeriod = (typeof OFFER_PAY_PERIODS)[number];
export const OFFER_PAY_LABEL: Record<OfferPayPeriod, string> = { month: "a month", year: "a year", day: "a day", hour: "an hour", project: "for the whole engagement", none: "Unpaid" };

export const OFFER_STATUSES = ["draft", "sent", "accepted", "declined", "withdrawn"] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];
export const OFFER_STATUS_LABEL: Record<OfferStatus, string> = { draft: "Draft", sent: "Sent, waiting for an answer", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn" };

export const OFFER_LINES_MAX = 15;
export const OFFER_LINE_MAX = 300;
export const OFFER_TEXT_MAX = 3000;
export const ACCEPT_NAME_MIN = 3;

export type OfferTerms = {
  kind: OfferKind;
  title: string;
  startDate: string; // YYYY-MM-DD, or "" when still to be agreed
  endDate: string; // a contract's end, "" for none
  payKobo: number; // 0 with payPeriod "none" for unpaid
  payPeriod: OfferPayPeriod;
  hoursPerWeek: number; // 0 = not stated
  workDays: string;
  location: string;
  reportsTo: string;
  probationMonths: number; // employment only, 0–12
  noticeWeeks: number; // 0–26, 0 = not stated
  duties: string[];
  benefits: string[];
  otherTerms: string;
  respondBy: string; // YYYY-MM-DD: the last day to accept
  signerName: string; // who signs for the organisation
  signerTitle: string;
};

export type JobOffer = {
  id: string; // the application's id
  applicationId: string; jobId: string; jobTitle: string; orgUid: string; orgName: string; uid: string; candidateName: string;
  status: OfferStatus; terms: OfferTerms;
  document?: OfferDocument; // fixed when sent
  createdAt: string; updatedAt: string; updatedBy: string;
  sentAt?: string; sentBy?: string; respondedAt?: string; acceptedName?: string; declineReason?: string; withdrawnAt?: string;
};

export type OfferDocument = { title: string; date: string; sections: { heading: string; lines: string[] }[] };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown, max: number) => String(v ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
const line = (v: unknown) => str(v, OFFER_LINE_MAX).replace(/\s+/g, " ");
const lines = (v: unknown) => (Array.isArray(v) ? v : typeof v === "string" ? v.split("\n") : []).map(line).filter(Boolean).slice(0, OFFER_LINES_MAX);
const whole = (v: unknown, min: number, max: number, what: string) => {
  if (v === undefined || v === null || v === "") return 0;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw new JobsError(`${what} must be a whole number from ${min} to ${max}.`);
  return n;
};
const day = (v: unknown, what: string) => {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (!DAY.test(s) || Number.isNaN(Date.parse(`${s}T00:00:00Z`))) throw new JobsError(`Choose a date for ${what}.`);
  return s;
};

// The terms as the hiring team entered them, checked. `today` is Lagos's date (YYYY-MM-DD).
export function cleanOfferTerms(b: Record<string, unknown>, today: string): OfferTerms {
  const kind = (OFFER_KINDS as readonly string[]).includes(String(b.kind)) ? (b.kind as OfferKind) : "employment";
  const title = line(b.title);
  if (title.length < 2) throw new JobsError("Give the job title for the offer.");
  const payPeriod = (OFFER_PAY_PERIODS as readonly string[]).includes(String(b.payPeriod)) ? (b.payPeriod as OfferPayPeriod) : "month";
  const naira = b.payNaira === undefined || b.payNaira === "" ? 0 : Number(b.payNaira);
  if (!Number.isFinite(naira) || naira < 0 || naira > 1e12) throw new JobsError("Enter the pay in naira.");
  const payKobo = payPeriod === "none" ? 0 : Math.round(naira * 100);
  if (payPeriod !== "none" && payKobo <= 0) throw new JobsError("Enter the pay, or choose Unpaid.");
  const startDate = day(b.startDate, "the start");
  const endDate = kind === "contract" ? day(b.endDate, "the end") : "";
  if (startDate && endDate && endDate < startDate) throw new JobsError("The end date is before the start date.");
  const respondBy = day(b.respondBy, "the last day to accept");
  if (!respondBy) throw new JobsError("Choose the last day they can accept.");
  if (respondBy < today) throw new JobsError("The last day to accept has already passed.");
  const signerName = line(b.signerName), signerTitle = line(b.signerTitle);
  if (signerName.length < 2 || signerTitle.length < 2) throw new JobsError("Say who signs for the organisation, and their title.");
  return {
    kind, title, startDate, endDate, payKobo, payPeriod,
    hoursPerWeek: whole(b.hoursPerWeek, 0, 80, "Hours a week"),
    workDays: line(b.workDays), location: line(b.location), reportsTo: line(b.reportsTo),
    probationMonths: kind === "employment" ? whole(b.probationMonths, 0, 12, "Probation") : 0,
    noticeWeeks: whole(b.noticeWeeks, 0, 26, "Notice"),
    duties: lines(b.duties), benefits: lines(b.benefits), otherTerms: str(b.otherTerms, OFFER_TEXT_MAX),
    respondBy, signerName, signerTitle,
  };
}

const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: kobo % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const longDate = (d: string) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }) : "");
const OPEN = "to be agreed";
export const payText = (t: Pick<OfferTerms, "payKobo" | "payPeriod">) => (t.payPeriod === "none" ? "This role is unpaid." : `${naira(t.payKobo)} ${OFFER_PAY_LABEL[t.payPeriod]}, before any tax and deductions the law requires.`);

// The document the applicant reads, written from the terms only.
export function offerDocument(t: OfferTerms, ctx: { orgName: string; rcNumber?: string; candidateName: string; date: string }): OfferDocument {
  const org = ctx.rcNumber ? `${ctx.orgName} (${ctx.rcNumber})` : ctx.orgName;
  const employ = t.kind === "employment";
  const sections: OfferDocument["sections"] = [];
  sections.push({ heading: "", lines: [
    `Dear ${ctx.candidateName},`,
    employ
      ? `${org} is pleased to offer you employment as ${t.title}, on the terms below.`
      : `${org} would like to engage you as ${t.title}, as an independent contractor and not as an employee, on the terms below.`,
  ] });
  sections.push({ heading: "The role", lines: [
    `Title: ${t.title}`,
    `Start date: ${t.startDate ? longDate(t.startDate) : OPEN}`,
    ...(employ ? [] : [`End date: ${t.endDate ? longDate(t.endDate) : "none set; either side can end it with the notice below"}`]),
    `Where you'll work: ${t.location || OPEN}`,
    `You'll report to: ${t.reportsTo || OPEN}`,
    `Hours: ${t.hoursPerWeek ? `${t.hoursPerWeek} hours a week` : OPEN}${t.workDays ? `, ${t.workDays}` : ""}`,
  ] });
  if (t.duties.length) sections.push({ heading: employ ? "What you'll do" : "The work", lines: t.duties });
  sections.push({ heading: employ ? "Pay" : "Fees", lines: [payText(t), ...(employ ? [] : ["As an independent contractor you are responsible for your own taxes unless the law says otherwise."])] });
  if (t.benefits.length) sections.push({ heading: "Benefits", lines: t.benefits });
  const ending: string[] = [];
  if (employ && t.probationMonths) ending.push(`Your first ${t.probationMonths} month${t.probationMonths === 1 ? "" : "s"} are a probation period.`);
  ending.push(t.noticeWeeks ? `Either side can end this ${employ ? "employment" : "contract"} with ${t.noticeWeeks} week${t.noticeWeeks === 1 ? "" : "s"}' written notice${employ && t.probationMonths ? " after probation" : ""}.` : `Notice to end this ${employ ? "employment" : "contract"}: ${OPEN}.`);
  sections.push({ heading: "Probation and notice", lines: ending });
  if (t.otherTerms) sections.push({ heading: "Other terms", lines: t.otherTerms.split("\n").map((s) => s.trim()).filter(Boolean) });
  sections.push({ heading: "Accepting", lines: [
    `Please accept or decline by ${longDate(t.respondBy)} on #NotesApp. After that day this offer lapses.`,
    `Signed for ${ctx.orgName}: ${t.signerName}, ${t.signerTitle}.`,
  ] });
  return { title: OFFER_KIND_LABEL[t.kind], date: ctx.date, sections };
}

export const offerExpired = (o: Pick<JobOffer, "status" | "terms">, today: string) => o.status === "sent" && o.terms.respondBy < today;

// What the applicant types to accept: their full name, as they want it on the record.
export function cleanAcceptName(v: unknown): string {
  const n = line(v);
  if (n.length < ACCEPT_NAME_MIN) throw new JobsError("Type your full name to accept.");
  return n;
}
