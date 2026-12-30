// The live saved in lengths of a few hours while it goes on (docs/ELECTION_COVERAGE.md; owner, 30 Dec 2026: "Every 4hrs it saves in NotesCube").
// Nothing is encoded again and nothing that goes out stops: the crowd's own 4-second pieces (hls.mjs, MPEG-TS, which can be joined end to
// end) are put together in their biggest size. Each length is a recording of its own to the app, <rid>_s1, _s2…, sent up in order and
// finished when it's full, when the size changes (720p stopped), or when the live ends.
const CHUNK = 3 * 1024 * 1024; // one request to the app (its limit is 4 MB)

export function startSaver({ rid, seconds, chunk, done, log }) {
  let n = 0, cur = null;
  const closing = new Set();
  const flush = (p) => {
    if (!p.size) return;
    const bytes = Buffer.concat(p.bufs, p.size), seq = ++p.seq; p.bufs = []; p.size = 0;
    p.sent = p.sent.then(() => chunk(p.rid, seq, bytes)).catch((e) => log(`saved part ${p.rid} chunk ${seq} failed: ${e}`));
  };
  const close = (p) => {
    flush(p);
    const over = p.sent.then(() => done(p.rid, Math.round(p.seconds))).catch((e) => log(`saved part ${p.rid} couldn't finish: ${e}`)).finally(() => closing.delete(over));
    closing.add(over);
  };
  return {
    piece(kind, bytes, secs) {
      if (cur && (cur.kind !== kind || cur.seconds >= seconds)) { close(cur); cur = null; }
      cur ??= { rid: `${rid}_s${++n}`, kind, seq: 0, bufs: [], size: 0, seconds: 0, sent: Promise.resolve() };
      if (cur.size && cur.size + bytes.length > CHUNK) flush(cur);
      cur.bufs.push(bytes); cur.size += bytes.length; cur.seconds += secs;
    },
    async end() { if (cur) { close(cur); cur = null; } await Promise.all([...closing]); },
  };
}
