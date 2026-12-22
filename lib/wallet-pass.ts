// Wallet passes of a contact card (owner, 21 Dec 2026: "Add to Apple Wallet" and "Add to Google Wallet"): a generic pass with the photo,
// the name, the role, the organisation and a QR code to the digital card, /cc/<username>?s=wallet (so a scan from a Wallet pass can be
// told apart). A staff card (lib/card-brand.ts) carries its organisation's name, logo and accent. Pure: these build what is signed;
// lib/wallet-server.ts signs and serves them. tests/cards/wallet.test.ts.
import { CC_PATH, roleLine, shortAddress, type ContactCard } from "./contact-card";
import { accentOf, rgb } from "./card-brand";

export const WALLET_SOURCE = "wallet";
export const walletCardUrl = (origin: string, username: string) => `${origin}${CC_PATH}/${username}?s=${WALLET_SOURCE}`;
// The pictures a pass uses, as PNG (uploads are WebP, which neither Wallet reads): /api/cards/wallet/photo (app/api/cards/wallet/photo).
export const walletPhotoUrl = (origin: string, username: string, size = 360) => `${origin}/api/cards/wallet/photo?u=${encodeURIComponent(username)}&size=${size}`;

const colours = (card: ContactCard) => accentOf(card.brand?.accent);

// ---- Apple Wallet: pass.json of a generic pass ----
export type ApplePassOptions = { passTypeId: string; teamId: string; origin: string };
export function applePassJson(card: ContactCard, o: ApplePassOptions): Record<string, unknown> {
  const a = colours(card), url = walletCardUrl(o.origin, card.username);
  const org = card.brand?.orgName || "#NotesApp";
  const field = (key: string, label: string, value: string) => ({ key, label, value });
  return {
    formatVersion: 1,
    passTypeIdentifier: o.passTypeId,
    teamIdentifier: o.teamId,
    serialNumber: `cc-${card.uid}`,
    organizationName: org,
    description: `${card.name}: contact card`,
    logoText: card.brand ? card.brand.orgName : "#NotesApp",
    backgroundColor: rgb(a.mid),
    foregroundColor: "rgb(255, 255, 255)",
    labelColor: rgb(a.light),
    barcodes: [{ format: "PKBarcodeFormatQR", message: url, messageEncoding: "iso-8859-1", altText: shortAddress(url.split("?")[0]) }],
    generic: {
      primaryFields: [field("name", card.brand?.tagline || "Contact card", card.name)],
      secondaryFields: card.title ? [field("title", "Role", card.title)] : [],
      auxiliaryFields: card.org ? [field("org", "Organisation", card.org)] : [],
      backFields: [
        field("card", "Digital card", url.split("?")[0]),
        ...card.links.map((l) => field(`link-${l.key}`, l.label, l.href)),
        ...(roleLine(card) ? [field("role", "Role", roleLine(card))] : []),
        field("about", "About this card", card.brand ? `${card.brand.orgName} staff card on #NotesApp.` : "Contact card on #NotesApp."),
      ],
    },
  };
}

// The pictures in a .pkpass and the size of each (points × scale), from lib/wallet-server.ts.
// thumbnail: the member's photo; icon (shown in notifications and Mail) and logo: the organisation's logo on a staff card, else #NotesApp.
export const APPLE_IMAGES: { name: string; from: "photo" | "logo"; size: number }[] = [
  { name: "icon.png", from: "logo", size: 29 }, { name: "icon@2x.png", from: "logo", size: 58 }, { name: "icon@3x.png", from: "logo", size: 87 },
  { name: "logo.png", from: "logo", size: 50 }, { name: "logo@2x.png", from: "logo", size: 100 },
  { name: "thumbnail.png", from: "photo", size: 90 }, { name: "thumbnail@2x.png", from: "photo", size: 180 },
];

// ---- Google Wallet: a generic class and object in a "Save to Google Wallet" JWT ----
export type GoogleWalletOptions = { issuerId: string; origin: string; version?: string };
export const GOOGLE_CLASS_SUFFIX = "notesapp_contact_card";
// Ids are "<issuer>.<suffix>" with letters, digits, ".", "_" and "-". A saved object isn't changed by saving it again, so the object's
// id carries a short hash of what's on it: a new role or link makes a new pass when it's saved again.
const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 60);

export function googleWalletPayload(card: ContactCard, o: GoogleWalletOptions) {
  const a = colours(card), url = walletCardUrl(o.origin, card.username);
  const lang = "en";
  const text = (value: string) => ({ defaultValue: { language: lang, value } });
  const classId = `${o.issuerId}.${GOOGLE_CLASS_SUFFIX}`;
  const logo = card.avatar ? walletPhotoUrl(o.origin, card.username)
    : card.brand?.logo.startsWith("/") ? `${o.origin}${card.brand.logo}` // #NotesApp's own mark (staff cards), already a PNG on the site
    : card.brand?.logo ? walletPhotoUrl(o.origin, card.brand.orgUsername) : `${o.origin}/images/brand/notesapp-icon.png`;
  const object = {
    id: `${o.issuerId}.cc_${safe(card.uid)}${o.version ? `_${safe(o.version)}` : ""}`,
    classId,
    state: "ACTIVE",
    cardTitle: text(card.brand?.orgName || "#NotesApp"),
    subheader: text(card.brand?.tagline || "Contact card"),
    header: text(card.name),
    logo: { sourceUri: { uri: logo }, contentDescription: text(card.name) },
    hexBackgroundColor: a.mid,
    barcode: { type: "QR_CODE", value: url, alternateText: shortAddress(url.split("?")[0]) },
    textModulesData: [
      ...(card.title ? [{ id: "role", header: "Role", body: card.title }] : []),
      ...(card.org ? [{ id: "org", header: "Organisation", body: card.org }] : []),
    ],
    linksModuleData: { uris: card.links.map((l) => ({ id: `link_${l.key}`, uri: l.href, description: l.label })) },
  };
  return { genericClasses: [{ id: classId }], genericObjects: [object] };
}

export function googleSaveClaims(payload: ReturnType<typeof googleWalletPayload>, o: { clientEmail: string; origins: string[]; iat: number }) {
  return { iss: o.clientEmail, aud: "google", typ: "savetowallet", iat: o.iat, origins: o.origins, payload };
}
export const GOOGLE_SAVE_URL = "https://pay.google.com/gp/v/save/";
