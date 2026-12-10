import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { gateJournal } from "./content-checks-server";
import { isContentCheckError } from "./content-checks";
import { notifyNewPostServer } from "./new-post-notify";
import { notifyMentions } from "./mentions-server";
import { notifyBell } from "./email";
import { emitWebhook } from "./webhooks";
import { postJson } from "./api-v1";

// Scheduled journals ("Publish later" in the editor, components/NoteForm.tsx). The writer saves a draft with `publishAt` (an ISO time);
// the reminders cron (/api/cron/reminders, every ~15 minutes) publishes each one that's due, as the writer would: the AI content check
// first (gateJournal, the same check as Publish now), then status published with the date set to now, the followers' and @mentions'
// bells, and the post.published webhook. The writer gets a bell either way. A post the check stops stays a draft with `scheduleError`,
// and its time is cleared so it isn't tried again. Nothing here runs for a note that is already published or has no time.
const PER_RUN = 40;

export type ScheduleDeps = {
  gate?: typeof gateJournal;
  bell?: typeof notifyBell;
  followers?: typeof notifyNewPostServer;
  mentions?: typeof notifyMentions;
  webhook?: typeof emitWebhook;
};

export async function publishScheduledNotes(db: Firestore, now = new Date(), deps: ScheduleDeps = {}): Promise<{ published: number; stopped: number; skipped: number }> {
  const gate = deps.gate ?? gateJournal, bell = deps.bell ?? notifyBell;
  const out = { published: 0, stopped: 0, skipped: 0 };
  const due = await db.collection("notes").where("publishAt", "<=", now.toISOString()).orderBy("publishAt").limit(PER_RUN).get();
  for (const d of due.docs) {
    const n = d.data();
    const writer = String(n.writerUid || n.authorUid || "");
    // Already published (by hand, before its time) or not anyone's: just clear the time.
    if (n.status !== "draft" || !writer || typeof n.publishAt !== "string") {
      await d.ref.update({ publishAt: FieldValue.delete() });
      out.skipped++;
      continue;
    }
    // Claim it, so two runs at once never publish it twice.
    const claimed = await db.runTransaction(async (t) => {
      const cur = (await t.get(d.ref)).data();
      if (!cur || cur.status !== "draft" || cur.publishAt !== n.publishAt || cur.publishingAt) return false;
      t.update(d.ref, { publishingAt: now.toISOString() });
      return true;
    });
    if (!claimed) { out.skipped++; continue; }
    const title = String(n.title ?? "your journal");
    try {
      await gate(db, writer, n, d.ref.path); // AI content checks
    } catch (e) {
      const msg = isContentCheckError(e) ? (e as Error).message : "";
      if (!msg) {
        await d.ref.update({ publishingAt: FieldValue.delete() }); // a hiccup: tried again on the next run
        console.error("scheduled publish check failed", d.id, e);
        out.skipped++;
        continue;
      }
      await d.ref.update({ publishAt: FieldValue.delete(), publishingAt: FieldValue.delete(), scheduleError: msg });
      await bell({ uid: writer, type: "content_check", linkHref: `/write/${d.id}/edit`, message: `“${title}” wasn't published at its time: ${msg} It's still a draft.` }).catch(() => {});
      out.stopped++;
      continue;
    }
    const date = now.toISOString();
    await d.ref.update({ status: "published", date, publishAt: FieldValue.delete(), publishingAt: FieldValue.delete(), scheduleError: FieldValue.delete() });
    out.published++;
    const href = `/journals/${String(n.slug ?? d.id)}`;
    await bell({ uid: writer, type: "new_post", linkHref: href, message: `“${title}” is published, as you scheduled.` }).catch(() => {});
    await (deps.followers ?? notifyNewPostServer)(db, d.id, now).catch(() => null);
    const text = `${String(n.excerpt ?? "")}\n\n${String(n.content ?? "")}`;
    if (text.includes("@")) {
      await (deps.mentions ?? notifyMentions)(db, {
        kind: "journal", sourceId: d.id, text, markdown: true,
        author: { uid: String(n.authorUid ?? writer), name: String(n.author ?? "Someone"), username: String(n.authorUsername ?? ""), avatar: String(n.author_avatar ?? "") },
        where: `in “${title}”`, linkHref: href,
      }, now).catch(() => null);
    }
    if (n.authorUid) void Promise.resolve((deps.webhook ?? emitWebhook)(String(n.authorUid), "post.published", postJson(d.id, { ...n, status: "published", date }))).catch(() => {});
  }
  return out;
}
