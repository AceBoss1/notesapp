"use client";

// "Find people near you" (lib/member-place.ts): an invitation at the top of For you, for signed-in members who haven't saved a place.
// Always skippable: "Not now" hides it for 30 days on this device. Adding the place opens components/YourPlace.tsx right here.
import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import YourPlace, { loadPlaceState } from "@/components/YourPlace";

const KEY = "na-place-invite-hidden-until";
const DAYS = 30;

export default function PlaceInvite({ className = "" }: { className?: string }) {
  const [show, setShow] = useState(false);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (Number(localStorage.getItem(KEY) || 0) > Date.now()) return;
    return auth.onAuthStateChanged((u) => {
      if (!u) return setShow(false);
      loadPlaceState().then((j) => setShow(!j.place && j.allowed !== false)).catch(() => {}); // never for children's profiles
    });
  }, []);
  if (!show) return null;
  const later = () => { localStorage.setItem(KEY, String(Date.now() + DAYS * 86_400_000)); setShow(false); };
  if (done) return <div className={`bg-card px-4 py-5 text-sm text-slate lg:px-6 ${className}`} role="status">📍 Saved. You&apos;ll see people, journals, videos and lives near you as they come.</div>;
  return (
    <div className={`bg-card px-4 py-5 lg:px-6 ${className}`} data-place-invite>
      <p className="text-3xl" aria-hidden>📍</p>
      <h2 className="mt-1 font-display text-xl text-ink">Find people near you</h2>
      <p className="mt-1 text-sm text-slate">Add your country, state and city to see journals, videos and lives from your area. You choose who sees it.</p>
      {open ? (
        <div className="mt-4"><YourPlace heading={false} onSaved={(p) => p && setDone(true)} /></div>
      ) : (
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={() => setOpen(true)} className="btn-primary !px-4 !py-2 text-sm">Add my place</button>
          <button type="button" onClick={later} className="rounded-full border border-rule px-4 py-2 font-ui text-sm text-ink">Not now</button>
        </div>
      )}
    </div>
  );
}
