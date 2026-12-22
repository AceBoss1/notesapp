#!/bin/bash
# Vercel's "Ignored Build Step" (vercel.json ignoreCommand; docs/CLOUDFLARE_MOVE.md, "Vercel's build bill"). Exit 0 = skip the build,
# exit 1 = build. Builds were most of the Vercel bill (owner, 22 Dec 2026: Build CPU $28.78 of $38.06 in December, 219 builds), so:
#   - Preview builds (every push to every branch) are skipped: CI already builds and smoke-tests each pull request on GitHub.
#   - With VERCEL_BUILDS_ON_GITHUB=1 in Vercel (Production), every git-triggered production build is skipped: GitHub Actions builds
#     main and sends Vercel the finished build (.github/workflows/deploy-vercel.yml, `vercel deploy --prebuilt`), which never runs
#     this step. Remove the setting to have Vercel build main again.
#   - A main commit that only changes notes, docs, tests, the Cloudflare workers or the CI files is skipped: the site is the same
#     (scripts/site-unchanged.sh, shared with the GitHub deploy).
# Anything else on main builds as before. If git can't tell (a shallow clone without the parent), it builds.
if [ "$VERCEL_ENV" != "production" ]; then
  echo "Skipped: preview build ($VERCEL_GIT_COMMIT_REF). CI builds every pull request; set VERCEL_BUILD_PREVIEWS=1 to build previews."
  [ "$VERCEL_BUILD_PREVIEWS" = "1" ] && exit 1
  exit 0
fi
if [ "$VERCEL_BUILDS_ON_GITHUB" = "1" ]; then
  echo "Skipped: GitHub Actions builds and deploys main (Deploy to Vercel, .github/workflows/deploy-vercel.yml) because VERCEL_BUILDS_ON_GITHUB=1. Remove that setting in Vercel to have Vercel build main again."
  exit 0
fi
if bash "$(dirname "$0")/site-unchanged.sh"; then
  echo "Skipped: this commit changes only notes, docs, tests, workers or CI, not the site."
  exit 0
fi
exit 1
