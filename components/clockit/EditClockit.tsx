"use client";

import { useState } from "react";
import { mediaApi } from "@/lib/media-client";
import SongPicker from "@/components/media/SongPicker";
import { AUDIENCE_LABEL, MEDIA_AUDIENCES, MEDIA_CAPTION_MAX, MEDIA_TITLE_MAX, type MediaAudience, type MediaPostView } from "@/lib/media-rules";

// Edit your ClockIt (Adams, 21 Dec 2026: "Creators should be able to edit title or descriptions on ClockIt-Na"): the title, the
// description and who can see it, saved with PATCH /api/media/posts/<id> and checked like a new post. Opened from ⋯ More on your own video.
export default function EditClockit({ post, onSaved, onClose }: { post: MediaPostView; onSaved: (p: MediaPostView) => void; onClose: () => void }) {
  const [title, setTitle] = useState(post.title ?? "");
  const [caption, setCaption] = useState(post.caption);
  const [audience, setAudience] = useState<MediaAudience>(post.audience);
  const [songId, setSongId] = useState(post.songId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const save = async () => {
    setBusy(true); setError("");
    try {
      const r = await mediaApi<{ post: MediaPostView }>(`/api/media/posts/${encodeURIComponent(post.id)}`, { method: "PATCH", body: { title, caption, audience, ...(songId !== (post.songId ?? "") ? { songId } : {}) }, signedIn: true });
      onSaved(r.post);
    } catch (e) { setError(e instanceof Error ? e.message : "Couldn't save it."); }
    finally { setBusy(false); }
  };
  const field = "mt-1 w-full rounded-xl border border-white/15 bg-[#221a1d] px-3 py-2.5 text-sm text-white placeholder:text-white/40 focus:border-[#e8859f] focus:outline-none";
  return (
    <div className="absolute inset-0 z-50 flex items-end bg-black/55" onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }} data-clockit-edit>
      <form className="max-h-[90%] w-full overflow-y-auto rounded-t-[22px] bg-[#151012] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-white" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label="Edit your ClockIt">
        <h2 className="font-ui text-[15px] font-bold">Edit your ClockIt</h2>
        <label className="mt-3 block font-ui text-[11px] font-semibold text-white/60" htmlFor="ck-edit-title">Title · {title.length} of {MEDIA_TITLE_MAX}</label>
        <input id="ck-edit-title" value={title} maxLength={MEDIA_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} placeholder="A short title" className={field} />
        <label className="mt-3 block font-ui text-[11px] font-semibold text-white/60" htmlFor="ck-edit-caption">Description · {caption.length.toLocaleString("en-NG")} of {MEDIA_CAPTION_MAX.toLocaleString("en-NG")}</label>
        <textarea id="ck-edit-caption" rows={6} value={caption} maxLength={MEDIA_CAPTION_MAX} onChange={(e) => setCaption(e.target.value)} placeholder="Say more. #hashtags and @mentions work." className={field} />
        {!post.reel?.songIn && (<>
        <p className="mt-3 font-ui text-[11px] font-semibold text-white/60">Sound</p>
        <SongPicker value={songId} onChange={setSongId} dark />
        <p className="mt-1 text-xs text-white/55">{songId ? "The song plays softly under your video's own sound." : "Add a NotesApp Sound, free to use on #NotesApp. Your video's own sound stays."}</p>
        </>)}
        <label className="mt-3 block font-ui text-[11px] font-semibold text-white/60" htmlFor="ck-edit-who">Who can see it</label>
        <select id="ck-edit-who" value={audience} onChange={(e) => setAudience(e.target.value as MediaAudience)} className={field}>
          {MEDIA_AUDIENCES.map((a) => <option key={a} value={a}>{AUDIENCE_LABEL[a]}</option>)}
        </select>
        {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-white/25 px-4 py-2 font-ui text-sm font-bold">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-full bg-crimson-bright px-5 py-2 font-ui text-sm font-bold disabled:opacity-60">{busy ? "Saving…" : "Save"}</button>
        </div>
      </form>
    </div>
  );
}
