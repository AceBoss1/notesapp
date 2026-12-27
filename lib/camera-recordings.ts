// Every camera's own recording in Media Studio Pro (Phase 2, docs/MEDIA_STUDIO_PRO.md). Owner, 27 Dec 2026: recordings made "both"
// ways, "creators with not enough space can opt to use our server"; "limit files and allow people to download files before 30 days, no
// extension for now"; "download only for now".
//
// Each camera's phone records its own picture and sound, full quality and without graphics, so an editor can cut the angles together later.
//   "server": our server. The file goes up in pieces while it records, straight to the private bucket, so nothing fills the phone. The
//     producers download it from Recordings for 30 days, then it's deleted for good. It counts toward the show's allowance (the host's
//     plan: Admin → Limits → "Every camera's files, a show").
//   "phone": this phone. Saved on the camera's own phone when it stops; nothing is uploaded and nothing counts toward the allowance.
// Pure rules here; the server side is lib/camera-recordings-server.ts.

export type CamRecWhere = "server" | "phone";
export type CamRecSetting = { on: boolean; where: CamRecWhere; at: string; by: string };
export type CamRecStatus = "recording" | "ready" | "failed";
export type CamRecDoc = {
  roomId: string; hostUid: string; uid: string; name: string; label: string; title: string;
  key: string; uploadId: string; type: string;
  startedAt: string; endedAt?: string; seconds?: number;
  size: number; parts: number; status: CamRecStatus; keepUntil?: string;
};
// What producers see of one file (no storage keys).
export type CamRecView = Pick<CamRecDoc, "uid" | "name" | "label" | "type" | "startedAt" | "endedAt" | "seconds" | "size" | "status" | "keepUntil"> & { id: string };

export const CAMREC_KEEP_DAYS = 30;
export const CAMREC_PART_BYTES = 8 * 1024 * 1024; // a piece goes up once this much is recorded (R2 wants 5 MiB or more, but the last)
export const CAMREC_PART_MAX_BYTES = 64 * 1024 * 1024;
export const CAMREC_PARTS_MAX = 10_000;
export const CAMREC_STALE_MS = 12 * 3600_000; // a recording that never finished is closed after this

export const keepUntilOf = (endedAt: string) => new Date(Date.parse(endedAt) + CAMREC_KEEP_DAYS * 86400_000).toISOString();
export const daysLeft = (keepUntil: string | undefined, now = Date.now()) => (keepUntil ? Math.max(0, Math.ceil((Date.parse(keepUntil) - now) / 86400_000)) : CAMREC_KEEP_DAYS);
export const allowanceBytes = (gb: number) => Math.max(0, gb) * 1_000_000_000;
// May another piece of `bytes` go up, with `used` already kept for this show?
export const fitsAllowance = (used: number, bytes: number, gb: number) => used + bytes <= allowanceBytes(gb);

export function cleanCamRecSetting(v: unknown, by: string, at: string): CamRecSetting | null {
  const o = (v ?? {}) as { on?: unknown; where?: unknown };
  if (typeof o.on !== "boolean") return null;
  return { on: o.on, where: o.where === "phone" ? "phone" : "server", at, by };
}
// The recording's file type, from what the phone's recorder makes (webm on Android and computers, mp4 on iPhones).
export const camRecType = (v: unknown) => (/^video\/mp4/i.test(String(v ?? "")) ? "video/mp4" : "video/webm");
export const camRecExt = (type: string) => (type === "video/mp4" ? "mp4" : "webm");
// The download's file name: "Camera 2 · The couple.webm" → "Camera-2-The-couple.webm".
export function camRecFileName(label: string, name: string, type: string) {
  const base = (label || name || "camera").normalize("NFKD").replace(/[^\w\s-]/g, " ").trim().replace(/\s+/g, "-").slice(0, 60) || "camera";
  return `${base}.${camRecExt(type)}`;
}
export const gb = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
export const toView = (id: string, d: CamRecDoc): CamRecView => ({ id, uid: d.uid, name: d.name, label: d.label, type: d.type, startedAt: d.startedAt, endedAt: d.endedAt, seconds: d.seconds, size: d.size, status: d.status, keepUntil: d.keepUntil });
