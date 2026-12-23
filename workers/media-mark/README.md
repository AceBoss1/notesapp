# The media-mark worker

Every picture a member posts gets the NotesApp mark: a faint logo across the middle and "na @username" in a corner
(`lib/media-mark.ts`, `lib/media-watermark.tsx`). Until now the whole picture was decoded, marked and encoded again inside a Vercel
function, the heaviest work the site does. With this worker, the site still draws the two marks (small PNGs, so they look the same),
and Cloudflare Images lays them on and encodes the picture (docs/CLOUDFLARE_MOVE.md, stage 3).

- **What it does:** takes a picture, the two marks and where they go; sends back the marked picture with its width and height. It keeps
  nothing and reads no bucket. A phone photo comes back upright (Cloudflare applies its EXIF orientation), and the marks are placed for
  that. Location and camera details are dropped; a copyright tag is kept.
- **What stays on Vercel:** AVIF pictures (Cloudflare reads AVIF only on Enterprise), anything it can't read, and any picture when the
  worker is down or answers wrongly. Those are marked the old way, so an upload never fails because of this worker.
- **Who can use it:** only requests that carry `MEDIA_MARK_SECRET`. Without that secret set, it turns everything away.
- **Cost:** Cloudflare Images bills each marked picture as one transformation: 5,000 a month included, then US$0.50 per 1,000.
  The startup credits cover Images and Workers.

## Owner steps, in order

1. Make a long random secret (a password manager's generator, 40 characters or more). Keep it out of chat.
2. GitHub → the repository → Settings → Secrets and variables → Actions → **New repository secret**: `MEDIA_MARK_SECRET` = that secret.
3. GitHub → **Actions** → **Deploy media mark** → **Run workflow**. When it's green, Cloudflare → Workers & Pages →
   **notesapp-media-mark** shows its address, `https://notesapp-media-mark.<your-subdomain>.workers.dev`.
4. Vercel → the project → Settings → Environment Variables, **Production**: `MEDIA_MARK_URL` = that address, and
   `MEDIA_MARK_SECRET` = the same secret (mark it Sensitive). Redeploy.
5. Check: post a picture (a phone photo taken upright is the best test). It should show the mark in the same places as before, the
   right way up. Cloudflare → notesapp-media-mark → **Logs** shows each request; Vercel's logs say "marking on Cloudflare failed" if a
   picture went the old way.

**Undo:** remove `MEDIA_MARK_URL` in Vercel and redeploy. Pictures are marked in Vercel again; nothing already posted changes.
