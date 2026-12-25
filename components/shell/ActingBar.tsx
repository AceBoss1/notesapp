"use client";

import { useEffect } from "react";
import Avatar from "@/components/Avatar";
import { useMember } from "@/lib/member-client";
import { switchTo, useActing } from "@/lib/acting-as";

// The crimson bar under the header while you've switched to an organisation you help run (lib/acting-as.ts; owner, 24 Dec 2026):
// on every page, so you always know whose name you're posting in, with Switch back. Signing out, or signing in as someone else,
// ends the switch.
export default function ActingBar() {
  const { user } = useMember();
  const acting = useActing();
  useEffect(() => {
    if (acting && user !== undefined && (!user || user.uid !== acting.by)) switchTo(null, false);
  }, [acting, user]);
  if (!acting || !user || user.uid !== acting.by) return null;
  return (
    <div role="status" className="flex items-center gap-2.5 bg-crimson px-4 py-2 text-paper sm:px-6">
      <Avatar src={acting.avatar} alt="" size={24} square />
      <p className="min-w-0 flex-1 truncate font-ui text-[13px] sm:text-sm">
        Posting as <b>{acting.name}</b><span className="hidden opacity-80 sm:inline"> · journals, comments, ClickIt-Na and NotesCube{acting.role === "admin" ? ", and messages," : ""} go out in its name</span>
      </p>
      <button type="button" onClick={() => switchTo(null)} className="shrink-0 rounded-full border border-paper/70 px-3 py-1 font-ui text-[12px] font-semibold hover:bg-paper hover:text-crimson">
        Switch back ↩
      </button>
    </div>
  );
}
