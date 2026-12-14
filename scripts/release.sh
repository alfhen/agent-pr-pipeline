#!/bin/bash
# usage: release.sh [--dry-run] [--hand-merged <n>[,<n>...]] <owner/repo> <version>
# Makes a release through the REST releases API, only when every check passes: autoRelease is true in
# .github/pipeline.json on the default branch, a workflow has a release or tag trigger, the default
# branch is green, a tag exists, every commit since the last tag came from a merged PR with a trusted
# merge-cleared comment for that PR's head (see trusted-comment.jq), and each manifest at the checked sha
# has the release version. In the plugin's own repo, .claude-plugin/files.txt must match the tree (manifest.sh). The main session runs this after the last wave landed. It never publishes a package.
# --dry-run prints each check and the release it would make, and calls no write endpoint.
# --hand-merged accepts a PR in the range that has no merge-cleared comment, only when the maintainer named its number and
# GET /repos/<repo>/pulls/<n> shows it merged by the GET /user login as a User. It never overrides a record (two, or one for another head).
dry=0; hand=()
usage() { echo "usage: release.sh [--dry-run] [--hand-merged <n>[,<n>...]] <owner/repo> <version>"; exit 2; }
while [ $# -gt 0 ]; do
  case "$1" in
    --dry-run) dry=1; shift ;;
    --hand-merged)
      [ $# -ge 2 ] && [[ "$2" =~ ^[0-9]{1,9}(,[0-9]{1,9})*$ ]] || usage
      IFS=, read -r -a nums <<<"$2"
      for x in "${nums[@]}"; do hand+=("$((10#$x))"); done
      shift 2 ;;
    *) break ;;
  esac
done
R=$1; version=${2#v}
[[ $# -eq 2 && "$R" == */* && "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+([-.][0-9A-Za-z.]+)?$ ]] || usage
here=$(dirname "$0")
PREFIX='<!-- pipeline:merge-cleared'
cleared="^$PREFIX (auto|person) ([0-9a-f]{40}) -->\$"
missing=()
norec=(); seen=" "
ok() { echo "ok: $*"; }
miss() { echo "MISSING: $*"; missing+=("$*"); }
stop() { echo "release.sh: cannot go on: $*"; exit 1; }
errf=$(mktemp) || { echo "release.sh: cannot go on: cannot make a temporary file"; exit 1; }
trap 'rm -f "$errf"' EXIT
# gh writes hints on stderr when it succeeds, so stderr is read only to explain a failure.
why() { local t="$1 $(cat "$errf")"; t=${t# }; echo "${t% }"; }
is404() { [[ "$1 $(cat "$errf")" == *"HTTP 404"* ]]; }

branch=$(gh api "repos/$R" --jq .default_branch 2>"$errf") || stop "cannot read the default branch ($(why "$branch"))"
sha=$(gh api "repos/$R/commits/$branch" --jq .sha 2>"$errf") || stop "cannot read the head of $branch ($(why "$sha"))"
user=$(gh api user --jq .login 2>"$errf") || stop "cannot read GET /user ($(why "$user"))"

settings=$(gh api -H "Accept: application/vnd.github.raw+json" "repos/$R/contents/.github/pipeline.json?ref=refs/heads/$branch" 2>"$errf")
if [ $? -ne 0 ]; then
  is404 "$settings" && settings='{}' || stop "cannot read .github/pipeline.json ($(why "$settings"))"
fi
if [ "$(jq -r '.autoRelease == true' <<<"$settings" 2>/dev/null)" = true ]; then ok "autoRelease is true on $branch"
else miss "autoRelease is not true in .github/pipeline.json on $branch"; fi

trigger=""
wf=$(gh api "repos/$R/contents/.github/workflows?ref=refs/heads/$branch" 2>"$errf")
if [ $? -ne 0 ]; then
  is404 "$wf" || stop "cannot list the workflows ($(why "$wf"))"
else
  for path in $(jq -r '.[] | select(.name | test("\\.ya?ml$")) | .path' <<<"$wf"); do
    text=$(gh api -H "Accept: application/vnd.github.raw+json" "repos/$R/contents/$path?ref=refs/heads/$branch" 2>"$errf") || stop "cannot read $path ($(why "$text"))"
    # Only a release key directly under on, or a tags key directly under push, counts: a workflow_dispatch input may share the name.
    # On the on: line a comment starts at a # outside quotes after a space or tab, and a release word counts only at the top of the flow
    # value (bare, in a list, or a key of the outer mapping), not inside a nested mapping such as a workflow_dispatch input.
    # A comment is cut before the quote check only when no quote comes before its #, so a quote inside the comment does not count.
    # A flow value with a quote character is not parsed: any release word in it counts, quoted or not. A missed first-level release key
    # is worse than a false one, and quotes in plain scalars (don't) make a scan unsafe.
    if awk '
      function flow_release(line,    i, c, tok, b, k, n, end) {
        n = length(line); tok = ""; b = 0; k = 0
        for (i = 1; i <= n + 1; i++) {
          c = i <= n ? substr(line, i, 1) : " "
          end = (c == "#" && (i == 1 || substr(line, i - 1, 1) ~ /[ \t]/))
          if (end || c ~ /[][{},: \t]/) {
            if (tok == "release" && ((b == 0 && k <= 1) || (b == 1 && k == 0))) return 1
            if (end) return 0
            tok = ""
            if (c == "{") b++; else if (c == "[") k++; else if (c == "}") b--; else if (c == "]") k--
          } else tok = tok c
        }
        return 0 }
      /^(on|"on"|true):/ { f = 1; base = -1; top = ""; rest = $0; sub(/^[^:]*:[ \t]*/, "", rest)
        for (i = 1; i <= length(rest); i++) { c = substr(rest, i, 1)
          if (c == "\"" || c == sprintf("%c", 39)) break
          if (c == "#" && (i == 1 || substr(rest, i - 1, 1) ~ /[ \t]/)) { rest = substr(rest, 1, i - 1); break } }
        if (index(rest, "\"") || index(rest, sprintf("%c", 39))) { bare = rest; gsub(/["\047]/, " ", bare); if (bare ~ /(^|[[{, \t])release($|[]},: \t])/) hit = 1 }
        else if (flow_release(rest)) hit = 1
        next }
      /^[^ \t#]/ { f = 0 }
      f && /^[ \t]*(#|$)/ { next }
      f { match($0, /^[ \t]*/); ind = RLENGTH; key = $0; sub(/^[ \t]*/, "", key); sub(/[ \t]*:.*/, "", key)
        if (key ~ /^"[^"]*"$/ || key ~ /^\047[^\047]*\047$/) key = substr(key, 2, length(key) - 2)
        if (base < 0) base = ind
        if (ind == base) { top = key; second = -1; if (key == "release") hit = 1 }
        else if (ind > base && top == "push") { if (second < 0) second = ind; if (ind == second && key == "tags") hit = 1 } }
      END { exit !hit }' <<<"$text"; then trigger=$path; break; fi
  done
fi
if [ -n "$trigger" ]; then ok "$trigger runs on a release or a tag"; else miss "no workflow has a release or tag trigger"; fi

pages=$(gh api --paginate "repos/$R/commits/$sha/check-runs?per_page=100" 2>"$errf") || stop "cannot read the check runs of ${sha:0:7} ($(why "$pages"))"
runs=$(jq -s -c '[.[].check_runs[]]' <<<"$pages") || stop "unexpected check runs answer"
spages=$(gh api --paginate "repos/$R/commits/$sha/status?per_page=100" 2>"$errf") || stop "cannot read the commit statuses of ${sha:0:7} ($(why "$spages"))"
sts=$(jq -s -c '[.[].statuses[]]' <<<"$spages") || stop "unexpected commit status answer"
ci=$(jq -n -c --slurpfile r <(printf '%s' "$runs") --slurpfile s <(printf '%s' "$sts") '{runs: $r[0], statuses: $s[0]}' | jq -c -f "$here/ci-state.jq") \
  && [ -n "$ci" ] || stop "cannot judge the check runs"
red=$(jq -r 'if .noRuns then "no check runs" else (.failed + .pending) | join(", ") end' <<<"$ci") || stop "cannot judge the check runs"
if [ -z "$red" ]; then ok "$branch is green at ${sha:0:7}"; else miss "$branch is not green at ${sha:0:7}: $red"; fi

tags=$(gh api "repos/$R/tags?per_page=100" 2>"$errf") || stop "cannot list the tags ($(why "$tags"))"
last=$(jq -r '[.[].name | select(test("^v?[0-9]+(\\.[0-9]+)*$"))] | .[]' <<<"$tags" | sort -V | tail -1)
if [ "$(jq -r --arg t "v$version" --arg u "$version" '[.[] | select(.name == $t or .name == $u)] | length' <<<"$tags")" != 0 ]; then
  miss "the tag for $version exists already"
fi
if [ -z "$last" ]; then
  miss "no tag yet: the first release needs the maintainer"
else
  lastsha=$(jq -r --arg t "$last" '.[] | select(.name == $t) | .commit.sha' <<<"$tags")
  cpages=$(gh api --paginate "repos/$R/compare/$lastsha...$sha?per_page=100" 2>"$errf") || stop "cannot compare $last with ${sha:0:7} ($(why "$cpages"))"
  commits=$(jq -s -r '[.[].commits[].sha] | .[]' <<<"$cpages") || stop "unexpected compare answer"
  total=$(jq -s -r '.[0].total_commits // 0' <<<"$cpages")
  n=$(grep -c . <<<"$commits")
  if [ "$total" = 0 ]; then miss "nothing to release: no commit since $last"
  elif [ "$n" != "$total" ]; then miss "the commit list since $last is cut ($n of $total)"
  else
    bad=(); handok=0
    for c in $commits; do
      cp=$(gh api "repos/$R/commits/$c/pulls" 2>"$errf") || stop "cannot read the pull requests of ${c:0:7} ($(why "$cp"))"
      read -r num head <<<"$(jq -r --arg c "$c" '[.[] | select(.merged_at != null and .merge_commit_sha == $c)] | if length == 1 then "\(.[0].number) \(.[0].head.sha)" else "" end' <<<"$cp")"
      [ -n "$num" ] || { bad+=("${c:0:7} has no merged PR"); continue; }
      seen+="$num "
      cm=$(gh api --paginate --slurp "repos/$R/issues/$num/comments" 2>"$errf") || stop "cannot read the comments of #$num ($(why "$cm"))"
      body=$(jq -c 'add // []' <<<"$cm" | jq -r --arg prefix "$PREFIX" --arg user "$user" -f "$here/trusted-comment.jq" 2>/dev/null) \
        || { bad+=("#$num has two merge-cleared comments"); continue; }
      if ! [[ "$body" =~ $cleared ]]; then
        # A record that exists but cannot be read is not a missing record, so --hand-merged must not cover it.
        [ "$body" = null ] || { bad+=("#$num has a merge-cleared comment by $user that the script cannot read"); continue; }
        named=0; for x in ${hand[@]+"${hand[@]}"}; do [ "$x" = "$num" ] && named=1; done
        if [ "$named" = 1 ]; then
          pj=$(gh api "repos/$R/pulls/$num" 2>"$errf") || stop "cannot read PR #$num ($(why "$pj"))"
          if [ "$(jq -r --arg u "$user" '.merged_at != null and .merged_by.login == $u and .merged_by.type == "User"' <<<"$pj" 2>/dev/null)" = true ]; then
            ok "#$num merged by hand, named by the maintainer"; handok=$((handok+1)); continue
          fi
          who=$(jq -r '"\(.merged_by.login // "nobody") (\(.merged_by.type // "none"))"' <<<"$pj" 2>/dev/null)
          bad+=("#$num has no merge-cleared comment by $user, and it was named, but GitHub shows it merged by ${who:-an unknown account}, not by $user as a User"); continue
        fi
        norec+=("#$num"); bad+=("#$num has no merge-cleared comment by $user"); continue
      fi
      [ "${BASH_REMATCH[2]}" = "$head" ] || bad+=("#$num: the merge-cleared comment is for ${BASH_REMATCH[2]:0:7}, the merged head is ${head:0:7}")
    done
    for x in ${hand[@]+"${hand[@]}"}; do [[ "$seen" == *" $x "* ]] || bad+=("#$x is not a PR in the range, so --hand-merged does not apply"); done
    if [ ${#bad[@]} -eq 0 ]; then
      if [ "$handok" -eq 0 ]; then ok "all $n commits since $last came from PRs with a merge-cleared record"
      else ok "all $n commits since $last came from PRs with a merge-cleared record or named as merged by hand ($handok by hand)"; fi
    else for b in "${bad[@]}"; do miss "since $last: $b"; done; fi
  fi
fi

found=0
for file in .claude-plugin/plugin.json package.json composer.json; do
  m=$(gh api -H "Accept: application/vnd.github.raw+json" "repos/$R/contents/$file?ref=$sha" 2>"$errf")
  if [ $? -ne 0 ]; then is404 "$m" && continue; stop "cannot read $file ($(why "$m"))"; fi
  found=$((found + 1))
  v=$(jq -r '.version // ""' <<<"$m" 2>/dev/null)
  if [ "${v#v}" = "$version" ]; then ok "$file has version $version"; else miss "$file has version '$v', not $version"; fi
done
[ "$found" -gt 0 ] || miss "no manifest with a version at ${sha:0:7}"

pluginRepo=$(bash "$here/plugin-repo.sh" 2>&1) || stop "cannot read the plugin repo ($pluginRepo)"
if [ "$(tr '[:upper:]' '[:lower:]' <<<"$R")" = "$pluginRepo" ]; then
  ftxt=$(gh api -H "Accept: application/vnd.github.raw+json" "repos/$R/contents/.claude-plugin/files.txt?ref=$sha" 2>"$errf")
  if [ $? -ne 0 ]; then
    is404 "$ftxt" && stop ".claude-plugin/files.txt is missing at ${sha:0:7}" || stop "cannot read .claude-plugin/files.txt ($(why "$ftxt"))"
  fi
  tree=$(gh api "repos/$R/git/trees/$sha?recursive=1" 2>"$errf") || stop "cannot read the tree of ${sha:0:7} ($(why "$tree"))"
  [ "$(jq -r '.truncated // false' <<<"$tree" 2>/dev/null)" = false ] || stop "the tree of ${sha:0:7} is cut, so the manifest cannot be checked"
  diffs=$(jq -r '.tree[] | select(.type == "blob") | "\(.sha) \(.path)"' <<<"$tree" | bash "$here/manifest.sh" --compare <(printf '%s\n' "$ftxt")) \
    || stop ".claude-plugin/files.txt does not match the tree of ${sha:0:7}: $(tr '\n' ';' <<<"$diffs")"
  ok "files.txt matches the tree at ${sha:0:7}"
  rel=$(gh api -H "Accept: application/vnd.github.raw+json" "repos/$R/contents/.claude-plugin/releases.txt?ref=$sha" 2>"$errf")
  if [ $? -ne 0 ]; then
    is404 "$rel" && rel="" || stop "cannot read .claude-plugin/releases.txt ($(why "$rel"))"
  fi
  if [ "$(head -n 1 <<<"$rel")" = "v$version" ]; then ok "releases.txt lists v$version first"
  else miss ".claude-plugin/releases.txt does not start with v$version at ${sha:0:7}"; fi
fi

if [ ${#norec[@]} -gt 0 ]; then echo "release.sh: no merge-cleared record for ${norec[*]}: the maintainer must name each PR merged by hand with --hand-merged"; fi
if [ ${#missing[@]} -gt 0 ]; then echo "release.sh: NOT released: ${#missing[@]} check(s) missing"; exit 1; fi
echo "release: v$version on $R, target ${sha}"
[ "$dry" = 1 ] && { echo "dry run: no release made"; exit 0; }
now=$(gh api "repos/$R/commits/$branch" --jq .sha 2>"$errf") || stop "cannot read the head of $branch again ($(why "$now"))"
[ "$now" = "$sha" ] || { echo "release.sh: NOT released: $branch moved from ${sha:0:7} to ${now:0:7} after the checks"; exit 1; }
gh api -X POST "repos/$R/releases" -f tag_name="v$version" -f target_commitish="$sha" -f name="v$version" -F generate_release_notes=true >/dev/null \
  || { echo "release.sh: the releases call failed"; exit 1; }
echo "released v$version at ${sha:0:7}; the repo's CI publishes"
