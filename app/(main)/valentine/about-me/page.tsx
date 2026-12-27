import { Suspense } from "react";
import { AboutMeForm } from "@/components/valentine/Clients";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("This story is about me", "Tell us if a story in the Valentine challenge is about you and you didn't agree to it.", false);
export default async function Page() {
  await valentineOr404();
  return <section className="mx-auto max-w-lg px-5 pb-16 pt-7"><Suspense><AboutMeForm /></Suspense></section>;
}
