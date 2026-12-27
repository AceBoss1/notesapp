import { ShowView } from "@/components/valentine/Views";
import { RemindButton } from "@/components/valentine/Clients";
import { valentineMeta, valentineOr404 } from "@/lib/valentine-pages";

export const dynamic = "force-dynamic";
export const generateMetadata = () => valentineMeta("Love did what? Live: the closing show", "Fan battles, the best love stories and live music, free to watch on #NotesApp.");
export default async function Page() {
  return <ShowView p={await valentineOr404()} now={new Date()} remind={<RemindButton />} />;
}
