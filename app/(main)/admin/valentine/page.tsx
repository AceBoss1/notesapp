"use client";

import { useCallback, useEffect, useState } from "react";
import AdminView, { type Preview, type View } from "@/components/valentine/AdminView";
import { useAdminAuth } from "@/lib/useAdminAuth";
import type { MemberRow } from "@/lib/valentine-server";

// Admin → Growth → Valentine challenge: loads and saves; components/valentine/AdminView.tsx draws it.
export default function AdminValentinePage() {
  const { user, loading } = useAdminAuth();
  const [v, setV] = useState<View | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [members, setMembers] = useState<Record<string, MemberRow[]>>({});
  const [preview, setPreview] = useState<Preview>("");
  const call = useCallback(async (q: string, body?: Record<string, unknown>) => {
    const r = await fetch(`/api/admin/valentine${q}`, { method: body ? "POST" : "GET", headers: { Authorization: `Bearer ${await user!.getIdToken()}`, ...(body ? { "Content-Type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    return j;
  }, [user]);
  const load = useCallback(() => call("").then(setV).catch((e) => setMsg(e.message)), [call]);
  useEffect(() => { if (user) void load(); }, [user, load]);
  const act = async (body: Record<string, unknown>, done: string) => {
    setBusy(true); setMsg("");
    try { await call("", body); setMsg(done); await load(); return true; } catch (e) { setMsg(e instanceof Error ? e.message : "Couldn't do that."); return false; } finally { setBusy(false); }
  };
  if (loading || !user) return <p className="p-6 text-sm text-slate">Loading…</p>;
  if (!v) return <p className="p-6 text-sm text-slate">{msg || "Loading…"}</p>;
  return <AdminView v={v} msg={msg} busy={busy} edit={edit} setEdit={setEdit} act={act} members={members} preview={preview} setPreview={setPreview}
    openMembers={(uid) => void call(`?members=${encodeURIComponent(uid)}`).then((r) => setMembers((m) => ({ ...m, [uid]: r.members }))).catch((e) => setMsg(e.message))} />;
}
