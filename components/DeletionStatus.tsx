"use client";
// The status of a deletion Facebook asked us for (/data-deletion?code=…, app/api/meta/data-deletion).
import { useEffect, useState } from "react";

export default function DeletionStatus({ code }: { code: string }) {
  const [msg, setMsg] = useState("Checking your request…");
  useEffect(() => {
    fetch(`/api/meta/data-deletion?code=${encodeURIComponent(code)}`).then(async (r) => {
      const j = await r.json().catch(() => ({})) as { status?: string; doneAt?: string; error?: string };
      if (!r.ok) return setMsg(j.error || "We couldn't find that request.");
      const when = j.doneAt ? new Date(j.doneAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";
      setMsg(j.status === "done" ? `Done on ${when}: what Facebook shared with #NotesApp has been deleted and Facebook sign-in removed from your account.` : `Done on ${when}: we held nothing from Facebook for you.`);
    }).catch(() => setMsg("We couldn't check that request just now. Try again in a minute."));
  }, [code]);
  return (
    <div className="not-prose mb-8 rounded-2xl border border-crimson/20 bg-paper p-4 font-ui text-sm text-ink" role="status">
      <p className="font-semibold">Request {code.toUpperCase().slice(0, 12)}</p>
      <p className="mt-1">{msg}</p>
    </div>
  );
}
