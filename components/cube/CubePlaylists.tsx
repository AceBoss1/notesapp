"use client";

import Link from "@/components/IntentLink";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useMember } from "@/lib/member-client";
import { cubeApi } from "@/lib/cube/client";
import { cubeHref } from "@/lib/cube/format";
import { CUBE_PLAYLIST_TITLE_MAX } from "@/lib/cube/rules";
import type { CubePlaylist, CubeVideoView } from "@/lib/cube/types";
import { CubeIcon } from "./icons";
import { CubeEmpty, CubeError, CubeSignIn, RowSkeletons, VideoRow, CubeLayer } from "./ui";

// The member's own playlists (Adams, 15 Dec 2026: "Check features on YouTube and add"): YouTube's Save list under a video (Watch later
// and your playlists, with New playlist), the playlist page, and a playlist's tile on the You page. Playlists are private to the member
// for now (lib/cube/playlists-server.ts), so the page says so and has no share button.

type Lists = { playlists: CubePlaylist[] };

// A small form that names a new playlist. With videoId, the new playlist starts with that video.
export function NewPlaylistForm({ videoId, onMade, onCancel, autoFocus = true }: { videoId?: string; onMade: (p: CubePlaylist) => void; onCancel?: () => void; autoFocus?: boolean }) {
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <form className="flex flex-col gap-2" onSubmit={async (e) => {
      e.preventDefault();
      const t = title.trim();
      if (!t) { setError("Give your playlist a name."); return; }
      setBusy(true); setError("");
      try {
        const r = await cubeApi<{ playlist: CubePlaylist }>("/api/cube/me/playlists", { body: { title: t, ...(videoId ? { videoId } : {}) }, signedIn: true });
        setTitle("");
        onMade(r.playlist);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setBusy(false);
      }
    }}>
      <label htmlFor="cube-new-playlist" className="text-[13px] font-semibold text-white">Playlist name</label>
      <input id="cube-new-playlist" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={CUBE_PLAYLIST_TITLE_MAX} autoFocus={autoFocus} placeholder="e.g. Sunday sermons"
        className="h-10 rounded-lg border border-[#303030] bg-[#121212] px-3 text-[15px] text-white placeholder:text-[#7d7d7d] focus:border-[#d4a64a] focus:outline-none" />
      <p className="flex items-center gap-1.5 text-[12px] text-[#8f8f8f]"><CubeIcon name="lock" size={14} /> Only you can see your playlists.</p>
      {error && <p role="alert" className="text-[13px] text-[#f0a0b4]">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="cube-btn cube-btn-ghost">Cancel</button>}
        <button type="submit" disabled={busy} className="cube-btn cube-btn-gold">{busy ? "Making…" : "Create"}</button>
      </div>
    </form>
  );
}

// The Save list under a video: Watch later, then each of my playlists with a tick, then New playlist. Each tick saves at once.
export function SaveDialog({ videoId, watchLater, onWatchLater, onClose, onMessage }: {
  videoId: string; watchLater: boolean; onWatchLater: (saved: boolean) => Promise<void>; onClose: () => void; onMessage: (m: string) => void;
}) {
  const [lists, setLists] = useState<CubePlaylist[] | null>(null);
  const [error, setError] = useState("");
  const [making, setMaking] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const load = useCallback(async () => {
    setError("");
    try {
      const r = await cubeApi<Lists>(`/api/cube/me/playlists?video=${encodeURIComponent(videoId)}`, { signedIn: true });
      setLists(r.playlists ?? []);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [videoId]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function toggle(p: CubePlaylist) {
    const saved = !p.has;
    setLists((ls) => ls && ls.map((x) => (x.id === p.id ? { ...x, has: saved, count: x.count + (saved ? 1 : -1) } : x)));
    try {
      const r = await cubeApi<{ saved: boolean; count: number }>(`/api/cube/me/playlists/${encodeURIComponent(p.id)}/videos`, { body: { videoId, saved }, signedIn: true });
      setLists((ls) => ls && ls.map((x) => (x.id === p.id ? { ...x, has: r.saved, count: r.count } : x)));
      onMessage(r.saved ? `Saved to ${p.title}` : `Removed from ${p.title}`);
    } catch (e) {
      setLists((ls) => ls && ls.map((x) => (x.id === p.id ? { ...x, has: !saved, count: p.count } : x)));
      onMessage((e as Error).message);
    }
  }

  const row = "cube-focus flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left text-[15px] text-white hover:bg-white/5";
  const tick = (on: boolean) => (
    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded border ${on ? "border-[#d4a64a] bg-[#d4a64a] text-[#0b0b0b]" : "border-[#6b6b6b]"}`} aria-hidden="true">
      {on && <CubeIcon name="check" size={14} />}
    </span>
  );
  return (
    <CubeLayer>
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="cube-save-title">
      <button type="button" className="absolute inset-0 bg-black/70" aria-label="Close" onClick={onClose} />
      <div ref={panel} tabIndex={-1} className="relative max-h-[80vh] w-full max-w-sm overflow-y-auto rounded-t-2xl border border-[#2a2a2a] bg-[#181818] p-4 shadow-2xl outline-none sm:rounded-2xl">
        <div className="mb-2 flex items-center">
          <h2 id="cube-save-title" className="text-[16px] font-semibold text-white">Save video to…</h2>
          <button type="button" onClick={onClose} className="cube-iconbtn ml-auto" aria-label="Close"><CubeIcon name="close" size={20} /></button>
        </div>
        <button type="button" role="checkbox" aria-checked={watchLater} onClick={() => onWatchLater(!watchLater)} className={row}>
          {tick(watchLater)} <span className="flex-1">Watch later</span> <CubeIcon name="clock" size={18} className="text-[#8f8f8f]" />
        </button>
        {error ? <CubeError message={error} onRetry={load} /> : lists === null ? <RowSkeletons count={2} compact /> : lists.map((p) => (
          <button key={p.id} type="button" role="checkbox" aria-checked={!!p.has} onClick={() => toggle(p)} className={row}>
            {tick(!!p.has)} <span className="min-w-0 flex-1 truncate">{p.title}</span> <CubeIcon name="lock" size={16} className="text-[#8f8f8f]" />
          </button>
        ))}
        <div className="mt-2 border-t border-[#2a2a2a] pt-3">
          {making ? (
            <NewPlaylistForm videoId={videoId} onCancel={() => setMaking(false)} onMade={(p) => { setLists((ls) => [{ ...p, has: true }, ...(ls ?? [])]); setMaking(false); onMessage(`Saved to ${p.title}`); }} />
          ) : (
            <button type="button" onClick={() => setMaking(true)} className={row}><CubeIcon name="plus" size={20} /> New playlist</button>
          )}
        </div>
      </div>
    </div>
    </CubeLayer>
  );
}

// A playlist's tile (the You page): the first video's picture with the count over it, the name, and "Private · Playlist".
export function PlaylistTile({ href, title, count, thumbnail, icon = "playlist", note = "Private · Playlist" }: {
  href: string; title: string; count?: number; thumbnail?: string; icon?: "playlist" | "clock" | "like" | "studio"; note?: string;
}) {
  return (
    <Link href={href} className="cube-focus group block w-40 shrink-0 rounded-xl sm:w-48">
      <span className="relative block aspect-video overflow-hidden rounded-xl bg-[#1d1d1d]">
        {thumbnail
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={thumbnail} alt="" loading="lazy" className="h-full w-full object-cover transition-transform group-hover:scale-[1.03]" />
          : <span className="cube-pattern flex h-full w-full items-center justify-center text-[#d4a64a]"><CubeIcon name={icon} size={30} /></span>}
        {count !== undefined && (
          <span className="absolute bottom-1.5 right-1.5 flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[12px] font-semibold text-white">
            <CubeIcon name="playlist" size={14} /> {count}
          </span>
        )}
      </span>
      <span className="mt-2 block truncate text-[14px] font-semibold text-white group-hover:text-[#f0d79a]">{title}</span>
      <span className="block truncate text-[12px] text-[#a3a3a3]">{note}</span>
    </Link>
  );
}

// /cube/playlist?id= : one of my playlists, with Rename, Delete and a Remove on each video.
export function CubePlaylistView({ id }: { id: string }) {
  const { user } = useMember();
  const router = useRouter();
  const [data, setData] = useState<{ playlist: CubePlaylist; videos: CubeVideoView[] } | null>(null);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const load = useCallback(async () => {
    if (!id) { setGone(true); return; }
    setError(""); setGone(false);
    try {
      const d = await cubeApi<{ playlist: CubePlaylist; videos: CubeVideoView[] }>(`/api/cube/me/playlists/${encodeURIComponent(id)}`, { signedIn: true });
      setData(d);
      document.title = `${d.playlist.title} · NotesCube`;
    } catch (e) {
      if ((e as Error & { status?: number }).status === 404) setGone(true);
      else setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => { if (user) load(); }, [user, load]);

  if (user === null) return <CubeSignIn icon="playlist" title="Your playlist">Sign in to see your playlists.</CubeSignIn>;
  if (gone) return <CubeEmpty icon="playlist" title="This playlist isn't here" action={<Link href="/cube/you#playlists" className="cube-btn cube-btn-ghost">Your playlists</Link>}>It may have been deleted. Playlists are private, so only the person who made one can open it.</CubeEmpty>;
  if (error) return <CubeError message={error} onRetry={load} />;
  if (!data) return <div className="mx-auto max-w-[1100px] px-3 py-6 sm:px-6"><RowSkeletons count={4} /></div>;
  const p = data.playlist;

  async function rename(e: React.FormEvent) {
    e.preventDefault();
    try {
      const r = await cubeApi<{ playlist: CubePlaylist }>(`/api/cube/me/playlists/${encodeURIComponent(id)}`, { method: "PATCH", body: { title: name }, signedIn: true });
      setData((d) => d && { ...d, playlist: { ...d.playlist, title: r.playlist.title } });
      setRenaming(false); setNote("");
    } catch (err) {
      setNote((err as Error).message);
    }
  }
  async function remove() {
    if (!confirm(`Delete the playlist "${p.title}"? The videos stay on NotesCube.`)) return;
    try {
      await cubeApi(`/api/cube/me/playlists/${encodeURIComponent(id)}`, { method: "DELETE", signedIn: true });
      router.push("/cube/you#playlists");
    } catch (err) {
      setNote((err as Error).message);
    }
  }
  async function take(v: CubeVideoView) {
    setData((d) => d && { ...d, videos: d.videos.filter((x) => x.id !== v.id), playlist: { ...d.playlist, count: Math.max(0, d.playlist.count - 1) } });
    try {
      await cubeApi(`/api/cube/me/playlists/${encodeURIComponent(id)}/videos`, { body: { videoId: v.id, saved: false }, signedIn: true });
    } catch (err) {
      setNote((err as Error).message);
      load();
    }
  }

  const now = new Date();
  const first = data.videos[0];
  return (
    <div className="mx-auto max-w-[1100px] px-3 py-4 sm:px-6 lg:flex lg:gap-6">
      <header className="cube-pattern mb-5 rounded-2xl p-4 lg:sticky lg:top-[72px] lg:h-fit lg:w-80 lg:shrink-0">
        <div className="aspect-video overflow-hidden rounded-xl bg-[#1d1d1d]">
          {first && (first.thumbnail || first.playback?.poster)
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={first.thumbnail || first.playback?.poster} alt="" className="h-full w-full object-cover" />
            : <span className="flex h-full w-full items-center justify-center text-[#d4a64a]"><CubeIcon name="playlist" size={36} /></span>}
        </div>
        {renaming ? (
          <form onSubmit={rename} className="mt-3 flex gap-2">
            <label htmlFor="cube-rename" className="sr-only">Playlist name</label>
            <input id="cube-rename" value={name} onChange={(e) => setName(e.target.value)} maxLength={CUBE_PLAYLIST_TITLE_MAX} autoFocus className="h-10 min-w-0 flex-1 rounded-lg border border-[#303030] bg-[#121212] px-3 text-white focus:border-[#d4a64a] focus:outline-none" />
            <button type="submit" className="cube-btn cube-btn-gold">Save</button>
          </form>
        ) : (
          <h1 className="mt-3 break-words text-[22px] font-bold text-white">{p.title}</h1>
        )}
        <p className="mt-1 flex items-center gap-1.5 text-[13px] text-[#cfcfcf]"><CubeIcon name="lock" size={14} /> Private · {p.count} {p.count === 1 ? "video" : "videos"}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          {first && <Link href={cubeHref.watch(first.id)} className="cube-btn cube-btn-white"><CubeIcon name="play" size={18} /> Play</Link>}
          <button type="button" onClick={() => { setName(p.title); setRenaming((r) => !r); }} className="cube-btn cube-btn-ghost"><CubeIcon name="edit" size={18} /> Rename</button>
          <button type="button" onClick={remove} className="cube-btn cube-btn-ghost"><CubeIcon name="trash" size={18} /> Delete</button>
        </div>
        {note && <p role="status" className="mt-2 text-[13px] text-[#e8c77d]">{note}</p>}
      </header>
      <section className="min-w-0 flex-1" aria-label="Videos in this playlist">
        {data.videos.length === 0
          ? <p className="rounded-xl bg-[#141414] px-4 py-5 text-[14px] text-[#a3a3a3]">No videos yet. Press Save under a video and tick this playlist.</p>
          : <div className="space-y-4">{data.videos.map((v) => (
            <VideoRow key={v.id} v={v} now={now} action={<button type="button" onClick={() => take(v)} className="cube-iconbtn" aria-label={`Remove ${v.title} from this playlist`}><CubeIcon name="close" size={18} /></button>} />
          ))}</div>}
      </section>
    </div>
  );
}
