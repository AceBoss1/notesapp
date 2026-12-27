import { Suspense } from "react";
import { EnterPage } from "@/components/valentine/Clients";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Enter your love story", "Enter a video or live in the Valentine challenge.", false);
export default async function Page() {
  await valentineOr404();
  return <Suspense><EnterPage /></Suspense>;
}
