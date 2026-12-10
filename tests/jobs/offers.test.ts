// Offer letters and contracts (lib/job-offers.ts): the terms are checked, and the document says only what was entered.
// Run: npx -y tsx tests/jobs/offers.test.ts → "ALL OK".
import assert from "node:assert/strict";
import { JobsError } from "../../lib/jobs";
import { cleanAcceptName, cleanOfferTerms, offerDocument, offerExpired, offerKindFor } from "../../lib/job-offers";

const today = "2026-12-10";
const base = { kind: "employment", title: "Community manager", payNaira: "350000", payPeriod: "month", respondBy: "2026-12-17", signerName: "Ada Obi", signerTitle: "Head of People" };

assert.equal(offerKindFor("full_time"), "employment");
assert.equal(offerKindFor("contract"), "contract");
assert.equal(offerKindFor("volunteer"), "contract");

const t = cleanOfferTerms({ ...base, duties: "Run our member events\n\n  Grow the WhatsApp community  ", probationMonths: "3", noticeWeeks: 4, endDate: "2027-01-01" }, today);
assert.equal(t.payKobo, 35_000_000);
assert.deepEqual(t.duties, ["Run our member events", "Grow the WhatsApp community"]);
assert.equal(t.endDate, "", "an end date is for contracts only");
assert.equal(t.probationMonths, 3);

const bad = (b: Record<string, unknown>) => assert.throws(() => cleanOfferTerms({ ...base, ...b }, today), JobsError);
bad({ title: "" });
bad({ payNaira: "" }); // pay, or Unpaid
bad({ payNaira: "-5" });
bad({ respondBy: "" });
bad({ respondBy: "2026-12-09" }); // already passed
bad({ respondBy: "2026-13-40" });
bad({ signerName: "" });
bad({ probationMonths: 13 });
bad({ noticeWeeks: 2.5 });
bad({ kind: "contract", startDate: "2027-02-01", endDate: "2027-01-01" });
assert.equal(cleanOfferTerms({ ...base, payNaira: "", payPeriod: "none" }, today).payKobo, 0, "unpaid needs no amount");
assert.equal(cleanOfferTerms({ ...base, kind: "contract", probationMonths: 6 }, today).probationMonths, 0, "no probation in a contract");

// The document: what was entered, "to be agreed" for what wasn't, and nothing else
const d = offerDocument(t, { orgName: "Acme Ltd", rcNumber: "RC1234567", candidateName: "Bola Ade", date: today });
const text = d.sections.flatMap((s) => [s.heading, ...s.lines]).join("\n");
assert.equal(d.title, "Offer of employment");
assert.ok(text.includes("Dear Bola Ade,") && text.includes("Acme Ltd (RC1234567) is pleased to offer you employment as Community manager"));
assert.ok(text.includes("₦350,000 a month"));
assert.ok(text.includes("Start date: to be agreed") && text.includes("You'll report to: to be agreed"));
assert.ok(text.includes("Your first 3 months are a probation period.") && text.includes("4 weeks' written notice after probation"));
assert.ok(text.includes("by 17 December 2026") && text.includes("Signed for Acme Ltd: Ada Obi, Head of People."));
assert.ok(!text.includes("Benefits"), "no section for what wasn't given");
const c = offerDocument(cleanOfferTerms({ ...base, kind: "contract", payNaira: "500000", payPeriod: "project" }, today), { orgName: "Acme Ltd", candidateName: "Bola", date: today });
const ctext = c.sections.flatMap((s) => s.lines).join("\n");
assert.equal(c.title, "Contract for services");
assert.ok(ctext.includes("as an independent contractor and not as an employee") && ctext.includes("₦500,000 for the whole engagement") && ctext.includes("responsible for your own taxes"));

assert.equal(offerExpired({ status: "sent", terms: t }, "2026-12-17"), false, "the last day still counts");
assert.equal(offerExpired({ status: "sent", terms: t }, "2026-12-18"), true);
assert.equal(offerExpired({ status: "accepted", terms: t }, "2027-01-01"), false);
assert.equal(cleanAcceptName("  Bola   Ade "), "Bola Ade");
assert.throws(() => cleanAcceptName("Bo"), JobsError);
console.log("ALL OK");
