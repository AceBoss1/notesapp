// The resumable (tus) upload loop for big NotesCube videos, kept apart from the browser so it can be tested without one
// (tests/cube/tus.test.ts). lib/cube/client.ts gives it a transport made of XMLHttpRequests; the tests give it a fake one.
//
// Why it is written this way (Adams, 18 Dec 2026: "Why is this upload hanging at 73% for over 1hr", a 454 MB, one-hour video): the first
// version sent 50 MB pieces with no time limit at all, so when a phone's connection dropped in the middle of a piece (the screen went off,
// the network changed), the request never failed and never finished, and the bar sat at 73% for good. Now:
//   - the transport gives up on a piece that has sent nothing for a while (STALL_MS in client.ts), so a dead connection becomes an error;
//   - every error asks Stream where it got to (HEAD) and carries on from there, after a short wait that grows (1 s, 2 s, 4 s … 30 s);
//   - while the device is offline it waits for the connection to come back instead of counting failures;
//   - it only gives up after MAX_FAILURES errors in a row with nothing more sent, or when Stream says the upload is gone (404/410: the
//     upload link ran out, or the video was deleted), which it reports in plain words;
//   - pieces are 16 MB, so a drop loses at most 16 MB of sending, and Stream's rules hold (each piece the same size, a multiple of 256 KB,
//     at least 5 MB; only the last piece is smaller).

// 16 MiB = 64 × 256 KiB. Must stay the same for the whole of one upload (Stream refuses pieces of changing sizes), including one carried on
// after the page was closed and opened again.
export const TUS_CHUNK = 16 * 1024 * 1024;
export const TUS_MAX_FAILURES = 12;

export type TusReply = { status: number; offset: number | null; length?: number | null };
export type TusTransport = {
  // Sends one piece from `offset`. Resolves with Stream's answer (any status); rejects when the connection fails or stalls.
  patch(offset: number, body: Blob, onSent: (bytes: number) => void): Promise<TusReply>;
  head(): Promise<TusReply>;
  online(): boolean;
  waitOnline(): Promise<void>;
  sleep(ms: number): Promise<void>;
};
export type TusState = "uploading" | "reconnecting" | "offline";

export class TusGoneError extends Error {
  constructor() { super("The upload link ran out before the video finished sending. Choose the file again to start a fresh upload, on Wi-Fi if you can."); this.name = "TusGoneError"; }
}
export class TusCancelledError extends Error {
  constructor() { super("Upload cancelled."); this.name = "TusCancelledError"; }
}
class TusHttpError extends Error {
  constructor(readonly status: number) { super(`Stream answered ${status}`); }
}

// How long to wait before the next try after `fails` errors in a row.
export function tusBackoff(fails: number): number {
  return Math.min(30_000, 1000 * 2 ** Math.max(0, fails - 1));
}

// Stream's offset, only if it makes sense for this file; otherwise null.
export function tusOffset(v: unknown, size: number): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 && n <= size ? n : null;
}

// Statuses worth another try: timeouts, the offset not matching (409: ask Stream again), too many requests, and Stream's own errors.
const retryable = (status: number) => status === 408 || status === 409 || status === 423 || status === 429 || status >= 500;
const gone = (status: number) => status === 404 || status === 410;

export async function runTus(o: {
  size: number;
  slice: (start: number, end: number) => Blob;
  transport: TusTransport;
  start?: number;
  onProgress: (fraction: number) => void;
  onState?: (s: TusState) => void;
  cancelled: () => boolean;
  maxFailures?: number;
}): Promise<void> {
  const { size, transport: t } = o;
  const max = o.maxFailures ?? TUS_MAX_FAILURES;
  let offset = tusOffset(o.start, size) ?? 0;
  let fails = 0;
  let state: TusState | null = null;
  const say = (s: TusState) => { if (s !== state) { state = s; o.onState?.(s); } };
  const check = () => { if (o.cancelled()) throw new TusCancelledError(); };
  o.onProgress(offset / size);
  while (offset < size) {
    check();
    if (!t.online()) { say("offline"); await t.waitOnline(); check(); }
    if (fails === 0) say("uploading");
    const from = offset, end = Math.min(size, from + TUS_CHUNK);
    try {
      const r = await t.patch(from, o.slice(from, end), (sent) => o.onProgress(Math.min(1, (from + sent) / size)));
      check();
      if (gone(r.status)) throw new TusGoneError();
      if (r.status < 200 || r.status >= 300) throw new TusHttpError(r.status);
      offset = tusOffset(r.offset, size) ?? end;
      fails = 0;
      say("uploading");
      o.onProgress(offset / size);
    } catch (e) {
      if (e instanceof TusGoneError || e instanceof TusCancelledError || o.cancelled()) throw o.cancelled() ? new TusCancelledError() : e;
      if (e instanceof TusHttpError && !retryable(e.status)) throw new Error("Our video service refused the upload. Try again, or export the video as an MP4.");
      // Offline isn't a failure of ours: wait for the connection, then ask where Stream got to.
      if (!t.online()) { say("offline"); await t.waitOnline(); check(); }
      else {
        if (++fails > max) throw new Error("The connection keeps dropping, so the upload stopped. Choose the same file again to carry on from where it stopped.");
        say("reconnecting");
        await t.sleep(tusBackoff(fails));
        check();
      }
      try {
        const h = await t.head();
        if (gone(h.status)) throw new TusGoneError();
        const at = h.status >= 200 && h.status < 300 ? tusOffset(h.offset, size) : null;
        if (at !== null) { if (at > offset) fails = 0; offset = at; o.onProgress(offset / size); }
      } catch (he) {
        if (he instanceof TusGoneError) throw he;
        // Couldn't ask: try the same piece again (Stream answers 409 if it has a different offset, and we ask again then).
      }
    }
  }
  o.onProgress(1);
}
