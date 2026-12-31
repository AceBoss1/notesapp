"use client";

// "Where should it reach?" on Boost and on a new advert (lib/promo-place.ts): Everyone, or Focus on a place, where half the showings go to
// members who show that place on their profile. Shows about how many members show it and, under 100, suggests the wider place.
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { ALL_COUNTRIES, flagOf } from "@/lib/countries";
import { NIGERIA, STATES_BY_COUNTRY, countryName, stateLabel } from "@/lib/member-place";
import { MIN_REACH, cleanPromoPlace, promoPlaceLabel, type PromoPlace } from "@/lib/promo-place";

type Reach = { count: number; label: string; suggest?: { place: PromoPlace; label: string; count: number } };

export default function PromoPlacePicker({ value, onChange, what = "it" }: { value: PromoPlace | null; onChange: (p: PromoPlace | null) => void; what?: string }) {
  const [focus, setFocus] = useState(!!value);
  const [country, setCountry] = useState(value?.country ?? NIGERIA);
  const [state, setState] = useState(value?.state ?? "");
  const [city, setCity] = useState(value?.city ?? "");
  const [reach, setReach] = useState<Reach | null>(null);
  const states = STATES_BY_COUNTRY[country];

  // A place passed in later (from analytics' "Boost in Ikeja"): take it.
  useEffect(() => {
    if (!value) return;
    setFocus(true); setCountry(value.country); setState(value.state ?? ""); setCity(value.city ?? "");
  }, [value?.country, value?.state, value?.city]); // eslint-disable-line react-hooks/exhaustive-deps

  // Tell the page what is chosen (null for Everyone), as the server will read it.
  useEffect(() => {
    const p = focus ? cleanPromoPlace({ country, state, city: state ? city.trim() : "" }) : null;
    if (JSON.stringify(p) !== JSON.stringify(value)) onChange(p);
  }, [focus, country, state, city]); // eslint-disable-line react-hooks/exhaustive-deps

  // About how many members show it (a moment after typing stops).
  useEffect(() => {
    if (!focus || !country) { setReach(null); return; }
    let live = true;
    const t = setTimeout(async () => {
      const u = auth.currentUser;
      if (!u) return;
      const q = new URLSearchParams({ country, ...(state ? { state } : {}), ...(state && city.trim() ? { city: city.trim() } : {}) });
      const r = await fetch(`/api/place/reach?${q}`, { headers: { Authorization: `Bearer ${await u.getIdToken()}` } }).catch(() => null);
      const j = r && r.ok ? ((await r.json()) as Reach) : null;
      if (live) setReach(j);
    }, 450);
    return () => { live = false; clearTimeout(t); };
  }, [focus, country, state, city]);

  const chosen = focus ? cleanPromoPlace({ country, state, city: state ? city.trim() : "" }) : null;
  const label = promoPlaceLabel(chosen);
  const field = "mt-1 w-full rounded-xl border border-rule bg-card px-3 py-2.5 font-body text-sm focus:border-crimson outline-none";
  const option = (on: boolean) => `flex w-full items-start gap-3 rounded-xl border p-3 text-left ${on ? "border-crimson ring-2 ring-crimson/15" : "border-rule"}`;
  const dot = (on: boolean) => <span aria-hidden className={`mt-0.5 h-4 w-4 shrink-0 rounded-full border-2 border-crimson ${on ? "bg-[radial-gradient(#8a0f2e_45%,#fff_50%)]" : ""}`} />;

  return (
    <fieldset className="rounded-2xl border border-rule bg-card p-4" data-promo-place>
      <legend className="px-1 font-display text-xl text-ink">Where should {what} reach?</legend>
      <div className="mt-1 space-y-2" role="radiogroup">
        <button type="button" role="radio" aria-checked={!focus} onClick={() => setFocus(false)} className={option(!focus)}>
          {dot(!focus)}<span><b className="font-ui text-sm text-ink">Everyone</b><span className="mt-0.5 block text-xs text-slate">Shown across #NotesApp, as today.</span></span>
        </button>
        <button type="button" role="radio" aria-checked={focus} onClick={() => setFocus(true)} className={option(focus)}>
          {dot(focus)}<span><b className="font-ui text-sm text-ink">Focus on a place</b><span className="mt-0.5 block text-xs text-slate">Half of the showings go to members who show this place on their profile; the other half to people elsewhere, so it still grows. In the last days, whatever either half still lacks goes to everyone, so nothing you paid for is lost.</span></span>
        </button>
      </div>

      {focus && (
        <div className="mt-3 sm:pl-7">
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="font-ui text-xs text-slate">Country
              <select value={country} onChange={(e) => { setCountry(e.target.value); setState(""); setCity(""); }} className={field}>
                {ALL_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} {c.name}</option>)}
              </select>
            </label>
            <label className="font-ui text-xs text-slate">{country === NIGERIA ? "State" : "State or region"} (optional)
              {states ? (
                <select value={state} onChange={(e) => { setState(e.target.value); setCity(""); }} className={field}>
                  <option value="">All of {countryName(country)}</option>
                  {states.map((s) => <option key={s} value={s}>{stateLabel(s, country)}</option>)}
                </select>
              ) : <input value={state} onChange={(e) => { setState(e.target.value); setCity(""); }} maxLength={60} className={field} placeholder="All of it" />}
            </label>
            <label className="font-ui text-xs text-slate">City (optional)
              <input value={city} onChange={(e) => setCity(e.target.value)} disabled={!state} maxLength={60} className={`${field} disabled:opacity-50`} placeholder={state ? "All of it" : "Choose a state first"} />
            </label>
          </div>

          {chosen && (
            <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Narrower or wider">
              {[{ country }, ...(state ? [{ country, state }] : []), ...(state && city.trim() ? [{ country, state, city: city.trim() }] : [])].map((p, i, all) => (
                <button key={i} type="button" onClick={() => { setState(p.state ?? ""); setCity(p.city ?? ""); }}
                  className={`rounded-full border px-3 py-1 font-ui text-xs font-semibold ${i === all.length - 1 ? "border-crimson bg-crimson text-paper" : "border-rule bg-card text-ink"}`}>
                  {i === all.length - 1 && "📍 "}{promoPlaceLabel(p)}
                </button>
              ))}
            </div>
          )}

          {chosen && (
            <div className="mt-3 rounded-xl bg-paper p-3 text-sm" data-promo-reach>
              <p className="font-semibold text-ink" {...(reach ? { "data-promo-count": reach.count } : {})}>{reach ? `About ${reach.count.toLocaleString("en-NG")} ${reach.count === 1 ? "member shows" : "members show"} ${label}.` : `Counting members in ${label}…`}</p>
              <div className="my-2 flex h-3 overflow-hidden rounded-full"><i className="block w-1/2 bg-crimson-bright" /><i className="block w-1/2 bg-[#e8d6cf]" /></div>
              <p className="text-xs text-slate"><span className="text-crimson-bright">■</span> 50% to members in {label} &nbsp; <span className="text-[#cdb5ab]">■</span> 50% to people elsewhere</p>
              {reach && reach.count < MIN_REACH && (
                <p className="mt-2 text-xs text-ink">
                  Under {MIN_REACH} members show {label}.{" "}
                  {reach.suggest ? (
                    <>We suggest <button type="button" onClick={() => { setState(reach.suggest!.place.state ?? ""); setCity(reach.suggest!.place.city ?? ""); }} className="font-semibold text-crimson underline">{reach.suggest.label}</button> instead (about {reach.suggest.count.toLocaleString("en-NG")}).</>
                  ) : "Few members show a place here yet, so most showings may go to everyone in the last days."}
                </p>
              )}
              <p className="mt-2 text-xs text-slate">Teens, children and members who hide their place are never targeted by place. Other campaigns may focus on the same place; members there see each in turn.</p>
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
