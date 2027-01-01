"use client";

// Your place (lib/member-place.ts): country, state and city or town, and who can see it. Used in Edit profile (#place), at sign-up and in
// the "Find people near you" card in the feed. Saved through /api/place, so only the part the member chose to show reaches their profile.
import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { ALL_COUNTRIES, flagOf } from "@/lib/countries";
import { VIEWER_PLACE_KEY, placeParam } from "@/lib/promo-place";
import { NIGERIA, PLACE_SHOW, SHOW_LABEL, STATES_BY_COUNTRY, placeLabel, publicPlace, stateLabel, type PlaceShow, type SavedPlace } from "@/lib/member-place";

export type MyPlace = SavedPlace & { teen: boolean };

async function call(method: "GET" | "POST", body?: unknown): Promise<{ place: MyPlace | null; allowed?: boolean; ask?: boolean; guess?: string }> {
  const t = await auth.currentUser?.getIdToken();
  if (!t) throw new Error("Sign in first.");
  const r = await fetch("/api/place", { method, headers: { Authorization: `Bearer ${t}`, ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "Couldn't save your place.");
  return j;
}
export const loadMyPlace = () => call("GET").then((j) => j.place);
export const loadPlaceState = () => call("GET");
// "Not now" on "Where are you based?" (components/PlaceInvite.tsx): asks once more after 30 days, then never.
export const placeLater = () => call("POST", { action: "later" });

const SHOW_HINT: Record<PlaceShow, (p: SavedPlace) => string> = {
  city: (p) => placeLabel(publicPlace({ ...p, show: "city" })),
  state: (p) => placeLabel(publicPlace({ ...p, show: "state" })),
  country: (p) => placeLabel(publicPlace({ ...p, show: "country" })),
  none: () => "You can still look near you. Others can't find you by place.",
};

export default function YourPlace({ heading = true, teen: teenProp, onSaved, saveLabel = "Save my place", className = "", guess = "" }: {
  heading?: boolean; teen?: boolean; onSaved?: (p: MyPlace | null) => void; saveLabel?: string; className?: string;
  guess?: string; // a country to start on when there's no saved place (where they're signing in from); nothing is saved until Save
}) {
  const [loaded, setLoaded] = useState(false);
  const [teen, setTeen] = useState(!!teenProp);
  const [country, setCountry] = useState(guess || NIGERIA);
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [show, setShow] = useState<PlaceShow>("state");
  const [had, setHad] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const off = auth.onAuthStateChanged((u) => {
      if (!u) return;
      loadMyPlace().then((p) => {
        if (p) {
          setCountry(p.country); setState(p.state); setCity(p.city); setShow(p.show); setHad(true);
          if (p.teen) setTeen(true);
        }
      }).catch(() => {}).finally(() => setLoaded(true));
    });
    return off;
  }, []);

  const states = STATES_BY_COUNTRY[country];
  const draft: SavedPlace = useMemo(() => ({ country, state, city: state ? city.trim() : "", show }), [country, state, city, show]);
  const input = "mt-1 w-full rounded-xl border border-rule bg-card px-4 py-3 font-body focus:border-gold outline-none";

  async function save(remove = false) {
    setBusy(true); setMsg(null);
    try {
      const { place } = await call("POST", remove ? { country: "" } : draft);
      if (!place) { setState(""); setCity(""); setHad(false); } else setHad(true);
      // What adverts and boosts focused on a place go by in this browser (lib/promo-place.ts): only the part shown.
      try { const shown = placeParam(publicPlace(place, { teen: place?.teen })); if (shown) localStorage.setItem(VIEWER_PLACE_KEY, shown); else localStorage.removeItem(VIEWER_PLACE_KEY); } catch { /* private mode */ }
      setMsg({ ok: true, text: remove ? "Your place is removed." : "Saved." });
      onSaved?.(place);
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : "Couldn't save your place." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={className} data-your-place>
      {heading && <h2 className="font-display text-xl text-ink">Your place</h2>}
      <div className="mt-3 grid gap-4 sm:grid-cols-2 sm:gap-6">
        <div className="grid content-start gap-4">
          <label className="block">
            <span className="eyebrow">Country</span>
            <select value={country} onChange={(e) => { setCountry(e.target.value); setState(""); setCity(""); }} className={input}>
              {ALL_COUNTRIES.map((c) => <option key={c.code} value={c.code}>{flagOf(c.code)} {c.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="eyebrow">{country === NIGERIA ? "State" : "State or region"}</span>
            {states ? (
              <select value={state} onChange={(e) => setState(e.target.value)} className={input}>
                <option value="">Choose your state</option>
                {states.map((s) => <option key={s} value={s}>{stateLabel(s, country)}</option>)}
              </select>
            ) : (
              <input value={state} onChange={(e) => setState(e.target.value)} maxLength={40} placeholder="Optional" className={input} />
            )}
          </label>
          {!teen && (
            <label className="block">
              <span className="eyebrow">City or town</span>
              <input value={city} onChange={(e) => setCity(e.target.value)} maxLength={40} disabled={!state} placeholder={state ? "For example, Ikeja" : "Choose a state first"} className={`${input} disabled:opacity-50`} />
            </label>
          )}
          {!teen && <p className="text-xs text-slate">We never read your phone&apos;s location, and we never show a street or a distance. #NotesApp&apos;s team can see the place you save.</p>}
        </div>
        {teen ? (
          <div className="rounded-xl border border-green-700/30 bg-green-50 p-4 text-sm text-ink dark:bg-green-950/30" role="note">
            <p className="font-ui font-semibold">🔒 Only you see this</p>
            <p className="mt-1">In teen mode your place is never on your profile, and nobody can find you or your posts by it. It only helps you find public journals, videos and lives from your state. #NotesApp&apos;s team can see the place you save.</p>
          </div>
        ) : (
          <fieldset>
            <legend className="eyebrow">Who can see it: what shows on your profile</legend>
            <div className="mt-2 grid gap-2">
              {PLACE_SHOW.map((k) => (
                <label key={k} className="flex cursor-pointer items-start gap-3 rounded-xl px-1 py-1">
                  <input type="radio" name="place-show" checked={show === k} onChange={() => setShow(k)} className="mt-1 accent-crimson" />
                  <span>
                    <span className="block font-ui text-sm font-semibold text-ink">{SHOW_LABEL[k]}</span>
                    <span className="block text-xs text-slate">{SHOW_HINT[k](draft) || " "}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        )}
      </div>
      <div className="mt-5 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => save()} disabled={busy || !loaded} className="btn-primary !px-5 !py-2.5 text-sm disabled:opacity-50">{busy ? "Saving…" : saveLabel}</button>
        {had && <button type="button" onClick={() => save(true)} disabled={busy} className="font-ui text-sm text-slate underline">Remove my place</button>}
        {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-slate" : "text-crimson"}`}>{msg.text}</p>}
      </div>
    </div>
  );
}
