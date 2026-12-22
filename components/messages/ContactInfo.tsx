"use client";

import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/IntentLink";
import type { User } from "firebase/auth";
import Avatar from "@/components/Avatar";
import { NameBadgeIcons } from "@/components/PersonName";
import { api } from "@/lib/moments-client";
import { getUserByUid } from "@/lib/users";
import { TRANSLATE_LANGS, TRANSLATE_LANGUAGES, type TranslateLang } from "@/lib/translate";
import { lastLang, rememberLang } from "@/lib/translate-client";
import type { ChatLock } from "@/lib/chat-lock-client";
import type { ContactInfo as Info, GroupRow } from "@/lib/contact-info-server";
import type { PresenceStatus } from "@/lib/social-graph";
import type { NameBadges } from "@/lib/name-badges";
import { DISAPPEAR, type DisappearKey } from "@/lib/disappearing";
import GroupAvatar from "./GroupAvatar";
import { ShareMenu } from "@/components/share/ShareToNotesApp";
import MomentAvatar from "@/components/moments/MomentAvatar";
import HandleLine from "./HandleLine";
import PlatformLinks from "@/components/profile/PlatformLinks";
import { CodeEntry, LockSheet, NewCode } from "./ChatLockPad";
import { PhoneIcon, VideoIcon } from "./icons";

export type ContactPerson = { uid: string; username: string; name: string; avatar: string; isOrg?: boolean; badges?: NameBadges };

// The contact info panel (Adams, 19 Dec 2026: "See how a user information panel opens. One can even see groups you are in common with the
// person... also implement chat lock and translate messages... if there are other things to borrow please borrow"). Tapping the picture
// or the name at the top of a one-to-one chat opens it: who they are, quick actions, this chat's media and settings, groups in common,
// and block and report. Everything that was in the chat's ⋮ menu about the person lives here now.
export default function ContactInfo(p: {
  user: User; cid: string; person: ContactPerson; status?: PresenceStatus; official: boolean;
  canCall: boolean; blockedByMe: boolean; muted: boolean; keptHere: number; mediaHere: number; momentsLive: boolean;
  disappear: DisappearKey | null; onDisappear: () => void;
  lock: ChatLock; translateLang: TranslateLang | null; setTranslateLang: (l: TranslateLang | null) => void;
  onClose: () => void; onCall: (kind: "audio" | "video") => void; onSearch: () => void; onLibrary: () => void;
  onMute: () => void; onBlock: () => void; onReport: () => void; onMoments: () => void; onError: (e: string) => void;
}) {
  const { person, lock } = p;
  const [bio, setBio] = useState("");
  const [info, setInfo] = useState<Info | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);
  const [added, setAdded] = useState<string[]>([]);
  const [picking, setPicking] = useState(false); // choosing the language for Translate messages
  const [lockStep, setLockStep] = useState<null | "new" | "code-to-lock" | "code-to-unlock">(null);
  const [sharing, setSharing] = useState(false);
  const locked = lock.locked(p.cid);
  const others = (info?.platforms ?? []).filter((l) => l.key !== "notesapp");

  useEffect(() => {
    let live = true;
    if (!p.official) getUserByUid(person.uid).then((u) => { if (live) setBio(String(u?.bio ?? "").trim()); }).catch(() => {});
    api<Info>(`/api/messages/${p.cid}/info`).then((r) => { if (live) setInfo(r); }).catch(() => { if (live) setInfo({ common: [], addable: [] }); });
    return () => { live = false; };
  }, [p.cid, person.uid, p.official]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape" && !lockStep && !picking) p.onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [p, lockStep, picking]);

  const first = person.name.split(" ")[0] || person.name;
  // Share profile (Adams, 21 Dec 2026: sharing someone from a chat shares their profile; the paperclip also has Share a contact card)
  // opens the #NotesApp share sheet: your chats first, then Moments and Journals, then other apps (Adams, 19 Dec 2026).
  const share = () => setSharing(true);
  async function addTo(g: GroupRow) {
    setAdding(g.id);
    try { await api(`/api/messages/groups/${g.id}`, { body: { action: "add", usernames: [person.username] } }); setAdded((a) => [...a, g.id]); }
    catch (e) { p.onError(e instanceof Error ? e.message : "Couldn't add them to that group."); }
    finally { setAdding(null); }
  }
  function toggleLock() {
    if (locked) { if (lock.isOpen) lock.lockChat(p.cid, false); else setLockStep("code-to-unlock"); return; }
    if (!lock.hasCode) setLockStep("new"); else if (lock.isOpen) lock.lockChat(p.cid, true); else setLockStep("code-to-lock");
  }
  function toggleTranslate() {
    if (p.translateLang) p.setTranslateLang(null); else setPicking(true);
  }

  const quick = "flex min-w-[4.5rem] flex-1 flex-col items-center gap-1.5 rounded-2xl border border-rule bg-card px-2 py-3 font-ui text-xs font-semibold text-crimson hover:bg-paper";
  return createPortal(
    <div className="fixed inset-0 z-[110] flex justify-end bg-ink/30" onClick={(e) => { if (e.target === e.currentTarget) p.onClose(); }}>
      <aside role="dialog" aria-modal="true" aria-label={`Contact info: ${person.name}`} className="flex h-full w-full flex-col bg-paper shadow-2xl lg:max-w-md">
        <header className="flex shrink-0 items-center gap-2 border-b border-rule bg-card px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))]">
          <button type="button" onClick={p.onClose} aria-label="Close contact info" className="flex h-10 w-10 items-center justify-center rounded-full text-xl text-ink hover:bg-paper">←</button>
          <h2 className="font-ui text-base font-bold text-ink">Contact info</h2>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <section className="bg-card px-5 pb-5 pt-6 text-center">
            {/* The crimson ring when they have moments you can see; tap the picture to watch them. */}
            <div className="mx-auto w-fit">{p.momentsLive && !p.official
              ? <MomentAvatar username={person.username} name={person.name} size={112} square={!!person.isOrg} lookup><Avatar src={person.avatar} alt={person.name} size={112} square={!!person.isOrg} /></MomentAvatar>
              : <Avatar src={person.avatar} alt={person.name} size={112} square={!!person.isOrg} />}</div>
            <h3 className="mt-3 flex items-center justify-center gap-1.5 font-display text-2xl text-ink"><span className="truncate">{person.name}</span><NameBadgeIcons username={person.username} size={18} badges={person.badges} /></h3>
            <HandleLine username={person.username} status={p.status} className="mt-0.5 text-sm text-slate" />
            {person.isOrg && <p className="mt-1 text-xs font-semibold text-slate">Organisation account</p>}
            <div className="mt-5 flex justify-center gap-2">
              {p.canCall && <button type="button" onClick={() => p.onCall("audio")} className={quick}><PhoneIcon size={20} />Voice</button>}
              {p.canCall && <button type="button" onClick={() => p.onCall("video")} className={quick}><VideoIcon size={22} />Video</button>}
              <button type="button" onClick={p.onSearch} className={quick}><span aria-hidden="true" className="text-lg leading-5">🔍</span>Search</button>
              {!p.official && <button type="button" onClick={share} aria-label={`Share ${person.name}'s profile`} className={quick}><span aria-hidden="true" className="text-lg leading-5">↗</span>Share profile</button>}
            </div>
          </section>

          {bio && <section className="mt-2 bg-card px-5 py-4"><p className="font-ui text-xs font-semibold text-slate">About</p><p className="mt-1 whitespace-pre-wrap text-sm text-ink">{bio}</p></section>}

          {/* Their profiles on #NotesApp (lib/platform-links.ts): ClockIt-Na, NotesCube and NotesDrama when they have them; #NotesApp is View profile below. */}
          {!p.official && !!others.length && (
            <section className="mt-2 bg-card px-5 py-4" data-contact-platforms>
              <p className="font-ui text-xs font-semibold text-slate">Also on #NotesApp</p>
              <PlatformLinks links={others} tone="chat" className="mt-2" label={`${person.name} on #NotesApp`} />
            </section>
          )}

          <section className="mt-2 divide-y divide-rule bg-card">
            <Row icon="▦" label="Media, links and docs" hint={p.mediaHere ? `${p.mediaHere} in recent messages` : undefined} onClick={p.onLibrary} chevron />
            <Row icon="🔖" label="Kept messages" hint={p.keptHere ? `${p.keptHere} from this chat, in Saved → From chats` : "Keep a message from its menu; find it in Saved"} href="/saved" chevron />
            {!p.official && <Row icon="👤" label="View profile" href={`/u/${person.username}`} chevron />}
            {p.momentsLive && !p.official && <Row icon="✨" label="View moments" onClick={p.onMoments} chevron />}
          </section>

          <section className="mt-2 divide-y divide-rule bg-card">
            <Row icon={p.muted ? "🔕" : "🔔"} label="Mute notifications" hint={p.muted ? "On: no device notifications for this chat" : undefined} toggle={p.muted} onClick={p.onMute} />
            <Row icon="🖼️" label="Chat background" href="/profile/account#chat-background" chevron />
            {!p.official && <Row icon="⏱" label="Disappearing messages" hint={p.disappear ? `On: new messages go after ${DISAPPEAR[p.disappear].label}` : "Off"} onClick={p.onDisappear} chevron />}
            {lock.allowed && <Row icon="🔐" label="Chat lock" hint="Lock and hide this chat on this device." toggle={locked} onClick={toggleLock} />}
            <Row icon="🌐" label="Translate messages" hint={p.translateLang ? `${first}'s messages show in ${TRANSLATE_LANGUAGES[p.translateLang]}, by Nana. Tap to change.` : `Show ${first}'s messages in your language, by Nana.`} toggle={!!p.translateLang} onClick={toggleTranslate} onHint={p.translateLang ? () => setPicking(true) : undefined} />
          </section>

          {!p.official && (
            <section className="mt-2 bg-card">
              <p className="px-5 pb-1 pt-4 font-ui text-xs font-semibold text-slate">{info ? `${info.common.length} group${info.common.length === 1 ? "" : "s"} in common` : "Groups in common"}</p>
              <Row icon={<Circle>👥</Circle>} label={`Create group with ${first}`} href={`/messages/new-group?with=${encodeURIComponent(person.username)}`} />
              {!!info?.addable.length && <Row icon={<Circle>➕</Circle>} label="Add to a group" hint="Add them to a group where you're an admin." onClick={() => setShowAdd((s) => !s)} chevron />}
              {showAdd && info?.addable.map((g) => (
                <div key={g.id} className="flex items-center gap-3 py-2 pl-[4.25rem] pr-5">
                  <span className="min-w-0 flex-1 truncate text-sm text-ink">{g.title} <span className="text-xs text-slate">· {g.members}</span></span>
                  <button type="button" disabled={adding === g.id || added.includes(g.id)} onClick={() => addTo(g)} className="shrink-0 rounded-full border border-rule px-3 py-1 font-ui text-xs font-semibold text-crimson hover:bg-paper disabled:opacity-60">{added.includes(g.id) ? "Added" : adding === g.id ? "Adding…" : "Add"}</button>
                </div>
              ))}
              {info === null && <p className="px-5 py-3 text-sm text-slate">Loading…</p>}
              {info?.common.map((g) => (
                <Link key={g.id} href={`/messages/${g.id}`} className="flex items-center gap-3 px-5 py-3 hover:bg-paper">
                  <GroupAvatar title={g.title} size={40} team={g.team} src={g.avatar} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-ui text-sm font-bold text-ink">{g.title}</span>
                    <span className="block truncate text-xs text-slate">{(g.names ?? []).join(", ")}{g.members > (g.names?.length ?? 0) ? ` and ${g.members - (g.names?.length ?? 0)} more` : ""}</span>
                  </span>
                </Link>
              ))}
            </section>
          )}

          {!p.official && (
            <section className="mt-2 divide-y divide-rule bg-card">
              <Row icon="⛔" label={p.blockedByMe ? `Unblock ${first}` : `Block ${first}`} danger={!p.blockedByMe} onClick={p.onBlock} />
              <Row icon="⚑" label={`Report ${first}`} danger onClick={p.onReport} />
            </section>
          )}
          <p className="px-5 py-4 text-center text-xs text-slate">Chat lock and Translate messages are set on this device only.</p>
        </div>
      </aside>

      {sharing && <ShareMenu shareRef={{ kind: "profile", id: person.username }} url={`${window.location.origin}/u/${person.username}`} title={person.name} onClose={() => setSharing(false)} />}
      {picking && (
        <LockSheet title="Translate messages" icon="🌐" onClose={() => setPicking(false)}>
          <p className="text-sm text-ink">Show {first}&apos;s messages in:</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {TRANSLATE_LANGS.map((l) => {
              const on = (p.translateLang ?? lastLang()) === l;
              return <button key={l} type="button" onClick={() => { rememberLang(l); p.setTranslateLang(l); setPicking(false); }} className={`rounded-xl border px-4 py-3 text-left font-ui text-sm font-semibold ${on ? "border-crimson bg-crimson/10 text-crimson" : "border-rule text-ink hover:bg-paper"}`}>{TRANSLATE_LANGUAGES[l]}</button>;
            })}
          </div>
          <p className="mt-3 text-xs text-slate">Nana, our AI helper, translates them from your Nana allowance (or your own AI account). Your own messages stay as you wrote them, and Show original is under each one. Machine translation can miss nuance.</p>
        </LockSheet>
      )}
      {lockStep === "new" && (
        <LockSheet title="Lock this chat" onClose={() => setLockStep(null)}>
          <NewCode lock={lock} lockCid={p.cid} onDone={() => setLockStep(null)} onCancel={() => setLockStep(null)} />
          <p className="mt-3 text-xs text-slate">A locked chat leaves your Messages list on this device and opens with this code. {first} isn&apos;t told, and the chat is open as usual on your other devices.</p>
        </LockSheet>
      )}
      {(lockStep === "code-to-lock" || lockStep === "code-to-unlock") && (
        <LockSheet title={lockStep === "code-to-lock" ? "Lock this chat" : "Unlock this chat"} onClose={() => setLockStep(null)}>
          <p className="mb-3 text-sm text-ink">Type your secret code.</p>
          <CodeEntry lock={lock} user={p.user} onOpen={() => { lock.lockChat(p.cid, lockStep === "code-to-lock"); setLockStep(null); }} />
        </LockSheet>
      )}
    </div>,
    document.body,
  );
}

const Circle = ({ children }: { children: ReactNode }) => <span className="flex h-10 w-10 items-center justify-center rounded-full bg-crimson/10 text-lg">{children}</span>;

function Row({ icon, label, hint, href, onClick, onHint, toggle, chevron, danger }: { icon: ReactNode; label: string; hint?: string; href?: string; onClick?: () => void; onHint?: () => void; toggle?: boolean; chevron?: boolean; danger?: boolean }) {
  const body = (
    <>
      <span aria-hidden="true" className="flex w-10 shrink-0 justify-center text-lg">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className={`block font-ui text-[15px] ${danger ? "font-semibold text-red-700" : "text-ink"}`}>{label}</span>
        {hint && <span className="mt-0.5 block text-xs text-slate">{hint}</span>}
      </span>
      {toggle !== undefined && <span aria-hidden="true" className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${toggle ? "bg-crimson" : "bg-rule"}`}><span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${toggle ? "left-[1.375rem]" : "left-0.5"}`} /></span>}
      {chevron && <span aria-hidden="true" className="shrink-0 text-slate">›</span>}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-paper";
  if (href) return <Link href={href} className={cls}>{body}</Link>;
  return (
    <div className="flex items-stretch">
      <button type="button" onClick={onClick} {...(toggle !== undefined ? { role: "switch", "aria-checked": toggle } : {})} className={cls}>{body}</button>
      {onHint && <button type="button" onClick={onHint} className="shrink-0 px-4 font-ui text-xs font-semibold text-crimson hover:bg-paper">Change</button>}
    </div>
  );
}
