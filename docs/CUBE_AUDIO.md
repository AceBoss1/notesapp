# NotesCube audio

Owner, 3 Dec 2026: "the NotesCube content and LIVE can also be audio with cover image, must not all be video, both notescube and notesdrama should have saved that favorites and stores in my saved on both the app and notesapp".

## Audio uploads

An audio upload is a `cubeVideos` doc with `kind: "audio"`. It lives in the same feeds, search, channels, comments, likes, gifts, history and analytics as a video. Only the file and the player differ.

- **Formats:** MP3, M4A/AAC, WAV, OGG/Opus and FLAC (`CUBE_AUDIO_TYPES` in `lib/cube/types.ts`). Up to 4 hours and 1 GB.
- **Cover:** required. JPEG, PNG or WebP, up to 5 MB. It is the doc's `thumbnail`, shown on every card and while the audio plays.
- **No Cloudflare Stream.** Both files go straight to our R2 bucket with presigned PUTs, the way Sounds songs do (`cubeDeps().files` in `lib/cube/api.ts`).

### Steps (`lib/cube/studio-server.ts`)

1. `POST /api/cube/studio/upload { kind: "audio", title, durationSec, size, contentType, coverType, coverSize }` → `startAudioUpload`.
   - Same checks as a video upload (who may upload, the pending-uploads limit).
   - Keys: `cube/audio/<uid>/<id>.<ext>` and `cube/covers/<uid>/<id>.<ext>`.
   - Answers `{ videoId, uploadUrl, coverUrl }`. The doc starts `uploading`, private.
2. The browser PUTs the audio (with a progress bar) and the cover (`putFile` in `lib/cube/client.ts`).
3. `POST /api/cube/studio/videos/<id>/finish` → `finishAudioUpload`.
   - Both files must be there at the sizes promised, and the audio must start like audio (`sniffAudio` in `lib/cube/rules.ts`).
   - Passes: `ready`, with `audioUrl`. Fails: `failed`, and both files are removed.
4. Publish as usual. The content check reads the title, description, tags and the cover picture.
5. Delete removes both files. An upload not finished within a day is marked failed and its files are removed.

### Playing

- `playbackOf` (`lib/cube/format.ts`) gives audio `playback: { audio, poster }` instead of Stream's iframe.
- `components/cube/CubePlayer.tsx` plays it in the page's own `<audio>` over the cover. Views and progress are reported the same way as a video.
- Cards show an **Audio** badge (`components/cube/ui.tsx`, the studio list, Saved).

## Audio lives

A Notes Live can already be voice only: the camera is optional, and the poster is the cover. `LiveCard.audio` (`lib/profile-lives-server.ts`) is true when no camera is up on the stage (`room.videoOn` is empty). The NotesCube **Live now** row and Explore show an **Audio** badge on those. Their replays are saved as private NotesCube audio, not video (see `docs/CUBE_LIVE.md`, "Replays become NotesCube videos").

## Saved

NotesCube's **Watch later** (`cubeWatchLater/{uid}/items`) shows in **Saved** on the main site and the app (`components/saved/SavedCube.tsx` in `components/SavedItemsClient.tsx`). It reads `GET /api/cube/me/library?list=watch-later`, and Remove calls `POST /api/cube/videos/<id>/watch-later { saved: false }`.

## Tests

- `npm run test:cube`: `sniffAudio`, `audioProblem`, `coverProblem` and `playbackOf`.
- `npm run test:cube-server`: start, finish (missing files, a picture renamed .mp3), publish, the watch page's playback, a cover that can't be cleared, a day-old upload, and delete.
