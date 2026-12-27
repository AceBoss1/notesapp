"use client";

import Link from "@/components/IntentLink";
import { useValentine } from "@/lib/valentine-client";
import { tagsIn, type EntryKind } from "@/lib/valentine";

// After posting a video with one of the challenge's tags: a tag alone doesn't enter it, so this offers the entry screen. Nothing shows while
// the challenge is off or closed.
export default function EnterPrompt({ kind, id, text }: { kind: EntryKind; id: string; text: string }) {
  const v = useValentine();
  if (v?.phase !== "open" || !tagsIn(text).length) return null;
  return (
    <div className="mx-auto mt-4 max-w-sm rounded-2xl bg-white/10 p-4 text-left" data-valentine-enter>
      <p className="font-ui text-sm font-bold">💌 Enter it in the Valentine challenge?</p>
      <p className="mt-1 text-xs text-white/75">Your post has a challenge tag. It isn&apos;t in until you enter it.</p>
      <Link href={`/valentine/enter?kind=${kind}&ref=${encodeURIComponent(id)}`} className="mt-3 inline-block rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white">Enter this story</Link>
    </div>
  );
}
