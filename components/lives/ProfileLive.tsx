"use client";

import { useEffect, useState } from "react";
import Link from "@/components/IntentLink";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { capi } from "@/components/community/api";
import { PosterChoice, RoomScreen } from "@/components/community/AudioRoom";
import { StageModeChoice } from "@/components/community/StageControls";
import { formatNaira } from "@/lib/booking-time";
import { PROFILE_AUDIENCE_LABEL, PROFILE_LIVE_AUDIENCES, type ProfileLiveAudience, type StageMode } from "@/lib/rooms";
import type { PosterSource } from "@/lib/rooms-live";
import type { LiveCard, LiveSummary } from "@/lib/profile-lives-server";
import GuestLive from "./GuestLive";
import { clockitLiveHref, viaClockit } from "@/lib/live-destinations";
import { FormatPicker } from "./LiveWars";
import type { LiveFormat } from "@/lib/live-wars";
import { DEFAULT_GAME, GameSetupFields } from "./LiveGames";
import type { GameSetup } from "@/lib/live-games";
import { LIVE_CATEGORIES, LIVE_STATES } from "@/lib/live-popularity";
import StreamChannels from "./StreamChannels";
import type { StreamKind } from "@/lib/stream-destinations";

// 🔴 Go live from your profile (docs/GO_LIVE.md; the approved mockups are docs/mockups/go-live/1–6). Starting is open to every member
// since v0.255.0 (the server checks: lib/profile-lives-server.ts goLiveCheck); joining follows the host's choice of who can watch.

function useUser(): User | null | undefined {
  const [u, setU] = useState<User | null | undefined>(undefined);
  useEffect(() => onAuthStateChanged(auth, setU), []);
  return u;
}

const Toggle = ({ label, on, set }: { label: string; on: boolean; set: (v: boolean) => void }) => (
  <label className="flex cursor-pointer items-center justify-between border-t border-rule py-2.5 text-sm">
    <span>{label}</span>
    <input type="checkbox" role="switch" checked={on} onChange={(e) => set(e.target.checked)} className="peer sr-only" />
    <span aria-hidden className={`relative h-5 w-9 rounded-full transition ${on ? "bg-crimson" : "bg-rule"}`}><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${on ? "left-[18px]" : "left-0.5"}`} /></span>
  </label>
);

// Screen 2: set up in one screen, then Go live (screen 3 is the room itself). When it ends, the summary (screen 6).
export function GoLiveNow() {
  const user = useUser();
  const [title, setTitle] = useState("");
  const [audience, setAudience] = useState<ProfileLiveAudience>("everyone");
  const [stageMode, setStageMode] = useState<StageMode>("approve");
  const [notify, setNotify] = useState(true);
  const [gifts, setGifts] = useState(true);
  const [record, setRecord] = useState(false);
  const [guests, setGuests] = useState(true);
  const [poster, setPoster] = useState<{ source: PosterSource; url?: string; preview?: string }>({ source: "profile" });
  // Where it goes out (docs/CUBE_LIVE.md): #NotesApp always; ClockIt-Na ticked unless the creator unticks it (Adams, 19 Dec 2026), so
  // going live from ClockIt-Na (?from=clockit) or anywhere else starts with it on; NotesCube (ticked when you came from the NotesCube
  // Studio, ?to=cube); LinkedIn only once it's connected (the server says; it is never shown as connected before that).
  const [toClockit, setToClockit] = useState(true);
  const [toCube, setToCube] = useState(false);
  const [toLinkedIn, setToLinkedIn] = useState(false);
  const [linkedinPost, setLinkedinPost] = useState("");
  const [li, setLi] = useState<{ stream: boolean; comments: boolean } | null>(null);
  // Facebook, YouTube or another stream address (Media Studio Pro, docs/MEDIA_STUDIO_PRO.md): the host's own saved stream keys.
  const [streams, setStreams] = useState<StreamKind[]>([]);
  // Going live from ClockIt-Na (?from=clockit): the kind of live first (lib/live-wars.ts): Just me, Fan wars, Tap wars, a Gifting
  // challenge or Stream a game. Fan wars and a challenge are paid in gifts, so gifts stay on for them. Stream a game asks which game, who
  // you play and what sits in the corner (lib/live-games.ts; screen 3 of the ClockIt-Na live mockups).
  const [fromClockit, setFromClockit] = useState(false);
  const [format, setFormat] = useState<LiveFormat>("solo");
  const [game, setGame] = useState<GameSetup>(DEFAULT_GAME);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("to") === "cube") setToCube(true);
    if (q.get("from") === "clockit") { setToClockit(true); setFromClockit(true); }
  }, []);
  useEffect(() => { if (format === "fans" || format === "goal") setGifts(true); }, [format]);
  // The popularity board (lib/live-popularity.ts): what the live is about, and the state only when they ask to be ranked there. The last
  // choice of category is offered again on this device; the state never is.
  const [category, setCategory] = useState("");
  const [allCats, setAllCats] = useState(false);
  const [byState, setByState] = useState(false);
  const [state, setState] = useState("");
  useEffect(() => { try { const c = localStorage.getItem("na-live-category"); if (c && (LIVE_CATEGORIES as readonly string[]).includes(c)) setCategory(c); } catch { /* private window */ } }, []);
  // Going live from a NotesCube scheduled live (?scheduled=<id>; lib/cube/upcoming-server.ts): its title and cover, for Everyone, on NotesCube.
  const [scheduled, setScheduled] = useState<{ id: string; title: string; cover: string } | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("scheduled");
    if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return;
    fetch(`/api/cube/videos/${encodeURIComponent(id)}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).then((d) => {
      const v = d?.video;
      if (!v || v.kind !== "live") return;
      setScheduled({ id, title: String(v.title ?? ""), cover: String(v.thumbnail ?? "") });
      setTitle((t) => t || String(v.title ?? "").slice(0, 120));
      setAudience("everyone"); setToCube(true);
    }).catch(() => {});
  }, []);
  useEffect(() => { capi<{ linkedin: { stream: boolean; comments: boolean } }>("/api/lives?destinations=1").then((r) => setLi(r.linkedin)).catch(() => setLi({ stream: false, comments: false })); }, []);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [room, setRoom] = useState<string | null>(null);
  const [startNote, setStartNote] = useState("");
  const [ended, setEnded] = useState<string | null>(null);
  const start = async () => {
    setBusy(true); setErr("");
    try {
      const r = await capi<{ id: string; note?: string }>("/api/lives", {
        action: "go_live", title, audience, stageMode, notify, gifts, record: record || toLinkedIn || streams.length > 0, guests, poster: { source: poster.source, url: poster.url },
        destinations: { cube: toCube, clockit: toClockit, linkedin: toLinkedIn }, ...(toLinkedIn ? { linkedinPost } : {}), ...(streams.length ? { streams } : {}), ...(fromClockit && format !== "solo" ? { format } : {}), ...(fromClockit && format === "game" ? { game } : {}), ...(scheduled ? { scheduled: scheduled.id } : {}),
        ...(category ? { category } : {}), ...(audience === "everyone" && byState && state ? { state } : {}),
      });
      try { if (category) localStorage.setItem("na-live-category", category); } catch { /* private window */ }
      setStartNote(r.note ?? ""); setRoom(r.id);
    } catch (e) { setErr(e instanceof Error ? e.message : "Couldn't go live."); }
    finally { setBusy(false); }
  };
  if (room && user) return <RoomScreen id={room} me={user.uid} title={title} startNote={startNote || undefined} onDone={() => { setEnded(room); setRoom(null); }} />;
  if (ended) return <Summary id={ended} />;
  return (
    <section className="card mt-6 border-crimson p-5" aria-labelledby="golive-now">
      <h2 id="golive-now" className="font-ui text-lg font-bold text-ink">🔴 Go live now · free</h2>
      <p className="mt-1 text-sm text-slate">From your profile, no ticket and no community. {audience === "everyone" ? (guests ? "Anyone can watch, with or without an account; joining in needs one." : "Anyone signed in can join.") : `Only your ${audience} can join.`}</p>
      {scheduled && (
        <div className="mt-3 flex items-center gap-3 rounded-xl border border-rule bg-card p-3 text-sm text-ink" data-golive-scheduled>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {scheduled.cover && <img src={scheduled.cover} alt="" className="h-12 w-20 shrink-0 rounded-lg object-cover" />}
          <span>Your scheduled live on NotesCube. Its cover is the poster, and people who set a reminder are told it&apos;s on.</span>
        </div>
      )}
      {fromClockit && !scheduled && <FormatPicker value={format} onChange={setFormat} />}
      {fromClockit && !scheduled && format === "game" && <div className="mt-3 rounded-xl border border-rule bg-paper p-3"><GameSetupFields value={game} onChange={setGame} /></div>}
      <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="What's it about? e.g. Sunday chat" aria-label="Title"
        className="mt-4 w-full rounded-xl border border-rule bg-card px-3.5 py-2.5 text-sm font-semibold outline-none focus:border-crimson" />
      <p id="golive-about" className="mt-4 text-xs font-bold text-ink">What&apos;s your live about?</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="group" aria-labelledby="golive-about" data-live-category>
        {(allCats ? LIVE_CATEGORIES : LIVE_CATEGORIES.filter((c, i) => i < 7 || c === category)).map((c) => (
          <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(category === c ? "" : c)}
            className={`rounded-full px-3.5 py-1.5 font-ui text-xs font-semibold ${category === c ? "bg-crimson text-white" : "border border-rule bg-white text-ink"}`}>{c}</button>
        ))}
        {!allCats && <button type="button" onClick={() => setAllCats(true)} className="rounded-full border border-dashed border-rule px-3.5 py-1.5 font-ui text-xs font-semibold text-slate">More</button>}
      </div>
      {category && <p className="mt-1.5 text-xs text-slate">You&apos;re also ranked with the other {category} lives.</p>}
      <p className="mt-4 text-xs font-bold text-ink">Who can watch</p>
      <div className="mt-1.5 flex flex-wrap gap-2" role="radiogroup" aria-label="Who can watch">
        {PROFILE_LIVE_AUDIENCES.filter((a) => a !== "screen").map((a) => (
          <button key={a} type="button" role="radio" aria-checked={audience === a} disabled={!!scheduled && a !== "everyone"} onClick={() => { setAudience(a); if (a !== "everyone") setToCube(false); }}
            className={`rounded-full px-3.5 py-1.5 font-ui text-xs font-semibold ${audience === a ? "bg-crimson text-white" : "border border-rule bg-white text-ink"}`}>{a === "everyone" ? "🌍 " : ""}{PROFILE_AUDIENCE_LABEL[a]}</button>
        ))}
      </div>
      {audience === "everyone" ? (
        <div className="mt-4 rounded-xl border border-rule p-3" data-live-state>
          <label className="flex cursor-pointer items-start gap-2.5 text-sm text-ink"><input type="checkbox" checked={byState} onChange={(e) => setByState(e.target.checked)} className="mt-0.5 h-4 w-4 accent-crimson" />
            <span><b>Show my state and rank me there</b><span className="block text-xs text-slate">Off unless you choose it. #NotesApp never fills this in from your phone or your details, and shows only the state.</span></span></label>
          {byState && <select value={state} onChange={(e) => setState(e.target.value)} aria-label="Your state" className="mt-2 w-full rounded-xl border border-rule bg-card px-3 py-2.5 text-sm outline-none focus:border-crimson">
            <option value="">Choose your state</option>{LIVE_STATES.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>}
          <p className="mt-2 border-t border-rule pt-2 text-xs text-slate">A live for Everyone climbs the popularity board as people tap, comment, react, share and send gifts, and the top ones show first across #NotesApp.</p>
        </div>
      ) : <p className="mt-2 text-xs text-slate">A live for your {audience} stays off the popularity board.</p>}
      {/* A light panel, as StageModeChoice is drawn for light cards: on the old black box its unpicked choices were ink on ink (blank) and its notes grey on black. */}
      <div className="mt-4 rounded-xl border border-rule bg-paper p-3 text-ink"><p className="text-xs font-bold">Stage</p><StageModeChoice value={stageMode} onChange={setStageMode} /></div>
      {!scheduled && <div className="mt-4"><PosterChoice light value={poster} onChange={setPoster} onError={setErr} /></div>}
      <div className="mt-4 rounded-xl border border-rule p-3" role="group" aria-labelledby="golive-where">
        <p id="golive-where" className="text-xs font-bold text-ink">Where it goes out</p>
        <p className="mt-0.5 text-xs text-slate">Comments from every place come into one chat, each marked with where it came from.</p>
        <label className="mt-2 flex items-center gap-2.5 text-sm text-ink"><input type="checkbox" checked disabled className="h-4 w-4 accent-crimson" /> <b>#NotesApp</b> <span className="text-xs text-slate">always</span></label>
        <label className="mt-1.5 flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={toClockit} onChange={(e) => setToClockit(e.target.checked)} className="mt-0.5 h-4 w-4 accent-crimson" data-dest="clockit" />
          <span><b>ClockIt-Na</b> <span className="block text-xs text-slate">{audience === "everyone" ? "Shows under Live now at the top of ClockIt-Na and on your ClockIt-Na videos, at the same time as here." : "Shows on your ClockIt-Na videos, at the same time as here, for the people you chose."} Comments typed there are marked ClockIt-Na. If it&apos;s recorded, a short highlight goes to ClockIt-Na and the feed once the full live is public on NotesCube, ending with a link to it.</span></span>
        </label>
        <label className="mt-1.5 flex items-start gap-2.5 text-sm text-ink">
          <input type="checkbox" checked={toCube} disabled={!!scheduled} onChange={(e) => { setToCube(e.target.checked); if (e.target.checked) setAudience("everyone"); }} className="mt-0.5 h-4 w-4 accent-crimson" data-dest="cube" />
          <span><b>NotesCube</b> <span className="block text-xs text-slate">Shows first under Live now on NotesCube and on your channel, and the replay is saved to your NotesCube studio. For Everyone lives.</span></span>
        </label>
        <label className={`mt-1.5 flex items-start gap-2.5 text-sm ${li?.stream ? "text-ink" : "text-slate"}`}>
          <input type="checkbox" checked={toLinkedIn} disabled={!li?.stream} onChange={(e) => setToLinkedIn(e.target.checked)} className="mt-0.5 h-4 w-4 accent-crimson" data-dest="linkedin" />
          <span><b>LinkedIn</b>{" "}
            {li === null ? <span className="text-xs">Checking…</span>
              : !li.stream ? <span className="block text-xs" data-linkedin="off">Not connected. LinkedIn Live switches on once #NotesApp has LinkedIn&apos;s stream key and comment access.</span>
              : <span className="block text-xs text-slate">Goes out to your LinkedIn page&apos;s live. A LinkedIn live is always recorded (the recorder is what sends it).{li.comments ? " Paste the LinkedIn live's post link to bring its comments in." : " LinkedIn comments aren't connected yet, so they won't show here."}</span>}
          </span>
        </label>
        {toLinkedIn && li?.comments && <input value={linkedinPost} onChange={(e) => setLinkedinPost(e.target.value)} placeholder="LinkedIn live post link (linkedin.com/feed/update/urn:li:…)" aria-label="LinkedIn live post link" className="mt-2 w-full rounded-xl border border-rule bg-card px-3 py-2 text-sm outline-none focus:border-crimson" />}
        <StreamChannels value={streams} onChange={setStreams} />
      </div>
      <div className="mt-3">
        <Toggle label="🔔 Tell my followers" on={notify} set={setNotify} />
        <Toggle label="🎁 Gifts" on={gifts} set={(v) => setGifts(v || format === "fans" || format === "goal")} />
        {audience === "everyone" && <Toggle label="👀 People without an account can watch (they can't chat, gift or come on stage)" on={guests} set={setGuests} />}
        <Toggle label={streams.length ? "⏺ Recorded: the recorder sends your live to the channels you chose (everyone in the live is told)" : "⏺ Record for a replay (everyone in the live is told)"} on={record || streams.length > 0} set={(v) => setRecord(v || streams.length > 0)} />
      </div>
      {err && <p className="mt-2 text-sm text-crimson" role="alert">{err}</p>}
      <button type="button" disabled={busy || title.trim().length < 3} onClick={start} className="btn-primary mt-3 w-full disabled:opacity-50">{busy ? "Going live…" : "🔴 Go live"}</button>
      <p className="mt-2 text-center text-xs text-slate">Lives follow the <Link href="/content-rules" className="underline">content rules</Link>. Anyone watching can report a live, and #NotesApp can end one that breaks them. Nothing is recorded unless you switch it on.</p>
    </section>
  );
}

// Screen 6: when the host ends it.
export function Summary({ id }: { id: string }) {
  const [s, setS] = useState<LiveSummary | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => { capi<{ summary: LiveSummary }>(`/api/lives?summary=${encodeURIComponent(id)}`).then((r) => setS(r.summary)).catch((e) => setErr(e instanceof Error ? e.message : "Couldn't load the summary.")); }, [id]);
  if (err) return <p className="card mt-6 p-5 text-sm text-crimson">{err}</p>;
  if (!s) return <p className="mt-6 text-sm text-slate">Adding it up…</p>;
  const stat = (n: string, label: string) => <div className="rounded-2xl border border-rule bg-card p-3"><b className="block font-display text-2xl">{n}</b><span className="text-xs text-slate">{label}</span></div>;
  return (
    <section className="mt-6" aria-labelledby="sum-h">
      <h2 id="sum-h" className="font-display text-3xl text-ink">Nice one 👏</h2>
      <p className="mt-1 text-sm text-slate">{s.title} · {s.minutes} min{s.status === "live" ? " so far" : ""}</p>
      <div className="mt-4 grid grid-cols-2 gap-2.5">
        {stat(s.joined.toLocaleString("en-GB"), "people joined")}
        {stat(s.peak.toLocaleString("en-GB"), "at the peak")}
        {stat(formatNaira(s.giftKobo), `in gifts (${s.gifts})`)}
        {stat(s.newFollowers === null ? "—" : `+${s.newFollowers.toLocaleString("en-GB")}`, "new followers")}
      </div>
      {(s.guestJoins > 0 || s.guestSignIns > 0 || s.guests > 0) && (
        <p className="mt-3 rounded-xl border border-rule bg-card p-3 text-sm text-ink">👀 {s.status === "live" && s.guests ? `${s.guests.toLocaleString("en-GB")} watching as guests now. ` : ""}<b>{s.guestJoins.toLocaleString("en-GB")}</b> joined #NotesApp from this live{s.guestSignIns ? `, and ${s.guestSignIns.toLocaleString("en-GB")} signed in` : ""}.</p>
      )}
      {s.recorded && (
        <div className="card mt-3 p-4 text-sm"><b>Replay</b><p className="mt-1 text-slate">Recorded. Publish it to your Media (Lives &amp; replays), or keep it private.</p>
          <div className="mt-3 flex flex-wrap gap-2"><Link href="/profile/media?tab=live" className="btn-primary !px-4 !py-2 text-sm">Publish replay</Link><Link href="/lives/start" className="btn-ghost !px-4 !py-2 text-sm">Keep private</Link></div></div>
      )}
      {s.cubeVideoId && (
        <div className="card mt-3 p-4 text-sm"><b>On NotesCube</b><p className="mt-1 text-slate">Your replay is saved as a private video in your NotesCube studio. Add a thumbnail and publish it when you&apos;re ready.</p>
          <a href={`/cube/studio/videos/${encodeURIComponent(s.cubeVideoId)}`} className="btn-primary mt-3 inline-block !px-4 !py-2 text-sm">Open in NotesCube studio</a></div>
      )}
      {s.giftKobo > 0 && <p className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-ink">Gifts reach your earnings with the usual hold.{s.topGifters.length ? ` Top gifters: ${s.topGifters.map((g) => `${g.name} (${formatNaira(g.kobo)})`).join(", ")}.` : ""}</p>}
      <Link href={`/u/${s.hostUsername}`} className="btn-ghost mt-4 block w-full text-center">Back to my profile</Link>
    </section>
  );
}

// /live/[id]: the lobby of one live, then the room (screen 5). The host coming back to an ended live sees the summary.
export function LiveLobby({ id }: { id: string }) {
  const user = useUser();
  const [d, setD] = useState<{ live: LiveCard; status: "live" | "ended"; canJoin: boolean; host: boolean } | null>(null);
  const [err, setErr] = useState("");
  const [inRoom, setInRoom] = useState(false);
  const load = () => capi<NonNullable<typeof d>>(`/api/lives?live=${encodeURIComponent(id)}`).then((x) => {
    setD(x);
    // Back from joining or signing in while watching as a guest (docs/GUEST_LIVES.md): counted once for the host, then straight in.
    if (user && new URLSearchParams(window.location.search).get("from") === "guest") {
      window.history.replaceState(null, "", viaClockit(window.location.search) ? clockitLiveHref(id) : `/live/${id}`);
      void capi("/api/lives/watch", { action: "converted", id }).catch(() => {});
      if (x.canJoin && x.status === "live") setInRoom(true);
    }
  }).catch((e) => setErr(e instanceof Error ? e.message : "That live wasn't found."));
  useEffect(() => { if (user) void load(); }, [user]); // eslint-disable-line react-hooks/exhaustive-deps
  // Not signed in: the guest view (it explains what to do when the live isn't open to guests).
  if (user === null) return <GuestLive id={id} />;
  if (inRoom && user) return <RoomScreen id={id} me={user.uid} title={d?.live.title} onDone={() => { setInRoom(false); void load(); }} />;
  if (err) return <p className="card p-6 text-sm text-crimson">{err}</p>;
  if (!d) return <p className="text-sm text-slate">Loading…</p>;
  if (d.host && d.status === "ended") return <Summary id={id} />;
  const l = d.live;
  return (
    <div className="card overflow-hidden">
      <div className="relative flex aspect-video items-center justify-center bg-ink">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {l.poster ? <img src={l.poster} alt="" className="absolute inset-0 h-full w-full object-cover opacity-70" /> : null}
        <span className="relative rounded-md bg-[#E0123E] px-2 py-1 font-ui text-xs font-extrabold tracking-wide text-white">{d.status === "live" ? "LIVE" : "ENDED"}</span>
      </div>
      <div className="p-5">
        <p className="font-ui text-xs font-semibold uppercase tracking-[0.2em] text-crimson">@{l.hostUsername}{d.status === "live" ? ` · ${l.watching.toLocaleString("en-GB")} watching` : ""}</p>
        <h1 className="mt-1 font-display text-3xl text-ink">{l.title}</h1>
        {d.status === "ended" ? <p className="mt-3 text-sm text-slate">This live has ended. <Link href={`/u/${l.hostUsername}`} className="text-crimson underline">See @{l.hostUsername}&apos;s profile</Link>.</p>
          : user === null ? <Link href={`/login?next=/live/${id}`} className="btn-primary mt-4 inline-block">Sign in to join</Link>
          : d.canJoin ? <button type="button" onClick={() => setInRoom(true)} className="btn-primary mt-4">{d.host ? "Back to your live" : "▶ Join the live"}</button>
          : <p className="mt-3 text-sm text-slate">This live is for @{l.hostUsername}&apos;s {l.audience}. <Link href={`/u/${l.hostUsername}`} className="text-crimson underline">{l.audience === "subscribers" ? "Subscribe" : "Follow"} on their profile</Link> to join.</p>}
      </div>
    </div>
  );
}

// Screen 4: Live now, a row of LIVE rings (the feed, above the moments, and Explore). Nothing shows when nobody is live.
export function LiveNowStrip({ className = "" }: { className?: string }) {
  const [lives, setLives] = useState<LiveCard[]>([]);
  useEffect(() => { capi<{ lives: LiveCard[] }>("/api/lives?live_now=1").then((r) => setLives(r.lives)).catch(() => {}); }, []);
  if (!lives.length) return null;
  return (
    <section className={className} aria-label="Live now">
      <p className="font-ui text-xs font-bold uppercase tracking-[0.2em] text-crimson">● Live now</p>
      <ul className="mt-2 flex gap-4 overflow-x-auto pb-1">
        {lives.map((l) => (
          <li key={l.id} className="shrink-0"><Link href={`/live/${l.id}`} className="flex w-20 flex-col items-center text-center" title={l.title}>
            <LiveRing avatar={l.hostAvatar} size={64} />
            <span className="mt-2 w-full truncate font-ui text-xs font-semibold text-ink">{l.hostUsername}</span>
            <span className="text-[10px] text-slate">{l.points ? `${l.points.toLocaleString("en-GB")} points` : `${l.watching.toLocaleString("en-GB")} watching`}</span>
            {(l.rising || l.place) && <span className={`mt-0.5 rounded-full px-1.5 py-px font-ui text-[10px] font-extrabold ${l.rising ? "bg-[#EAF3EC] text-[#2F4A37]" : "bg-[#FBEFEF] text-[#7A0328]"}`}>{l.rising ? "Rising" : `#${l.place}`}</span>}
          </Link></li>
        ))}
      </ul>
    </section>
  );
}

export function LiveRing({ avatar, size = 64 }: { avatar: string; size?: number }) {
  return (
    <span className="relative inline-block rounded-full bg-[conic-gradient(#E0123E,#ff6a88,#E0123E)] p-[3px]" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {avatar ? <img src={avatar} alt="" className="h-full w-full rounded-full border-[3px] border-paper object-cover" /> : <span className="block h-full w-full rounded-full border-[3px] border-paper bg-field" />}
      <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 rounded bg-[#E0123E] px-1.5 py-px font-ui text-[9px] font-extrabold tracking-wide text-white">LIVE</span>
    </span>
  );
}

// Screen 4, on a profile: Join the live (or, for a followers- or subscribers-only live, what it takes to join).
export function ProfileLiveBanner({ username }: { username: string }) {
  const user = useUser();
  const [l, setL] = useState<(LiveCard & { canJoin: boolean }) | null>(null);
  useEffect(() => { if (user !== undefined) capi<{ live: (LiveCard & { canJoin: boolean }) | null }>(`/api/lives?profile=${encodeURIComponent(username)}`).then((r) => setL(r.live)).catch(() => {}); }, [user, username]);
  if (!l) return null;
  return (
    <Link href={`/live/${l.id}`} className="mt-3 inline-flex items-center gap-2 rounded-full bg-crimson px-4 py-2 font-ui text-sm font-bold text-white hover:bg-crimson-bright">
      <span className="rounded bg-[#E0123E] px-1.5 py-px text-[10px] font-extrabold tracking-wide">LIVE</span>
      {l.canJoin ? `Join the live · ${l.watching.toLocaleString("en-GB")} watching` : `Live now (for ${l.audience})`}
    </Link>
  );
}
