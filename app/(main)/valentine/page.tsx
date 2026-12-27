import { ChallengeView } from "@/components/valentine/Views";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

// /valentine: the Valentine creator challenge (docs/VALENTINE.md). Not found until it's switched on in Admin → Growth → Valentine challenge.
export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Love did what? The Valentine challenge", "Tell us what love made you do, good or bad. Post a video or go live on #NotesApp, bring your people, and win a creator kit.");
export default async function ValentinePage() {
  return <ChallengeView p={await valentineOr404()} now={new Date()} />;
}
