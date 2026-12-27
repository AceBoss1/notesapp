"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { DeletePreview, OwnerCard as Card } from "@/lib/community-owner-server";
import { ConfirmDelete, OwnerDialog, dangerButton } from "@/components/ConfirmDelete";
import { capi, field } from "./api";
import { mainHref } from "./place";

// The end of the Admin tab, for the owner only: hand the community to another member (they accept or decline), or delete it. The rules are
// lib/community-owner-server.ts. OfferBanner is what the member it's offered to sees on the community's page.
const day = (iso: string) => new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "long" });
const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString()} ${x === 1 ? one : many}`;
const said = (e: unknown, or: string) => (e instanceof Error && e.message ? e.message : or);

export default function OwnerCard({ cid, name }: { cid: string; name: string }) {
  const router = useRouter();
  const [card, setCard] = useState<Card | null>(null);
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [delError, setDelError] = useState("");
  const load = useCallback(() => capi<Card>(`/api/community?id=${cid}&owner=1`).then(setCard).catch((e) => setError(said(e, "Couldn't load this."))), [cid]);
  useEffect(() => { load(); }, [load]);

  async function act(body: Record<string, unknown>) {
    setBusy(true); setError("");
    try { await capi("/api/community", { id: cid, ...body }); setTo(""); await load(); }
    catch (e) { setError(said(e, "Couldn't do that.")); }
    finally { setBusy(false); }
  }
  async function askDelete() {
    setBusy(true); setDelError("");
    try { setPreview((await capi<{ preview: DeletePreview }>(`/api/community?id=${cid}&deleting=1`)).preview); }
    catch (e) { setDelError(said(e, "Couldn't load this.")); }
    finally { setBusy(false); }
  }
  const p = preview;
  const goes = p ? [
    p.posts ? `Its page, all ${n(p.posts, "post")} and their comments` : "Its page",
    ...(p.circles ? [`${n(p.circles, "Circle")}, with ${p.circles === 1 ? "its" : "their"} messages and files`] : []),
    "The member list and join requests",
    ...(p.events ? [`${n(p.events, "coming event is", "coming events are")} cancelled, and the people going are told`] : []),
  ] : [];
  const others = (p?.members ?? 1) - 1;
  return (
    <section className="card p-5" aria-label="Hand over or delete">
      <h3 className="font-display text-xl text-ink">Hand over or delete</h3>
      <p className="mt-1 text-sm text-slate">Only you, the owner, can see this.</p>
      <div className="mt-4 grid gap-5 md:grid-cols-2 md:gap-0">
        <div className="md:pr-6">
          <h4 className="font-ui text-sm font-bold text-ink">Hand it to another member</h4>
          {card?.offer ? (
            <>
              <p className="mt-2 text-sm text-ink">Offered to <strong>{card.offer.toName}</strong> @{card.offer.toUsername}. They have until {day(card.offer.expiresAt)} to accept. Until then it&apos;s still yours.</p>
              <button type="button" disabled={busy} onClick={() => void act({ action: "handover_cancel" })} className="btn-ghost mt-3 !px-5 !py-2.5">Take the offer back</button>
            </>
          ) : (
            <form onSubmit={(e) => { e.preventDefault(); if (to.trim()) void act({ action: "handover", to }); }}>
              <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="@username" aria-label="Their username" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={41} className={`${field} mt-2 md:max-w-sm`} />
              <p className="mt-2 text-xs text-slate">They get 14 days to accept. Until then it&apos;s still yours. You&apos;ll stay on as an admin.</p>
              <button type="submit" disabled={busy || !to.trim()} className="btn-primary mt-3 !px-5 !py-2.5 disabled:opacity-50">Offer it to them</button>
            </form>
          )}
          {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
        </div>
        <div className="border-t border-rule pt-5 md:border-l md:border-t-0 md:pl-6 md:pt-0">
          <h4 className="font-ui text-sm font-bold text-ink">Delete the community</h4>
          <p className="mt-2 text-xs text-slate">Closes it for everyone, with its posts, Circles and member list. This can&apos;t be undone.</p>
          <button type="button" disabled={busy} onClick={() => void askDelete()} className={`${dangerButton} mt-3 max-w-full break-words`}>Delete {name}</button>
          {delError && <p className="mt-2 text-sm text-red-700" role="alert">{delError}</p>}
        </div>
      </div>
      {p && (
        <ConfirmDelete
          name={p.name} blockers={p.blockers} goes={goes}
          lead={`This can't be undone.${others > 0 ? ` ${others === 1 ? "Its other member gets" : `Its ${others.toLocaleString()} other members get`} a bell.` : ""}`}
          kept={["Receipts for gifts and tickets, and money you've earned", "Anything reported to #NotesApp", "Its address, which nobody else can take"]}
          onDelete={async (typed) => { await capi("/api/community", { action: "delete", id: cid, name: typed }); const next = mainHref("/community"); if (next.startsWith("/")) router.replace(next); else window.location.href = next; }}
          onClose={() => setPreview(null)}
        />
      )}
    </section>
  );
}

export type Offered = { fromName: string; expiresAt: string; giving: boolean };
export function OfferBanner({ cid, name, offered, onChange }: { cid: string; name: string; offered: Offered; onChange: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sure, setSure] = useState(false);
  const first = offered.fromName.split(/\s+/)[0];
  async function answer(accept: boolean) {
    setBusy(true); setError("");
    try { await capi("/api/community", { action: "handover_answer", id: cid, accept }); setSure(false); onChange(); }
    catch (e) { setError(said(e, "Couldn't do that.")); }
    finally { setBusy(false); }
  }
  return (
    <section className="card mb-6 border-crimson/30 p-5" aria-label="An offer to you">
      <h2 className="break-words font-display text-2xl text-ink">{offered.fromName} wants to hand {name} to you</h2>
      <p className="mt-2 text-sm text-slate">If you accept:</p>
      <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate">
        <li>you own it, and you can hand it on or delete it</li>
        <li>{offered.giving ? `new gifts to it are paid to your bank account; earlier ones stay with ${first}` : "if it takes gifts, new ones are paid to your bank account"}</li>
        <li>your plan sets how many members it can have, and whether it has Circles</li>
        <li>the verified tick stays only if your own account is verified</li>
        <li>{first} stays on as an admin</li>
      </ul>
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void answer(true)} className="btn-primary !px-5 !py-2.5 disabled:opacity-50">Accept</button>
        <button type="button" disabled={busy} onClick={() => setSure(true)} className="btn-ghost !px-5 !py-2.5">No, thanks</button>
      </div>
      {error && !sure && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
      <p className="mt-3 text-xs text-slate">Open until {day(offered.expiresAt)}</p>
      {sure && (
        <OwnerDialog title="Say no to this?" busy={busy} onClose={() => setSure(false)}>
          <p className="mt-2 text-sm text-slate">{name} stays with {offered.fromName}, who gets a bell.</p>
          {error && <p className="mt-2 text-sm text-red-700" role="alert">{error}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void answer(false)} className="btn-primary !px-5 !py-2.5">Say no</button>
            <button type="button" disabled={busy} onClick={() => setSure(false)} className="btn-ghost !px-5 !py-2.5">Go back</button>
          </div>
        </OwnerDialog>
      )}
    </section>
  );
}
