"use client";
// Ad match (lib/ad-match.ts): spend on boosts and adverts, and what you paid comes back as Bonus Credits to boost again.
// - AdMatchOffer: the offer on /boost and /advertise (claim it, or how far along you are once claimed).
// - AdMatchWallet: the wallet's card: matched so far, days left, and each boost or advert that came back.
import { useCallback, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { auth } from "@/lib/firebase";
import { nairaOf } from "@/lib/wallet";
import { daysLeft, leftToMatch, type AdMatchClaim } from "@/lib/ad-match";

type Line = { reference: string; kind: "boost" | "ad"; title: string; matchKobo: number; paidKobo: number; at: string; expiresAt?: string; bonusKobo: number };
export type AdMatchData = {
  offer: { open: boolean; capKobo: number; spendDays: number; bonusDays: number; endsOn: string; who: "all" | "new" };
  eligible: boolean;
  claim: AdMatchClaim | null;
  matches: Line[];
};

const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

function useAdMatch() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [data, setData] = useState<AdMatchData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => onAuthStateChanged(auth, setUser), []);
  const load = useCallback(async (u: User | null) => {
    const r = await fetch("/api/ad-match", { headers: u ? { Authorization: `Bearer ${await u.getIdToken()}` } : {}, cache: "no-store" }).catch(() => null);
    if (r?.ok) setData(await r.json());
  }, []);
  useEffect(() => { if (user !== undefined) void load(user); }, [user, load]);
  async function claim() {
    if (!user) return;
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/ad-match", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${await user.getIdToken()}` }, body: JSON.stringify({ action: "claim" }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || "Couldn't claim it.");
      setData(j);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't claim it."); }
    setBusy(false);
  }
  return { user, data, error, busy, claim };
}

function Progress({ c }: { c: AdMatchClaim }) {
  const pct = Math.min(100, Math.round((c.matchedKobo / Math.max(1, c.capKobo)) * 100));
  const spendOpen = Date.parse(c.spendUntil) > Date.now() && !c.doneAt;
  return (
    <div data-ad-match-progress>
      <p className="text-sm text-ink"><span className="mr-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900">🎯 Ad match</span>
        <b>{nairaOf(c.matchedKobo)}</b> of {nairaOf(c.capKobo)} matched{spendOpen ? <> · {daysLeft(c.spendUntil)} days left</> : ""}</p>
      <div className="mt-2 h-3 overflow-hidden rounded-full bg-rule/60"><i className="block h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300" style={{ width: `${pct}%` }} /></div>
      <p className="mt-1 text-[11px] text-slate">
        {c.doneAt ? "Done: you got the most back. Your Bonus Credits still work until they end."
          : spendOpen ? <>{nairaOf(leftToMatch(c))} more can still be matched: pay for boosts and adverts by {day(c.spendUntil)}. Each one comes back when it finishes.</>
          : <>Your {Math.round((Date.parse(c.spendUntil) - Date.parse(c.claimedAt)) / 86_400_000)} days to spend ended on {day(c.spendUntil)}. Boosts and adverts paid before then still come back when they finish.</>}
      </p>
    </div>
  );
}

export default function AdMatchOffer({ where }: { where: "boost" | "advertise" }) {
  const { user, data, error, busy, claim } = useAdMatch();
  if (!data) return null;
  const { offer, claim: c } = data;
  if (!c && (!offer.open || !data.eligible)) return null;
  return (
    <div className="overflow-hidden rounded-3xl border border-rule bg-card shadow-sm" data-ad-match-offer>
      <div className="bg-gradient-to-br from-crimson-deep via-crimson to-[#b3123f] px-5 py-5 text-white sm:px-7">
        <p className="font-ui text-[11px] font-bold uppercase tracking-widest opacity-85">Ad match · New on #NotesApp</p>
        <p className="mt-1 font-display text-2xl font-bold leading-tight sm:text-3xl">Spend it on boosts, get it back</p>
        <p className="mt-1 font-display text-3xl font-bold text-amber-300 sm:text-4xl">Up to {nairaOf(c?.capKobo ?? offer.capKobo)}</p>
        <p className="text-sm opacity-90">back as Bonus Credits, to boost your best content again.</p>
      </div>
      <div className="px-5 py-4 text-sm sm:px-7">
        {c ? <Progress c={c} /> : (
          <>
            <ol className="space-y-2">
              {[
                ["Claim the offer.", ` Your ${offer.spendDays} days start now.`],
                [where === "advertise" ? "Book an advert or boost a post," : "Boost a post or book an advert,", " paid from your NotesApp Credit or a card."],
                ["When it finishes, the same amount comes back", " as Bonus Credits straight away, to boost again."],
              ].map(([b, t], i) => (
                <li key={i} className="flex gap-3"><b className="grid h-6 w-6 flex-none place-items-center rounded-full bg-crimson/10 text-xs text-crimson">{i + 1}</b><span><b className="text-ink">{b}</b>{t}</span></li>
              ))}
            </ol>
            {user ? <button type="button" onClick={claim} disabled={busy} className="btn-primary mt-4 w-full !py-3 disabled:opacity-50" data-ad-match-claim>{busy ? "Claiming…" : "Claim ad match"}</button>
              : <Link href={`/login?next=/${where}`} className="btn-primary mt-4 block w-full !py-3 text-center">Sign in to claim ad match</Link>}
            {error && <p className="mt-2 text-xs text-crimson" role="alert">{error}</p>}
          </>
        )}
        <p className="mt-3 text-[11px] leading-relaxed text-slate">
          One per member{offer.who === "new" ? ", for members who haven't boosted or advertised before" : ""}. Only what you pay from your own credit or a card counts, not Bonus Credits,
          and not what comes back for impressions that weren&apos;t delivered. Matched Bonus Credits are for boosts and adverts only and last {c?.bonusDays ?? offer.bonusDays} days.
          {!c && <> Claim by {day(offer.endsOn)}.</>} <Link href="/help/ad-match" className="underline">How it works</Link>
        </p>
      </div>
    </div>
  );
}

export function AdMatchWallet() {
  const { data } = useAdMatch();
  if (!data?.claim) return null;
  const c = data.claim;
  return (
    <div className="card p-5" data-ad-match-wallet>
      <h2 className="font-ui text-sm font-bold text-ink">Ad match</h2>
      <div className="mt-3"><Progress c={c} /></div>
      {data.matches.length > 0 && (
        <ul className="mt-3 divide-y divide-rule">
          {data.matches.map((m) => (
            <li key={m.reference} className="flex items-start justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0"><b className="block truncate text-ink">{m.kind === "ad" ? "Advert" : "Boost"}: &quot;{m.title || "yours"}&quot;</b>
                <span className="text-[11px] text-slate">Finished {day(m.at)}{m.matchKobo ? m.expiresAt ? ` · use by ${day(m.expiresAt)}` : "" : m.paidKobo ? " · past your most" : " · paid with Bonus Credits, so it doesn't count"}</span></span>
              <b className={`shrink-0 ${m.matchKobo ? "text-green-700" : "text-slate"}`}>{m.matchKobo ? `+${nairaOf(m.matchKobo)}` : nairaOf(0)}</b>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2 text-[11px] text-slate">Boosts and adverts come back when they finish. <Link href="/boost" className="underline">Boost a post</Link></p>
    </div>
  );
}
