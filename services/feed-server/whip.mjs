// Hands one H.264 picture on to NotesApp over WebRTC, without re-encoding it (WHIP, RFC 9725). The address answers with where to send it;
// NotesApp checks the key and puts the picture backstage. H.264 goes into RTP as RFC 6184 says: whole units, or cut into FU-A pieces.
import { MediaStreamTrack, RTCPeerConnection, RTCRtpCodecParameters, RtpHeader, RtpPacket } from "werift";

const PIECE = 1150; // bytes of picture in one packet: under every network's limit
// One picture's units → what each RTP packet carries. The parameter sets go before every key picture, so someone joining can start there.
export function packets(units, sets, key) {
  const kind = (u) => u[0] & 31, out = [];
  const list = units.filter((u) => kind(u) !== 9 && kind(u) !== 12); // 9: a divider, 12: padding
  const all = key && sets.length && !list.some((u) => kind(u) === 7) ? [...sets, ...list] : list;
  for (const u of all) {
    if (u.length <= PIECE) { out.push(u); continue; }
    const top = (u[0] & 0xe0) | 28, type = u[0] & 31;
    for (let p = 1; p < u.length; p += PIECE) out.push(Buffer.concat([Buffer.from([top, (p === 1 ? 0x80 : 0) | (p + PIECE >= u.length ? 0x40 : 0) | type]), u.subarray(p, p + PIECE)]));
  }
  return out;
}

export async function openWhip({ url, key, fetcher = fetch, onLost, ice = {} }) {
  const track = new MediaStreamTrack({ kind: "video" });
  const pc = new RTCPeerConnection({ iceServers: [], bundlePolicy: "max-bundle", ...ice, codecs: { audio: [], video: [new RTCRtpCodecParameters({ mimeType: "video/H264", clockRate: 90000, payloadType: 98, rtcpFeedback: [{ type: "nack" }, { type: "nack", parameter: "pli" }, { type: "goog-remb" }], parameters: "level-asymmetry-allowed=1;packetization-mode=1;profile-level-id=42e01f" })] } });
  pc.addTransceiver(track, { direction: "sendonly" });
  let over = false, ready = false, seq = Math.floor(Math.random() * 30000), started = false;
  const base = Math.floor(Math.random() * 0x7fffffff), ssrc = Math.floor(Math.random() * 0x7fffffff) + 1;
  const close = async (tell = true) => {
    if (over) return; over = true;
    await pc.close().catch(() => {});
    if (tell) await fetcher(url, { method: "DELETE", headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(8000) }).catch(() => {});
  };
  pc.connectionStateChange.subscribe((s) => { if (s === "connected") ready = true; if ((s === "failed" || s === "disconnected") && !over) { ready = false; void close(false); onLost(); } });
  try {
    await pc.setLocalDescription(await pc.createOffer());
    if (pc.iceGatheringState !== "complete") await Promise.race([new Promise((ok) => pc.iceGatheringStateChange.subscribe((s) => s === "complete" && ok())), new Promise((ok) => setTimeout(ok, 3000))]);
    const r = await fetcher(url, { method: "POST", headers: { "Content-Type": "application/sdp", Authorization: `Bearer ${key}` }, body: pc.localDescription.sdp, signal: AbortSignal.timeout(12_000) });
    const text = await r.text();
    if (r.status !== 201) { const e = new Error(r.headers.get("content-type")?.startsWith("text/plain") ? text.slice(0, 160) : "NotesApp didn't take it. Try again in a moment."); e.status = r.status; throw e; }
    await pc.setRemoteDescription({ type: "answer", sdp: text });
  } catch (e) { await close(false); throw e; }
  return {
    close, get ready() { return ready; },
    // Nothing goes out before the connection is up, and the first thing out is a key picture.
    send({ units, key: isKey, ms }, sets) {
      if (!ready || over || (!started && !isKey)) return 0;
      started = true;
      const list = packets(units, sets, isKey), at = (base + Math.round(ms * 90)) >>> 0; let bytes = 0;
      list.forEach((payload, i) => { seq = (seq + 1) & 0xffff; bytes += payload.length; track.writeRtp(new RtpPacket(new RtpHeader({ payloadType: 98, sequenceNumber: seq, timestamp: at, ssrc, marker: i === list.length - 1 }), payload)); });
      return bytes;
    },
  };
}
