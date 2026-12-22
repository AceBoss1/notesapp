// Server side of Wallet passes (lib/wallet-pass.ts builds what goes in them; lib/wallet-sign.ts signs and packs). Each Wallet needs our
// own keys (lib/config.ts, group "Wallet passes"); without them its button stays hidden and its route answers 503.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { setting } from "./config";
import type { ContactCard } from "./contact-card";
import { APPLE_IMAGES, applePassJson, googleSaveClaims, googleWalletPayload, GOOGLE_SAVE_URL } from "./wallet-pass";
import { passManifest, pemSetting, signDetached, signJwtRS256, zipStore } from "./wallet-sign";

export type AppleWalletConfig = { passTypeId: string; teamId: string; certPem: string; keyPem: string; passphrase?: string; wwdrPem: string };
export type GoogleWalletConfig = { issuerId: string; clientEmail: string; privateKey: string };

export function appleWalletConfig(): AppleWalletConfig | null {
  const passTypeId = (setting("APPLE_WALLET_PASS_TYPE_ID") ?? "").trim(), teamId = (setting("APPLE_WALLET_TEAM_ID") ?? "").trim();
  const certPem = pemSetting(setting("APPLE_WALLET_CERT")), keyPem = pemSetting(setting("APPLE_WALLET_KEY")), wwdrPem = pemSetting(setting("APPLE_WALLET_WWDR_CERT"));
  if (!passTypeId || !teamId || !certPem || !keyPem || !wwdrPem) return null;
  return { passTypeId, teamId, certPem, keyPem, wwdrPem, passphrase: setting("APPLE_WALLET_KEY_PASSPHRASE") || undefined };
}

export function googleWalletConfig(): GoogleWalletConfig | null {
  const issuerId = (setting("GOOGLE_WALLET_ISSUER_ID") ?? "").trim();
  if (!issuerId) return null;
  try {
    const sa = JSON.parse(setting("GOOGLE_WALLET_SERVICE_ACCOUNT_KEY") ?? "") as { client_email?: string; private_key?: string };
    if (!sa.client_email || !sa.private_key) return null;
    return { issuerId, clientEmail: sa.client_email, privateKey: sa.private_key.replace(/\\n/g, "\n") };
  } catch { return null; }
}

export const walletAvailability = () => ({ apple: !!appleWalletConfig(), google: !!googleWalletConfig() });

// ---- pictures as square PNGs (Wallet reads PNG; uploads are WebP) ----
type Img = { width: number; height: number; data: Buffer; constructor: new (d: Uint8Array, w: number, h: number) => Img };
type Impl = { decodeBuffer: (b: Buffer) => Promise<Img>; resize: (o: { image: Img; width: number; height: number }) => Promise<Img>; encodePng: (i: Img) => Promise<Uint8Array> };
// Next's own image codecs, in this process (as lib/book-card.tsx does: its worker processes don't start inside a Vercel function).
const impl = () => (eval("require") as NodeRequire)("next/dist/server/lib/squoosh/impl") as Impl;

async function rawPicture(src: string): Promise<Buffer | null> {
  if (!src) return null;
  try {
    if (src.startsWith("/") && !src.startsWith("//")) {
      const rel = path.normalize(src.split("?")[0]).replace(/^(\.\.[/\\])+/, "");
      const file = path.join(process.cwd(), "public", rel);
      return await readFile(file.replace(/\.webp$/, ".png")).catch(() => readFile(file));
    }
    if (!src.startsWith("https://")) return null;
    const r = await fetch(src, { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return null;
    const b = Buffer.from(await r.arrayBuffer());
    return b.length > 5_000_000 ? null : b;
  } catch { return null; }
}

// The picture cut to a centred square and resized to size × size, as PNG; null when it can't be read.
export async function squarePng(src: string, size: number): Promise<Buffer | null> {
  const b = await rawPicture(src);
  if (!b) return null;
  try {
    const { decodeBuffer, resize, encodePng } = impl();
    let img = await decodeBuffer(b);
    const side = Math.min(img.width, img.height);
    if (img.width !== img.height) {
      const x0 = Math.floor((img.width - side) / 2), y0 = Math.floor((img.height - side) / 2), src4 = img.data, out = new Uint8Array(side * side * 4);
      for (let y = 0; y < side; y++) out.set(src4.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x0 + side) * 4), y * side * 4);
      img = new img.constructor(out, side, side);
    }
    if (side !== size) img = await resize({ image: img, width: size, height: size });
    return Buffer.from(await encodePng(img));
  } catch (e) {
    console.error("[wallet] picture not converted", e instanceof Error ? e.message : e);
    return null;
  }
}

const NOTESAPP_ICON = "/images/brand/notesapp-icon.png";

// The .pkpass for a card. `picture` is swappable for tests.
export async function buildPkpass(card: ContactCard, cfg: AppleWalletConfig, origin: string, picture = squarePng, now = new Date()): Promise<Buffer> {
  const pass = Buffer.from(JSON.stringify(applePassJson(card, { passTypeId: cfg.passTypeId, teamId: cfg.teamId, origin })), "utf8");
  const logoSrc = card.brand?.logo || NOTESAPP_ICON;
  const files: { name: string; data: Buffer }[] = [{ name: "pass.json", data: pass }];
  for (const im of APPLE_IMAGES) {
    const src = im.from === "photo" ? card.avatar : logoSrc;
    const data = (await picture(src, im.size)) ?? (im.from === "logo" && src !== NOTESAPP_ICON ? await picture(NOTESAPP_ICON, im.size) : null);
    if (data) files.push({ name: im.name, data });
  }
  if (!files.some((f) => f.name === "icon.png")) throw new Error("The pass icon couldn't be made.");
  const manifest = passManifest(files);
  const signature = signDetached(manifest, { certPem: cfg.certPem, chainPem: cfg.wwdrPem, key: cfg.keyPem, passphrase: cfg.passphrase, now });
  return zipStore([...files, { name: "manifest.json", data: manifest }, { name: "signature", data: signature }], now);
}

// The "Save to Google Wallet" link for a card.
export function googleSaveUrl(card: ContactCard, cfg: GoogleWalletConfig, origin: string, now = new Date()): string {
  const version = createHash("sha1").update(JSON.stringify([card.name, card.title, card.org, card.avatar, card.links, card.brand ?? null])).digest("hex").slice(0, 10);
  const payload = googleWalletPayload(card, { issuerId: cfg.issuerId, origin, version });
  const claims = googleSaveClaims(payload, { clientEmail: cfg.clientEmail, origins: [origin], iat: Math.floor(now.getTime() / 1000) });
  return `${GOOGLE_SAVE_URL}${signJwtRS256(claims, cfg.privateKey)}`;
}

// The card behind ?u=<username> (the same as the digital card's, a staff card included), or null.
export async function cardForUsername(db: import("firebase-admin/firestore").Firestore, raw: string, origin: string): Promise<ContactCard | null> {
  const username = String(raw || "").trim().toLowerCase().replace(/^@/, "");
  if (!/^[a-z0-9][a-z0-9._-]{1,40}$/.test(username)) return null;
  const uid = String((await db.doc(`usernames/${username}`).get()).data()?.uid ?? "");
  const { contactCardFor } = await import("./contact-card-server");
  return uid ? contactCardFor(db, uid, origin).catch(() => null) : null;
}
