"use client";

// "Where are you based?" (lib/member-place.ts shouldAskPlace; Places part 5, owner, 1 Jan 2027: "build part 5 as shown"): at the top of
// For you for signed-in members with no place yet, members from before places included. Never for children's profiles. "Not now" hides it
// and it asks one more time after 30 days, then never again, the same on every device (our server keeps placeAsks/{uid}). The country is
// filled in from where they're signing in; nothing is saved until they tap Save. Adding the place opens components/YourPlace.tsx right here.
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import YourPlace, { loadPlaceState, placeLater } from "@/components/YourPlace";

const KEY = "na-place-invite-hidden-until"; // hides it at once on this device while "Not now" reaches our server

export default function PlaceInvite({ className = "" }: { className?: string }) {
  const [show, setShow] = useState(false);
  const [guess, setGuess] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (Number(localStorage.getItem(KEY) || 0) > Date.now()) return;
    return auth.onAuthStateChanged((u) => {
      if (!u) return setShow(false);
      loadPlaceState().then((j) => { setGuess(j.guess ?? ""); setShow(!j.place && j.allowed !== false && j.ask !== false); }).catch(() => {});
    });
  }, []);
  if (!show) return null;
  const later = () => { localStorage.setItem(KEY, String(Date.now() + 86_400_000)); setShow(false); void placeLater().catch(() => {}); };
  if (done) return <div className={`bg-card px-4 py-5 text-sm text-slate lg:px-6 ${className}`} role="status">📍 Saved. You&apos;ll see people, events, jobs and what&apos;s trending near you as they come.</div>;
  return (
    <div className={`bg-card px-4 py-5 lg:px-6 ${className}`} data-place-invite>
      <p className="eyebrow text-crimson">New on #NotesApp</p>
      <h2 className="mt-1 font-display text-xl text-ink">Where are you based?</h2>
      <p className="mt-1 text-sm text-slate">Add your country and state to see people, events, jobs and what&apos;s trending near you. You choose who sees it, and your city can stay private.</p>
      <div className="mt-4"><YourPlace heading={false} guess={guess} onSaved={(p) => p && setDone(true)} /></div>
      <button type="button" onClick={later} className="mt-3 w-full text-center font-ui text-sm text-slate underline" data-place-later>Not now</button>
    </div>
  );
}
