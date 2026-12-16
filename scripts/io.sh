#!/bin/bash
# Usage: [PIPELINE_IO_TMP=<dir>] io.sh <script.sh> <args>...
#        [PIPELINE_IO_TMP=<dir>] io.sh --batch <script.sh> <args>... ';;' <script.sh> <args>...
# Runs one script from this folder between two marker lines, so the workflow reads the exit code from the text and not from an agent's words.
# Output over IO_LIMIT bytes goes to a new file in PIPELINE_IO_TMP, and the answer names the file. The Bash tool of Claude Code returns
# at most 30000 characters inline and saves the rest where the exit line is lost, so the answer must stay under that.
# The batch form runs the scripts in order, each between `pipeline-io: begin <i>/<n>` and `pipeline-io: exit <i>/<n> <code>`. A failed
# script does not stop the next ones, and the exit code of io.sh is 0 when every script ran. The batch as a whole must stay under the same
# inline limit, so bot-status.sh (a line that grows with the open threads) may print BATCH_STATUS_LIMIT bytes and the other scripts share
# BATCH_OTHERS_LIMIT bytes equally.
set -uo pipefail
IO_LIMIT=25000
BATCH_STATUS_LIMIT=12500
BATCH_OTHERS_LIMIT=12500
here=$(cd "$(dirname "$0")" && pwd)

valid_name() {
  [[ "$1" =~ ^[a-z-]+\.sh$ ]] && [ "$1" != "io.sh" ] && [ -f "$here/$1" ]
}

# Prints the output of one script, or names the file that holds it. Sets code to 70 when a large output could not be saved.
emit() {
  local out=$1 limit=$2 size file
  size=$(printf '%s' "$out" | wc -c | tr -d ' ')
  if [ "$size" -gt "$limit" ]; then
    file=""
    if [ -n "${PIPELINE_IO_TMP:-}" ]; then
      file=$(mktemp "$PIPELINE_IO_TMP/io-large.XXXXXX" 2>/dev/null) || file=""
    fi
    if [ -n "$file" ] && printf '%s\n' "$out" > "$file" 2>/dev/null; then
      echo "pipeline-io: large output, $size bytes, saved at $file"
    else
      echo "pipeline-io: could not write the output file: $size bytes were lost (PIPELINE_IO_TMP is unset or not writable)"
      [ "$code" -ne 0 ] || code=70
    fi
  else
    [ -z "$out" ] || printf '%s\n' "$out"
  fi
}

if [ "${1:-}" = "--batch" ]; then
  shift
  # Every step is checked before any script runs, so a bad step never leaves a half-run batch.
  refuse() {
    echo "pipeline-io: begin"
    echo "io.sh: $1" >&2
    echo "pipeline-io: exit 64"
    exit 64
  }
  total=0
  others=0
  first=1
  for a in "$@"; do
    if [ "$first" -eq 1 ]; then
      valid_name "$a" || refuse "no such script: $a"
      total=$((total + 1))
      [ "$a" = "bot-status.sh" ] || others=$((others + 1))
      first=0
    elif [ "$a" = ";;" ]; then
      first=1
    fi
  done
  [ "$total" -gt 0 ] && [ "$first" -eq 0 ] || refuse "empty step in the batch"
  share=$BATCH_OTHERS_LIMIT
  [ "$others" -le 1 ] || share=$((BATCH_OTHERS_LIMIT / others))
  i=0
  while [ $# -gt 0 ]; do
    i=$((i + 1))
    name=$1
    shift
    k=0
    for a in "$@"; do
      [ "$a" != ";;" ] || break
      k=$((k + 1))
    done
    echo "pipeline-io: begin $i/$total"
    out=$(bash "$here/$name" "${@:1:$k}" 2>&1)
    code=$?
    if [ "$name" = "bot-status.sh" ]; then emit "$out" "$BATCH_STATUS_LIMIT"; else emit "$out" "$share"; fi
    echo "pipeline-io: exit $i/$total $code"
    shift "$k"
    [ $# -eq 0 ] || shift
  done
  exit 0
fi

name=${1:-}
echo "pipeline-io: begin"
if ! [[ "$name" =~ ^[a-z-]+\.sh$ ]] || [ ! -f "$here/$name" ]; then
  echo "io.sh: no such script: $name" >&2
  echo "pipeline-io: exit 64"
  exit 64
fi
shift
out=$(bash "$here/$name" "$@" 2>&1)
code=$?
emit "$out" "$IO_LIMIT"
echo "pipeline-io: exit $code"
exit "$code"
