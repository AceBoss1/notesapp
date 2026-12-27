"use client";

import { useEffect, useState } from "react";
import { capi } from "@/components/community/api";
import { STREAMS_MAX, STREAM_HELP, STREAM_KINDS, STREAM_LABEL, type StreamKind, type StreamsView } from "@/lib/stream-destinations";

// Media Studio Pro (docs/MEDIA_STUDIO_PRO.md): Facebook, YouTube and another stream address in "Where it goes out". Each host pastes their
// own channel's stream key once; it's kept encrypted and only its last four characters come back. A channel can be ticked only once its key
// is saved and our recorder is running (the server says; never shown as ready before that).
const MARK: Record<StreamKind, { bg: string; t: string }> = { facebook: { bg: "bg-[#1877F2]", t: "f" }, youtube: { bg: "bg-[#FF0000]", t: "▶" }, custom: { bg: "bg-slate", t: "⇢" } };

export default function StreamChannels({ value, onChange }: { value: StreamKind[]; onChange: (v: StreamKind[]) => void }) {
  const [view, setView] = useState<StreamsView | null>(null);
  const [editing, setEditing] = useState<StreamKind | null>(null);
  const [key, setKey] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => { capi<StreamsView>("/api/lives?streams=1").then(setView).catch(() => setView(null)); }, []);
  const open = (k: StreamKind) => { setEditing(k); setKey(""); setUrl(""); setErr(""); };
  const save = async () => {
    if (!editing) return;
    setBusy(true); setErr("");
    try {
      const v = await capi<StreamsView>("/api/lives", { action: "stream_key_save", kind: editing, key, ...(editing === "custom" ? { url } : {}) });
      setView(v);
      if (!value.includes(editing) && value.length < STREAMS_MAX) onChange([...value, editing]);
      setEditing(null); setKey(""); setUrl("");
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't save that key."); }
    finally { setBusy(false); }
  };
  const remove = async (k: StreamKind) => {
    if (!confirm(`Remove your ${STREAM_LABEL[k]} stream key from #NotesApp?`)) return;
    setBusy(true);
    try { setView(await capi<StreamsView>("/api/lives", { action: "stream_key_remove", kind: k })); onChange(value.filter((x) => x !== k)); setEditing(null); }
    catch (e) { setErr(e instanceof Error ? e.message : "Couldn't remove that key."); }
    finally { setBusy(false); }
  };
  const ready = !!view?.ready;
  return (
    <div className="mt-2 border-t border-rule pt-2" data-stream-channels>
      {view && !ready && <p className="mt-1 text-xs text-slate" data-streams="off">{view.why ?? "Facebook, YouTube and other channels aren't available yet."}</p>}
      {STREAM_KINDS.map((k) => {
        const c = view?.channels[k];
        const on = value.includes(k);
        const full = !on && value.length >= STREAMS_MAX;
        return (
          <div key={k} className="mt-1.5" data-stream={k}>
            <div className={`flex items-start gap-2.5 text-sm ${ready ? "text-ink" : "text-slate"}`}>
              <input type="checkbox" aria-label={`Go live on ${STREAM_LABEL[k]}`} checked={on} disabled={!ready || !c?.saved || full}
                onChange={(e) => onChange(e.target.checked ? [...value, k] : value.filter((x) => x !== k))} className="mt-0.5 h-4 w-4 accent-crimson" />
              <span className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded font-ui text-[10px] font-extrabold text-white ${MARK[k].bg}`} aria-hidden>{MARK[k].t}</span>
              <span className="min-w-0 flex-1"><b>{STREAM_LABEL[k]}</b>{" "}
                {c?.saved
                  ? <span className="block text-xs text-slate">Key saved <span className="font-mono">{c.masked}</span>{c.host ? ` · ${c.host}` : ""}. Always recorded (the recorder is what sends it).</span>
                  : <span className="block text-xs text-slate">{k === "custom" ? "X, TikTok, Twitch, your own server or a venue's encoder." : `Your own ${STREAM_LABEL[k]} channel, with its stream key.`}</span>}
              </span>
              {ready && <button type="button" onClick={() => (editing === k ? setEditing(null) : open(k))} className="shrink-0 rounded-full border border-rule px-3 py-1 font-ui text-xs font-semibold text-ink">{c?.saved ? "Change" : "Add key"}</button>}
            </div>
            {editing === k && (
              <div className="ml-6 mt-2 rounded-xl border border-rule bg-paper p-3" data-stream-form={k}>
                <p className="text-xs text-slate">{STREAM_HELP[k]}</p>
                {k === "custom" && <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="rtmps://live.example.com/app" aria-label="Stream address" autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-rule bg-card px-3 py-2 font-mono text-xs outline-none focus:border-crimson" />}
                <input value={key} onChange={(e) => setKey(e.target.value)} type="password" placeholder="Stream key" aria-label={`${STREAM_LABEL[k]} stream key`} autoComplete="off"
                  className="mt-2 w-full rounded-xl border border-rule bg-card px-3 py-2 font-mono text-xs outline-none focus:border-crimson" />
                <p className="mt-1.5 text-[11px] text-slate">Kept encrypted. #NotesApp only uses it to send your lives, and only shows its last four characters. You can reset it on {k === "custom" ? "the service" : STREAM_LABEL[k]} any time.</p>
                {err && <p className="mt-1.5 text-xs text-crimson" role="alert">{err}</p>}
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={busy || key.trim().length < 8 || (k === "custom" && !url.trim())} onClick={() => void save()} className="btn-primary !px-4 !py-1.5 text-xs disabled:opacity-50">{busy ? "Saving…" : "Save key"}</button>
                  {c?.saved && <button type="button" disabled={busy} onClick={() => void remove(k)} className="rounded-full border border-rule px-3 py-1.5 font-ui text-xs font-semibold text-crimson">Remove</button>}
                  <button type="button" onClick={() => setEditing(null)} className="rounded-full px-3 py-1.5 font-ui text-xs font-semibold text-slate">Cancel</button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {ready && <p className="mt-2 text-[11px] text-slate">Up to {STREAMS_MAX} at once. &quot;Connect with YouTube&quot; and &quot;Connect with Facebook&quot; buttons come later, so you sign in once instead of pasting a key.</p>}
    </div>
  );
}
