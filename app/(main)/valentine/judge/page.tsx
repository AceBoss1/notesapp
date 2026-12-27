import { JudgePage } from "@/components/valentine/Clients";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Judging", "For the Valentine challenge's judges.", false);
export default async function Page() {
  await valentineOr404();
  return <JudgePage />;
}
