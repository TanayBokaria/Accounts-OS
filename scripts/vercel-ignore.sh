#!/bin/bash
# Vercel "Ignored Build Step" (cost gate). Exit 0 = skip the build, exit 1 = build.
# Set up 12 Dec 2026 to cut Vercel build costs. Rules (see DEPLOY_RULES in CLAUDE.md):
#   Markers count only in the FIRST LINE of the commit message (so explaining them in the body is safe):
#   - "[skip deploy]" never builds (the change ships with the next deploy).
#   - "[force deploy]" always builds.
#   - Branch (preview) pushes build only with "[preview]" in the first line.
#   - Otherwise build only if something that ships changed since the last deployment:
#     *.md, docs/, tests/, test/ and any folders passed as arguments never count.
# Paths are relative to the Vercel project's folder (the command runs there).
msg="${VERCEL_GIT_COMMIT_MESSAGE%%$'\n'*}"
case "$msg" in *"[skip deploy]"*) echo "Skip: [skip deploy] in commit subject"; exit 0;; esac
case "$msg" in *"[force deploy]"*) echo "Build: [force deploy] in commit subject"; exit 1;; esac
if [ "$VERCEL_ENV" = "preview" ]; then
  case "$msg" in *"[preview]"*) ;; *) echo "Skip: branch push without [preview]"; exit 0;; esac
fi
S="$VERCEL_GIT_PREVIOUS_SHA"
if [ -z "$S" ]; then echo "Build: no earlier deployment to compare with"; exit 1; fi
if ! git cat-file -e "$S^{commit}" 2>/dev/null; then git fetch -q --depth=200 origin "$S" 2>/dev/null; fi
if ! git cat-file -e "$S^{commit}" 2>/dev/null; then
  # Last deployment is older than Vercel's shallow clone: compare from the oldest commit we have.
  S=$(git rev-list HEAD | tail -n 1)
  echo "Last deployed commit not in clone; comparing from $S"
fi
ex=()
for d in "$@"; do ex+=(":(exclude)$d"); done
if git diff --quiet "$S" HEAD -- . "${ex[@]}" ':(exclude)*.md' ':(exclude)docs' ':(exclude)tests' ':(exclude)test'; then
  echo "Skip: only docs, tests or notes changed since the last deployment"; exit 0
fi
echo "Build: shipped files changed:"; git diff --name-only "$S" HEAD -- . "${ex[@]}" ':(exclude)*.md' ':(exclude)docs' ':(exclude)tests' ':(exclude)test' | head -n 20
exit 1
