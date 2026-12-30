// Just enough RTMP to take one live picture from an app that publishes (DJI Fly, or any screen-sharing or streaming app): the handshake,
// the chunks, and the commands connect, createStream and publish. Video is handed on as H.264 units without being touched; sound is dropped.
// No dependencies. Checked against ffmpeg in test.mjs.
const HANDSHAKE = 1536, MAX_MESSAGE = 6_000_000, MAX_CHUNK = 1_000_000;

// ── AMF0, the way commands are written ──
export function readAmf(b) {
  const out = []; let p = 0, deep = 0;
  const str = (n) => { const s = b.toString("utf8", p, p + n); p += n; return s; };
  const object = () => {
    const o = {}; if (++deep > 8) throw new Error("too deep");
    while (p + 3 <= b.length) { const n = b.readUInt16BE(p); p += 2; if (n === 0 && b[p] === 9) { p++; break; } const k = str(n); const v = value(); if (k !== "__proto__") o[k] = v; }
    deep--; return o;
  };
  const value = () => {
    const t = b[p++];
    if (t === 0) { const v = b.readDoubleBE(p); p += 8; return v; }
    if (t === 1) return b[p++] !== 0;
    if (t === 2) { const n = b.readUInt16BE(p); p += 2; return str(n); }
    if (t === 3) return object();
    if (t === 8) { p += 4; return object(); }
    if (t === 5 || t === 6) return null;
    if (t === 10) { const n = b.readUInt32BE(p); p += 4; const a = []; if (++deep > 8 || n > 1000) throw new Error("too deep"); for (let i = 0; i < n; i++) a.push(value()); deep--; return a; }
    if (t === 11) { p += 10; return null; }
    if (t === 12) { const n = b.readUInt32BE(p); p += 4; return str(n); }
    throw new Error(`AMF type ${t}`);
  };
  while (p < b.length) out.push(value());
  return out;
}
export function writeAmf(...vals) {
  const parts = [], key = (s) => { const x = Buffer.from(s), n = Buffer.alloc(2); n.writeUInt16BE(x.length); return Buffer.concat([n, x]); };
  const put = (v) => {
    if (typeof v === "number") { const x = Buffer.alloc(9); x.writeDoubleBE(v, 1); parts.push(x); }
    else if (typeof v === "boolean") parts.push(Buffer.from([1, v ? 1 : 0]));
    else if (typeof v === "string") parts.push(Buffer.from([2]), key(v));
    else if (v === null || v === undefined) parts.push(Buffer.from([v === null ? 5 : 6]));
    else { parts.push(Buffer.from([3])); for (const [k, x] of Object.entries(v)) { parts.push(key(k)); put(x); } parts.push(Buffer.from([0, 0, 9])); }
  };
  vals.forEach(put);
  return Buffer.concat(parts);
}
function message(csid, type, stream, body, size) {
  const h = Buffer.alloc(12); h[0] = csid; h.writeUIntBE(body.length, 4, 3); h[7] = type; h.writeUInt32LE(stream, 8);
  const out = [h];
  for (let p = 0; p < body.length; p += size) { if (p) out.push(Buffer.from([0xc0 | csid])); out.push(body.subarray(p, p + size)); }
  return Buffer.concat(out);
}

// ── H.264 inside RTMP ──
export function readConfig(b) { // AVCDecoderConfigurationRecord → its parameter sets, and how long each unit's length is
  if (b.length < 7 || b[0] !== 1) throw new Error("not H.264");
  const sets = []; let p = 5, n = b[p++] & 31;
  const take = () => { const l = b.readUInt16BE(p); p += 2; if (p + l > b.length) throw new Error("cut short"); sets.push(Buffer.from(b.subarray(p, p + l))); p += l; };
  while (n--) take();
  n = b[p++]; while (n--) take();
  return { sets, size: (b[4] & 3) + 1 };
}
export function readUnits(b, size) {
  const out = []; let p = 0;
  while (p + size <= b.length) { const l = b.readUIntBE(p, size); p += size; if (!l) continue; if (p + l > b.length) break; out.push(b.subarray(p, p + l)); p += l; }
  return out;
}

// One connection. on.publish(key) → true to take it, or a few words to refuse it; on.config(sets) and on.frame({ units, key, ms }); on.end().
export function serve(socket, on, log = () => {}) {
  let buf = Buffer.alloc(0), stage = "c1", inSize = 128, outSize = 128, app = "", taken = false, asking = false, over = false, size = 4, got = 0, acked = 0, window = 0;
  const chunks = new Map();
  const send = (b) => { if (!socket.destroyed) socket.write(b); };
  const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
  const command = (stream, ...v) => send(message(3, 20, stream, writeAmf(...v), outSize));
  const status = (level, code, description) => command(1, "onStatus", 0, null, { level, code, description });
  const end = (why = "") => { if (over) return; over = true; clearTimeout(quiet); chunks.clear(); buf = Buffer.alloc(0); if (why) log(why); socket.end(); setTimeout(() => socket.destroy(), 1000).unref(); on.end(why); };
  let quiet = setTimeout(() => end("no handshake"), 10_000);
  const awake = () => { clearTimeout(quiet); quiet = setTimeout(() => end("went quiet"), taken ? 30_000 : 15_000); };

  const run = async (m) => {
    const [name, id, , ...rest] = m;
    if (name === "connect") {
      app = String(m[2]?.app ?? "");
      send(message(2, 5, 0, u32(2_500_000), outSize)); send(message(2, 6, 0, Buffer.concat([u32(2_500_000), Buffer.from([2])]), outSize));
      send(message(2, 1, 0, u32(4096), outSize)); outSize = 4096;
      command(0, "_result", id, { fmsVer: "FMS/3,0,1,123", capabilities: 31 }, { level: "status", code: "NetConnection.Connect.Success", description: "Connected.", objectEncoding: 0 });
    } else if (name === "createStream") command(0, "_result", id, null, 1);
    else if (name === "releaseStream" || name === "FCPublish") command(0, "_result", id, null, undefined);
    else if (name === "publish") {
      if (taken || asking) return;
      asking = true;
      // rtmp://address/live/KEY, or KEY alone where the app has one box; anything after a question mark isn't part of it.
      const key = (String(rest[0] ?? "") || app).split("?")[0].split("/").filter(Boolean).at(-1) ?? "";
      const ok = await on.publish(key).catch(() => "Try again in a moment.");
      if (over) return;
      if (ok !== true) { status("error", "NetStream.Publish.BadName", ok); return end(`refused: ${ok}`); }
      taken = true; asking = false; awake(); status("status", "NetStream.Publish.Start", "Your picture is arriving.");
    } else if (name === "deleteStream" || name === "FCUnpublish" || name === "closeStream") { if (taken) end("stopped by the app"); }
  };
  const video = (b, ms) => {
    if (!taken || b.length < 2) return;
    // H.265 comes with a different codec number, or the newer way of naming it. Not every viewer's phone plays it.
    if (b[0] & 0x80 || (b[0] & 15) !== 7) { status("error", "NetStream.Publish.Rejected", "Set the video to H.264."); return end("not H.264"); }
    if (b.length < 5) return;
    if (b[1] === 0) { const c = readConfig(b.subarray(5)); size = c.size; on.config(c.sets); }
    else if (b[1] === 1) { const units = readUnits(b.subarray(5), size); if (units.length) on.frame({ units, key: b[0] >> 4 === 1, ms: ms + b.readIntBE(2, 3) }); }
  };
  const take = (c) => {
    const b = c.body;
    if (c.type === 1) inSize = Math.max(1, Math.min(MAX_CHUNK, b.readUInt32BE(0) & 0x7fffffff));
    else if (c.type === 2) chunks.delete(b.readUInt32BE(0));
    else if (c.type === 4 && b.readUInt16BE(0) === 6) send(message(2, 4, 0, Buffer.concat([Buffer.from([0, 7]), b.subarray(2, 6)]), outSize));
    else if (c.type === 5) window = b.readUInt32BE(0);
    else if (c.type === 9) video(b, c.time);
    else if (c.type === 20 || c.type === 17) void run(readAmf(c.type === 17 ? b.subarray(1) : b)).catch((e) => end(e.message));
  };
  // Reads one chunk from the front of buf; false when there isn't a whole one yet.
  const chunk = () => {
    if (buf.length < 1) return false;
    const fmt = buf[0] >> 6; let id = buf[0] & 63, p = 1;
    if (id === 0) { if (buf.length < 2) return false; id = buf[1] + 64; p = 2; } else if (id === 1) { if (buf.length < 3) return false; id = buf.readUInt16LE(1) + 64; p = 3; }
    const head = [11, 7, 3, 0][fmt];
    if (buf.length < p + head) return false;
    const old = chunks.get(id);
    if (!old && fmt) throw new Error("a chunk with no start");
    if (!old && chunks.size > 64) throw new Error("too many streams");
    const c = old ?? { time: 0, delta: 0, len: 0, type: 0, ext: false, parts: [], got: 0 };
    let t = fmt < 3 ? buf.readUIntBE(p, 3) : 0, ext = fmt < 3 ? t === 0xffffff : c.ext;
    const len = fmt < 2 ? buf.readUIntBE(p + 3, 3) : c.len, type = fmt < 2 ? buf[p + 6] : c.type;
    if (len > MAX_MESSAGE) throw new Error("too large");
    p += head;
    if (ext) { if (buf.length < p + 4) return false; t = buf.readUInt32BE(p); p += 4; }
    const n = Math.min(inSize, len - c.got);
    if (buf.length < p + n) return false;
    if (!c.got) { if (fmt === 0) { c.time = t; c.delta = 0; } else { if (fmt < 3) c.delta = t; c.time = (c.time + c.delta) >>> 0; } c.len = len; c.type = type; c.ext = ext; }
    c.parts.push(Buffer.from(buf.subarray(p, p + n))); c.got += n; buf = buf.subarray(p + n); chunks.set(id, c);
    if (c.got >= c.len) { const m = { type: c.type, time: c.time, body: c.parts.length === 1 ? c.parts[0] : Buffer.concat(c.parts) }; c.parts = []; c.got = 0; take(m); }
    return true;
  };
  socket.setNoDelay(true);
  socket.on("data", (d) => {
    if (over) return;
    try {
      got += d.length; buf = buf.length ? Buffer.concat([buf, d]) : d; awake();
      if (stage === "c1") {
        if (buf[0] !== 3) return end("not RTMP");
        if (buf.length < 1 + HANDSHAKE) return;
        const s1 = Buffer.alloc(HANDSHAKE); s1.writeUInt32BE(Date.now() >>> 0 & 0x7fffffff, 0);
        send(Buffer.concat([Buffer.from([3]), s1, buf.subarray(1, 1 + HANDSHAKE)])); buf = buf.subarray(1 + HANDSHAKE); stage = "c2";
      }
      if (stage === "c2") { if (buf.length < HANDSHAKE) return; buf = buf.subarray(HANDSHAKE); stage = "on"; }
      while (!over && chunk());
      if (window && got - acked >= window / 2) { acked = got; send(message(2, 3, 0, u32(got), outSize)); }
    } catch (e) { end(e.message); }
  });
  socket.on("error", () => end("connection lost")); socket.on("close", () => end("connection closed"));
  return { end, refuse: (text) => { status("error", "NetStream.Publish.Rejected", text); end(text); } };
}
