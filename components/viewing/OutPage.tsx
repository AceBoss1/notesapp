"use client";
// Asking to be taken out, for someone who went on air at a viewing centre (docs/VIEWING_CENTRES.md). Their private link is enough: no account.
import { useCallback, useEffect, useState } from "react";
import { capi, field } from "@/components/community/api";
import type { OutView } from "@/lib/viewing-centres-server";
import { messageOf } from "./CentrePage";

export default function OutPage({ id }: { id: string }) {
  const [v, setV] = useState<OutView | null>(null), [err, setErr] = useState("");
  const load = useCallback(() => capi<OutView>(`/api/election/viewing/out?id=${encodeURIComponent(id)}`).then(setV).catch((e) => setErr(messageOf(e))), [id]);
  useEffect(() => { void load(); }, [load]);
  if (!v) return <p className="card p-6 text-sm text-slate" role={err ? "alert" : "status"}>{err || "Opening your link…"}</p>;
  return <OutPageView v={v} act={async (note) => { await capi("/api/election/viewing/out", { id, note }); await load(); }} />;
}
export function OutPageView({ v, act }: { v: OutView; act: (note: string) => Promise<void> }) {
  const [note, setNote] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const when = new Date(v.at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" });
  return (
    <div className="card p-6" data-out>
      <p className="font-ui text-lg font-bold text-ink">Hello {v.name}</p>
      <p className="mt-1 text-sm text-slate">On {when} you agreed to go on air with your {v.how === "audio" ? "voice" : "face and voice"}, at: {v.place}.</p>
      {v.done ? <p className="mt-4 rounded-xl bg-green-50 p-3 text-sm text-green-800" role="status">You&apos;ve been taken out of our replay and clips. Copies other people made are out of our reach.</p>
        : v.asked ? <p className="mt-4 rounded-xl bg-paper p-3 text-sm text-ink" role="status">We have your request, and our team is taking you out of the replay and clips. Look here again to see when it&apos;s done.</p>
        : (
          <>
            <label className="mt-4 block text-xs font-bold text-ink">Anything that helps us find you, if you like<textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={280} placeholder="e.g. About 3 PM, in a yellow top" className={`${field} mt-1 font-normal`} /></label>
            {err && <p className="mt-2 text-sm text-red-700" role="alert">{err}</p>}
            <button type="button" disabled={busy} onClick={async () => { setBusy(true); setErr(""); try { await act(note); } catch (e) { setErr(messageOf(e)); } finally { setBusy(false); } }} className="btn-primary mt-3 w-full disabled:opacity-50">{busy ? "Sending…" : "Take me out of the replay and clips"}</button>
            <p className="mt-2 text-xs text-slate">We can&apos;t call back what people have already seen, or copies they made.</p>
          </>
        )}
    </div>
  );
}
