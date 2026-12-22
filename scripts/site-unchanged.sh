#!/bin/bash
# Does a commit change the site? Exit 0 = no: the commits from BASE (the first argument, default HEAD^) to HEAD change only notes,
# docs, tests, the Cloudflare workers or the CI files. Any other exit = yes, or git can't tell (a shallow clone without BASE, an
# unknown BASE), so build. One list for both deploy paths, so they can't drift: Vercel's ignore step
# (scripts/vercel-ignore-build.sh) and GitHub's deploy (.github/workflows/deploy-vercel.yml).
base="${1:-HEAD^}"
git diff --quiet "$base" HEAD -- . \
  ':(exclude,glob)*.md' ':(exclude)docs' ':(exclude)tests' ':(exclude)workers' ':(exclude).github' 2>/dev/null
