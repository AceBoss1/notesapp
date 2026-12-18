// Client-safe constants shared with lib/stream.ts (which is server-only).
export const STREAM_MAX_BYTES = 200 * 1024 * 1024;
// How long a resumable (tus) NotesCube upload link lasts: sent as `expiry` when it is made (lib/stream.ts createCubeUpload). Without it
// Stream's default is 30 minutes, too short for a big file on a phone (Adams, 18 Dec 2026: a 454 MB video stuck at 73%).
export const STREAM_TUS_LINK_HOURS = 6;
