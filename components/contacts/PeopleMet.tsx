"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { useMember } from "@/lib/member-client";
import { api } from "@/lib/moments-client";
import { CC_PATH } from "@/lib/contact-card";
import { NOTE_MAX, WHERE_WORDS, metWhen, type CardTotals, type MetPerson } from "@/lib/card-contacts";
import { ContactCardFace } from "@/components/messages/ContactCardMessage";

// My account → People I've met (app/(main)/profile/contacts): your card's counts for the last 30 days, then everyone you've exchanged
// contacts with (lib/card-contacts.ts), each as their card, with when and how you met, a note of your own, and Remove.
export default function PeopleMet() {
  const { user, profile } = useMember();
  const [people, setPeople] = useState<MetPerson[] | null>(null);
  const [stats, setStats] = useState<CardTotals | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!user) return;
    api<{ people: MetPerson[]; stats: CardTotals }>("/api/cc/contacts")
      .then((r) => { setPeople(r.people); setStats(r.stats); })
      .catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load your list."));
  }, [user]);

  if (user === null) return <p className="text-sm text-slate"><Link href="/login?next=/profile/contacts" className="text-crimson underline">Sign in</Link> to see the people you&apos;ve met.</p>;
  if (err) return <p className="text-sm text-crimson">{err}</p>;
  if (!people || !stats) return <p className="text-sm text-slate">Loading…</p>;

  const forget = async (uid: string) => {
    const was = people;
    setPeople(people.filter((p) => p.uid !== uid));
    try { await api("/api/cc/contacts", { body: { action: "forget", uid } }); } catch (e) { setPeople(was); setErr(e instanceof Error ? e.message : "Couldn't remove them."); }
  };
  const mine = profile?.username ? `${CC_PATH}/${profile.username}` : "";

  return (
    <div className="grid gap-8">
      <section aria-labelledby="cc-stats" className="rounded-2xl border border-rule bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="cc-stats" className="font-ui text-sm font-semibold text-ink">Your card, last {stats.days} days</h2>
          {mine && <Link href={mine} className="text-sm text-crimson underline underline-offset-2">Open your digital card</Link>}
        </div>
        <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Opens" value={stats.opens} strong />
          <Stat label="From the QR code" value={stats.open.qr} />
          <Stat label="From an NFC tap" value={stats.open.nfc} />
          <Stat label="From a link" value={stats.open.link} />
          <Stat label="Saved to contacts" value={stats.saves} />
          <Stat label="Contacts exchanged" value={stats.exchanges} />
        </dl>
        <p className="mt-3 text-xs text-slate">Each visitor is counted once a day; your own visits aren&apos;t counted.</p>
      </section>

      <section aria-labelledby="cc-met">
        <h2 id="cc-met" className="font-ui text-sm font-semibold text-ink">People I&apos;ve met <span className="font-normal text-slate">({people.length})</span></h2>
        {!people.length ? (
          <p className="mt-3 rounded-2xl border border-dashed border-rule bg-card p-5 text-sm text-slate">
            Nobody yet. When someone opens your digital card and taps Exchange contacts, or you do on theirs, you both show here.
          </p>
        ) : (
          <ul className="mt-3 grid gap-6 md:grid-cols-2">
            {people.map((p) => <Person key={p.uid} p={p} onForget={() => forget(p.uid)} />)}
          </ul>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className={`rounded-xl px-3 py-2.5 ${strong ? "bg-crimson text-white" : "bg-paper ring-1 ring-rule"}`}>
      <dt className={`font-ui text-[11px] ${strong ? "text-white/85" : "text-slate"}`}>{label}</dt>
      <dd className={`font-display text-2xl leading-tight ${strong ? "" : "text-ink"}`}>{value.toLocaleString("en-NG")}</dd>
    </div>
  );
}

function Person({ p, onForget }: { p: MetPerson; onForget: () => void }) {
  const [note, setNote] = useState(p.note ?? "");
  const [saved, setSaved] = useState(p.note ?? "");
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const saveNote = async () => {
    try { const r = await api<{ note: string }>("/api/cc/contacts", { body: { action: "note", uid: p.uid, note } }); setSaved(r.note); setNote(r.note); setEditing(false); } catch { /* keep editing */ }
  };
  return (
    <li className="flex flex-col items-start gap-2">
      {p.card
        ? <div className="w-full max-w-[340px]"><ContactCardFace card={p.card} /></div>
        : <p className="w-full max-w-[340px] rounded-2xl border border-dashed border-rule bg-card px-4 py-6 text-sm italic text-slate">This card isn&apos;t available any more.</p>}
      <p className="text-xs text-slate"><span className="font-semibold text-ink">{metWhen(p.at)}</span> · {WHERE_WORDS[p.where] ?? WHERE_WORDS.card}</p>
      {editing ? (
        <div className="flex w-full max-w-[340px] gap-2">
          <input value={note} maxLength={NOTE_MAX} onChange={(e) => setNote(e.target.value)} placeholder="Where you met, what you talked about" aria-label="Your note"
            className="min-w-0 flex-1 rounded-xl border border-rule bg-card px-3 py-1.5 text-sm outline-none focus:border-crimson" />
          <button type="button" onClick={saveNote} className="btn-primary px-3 py-1.5 text-xs">Save</button>
        </div>
      ) : saved ? <p className="max-w-[340px] text-sm text-ink">{saved}</p> : null}
      <div className="flex gap-3 text-xs">
        {!editing && <button type="button" onClick={() => setEditing(true)} className="text-crimson underline underline-offset-2">{saved ? "Edit note" : "Add a note"}</button>}
        {sure
          ? <><button type="button" onClick={onForget} className="font-semibold text-crimson underline underline-offset-2">Remove from my list</button><button type="button" onClick={() => setSure(false)} className="text-slate underline">Keep</button></>
          : <button type="button" onClick={() => setSure(true)} className="text-slate underline underline-offset-2">Delete</button>}
      </div>
    </li>
  );
}
