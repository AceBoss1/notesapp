"use client";

import { useState } from "react";
import { api } from "@/lib/moments-client";
import { DISAPPEAR, DISAPPEAR_KEYS, type DisappearKey } from "@/lib/disappearing";
import { LockSheet } from "./ChatLockPad";

// Choosing the timer for disappearing messages (lib/disappearing.ts): Off, 24 hours, 7 days or 90 days.
export default function DisappearSheet({ cid, current, group, onClose, onError }: { cid: string; current: DisappearKey | null; group: boolean; onClose: () => void; onError: (e: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  async function pick(after: DisappearKey | null) {
    if (after === current) { onClose(); return; }
    setBusy(after ?? "off");
    try { await api(`/api/messages/${cid}`, { body: { action: "disappear", after } }); onClose(); }
    catch (e) { onError(e instanceof Error ? e.message : "Couldn't change that."); onClose(); }
  }
  const row = (key: DisappearKey | null, label: string) => (
    <button key={key ?? "off"} type="button" disabled={!!busy} onClick={() => void pick(key)} role="radio" aria-checked={current === key}
      className={`flex w-full items-center justify-between rounded-xl border px-4 py-3 text-left font-ui text-sm font-semibold ${current === key ? "border-crimson bg-crimson/10 text-crimson" : "border-rule text-ink hover:bg-paper"} disabled:opacity-60`}>
      {label}{busy === (key ?? "off") ? <span className="text-xs font-normal">Saving…</span> : current === key ? <span aria-hidden="true">✓</span> : null}
    </button>
  );
  return (
    <LockSheet title="Disappearing messages" icon="⏱" onClose={onClose}>
      <p className="text-sm text-ink">New messages in this chat disappear for everyone after the time you choose. Messages already sent stay as they are.</p>
      <div role="radiogroup" aria-label="Timer" className="mt-3 space-y-2">
        {DISAPPEAR_KEYS.map((k) => row(k, DISAPPEAR[k].label))}
        {row(null, "Off")}
      </div>
      <p className="mt-3 text-xs text-slate">Everyone in the chat sees a line saying you changed it{group ? "; only group admins can change it" : ""}. It can&apos;t stop someone taking a screenshot or forwarding a message first. Pictures and files go with their message, and so do copies kept in Saved.</p>
    </LockSheet>
  );
}
