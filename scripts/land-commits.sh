#!/bin/bash
# usage: land-commits.sh [--check] [--base <40-hex sha>] <owner/repo> <before> <after> <tmp dir>
# Prints the code a land fix added to a PR branch, from a fresh clone under <tmp dir>: every non-merge commit in
# <before>..<after> that is not on the default branch, and for each merge commit its own content (the combined diff).
# A clean merge of the default branch has an empty combined diff, so a hand-resolved conflict is printed and a clean merge is not.
# The combined diff omits a conflict resolved to exactly one side, which can drop the PR's change. For a file either parent
# changed whose merged blob equals one parent's, the diff against each other parent that differs from the merge and the base
# is printed too.
# --check prints no code: one line, `land-commits: code added by the land fix` or the no-code line.
# --base <sha>: the commits are those not reachable from this commit, in place of the default branch head of the clone, so a
# check and a later read use the same commits when the default branch moves between them.
# Exit code 0: code was printed. 4: no code (the no-code line is printed). 1: a read or a write failed, nothing can be trusted.
# A write of the output that fails ends with 1, so a cut output never looks like a complete one.
# LAND_COMMITS_REMOTE: a local path used in place of the GitHub URL, for tests.
usage="usage: land-commits.sh [--check] [--base <sha>] <owner/repo> <before> <after> <tmp dir>"
check=0; floor=""; based=0
while [ "${1:0:2}" = "--" ]; do
  case "$1" in
    --check) check=1; shift ;;
    --base) [ $# -ge 2 ] || { echo "$usage" >&2; exit 2; }; floor=$2; based=1; shift 2 ;;
    *) echo "$usage" >&2; exit 2 ;;
  esac
done
R=$1; before=$2; after=$3; tmp=$4
[ -n "$tmp" ] || { echo "$usage" >&2; exit 2; }
exec 3>&2
# Git warnings, also those of a successful clone, must not reach the output.
exec 2>/dev/null
fail() { echo "land-commits: $1" >&3; exit 1; }
blob() { git rev-parse -q --verify "$1:$2" 2>/dev/null || echo none; }
for sha in "$before" "$after"; do
  [[ "$sha" =~ ^[0-9a-f]{7,40}$ ]] || fail "not a commit sha: $sha"
done
# An empty --base is a base that is not a full sha, not a missing option, so it must not fall back to origin/HEAD.
[ "$based" = 0 ] || [[ "$floor" =~ ^[0-9a-f]{40}$ ]] || fail "the base is not a full sha: $floor"

mkdir -p "$tmp" && dir=$(mktemp -d "$tmp/land-commits.XXXXXX") || fail "cannot make a clone folder"
trap 'rm -rf "$dir"' EXIT
git clone --quiet "${LAND_COMMITS_REMOTE:-https://github.com/$R.git}" "$dir" || fail "cannot clone"
cd "$dir" || fail "cannot enter the clone"
git rev-parse --quiet --verify origin/HEAD >/dev/null || fail "the clone has no default branch"
git rev-parse --quiet --verify "$before^{commit}" >/dev/null || fail "cannot read $before"
git rev-parse --quiet --verify "$after^{commit}" >/dev/null || fail "cannot read $after"
if [ "$based" = 1 ]; then
  git rev-parse --quiet --verify "$floor^{commit}" >/dev/null || fail "cannot read the base $floor"
else
  floor=origin/HEAD
fi

out=""
add() { out+="$1"$'\n'; }
logged=$(git log --no-merges --reverse -p --format='commit %H%n%s' "$before..$after" --not "$floor") || fail "cannot list the commits"
[ -z "$logged" ] || add "$logged"
merges=$(git rev-list --merges --reverse "$before..$after" --not "$floor") || fail "cannot list the merges"
for m in $merges; do
  diff=$(git diff-tree --cc -p --no-commit-id "$m") || fail "cannot diff merge $m"
  if [ -n "$diff" ]; then add "$(printf 'merge %s\n%s' "$m" "$diff")"; fi
  line=$(git rev-list --parents -n 1 "$m") || fail "cannot read the parents of merge $m"
  parents=${line#* }
  base=$(git merge-base --octopus $parents) || fail "cannot find the merge base of merge $m"
  changed=""
  for p in $parents; do
    names=$(git diff --name-only "$base" "$p") || fail "cannot list the files of merge $m"
    changed+="$names"$'\n'
  done
  changed=$(printf '%s\n' "$changed" | sort -u)
  while IFS= read -r f; do
    [ -n "$f" ] || continue
    mine=$(blob "$m" "$f")
    was=$(blob "$base" "$f")
    for p in $parents; do
      [ "$(blob "$p" "$f")" = "$mine" ] || continue
      for q in $parents; do
        [ "$(blob "$q" "$f")" != "$was" ] || continue
        d=$(git diff "$q" "$m" -- "$f") || fail "cannot diff merge $m"
        if [ -n "$d" ]; then add "$(printf 'merge %s took one side of %s; diff against %s\n%s' "$m" "$f" "$q" "$d")"; fi
      done
      break
    done
  done <<< "$changed"
done
# The workflow reads the answer as a UTF-8 string. Text that is not valid UTF-8 is never converted by a tool that may drop
# bytes: each byte outside ASCII becomes `?` one for one, and a result of another length is refused.
if [ -n "$out" ]; then
  out=$(printf '%s' "$out")
  if ! printf '%s' "$out" | iconv -f utf-8 -t utf-8 >/dev/null 2>&1; then
    safe=$(printf '%s' "$out" | LC_ALL=C tr '\200-\377' '?') || fail "cannot replace the bytes outside ASCII"
    [ "$(printf '%s' "$safe" | wc -c)" -eq "$(printf '%s' "$out" | wc -c)" ] || fail "the byte replacement changed the length"
    out=$safe$'\n'"land-commits: the output was not valid UTF-8; each byte outside ASCII is shown as ?"
  fi
fi
if [ -z "$out" ]; then
  printf '%s\n' "land-commits: no code added by the land fix" || fail "cannot write the output"
  exit 4
fi
if [ "$check" = 1 ]; then
  printf '%s\n' "land-commits: code added by the land fix" || fail "cannot write the output"
else
  printf '%s\n' "$out" || fail "cannot write the output"
fi
exit 0
