#!/bin/bash
# Source this file. gh_read <arguments after "gh api"> runs a read of the GitHub API up to 3 times and returns the exit code of the
# last try, or 1 when the copy of the stdout of a successful try fails. Only a transient failure is tried again: the error text holds
# "error connecting", "connection reset", "timeout",
# "unexpected EOF" or HTTP 500, 502, 503 or 504. A text that names a 4xx status is final at once, even with one of those phrases, so
# a 404 keeps meaning "missing". It waits 10 seconds after the first try and 30 after the second (PIPELINE_TEST_FAST=1: no wait).
# The error text that is classified is the stderr of the try only: the stdout of a --paginate read holds page data that can name any status.
# It prints the stdout of a try only when that try succeeded, so a failed --paginate read leaves no partial page. When the last try
# fails it prints no stdout and writes the body and the stderr of that try to stderr, so a caller that reports the stderr still
# names the cause. Every flag that makes gh api send a request other than GET is refused with exit 2, and nothing is called.
gh_read_refuse() { echo "gh_read: $1" >&2; return 2; }
gh_read_check() {
  local a v rest c
  while [ $# -gt 0 ]; do
    a=$1; shift
    case "$a" in
      --) return 0 ;;
      --method|--method=*)
        if [ "$a" = --method ]; then v=${1:-}; shift; else v=${a#--method=}; fi
        [ "$(tr '[:lower:]' '[:upper:]' <<<"$v")" = GET ] || { gh_read_refuse "only GET is allowed, got the method $v"; return 2; } ;;
      --field|--field=*|--raw-field|--raw-field=*|--input|--input=*)
        gh_read_refuse "${a%%=*} makes gh api send a request other than GET"; return 2 ;;
      --header|--jq|--template|--cache|--hostname|--preview) shift ;;
      --*) ;;
      -?*)
        rest=${a#-}
        while [ -n "$rest" ]; do
          c=${rest:0:1}; rest=${rest:1}
          case "$c" in
            X|f|F|H|q|t|p)
              [ -n "$rest" ] || { rest=${1:-}; shift; }
              rest=${rest#=}
              case "$c" in
                X) [ "$(tr '[:lower:]' '[:upper:]' <<<"$rest")" = GET ] || { gh_read_refuse "only GET is allowed, got the method $rest"; return 2; } ;;
                f|F) gh_read_refuse "-$c makes gh api send a request other than GET"; return 2 ;;
              esac
              rest= ;;
          esac
        done ;;
    esac
  done
  return 0
}
gh_read_transient() {
  local t=$1
  [[ $t =~ HTTP\ 4[0-9][0-9]([^0-9]|$) ]] && return 1
  [[ $t =~ error\ connecting|connection\ reset|timeout|unexpected\ EOF|HTTP\ (500|502|503|504)([^0-9]|$) ]]
}
gh_read() {
  gh_read_check "$@" || return 2
  local d try=1 rc out err body pause=10
  d=$(mktemp -d) || { echo "gh_read: cannot make a temporary folder" >&2; return 1; }
  while :; do
    gh api "$@" >"$d/out" 2>"$d/err"; rc=$?
    if [ "$rc" -eq 0 ]; then
      cat "$d/out" || rc=1
      cat "$d/err" >&2
      rm -rf "$d"
      return "$rc"
    fi
    out=$(cat "$d/out"); err=$(cat "$d/err")
    if [ "$try" -ge 3 ] || ! gh_read_transient "$err"; then break; fi
    [ "$PIPELINE_TEST_FAST" = 1 ] || sleep "$pause"
    pause=30; try=$((try + 1))
  done
  body=$(printf '%s' "$out" | head -c 300)
  printf '%s\n' "${body:+$body }$err" >&2
  rm -rf "$d"
  return "$rc"
}
