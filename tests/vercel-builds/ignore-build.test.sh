#!/bin/bash
# Vercel's ignore step (scripts/vercel-ignore-build.sh) and the shared "does this change the site" test (scripts/site-unchanged.sh),
# run in a throwaway git repository. Exit codes: 0 = skip the build, anything else = build. Run: npm run test:vercel-builds
set -u
root="$(cd "$(dirname "$0")/../.." && pwd)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
fails=0
check() { # name, expected (skip|build), command...
  local name="$1" want="$2"; shift 2
  (cd "$tmp" && env -u VERCEL_ENV -u VERCEL_BUILD_PREVIEWS -u VERCEL_BUILDS_ON_GITHUB "$@" >/dev/null 2>&1)
  local rc=$? got=build; [ "$rc" -eq 0 ] && got=skip
  if [ "$got" = "$want" ]; then echo "ok   $name"; else echo "FAIL $name: wanted $want, got $got"; fails=$((fails + 1)); fi
}
commit() { mkdir -p "$(dirname "$tmp/$1")"; echo "$RANDOM" >> "$tmp/$1"; git -C "$tmp" add -A && git -C "$tmp" commit -qm "$1"; }

git -C "$tmp" init -q && git -C "$tmp" config user.email t@example.com && git -C "$tmp" config user.name test
mkdir -p "$tmp/scripts" && cp "$root/scripts/vercel-ignore-build.sh" "$root/scripts/site-unchanged.sh" "$tmp/scripts/"
commit app/page.tsx
ignore="bash scripts/vercel-ignore-build.sh"

check "first commit (no parent): builds" build env VERCEL_ENV=production $ignore
commit app/page.tsx
check "preview: skipped" skip env VERCEL_ENV=preview $ignore
check "preview with VERCEL_BUILD_PREVIEWS=1: builds" build env VERCEL_ENV=preview VERCEL_BUILD_PREVIEWS=1 $ignore
check "production, site change: builds" build env VERCEL_ENV=production $ignore
check "production, site change, VERCEL_BUILDS_ON_GITHUB=1: skipped" skip env VERCEL_ENV=production VERCEL_BUILDS_ON_GITHUB=1 $ignore
check "production, VERCEL_BUILDS_ON_GITHUB=0: builds" build env VERCEL_ENV=production VERCEL_BUILDS_ON_GITHUB=0 $ignore
check "preview, VERCEL_BUILDS_ON_GITHUB=1: skipped" skip env VERCEL_ENV=preview VERCEL_BUILDS_ON_GITHUB=1 $ignore
commit docs/NOTE.md && commit README.md && commit tests/a/x.test.ts && commit workers/cron/index.ts && commit .github/workflows/x.yml
check "production, docs/tests/workers/CI only: skipped" skip env VERCEL_ENV=production $ignore
check "site-unchanged: last commit only CI" skip bash scripts/site-unchanged.sh
check "site-unchanged: the docs-only run of commits" skip bash scripts/site-unchanged.sh HEAD~5
check "site-unchanged: a range with a site change" build bash scripts/site-unchanged.sh HEAD~6
check "site-unchanged: an unknown base builds" build bash scripts/site-unchanged.sh 0123456789abcdef0123456789abcdef01234567
commit lib/x.ts
check "site-unchanged: lib change" build bash scripts/site-unchanged.sh
check "production, lib change: builds" build env VERCEL_ENV=production $ignore

# The GitHub deploy uses the same test, so the two can't drift.
wf="$root/.github/workflows/deploy-vercel.yml"
if grep -q "bash scripts/site-unchanged.sh" "$wf" && grep -q -- "--prebuilt --prod" "$wf" && ! grep -qE "^\s*pull_request" "$wf" \
  && ! grep -q "upload-artifact" "$wf" && grep -q "environment: production" "$wf" && grep -q "Check every setting came back" "$wf" && grep -q "Firebase key for the build" "$wf" && grep -q "Firebase key not readable" "$wf"; then
  echo "ok   deploy-vercel.yml: shared test, prebuilt deploy, no pull_request trigger, no artifacts, production environment, empty-settings check"
else
  echo "FAIL deploy-vercel.yml: expected the shared test, --prebuilt --prod, no pull_request trigger and no artifact upload"; fails=$((fails + 1))
fi

[ "$fails" -eq 0 ] && echo "All passed." || { echo "$fails failed."; exit 1; }
