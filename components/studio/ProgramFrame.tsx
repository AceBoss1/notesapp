"use client";

import { useEffect, useRef, useState } from "react";
import { TICKER_SECONDS, clipOffset, layoutFor, programTiles, shownSubs, subKey, type StudioClip, type StudioState } from "@/lib/studio";
import { SPORTS, clockMs, clockText, periodText, type ScoreState } from "@/lib/studio-score";
import { reelAt, type StudioReel } from "@/lib/studio-moments";
import { ELECTION_BADGE, ELECTION_BADGE_NOTE, showDomain } from "@/lib/election-badge";
import { CHAT_SOURCE_LABEL, chatSourceOf } from "@/lib/live-destinations";
import type { Crop } from "@/lib/studio-crew";
import CutVideo from "./CutVideo";
import "./program.css";

// The programme: what everyone in a live sees when the host has the studio on (lib/studio.ts). The cameras (or each person's picture
// while their camera is off) in the chosen layout, and over them the logo and LIVE badge, the lower third, the subtitle line, the
// viewer's comment on air, the ticker, the sponsor spot, and a clip when one is playing. Drawn the same on every screen from the
// room's `studio` object; nothing here sends anything.
export type ProgramPerson = { name: string; avatar: string };
const NA_MARK = "/images/brand/icon-192.png";
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("") || "•";

export default function ProgramFrame({ studio, stage, hostUid, me, person, videos, myCam, talking, sub, badge, pro, reelSound, hideSubs, crops, mute }: {
  studio: StudioState; stage: string[]; hostUid: string; me: string;
  person: (uid: string) => ProgramPerson;
  videos: Record<string, MediaStream>; myCam: MediaStream | null;
  talking?: Record<string, boolean>;
  sub?: (uid: string) => string; // the small line beside a name on its tile ("Host", "Moderator")
  badge?: (uid: string) => boolean; // wears the election reporter's badge (lib/election-badge.ts): it shows even with names off
  reelSound?: boolean; // quiet hours play with their sound here (viewers); on a producer's screen they're silent
  pro?: boolean; // a Media Studio Pro live: our badge and where to join, in the row above the ticker
  crops?: Record<string, Crop>; // the part of an app's feed to show (lib/studio-crew.ts cropsOf)
  mute?: boolean; // clips play without sound here: the same programme is drawn, with its sound, somewhere else on this computer
  hideSubs?: boolean; // this viewer turned automatic subtitles off on their own screen (CC)
}) {
  // Automatic subtitles (lib/studio.ts shownSubs): each line is timed from when this screen first saw it, and clears by itself.
  const seen = useRef<Record<string, number>>({});
  const [now, setNow] = useState(0);
  useEffect(() => {
    const keys = new Set(studio.said.map(subKey));
    for (const k of keys) if (seen.current[k] === undefined) seen.current[k] = Date.now();
    for (const k of Object.keys(seen.current)) if (!keys.has(k)) delete seen.current[k];
    if (!studio.said.length || !studio.subs.on) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(t);
  }, [studio.said, studio.subs.on]);
  const subs = hideSubs ? [] : shownSubs(studio, seen.current, now);
  const tiles = programTiles(studio, stage, hostUid);
  const layout = layoutFor(studio.layout, tiles.length, !!studio.screen);
  const streamOf = (u: string) => (u === me ? myCam : videos[u] ?? null);
  const tile = (u: string) => (
    <Tile key={u} name={u === me ? `${person(u).name} (you)` : person(u).name} avatar={person(u).avatar} sub={sub?.(u) ?? ""} stream={streamOf(u)} crop={crops?.[u]}
      mirror={u === me && studio.screen !== u} whole={studio.screen === u} talking={!!talking?.[u]} named={studio.tileNames} badge={!!badge?.(u)} />
  );
  const cols = layout === "row" ? (tiles.length === 3 ? "1.25fr 1fr 1fr" : `repeat(${tiles.length}, 1fr)`) : layout === "grid" ? `repeat(${tiles.length <= 4 ? 2 : 3}, 1fr)` : undefined;
  const { bug, lower, ticker } = studio;
  const showLower = lower.on && !!(lower.head || lower.name);
  return (
    <div className="nls" data-theme={studio.theme} role="img" aria-label={`The live programme${showLower && lower.head ? `: ${lower.head}` : ""}`}>
      <div className="nls-col">
        <div className="nls-top">
          {bug.live && <span className="nls-live"><span className="nls-dot" />LIVE</span>}
          {studio.score?.on && <Scoreboard s={studio.score} />}
          {bug.place && <span className="nls-place">{bug.place}</span>}
          {bug.on && (
            <span className="nls-bug">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={bug.logo || NA_MARK} alt="" />
              {bug.show && <span>{bug.show}</span>}
            </span>
          )}
        </div>
        <div className="nls-tiles" data-layout={layout} style={cols ? { gridTemplateColumns: cols } : layout === "spotlight" ? { gridTemplateRows: `repeat(${tiles.length - 1}, 1fr)` } : undefined}>
          {layout === "pip" ? <>{tile(tiles[0])}<div className="nls-pips">{tiles.slice(1).map(tile)}</div></> : tiles.map(tile)}
          {!tiles.length && <div className="nls-tile"><div className="nls-face"><span>•</span></div></div>}
        </div>
        {studio.caption && <p className="nls-cap" aria-live="polite">{studio.caption}</p>}
        {subs.length > 0 && (
          <div className="nls-subs" data-look={studio.subs.look} aria-live="off">
            {subs.map(({ line, word, name }, k) => (
              <p key={subKey(line)} className="nls-sub">
                {name && <b data-second={k === 1 ? "1" : "0"}>{name}</b>}
                <span>{line.text.split(" ").map((w, i) => <span key={i}><i data-on={i === word ? "1" : "0"}>{w}</i>{" "}</span>)}</span>
              </p>
            ))}
          </div>
        )}
        {studio.sponsor?.slot === "banner" && <Sponsor s={studio.sponsor} />}
        {(showLower || studio.comment) && (
          <div className="nls-low">
            {showLower && (
              <div className="nls-l3" data-style={lower.style} key={`${lower.style}${lower.head}${lower.name}`}>
                {lower.style !== "name" && (lower.kicker || lower.style === "breaking") && <span className="nls-kick">{lower.kicker || "Breaking"}</span>}
                {lower.style !== "name" && lower.head && <div className="nls-head">{lower.head}</div>}
                {lower.name && <span className="nls-who"><b>{lower.name}</b>{lower.role}</span>}
              </div>
            )}
            {studio.comment && (
              <div className="nls-vc" key={studio.comment.id}>
                <div className="nls-vc-h"><span>VIEWER COMMENT</span><span>on {CHAT_SOURCE_LABEL[chatSourceOf(studio.comment)].replace("#", "")}</span></div>
                <div className="nls-vc-b">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {studio.comment.avatar ? <img src={studio.comment.avatar} alt="" /> : <span>{initials(studio.comment.name)}</span>}
                  <div style={{ minWidth: 0 }}><div className="nls-vc-n">{studio.comment.name}</div><p>{studio.comment.text}</p></div>
                </div>
              </div>
            )}
          </div>
        )}
        {pro && (bug.mark || bug.join) && (
          <div className="nls-mark" data-pro-mark>
            {bug.join && <span>Join free at <b>{showDomain()}</b></span>}
            {bug.mark && <span className="nls-mark-by">powered by Media Studio <i>PRO</i> by NotesApp</span>}
          </div>
        )}
        {ticker.on && ticker.lines.length > 0 && <Ticker tag={ticker.tag} lines={ticker.lines} seconds={TICKER_SECONDS[ticker.speed]} clock={bug.clock} />}
      </div>
      {studio.sponsor?.slot === "corner" && <Sponsor s={studio.sponsor} />}
      {studio.reel && <Reel key={studio.reel.at} reel={studio.reel} sound={!!reelSound} />}
      {studio.clip && <Clip key={studio.clip.at} clip={studio.clip} mute={mute} />}
    </div>
  );
}

function Tile({ name, avatar, sub, stream, crop, mirror, whole, talking, named = true, badge }: { name: string; avatar: string; sub: string; stream: MediaStream | null; crop?: Crop; mirror: boolean; whole: boolean; talking: boolean; named?: boolean; badge?: boolean }) {
  return (
    <div className="nls-tile" data-talking={talking ? "1" : "0"}>
      {stream
        ? <CutVideo stream={stream} crop={crop} whole={whole} mirror={mirror} />
        // eslint-disable-next-line @next/next/no-img-element
        : <div className="nls-face">{avatar ? <img src={avatar} alt="" /> : <span>{initials(name)}</span>}</div>}
      {(named || badge) && <div className="nls-strap"><b>{name}</b>{sub && <i>{sub}</i>}{badge && <em title={ELECTION_BADGE_NOTE} data-election-badge>✓ {ELECTION_BADGE}</em>}</div>}
    </div>
  );
}

function Sponsor({ s }: { s: NonNullable<StudioState["sponsor"]> }) {
  return (
    <div className="nls-sp" data-slot={s.slot}>
      {/* A sponsor's video never has sound (owner, 15 Nov 2026). */}
      {s.kind === "video"
        ? <video src={s.url} autoPlay loop muted playsInline />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={s.url} alt={s.label || "Sponsor"} />}
      <em>{s.label || "Sponsored"}</em>
    </div>
  );
}

// The ticker: the lines run right to left without a gap (the list is drawn twice and moved by half its width).
function Ticker({ tag, lines, seconds, clock }: { tag: string; lines: string[]; seconds: number; clock: boolean }) {
  const chars = lines.reduce((n, l) => n + l.length + 6, 0);
  const [time, setTime] = useState("");
  useEffect(() => {
    if (!clock) return;
    const tick = () => setTime(new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }));
    tick();
    const t = setInterval(tick, 20_000);
    return () => clearInterval(t);
  }, [clock]);
  return (
    <div className="nls-tick">
      {tag && <span className="nls-tick-tag">{tag}</span>}
      <div className="nls-tick-run">
        <div className="nls-tick-move" style={{ animationDuration: `${Math.max(14, (chars / 100) * seconds).toFixed(1)}s` }}>
          {[0, 1].map((k) => <div key={k} aria-hidden={k === 1} style={{ display: "flex" }}>{lines.map((l, i) => <span key={i}>{l}</span>)}</div>)}
        </div>
      </div>
      {clock && time && <span className="nls-clock">{time}</span>}
    </div>
  );
}

// A clip playing for everyone, from where it has reached (someone joining late doesn't see it from the start). A video or a sound
// that the browser won't start with sound starts silent, with a button to turn the sound on. When it ends, the picture comes back.
function Clip({ clip, mute }: { clip: StudioClip; mute?: boolean }) {
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [done, setDone] = useState(false);
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || clip.kind === "image") return;
    const start = () => {
      const at = clipOffset(clip);
      if (Number.isFinite(el.duration) && at >= el.duration) { setDone(true); return; }
      if (at > 1) { try { el.currentTime = at; } catch { /* not seekable yet: plays from the start */ } }
      if (mute) el.muted = true;
      el.play().catch(() => { el.muted = true; setSilent(!mute); el.play().catch(() => {}); });
    };
    if (el.readyState >= 1) start(); else el.addEventListener("loadedmetadata", start, { once: true });
    return () => el.removeEventListener("loadedmetadata", start);
  }, [clip]);
  if (done) return null;
  const sound = silent && <button type="button" className="nls-sound" onClick={() => { if (ref.current) { ref.current.muted = false; setSilent(false); } }}>🔊 Tap for sound</button>;
  if (clip.kind === "audio") {
    return <>
      <audio ref={ref} src={clip.url} onEnded={() => setDone(true)} onError={() => setDone(true)} />
      <span className="nls-note">♪ {clip.label || "Playing a sound"}</span>{sound}
    </>;
  }
  return (
    <div className="nls-clip">
      {clip.kind === "video"
        ? <video ref={ref} src={clip.url} playsInline onEnded={() => setDone(true)} onError={() => setDone(true)} />
        // eslint-disable-next-line @next/next/no-img-element
        : <img src={clip.url} alt={clip.label} />}
      {clip.ad && <span className="nls-clip-tag">Advertisement</span>}
      {sound}
    </div>
  );
}

// Quiet hours (lib/studio-moments.ts): the saved moments, one after another. Every screen works out from the start time which one is playing.
// It never shows without its words "Recorded earlier"; a piece that won't play is left out and the live picture shows until the next.
function Reel({ reel, sound }: { reel: StudioReel; sound: boolean }) {
  const [now, setNow] = useState(() => reelAt(reel)), [bad, setBad] = useState(""), [silent, setSilent] = useState(false), ref = useRef<HTMLVideoElement>(null);
  const key = now ? `${now.round}-${now.index}` : "", item = now ? reel.items[now.index] : null;
  useEffect(() => {
    if (!now) return;
    const t = setTimeout(() => setNow(reelAt(reel, Date.now() + 40)), Math.max(200, now.left * 1000));
    return () => clearTimeout(t);
  }, [key, reel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = ref.current;
    if (!el || !item) return;
    const start = () => {
      const at = reelAt(reel);
      if (at && at.index === now!.index && Math.abs(el.currentTime - at.at) > 1) { try { el.currentTime = at.at; } catch { /* plays from where it can */ } }
      el.muted = !sound;
      el.play().catch(() => { el.muted = true; setSilent(sound); el.play().catch(() => {}); });
    };
    if (el.readyState >= 1) start(); else el.addEventListener("loadedmetadata", start, { once: true });
    return () => el.removeEventListener("loadedmetadata", start);
  }, [key, sound]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!item || bad === key) return null;
  return (
    <div className="nls-clip" data-reel>
      <video key={key} ref={ref} src={item.url} playsInline preload="auto" onError={() => setBad(key)} />
      <span className="nls-clip-tag" data-recorded-earlier>{item.label}</span>
      {silent && <button type="button" className="nls-sound" onClick={() => { if (ref.current) { ref.current.muted = false; setSilent(false); } }}>🔊 Tap for sound</button>}
    </div>
  );
}

// The sports scoreboard (lib/studio-score.ts): both sides, the score (not for boxing, scored by the judges), the period and the clock,
// which every screen runs from the time it was started.
function Scoreboard({ s }: { s: ScoreState }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { if (!s.clock.running) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [s.clock.running]);
  const scored = SPORTS[s.sport].points.length > 0;
  return (
    <span className="nls-score" data-sport={s.sport} aria-label={`${s.home.name} ${scored ? s.home.score : ""} ${s.away.name} ${scored ? s.away.score : ""}, ${periodText(s)}`}>
      <span className="nls-sc-side" data-side="home">{s.home.name}</span>
      {scored ? <span className="nls-sc-pts">{s.home.score}<i>-</i>{s.away.score}</span> : <span className="nls-sc-vs">vs</span>}
      <span className="nls-sc-side" data-side="away">{s.away.name}</span>
      <span className="nls-sc-time">{periodText(s)}<b>{clockText(clockMs(s, now))}</b></span>
    </span>
  );
}
