"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import Link from "@/components/IntentLink";
import { hasDept, type Access } from "@/lib/admin-access";
import { LIMITS, LIMIT_TIERS, LIMIT_TIER_LABEL, type LimitTable } from "@/lib/limits";
import { ROOM_SETTINGS, type RoomSettingDef, type RoomSettings } from "@/lib/rooms";
import { CORNER_LABEL, WATERMARK_CORNERS, WATERMARK_SETTINGS, type WatermarkSettings } from "@/lib/media-mark";

// Admin → Content → <product>: the product's settings, in one place. Nothing here is new: each setting already exists and does the
// same thing wherever it's changed. What a product has in Admin → Limits (its plan limits, its audio room and paid-live settings, the
// Media watermark) is edited here through the same /api/admin/limits, so a change on either page is the same saved value; the rest of
// the page is the product's other settings pages (Pricing, Video storage, ...) as links, and the fixed rules the product follows.
// Editing needs Product & tech (the API's own rule); everyone else sees where the settings are and who changes them.
export type RoomGroup = NonNullable<RoomSettingDef["group"]> | "";
export type Elsewhere = { href: string; label: string; note: string };
export type Fact = { label: string; value: string };
const ROOM_HEADING: Record<RoomGroup, string> = { "": "Audio rooms", live: "Live mode (video in relay rooms)", paid: "Paid lives", ppm: "Pay-per-minute sessions", guests: "Guests in lives (watching without an account)", pop: "Live popularity" };

export default function ProductSettings({ user, access, limitGroups = [], roomGroups = [], watermark = false, elsewhere = [], facts = [], none, children }: {
  user: User; access: Access | null; limitGroups?: string[]; roomGroups?: RoomGroup[]; watermark?: boolean; elsewhere?: Elsewhere[]; facts?: Fact[];
  none?: string; // said when the product has no setting of its own anywhere
  children?: React.ReactNode; // the product's own settings panels
}) {
  const editable = hasDept(access, "product") && (limitGroups.length > 0 || roomGroups.length > 0 || watermark);
  const [table, setTable] = useState<LimitTable | null>(null);
  const [rooms, setRooms] = useState<RoomSettings | null>(null);
  const [mark, setMark] = useState<WatermarkSettings | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const call = useCallback(async (body?: unknown) => {
    const r = await fetch("/api/admin/limits", body
      ? { method: "POST", headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }
      : { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || "Something went wrong");
    setTable(j.limits); setRooms(j.rooms); setMark(j.watermark);
  }, [user]);
  useEffect(() => { if (editable) call().catch((e) => setError(e.message)); }, [editable, call]);

  async function save() {
    if (!table) return;
    setBusy(true); setError(""); setSaved(false);
    // The whole plan table goes back (the API saves it whole); rooms and the watermark only when this page shows them.
    try { await call({ limits: table, ...(roomGroups.length && rooms ? { rooms } : {}), ...(watermark && mark ? { watermark: mark } : {}) }); setSaved(true); }
    catch (e) { setError(e instanceof Error ? e.message : "Something went wrong"); }
    finally { setBusy(false); }
  }
  const setLimit = (key: string, tier: string, v: string) => { setSaved(false); setTable((t) => t && ({ ...t, [key]: { ...t[key as keyof LimitTable], [tier]: v === "" ? NaN : Number(v) } })); };
  const rows = LIMITS.filter((l) => limitGroups.includes(l.group));
  const nothing = !editable && !rows.length && !roomGroups.length && !watermark && !elsewhere.length && !facts.length && !children;

  return (
    <section className="mt-12" aria-labelledby="settings">
      <h2 id="settings" className="font-display text-2xl text-ink">Settings</h2>
      {(nothing || none) && <p className="mt-2 text-sm text-slate">{none ?? "This product has no settings of its own yet."}</p>}
      {children}

      {(rows.length > 0 || roomGroups.length > 0 || watermark) && !editable && (
        <p className="mt-4 text-sm text-slate">
          {[rows.length ? `its plan limits (${limitGroups.join(", ")})` : "", roomGroups.length ? `its ${roomGroups.map((g) => ROOM_HEADING[g].toLowerCase()).join(", ")} settings` : "", watermark ? "the Media watermark" : ""].filter(Boolean).join(", ").replace(/^./, (c) => c.toUpperCase())} are
          changed by Product &amp; tech, here or in <Link href="/admin/limits" className="text-crimson underline">Admin → Limits</Link>.
        </p>
      )}
      {editable && error && <p className="mt-3 text-sm text-red-700" role="alert">{error}</p>}
      {editable && !table && !error && <p className="mt-3 text-sm text-slate">Loading the settings…</p>}

      {editable && table && rows.length > 0 && (
        <div className="mt-6">
          <h3 className="font-ui text-sm font-bold text-ink">Limits by plan</h3>
          <p className="mt-1 text-sm text-slate">The same rows as Admin → Limits: ticked means the plan has it; 0 in a row marked &ldquo;0 = no limit&rdquo; means no limit. A saved change applies sitewide within about 30 seconds.</p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead><tr className="border-b border-rule text-left text-xs text-slate"><th className="py-2 pr-4 font-normal">Setting</th>{LIMIT_TIERS.map((t) => <th key={t} className="px-2 py-2 font-normal">{LIMIT_TIER_LABEL[t]}</th>)}</tr></thead>
              <tbody>
                {rows.map((l) => (
                  <Fragment key={l.key}>
                    <tr className="border-b border-rule">
                      <td className="py-2 pr-4">{l.label} {l.kind !== "switch" && <span className="text-slate">({l.unit}, {l.min}–{l.max.toLocaleString("en-GB")})</span>}</td>
                      {LIMIT_TIERS.map((t) => (
                        <td key={t} className="px-2 py-2">
                          {l.kind === "switch"
                            ? <input type="checkbox" checked={table[l.key][t] > 0} onChange={(e) => setLimit(l.key, t, e.target.checked ? "1" : "0")} aria-label={`${l.label}, ${LIMIT_TIER_LABEL[t]}`} className="h-4 w-4 accent-crimson" />
                            : <input type="number" inputMode="numeric" min={l.min} max={l.max} step={1} value={Number.isNaN(table[l.key][t]) ? "" : table[l.key][t]} onChange={(e) => setLimit(l.key, t, e.target.value)} aria-label={`${l.label}, ${LIMIT_TIER_LABEL[t]}`} className="w-20 rounded border border-rule px-2 py-1" />}
                        </td>
                      ))}
                    </tr>
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {editable && table && rooms && roomGroups.map((g) => (
        <div key={g || "rooms"} className="mt-6">
          <h3 className="font-ui text-sm font-bold text-ink">{ROOM_HEADING[g]}</h3>
          <table className="mt-2 w-full border-collapse text-sm"><tbody>
            {ROOM_SETTINGS.filter((a) => (a.group ?? "") === g).map((a) => (
              <tr key={a.key} className="border-b border-rule">
                <td className="py-2 pr-4">{a.label} {a.kind !== "switch" && <span className="text-slate">({a.unit}, {a.min}–{a.max.toLocaleString("en-GB")}; default {a.def.toLocaleString("en-GB")})</span>}</td>
                <td className="px-2 py-2">{a.kind === "switch"
                  ? <input type="checkbox" checked={rooms[a.key] > 0} onChange={(e) => { setSaved(false); setRooms({ ...rooms, [a.key]: e.target.checked ? 1 : 0 }); }} aria-label={a.label} className="h-4 w-4 accent-crimson" />
                  : <input type="number" inputMode="numeric" min={a.min} max={a.max} step={1} value={Number.isNaN(rooms[a.key]) ? "" : rooms[a.key]} onChange={(e) => { setSaved(false); setRooms({ ...rooms, [a.key]: e.target.value === "" ? NaN : Number(e.target.value) }); }} aria-label={a.label} className="w-24 rounded border border-rule px-2 py-1" />}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      ))}

      {editable && table && watermark && mark && (
        <div className="mt-6">
          <h3 className="font-ui text-sm font-bold text-ink">Media watermark</h3>
          <p className="mt-1 text-sm text-slate">The NotesApp mark drawn into every Media picture and video (ClockIt-Na included), published live replay, shop item photo, service picture and journal picture. A change applies to new uploads only.</p>
          <table className="mt-2 w-full border-collapse text-sm"><tbody>
            {WATERMARK_SETTINGS.map((a) => (
              <tr key={a.key} className="border-b border-rule">
                <td className="py-2 pr-4">{a.label} {a.kind !== "corner" && <span className="text-slate">({a.unit}, {a.min}–{a.max}; default {a.def})</span>}</td>
                <td className="px-2 py-2">{a.kind === "corner"
                  ? <select value={mark[a.key]} onChange={(e) => { setSaved(false); setMark({ ...mark, [a.key]: Number(e.target.value) }); }} aria-label={a.label} className="rounded border border-rule px-2 py-1">
                      {WATERMARK_CORNERS.map((c, i) => <option key={c} value={i}>{CORNER_LABEL[c]}</option>)}
                    </select>
                  : <input type="number" inputMode="numeric" min={a.min} max={a.max} step={1} value={Number.isNaN(mark[a.key]) ? "" : mark[a.key]} onChange={(e) => { setSaved(false); setMark({ ...mark, [a.key]: e.target.value === "" ? NaN : Number(e.target.value) }); }} aria-label={a.label} className="w-24 rounded border border-rule px-2 py-1" />}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      {editable && table && (
        <div className="mt-4 flex items-center gap-3">
          <button type="button" onClick={save} disabled={busy} className="btn-primary disabled:opacity-50">{busy ? "Saving…" : "Save settings"}</button>
          {saved && <span className="text-sm text-green-700" role="status">Saved. It&apos;s live.</span>}
        </div>
      )}

      {elsewhere.length > 0 && (
        <div className="mt-8">
          <h3 className="font-ui text-sm font-bold text-ink">Also set elsewhere</h3>
          <ul className="mt-2 space-y-2 text-sm">
            {elsewhere.map((e) => <li key={e.href + e.label}><Link href={e.href} className="font-semibold text-crimson underline">{e.label}</Link> <span className="text-slate">· {e.note}</span></li>)}
          </ul>
        </div>
      )}

      {facts.length > 0 && (
        <div className="mt-8">
          <h3 className="font-ui text-sm font-bold text-ink">Fixed rules</h3>
          <p className="mt-1 text-sm text-slate">Built into the app, not settings: changing one is a code change.</p>
          <ul className="mt-2 space-y-1 text-sm">{facts.map((f) => <li key={f.label} className="flex justify-between gap-3 border-b border-rule py-1"><span>{f.label}</span><b className="text-right text-ink">{f.value}</b></li>)}</ul>
        </div>
      )}
    </section>
  );
}
