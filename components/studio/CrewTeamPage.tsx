"use client";
import Link from "@/components/IntentLink";
import { useSignedIn } from "@/components/lives/LivePlayer";
import CrewManager from "./CrewManager";

export default function CrewTeamPage() {
  const user = useSignedIn();
  if (user === undefined) return <p className="text-sm text-slate">Loading…</p>;
  return user ? <CrewManager /> : <p className="card p-6 text-sm"><Link href="/login?next=/studio/team" className="text-crimson underline">Sign in</Link> to see your team.</p>;
}
