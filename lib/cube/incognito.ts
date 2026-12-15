// NotesCube Incognito (Adams, 15 Dec 2026, with YouTube's Accounts sheet: "Turn on Incognito"). While it's on, what you watch isn't
// added to your history and your place in a video isn't saved; the top bar shows the Incognito mark instead of your picture. It is kept
// in this browser tab only (sessionStorage) and for one account, and it turns itself off after an hour with no NotesCube use or when
// the tab is closed, as YouTube's does. Nothing about it is sent to the server: the watch page simply doesn't send your place.
export const CUBE_INCOGNITO_KEY = "notescube:incognito";
export const CUBE_INCOGNITO_EVENT = "notescube:incognito";
export const CUBE_INCOGNITO_IDLE_MS = 60 * 60_000;

type Stored = { uid: string; at: number };

// On only for the same account, and only within the hour since NotesCube was last used.
export function incognitoOn(raw: string | null | undefined, uid: string | null | undefined, now: number): boolean {
  if (!raw || !uid) return false;
  try {
    const v = JSON.parse(raw) as Partial<Stored>;
    return v.uid === uid && typeof v.at === "number" && v.at <= now + 60_000 && now - v.at < CUBE_INCOGNITO_IDLE_MS;
  } catch {
    return false;
  }
}

export function readIncognito(uid: string | null | undefined): boolean {
  try { return incognitoOn(sessionStorage.getItem(CUBE_INCOGNITO_KEY), uid, Date.now()); } catch { return false; }
}

// Turn it on or off for this account; every NotesCube part listening (the top bar, the Accounts sheet, the watch page) hears it.
export function setIncognito(uid: string | null | undefined, on: boolean) {
  try {
    if (on && uid) sessionStorage.setItem(CUBE_INCOGNITO_KEY, JSON.stringify({ uid, at: Date.now() } satisfies Stored));
    else sessionStorage.removeItem(CUBE_INCOGNITO_KEY);
  } catch { /* private mode: it simply stays off */ }
  try { window.dispatchEvent(new Event(CUBE_INCOGNITO_EVENT)); } catch { /* not in a browser */ }
}

// Using NotesCube keeps it on: the hour starts again.
export function touchIncognito(uid: string | null | undefined) {
  if (readIncognito(uid)) {
    try { sessionStorage.setItem(CUBE_INCOGNITO_KEY, JSON.stringify({ uid, at: Date.now() })); } catch { /* ignore */ }
  }
}
