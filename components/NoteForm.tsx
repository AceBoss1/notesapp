"use client";

import { AUDIENCE_LABEL, SUB_TIERS, noteAudience, type Audience } from "@/lib/fans";
import CoAuthorsPanel from "@/components/CoAuthorsPanel";
import { BOOST_PACKAGES } from "@/lib/boost-config";
import { formatNaira } from "@/lib/booking-time";
import { useLivePricing } from "@/lib/useLivePricing";
import { canLeadCoAuthors } from "@/lib/coauthors";
import Link from "@/components/IntentLink";
import { useRef, useState } from "react";
import NanaAssist from "./NanaAssist";
import { useRouter } from "next/navigation";
import Image from "next/image";
import { Note, slugify, createNote, updateNote, slugTaken, getNoteById, logPublishedFor } from "@/lib/firestore-notes";
import { reportValue } from "@/lib/growth-client";
import { deleteField } from "firebase/firestore";
import { cleanPublishAt, toLocalInput, SCHEDULE_MIN_MINUTES } from "@/lib/scheduled-posts";
import VideoUploader, { VideoValue, videoFromNote } from "@/components/VideoUploader";
import { uploadMarked } from "@/lib/upload";
import { DROP_RING, useFileDrop } from "@/lib/useFileDrop";
import RichTextEditor from "@/components/RichTextEditor";
import { roleLabelFor, type UserProfile } from "@/lib/users";
import { resolveAuthorUsername } from "@/lib/journals-directory";
import { ADMIN_IDENTITIES, keepsWritersByline } from "@/lib/journal-byline";
import TopicPicker from "@/components/TopicPicker";
import { SubtopicChips, TopicSuggestions } from "@/components/NanaSuggest";
import { ensureSubtopics } from "@/lib/subtopics-client";
import type { Subtopic } from "@/lib/subtopics";
import BlockedNotice from "@/components/content-checks/BlockedNotice";
import RulesCard from "@/components/content-checks/RulesCard";
import { requestPass } from "@/lib/content-checks-client";
import { contentCheckOf, type CheckDetail } from "@/lib/content-checks";
import { MAX_NOTE_TAGS, MAX_NOTE_TOPICS, matchTopic, normaliseTag, parseTags, topicLabel, topicsOf } from "@/lib/topics";

// The identities an admin can publish under (Admin → Journals) live in lib/journal-byline.ts.
const AUTHORS = ADMIN_IDENTITIES;

type Props = {
  noteId?: string;
  initial?: Partial<Note>;
  // Set when a member (not an admin picking an identity) is writing: the
  // byline, author id and avatar come from their own profile, and saving
  // returns to their own journal (/write).
  self?: UserProfile;
  // Writing for an organisation as a team member: the organisation is the
  // author (byline, avatar, money), `self` is recorded as the writer.
  org?: { profile: UserProfile };
};

// Stored on new entries as the fallback byline; the journal page shows the live label (roleLabelFor).
function selfRoleLabel(p: UserProfile): string {
  return roleLabelFor(p);
}

export default function NoteForm({ noteId: props_noteId, initial, self, org }: Props) {
  const noteId = props_noteId;
  useLivePricing(); // the boost price below, as set in Admin → Pricing
  const router = useRouter();
  const [title, setTitle] = useState(initial?.title || "");
  const [slug, setSlug] = useState(initial?.slug || "");
  const [slugTouched, setSlugTouched] = useState(!!initial?.slug);
  // Topics: 1 to 3 from the shared list (lib/topics.ts); an older journal starts with the topics its categories and tags mean.
  const [topics, setTopics] = useState<string[]>(initial ? topicsOf(initial) : []);
  // Subtopics chosen from Nana's suggestions: saved as hashtags (new ones are created on save, lib/subtopics-client.ts).
  const [subtopics, setSubtopics] = useState<Subtopic[]>([]);
  // The writer's own hashtags, tidied on save (parseTags); a category that isn't a topic is kept as a hashtag.
  const [tags, setTags] = useState(
    Array.from(new Set([...(initial?.tags || []), ...(initial?.categories || []).filter((c) => !matchTopic(c))].map(normaliseTag).filter(Boolean)))
      .map((t) => `#${t}`).join(" ")
  );
  const [content, setContent] = useState(initial?.content || "");
  // A featured image that was only the video's cover (filled in automatically on save) counts as "not set", so a
  // changed or removed video cover carries through.
  const [featuredImage, setFeaturedImage] = useState(
    initial?.videoPoster && initial.featured_image === initial.videoPoster ? "" : initial?.featured_image || ""
  );
  const [authorName, setAuthorName] = useState<string>(
    initial?.author || AUTHORS[0].name
  );
  // An admin opening a member's or an organisation's entry (to fix it, or to publish it for them): the byline stays the
  // writer's (name, @username, picture, account), whatever an admin identity would be.
  const keepByline = !self && keepsWritersByline(initial);
  const seenCoEdit = useRef(initial?.coEditedAt); // the co-author save this editor was opened with (or the lead last overrode)
  const [status, setStatus] = useState<"draft" | "published">(
    initial?.status || "draft"
  );
  // "Publish later": the journal is saved as a draft with a time, and the server publishes it then (lib/scheduled-posts-server.ts).
  const [later, setLater] = useState(initial?.status !== "published" && !!initial?.publishAt);
  const [laterAt, setLaterAt] = useState(toLocalInput(initial?.publishAt));
  // Who can read it (lib/fans.ts): everyone, or subscribers from a tier up. premium stays true for any subscriber tier, for older readers.
  const [audience, setAudience] = useState<Audience>(noteAudience(initial ?? {}));
  const premium = audience !== "everyone";
  const [offerSwahili, setOfferSwahili] = useState(initial?.offerSwahili || false);
  const [video, setVideo] = useState<VideoValue | null>(videoFromNote(initial));
  const [videoBusy, setVideoBusy] = useState(false);
  const [boostAfter, setBoostAfter] = useState(false);
  const [coOpen, setCoOpen] = useState(false);
  const [uploading, setUploading] = useState(false);
  const featuredDrop = useFileDrop((fs) => { const f = fs.find((x) => x.type.startsWith("image/")); if (f) void uploadFeatured(f); }, true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // AI content checks: what the check found when publishing was stopped (the journal stays a draft), and the id of a new journal that
  // was saved as a draft on the way, so saving again updates it instead of making another.
  const [blocked, setBlocked] = useState<CheckDetail | null>(null);
  const createdId = useRef<string | undefined>(undefined);

  function handleTitleChange(v: string) {
    setTitle(v);
    if (!slugTouched) setSlug(slugify(v));
  }

  async function handleImageUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await uploadFeatured(file);
  }
  async function uploadFeatured(file: File) {
    setUploading(true);
    setError("");
    try {
      // The cover gets the permanent NotesApp mark and the journal author's @username; only the marked copy is kept.
      const url = await uploadMarked(file, "note", noteId);
      setFeaturedImage(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  // Saves the entry (optionally forcing draft). Returns the note id, or null if
  // validation/saving failed (the error is shown on the form).
  async function persist(forceDraft = false): Promise<string | null> {
    setSaving(true);
    setError("");
    setBlocked(null);
    const noteId = props_noteId ?? createdId.current;
    // A member publishing: saved as a draft first, checked, then published with the check's pass (firestore.rules ask for it).
    const checkFirst = !forceDraft && status === "published" && !!self;
    const author = org
      ? { name: org.profile.displayName, role: "Organisation channel", avatar: org.profile.avatar }
      : self
      ? { name: self.displayName, role: selfRoleLabel(self), avatar: self.avatar }
      : AUTHORS.find((a) => a.name === authorName) || AUTHORS[0];
    // Byline fields: left out entirely when an admin saves a writer's entry, so updateDoc keeps the writer's own.
    const byline = keepByline ? {} : {
      author: author.name,
      author_role: author.role,
      author_avatar: author.avatar,
      ...(org && self
        ? { authorUid: org.profile.uid, authorUsername: org.profile.username, writerUid: initial?.writerUid ?? self.uid, writerUsername: initial?.writerUsername ?? self.username }
        : self
        ? { authorUid: self.uid, authorUsername: self.username }
        : // an admin publishing under a founder's or @na-notesapp's name: record whose journal it is by username (not by the
          // display name), so renaming never loses it; the backfill script adds the account id (scripts/backfill-author-uids.ts)
          resolveAuthorUsername(author.name) ? { authorUsername: resolveAuthorUsername(author.name)! } : {}),
    };
    const finalSlug = slug || slugify(title);
    let publishAt = "";
    if (later && status === "draft") {
      const at = cleanPublishAt(laterAt);
      if (!at.ok) { setError(at.error); setSaving(false); return null; }
      publishAt = at.at;
    }
    try {
      if (await slugTaken(finalSlug, noteId)) {
        setError("Another entry already uses that URL — change the slug.");
        setSaving(false);
        return null;
      }
    } catch {
      /* if the check itself fails, let the save decide */
    }
    let subTags: string[] = [];
    try { subTags = (await ensureSubtopics("topic", subtopics.filter((x) => topics.includes(x.parent)))).map((x) => x.slug); }
    catch (e) { setError(e instanceof Error ? e.message : "Couldn't save the subtopics."); setSaving(false); return null; }
    const payload = {
      title,
      slug: finalSlug,
      date: initial?.date || new Date().toISOString(),
      // `categories` keeps the topics' names for anything that still reads it; `topics` is what the site files journals by.
      topics,
      categories: topics.map(topicLabel),
      tags: parseTags([...subTags, ...parseTags(tags)]),
      featured_image: featuredImage || video?.videoPoster || "",
      content,
      ...byline,
      status: forceDraft || checkFirst ? ("draft" as const) : status,
      ...(publishAt ? { publishAt } : initial?.publishAt ? { publishAt: deleteField() } : {}),
      ...(initial?.scheduleError ? { scheduleError: deleteField() } : {}),
      premium,
      ...(premium ? { minTier: audience } : initial?.minTier ? { minTier: deleteField() } : {}),
      offerSwahili: offerSwahili && !premium,
      // Saving with a video attaches it; removing one clears the stored fields (updateDoc only touches what it's given).
      ...(video
        ? { videoId: video.videoId, videoKey: video.videoKey, videoDuration: video.videoDuration, videoSize: video.videoSize, ...(video.videoPoster ? { videoPoster: video.videoPoster } : {}) }
        : initial?.videoId
          ? { videoId: deleteField(), videoKey: deleteField(), videoPoster: deleteField(), videoDuration: deleteField(), videoSize: deleteField() }
          : {}),
    } as Parameters<typeof createNote>[0];
    try {
      let savedId = noteId;
      if (noteId) {
        // A co-author who can edit may have saved into this draft since it was opened (/write/<id>/shared): don't replace their
        // words without asking.
        const now = await getNoteById(noteId).catch(() => null);
        if (now?.coEditedAt && now.coEditedAt !== seenCoEdit.current) {
          if (!window.confirm(`${now.coEditedByName || "A co-author"} saved changes to this draft since you opened it. Saving now replaces their changes. Save anyway? (Cancel, then reload the page to see their version first.)`)) {
            setSaving(false);
            return null;
          }
          seenCoEdit.current = now.coEditedAt;
        }
        await updateNote(noteId, payload);
      } else {
        savedId = await createNote(payload);
        createdId.current = savedId;
      }
      if (checkFirst && savedId) {
        try {
          const checkPass = await requestPass("journal", { noteId: savedId });
          await updateNote(savedId, { status: "published", ...(checkPass ? { checkPass } : {}) });
        } catch (err) {
          const d = contentCheckOf(err);
          if (!d) throw err;
          setBlocked(d); // it stays a draft; nobody saw it
          setSaving(false);
          return null;
        }
      }
      // An admin publishing a writer's entry for them: note which admin did it, in the admin-only log (Admin → Journals shows it).
      if (keepByline && savedId && payload.status === "published" && initial?.status !== "published") void logPublishedFor(savedId);
      if (payload.status === "published") reportValue("journal"); // growth: a writer's first value (lib/growth-client.ts)
      try {
        localStorage.removeItem(`notesapp:draft:${noteId || "new"}`);
      } catch {}
      return savedId ?? null;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
      setSaving(false);
      return null;
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const savedId = await persist();
    if (savedId === null) return;
    // Boosting is a paid step of its own — hand off to the package picker.
    router.push(boostAfter && status === "published" && savedId ? `/boost/${savedId}` : self ? "/write" : "/admin/journals");
  }

  // Co-authors need a saved draft to be invited to: save, then reopen it in the editor.
  async function saveDraftForCoAuthors() {
    if (!title.trim()) {
      setError("Add a title first, then save the draft to invite co-authors.");
      return;
    }
    const savedId = await persist(true);
    if (savedId) router.push(`/write/${savedId}/edit`);
  }

  return (
    <>
    <form onSubmit={handleSubmit} className="grid gap-6 max-w-3xl">
      <label className="block">
        <span className="eyebrow">Title</span>
        <input
          required
          value={title}
          onChange={(e) => handleTitleChange(e.target.value)}
          className="mt-2 w-full border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
        />
      </label>

      <label className="block">
        <span className="eyebrow">Slug (URL)</span>
        <input
          required
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value);
          }}
          className="mt-2 w-full border border-rule bg-card px-4 py-3 font-mono text-sm focus:border-crimson outline-none"
        />
      </label>

      <TopicSuggestions kind="journal" title={title} topics={topics} subtopics={subtopics} maxTopics={MAX_NOTE_TOPICS} onChange={(n) => { setTopics(n.topics); setSubtopics(n.subtopics); }} />
      <div className="block">
        <span className="eyebrow">Topics (pick up to {MAX_NOTE_TOPICS})</span>
        <p className="mt-1 text-xs text-slate">Readers who chose these topics see this journal first, in their feed and their monthly digest.</p>
        <div className="mt-2 rounded border border-rule bg-card p-4">
          <TopicPicker value={topics} onChange={(t) => { setTopics(t); setSubtopics((s) => s.filter((x) => t.includes(x.parent))); }} max={MAX_NOTE_TOPICS} compact />
          <SubtopicChips subtopics={subtopics} onRemove={(x) => setSubtopics((s) => s.filter((y) => y !== x))} />
        </div>
        {topics.length === 0 && <p className="mt-1 text-xs text-crimson">Pick at least one topic so readers can find it.</p>}
      </div>
      <label className="block">
        <span className="eyebrow">Your own hashtags (optional, up to {MAX_NOTE_TAGS})</span>
        <input
          value={tags}
          onChange={(e) => setTags(e.target.value)}
          placeholder="#SideHustle #AbujaTech"
          className="mt-2 w-full border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
        />
        {tags.trim() && <span className="mt-1 block text-xs text-slate">Saved as {parseTags(tags).map((t) => `#${t}`).join(" ") || "nothing yet"}</span>}
      </label>

      {keepByline && (
        <div className="block">
          <span className="eyebrow">Author</span>
          <p className="mt-2 border border-rule bg-card px-4 py-3 font-body text-sm text-ink">
            {initial?.author || "This member"}{initial?.authorUsername ? ` (@${initial.authorUsername})` : ""}
            <span className="mt-1 block text-xs text-slate">This is a member&apos;s entry. It stays under their name, @username and picture when you save or publish it.</span>
          </p>
        </div>
      )}
      {!self && !keepByline && (
      <label className="block">
        <span className="eyebrow">Author</span>
        <select
          value={authorName}
          onChange={(e) => setAuthorName(e.target.value)}
          className="mt-2 w-full border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
        >
          {AUTHORS.map((a) => (
            <option key={a.name} value={a.name}>
              {a.name} — {a.role}
            </option>
          ))}
        </select>
      </label>
      )}

      <label className={`relative block ${featuredDrop.dragging ? DROP_RING : ""}`} {...featuredDrop.bind}>
        {featuredDrop.dragging && <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded bg-paper/80 font-ui text-sm font-bold text-crimson">Drop the image</div>}
        <span className="eyebrow">Featured Image</span> <span className="text-[11px] text-slate">choose, drag a picture here, or paste a screenshot while this is selected</span>
        <input
          type="file"
          accept="image/*"
          onChange={handleImageUpload}
          className="mt-2 block text-sm"
        />
        {uploading && (
          <p className="text-xs text-slate mt-1">Uploading…</p>
        )}
        {!featuredImage && video?.videoPoster && (
          <p className="mt-1 text-xs text-slate">Using the video&apos;s cover image. Upload one here to use a different featured image.</p>
        )}
        {featuredImage && (
          <Image
            src={featuredImage}
            alt="Featured"
            width={240}
            height={140}
            className="mt-3 object-cover"
          />
        )}
      </label>

      <VideoUploader
        value={video}
        onChange={setVideo}
        onBusy={setVideoBusy}
        disabled={premium}
        disabledReason="Videos can't be added to premium (subscribers-only) posts yet. Untick Premium to add one."
      />

      <div className="block">
        <span className="flex flex-wrap items-center justify-between gap-2"><span className="eyebrow">Content</span><NanaAssist surface="draft" align="right" getText={() => content} onApply={setContent} /></span>
        <div className="mt-2">
          <RichTextEditor value={content} onChange={setContent} draftKey={noteId || "new"} mark={{ noteId }} />
        </div>
      </div>

      <label className="block">
        <span className="eyebrow">Status</span>
        <select
          value={later && status === "draft" ? "later" : status}
          onChange={(e) => {
            const v = e.target.value;
            setLater(v === "later");
            setStatus(v === "published" ? "published" : "draft");
          }}
          className="mt-2 w-full border border-rule bg-card px-4 py-3 font-body focus:border-crimson outline-none"
        >
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          {self && <option value="later">Publish later</option>}
        </select>
      </label>

      {initial?.scheduleError && !later && (
        <p className="text-sm text-crimson">This journal wasn't published at its scheduled time: {initial.scheduleError} It's still a draft.</p>
      )}

      {later && status === "draft" && (
        <label className="block">
          <span className="font-ui text-sm font-semibold text-ink">Publish on</span>
          <input
            type="datetime-local"
            value={laterAt}
            min={toLocalInput(new Date(Date.now() + SCHEDULE_MIN_MINUTES * 60_000).toISOString())}
            onChange={(e) => setLaterAt(e.target.value)}
            className="mt-1 block w-full max-w-xs rounded-xl border border-rule bg-card px-3 py-2 text-sm"
          />
          <span className="mt-1 block text-xs text-slate">
            It stays a draft until then. At that time it goes through the same content check as Publish now, then your followers are told. It may go out up to 15 minutes after the time you pick.
          </span>
        </label>
      )}

      {status === "published" && (
        <label className="flex items-start gap-3 text-sm text-ink">
          <input type="checkbox" checked={boostAfter} onChange={(e) => setBoostAfter(e.target.checked)} className="mt-1" />
          <span>
            Boost this post after saving
            <span className="block text-xs text-slate">
              Choose an impressions package next (from {formatNaira(Math.min(...BOOST_PACKAGES.map((p) => p.priceKobo)))}). You pay only for validated impressions delivered over several days.
            </span>
          </span>
        </label>
      )}

      <label className="block">
        <span className="font-ui text-sm font-semibold text-ink">Who can read it</span>
        <select value={audience} disabled={!!video} onChange={(e) => setAudience(e.target.value as Audience)} className="mt-1 block w-full max-w-xs rounded-xl border border-rule bg-card px-3 py-2 text-sm">
          {(["everyone", ...SUB_TIERS] as Audience[]).map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}
        </select>
        <span className="mt-1 block text-xs text-slate">
          Subscribers below the tier you pick see a teaser and a &quot;Subscribe to unlock&quot; prompt instead of the full entry.
          #NotesApp-only field: Precheks&apos; own note pages ignore it and show the entry in full either way.{video ? " Remove the video first to make this post for subscribers." : ""}
        </span>
      </label>

      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          checked={offerSwahili && !premium}
          disabled={premium}
          onChange={(e) => setOfferSwahili(e.target.checked)}
          className="h-4 w-4 accent-crimson"
        />
        <span>
          <span className="font-ui text-sm font-semibold text-ink">
            Offer this journal in Kiswahili
          </span>
          <span className="block text-xs text-slate">
            Readers get 🌍 Kiswahili and 🔊 Sikiliza (listen), by NKENNEAi. It&apos;s translated, and the audio made, the first
            time a reader asks, then kept for everyone; edit the journal and a fresh version is made next time.
            {premium ? " Not for premium posts: subscriber-only words stay with your subscribers." : ""}
          </span>
        </span>
      </label>

      {error && <p className="text-sm text-red-700">{error}</p>}
      {blocked && (
        <BlockedNotice detail={blocked} onClose={() => setBlocked(null)} onRemovePhoto={(url) => {
          // The cover, or a picture written into the text.
          if (url && featuredImage === url) setFeaturedImage("");
          else if (url) setContent((c) => c.split(url).length > 1 ? c.replace(new RegExp(`!\\[[^\\]]*\\]\\(${url.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\)`, "g"), "") : c);
        }} />
      )}
      {self && <RulesCard className="max-w-xl" />}

      <div className="flex gap-4">
        <button
          type="submit"
          disabled={saving || uploading || videoBusy}
          className="bg-crimson text-paper font-ui font-semibold px-6 py-3 hover:bg-crimson-deep hover:text-paper transition-colors disabled:opacity-50"
        >
          {saving ? "Saving…" : later && status === "draft" ? "Schedule" : noteId ? "Save Changes" : "Publish / Save Draft"}
        </button>
      </div>
    </form>

    {self && !org && (
      <div className="mt-8 max-w-3xl">
        {!canLeadCoAuthors(self) ? (
          <div className="card p-5">
            <p className="eyebrow">Co-authors</p>
            <p className="mt-2 text-sm text-slate">
              Inviting co-authors and sharing a post&apos;s earnings is a Pro and Business feature.{" "}
              <Link href="/pricing" className="text-crimson underline">See plans</Link> · <Link href="/coauthoring" className="text-crimson underline">How it works</Link>
            </p>
          </div>
        ) : noteId && initial?.authorUid === self.uid && initial?.status !== "published" ? (
          <CoAuthorsPanel noteId={noteId} leadUid={self.uid} />
        ) : !noteId ? (
          <div className="card p-5">
            <label className="flex items-center gap-3">
              <input type="checkbox" checked={coOpen} onChange={(e) => setCoOpen(e.target.checked)} />
              <span className="eyebrow">Write this with co-authors</span>
            </label>
            {coOpen && (
              <div className="mt-3 text-sm text-slate">
                <p>Invite members and agree each person&apos;s share of what the post earns. Co-authors can only be invited to a saved draft.</p>
                <button type="button" onClick={saveDraftForCoAuthors} disabled={saving} className="btn-primary mt-3 !px-4 !py-2 text-xs disabled:opacity-50">
                  {saving ? "Saving…" : "Save draft & invite co-authors"}
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    )}
    </>
  );
}
