import RulesView from "@/components/valentine/RulesView";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Valentine challenge rules", "Who can enter, how points work, the prizes, and what happens if a story is about you.");
export default async function Page() {
  const p = await valentineOr404();
  return <RulesView settings={{ ...p.settings, judges: [], flagAt: 0, holdAt: 0 }} />;
}
