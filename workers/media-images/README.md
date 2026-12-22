# Media images worker

Smaller pictures from the media bucket (docs/CLOUDFLARE_MOVE.md, stage 1). It runs on the bucket's own address
(`media.notesapp.name.ng/*`, wrangler.toml) and, for pictures only (JPEG, PNG, WebP, AVIF), asks Cloudflare Images for a copy that is:

- WebP or AVIF when the browser takes them (the picture's own format otherwise),
- no wider than the page asked for with `?w=` (rounded up to one of `MEDIA_WIDTHS` in `lib/media-sizes.ts`; at most 1920),
- without the camera's hidden details (place, phone model).

Only when the address has `?w=`: a plain address (a share picture LinkedIn or WhatsApp reads, a download, an email) is the file
exactly as uploaded, so a JPEG stays a JPEG. Videos, sounds, GIFs, files, part-file (Range) requests and anything Cloudflare can't make smaller go straight to the bucket, exactly
as before. Pages add `?w=` through `sized()` (`lib/media-image.ts`); without this worker the bucket ignores it.

This folder is not part of the Next.js build (the app's `tsconfig.json` excludes `workers/`); wrangler bundles `src/index.ts` with
`lib/media-sizes.ts`. Checks: `npm run test:media-images` from the repository root (type-checks this folder too).

## Before the first deploy (owner, Cloudflare dashboard)

1. **Images → Transformations**: find the zone `notesapp.name.ng` and click **Enable**. The first 5,000 different picture copies a
   month are free, then $0.50 per 1,000 (Images is covered by the Cloudflare for Startups credits).
2. **My Profile → API Tokens**: the `CLOUDFLARE_API_TOKEN` used by GitHub Actions needs, besides Workers Scripts: Edit, the zone
   permission **Workers Routes: Edit** for `notesapp.name.ng`. Edit the token and add it if it isn't there.

## Deploying

GitHub → Actions → **Deploy media images** → Run workflow. It runs by hand only, so merging this code changes nothing on the live site
until someone runs it. By hand, from this folder: `npx wrangler@4.40.0 deploy`.

Check it worked: open any picture address from the site with `?w=256` on the end; the response header `cf-resized` shows Cloudflare
made it smaller. Logs: `npx wrangler@4.40.0 tail`.

## Undo

Cloudflare → Workers & Pages → **notesapp-media-images** → Settings → Domains & Routes → remove the route. Pictures come straight from
the bucket again; nothing else changes.
