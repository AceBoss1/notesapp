"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import { useAdminCall } from "@/lib/useAdminCall";
import { DRAMA_SEED_SHOWS, readZip, seedFileRole } from "@/lib/drama-seeds";
import type { DramaSeedPlan } from "@/lib/drama-seeds-server";

type Picked = { text: Record<string, Record<number, string>>; cover: Record<string, Record<number, File>>; ignored: string[] };
const empty = (): Picked => ({ text: {}, cover: {}, ignored: [] });
const COVER_TYPE: Record<string, string> = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
async function sha256(f: Blob) {
  const h = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
  return Array.from(new Uint8Array(h), (x) => x.toString(16).padStart(2, "0")).join("");
}

// Admin → NotesDrama: "Seed dramas" (lib/drama-seeds.ts, POST /api/admin/drama-seeds). Pick the season files and covers (or one zip
// of them); the page says what it found and what each season will become, then one confirm seeds them in order: each season's words,
// then its cover. Seeding again rewrites the same seasons, so pressing twice is safe. The author's older copy of a show is deleted only
// when its box is ticked. Super admins and the owner only; the card hides itself for anyone else.
export default function DramaSeedsCard({ user }: { user: User }) {
  const call = useAdminCall(user, "/api/admin/drama-seeds");
  const [plans, setPlans] = useState<DramaSeedPlan[] | null>(null);
  const [hidden, setHidden] = useState(false);
  const [picked, setPicked] = useState<Picked>(empty());
  const [publish, setPublish] = useState(true);
  const [dropOld, setDropOld] = useState<Record<string, boolean>>({});
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try { setPlans((await call()).plans); } catch (e) { const m = e instanceof Error ? e.message : ""; if (/staff|super/i.test(m)) setHidden(true); else setError(m || "Couldn't load the dramas."); }
  }, [call]);
  useEffect(() => { void load(); }, [load]);

  async function pick(files: FileList | null) {
    setError(""); setLog([]); setConfirming(false);
    const next = empty();
    const add = (name: string, blob: Blob) => {
      const role = seedFileRole(name);
      if (!role) { next.ignored.push(name.split("/").pop() || name); return; }
      if (role.kind === "cover") {
        const ext = name.split(".").pop()!.toLowerCase();
        (next.cover[role.key] ??= {})[role.season] = new File([blob], name.split("/").pop() || name, { type: COVER_TYPE[ext] });
      } else return blob.text().then((t) => { (next.text[role.key] ??= {})[role.season] = t; });
    };
    try {
      for (const f of Array.from(files ?? [])) {
        if (/\.zip$/i.test(f.name)) for (const e of await readZip(await f.arrayBuffer())) await add(e.name, new Blob([e.data]));
        else await add(f.webkitRelativePath || f.name, f);
      }
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't read those files."); }
    setPicked(next);
  }

  const count = (o: Record<string, Record<number, unknown>>) => Object.values(o).reduce((n, x) => n + Object.keys(x).length, 0);
  const texts = count(picked.text), covers = count(picked.cover);

  async function seed() {
    setBusy(true); setError(""); setConfirming(false);
    const say = (m: string) => setLog((l) => [...l, m]);
    try {
      for (const show of DRAMA_SEED_SHOWS) {
        const t = picked.text[show.key] ?? {}, c = picked.cover[show.key] ?? {};
        if (!Object.keys(t).length && !Object.keys(c).length) continue;
        for (let n = 1; n <= show.seasons; n++) {
          if (t[n]) {
            say(`${show.title}, Season ${n}: laying out…`);
            const r = await call({ action: "season", key: show.key, season: n, text: t[n], publish, confirm: true });
            say(`${show.title}, Season ${n}: ${r.created ? "created" : "rewritten"}, ${plural(r.episodes, "episode")}, ${plural(r.scenes, "panel")}, ${r.status}.`);
          }
          if (c[n]) {
            const file = c[n], hash = await sha256(file);
            const start = await call({ action: "cover-start", key: show.key, season: n, type: file.type, size: file.size, hash, confirm: true });
            if (start.skip) { say(`${show.title}, Season ${n}: cover already there.`); continue; }
            const put = await fetch(start.uploadUrl, { method: "PUT", headers: { "Content-Type": file.type }, body: file });
            if (!put.ok) throw new Error(`The cover for ${show.title}, Season ${n} didn't upload. Press Seed again to carry on.`);
            await call({ action: "cover-done", key: show.key, season: n, uploadId: start.uploadId, hash, confirm: true });
            say(`${show.title}, Season ${n}: cover added.`);
          }
        }
        if (dropOld[show.key]) {
          const r = await call({ action: "delete-old", key: show.key, confirm: true });
          say(`${show.title}: ${r.deleted.length ? `deleted the old copy (${plural(r.deleted.length, "series")}).` : "no old copy to delete."}`);
        }
      }
      say("Done.");
    } catch (e) { setError(`${e instanceof Error ? e.message : "Something went wrong."} Seasons already done stay done; press Seed again to carry on.`); }
    finally { setBusy(false); await load(); }
  }

  if (hidden) return null;
  return (
    <div className="card mt-8 p-4 sm:p-5" data-testid="drama-seeds">
      <p className="mt-1 text-sm text-slate">Load a long drama as one show in seasons: every season&apos;s episodes word for word, a cover for each season, and the seasons linked so viewers move from one to the next.</p>
      <p className="mt-1 text-sm text-slate">Long dramas by Emmanuel Adams, each loaded as one show in seasons, with a cover for each season. Pick the season files and covers, or one zip of them. Seeding again rewrites the same seasons; it never makes a copy.</p>
      {error && <p className="mt-3 text-sm text-crimson" role="alert">{error}</p>}
      {!plans && !error && <p className="mt-3 text-sm text-slate">Checking…</p>}
      <ul className="mt-4 space-y-4">
        {(plans ?? []).map((p) => {
          const t = picked.text[p.key] ?? {}, c = picked.cover[p.key] ?? {};
          return (
            <li key={p.key} className="rounded-xl border border-rule bg-paper p-3 sm:p-4" data-testid={`drama-seed-${p.key}`}>
              <p className="font-semibold text-ink">{p.title}</p>
              <p className="text-xs text-slate">{p.seasons} seasons · by <Link href={`/u/${p.ownerUsername}`} className="text-crimson">@{p.ownerUsername}</Link>{p.music ? ` · background music: ${p.music}` : ""}</p>
              {p.blocked && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{p.blocked}</p>}
              <ul className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                {p.plan.map((s) => (
                  <li key={s.id}>
                    <span className="font-semibold text-ink">Season {s.season}</span>{" "}
                    {s.exists ? <Link href={s.status === "published" ? `/drama/${s.id}` : `/drama/studio/${s.id}`} className="text-crimson">{s.status === "published" ? "published" : "draft"}, {plural(s.episodes ?? 0, "episode")}</Link> : <span className="text-slate">not seeded yet</span>}
                    {" · "}<span className={t[s.season] ? "text-emerald-800" : "text-slate"}>{t[s.season] ? "text picked" : "no text picked"}</span>
                    {" · "}<span className={c[s.season] ? "text-emerald-800" : "text-slate"}>{c[s.season] ? "cover picked" : s.hasCover ? "has a cover" : "no cover"}</span>
                  </li>
                ))}
              </ul>
              {p.old.length > 0 && (
                <label className="mt-3 flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-1" checked={!!dropOld[p.key]} onChange={(e) => setDropOld((d) => ({ ...d, [p.key]: e.target.checked }))} />
                  <span>After seeding, delete the old {p.title} ({p.old.map((o) => `${plural(o.episodes, "episode")}, ${o.status}`).join("; ")}). Its views and readers&apos; places go with it.</span>
                </label>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-4 space-y-3">
        <label className="block text-sm">
          <span className="font-semibold text-ink">Season files and covers</span>
          <input type="file" multiple accept=".zip,.txt,.jpg,.jpeg,.png,.webp" disabled={busy} onChange={(e) => void pick(e.target.files)} className="mt-1 block w-full text-sm" />
        </label>
        {(texts > 0 || covers > 0) && <p className="text-sm text-ink">Found {plural(texts, "season file")} and {plural(covers, "cover")}.{picked.ignored.length ? ` Left out ${plural(picked.ignored.length, "file")} that aren't season files or covers.` : ""}</p>}
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          <span>Publish each season, so it shows on NotesDrama straight away. Unticked, new seasons are drafts and seasons already published stay published.</span>
        </label>
        {confirming ? (
          <div className="rounded-lg border border-crimson/30 bg-card p-3 text-sm">
            <p>Seed {plural(texts, "season")} and {plural(covers, "cover")}{publish ? ", published" : ""}{Object.values(dropOld).some(Boolean) ? ", then delete the old copy you ticked" : ""}?</p>
            <div className="mt-2 flex gap-2">
              <button disabled={busy} onClick={() => void seed()} className="btn-primary !px-4 !py-1.5 text-xs">Confirm</button>
              <button disabled={busy} onClick={() => setConfirming(false)} className="btn-ghost !px-4 !py-1.5 text-xs">Cancel</button>
            </div>
          </div>
        ) : (
          <button disabled={busy || (!texts && !covers) || !plans} onClick={() => { setConfirming(true); setLog([]); }} className="btn-primary !px-4 !py-1.5 text-xs">{busy ? "Seeding…" : "Seed"}</button>
        )}
        {log.length > 0 && <ul className="max-h-64 space-y-0.5 overflow-auto rounded-lg bg-card p-3 text-xs text-ink" role="status">{log.map((m, i) => <li key={i}>{m}</li>)}</ul>}
      </div>
    </div>
  );
}
