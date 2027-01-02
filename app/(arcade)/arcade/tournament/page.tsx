import type { Metadata } from "next";
import TournamentRun from "@/components/games/TournamentRun";
import { DAVIDO_AT_34 } from "@/lib/promos";

// The DAVIDO-at-34 Arcade tournament (lib/tournament-server.ts): Naija Run, same street for everyone, best of 3 tries, live leaderboard.
// arcade.<domain>/tournament (middleware.ts) or /arcade/tournament.
export const metadata: Metadata = {
  title: { absolute: `${DAVIDO_AT_34.tournament!.name} · Notes Arcade` },
  description: "This tournament has ended. It ran on 21 November 2026, on Naija Run: the same street for everyone, best of 3 tries.",
  openGraph: { title: `${DAVIDO_AT_34.tournament!.name} · Notes Arcade`, description: "This tournament has ended. It ran on 21 November 2026, on Naija Run.", images: ["/images/arcade/run.png"] },
};

export default function Page() {
  return <TournamentRun code={DAVIDO_AT_34.code} />;
}
