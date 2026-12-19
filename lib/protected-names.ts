// Names of well-known companies and public bodies that scammers pose as (owner, 19 Dec 2026: an account opened as "DHL" that had
// nothing to do with DHL). A member's display name or username can't contain one, unless the account is an organisation whose
// registration we confirmed (users.org.rcStatus "verified") or an admin set it. Pure and client-safe: the sign-up form and the
// profile editor use it for a clear message; firestore.rules enforce the same list (PROTECTED_NAMES_RE there; tests/protected-names
// checks the two lists match) and app/api/account/username uses it for username changes.
//
// Whole words only, so a person's own name isn't caught by a brand inside it: "Uba", "Kuda", "Sterling" and "Fidelity" are people's
// names too, which is why those brands are listed with "bank". Words are compared in lower case, with anything that isn't a letter
// or a digit treated as a space ("D.H.L" is not caught; "DHL-Express" and "dhl_delivery" are).

export const PROTECTED_NAMES: readonly string[] = [
  // couriers and logistics
  "dhl", "fedex", "ups", "tnt express", "gig logistics", "gigl", "kwik delivery", "aramex", "nipost",
  // payments, wallets and money transfer
  "paystack", "flutterwave", "opay", "palmpay", "moniepoint", "kudabank", "kuda bank", "paga", "remita", "interswitch",
  "mastercard", "paypal", "western union", "moneygram", "binance", "payoneer", "chipper cash", "lemfi",
  // banks
  "gtbank", "gtco", "guaranty trust", "access bank", "zenith bank", "first bank", "firstbank", "uba bank",
  "united bank for africa", "union bank", "fidelity bank", "sterling bank", "wema bank", "ecobank", "stanbic", "stanbic ibtc",
  "fcmb", "polaris bank", "keystone bank", "providus", "providus bank", "jaiz bank", "heritage bank", "unity bank",
  // public bodies
  "cbn", "central bank of nigeria", "efcc", "firs", "frsc", "nimc", "inec", "nnpc", "ndlea", "customs service",
  // telecoms
  "mtn", "airtel", "globacom", "glo mobile", "9mobile",
  // big platforms
  "google", "microsoft", "facebook", "instagram", "whatsapp", "tiktok", "youtube", "netflix", "jumia", "konga",
  // posing as our own team
  "notesapp support", "notesapp team", "notesapp admin", "notesapp help", "naapp support", "naapp team", "naapp admin",
];

const words = (s: string) => ` ${String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()} `;

// The first protected name found in `text`, or null.
export function protectedNameIn(text: string): string | null {
  const w = words(text);
  for (const n of PROTECTED_NAMES) if (w.includes(` ${n} `)) return n;
  return null;
}

export const protectedNameMessage = (hit: string) =>
  `Names can't include "${hit}": it belongs to a company or public body, and people use it to pose as them. If you represent it, sign up with your own name, then apply for an organisation account: once we confirm it, you can use its name.`;

// The same test as a regular expression for firestore.rules (RE2, matched against the whole string, in lower case).
export function protectedNamesRegex(): string {
  const alt = PROTECTED_NAMES.map((n) => n.split(" ").join("[^a-z0-9]+")).join("|");
  return `(.*[^a-z0-9])?(${alt})([^a-z0-9].*)?`;
}
