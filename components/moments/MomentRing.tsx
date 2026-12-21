"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { api } from "@/lib/moments-client";
import { MOMENTS_LIVE } from "@/lib/moments-rules";
import type { MomentView } from "@/lib/moments-server";
import MomentViewer from "./MomentViewer";
import { MomentRingFrame } from "./MomentAvatar";
import MomentComposer from "./MomentComposer";
import OwnPictureMenu from "./OwnPictureMenu";
import PictureViewer from "@/components/PictureViewer";
import Link from "@/components/IntentLink";
import { CameraIcon } from "@/components/profile/icons";

// The small round camera on your own picture (the owner's Facebook example, 21 Nov 2026).
const camera = "absolute bottom-1 right-1 flex h-9 w-9 items-center justify-center rounded-full border-2 border-paper bg-field text-ink shadow hover:bg-crimson hover:text-paper";

// The profile's + Create menu asks your own ring to open the moment composer (window event; only your own ring listens).
export const ADD_MOMENT_EVENT = "notesapp:add-moment";
export const askToAddMoment = () => window.dispatchEvent(new Event(ADD_MOMENT_EVENT));

// Wraps a profile picture. Tapping it opens their profile pictures (PictureViewer: swipe or ‹ › through past ones). When the
// member has moments you're allowed to see, the picture gets a ring and tapping asks which to open; on your own profile there
// is also a camera button (change the picture, add a moment). With moments switched off the picture still opens the pictures,
// and on your own profile the camera goes to Edit profile.
export default function MomentRing({ username, uid, name, isOwn, children, avatar = "", square = false }: { username: string; uid: string; name: string; isOwn: boolean; children: ReactNode; avatar?: string; square?: boolean }) {
  const [menu, setMenu] = useState(false);
  const [pictures, setPictures] = useState(false);
  const [choose, setChoose] = useState(false);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [moments, setMoments] = useState<MomentView[]>([]);
  const [viewing, setViewing] = useState(false);
  const [composing, setComposing] = useState(false);

  useEffect(() => (MOMENTS_LIVE ? onAuthStateChanged(auth, setUser) : undefined), []);
  useEffect(() => {
    if (!MOMENTS_LIVE || !isOwn || !user) return;
    const open = () => setComposing(true);
    window.addEventListener(ADD_MOMENT_EVENT, open);
    return () => window.removeEventListener(ADD_MOMENT_EVENT, open);
  }, [isOwn, user]);
  // A bell about a like or comment on a profile picture links to /u/<username>?picture=<id>: open that picture with its comments.
  const [startId, setStartId] = useState<string | undefined>(undefined);
  useEffect(() => {
    let id = ""; try { id = new URLSearchParams(window.location.search).get("picture") ?? ""; } catch { /* no query */ }
    if (/^[A-Za-z0-9_-]{1,128}$/.test(id)) { setStartId(id); setPictures(true); }
  }, []);
  const load = useCallback(() => {
    if (!user) return;
    api<{ moments: MomentView[] }>(`/api/moments?username=${encodeURIComponent(username)}`).then((r) => setMoments(r.moments)).catch(() => setMoments([]));
  }, [user, username]);
  useEffect(() => { load(); }, [load]);
  // A bell about a mention in a moment links to /u/<username>?moment=<id>: play that moment as soon as their moments are in.
  const [momentId, setMomentId] = useState<string | undefined>(undefined);
  useEffect(() => {
    let id = ""; try { id = new URLSearchParams(window.location.search).get("moment") ?? ""; } catch { /* no query */ }
    if (/^[A-Za-z0-9_-]{1,128}$/.test(id)) setMomentId(id);
  }, []);
  useEffect(() => { if (momentId && moments.some((m) => m.id === momentId)) setViewing(true); }, [momentId, moments]);

  const viewer = pictures && <PictureViewer uid={uid} name={name} current={avatar} isOwn={isOwn} startId={startId} startComments onClose={() => { setPictures(false); setStartId(undefined); }} />;
  if (!MOMENTS_LIVE || !user) {
    return (
      <>
        <div className="relative shrink-0">
          <button type="button" onClick={() => setPictures(true)} aria-label={`View ${name}'s profile pictures`} className="block shrink-0 rounded-2xl">{children}</button>
          {isOwn && <Link href="/profile/edit" aria-label="Change your profile picture" title="Change your profile picture" className={camera}><CameraIcon className="h-[18px] w-[18px]" /></Link>}
        </div>
        {viewer}
      </>
    );
  }
  const has = moments.length > 0;
  return (
    <>
      <div className="relative shrink-0">
        <button
          type="button"
          onClick={() => (has ? setChoose(true) : setPictures(true))}
          aria-label={has ? `View @${username}'s moments or profile pictures` : `View ${name}'s profile pictures`}
          className={`block ${square ? "rounded-2xl" : "rounded-full"}`}
        >
          {/* The same outer 3D crimson ring as everywhere else (MomentAvatar), square for an organisation. */}
          {has ? <MomentRingFrame square={square} size={128}>{children}</MomentRingFrame> : children}
        </button>
        {isOwn && (
          <button type="button" onClick={() => setMenu(true)} aria-label="Your profile picture and moments" title="Your profile picture and moments" className={camera}><CameraIcon className="h-[18px] w-[18px]" /></button>
        )}
      </div>
      {choose && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-4 sm:items-center" role="dialog" aria-modal="true" onClick={() => setChoose(false)}>
          <div className="grid w-full max-w-xs gap-2 rounded-2xl bg-white p-4 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <button type="button" onClick={() => { setChoose(false); setViewing(true); }} className="rounded-xl border border-rule px-4 py-3 text-left text-sm font-semibold text-ink hover:border-crimson">✨ View moments</button>
            <button type="button" onClick={() => { setChoose(false); setPictures(true); }} className="rounded-xl border border-rule px-4 py-3 text-left text-sm font-semibold text-ink hover:border-crimson">👤 View profile pictures</button>
          </div>
        </div>
      )}
      {viewer}
      {viewing && has && <MomentViewer moments={moments} startId={momentId} onClose={() => { setViewing(false); setMomentId(undefined); load(); }} onChanged={load} />}
      {menu && <OwnPictureMenu avatar={avatar} square={square} hasMoments={has} onViewMoments={() => setViewing(true)} onAddMoment={() => setComposing(true)} onAvatarChanged={() => window.location.reload()} onClose={() => setMenu(false)} />}
      {composing && <MomentComposer onClose={() => setComposing(false)} onPosted={load} />}
    </>
  );
}
