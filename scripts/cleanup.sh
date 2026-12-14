#!/bin/bash
# usage: cleanup.sh init <tmp>
#        cleanup.sh clones <tmp> <id>|--all [<keep-id>...]
#        cleanup.sh worktrees <owner/repo> <path>...
#        cleanup.sh sweep <owner/repo> <folder> [--dry-run]
# A keep id protects the open-<id> folder: a blocked opener result names files in it as recovery commands.
# Deletes the pipeline's own clones and finished worktrees. Prints one line per item, REMOVED or KEPT, and exits 0
# when it only kept things, so a cleanup never fails a PR. Exit 2 is a usage error.
# A worktree is removed without --force, and its branch is deleted with -D only after its head commit is on GitHub:
# PRs land by squash merge, so git branch -d never succeeds for a writer's branch.
# sweep cleans the wf_ and agent- worktrees and the local branches of the repo that <folder> belongs to (any folder of it, a session
# worktree included).
# A newline in a path prints as a space (say). It prints REMOVED, KEPT <why>, ARCHIVED <patch> or REMOTE, reads GitHub only through
# gh-read.sh, makes no write call, and deletes no remote branch. --dry-run changes nothing and prints the same lines, except that a dirty worktree prints
# ARCHIVED <path> (dry run: not written), a prediction: the real run may print KEPT after its snapshot, read-back and rechecks.
# --force is used only in the archive path of sweep: a dirty worktree whose head is done is removed after a patch of its changes is
# written and read back, and after a fresh snapshot equals the first one. A small window remains after that snapshot: it spans the checks
# that follow (the temporary folder, the 7-day recheck, nested repos, ignored files, submodule state, worktree refs and HEAD) up to the removal, and an edit
# in it is lost. It is accepted: the worktree had no change for 7 days.
# A clean or dirty worktree is kept with "converted files" when a file may hold other bytes on disk than Git stores: a file with a filter or
# working-tree-encoding attribute (a repo with LFS content keeps its worktrees), or a candidate whose ids differ. A candidate is a regular file
# with a conversion attribute, or any regular file under core.autocrlf. Three ids must be the same: hash-object with and without filters, and the blob id.
# sweep also cleans the temp folders that init listed in <home>/tmp-folders.txt. A listed temp folder is removed only when it has the marker,
# refused says no, nothing in it changed for 7 days and it holds only git checkouts and loose files (the logs and scripts the agents write there). A plain sub-folder or a link keeps it. A write between the 7-day
# check and the removal can be lost. It is accepted for the same reason: the folder had no change for 7 days.
MARK=.pipeline-tmp

usage() { echo "usage: cleanup.sh init <tmp> | clones <tmp> <id>|--all [<keep-id>...] | worktrees <owner/repo> <path>... | sweep <owner/repo> <folder> [--dry-run]" >&2; exit 2; }
# canon fails for a path that ends in a newline: command substitution strips a trailing one, so the caller would get a sibling folder.
canon() {
  local p
  p=$(cd "$1" 2>/dev/null && pwd -P && printf x) || return 1
  p=${p%x}; p=${p%$'\n'}
  case "$p" in *$'\n') return 1 ;; esac
  printf '%s\n' "$p"
}
# The one per-machine home of the pipeline: the same expression as routine/install.sh.
pipeline_home() { echo "${AGENT_PR_PIPELINE_HOME:-$HOME/.agent-pr-pipeline}"; }
say() { echo "${1//$'\n'/ }"; }

# Prints why a folder may not hold clones and returns 0 when it is refused. init and clones both ask, so a stale marker in a refused folder deletes nothing.
refused() {
  local tmp=$1 home shared
  home=$(canon "$HOME")
  if [ -z "$tmp" ] || [ "$tmp" = / ] || [ "$tmp" = "$home" ]; then echo "not a temp folder"; return 0; fi
  if [ "$(git -C "$tmp" rev-parse --show-toplevel 2>/dev/null)" = "$tmp" ]; then echo "top of a git repo"; return 0; fi
  for shared in /tmp /private/tmp "${TMPDIR:-}"; do
    [ -n "$shared" ] && [ "$tmp" = "$(canon "$shared")" ] && { echo "shared temp folder"; return 0; }
  done
  return 1
}

# The safety checks of one worktree folder, for worktrees and sweep. $1 is the folder, $2 the text for a worktree that holds the folder the
# script runs in, $3 an optional second folder that counts as the current one. Sets WT_PATH and WT_COMMON, or WT_WHY and returns 1.
wt_check() {
  local p=$1 inside=$2 extra=${3:-}
  WT_PATH=$(canon "$p")
  [ -n "$WT_PATH" ] || { WT_WHY="not a folder"; return 1; }
  case "$WT_PATH" in */.claude/worktrees/?*) ;; *) WT_WHY="not under a .claude/worktrees folder"; return 1 ;; esac
  [ "$(git -C "$WT_PATH" rev-parse --show-toplevel 2>/dev/null)" = "$WT_PATH" ] || { WT_WHY="not the top of a worktree"; return 1; }
  WT_COMMON=$(git -C "$WT_PATH" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || { WT_WHY="cannot find the repo"; return 1; }
  [ "$(git -C "$WT_PATH" rev-parse --absolute-git-dir)" != "$WT_COMMON" ] || { WT_WHY="the main checkout"; return 1; }
  case "$(pwd -P)/" in "$WT_PATH"/*) WT_WHY=$inside; return 1 ;; esac
  if [ -n "$extra" ]; then case "$extra/" in "$WT_PATH"/*) WT_WHY=$inside; return 1 ;; esac; fi
  return 0
}

# The list of marked temp folders. init adds to it, sweep reads it and rewrites it.
tmp_list() { echo "$(pipeline_home)/tmp-folders.txt"; }

# ---- sweep ----
. "$(dirname "$0")/gh-read.sh"

# ghr runs gh_read and keeps its stdout in GH_OUT and its error text in GH_ERR.
ghr() {
  local ef rc
  ef=$(mktemp) || { GH_OUT=; GH_ERR="cannot make a temporary file"; return 1; }
  GH_OUT=$(gh_read "$@" 2>"$ef"); rc=$?
  GH_ERR=$(cat "$ef"); rm -f "$ef"
  return "$rc"
}
# Only a commit that GitHub says it does not know is "not on GitHub": HTTP 404, or HTTP 422 with the text GitHub gives for an unknown sha.
not_on_github() {
  [[ $GH_ERR =~ HTTP\ 404([^0-9]|$) ]] && return 0
  [[ $GH_ERR =~ HTTP\ 422([^0-9]|$) && $GH_ERR == *"No commit found for SHA"* ]]
}
read_fail() {
  if [ "$1" = commit ] && not_on_github; then A_WHY="not on GitHub"; else A_WHY="cannot read: $(printf '%s' "$GH_ERR" | head -n 1 | cut -c1-120)"; fi
}
# url_owner prints the owner of a github.com remote URL (another host is not this repo), in the https and ssh forms, with or without .git.
url_owner() {
  local u=${1%/} re
  u=${u%.git}
  re='^(https?://([^/@]+@)?github\.com/|ssh://([^/@]+@)?github\.com/|[^/@:]+@github\.com:)([^/]+)/[^/]+$'
  [[ $u =~ $re ]] || return 1
  echo "${BASH_REMATCH[4]}"
}
is_repo_url() {
  local u=${1%/}
  u=${u%.git}
  [ "$(url_owner "$u")" = "${2%%/*}" ] && [ "${u##*/}" = "${2#*/}" ]
}
# upstream_of sets UP_NAME and UP_OWNER for a local branch: the name and the remote owner of its upstream, else its own name and the repo owner.
upstream_of() {
  local b=$1 rem merge url o
  UP_NAME=$b; UP_OWNER=${R%%/*}
  merge=$(git -C "$MAIN" config --get "branch.$b.merge") && UP_NAME=${merge#refs/heads/}
  rem=$(git -C "$MAIN" config --get "branch.$b.remote") || return 0
  [ "$rem" != . ] || return 0
  url=$(git -C "$MAIN" config --get "remote.$rem.url") || return 0
  o=$(url_owner "$url") && UP_OWNER=$o
  return 0
}
# assess decides whether a tip is done (choice 1) with reads of GitHub only. Sets A_STATE (done or kept), A_WHY and A_NPR (the PRs that
# GitHub lists for the commit). $1 is the sha, $2 the branch name for the head lookups (empty for none), $3 the owner of that branch.
assess() {
  local sha=$1 name=$2 owner=$3 key hit enc merged=0 st inc cnt
  key="$sha|$name|$owner"
  hit=$(printf '%s\n' "$ACACHE" | awk -F'\t' -v k="$key" '$1 == k { print $2 "\t" $3 "\t" $4; exit }')
  if [ -n "$hit" ]; then IFS=$'\t' read -r A_STATE A_NPR A_WHY <<<"$hit"; return 0; fi
  assess_run "$sha" "$name" "$owner"
  ACACHE="$ACACHE"$'\n'"$key"$'\t'"$A_STATE"$'\t'"$A_NPR"$'\t'"$A_WHY"
}
assess_run() {
  local sha=$1 name=$2 owner=$3 enc merged=0 st inc cnt
  A_STATE=kept; A_WHY=; A_NPR=0
  ghr "repos/$R/commits/$sha" --jq .sha || { read_fail commit; return 0; }
  ghr "repos/$R/commits/$sha/pulls" --paginate --jq '.[] | [.state, (.merged_at != null)] | @tsv' || { read_fail commit; return 0; }
  A_NPR=$(printf '%s\n' "$GH_OUT" | grep -c .)
  if printf '%s\n' "$GH_OUT" | grep -q '^open'; then A_WHY="open PR"; return 0; fi
  if printf '%s\n' "$GH_OUT" | grep -q '^closed.true'; then merged=1; fi
  if [ -n "$name" ]; then
    enc=$(jq -rn --arg b "$name" '$b|@uri')
    ghr "repos/$R/pulls?state=open&head=$owner:$enc" --paginate --jq '.[].number' || { read_fail other; return 0; }
    if [ -n "$GH_OUT" ]; then A_WHY="open PR"; return 0; fi
  fi
  ghr "search/issues?q=repo:$R+is:pr+is:open+$sha" --jq '[.incomplete_results, (if (.items | type) == "array" then (.items | length) else "bad" end)] | @tsv' || { read_fail other; return 0; }
  IFS=$'\t' read -r inc cnt <<<"$GH_OUT"
  if [ "$cnt" != 0 ] && [[ $cnt =~ ^[0-9]+$ ]]; then A_WHY="open PR"; return 0; fi
  if [ "$cnt" != 0 ] || [ "$inc" != false ]; then GH_ERR="the search is incomplete or unreadable"; read_fail other; return 0; fi
  if [ "$merged" = 1 ]; then A_STATE=done; return 0; fi
  ghr "repos/$R/compare/$DEFAULT...$sha" --jq .status || { read_fail commit; return 0; }
  case "$GH_OUT" in behind|identical) A_STATE=done; return 0 ;; esac
  if [ -n "$name" ]; then
    ghr "repos/$R/pulls?state=closed&head=$owner:$enc" --paginate --jq '.[].head.sha' || { read_fail other; return 0; }
    if printf '%s\n' "$GH_OUT" | grep -qxF "$sha"; then A_STATE=done; return 0; fi
  fi
  A_WHY="no PR"
}

# recent: 0 when something in the tree changed in the last $2 minutes. Folders count, so a delete or rename counts. The .git file is left out.
recent() { [ -n "$(find "$1" ! -path "$1/.git" -mmin "-$2" -print -quit 2>/dev/null)" ]; }
recent_file() { [ -n "$(find "$1" ! -path "$1/.git" -type f -mmin "-$2" -print -quit 2>/dev/null)" ]; }
# nested_repo: 0 when a .git below the top of the worktree is not in a tracked submodule.
nested_repo() {
  local p=$1 g d s links
  links=$(git -C "$p" ls-files --stage 2>/dev/null | awk -F'\t' '$1 ~ /^160000/ { print $2 }')
  while IFS= read -r g; do
    [ -n "$g" ] || continue
    d=${g#"$p"/}; d=${d%/.git}
    while IFS= read -r s; do
      [ -n "$s" ] || continue
      if [ "$d" = "$s" ] || [[ $d == "$s"/* ]]; then continue 2; fi
    done <<<"$links"
    return 0
  done < <(find "$p" -mindepth 2 -name .git -prune -print 2>/dev/null)
  return 1
}
# has_ignored: 0 when the worktree has an ignored file. A failed read counts as having one, so the worktree stays.
has_ignored() {
  local f rc
  f=$(mktemp) || return 0
  # A file keeps the -z bytes: command substitution would drop a name made only of newlines, and the NUL bytes with it.
  git -C "$1" ls-files --others --ignored --exclude-standard -z >"$f" 2>/dev/null || { rm -f "$f"; return 0; }
  [ -s "$f" ]; rc=$?
  rm -f "$f"
  return "$rc"
}
# dirty_submodule: 0 when a tracked submodule has any change. It asks git about each gitlink path as a literal, so a path with spaces or
# quotes needs no parsing of the status text.
dirty_submodule() {
  local rec g out
  while IFS= read -r -d '' rec; do
    case "$rec" in 160000\ *) ;; *) continue ;; esac
    g=${rec#*$'\t'}
    out=$(GIT_OPTIONAL_LOCKS=0 git -C "$1" status --porcelain -z --ignore-submodules=none -- ":(literal)$g" 2>/dev/null) || return 0
    [ -z "$out" ] || return 0
  done < <(git -C "$1" ls-files --stage -z 2>/dev/null)
  return 1
}
# own_git_state: 0 when the worktree holds what a patch cannot: submodule repos (they can hold commits that no remote has), in the git
# folder or in place as a .git file or folder at a gitlink path (the rule of git's validate_no_submodules). Forced removal would delete them.
own_git_state() {
  local g rec s
  g=$(git -C "$1" rev-parse --absolute-git-dir 2>/dev/null) || return 0
  [ -d "$g/modules" ] && return 0
  while IFS= read -r -d '' rec; do
    case "$rec" in 160000\ *) ;; *) continue ;; esac
    s=${rec#*$'\t'}
    { [ -e "$1/$s/.git" ] || [ -L "$1/$s/.git" ]; } && return 0
  done < <(git -C "$1" ls-files --stage -z 2>/dev/null)
  return 1
}
# wt_refs: 0 when the worktree has per-worktree refs (refs/worktree, refs/bisect, refs/rewritten). Removal deletes them, clean or dirty. for-each-ref
# also sees them with the reftable backend, which keeps them outside refs/; the find covers files the first read missed.
wt_refs() {
  local g out
  out=$(git -C "$1" for-each-ref --count=1 --format='%(refname)' refs/worktree refs/bisect refs/rewritten 2>/dev/null) || return 0
  [ -z "$out" ] || return 0
  g=$(git -C "$1" rev-parse --absolute-git-dir 2>/dev/null) || return 0
  [ -z "$(find "$g/refs/worktree" "$g/refs/bisect" "$g/refs/rewritten" -type f -print -quit 2>/dev/null)" ] || return 0
  return 1
}
# hidden_changes: 0 when a file is marked assume-unchanged or skip-worktree, because git status hides its edits. A failed read counts as
# having one, so the worktree stays.
hidden_changes() {
  local out
  out=$(git -C "$1" ls-files -v 2>/dev/null) || return 0
  printf '%s\n' "$out" | grep -q '^[a-zS] '
}
# converted_files: 0 when a file of the worktree may hold other bytes on disk than Git stores for it, or when a read fails.
# Candidates are the regular tracked and untracked files that a conversion could touch: a file with a conversion attribute, or every
# file under core.autocrlf. A symlink, a gitlink and a file deleted on disk are not candidates, because Git converts none of them.
# A filter or working-tree-encoding attribute always counts: a filter driver is outside code, and an encoding can lose a character that
# encodes back to itself, so no id shows it. Any other candidate is not converted only when three ids are the same: hash-object with
# filters, hash-object with --no-filters, and for a tracked file the blob id of the index. A file that was edited keeps the worktree too.
converted_files() {
  local wt=$1 ac rc stg oth lst recs cand exp h1 h2 n i all=0 path mode sha stage meta a v nc cur rec cnt
  local -a P B
  # The exit status of the raw lookup tells unset (1) from present, because a bare key prints nothing and exits 0. Git reads a present
  # key that is not input through the typed lookup, which must print false; any other result counts as set.
  ac=$(git -C "$wt" config --get core.autocrlf 2>/dev/null); rc=$?
  if [ "$rc" -ne 1 ]; then
    [ "$rc" -eq 0 ] || return 0
    if [ "$(printf '%s' "$ac" | tr 'A-Z' 'a-z')" = input ]; then all=1
    else
      ac=$(git -C "$wt" config --type=bool --get core.autocrlf 2>/dev/null) || return 0
      [ "$ac" = false ] || all=1
    fi
  fi
  # Each read goes to a file so that a failed read keeps the worktree: a pipe would hide the exit status.
  stg=$(mktemp) || return 0; oth=$(mktemp) || { rm -f "$stg"; return 0; }
  lst=$(mktemp) || { rm -f "$stg" "$oth"; return 0; }; recs=$(mktemp) || { rm -f "$stg" "$oth" "$lst"; return 0; }
  cand=$(mktemp) || { rm -f "$stg" "$oth" "$lst" "$recs"; return 0; }; exp=$(mktemp) || { rm -f "$stg" "$oth" "$lst" "$recs" "$cand"; return 0; }
  h1=$(mktemp) || { rm -f "$stg" "$oth" "$lst" "$recs" "$cand" "$exp"; return 0; }; h2=$(mktemp) || { rm -f "$stg" "$oth" "$lst" "$recs" "$cand" "$exp" "$h1"; return 0; }
  cc_done() { rm -f "$stg" "$oth" "$lst" "$recs" "$cand" "$exp" "$h1" "$h2"; return "$1"; }
  git -C "$wt" ls-files -s -z >"$stg" 2>/dev/null || { cc_done 0; return 0; }
  git -C "$wt" ls-files -z --others --exclude-standard >"$oth" 2>/dev/null || { cc_done 0; return 0; }
  n=0
  while IFS= read -r -d '' rec; do
    meta=${rec%%$'\t'*}; path=${rec#*$'\t'}
    read -r mode sha stage <<<"$meta"
    [ "$stage" = 0 ] || { cc_done 0; return 0; }
    { [ -f "$wt/$path" ] && [ ! -L "$wt/$path" ]; } || continue
    # A regular file that replaced a tracked symlink holds bytes that Git did not store, so its id is compared like any other.
    case "$mode" in 100644|100755|120000) ;; *) continue ;; esac
    P[n]=$path; B[n]=$sha; n=$((n + 1)); printf '%s\0' "$path" >>"$lst"
  done <"$stg"
  while IFS= read -r -d '' path; do
    { [ -f "$wt/$path" ] && [ ! -L "$wt/$path" ]; } || continue
    P[n]=$path; B[n]=-; n=$((n + 1)); printf '%s\0' "$path" >>"$lst"
  done <"$oth"
  [ "$n" -gt 0 ] || { cc_done 1; return; }
  git -C "$wt" check-attr --stdin -z filter working-tree-encoding text eol crlf ident <"$lst" >"$recs" 2>/dev/null || { cc_done 0; return 0; }
  # One record is a path, an attribute and a value. The six attributes of a path come in a row, in the order asked.
  i=0; cnt=0; nc=0
  while IFS= read -r -d '' _f && IFS= read -r -d '' a && IFS= read -r -d '' v; do
    cnt=$((cnt + 1))
    if [ "$v" != unspecified ]; then
      case "$a" in
        filter|working-tree-encoding) cc_done 0; return 0 ;;
        # crlf is the legacy name of text and eol: crlf=input converts like eol=lf. An unset text or crlf means no conversion.
        text|crlf) [ "$v" = unset ] || nc=1 ;;
        *) nc=1 ;;
      esac
    fi
    if [ $((cnt % 6)) -eq 0 ]; then
      path=${P[i]}
      if [ "$all" = 1 ] || [ "$nc" = 1 ]; then
        # --stdin-paths reads one path per line, drops a final carriage return and unquotes a path that starts with a double quote.
        case "$path" in *$'\n'*|*$'\r'|'"'*) cc_done 0; return 0 ;; esac
        printf '%s\n' "$path" >>"$cand"; printf '%s\n' "${B[i]}" >>"$exp"
      fi
      i=$((i + 1)); nc=0
    fi
  done <"$recs"
  [ "$cnt" -eq $((n * 6)) ] || { cc_done 0; return 0; }
  [ -s "$cand" ] || { cc_done 1; return; }
  git -C "$wt" hash-object --stdin-paths <"$cand" >"$h1" 2>/dev/null || { cc_done 0; return 0; }
  git -C "$wt" hash-object --no-filters --stdin-paths <"$cand" >"$h2" 2>/dev/null || { cc_done 0; return 0; }
  n=$(wc -l <"$cand"); [ "$(wc -l <"$h1")" -eq "$n" ] && [ "$(wc -l <"$h2")" -eq "$n" ] && [ "$(wc -l <"$exp")" -eq "$n" ] || { cc_done 0; return 0; }
  # An untracked file has no blob (-), so two ids decide.
  # The rows go to a file first: in a pipe, a failed paste with no output would pass the awk check.
  paste -d' ' "$exp" "$h1" "$h2" >"$lst" 2>/dev/null || { cc_done 0; return 0; }
  [ "$(wc -l <"$lst")" -eq "$n" ] || { cc_done 0; return 0; }
  if awk 'NF != 3 || $2 != $3 || ($1 != "-" && $1 != $2) { bad = 1 } END { exit bad }' <"$lst"; then cc_done 1; return; fi
  cc_done 0; return 0
}
# staged_changes: 0 when a file differs in the index from HEAD and from the working tree. The patch cannot hold such a file.
staged_changes() {
  local a b u
  # Without -z, git quotes a path with a newline or other special bytes the same way in every list, so one line is one path.
  a=$(git -C "$1" diff --cached --name-only --no-renames HEAD 2>/dev/null) || return 0
  b=$(git -C "$1" diff --name-only --no-renames 2>/dev/null) || return 0
  # A staged deletion can have an untracked replacement, which the unstaged diff does not list.
  u=$(git -C "$1" ls-files --others --exclude-standard 2>/dev/null) || return 0
  a=$(printf '%s\n' "$a" | sort -u)
  b=$(printf '%s\n%s\n' "$b" "$u" | sort -u)
  [ -n "$(comm -12 <(printf '%s\n' "$a") <(printf '%s\n' "$b") | grep .)" ]
}
snapshot() { # $1 worktree, $2 index file. Prints the tree id of the working tree, without touching the real index.
  GIT_INDEX_FILE=$2 git -C "$1" read-tree HEAD >/dev/null 2>&1 && GIT_INDEX_FILE=$2 git -C "$1" add -A >/dev/null 2>&1 && GIT_INDEX_FILE=$2 git -C "$1" write-tree 2>/dev/null
}
wt_status() { GIT_OPTIONAL_LOCKS=0 git -C "$1" status --porcelain --untracked-files=all --ignore-submodules=none 2>&1; }
arch_dir() { echo "$(pipeline_home)/archive/${R//\//-}"; }
arch_file() { # $1 worktree path, $2 number: the patch name of the nth try
  local name=${1##*/} f
  # A control byte in the folder name would give a file name that the printed line cannot show.
  name=${name//[[:cntrl:]]/_}
  f="$(arch_dir)/$name-$(date +%Y-%m-%d)"
  [ "$2" -gt 1 ] && f="$f-$2"
  echo "$f.patch"
}
# arch_dir_ok: 0 when mkdir -p of arch_dir would work by permissions: the nearest path that exists (a dangling link counts as existing) is a
# folder that is writable and searchable.
arch_dir_ok() {
  local q; q=$(arch_dir)
  while [ ! -e "$q" ] && [ ! -L "$q" ]; do q=$(dirname "$q"); done
  [ -d "$q" ] && [ -w "$q" ] && [ -x "$q" ]
}
arch_next() { local n=1; while [ -e "$(arch_file "$1" "$n")" ] || [ -L "$(arch_file "$1" "$n")" ]; do n=$((n + 1)); done; arch_file "$1" "$n"; }

# sweep_archive writes and reads back a patch of the working-tree changes of a worktree. It sets AR_PATH, or AR_WHY and returns 1.
sweep_archive() {
  local p=$1 st=$2 t tree1 tree2 tree3 st2 f n dir
  AR_PATH=; AR_WHY=
  t=$(mktemp -d) || { AR_WHY="cannot archive: no temp folder"; return 1; }
  tree1=$(snapshot "$p" "$t/i1") || { AR_WHY="cannot archive: cannot snapshot"; rm -rf "$t"; return 1; }
  GIT_INDEX_FILE=$t/i1 git -C "$p" diff --cached --binary --no-ext-diff --no-textconv HEAD >"$t/patch" 2>/dev/null || { AR_WHY="cannot archive: cannot make the patch"; rm -rf "$t"; return 1; }
  dir=$(arch_dir)
  (umask 077; mkdir -p "$dir") 2>/dev/null && [ -d "$dir" ] || { AR_WHY="cannot archive: cannot make $dir"; rm -rf "$t"; return 1; }
  n=1
  while :; do
    f=$(arch_file "$p" "$n")
    (set -C; umask 077; : >"$f") 2>/dev/null && break
    [ -e "$f" ] || [ -L "$f" ] || { AR_WHY="cannot archive: cannot write $f"; rm -rf "$t"; return 1; }
    n=$((n + 1))
  done
  if ! cat "$t/patch" >"$f" 2>/dev/null || ! cmp -s "$t/patch" "$f" || [ ! -s "$f" ]; then
    rm -f "$f"; rm -rf "$t"; AR_WHY="cannot archive: cannot write or read back $f"; return 1
  fi
  if ! { GIT_INDEX_FILE=$t/i2 git -C "$p" read-tree HEAD && GIT_INDEX_FILE=$t/i2 git -C "$p" apply --check --cached "$f" && GIT_INDEX_FILE=$t/i2 git -C "$p" apply --cached "$f"; } >/dev/null 2>&1; then
    rm -f "$f"; rm -rf "$t"; AR_WHY="cannot archive: the patch does not apply"; return 1
  fi
  # The patch must rebuild the snapshot, or a patch that holds only some of the edits would pass the check above.
  tree2=$(GIT_INDEX_FILE=$t/i2 git -C "$p" write-tree 2>/dev/null)
  if [ -z "$tree2" ] || [ "$tree2" != "$tree1" ]; then
    rm -f "$f"; rm -rf "$t"; AR_WHY="cannot archive: the patch does not rebuild the snapshot"; return 1
  fi
  # The status is read first, so an edit between the two reads changes the snapshot and is caught by the compare below.
  st2=$(wt_status "$p"); tree3=$(snapshot "$p" "$t/i3")
  rm -rf "$t"
  if nested_repo "$p"; then AR_WHY="nested repo (patch kept: $f)"; return 1; fi
  if has_ignored "$p"; then AR_WHY="ignored files (patch kept: $f)"; return 1; fi
  if own_git_state "$p" || wt_refs "$p"; then AR_WHY="submodules or worktree refs (patch kept: $f)"; return 1; fi
  if [ -z "$tree3" ] || [ "$tree3" != "$tree1" ] || [ "$st2" != "$st" ]; then AR_WHY="changed during archive (patch kept: $f)"; return 1; fi
  AR_PATH=$f
}

sweep_worktree() {
  local p=$1 sha=$2 br=$3 locked=$4 st line out
  keep() { say "KEPT $p $1"; }
  wt_check "$p" "current folder" "$FOLDER" || { keep "$WT_WHY"; return 0; }
  [ "$locked" != 1 ] || { keep "locked"; return 0; }
  recent "$p" 1440 && { keep "changed in the last 24 hours"; return 0; }
  st=$(wt_status "$p") || { keep "cannot read the status"; return 0; }
  [ -n "$sha" ] || { keep "no head commit"; return 0; }
  nested_repo "$p" && { keep "nested repo"; return 0; }
  has_ignored "$p" && { keep "ignored files"; return 0; }
  wt_refs "$p" && { keep "submodules or worktree refs"; return 0; }
  # git status hides edits to assume-unchanged and skip-worktree files, so such a worktree would look clean.
  hidden_changes "$p" && { keep "hidden changes"; return 0; }
  if [ -n "$st" ]; then
    dirty_submodule "$p" && { keep "submodule changes"; return 0; }
    own_git_state "$p" && { keep "submodules or worktree refs"; return 0; }
    converted_files "$p" && { keep "converted files"; return 0; }
    staged_changes "$p" && { keep "staged changes"; return 0; }
    if recent "$p" 10080; then
      if recent_file "$p" 10080; then keep "uncommitted changes"; else keep "changed in the last 7 days"; fi
      return 0
    fi
  fi
  UP_NAME=; UP_OWNER=${R%%/*}
  [ -z "$br" ] || upstream_of "$br"
  assess "$sha" "$UP_NAME" "$UP_OWNER"
  [ "$A_STATE" = done ] || { keep "$A_WHY"; return 0; }
  # Removing a worktree drops its own HEAD reflog, which can be the only holder of a commit made on a detached HEAD.
  out=$(git -C "$p" reflog show --format=%H HEAD 2>/dev/null) || { keep "cannot read the reflog"; return 0; }
  out=$(git -C "$MAIN" rev-list $out --not "$sha" --remotes 2>/dev/null) || { keep "cannot read the reflog"; return 0; }
  [ -z "$out" ] || { keep "unpushed reflog commits"; return 0; }
  if [ -z "$st" ]; then
    converted_files "$p" && { keep "converted files"; return 0; }
    if [ "$DRY" != 1 ]; then
      # The GitHub reads above take time. A file or a commit made meanwhile would be lost by the removal, which git does not stop for an
      # ignored file or an unchanged tree.
      has_ignored "$p" && { keep "ignored files"; return 0; }
      wt_refs "$p" && { keep "submodules or worktree refs"; return 0; }
      hidden_changes "$p" && { keep "hidden changes"; return 0; }
      [ "$(git -C "$p" rev-parse HEAD 2>/dev/null)" = "$sha" ] || { keep "head moved"; return 0; }
      out=$(git -C "$MAIN" worktree remove "$p" 2>&1) || { keep "git worktree remove refused: $(echo "$out" | head -n 1)"; return 0; }
    fi
  else
    if [ "$DRY" = 1 ]; then
      arch_dir_ok || { keep "cannot archive: cannot make $(arch_dir)"; return 0; }
      say "ARCHIVED $(arch_next "$p") (dry run: not written)"
    else
      sweep_archive "$p" "$st" || { keep "$AR_WHY"; return 0; }
      # An empty commit leaves the tree and status as they were, so the archive checks do not see it.
      [ "$(git -C "$p" rev-parse HEAD 2>/dev/null)" = "$sha" ] || { keep "head moved (patch kept: $AR_PATH)"; return 0; }
      # The checks above ran before the GitHub reads and the archive, so an edit made since then is not in them.
      if recent "$p" 10080; then keep "changed in the last 7 days (patch kept: $AR_PATH)"; return 0; fi
      say "ARCHIVED $AR_PATH"
      out=$(git -C "$MAIN" worktree remove --force "$p" 2>&1) || { keep "git worktree remove refused: $(echo "$out" | head -n 1)"; return 0; }
    fi
  fi
  say "REMOVED $p"
  GONE+=("$p")
}

in_gone() { local g; for g in "${GONE[@]}"; do [ "$g" = "$1" ] && return 0; done; return 1; }

sweep_branch() {
  local b=$1 tip i p wp stamp now dtip shas out
  keep() { say "KEPT branch $b $1"; }
  [ "$b" != "$DEFAULT" ] || return 0
  i=0
  while [ "$i" -lt "${#WT_P[@]}" ]; do
    p=${WT_P[$i]}
    if [ "${WT_BR[$i]}" = "$b" ] && ! in_gone "$p"; then
      # A branch of the maintainer's own checkout or a session worktree is none of the sweep's business, and no line names that folder.
      case "$p" in "$MAIN"/.claude/worktrees/wf_*|"$MAIN"/.claude/worktrees/agent-*) keep "checked out" ;; esac
      return 0
    fi
    i=$((i + 1))
  done
  tip=$(git -C "$MAIN" rev-parse --verify -q "refs/heads/$b") || return 0
  stamp=$(git -C "$MAIN" log -g -1 --format=%gd --date=unix "refs/heads/$b" 2>/dev/null)
  stamp=${stamp##*@\{}; stamp=${stamp%\}}
  now=$(date +%s)
  if [[ $stamp =~ ^[0-9]+$ ]] && [ $((now - stamp)) -lt 86400 ]; then keep "changed in the last 24 hours"; return 0; fi
  for dtip in "$(git -C "$MAIN" rev-parse --verify -q "refs/heads/$DEFAULT")" "$(git -C "$MAIN" rev-parse --verify -q "refs/remotes/origin/$DEFAULT")"; do
    [ -z "$dtip" ] || [ "$dtip" != "$tip" ] || { keep "default head"; return 0; }
  done
  # The local main and origin/main can be older than the default branch on GitHub, so a branch at its head is not told apart above.
  [ -n "$DEFAULT_HEAD" ] || { keep "cannot read: $DEFAULT_HEAD_ERR"; return 0; }
  [ "$DEFAULT_HEAD" != "$tip" ] || { keep "default head"; return 0; }
  upstream_of "$b"
  # A fresh read, not the cache: the worktree pass and the time since the cached read can change what GitHub says about the tip.
  assess_run "$tip" "$UP_NAME" "$UP_OWNER"
  [ "$A_STATE" = done ] || { keep "$A_WHY"; return 0; }
  shas=$(git -C "$MAIN" reflog show --format=%H "refs/heads/$b" 2>/dev/null) || { keep "cannot read the reflog"; return 0; }
  out=$(git -C "$MAIN" rev-list $shas --not $tip --remotes 2>/dev/null) || { keep "cannot read the reflog"; return 0; }
  [ -z "$out" ] || { keep "unpushed reflog commits"; return 0; }
  # The reads above take time. The tip and the worktree list are read again right before the delete, because the branch can move or
  # a worktree can check it out meanwhile.
  [ "$(git -C "$MAIN" rev-parse --verify -q "refs/heads/$b")" = "$tip" ] || { keep "moved since it was assessed"; return 0; }
  # pipefail inside the substitution, so a failed read is not hidden by the tr that ends the pipe. The list always holds the main checkout.
  out=$(set -o pipefail; git -C "$MAIN" worktree list --porcelain -z 2>/dev/null | tr '\0' '\1') && [ -n "$out" ] ||
    out=$(set -o pipefail; git -C "$MAIN" worktree list --porcelain 2>/dev/null | tr '\n' '\1') && [ -n "$out" ] || { keep "cannot read the worktrees"; return 0; }
  # A worktree the sweep removed in a dry run is still listed, so its path is skipped as above. In a real run a listed path is a new worktree.
  while IFS= read -r -d $'\1' p; do
    case "$p" in "worktree "*) wp=${p#worktree } ;; "branch refs/heads/$b") { [ "$DRY" = 1 ] && in_gone "$wp"; } || { keep "checked out"; return 0; } ;; esac
  done <<<"$out"
  # git branch -D itself refuses a branch that a worktree has checked out, is rebasing or is bisecting. A move between the recheck
  # above and the delete is an accepted race.
  if [ "$DRY" != 1 ]; then
    out=$(git -C "$MAIN" branch -D "$b" 2>&1) || { keep "git branch refused: $(echo "$out" | head -n 1)"; return 0; }
  fi
  say "REMOVED branch $b"
}

sweep_remote() {
  local sha ref name
  while IFS=$'\t' read -r sha ref; do
    name=${ref#refs/heads/}
    [ -n "$name" ] && [ "$name" != "$DEFAULT" ] || continue
    assess "$sha" "$name" "${R%%/*}"
    if [ "$A_STATE" = done ] && [ "$A_NPR" -ge 1 ]; then say "REMOTE origin/$name its PR is done, the remote branch is not deleted"; fi
  done < <(GIT_TERMINAL_PROMPT=0 git -C "$MAIN" ls-remote --heads origin 2>/dev/null)
}

# sweep_tmp_one handles one listed temp folder. It returns 0 when the list line is to go (the folder is gone or removed) and 1 when it stays.
sweep_tmp_one() {
  local d=$1 why e name copy rc out
  local -a ents=() subs=() files=()
  keep() { say "KEPT $d $1"; }
  [ -e "$d" ] || [ -L "$d" ] || return 0
  [ -d "$d" ] || { keep "not a folder"; return 1; }
  [ "$(canon "$d")" = "$d" ] || { keep "refused: not the real path"; return 1; }
  { [ -f "$d/$MARK" ] && [ ! -L "$d/$MARK" ]; } || { keep "no marker"; return 1; }
  why=$(refused "$d") && { keep "refused: $why"; return 1; }
  for e in "$FOLDER" "$MAIN" "$(pwd -P)"; do
    case "$e/" in "$d"/*) keep "holds the current folder"; return 1 ;; esac
  done
  [ -r "$d" ] && [ -x "$d" ] || { keep "cannot read"; return 1; }
  shopt -s dotglob nullglob
  ents=("$d"/*)
  shopt -u dotglob nullglob
  for e in "${ents[@]}"; do
    name=${e##*/}
    # A dry run keeps no listed child it already counts as gone, as the real run has removed it by now.
    if [ "$DRY" = 1 ]; then case "$DRY_GONE" in *$'\n'"$e"$'\n'*) continue ;; esac; fi
    case "$name" in open-*) keep "$name folder"; return 1 ;; esac
  done
  out=$(find "$d" -type f -mmin -10080 -print -quit 2>/dev/null); rc=$?
  [ "$rc" -eq 0 ] || { keep "cannot read"; return 1; }
  [ -z "$out" ] || { keep "changed in the last 7 days"; return 1; }
  for e in "${ents[@]}"; do
    name=${e##*/}
    [ "$name" != "$MARK" ] || continue
    if [ -d "$e" ] && [ ! -L "$e" ] && [ -e "$e/.git" ]; then subs+=("$e")
    elif [ -f "$e" ] && [ ! -L "$e" ]; then files+=("$e")
    elif [ "$DRY" = 1 ] && case "$DRY_GONE" in *$'\n'"$e"$'\n'*) true ;; *) false ;; esac; then :
    else keep "holds files the pipeline did not make"; return 1; fi
  done
  # A dry run removes nothing, so a listed child it reported as removed must not still count as a plain sub-folder of its parent.
  if [ "$DRY" = 1 ]; then DRY_GONE="$DRY_GONE$d"$'\n'; say "REMOVED $d"; return 0; fi
  # The marker goes before rmdir, which fails on a folder that still holds it. A copy keeps its mtime for the restore. It lives in the home
  # folder, not in TMPDIR, which can point inside the folder that is about to be deleted.
  copy=$(mktemp "$(tmp_list).mark.XXXXXX" 2>/dev/null) && case "$copy" in "$d"/*) false ;; esac && touch -r "$d/$MARK" "$copy" || { rm -f "$copy"; keep "cannot save the marker"; return 1; }
  for e in "${subs[@]}" "${files[@]}"; do
    rm -rf "$e" || { rm -f "$copy"; keep "cannot delete"; return 1; }
  done
  rm -f "$d/$MARK"
  if rmdir "$d" 2>/dev/null; then rm -f "$copy"; say "REMOVED $d"; return 0; fi
  if { : >"$d/$MARK" && touch -r "$copy" "$d/$MARK"; } 2>/dev/null; then keep "cannot remove the folder"; else keep "marker lost: cannot restore"; fi
  rm -f "$copy"
  return 1
}

# sweep_tmp reads the list, cleans each folder and rewrites the list through a temp file and mv, so a reader never sees half a list. A line
# that a parallel init adds during the rewrite can be lost, and then the folder is only not swept.
sweep_tmp() {
  local list line seen nl changed=0
  local -a keepl=()
  DRY_GONE=$'\n'
  list=$(tmp_list)
  [ -f "$list" ] || return 0
  seen=$'\n'
  while IFS= read -r line || [ -n "$line" ]; do
    [ -n "$line" ] || continue
    case "$line" in /?*) ;; *) keepl+=("$line"); continue ;; esac
    case "$seen" in *$'\n'"$line"$'\n'*) changed=1; continue ;; esac
    seen="$seen$line"$'\n'
    if sweep_tmp_one "$line"; then changed=1; else keepl+=("$line"); fi
  done <"$list"
  [ "$changed" = 1 ] && [ "$DRY" != 1 ] || return 0
  nl=$(mktemp "$list.XXXXXX" 2>/dev/null) || return 0
  # A failed write must not replace the list with a partial one: the entries it lost would never be swept.
  : >"$nl" || { rm -f "$nl"; return 0; }
  for line in "${keepl[@]}"; do printf '%s\n' "$line" >>"$nl" || { rm -f "$nl"; return 0; }; done
  mv -f "$nl" "$list" 2>/dev/null || rm -f "$nl"
}

sweep_main() {
  local a i line b re
  local -a args=()
  DRY=0
  for a in "$@"; do if [ "$a" = --dry-run ]; then DRY=1; else args+=("$a"); fi; done
  [ "${#args[@]}" -eq 2 ] || usage
  R=${args[0]}; FOLDER=${args[1]}; ARGF=$FOLDER
  re='^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$'
  [[ $R =~ $re ]] || usage
  case "$FOLDER" in /*) ;; *) say "KEPT $ARGF not an absolute path"; return 0 ;; esac
  not_checkout() { say "KEPT $ARGF not a checkout of $R"; }
  FOLDER=$(canon "$FOLDER") || true
  [ -n "$FOLDER" ] || { not_checkout; return 0; }
  WT_P=(); WT_BR=(); WT_SHA=(); WT_LK=()
  i=-1
  # -z keeps a newline in a path whole. An older git has no -z, so its lines are split the same way and a newline stays a limit.
  while IFS= read -r -d '' line; do
    case "$line" in
      "worktree "*) i=$((i + 1)); WT_P[$i]=${line#worktree }; WT_BR[$i]=; WT_SHA[$i]=; WT_LK[$i]=0 ;;
      "HEAD "*) WT_SHA[$i]=${line#HEAD } ;;
      "branch refs/heads/"*) WT_BR[$i]=${line#branch refs/heads/} ;;
      locked*) WT_LK[$i]=1 ;;
    esac
  done < <(git -C "$FOLDER" worktree list --porcelain -z 2>/dev/null || git -C "$FOLDER" worktree list --porcelain 2>/dev/null | tr '\n' '\0')
  [ "$i" -ge 0 ] || { not_checkout; return 0; }
  MAIN=${WT_P[0]}
  is_repo_url "$(git -C "$MAIN" config --get remote.origin.url 2>/dev/null)" "$R" || { not_checkout; return 0; }
  ACACHE=; GONE=()
  export GIT_OPTIONAL_LOCKS=0
  ghr "repos/$R" --jq .default_branch && [ -n "$GH_OUT" ] || { say "KEPT $ARGF cannot read the default branch of $R: $(printf '%s' "$GH_ERR" | head -n 1 | cut -c1-120)"; return 0; }
  DEFAULT=$GH_OUT
  # Read once, here: a branch at this head is kept, and no branch is deleted when the head cannot be read.
  # gh api reads '#' as a URL fragment and fills '{owner}' style placeholders, so '%', '#', '{' and '}' are encoded here.
  enc=${DEFAULT//%/%25}; enc=${enc//#/%23}; enc=${enc//\{/%7B}; enc=${enc//\}/%7D}
  if ghr "repos/$R/commits/$enc" --jq .sha && [ -n "$GH_OUT" ]; then DEFAULT_HEAD=$GH_OUT; DEFAULT_HEAD_ERR=
  else DEFAULT_HEAD=; DEFAULT_HEAD_ERR=$(printf '%s' "$GH_ERR" | head -n 1 | cut -c1-120); fi
  i=1
  while [ "$i" -lt "${#WT_P[@]}" ]; do
    case "${WT_P[$i]}" in
      "$MAIN"/.claude/worktrees/wf_?*|"$MAIN"/.claude/worktrees/agent-?*)
        [[ ${WT_P[$i]#"$MAIN"/.claude/worktrees/} != */* ]] && sweep_worktree "${WT_P[$i]}" "${WT_SHA[$i]}" "${WT_BR[$i]}" "${WT_LK[$i]}" ;;
    esac
    i=$((i + 1))
  done
  while IFS= read -r b; do
    [ -n "$b" ] && sweep_branch "$b"
  done < <(git -C "$MAIN" for-each-ref --format='%(refname)' refs/heads | sed 's|^refs/heads/||')
  sweep_remote
  sweep_tmp
}

cmd=$1; shift
case "$cmd" in
  init)
    [ $# -eq 1 ] || usage
    case "$1" in *$'\n'*) echo "KEPT ${1//$'\n'/ } refused: newline in the name"; exit 0 ;; esac
    mkdir -p "$1" || { echo "KEPT $1 cannot make the folder"; exit 0; }
    # A symlink can resolve to a path with a newline, which the one-path-per-line list would split into two entries.
    tmp=$(canon "$1") || { echo "KEPT $1 refused: newline in the resolved path"; exit 0; }
    case "$tmp" in *$'\n'*) echo "KEPT $1 refused: newline in the resolved path"; exit 0 ;; esac
    refusal=$(refused "$tmp") && { echo "KEPT $1 refused: $refusal"; exit 0; }
    if [ ! -f "$tmp/$MARK" ] && [ -n "$(find "$tmp" -mindepth 1 -maxdepth 1 -type d -print -quit)" ]; then echo "KEPT $1 refused: has folders and no $MARK marker"; exit 0; fi
    if : > "$tmp/$MARK"; then
      echo "MARKED $tmp"
      list=$(tmp_list)
      { mkdir -p "$(dirname "$list")" && { grep -qxF -- "$tmp" "$list" 2>/dev/null || printf '%s\n' "$tmp" >>"$list"; }; } 2>/dev/null || echo "KEPT $tmp not listed: cannot write $list"
    else echo "KEPT $1 cannot write the marker"; fi
    ;;
  clones)
    [ $# -ge 2 ] || usage
    tmp=$(canon "$1"); id=$2; shift 2
    keep=("$@")
    kept() { local k; for k in "${keep[@]}"; do [ "${1##*/}" = "open-$k" ] && return 0; done; return 1; }
    [ -n "$tmp" ] && [ -f "$tmp/$MARK" ] || { echo "KEPT $1 no $MARK marker"; exit 0; }
    refusal=$(refused "$tmp") && { echo "KEPT $1 refused: $refusal"; exit 0; }
    if [ "$id" = --all ]; then
      while IFS= read -r -d '' d; do
        if kept "$d"; then echo "KEPT ${d//$'\n'/ } kept for a blocked PR"; continue; fi
        if rm -rf "$d"; then echo "REMOVED ${d//$'\n'/ }"; else echo "KEPT ${d//$'\n'/ } cannot delete"; fi
      done < <(find "$tmp" -mindepth 1 -maxdepth 1 -type d -print0)
      # NUL-separated so a newline in a name cannot yield a path relative to the cwd. Only the wave end removes these: another PR of the wave may still read one. find -type f skips symbolic links. The name pattern must match the mktemp template io-large.XXXXXX in scripts/io.sh and IO_LARGE_NAME in workflows/run-wave.js. Newlines in printed names become spaces so a name cannot forge a line.
      while IFS= read -r -d '' f; do
        [[ "${f##*/}" =~ ^io-large\.[A-Za-z0-9]+$ ]] || continue
        if rm -f "$f"; then echo "REMOVED ${f//$'\n'/ }"; else echo "KEPT ${f//$'\n'/ } cannot delete"; fi
      done < <(find "$tmp" -mindepth 1 -maxdepth 1 -type f -print0)
    else
      [[ "$id" =~ ^[A-Za-z0-9._]+$ ]] || { echo "KEPT $id not a plain id"; exit 0; }
      shopt -s nullglob
      for d in "$tmp"/*-"$id"-* "$tmp"/*-"$id"; do
        [ -d "$d" ] && [ ! -L "$d" ] || continue
        if kept "$d"; then echo "KEPT $d kept for a blocked PR"; continue; fi
        if rm -rf "$d"; then echo "REMOVED $d"; else echo "KEPT $d cannot delete"; fi
      done
    fi
    ;;
  worktrees)
    [ $# -ge 2 ] || usage
    R=$1; shift
    for p in "$@"; do
      keep() { echo "KEPT $p $1"; }
      wt_check "$p" "the script runs inside it" || { keep "$WT_WHY"; continue; }
      path=$WT_PATH; common=$WT_COMMON
      status=$(git -C "$path" status --porcelain --untracked-files=all 2>&1) || { keep "cannot read the status"; continue; }
      [ -z "$status" ] || { keep "uncommitted or untracked changes"; continue; }
      sha=$(git -C "$path" rev-parse HEAD 2>/dev/null) || { keep "no head commit"; continue; }
      gh api "repos/$R/commits/$sha" --jq .sha >/dev/null 2>&1 || { keep "head $sha is not on GitHub"; continue; }
      branch=$(git -C "$path" symbolic-ref --short -q HEAD)
      out=$(git --git-dir="$common" worktree remove "$path" 2>&1) || { keep "git worktree remove refused: $(echo "$out" | head -n 1)"; continue; }
      msg="REMOVED $p"
      if [ -n "$branch" ]; then
        if out=$(git --git-dir="$common" branch -D "$branch" 2>&1); then msg="$msg branch $branch"
        else msg="$msg (branch $branch kept: $(echo "$out" | head -n 1))"; fi
      fi
      # Claude Code starts each worktree on worktree-<folder>; the writer then switches away, so that branch is left behind.
      auto="worktree-$(basename "$path")"
      if [ "$auto" != "$branch" ] && git --git-dir="$common" show-ref --verify -q "refs/heads/$auto"; then
        tip=$(git --git-dir="$common" rev-parse "refs/heads/$auto")
        if git --git-dir="$common" worktree list --porcelain | grep -qx "branch refs/heads/$auto"; then msg="$msg (branch $auto kept: checked out in another worktree)"
        elif git --git-dir="$common" merge-base --is-ancestor "$tip" "$sha" 2>/dev/null || gh api "repos/$R/commits/$tip" --jq .sha >/dev/null 2>&1; then
          if out=$(git --git-dir="$common" branch -D "$auto" 2>&1); then msg="$msg branch $auto"
          else msg="$msg (branch $auto kept: $(echo "$out" | head -n 1))"; fi
        else msg="$msg (branch $auto kept: tip $tip is not on GitHub)"; fi
      fi
      echo "$msg"
    done
    ;;
  sweep) sweep_main "$@" ;;
  *) usage ;;
esac
exit 0
