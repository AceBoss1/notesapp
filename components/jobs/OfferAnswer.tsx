"use client";

import { useState } from "react";
import { OfferLetter } from "./OfferLetter";
import { OFFER_KIND_LABEL, longDate, type JobOffer } from "@/lib/job-offers";

// The applicant's side of an offer (lib/job-offers.ts): read it, then accept by typing your full name, or decline with an optional reason.
export function OfferAnswer({ offer, onAnswer }: { offer: JobOffer; onAnswer: (b: { accept: boolean; name?: string; reason?: string }) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Lagos" });
  const lapsed = offer.status === "sent" && offer.terms.respondBy < today;
  const go = async (b: { accept: boolean; name?: string; reason?: string }) => { setBusy(true); await onAnswer(b); setBusy(false); };
  if (!offer.document) return null;
  return (
    <div className="mt-3">
      <p className="eyebrow">{OFFER_KIND_LABEL[offer.terms.kind]} from {offer.orgName}</p>
      {offer.status === "withdrawn" && <p className="mt-1 text-xs text-slate">{offer.orgName} withdrew this offer.</p>}
      {offer.status === "declined" && <p className="mt-1 text-xs text-slate">You declined this offer.</p>}
      {offer.status !== "withdrawn" && (
        <div className="mt-2"><OfferLetter doc={offer.document} orgName={offer.orgName} accepted={offer.status === "accepted" ? { name: offer.acceptedName ?? "", at: offer.respondedAt ?? "" } : undefined} /></div>
      )}
      {offer.status === "sent" && lapsed && <p className="mt-2 text-xs text-slate">This offer lapsed on {longDate(offer.terms.respondBy)}. Message {offer.orgName} below if you still want it.</p>}
      {offer.status === "sent" && !lapsed && (
        <div className="mt-3 rounded bg-paper p-3 text-xs">
          <p>Answer by {longDate(offer.terms.respondBy)}. Read every term first; message {offer.orgName} below if anything needs changing before you accept.</p>
          {!declining ? (
            <>
              <label className="mt-2 block">Type your full name to accept
                <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" />
              </label>
              <label className="mt-2 flex items-start gap-2"><input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5" />
                <span>I accept this {OFFER_KIND_LABEL[offer.terms.kind].toLowerCase()} from {offer.orgName} on the terms above.</span></label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button disabled={busy || !agree || name.trim().length < 3} onClick={() => void go({ accept: true, name })} className="rounded-full bg-crimson px-4 py-1.5 font-ui font-semibold text-paper disabled:opacity-50">Accept the offer</button>
                <button disabled={busy} onClick={() => setDeclining(true)} className="rounded-full border border-rule px-4 py-1.5 font-semibold">Decline</button>
              </div>
            </>
          ) : (
            <>
              <label className="mt-2 block">Why (optional; {offer.orgName} sees this)
                <textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 block w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" />
              </label>
              <div className="mt-2 flex flex-wrap gap-2">
                <button disabled={busy} onClick={() => { if (confirm("Decline this offer? You can't undo it here.")) void go({ accept: false, reason }); }} className="rounded-full bg-ink px-4 py-1.5 font-ui font-semibold text-paper">Decline the offer</button>
                <button disabled={busy} onClick={() => setDeclining(false)} className="rounded-full border border-rule px-4 py-1.5 font-semibold">Back</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
