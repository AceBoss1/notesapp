import type { Firestore } from "firebase-admin/firestore";
import { CHANGELOG, type Release } from "./changelog";
import { setting } from "@/lib/config";
import { SITE_URL } from "@/lib/host";

// New releases in the changelog are posted to the #announcements channel of the #NotesApp Discord, through a channel webhook
// (DISCORD_CHANGELOG_WEBHOOK_URL). The cron job checks every run; each version is posted once (announcements/discord_<version> records
// it, created before posting so two runs can't both post). The very first run posts only the newest release, not the whole history.
// The job runs first in the reminders cron (v0.292.2): at the end of ~58 jobs it was cut off by the run's 5-minute limit.
export const MAX_PER_RUN = 3;
// More than this many releases waiting (the posts stopped for a while): one catch-up message lists them all instead of a post each,
// so the channel isn't flooded. Set to Infinity to post every missed release on its own, MAX_PER_RUN a run.
export const CATCH_UP_AFTER = 6;
const POST_TIMEOUT_MS = 10_000; // a Discord that doesn't answer can't hold up the rest of the cron run
const KIND = { added: "✨ Added", changed: "🔄 Changed", fixed: "🛠 Fixed" } as const;

export const isDiscordWebhook = (u: string) => /^https:\/\/(?:discord\.com|discordapp\.com|ptb\.discord\.com|canary\.discord\.com)\/api\/webhooks\/\d+\/[\w-]+$/.test(u);

// One message per release: the version as the title (linking to /changelog), each line under its kind, in the brand colour.
export function releaseMessage(r: Release, site = SITE_URL) {
  let description = r.changes.map((c) => `**${KIND[c.kind]}:** ${c.text}`).join("\n\n");
  if (description.length > 3900) description = `${description.slice(0, 3880).replace(/\s+\S*$/, "")}…\n\nRead the rest on the changelog.`;
  const day = new Date(`${r.date}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  return {
    username: "Changelog Bot",
    allowed_mentions: { parse: [] as string[] }, // never pings anyone
    embeds: [{ title: `#NotesApp ${r.version}`, url: `${site}/changelog`, description, color: 0x7a0328, footer: { text: `Released ${day}` } }],
  };
}

// One message for many missed releases: each version (linking to /changelog) with its first line, oldest first.
export function catchUpMessage(rs: Release[], site = SITE_URL) {
  const line = (r: Release) => { const t = r.changes[0]?.text ?? ""; return `**${r.version}** ${t.length > 110 ? `${t.slice(0, 108).replace(/\s+\S*$/, "")}…` : t}`; };
  const lines: string[] = [];
  let used = 0;
  for (const r of rs) {
    const l = line(r);
    if (used + l.length + 1 > 3700) { lines.push(`…and ${rs.length - lines.length} more on the changelog.`); break; }
    lines.push(l); used += l.length + 1;
  }
  return {
    username: "Changelog Bot",
    allowed_mentions: { parse: [] as string[] },
    embeds: [{ title: `#NotesApp: ${rs.length} releases, ${rs[0].version} to ${rs[rs.length - 1].version}`, url: `${site}/changelog`, description: lines.join("\n"), color: 0x7a0328, footer: { text: "Every change is on the changelog" } }],
  };
}

export class DiscordError extends Error { constructor(readonly status: number) { super(`Discord answered ${status}`); } }
export type DiscordPost = (url: string, body: unknown) => Promise<void>;
const realPost: DiscordPost = async (url, body) => {
  const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(POST_TIMEOUT_MS) });
  if (!r.ok) throw new DiscordError(r.status);
};
// 400: Discord refused this one message (its content), so it is skipped rather than blocking every release after it. Anything else
// (the webhook gone, 429, 5xx, no answer) is tried again next run.
const refusedMessage = (e: unknown) => e instanceof DiscordError && e.status === 400;

export async function announceReleases(db: Firestore, post: DiscordPost = realPost, list: Release[] = CHANGELOG, url = setting("DISCORD_CHANGELOG_WEBHOOK_URL") ?? ""): Promise<string[]> {
  if (!url || !isDiscordWebhook(url) || !list.length) return [];
  const state = db.doc("announcements/discord");
  const last = String((await state.get()).data()?.version ?? "");
  const at = list.findIndex((r) => r.version === last);
  // Newest first in the changelog: everything above the last one posted, oldest of those first. Nothing posted yet (or it's gone): just the newest.
  const waiting = (at === -1 ? list.slice(0, 1) : list.slice(0, at)).reverse(); // not yet posted, oldest first
  const posted: string[] = [];
  const mark = (key: string) => db.doc(`announcements/discord_${key.replace(/[^\w.-]/g, "_")}`);
  const done = (version: string) => state.set({ version, at: new Date().toISOString() });
  if (waiting.length > CATCH_UP_AFTER) {
    const newest = waiting[waiting.length - 1].version;
    const m = mark(`catchup_${newest}`);
    try { await m.create({ versions: waiting.map((r) => r.version), at: new Date().toISOString() }); } catch { return []; } // another run has it
    let sent = true;
    try { await post(url, catchUpMessage(waiting)); }
    catch (e) { if (!refusedMessage(e)) { await m.delete().catch(() => {}); throw e; } console.error("[discord] catch-up message refused", e); sent = false; }
    await done(newest);
    return sent ? waiting.map((r) => r.version) : [];
  }
  for (const r of waiting.slice(0, MAX_PER_RUN)) {
    const m = mark(r.version);
    try { await m.create({ version: r.version, at: new Date().toISOString() }); } catch { continue; } // another run has it
    try { await post(url, releaseMessage(r)); posted.push(r.version); }
    catch (e) { if (!refusedMessage(e)) { await m.delete().catch(() => {}); throw e; } console.error(`[discord] ${r.version} refused`, e); } // else skipped
    await done(r.version);
  }
  return posted;
}
