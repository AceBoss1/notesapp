"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useRouter } from "next/navigation";
import { onAuthStateChanged, User } from "firebase/auth";
import { collection, getDocs, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { formatNaira, formatSlot, type SessionPlace } from "@/lib/booking-time";
import { PAYOUT_HOLD_HOURS, RESCHEDULE_MAX, RESCHEDULE_MAX_DAYS, RESCHEDULE_MIN_HOURS, canReschedule, refundFraction } from "@/lib/cancellation";
import { sessionEnd } from "@/lib/booking-time";
import PageHero from "@/components/PageHero";
import MonthCalendar from "@/components/MonthCalendar";
import MyCommission from "@/components/MyCommission";

type Booking = {
  reference: string;
  username: string;
  date: string;
  slot: string;
  minutes: number;
  amountKobo: number;
  startsAt: string;
  status: string;
  clientUid: string;
  clientEmail: string;
  publisherUid: string;
  refundKobo?: number;
  rescheduleCount?: number;
  reportedProblem?: { reason: string; at: string };
  where?: SessionPlace; // in person or online (lib/booking-time.ts), fixed when it was booked
};

const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmed",
  cancelling: "Cancelling…",
  cancelled_by_client: "Cancelled by client",
  cancelled_by_publisher: "Cancelled by publisher",
  refunded: "Refunded",
};

// The booking policy as three cards (lib/cancellation.ts; Moda user dashboard redesign): cancelling with its three refunds, rescheduling,
// and when the publisher is paid.
function Policy() {
  const refunds = [
    { when: "48+ hours before", cls: "text-green-700", f: refundFraction(48, "client") },
    { when: "24–48 hours before", cls: "text-amber-700", f: refundFraction(24, "client") },
    { when: "Under 24 hours", cls: "text-red-700", f: refundFraction(0, "client") },
  ];
  const card = "rounded-[14px] border border-rule bg-card p-5";
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className={`${card} md:col-span-3 lg:col-span-1`}>
        <h2 className="font-ui text-base font-semibold text-ink">Cancelling</h2>
        <ul className="mt-3 space-y-2 font-ui text-sm">
          {refunds.map((r) => <li key={r.when} className="flex items-center justify-between gap-3 rounded-[10px] bg-paper px-3 py-2.5"><span className="text-ink">{r.when}</span><b className={r.cls}>{r.f === 1 ? "Full refund" : r.f === 0 ? "No refund" : `${Math.round(r.f * 100)}% refund`}</b></li>)}
        </ul>
        <p className="mt-3 text-sm text-slate">If the publisher cancels, you always get a full refund.</p>
      </div>
      <div className={card}>
        <h2 className="font-ui text-base font-semibold text-ink">Rescheduling</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate">You can reschedule free up to {RESCHEDULE_MAX} times, at least {RESCHEDULE_MIN_HOURS} hours before the session, to another open time (within {RESCHEDULE_MAX_DAYS} days); inside {RESCHEDULE_MIN_HOURS} hours a session can only be cancelled.</p>
      </div>
      <div className={card}>
        <h2 className="font-ui text-base font-semibold text-ink">Payouts</h2>
        <p className="mt-3 text-sm leading-relaxed text-slate">The publisher is paid automatically {PAYOUT_HOLD_HOURS} hours after the session ends; if something went wrong, report it within that time and we&apos;ll review before any payout.</p>
      </div>
    </div>
  );
}

export default function BookingsPage() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [bookings, setBookings] = useState<Booking[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  // Inline forms live here (not in Row, which is re-created on every render).
  const [rs, setRs] = useState<{ reference: string; date: string; slots: string[] | null; slot: string | null } | null>(null);
  const [rep, setRep] = useState<{ reference: string; reason: string } | null>(null);

  async function load(u: User) {
    const [asClient, asPublisher] = await Promise.all([
      getDocs(query(collection(db, "bookings"), where("clientUid", "==", u.uid))),
      getDocs(query(collection(db, "bookings"), where("publisherUid", "==", u.uid))),
    ]);
    const map = new Map<string, Booking>();
    [...asClient.docs, ...asPublisher.docs].forEach((d) => map.set(d.id, d.data() as Booking));
    setBookings([...map.values()].sort((a, b) => b.startsAt.localeCompare(a.startsAt)));
  }

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        if (!u) return router.replace("/login");
        setUser(u);
        load(u).catch((e) => setError(e.message));
      }),
    [router]
  );

  async function cancel(b: Booking) {
    if (!user) return;
    const by = b.publisherUid === user.uid ? "publisher" : "client";
    const hours = (new Date(b.startsAt).getTime() - Date.now()) / 3_600_000;
    const refund = Math.floor(b.amountKobo * refundFraction(hours, by));
    const msg =
      by === "publisher"
        ? `Cancel this session? The client will be refunded ${formatNaira(b.amountKobo)} in full.`
        : refund === b.amountKobo
        ? `Cancel this session? You'll be refunded ${formatNaira(refund)} in full.`
        : refund > 0
        ? `Cancel this session? Under the policy you'll be refunded ${formatNaira(refund)} of ${formatNaira(b.amountKobo)}.`
        : "Cancel this session? It's inside 24 hours, so no refund applies.";
    if (!confirm(msg)) return;
    setBusy(b.reference);
    setError("");
    try {
      const res = await fetch("/api/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify({ reference: b.reference }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Couldn't cancel");
      await load(user);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't cancel");
    } finally {
      setBusy(null);
    }
  }

  async function pickDate(b: Booking, date: string) {
    setRs({ reference: b.reference, date, slots: null, slot: null });
    if (!date) return;
    try {
      const j = await (await fetch(`/api/booking/slots?username=${encodeURIComponent(b.username)}&date=${date}`)).json();
      setRs((cur) => (cur && cur.reference === b.reference && cur.date === date ? { ...cur, slots: j.slots ?? [] } : cur));
    } catch {
      setRs((cur) => (cur ? { ...cur, slots: [] } : cur));
    }
  }

  async function post(path: string, body: Record<string, unknown>, ref: string, fail: string) {
    if (!user) return;
    setBusy(ref);
    setError("");
    try {
      const res = await fetch(path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || fail);
      setRs(null);
      setRep(null);
      await load(user);
    } catch (e) {
      setError(e instanceof Error ? e.message : fail);
    } finally {
      setBusy(null);
    }
  }

  if (!user || bookings === null) {
    return <div className="px-6 py-24 text-center text-slate">{error || "Loading…"}</div>;
  }

  const now = Date.now();
  const upcoming = bookings.filter((b) => b.status === "confirmed" && new Date(b.startsAt).getTime() > now);
  const rest = bookings.filter((b) => !upcoming.includes(b));

  function Row({ b, canCancel }: { b: Booking; canCancel: boolean }) {
    const isClient = b.clientUid === user!.uid;
    const mine = b.publisherUid === user!.uid ? "As publisher" : "As client";
    const hoursBefore = (new Date(b.startsAt).getTime() - now) / 3_600_000;
    const used = b.rescheduleCount || 0;
    const mayMove = canCancel && isClient && canReschedule(hoursBefore, used);
    const endedAt = sessionEnd(b.date, b.slot, b.minutes).getTime();
    const mayReport = isClient && b.status === "confirmed" && !b.reportedProblem && endedAt <= now && now <= endedAt + PAYOUT_HOLD_HOURS * 3_600_000;
    const tomorrow = new Date(now + 86_400_000).toISOString().slice(0, 10);
    return (
      <li className="flex flex-col gap-3 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-ui text-sm font-semibold text-ink">
            {b.date} · {formatSlot(b.slot)} · {b.minutes} min
          </p>
          <p className="text-xs text-slate">
            {mine} · <Link href={`/u/${b.username}`} className="underline">@{b.username}</Link>
            {b.publisherUid === user!.uid && ` · client ${b.clientEmail}`} · {formatNaira(b.amountKobo)}
          </p>
          {b.where && (
            <p className="mt-1 text-xs text-ink">
              {b.where.mode === "in_person" ? `📍 ${[b.where.place, b.where.city, b.where.state].filter(Boolean).join(", ")}`
                : b.where.online === "link" && b.where.link ? <>💻 <a href={b.where.link} target="_blank" rel="noopener noreferrer" className="text-crimson underline">Join online</a></>
                : <>💻 A call on #NotesApp: <Link href={`/messages/${[b.clientUid, b.publisherUid].sort().join("_")}`} className="text-crimson underline">open the conversation</Link> at the time (from 15 minutes before)</>}
            </p>
          )}
          <p className="mt-1 text-xs text-slate">
            {STATUS_LABEL[b.status] || b.status}
            {b.refundKobo ? ` · refunded ${formatNaira(b.refundKobo)}` : ""}
            {b.status === "confirmed" && new Date(b.startsAt).getTime() <= now ? " · completed" : ""}
            {b.reportedProblem ? " · problem reported — payout paused while we review" : ""}
            {used > 0 ? ` · rescheduled ${used}×` : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
        {mayMove && (
          <button onClick={() => setRs(rs?.reference === b.reference ? null : { reference: b.reference, date: "", slots: null, slot: null })} className="rounded-full border border-rule px-4 py-1.5 text-xs hover:border-crimson hover:text-crimson">
            Reschedule
          </button>
        )}
        {mayReport && (
          <button onClick={() => setRep(rep?.reference === b.reference ? null : { reference: b.reference, reason: "" })} className="rounded-full border border-rule px-4 py-1.5 text-xs hover:border-crimson hover:text-crimson">
            Report a problem
          </button>
        )}
        {canCancel && (
          <button
            onClick={() => cancel(b)}
            disabled={busy === b.reference}
            className="rounded-full border border-rule px-4 py-1.5 text-xs hover:border-crimson hover:text-crimson disabled:opacity-40"
          >
            {busy === b.reference ? "Working…" : "Cancel session"}
          </button>
        )}
        </div>
        </div>
        {rs?.reference === b.reference && (
          <div className="rounded-xl2 border border-rule bg-paper p-4 text-sm">
            <p className="font-ui font-semibold text-ink">Pick a new time ({RESCHEDULE_MAX - used} reschedule{RESCHEDULE_MAX - used === 1 ? "" : "s"} left, free)</p>
            <MonthCalendar value={rs.date} min={tomorrow} onChange={(d) => pickDate(b, d)} label="New date" className="mt-2 max-w-sm" />
            {rs.date && rs.slots && rs.slots.length === 0 && <p className="mt-2 text-xs text-slate">No open times that day — try another.</p>}
            {rs.slots && rs.slots.length > 0 && (
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {rs.slots.map((sl) => (
                  <button key={sl} onClick={() => setRs({ ...rs, slot: sl })} className={`rounded-xl2 border px-3 py-2 text-sm font-semibold ${rs.slot === sl ? "border-crimson bg-crimson text-paper" : "border-rule text-ink hover:border-crimson"}`}>{formatSlot(sl)}</button>
                ))}
              </div>
            )}
            {rs.slot && (
              <button disabled={busy === b.reference} onClick={() => post("/api/bookings/reschedule", { reference: b.reference, date: rs.date, slot: rs.slot }, b.reference, "Couldn't reschedule")} className="btn-primary mt-3 !px-4 !py-2 text-xs">
                {busy === b.reference ? "Moving…" : `Move to ${rs.date} · ${formatSlot(rs.slot)}`}
              </button>
            )}
            <p className="mt-2 text-xs text-slate">Times are in Lagos time (WAT). Cancelling the new time follows the refund policy above.</p>
          </div>
        )}
        {rep?.reference === b.reference && (
          <div className="rounded-xl2 border border-rule bg-paper p-4 text-sm">
            <p className="font-ui font-semibold text-ink">What went wrong?</p>
            <textarea value={rep.reason} onChange={(e) => setRep({ ...rep, reason: e.target.value })} rows={3} className="mt-2 w-full border border-rule bg-card px-3 py-2 text-sm" placeholder="e.g. the publisher didn't show up" />
            <button disabled={busy === b.reference || rep.reason.trim().length < 10} onClick={() => post("/api/bookings/report", { reference: b.reference, reason: rep.reason }, b.reference, "Couldn't send your report")} className="btn-primary mt-2 !px-4 !py-2 text-xs">Send to #NotesApp</button>
            <p className="mt-2 text-xs text-slate">This pauses the publisher&apos;s payout while we look into it. You can report within {PAYOUT_HOLD_HOURS} hours of the session ending.</p>
          </div>
        )}
      </li>
    );
  }

  return (
    <>
      <PageHero compact max="max-w-4xl" eyebrow="Your sessions" title={<>Bookings</>} />
      <section className="mx-auto max-w-4xl px-4 py-6 sm:px-6 lg:px-8">
      <Policy />
      {/* Publishers only (it renders nothing for someone who can't publish): what comes off the sessions they're booked for. */}
      <MyCommission kind="session" className="mt-4 rounded-[14px] bg-crimson-bright/10 px-4 py-3.5 text-sm leading-relaxed text-ink [&_a]:font-semibold [&_a]:text-crimson-bright" extra="Sessions already booked keep the rate they were booked at. See Rates & payouts for your earnings." />
      {error && <p className="mt-4 text-sm text-crimson">{error}</p>}

      <h2 className="mt-10 font-display text-xl">Upcoming</h2>
      {upcoming.length === 0 ? (
        <p className="mt-3 text-sm text-slate">Nothing scheduled.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule">{upcoming.map((b) => <Row key={b.reference} b={b} canCancel />)}</ul>
      )}

      <h2 className="mt-10 font-display text-xl">Past &amp; cancelled</h2>
      {rest.length === 0 ? (
        <p className="mt-3 text-sm text-slate">No history yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-rule">{rest.map((b) => <Row key={b.reference} b={b} canCancel={false} />)}</ul>
      )}
    </section>
    </>
  );
}
