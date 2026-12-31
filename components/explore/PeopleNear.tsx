"use client";

// Explore → People: People near you (owner's sample, 31 Dec 2026). Adults who show a place inside the chosen one, nearest first, from
// /api/near/people (people you blocked, or who blocked you, never appear). Starts on the country, with a narrower place a tap away.
import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import Avatar from "@/components/Avatar";
import FollowButton from "@/components/FollowButton";
import NearYouBar, { NearNote, useMyPlace } from "@/components/NearYouBar";
import { auth } from "@/lib/firebase";
import { placeShort } from "@/lib/member-place";
import type { NearPerson } from "@/lib/member-place-server";

export default function PeopleNear({ className = "" }: { className?: string }) {
  const near = useMyPlace();
  const [chosen, setChosen] = useState(0);
  const [data, setData] = useState<{ people: NearPerson[]; rings: string[] } | null>(null);
  const level = near.rings[chosen]?.level;
  useEffect(() => {
    if (!level) return;
    let live = true; // only the answer for the place chosen now is shown, whichever comes back first
    setData(null);
    auth.currentUser?.getIdToken().then((t) => fetch(`/api/near/people?level=${level}`, { headers: { Authorization: `Bearer ${t}` } }))
      .then((r) => (r?.ok ? r.json() : null)).then((j) => { if (live) setData(j ?? { people: [], rings: [] }); }).catch(() => { if (live) setData({ people: [], rings: [] }); });
    return () => { live = false; };
  }, [level, near.place]);
  return (
    <section className={className} aria-labelledby="near-h" data-people-near>
      <h2 id="near-h" className="font-display text-2xl text-ink">People near you</h2>
      <NearYouBar near={near} chosen={chosen} onChoose={setChosen} what="people" className="mt-3" />
      {level && (
        data === null ? <p className="mt-4 text-sm text-slate">Loading…</p>
        : !data.people.length ? <p className="mt-4 text-sm text-slate">Nobody shows {near.rings[chosen]?.label} on their profile yet. Try a wider place.</p>
        : (
          <ul className="mt-4 overflow-hidden rounded-2xl border border-rule bg-card">
            {data.people.map((p, i) => (
              <li key={p.uid}>
                {i > 0 && p.ring !== data.people[i - 1].ring && <NearNote text={`That's everything from ${data.rings[data.people[i - 1].ring]}. Next, ${data.rings[p.ring]}.`} />}
                <div className="flex items-center gap-3 border-b border-rule px-4 py-3 last:border-b-0">
                  <Link href={`/u/${p.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar src={p.avatar} alt={p.displayName} size={44} />
                    <span className="min-w-0">
                      <span className="block truncate font-ui text-sm font-semibold text-ink">{p.displayName || `@${p.username}`}</span>
                      {p.bio && <span className="block truncate text-xs text-slate">{p.bio}</span>}
                      <span className="block font-ui text-xs text-crimson">📍 {placeShort(p.place)}</span>
                    </span>
                  </Link>
                  <FollowButton username={p.username} />
                </div>
              </li>
            ))}
          </ul>
        )
      )}
      <p className="mt-3 text-xs text-slate">Only adults who chose to show their place. People you blocked, or who blocked you, never appear.</p>
    </section>
  );
}
