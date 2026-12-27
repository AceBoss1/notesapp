import { PointsPage } from "@/components/valentine/Clients";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Your love story points", "Your points in the Valentine challenge.", false);
export default async function Page() {
  await valentineOr404();
  return <PointsPage />;
}
