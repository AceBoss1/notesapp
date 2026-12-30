"use client";

import { useEffect, useState } from "react";
import { ELECTION_PATH } from "@/lib/election-page";
import { INVITE_AFTER_MS, type PromoCard } from "@/lib/crowd-promos";

// Under a crowd live (lib/crowd-promos.ts): the invitation to join, for people without an account, and our own programmes.
const KEY = "na-crowd-invite-closed";
const DAY_MS = 86_400_000;

export function CrowdInvite({ id, full = false, kind, page = false, member, now = false }: { id: string; full?: boolean; kind?: "hear"; page?: boolean; member: () => Promise<boolean>; now?: boolean }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (now) { setShow(true); return; } // the try-out page
    try { if (!full && !kind && Date.now() - Number(localStorage.getItem(KEY) || 0) < DAY_MS) return; } catch { /* no storage: ask */ }
    let dead = false;
    const t = window.setTimeout(() => { void member().catch(() => false).then((m) => { if (!dead && !m) setShow(true); }); }, full || kind ? 0 : INVITE_AFTER_MS);
    return () => { dead = true; window.clearTimeout(t); };
  }, [full, kind, member, now]);
  if (!show) return null;
  const next = encodeURIComponent(page || kind ? ELECTION_PATH : `/watch/${id}`);
  const close = () => { setShow(false); try { localStorage.setItem(KEY, String(Date.now())); } catch { /* closed for this visit */ } };
  return (
    <aside aria-label="Join NotesApp" className="relative mt-5 rounded-2xl p-4 pr-12" style={{ background: "#FBF6F2", color: "#1A1210" }} data-crowd-invite>
      {!full && !kind && <button type="button" onClick={close} aria-label="Close the invitation" className="absolute right-1.5 top-1.5 flex h-10 w-10 items-center justify-center rounded-full text-xl leading-none focus-visible:outline focus-visible:outline-2" style={{ color: "#5C534E" }}>×</button>}
      <h2 className="font-ui text-lg font-bold">{kind ? "Hear when we go live" : full ? "Members get in first" : "Join free and be part of it"}</h2>
      {kind ? <p className="mt-1 text-sm">Join free and follow NotesApp.</p> : full ? <p className="mt-1 text-sm">Join free now, and you&apos;re ahead when a place opens.</p> : (
        <ul className="mt-1.5 space-y-1 text-sm"><li>Comment, or ask to speak on the live</li><li>Get in first when the live is full</li><li>Follow the host and hear when they go live again</li></ul>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-4 font-ui text-sm font-bold">
        <a href={`/signup?next=${next}`} className="rounded-full px-5 py-2.5 text-white" style={{ background: "#7A0328" }}>Join free</a>
        <a href={`/login?next=${next}`} className="py-2.5 underline underline-offset-2" style={{ color: "#7A0328" }}>Sign in</a>
      </div>
    </aside>
  );
}

// Under a live, one at a time: with more than one they take turns, a minute each, until the viewer chooses for themselves. With `each` (the
// election's page between lives, where there is room), every one has its own box, one below the other (owner, 30 Dec 2026).
export function CrowdPromo({ cards, each = false }: { cards: PromoCard[]; each?: boolean }) {
  const [i, setI] = useState(0);
  const [chosen, setChosen] = useState(false);
  const n = cards.length;
  useEffect(() => { if (n < 2 || chosen || each) return; const t = window.setInterval(() => setI((x) => x + 1), 60_000); return () => window.clearInterval(t); }, [n, chosen, each]);
  if (!n) return null;
  if (each) return <aside aria-label="From NotesApp">{cards.map((c) => <PromoBox key={c.id} c={c} />)}</aside>;
  return <aside aria-label="From NotesApp"><PromoBox c={cards[i % n]} next={n > 1 ? () => { setChosen(true); setI(i + 1); } : undefined} /></aside>;
}
function PromoBox({ c, next }: { c: PromoCard; next?: () => void }) {
  return (
    <div className="mt-4 rounded-2xl border border-white/25 p-4" data-crowd-promo={c.id}>
      <div className="flex items-baseline justify-between gap-3 text-sm text-white/70"><p>{c.label}</p>{next && <button type="button" onClick={next} className="underline">Next</button>}</div>
      <p className="mt-0.5 break-words font-ui font-bold">{c.name}</p>
      {c.line && <p className="mt-0.5 text-sm text-white/85">{c.line}</p>}
      <a href={c.href} target="_blank" rel="noopener" className="mt-2 inline-block font-ui text-sm font-bold underline underline-offset-2">{c.go}</a>
    </div>
  );
}
