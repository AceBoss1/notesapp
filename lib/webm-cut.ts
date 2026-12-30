// Cutting a browser's own recording (MediaRecorder's WebM) without re-encoding it: the producers' saved moments (lib/studio-moments.ts) keep
// about 30 seconds from before the tap, and a recorder can't drop what it recorded before that. The frames are copied as they are, from the
// last whole picture (keyframe) before the start; the file gets a length and an index, which MediaRecorder leaves out, so players can jump
// about in it. Pure: no browser needed (tests/studio/webm-cut.test.ts checks the result with ffprobe).
type Block = { track: number; time: number; key: boolean; body: Uint8Array }; // body: the frames, after the 4-byte block header
const ID = { ebml: 0x1a45dfa3, segment: 0x18538067, info: 0x1549a966, tracks: 0x1654ae6b, cluster: 0x1f43b675, cues: 0x1c53bb6b, scale: 0x2ad7b1, ctime: 0xe7, simple: 0xa3, group: 0xa0, block: 0xa1, ref: 0xfb, entry: 0xae, num: 0xd7, type: 0x83 };
const LEVEL1 = new Set([ID.cluster, ID.cues, ID.info, ID.tracks, 0x114d9b74, 0x1254c367, 0x1043a770, 0x1941a469]);

function idAt(b: Uint8Array, p: number) { let n = 1, m = 0x80; while (n <= 4 && !(b[p] & m)) { n++; m >>= 1; } let v = 0; for (let i = 0; i < n; i++) v = v * 256 + b[p + i]; return { v, n }; }
function sizeAt(b: Uint8Array, p: number) { let n = 1, m = 0x80; while (n <= 8 && !(b[p] & m)) { n++; m >>= 1; } let v = b[p] & (m - 1), all = v === m - 1; for (let i = 1; i < n; i++) { v = v * 256 + b[p + i]; if (b[p + i] !== 255) all = false; } return { v: all ? -1 : v, n }; }
const uint = (b: Uint8Array) => b.reduce((v, x) => v * 256 + x, 0);
// The elements inside [from, to). One of unknown length runs to the next element of the top level.
function* children(b: Uint8Array, from: number, to: number): Generator<{ id: number; at: number; start: number; end: number; open: boolean }> {
  for (let p = from; p < to - 1;) {
    const i = idAt(b, p), s = sizeAt(b, p + i.n), start = p + i.n + s.n;
    if (i.n > 4 || s.n > 8) return;
    const open = s.v < 0, end = open ? to : Math.min(to, start + s.v);
    yield { id: i.v, at: p, start, end, open };
    p = open ? start : end; // an open element's children are walked by whoever asked for it
  }
}
export type Cut = { bytes: Uint8Array; startMs: number; ms: number };
export function cutWebm(b: Uint8Array, fromMs: number, toMs: number): Cut | null {
  let ebml: Uint8Array | null = null, tracks: Uint8Array | null = null, scale = 1_000_000, video = 0;
  const blocks: Block[] = [];
  const cluster = (start: number, to: number): number => {
    let base = 0;
    for (const c of children(b, start, to)) {
      if (LEVEL1.has(c.id)) return c.at; // the end of a cluster of unknown length
      if (c.id === ID.ctime) base = uint(b.subarray(c.start, c.end));
      else if (c.id === ID.simple || c.id === ID.group) {
        let s = c.start, e = c.end, key = false;
        if (c.id === ID.group) { key = true; for (const g of children(b, c.start, c.end)) { if (g.id === ID.block) { s = g.start; e = g.end; } if (g.id === ID.ref) key = false; } }
        const t = sizeAt(b, s), q = s + t.n; // the track number is written like a size
        if (e > b.length || q + 3 > e) continue;
        const rel = ((b[q] << 8) | b[q + 1]) << 16 >> 16;
        if (c.id === ID.simple) key = !!(b[q + 2] & 0x80);
        blocks.push({ track: t.v, time: ((base + rel) * scale) / 1e6, key, body: b.subarray(q + 3, e) });
      }
    }
    return to;
  };
  const walk = (from: number, to: number) => {
    for (let p = from; p < to - 1;) {
      const c = children(b, p, to).next().value;
      if (!c) return;
      if (c.id === ID.segment) { walk(c.start, c.end); return; }
      if (c.id === ID.ebml) ebml = b.subarray(c.at, c.end);
      if (c.id === ID.tracks) {
        tracks = b.subarray(c.at, c.end);
        for (const t of children(b, c.start, c.end)) if (t.id === ID.entry) { let n = 0, ty = 0; for (const x of children(b, t.start, t.end)) { if (x.id === ID.num) n = uint(b.subarray(x.start, x.end)); if (x.id === ID.type) ty = uint(b.subarray(x.start, x.end)); } if (ty === 1) video = n; }
      }
      if (c.id === ID.info) for (const x of children(b, c.start, c.end)) if (x.id === ID.scale) scale = uint(b.subarray(x.start, x.end));
      p = c.id === ID.cluster ? cluster(c.start, c.end) : c.end;
      if (c.id === ID.cluster && !c.open) p = c.end;
    }
  };
  walk(0, b.length);
  if (!ebml || !tracks || !blocks.length) return null;
  const t0 = Math.min(...blocks.slice(0, 40).map((x) => x.time));
  const lead = blocks.filter((x) => x.track === video && x.key && x.time - t0 <= fromMs).at(-1) ?? blocks.find((x) => x.track === video && x.key) ?? blocks.find((x) => x.time - t0 >= fromMs);
  if (!lead) return null;
  const kept = blocks.filter((x) => x.time >= lead.time && x.time - t0 <= toMs).sort((a, z) => a.time - z.time);
  if (!kept.length) return null;
  return { bytes: mux(ebml, tracks, kept, lead.time, video), startMs: lead.time - t0, ms: kept.at(-1)!.time - lead.time };
}

// ── Writing ──
const enc = (id: number, ...parts: (Uint8Array | number[])[]): Uint8Array => {
  const ids: number[] = []; for (let v = id; v > 0; v = Math.floor(v / 256)) ids.unshift(v % 256);
  const len = parts.reduce((n, p) => n + p.length, 0), size = new Array(8).fill(0); size[0] = 1;
  for (let i = 7, v = len; i > 0; i--) { size[i] = v % 256; v = Math.floor(v / 256); }
  const out = new Uint8Array(ids.length + 8 + len); out.set(ids); out.set(size, ids.length);
  let p = ids.length + 8; for (const x of parts) { out.set(x, p); p += x.length; }
  return out;
};
const num8 = (v: number) => { const o = new Array(8).fill(0); for (let i = 7; i >= 0; i--) { o[i] = v % 256; v = Math.floor(v / 256); } return o; };
const f64 = (v: number) => { const o = new Uint8Array(8); new DataView(o.buffer).setFloat64(0, v); return o; };
const text = (s: string) => new TextEncoder().encode(s);
function mux(ebml: Uint8Array, tracks: Uint8Array, kept: Block[], zero: number, video: number): Uint8Array {
  const last = kept.at(-1)!.time - zero;
  const info = enc(ID.info, enc(ID.scale, num8(1_000_000)), enc(0x4489, f64(last + 33)), enc(0x4d80, text("NotesApp")), enc(0x5741, text("NotesApp")));
  // A new cluster at each whole picture, and never longer than a block's 16-bit time can say.
  const groups: { at: number; list: Block[] }[] = [];
  for (const x of kept) {
    const at = Math.round(x.time - zero), g = groups.at(-1);
    if (!g || (x.track === video && x.key) || at - g.at > 20_000) groups.push({ at, list: [x] }); else g.list.push(x);
  }
  const clusters = groups.map((g) => enc(ID.cluster, enc(ID.ctime, num8(g.at)), ...g.list.map((x) => {
    const rel = Math.round(x.time - zero) - g.at;
    return enc(ID.simple, [0x80 | x.track, (rel >> 8) & 255, rel & 255, x.key ? 0x80 : 0], x.body);
  })));
  const pts = groups.filter((g) => !video || (g.list[0].track === video && g.list[0].key));
  const cues = (pos: number[]) => enc(ID.cues, ...pts.map((g, i) => enc(0xbb, enc(0xb3, num8(g.at)), enc(0xb7, enc(0xf7, num8(video || g.list[0].track)), enc(0xf1, num8(pos[i]))))));
  const before = info.length + tracks.length + cues(pts.map(() => 0)).length, at = new Map<object, number>();
  let p = before; groups.forEach((g, i) => { at.set(g, p); p += clusters[i].length; });
  const head = enc(ID.segment, info, tracks, cues(pts.map((g) => at.get(g)!)), ...clusters);
  const out = new Uint8Array(ebml.length + head.length); out.set(ebml); out.set(head, ebml.length);
  return out;
}
