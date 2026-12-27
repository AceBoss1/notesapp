<<<<<<< HEAD
import { ChallengeView } from "@/components/valentine/Views";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

// /valentine: the Valentine creator challenge (docs/VALENTINE.md). Not found until it's switched on in Admin → Growth → Valentine challenge.
export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Love did what? The Valentine challenge", "Tell us what love made you do, good or bad. Post a video or go live on #NotesApp, bring your people, and win a creator kit.");
export default async function ValentinePage() {
  return <ChallengeView p={await valentineOr404()} now={new Date()} />;
=======
import { ChallengeView, TeaserView } from "@/components/valentine/Views";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

// /valentine: the Valentine creator challenge (docs/VALENTINE.md). What it shows is set in Admin → Growth → Valentine challenge: nothing,
// what's coming (no prizes, dates or rules, and nobody can enter), or all of it.
export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Love did what? The Valentine challenge", "Tell us what love made you do, good or bad. Post a video or go live on #NotesApp, bring your people, and win a creator kit.", true,
  "What has love made you do? The Valentine challenge is coming to #NotesApp, for good stories and bad ones. Nobody can enter yet.");
export default async function ValentinePage() {
  const p = await valentineOr404(true);
  return p.phase === "teaser" ? <TeaserView /> : <ChallengeView p={p} now={new Date()} />;
>>>>>>> push/valentine-visible
}
