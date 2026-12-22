// The signing and packing behind Wallet passes (lib/wallet-server.ts), with Node's own crypto and no extra packages:
// - an Apple .pkpass is a zip of pass.json, its images, manifest.json (each file's SHA-1) and signature (a detached PKCS #7 / CMS
//   signature of manifest.json, made with the Pass Type ID certificate and carrying Apple's WWDR intermediate certificate);
// - a "Save to Google Wallet" link is a JWT signed RS256 with a service account's key.
// Server only. tests/cards/wallet.test.ts checks the zip with unzip and the signature with openssl against a test certificate.
import { createHash, createPrivateKey, sign as cryptoSign, type KeyObject } from "node:crypto";

// ---- zip (stored, no compression: the images are PNGs already, and Wallet reads stored entries) ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export function zipStore(files: { name: string; data: Buffer }[], when = new Date("2026-01-01T00:00:00Z")): Buffer {
  const time = ((when.getUTCHours() << 11) | (when.getUTCMinutes() << 5) | (when.getUTCSeconds() >> 1)) & 0xffff;
  const date = (((when.getUTCFullYear() - 1980) << 9) | ((when.getUTCMonth() + 1) << 5) | when.getUTCDate()) & 0xffff;
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, "utf8"), crc = crc32(f.data), size = f.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(0, 8);
    local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12); local.writeUInt32LE(crc, 14); local.writeUInt32LE(size, 18);
    local.writeUInt32LE(size, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10); central.writeUInt16LE(time, 12); central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(size, 20); central.writeUInt32LE(size, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, f.data);
    centrals.push(central, name);
    offset += 30 + name.length + size;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

// manifest.json: every file's SHA-1, as Wallet checks them.
export function passManifest(files: { name: string; data: Buffer }[]): Buffer {
  const m: Record<string, string> = {};
  for (const f of files) m[f.name] = createHash("sha1").update(f.data).digest("hex");
  return Buffer.from(JSON.stringify(m), "utf8");
}

// ---- DER, just enough for a CMS SignedData ----
const len = (n: number) => {
  if (n < 0x80) return Buffer.from([n]);
  const b: number[] = [];
  for (let v = n; v > 0; v = Math.floor(v / 256)) b.unshift(v & 0xff);
  return Buffer.from([0x80 | b.length, ...b]);
};
const tlv = (tag: number, body: Buffer) => Buffer.concat([Buffer.from([tag]), len(body.length), body]);
const seq = (...p: Buffer[]) => tlv(0x30, Buffer.concat(p));
// A SET OF in DER keeps its members sorted by their encodings (signed attributes are signed in that order).
const setOf = (...p: Buffer[]) => tlv(0x31, Buffer.concat([...p].sort(Buffer.compare)));
const ctx = (n: number, body: Buffer) => tlv(0xa0 + n, body);
const nul = Buffer.from([0x05, 0x00]);
const octets = (b: Buffer) => tlv(0x04, b);
const int = (n: number) => tlv(0x02, Buffer.from([n]));
function oid(s: string): Buffer {
  const p = s.split(".").map(Number);
  const out = [40 * p[0] + p[1]];
  for (const v of p.slice(2)) {
    const b = [v & 0x7f];
    for (let x = Math.floor(v / 128); x > 0; x = Math.floor(x / 128)) b.unshift((x & 0x7f) | 0x80);
    out.push(...b);
  }
  return tlv(0x06, Buffer.from(out));
}
function utcTime(d: Date): Buffer {
  const p = (n: number) => String(n).padStart(2, "0");
  return tlv(0x17, Buffer.from(`${p(d.getUTCFullYear() % 100)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`));
}
// One element at `at`: its tag, where its content starts and where it ends.
function read(b: Buffer, at: number): { tag: number; start: number; end: number } {
  const tag = b[at];
  let l = b[at + 1], start = at + 2;
  if (l & 0x80) { const n = l & 0x7f; l = 0; for (let i = 0; i < n; i++) l = l * 256 + b[at + 2 + i]; start += n; }
  return { tag, start, end: start + l };
}

// The issuer Name and serial number INTEGER of a certificate, as they are (for the signer's IssuerAndSerialNumber).
export function issuerAndSerial(certDer: Buffer): Buffer {
  const cert = read(certDer, 0), tbs = read(certDer, cert.start);
  let at = tbs.start;
  let el = read(certDer, at);
  if (el.tag === 0xa0) { at = el.end; el = read(certDer, at); } // [0] version
  const serial = certDer.subarray(at, el.end);
  at = el.end; el = read(certDer, at); // signature algorithm
  at = el.end; el = read(certDer, at); // issuer
  return seq(certDer.subarray(at, el.end), serial);
}

export const pemToDer = (pem: string): Buffer[] =>
  Array.from(pem.matchAll(/-----BEGIN CERTIFICATE-----([\s\S]+?)-----END CERTIFICATE-----/g)).map((m) => Buffer.from(m[1].replace(/\s+/g, ""), "base64"));

const OID = {
  data: "1.2.840.113549.1.7.1", signedData: "1.2.840.113549.1.7.2", sha256: "2.16.840.1.101.3.4.2.1",
  rsa: "1.2.840.113549.1.1.1", ecdsaSha256: "1.2.840.10045.4.3.2",
  contentType: "1.2.840.113549.1.9.3", messageDigest: "1.2.840.113549.1.9.4", signingTime: "1.2.840.113549.1.9.5",
};

// A detached CMS signature (DER) of `content`: SHA-256, signed attributes (content type, signing time, message digest), the signer's
// certificate and any intermediates (Apple's WWDR) included. RSA or EC keys.
export function signDetached(content: Buffer, o: { certPem: string; chainPem?: string; key: KeyObject | string; passphrase?: string; now?: Date }): Buffer {
  const key = typeof o.key === "string" ? createPrivateKey({ key: o.key, passphrase: o.passphrase }) : o.key;
  const [signer] = pemToDer(o.certPem);
  if (!signer) throw new Error("No certificate in the Pass Type ID certificate setting.");
  const chain = pemToDer(o.chainPem ?? "");
  const digestAlg = seq(oid(OID.sha256), nul);
  const attrs = [
    seq(oid(OID.contentType), setOf(oid(OID.data))),
    seq(oid(OID.signingTime), setOf(utcTime(o.now ?? new Date()))),
    seq(oid(OID.messageDigest), setOf(octets(createHash("sha256").update(content).digest()))),
  ];
  const signedAttrs = setOf(...attrs);
  const ec = key.asymmetricKeyType === "ec";
  const signature = cryptoSign("sha256", signedAttrs, key);
  const signerInfo = seq(
    int(1), issuerAndSerial(signer), digestAlg,
    Buffer.concat([Buffer.from([0xa0]), signedAttrs.subarray(1)]), // the same SET, as [0] IMPLICIT
    ec ? seq(oid(OID.ecdsaSha256)) : seq(oid(OID.rsa), nul),
    octets(signature),
  );
  const signedData = seq(
    int(1), setOf(digestAlg), seq(oid(OID.data)),
    ctx(0, Buffer.concat([signer, ...chain])),
    setOf(signerInfo),
  );
  return seq(oid(OID.signedData), ctx(0, signedData));
}

// ---- JWT (RS256) ----
const b64url = (b: Buffer | string) => Buffer.from(b).toString("base64").replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
export function signJwtRS256(claims: Record<string, unknown>, privateKeyPem: string, kid?: string): string {
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT", ...(kid ? { kid } : {}) }));
  const body = b64url(JSON.stringify(claims));
  const sig = cryptoSign("sha256", Buffer.from(`${head}.${body}`), createPrivateKey(privateKeyPem));
  return `${head}.${body}.${b64url(sig)}`;
}

// A PEM or key from a setting: as written (with "\n" written as two characters turned back into line breaks), or base64 of the PEM.
export function pemSetting(v: string | undefined): string {
  const s = (v ?? "").trim();
  if (!s) return "";
  if (s.includes("-----BEGIN")) return s.replace(/\\n/g, "\n");
  try { const d = Buffer.from(s, "base64").toString("utf8"); return d.includes("-----BEGIN") ? d : ""; } catch { return ""; }
}
