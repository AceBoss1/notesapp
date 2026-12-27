import Link from "@/components/IntentLink";
import { entryId, type EntryKind } from "@/lib/valentine";

// Under a story that's in the Valentine challenge: says so, and gives anyone who recognises themselves in it a way to tell us.
export default function StoryNote({ kind, id }: { kind: EntryKind; id: string }) {
  return (
    <p className="text-xs text-white/85" data-valentine-story>
      💌 In the <Link href="/valentine" className="font-semibold text-white underline underline-offset-2">Valentine challenge</Link> · <Link href={`/valentine/about-me?entry=${encodeURIComponent(entryId(kind, id))}`} className="font-semibold text-white underline underline-offset-2">This story is about me</Link>
    </p>
  );
}
