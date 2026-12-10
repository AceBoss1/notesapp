"use client";

import { useState } from "react";
import { OfferLetter } from "./OfferLetter";
import { OFFER_KINDS, OFFER_KIND_LABEL, OFFER_PAY_LABEL, OFFER_PAY_PERIODS, OFFER_STATUS_LABEL, offerDocument, offerKindFor, type JobOffer, type OfferTerms } from "@/lib/job-offers";
import { WORK_MODE_LABEL, type Job } from "@/lib/jobs";

// The hiring team's offer letter or contract for one application (lib/job-offers.ts). Draft → Send → the applicant accepts or declines.
// A sent offer can't change: withdraw it, change it and send again.
const field = "mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson";
const lagosToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });

type Form = Record<keyof Omit<OfferTerms, "payKobo" | "duties" | "benefits">, string> & { payNaira: string; duties: string; benefits: string };
const toForm = (t: OfferTerms): Form => ({
  kind: t.kind, title: t.title, startDate: t.startDate, endDate: t.endDate, payNaira: t.payKobo ? String(t.payKobo / 100) : "", payPeriod: t.payPeriod,
  hoursPerWeek: t.hoursPerWeek ? String(t.hoursPerWeek) : "", workDays: t.workDays, location: t.location, reportsTo: t.reportsTo,
  probationMonths: t.probationMonths ? String(t.probationMonths) : "", noticeWeeks: t.noticeWeeks ? String(t.noticeWeeks) : "",
  duties: t.duties.join("\n"), benefits: t.benefits.join("\n"), otherTerms: t.otherTerms, respondBy: t.respondBy, signerName: t.signerName, signerTitle: t.signerTitle,
});

export function OfferEditor({ job, candidateName, offer, orgName, call }: {
  job: Job; candidateName: string; offer?: JobOffer; orgName: string;
  call: (action: "offerSave" | "offerSend" | "offerWithdraw", extra?: Record<string, unknown>) => Promise<boolean>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<Form>(() => offer ? toForm(offer.terms) : {
    kind: offerKindFor(job.type), title: job.title, startDate: "", endDate: "", payNaira: job.payMinKobo ? String(job.payMinKobo / 100) : "", payPeriod: job.payPeriod === "project" ? "project" : job.payPeriod ?? "month",
    hoursPerWeek: "", workDays: "", location: [WORK_MODE_LABEL[job.mode], job.city].filter(Boolean).join(", "), reportsTo: "", probationMonths: "", noticeWeeks: "",
    duties: job.responsibilities.join("\n"), benefits: "", otherTerms: "", respondBy: inDays(7), signerName: "", signerTitle: "",
  });
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const run = async (action: "offerSave" | "offerSend" | "offerWithdraw", extra?: Record<string, unknown>) => { setBusy(true); const ok = await call(action, extra); setBusy(false); return ok; };
  const editable = !offer || offer.status === "draft" || offer.status === "withdrawn" || offer.status === "declined";
  const contract = form.kind === "contract";
  // A preview from the form as it stands, so the team reads exactly what the applicant will get.
  const preview = (() => {
    try {
      return offerDocument({ ...form, kind: form.kind as OfferTerms["kind"], payPeriod: form.payPeriod as OfferTerms["payPeriod"], payKobo: Math.round(Number(form.payNaira || 0) * 100), hoursPerWeek: Number(form.hoursPerWeek || 0), probationMonths: contract ? 0 : Number(form.probationMonths || 0), noticeWeeks: Number(form.noticeWeeks || 0), duties: form.duties.split("\n").map((s) => s.trim()).filter(Boolean), benefits: form.benefits.split("\n").map((s) => s.trim()).filter(Boolean), endDate: contract ? form.endDate : "" }, { orgName, candidateName, date: lagosToday() });
    } catch { return null; }
  })();

  return (
    <div className="mt-3 rounded bg-paper p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="eyebrow">{offer ? `${OFFER_KIND_LABEL[offer.terms.kind]} · ${OFFER_STATUS_LABEL[offer.status]}` : "Offer letter or contract"}</p>
        {editable && <button type="button" onClick={() => setOpen(!open)} className="rounded-full border border-rule px-3 py-1 text-xs font-semibold">{open ? "Close" : offer ? "Change the offer" : "Write an offer"}</button>}
      </div>
      {offer?.status === "sent" && offer.document && (
        <div className="mt-2 text-xs">
          <p>Sent {offer.sentAt ? new Date(offer.sentAt).toLocaleDateString("en-GB") : ""}. {candidateName} can accept or decline until {offer.terms.respondBy}.</p>
          <button disabled={busy} onClick={() => { if (confirm("Withdraw this offer? The applicant is told.")) void run("offerWithdraw"); }} className="mt-1 rounded-full border border-rule px-3 py-1 font-semibold">Withdraw the offer</button>
        </div>
      )}
      {offer?.status === "accepted" && offer.document && <div className="mt-2"><OfferLetter doc={offer.document} orgName={offer.orgName} accepted={{ name: offer.acceptedName ?? "", at: offer.respondedAt ?? "" }} /></div>}
      {offer?.status === "declined" && <p className="mt-2 text-xs">{candidateName} declined{offer.declineReason ? `: "${offer.declineReason}"` : "."} You can change the offer and send it again.</p>}
      {offer?.status === "draft" && !open && (
        <button disabled={busy} onClick={() => { if (confirm(`Send this ${OFFER_KIND_LABEL[offer.terms.kind].toLowerCase()} to ${candidateName}? It can't be changed once sent, only withdrawn.`)) void run("offerSend"); }} className="mt-2 rounded-full bg-crimson px-4 py-1.5 font-ui text-xs font-semibold text-paper">Send to {candidateName}</button>
      )}
      {open && editable && (
        <form className="mt-3 grid gap-2 text-xs sm:grid-cols-2" onSubmit={async (e) => {
          e.preventDefault();
          if (await run("offerSave", { offer: form })) setOpen(false);
        }}>
          <label>Kind<select value={form.kind} onChange={set("kind")} className={field}>{OFFER_KINDS.map((k) => <option key={k} value={k}>{OFFER_KIND_LABEL[k]}</option>)}</select></label>
          <label>Job title<input required value={form.title} onChange={set("title")} className={field} /></label>
          <label>Start date (leave empty if still to agree)<input type="date" value={form.startDate} onChange={set("startDate")} className={field} /></label>
          {contract && <label>End date (optional)<input type="date" value={form.endDate} onChange={set("endDate")} className={field} /></label>}
          <label>{contract ? "Fee" : "Pay"} in naira<input inputMode="decimal" value={form.payNaira} disabled={form.payPeriod === "none"} onChange={set("payNaira")} className={field} /></label>
          <label>Per<select value={form.payPeriod} onChange={set("payPeriod")} className={field}>{OFFER_PAY_PERIODS.map((p) => <option key={p} value={p}>{OFFER_PAY_LABEL[p]}</option>)}</select></label>
          <label>Hours a week<input inputMode="numeric" value={form.hoursPerWeek} onChange={set("hoursPerWeek")} className={field} /></label>
          <label>Days (optional, e.g. Monday to Friday)<input value={form.workDays} onChange={set("workDays")} className={field} /></label>
          <label>Where they&apos;ll work<input value={form.location} onChange={set("location")} className={field} /></label>
          <label>Reports to<input value={form.reportsTo} onChange={set("reportsTo")} className={field} /></label>
          {!contract && <label>Probation in months (0 for none)<input inputMode="numeric" value={form.probationMonths} onChange={set("probationMonths")} className={field} /></label>}
          <label>Notice in weeks<input inputMode="numeric" value={form.noticeWeeks} onChange={set("noticeWeeks")} className={field} /></label>
          <label className="sm:col-span-2">{contract ? "The work" : "What they'll do"}, one per line<textarea rows={4} value={form.duties} onChange={set("duties")} className={field} /></label>
          <label className="sm:col-span-2">Benefits, one per line (optional)<textarea rows={3} value={form.benefits} onChange={set("benefits")} className={field} /></label>
          <label className="sm:col-span-2">Other terms (optional)<textarea rows={3} value={form.otherTerms} onChange={set("otherTerms")} className={field} /></label>
          <label>Last day to accept<input required type="date" min={lagosToday()} value={form.respondBy} onChange={set("respondBy")} className={field} /></label>
          <span />
          <label>Signed for {orgName} by<input required value={form.signerName} onChange={set("signerName")} className={field} /></label>
          <label>Their title<input required value={form.signerTitle} onChange={set("signerTitle")} className={field} /></label>
          {preview && <div className="sm:col-span-2"><p className="eyebrow mt-2">What {candidateName} will read</p><OfferLetter doc={preview} orgName={orgName} /></div>}
          <p className="text-[11px] text-slate sm:col-span-2">#NotesApp writes the letter only from what you enter, and anything you leave out says &quot;to be agreed&quot;. It isn&apos;t legal advice: have your terms checked if you&apos;re unsure they meet the Labour Act or your own policies.</p>
          <button disabled={busy} className="w-fit rounded-full bg-crimson px-4 py-1.5 font-ui text-xs font-semibold text-paper disabled:opacity-50">Save the draft</button>
        </form>
      )}
    </div>
  );
}
