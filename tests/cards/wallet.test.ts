// Wallet passes of a contact card (lib/wallet-pass.ts, lib/wallet-sign.ts, lib/wallet-pass-server.ts): pass.json and the Google Wallet
// payload, the zip and manifest, a CMS signature checked by openssl against a throwaway test certificate (not Apple's), and the JWT.
// Run: npm run test:cards → "WALLET OK". Signing with Apple's and Google's real keys can only be checked once they're set.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { ContactCard } from "../../lib/contact-card";
import { applePassJson, googleSaveClaims, googleWalletPayload, walletCardUrl, walletPhotoUrl, APPLE_IMAGES } from "../../lib/wallet-pass";
import { crc32, issuerAndSerial, passManifest, pemSetting, pemToDer, signDetached, signJwtRS256, zipStore } from "../../lib/wallet-sign";
import { appleWalletConfig, buildPkpass, googleSaveUrl, googleWalletConfig, walletAvailability } from "../../lib/wallet-pass-server";

const O = "https://www.naapp.tech";
const card: ContactCard = {
  uid: "uAda1", username: "ada", name: "Ada Okafor", avatar: "https://cdn.example/a.webp", isOrg: false, title: "Founder", org: "Okafor Labs",
  links: [{ key: "notesapp", label: "#NotesApp", href: `${O}/u/ada` }, { key: "linkedin", label: "LinkedIn", href: "https://www.linkedin.com/in/ada" }],
  profilePath: "/u/ada", cardPath: "/cc/ada",
};
const staff: ContactCard = { ...card, title: "Head of Riders", org: "Acme Logistics",
  brand: { orgUid: "acme", orgName: "Acme Logistics", orgUsername: "acme", logo: "https://cdn.example/acme.webp", accent: "navy", tagline: "Moving Lagos" } };

// ---- addresses ----
assert.equal(walletCardUrl(O, "ada"), "https://www.naapp.tech/cc/ada?s=wallet");
assert.equal(walletPhotoUrl(O, "ada", 180), "https://www.naapp.tech/api/cards/wallet/photo?u=ada&size=180");

// ---- Apple pass.json ----
const pj = applePassJson(card, { passTypeId: "pass.tech.naapp.card", teamId: "ABCDE12345", origin: O }) as Record<string, any>;
assert.equal(pj.formatVersion, 1); assert.equal(pj.passTypeIdentifier, "pass.tech.naapp.card"); assert.equal(pj.teamIdentifier, "ABCDE12345");
assert.equal(pj.serialNumber, "cc-uAda1"); assert.equal(pj.organizationName, "#NotesApp"); assert.equal(pj.logoText, "#NotesApp");
assert.equal(pj.backgroundColor, "rgb(122, 3, 40)", "#NotesApp crimson");
assert.deepEqual(pj.barcodes, [{ format: "PKBarcodeFormatQR", message: "https://www.naapp.tech/cc/ada?s=wallet", messageEncoding: "iso-8859-1", altText: "naapp.tech/cc/ada" }]);
assert.deepEqual(pj.generic.primaryFields, [{ key: "name", label: "Contact card", value: "Ada Okafor" }]);
assert.deepEqual(pj.generic.secondaryFields, [{ key: "title", label: "Role", value: "Founder" }]);
assert.deepEqual(pj.generic.auxiliaryFields, [{ key: "org", label: "Organisation", value: "Okafor Labs" }]);
assert.deepEqual(pj.generic.backFields.slice(0, 3).map((f: any) => f.value), ["https://www.naapp.tech/cc/ada", `${O}/u/ada`, "https://www.linkedin.com/in/ada"]);
assert.ok(JSON.stringify(pj).length < 4000);
const bare = applePassJson({ ...card, title: "", org: "" }, { passTypeId: "p", teamId: "t", origin: O }) as Record<string, any>;
assert.deepEqual(bare.generic.secondaryFields, []); assert.deepEqual(bare.generic.auxiliaryFields, []);
const sp = applePassJson(staff, { passTypeId: "p", teamId: "t", origin: O }) as Record<string, any>;
assert.equal(sp.organizationName, "Acme Logistics"); assert.equal(sp.logoText, "Acme Logistics");
assert.equal(sp.backgroundColor, "rgb(18, 36, 92)", "the organisation's navy");
assert.equal(sp.generic.primaryFields[0].label, "Moving Lagos"); assert.equal(sp.generic.secondaryFields[0].value, "Head of Riders");
assert.ok(APPLE_IMAGES.some((i) => i.name === "icon.png") && APPLE_IMAGES.some((i) => i.name === "thumbnail@2x.png" && i.from === "photo"));

// ---- Google payload ----
const gp = googleWalletPayload(card, { issuerId: "3388000000012345678", origin: O, version: "abc123" });
assert.deepEqual(gp.genericClasses, [{ id: "3388000000012345678.notesapp_contact_card" }]);
const go = gp.genericObjects[0];
assert.equal(go.id, "3388000000012345678.cc_uAda1_abc123"); assert.equal(go.classId, "3388000000012345678.notesapp_contact_card");
assert.equal(go.state, "ACTIVE"); assert.equal(go.header.defaultValue.value, "Ada Okafor"); assert.equal(go.cardTitle.defaultValue.value, "#NotesApp");
assert.equal(go.hexBackgroundColor, "#7A0328");
assert.deepEqual(go.barcode, { type: "QR_CODE", value: "https://www.naapp.tech/cc/ada?s=wallet", alternateText: "naapp.tech/cc/ada" });
assert.equal(go.logo.sourceUri.uri, "https://www.naapp.tech/api/cards/wallet/photo?u=ada&size=360", "the photo as PNG, never the WebP upload");
assert.deepEqual(go.textModulesData, [{ id: "role", header: "Role", body: "Founder" }, { id: "org", header: "Organisation", body: "Okafor Labs" }]);
assert.deepEqual(go.linksModuleData.uris.map((u) => u.uri), [`${O}/u/ada`, "https://www.linkedin.com/in/ada"]);
assert.match(go.id, /^[0-9]+\.[A-Za-z0-9_.-]+$/);
assert.equal(googleWalletPayload({ ...card, uid: "a/b c" }, { issuerId: "1", origin: O }).genericObjects[0].id, "1.cc_a_b_c");
assert.equal(googleWalletPayload({ ...card, avatar: "" }, { issuerId: "1", origin: O }).genericObjects[0].logo.sourceUri.uri, `${O}/images/brand/notesapp-icon.png`);
const gs = googleWalletPayload(staff, { issuerId: "1", origin: O }).genericObjects[0];
assert.equal(gs.cardTitle.defaultValue.value, "Acme Logistics"); assert.equal(gs.subheader.defaultValue.value, "Moving Lagos"); assert.equal(gs.hexBackgroundColor, "#12245C");
const claims = googleSaveClaims(gp, { clientEmail: "wallet@p.iam.gserviceaccount.com", origins: [O], iat: 1_766_300_000 });
assert.deepEqual({ ...claims, payload: undefined }, { iss: "wallet@p.iam.gserviceaccount.com", aud: "google", typ: "savetowallet", iat: 1_766_300_000, origins: [O], payload: undefined });

// ---- JWT ----
const rsa = generateKeyPairSync("rsa", { modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs8", format: "pem" } });
const jwt = signJwtRS256(claims, rsa.privateKey);
const [h, b, s] = jwt.split(".");
assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
assert.deepEqual(JSON.parse(Buffer.from(b, "base64url").toString()), claims);
assert.ok(verify("sha256", Buffer.from(`${h}.${b}`), createPublicKey(rsa.publicKey), Buffer.from(s, "base64url")), "the JWT verifies with the public key");
assert.ok(!/[+/=]/.test(jwt));

// ---- settings: hidden without them ----
assert.equal(appleWalletConfig(), null); assert.equal(googleWalletConfig(), null);
assert.deepEqual(walletAvailability(), { apple: false, google: false });
assert.equal(pemSetting(""), ""); assert.equal(pemSetting("not a key"), "");
assert.equal(pemSetting("-----BEGIN X-----\\nabc\\n-----END X-----"), "-----BEGIN X-----\nabc\n-----END X-----");
assert.equal(pemSetting(Buffer.from("-----BEGIN X-----\nabc\n-----END X-----").toString("base64")), "-----BEGIN X-----\nabc\n-----END X-----");

// ---- zip ----
assert.equal(crc32(Buffer.from("123456789")), 0xcbf43926);
const dir = mkdtempSync(path.join(tmpdir(), "wallet-"));
const files = [{ name: "pass.json", data: Buffer.from('{"a":1}') }, { name: "icon.png", data: Buffer.from([1, 2, 3, 4]) }];
const m = JSON.parse(passManifest(files).toString());
assert.deepEqual(m, { "pass.json": createHash("sha1").update('{"a":1}').digest("hex"), "icon.png": createHash("sha1").update(Buffer.from([1, 2, 3, 4])).digest("hex") });
writeFileSync(path.join(dir, "t.zip"), zipStore(files));
assert.match(execFileSync("unzip", ["-t", path.join(dir, "t.zip")]).toString(), /No errors detected/);
assert.equal(execFileSync("unzip", ["-p", path.join(dir, "t.zip"), "pass.json"]).toString(), '{"a":1}');

// ---- the CMS signature, against a throwaway CA and leaf made with openssl (standing in for Apple's WWDR and a Pass Type ID cert) ----
const sh = (args: string[]) => execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] }).toString();
sh(["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "ca.key", "-out", "ca.pem", "-days", "2", "-subj", "/CN=Test WWDR"]);
sh(["req", "-newkey", "rsa:2048", "-nodes", "-keyout", "pass.key", "-out", "pass.csr", "-subj", "/UID=pass.tech.naapp.card/CN=Pass Type ID: pass.tech.naapp.card/OU=ABCDE12345"]);
sh(["x509", "-req", "-in", "pass.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-set_serial", "0x0A1B2C3D4E5F", "-days", "2", "-out", "pass.pem"]);
const certPem = readFileSync(path.join(dir, "pass.pem"), "utf8"), keyPem = readFileSync(path.join(dir, "pass.key"), "utf8"), caPem = readFileSync(path.join(dir, "ca.pem"), "utf8");
assert.equal(pemToDer(certPem + caPem).length, 2);
assert.equal(issuerAndSerial(pemToDer(certPem)[0])[0], 0x30);
const manifest = passManifest(files);
writeFileSync(path.join(dir, "manifest.json"), manifest);
writeFileSync(path.join(dir, "signature"), signDetached(manifest, { certPem, chainPem: caPem, key: keyPem }));
const out = execFileSync("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", "signature", "-content", "manifest.json", "-CAfile", "ca.pem", "-purpose", "any", "-out", "/dev/null"], { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });
void out;
const certs = sh(["pkcs7", "-inform", "DER", "-in", "signature", "-print_certs", "-noout"]);
assert.match(certs, /Pass Type ID/); assert.match(certs, /Test WWDR/);
// A changed manifest fails.
writeFileSync(path.join(dir, "manifest2.json"), Buffer.concat([manifest, Buffer.from(" ")]));
assert.throws(() => execFileSync("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", "signature", "-content", "manifest2.json", "-CAfile", "ca.pem", "-purpose", "any", "-out", "/dev/null"], { cwd: dir, stdio: "pipe" }));
// An EC key signs too.
sh(["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-keyout", "ec.key", "-out", "ec.pem", "-days", "2", "-subj", "/CN=EC test"]);
writeFileSync(path.join(dir, "sig-ec"), signDetached(manifest, { certPem: readFileSync(path.join(dir, "ec.pem"), "utf8"), key: readFileSync(path.join(dir, "ec.key"), "utf8") }));
execFileSync("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", "sig-ec", "-content", "manifest.json", "-CAfile", "ec.pem", "-purpose", "any", "-out", "/dev/null"], { cwd: dir, stdio: "pipe" });

(async () => {
  // ---- a whole .pkpass with the test certificate: the files Wallet wants, a manifest that matches them, a signature that verifies ----
  const png = (tag: string) => Buffer.from(`\x89PNG-${tag}`);
  const seen: string[] = [];
  const pic = async (src: string, size: number) => { seen.push(`${src}@${size}`); return src ? png(`${src}@${size}`) : null; };
  const cfg = { passTypeId: "pass.tech.naapp.card", teamId: "ABCDE12345", certPem, keyPem, wwdrPem: caPem };
  writeFileSync(path.join(dir, "ada.pkpass"), await buildPkpass(staff, cfg, O, pic, new Date("2026-12-21T10:00:00Z")));
  const list = execFileSync("unzip", ["-Z1", path.join(dir, "ada.pkpass")]).toString().trim().split("\n");
  assert.deepEqual(list, ["pass.json", ...APPLE_IMAGES.map((i) => i.name), "manifest.json", "signature"]);
  assert.ok(seen.includes("https://cdn.example/acme.webp@29") && seen.includes("https://cdn.example/a.webp@180"), "the organisation's logo and the member's photo");
  execFileSync("unzip", ["-o", "-q", "ada.pkpass", "-d", "x"], { cwd: dir });
  const man = JSON.parse(readFileSync(path.join(dir, "x/manifest.json"), "utf8"));
  for (const f of list.filter((n) => n !== "manifest.json" && n !== "signature")) assert.equal(man[f], createHash("sha1").update(readFileSync(path.join(dir, "x", f))).digest("hex"), f);
  assert.equal(JSON.parse(readFileSync(path.join(dir, "x/pass.json"), "utf8")).organizationName, "Acme Logistics");
  execFileSync("openssl", ["cms", "-verify", "-binary", "-inform", "DER", "-in", "x/signature", "-content", "x/manifest.json", "-CAfile", "ca.pem", "-purpose", "any", "-out", "/dev/null"], { cwd: dir, stdio: "pipe" });
  // No photo: no thumbnail, still a pass; the #NotesApp icon when a card has no organisation logo.
  seen.length = 0;
  const noPhoto = await buildPkpass({ ...card, avatar: "" }, cfg, O, pic);
  writeFileSync(path.join(dir, "np.pkpass"), noPhoto);
  assert.ok(!execFileSync("unzip", ["-Z1", path.join(dir, "np.pkpass")]).toString().includes("thumbnail"));
  assert.ok(seen.includes("/images/brand/notesapp-icon.png@29"));

  // ---- Google: the save link carries a JWT signed with the service account ----
  const url = googleSaveUrl(card, { issuerId: "3388000000012345678", clientEmail: "w@p.iam.gserviceaccount.com", privateKey: rsa.privateKey }, O, new Date("2026-12-21T10:00:00Z"));
  assert.match(url, /^https:\/\/pay\.google\.com\/gp\/v\/save\/[\w-]+\.[\w-]+\.[\w-]+$/);
  const body = JSON.parse(Buffer.from(url.split("/").pop()!.split(".")[1], "base64url").toString());
  assert.equal(body.iat, Math.floor(new Date("2026-12-21T10:00:00Z").getTime() / 1000));
  assert.match(body.payload.genericObjects[0].id, /^3388000000012345678\.cc_uAda1_[0-9a-f]{10}$/);
  const again = googleSaveUrl({ ...card, title: "CEO" }, { issuerId: "1", clientEmail: "w@x", privateKey: rsa.privateKey }, O);
  assert.notEqual(JSON.parse(Buffer.from(again.split("/").pop()!.split(".")[1], "base64url").toString()).payload.genericObjects[0].id.split("_").pop(), body.payload.genericObjects[0].id.split("_").pop(), "a new role makes a new object");
  console.log("WALLET OK");
})().catch((e) => { console.error(e); process.exit(1); });
