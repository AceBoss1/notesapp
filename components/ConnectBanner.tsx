import type { ConnectPerson } from "@/lib/connect-card";
import { connectTitle, initials } from "@/lib/connect-card";

// Above sign-up and the install steps when someone came through a member's link (lib/connect-card.ts): who invited them.
export default function ConnectBanner({ person, note }: { person: ConnectPerson; note: string }) {
  return (
    <div className="mx-auto mb-4 flex max-w-xl items-center gap-3 rounded-2xl border border-crimson/20 bg-crimson/5 p-3">
      {person.avatar
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={person.avatar} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
        : <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-crimson/15 font-ui text-lg font-bold text-crimson">{initials(person.name)}</span>}
      <div className="min-w-0">
        <p className="font-ui text-sm font-bold text-ink">{connectTitle(person.name)}</p>
        <p className="text-xs text-slate">{note}</p>
      </div>
    </div>
  );
}
