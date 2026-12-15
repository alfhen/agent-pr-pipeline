#!/bin/bash
# usage: bot-status.sh <owner/repo> <pr>
# Prints one JSON line: {"head", "approvedBy", "seenHead", "finishedOnHead", "pending", "openThreads", "reviewBodies", "threadRanks", "reviewIds", "reviewItems", "answered"}. approvedBy is the output of bot-approval.jq,
# the rule merge-pr.sh uses. seenHead lists the approving bots that looked at the head: their latest review
# is on the head, or their check run on the head has completed. finishedOnHead lists each configured bot (BOT_LOGINS), approved or not,
# whose latest review is on the head or whose own check run on the head completed with a conclusion other than skipped (a bot that reviews only on request has a skipped run on every PR). openThreads counts
# the inline threads a bot opened that have no reply of that bot or of the user from GET /user. pending lists the bot check runs on the head that have not completed:
# a bot posts its review body just before its check run completes. reviewBodies counts the bot reviews on the head whose
# body can hold a finding: not empty, and not a known no-finding text. A review whose id is in the second line of a trusted
# answer comment of the head, <!-- pipeline-reviews <id>,<id> -->, is not counted. The four last keys name the findings, for the answer step:
# threadRanks maps the id of each open bot thread to its rank word, reviewIds lists the reviews that reviewBodies counts, reviewItems lists
# {review, item, rank} for each item of those review bodies (bot-approval.jq --arg items 1), and answered lists each bot thread with a reply of
# the user from GET /user and each item of a review that a trusted answer comment of any head lists, as {source, id, item?, rank}. The rank word is the part before
# the first middle dot or bar of the first line of the comment that is no empty line and no HTML comment, with HTML tags and every other character than an ASCII
# letter taken out, cut at 20 characters. Only a login of BOT_LOGINS counts as a bot. Such a comment starts with <!-- pipeline-bot-answer head=<sha> --> and is by the account from GET /user (trusted-comment.jq). A comment with no such line lists no review. Times are not compared. Exits 1 when a GitHub read fails.
R=$1; pr=$2
source "$(dirname "$0")/gh-read.sh"
[ -n "$pr" ] || { echo "usage: bot-status.sh <owner/repo> <pr>"; exit 2; }
here=$(dirname "$0")
bots="${BOT_LOGINS:-coderabbitai[bot],gitar-bot[bot]}"
fail() { printf '\nbot-status: %s\n' "$1" >&2; exit 1; }
IFS=, read -ra logins <<<"$bots,"
for l in "${logins[@]}"; do
  [[ "$l" =~ ^[A-Za-z0-9-]+(\[bot\])?$ ]] || { echo "bot-status: BOT_LOGINS must be a comma-separated list of logins (letters, digits and hyphens, with or without the ending [bot]), got: $bots" >&2; exit 2; }
done

tmp=$(mktemp -d) || fail "cannot make a temporary folder"
trap 'rm -rf "$tmp"' EXIT

user=$(gh_read user --jq .login) || fail "cannot read GET /user"
[ -n "$user" ] || fail "GET /user returned no login"
pull=$(gh_read "repos/$R/pulls/$pr") || fail "cannot read the pull request"
head=$(jq -r .head.sha <<<"$pull") || fail "unexpected pull request answer"
gh_read --paginate "repos/$R/commits/$head/check-runs?per_page=100" >"$tmp/checks" || fail "cannot read the check runs"
gh_read --paginate "repos/$R/commits/$head/check-suites?per_page=100" >"$tmp/suites" || fail "cannot read the check suites"
gh_read --paginate "repos/$R/pulls/$pr/reviews?per_page=100" >"$tmp/reviews" || fail "cannot read the reviews"
gh_read --paginate "repos/$R/pulls/$pr/comments?per_page=100" >"$tmp/comments" || fail "cannot read the review comments"
gh_read --paginate "repos/$R/issues/$pr/comments?per_page=100" >"$tmp/issue-comments" || fail "cannot read the PR comments"

# The changed files are read only for the clean review, which is CodeRabbit's. null means they could not be read.
echo null >"$tmp/files"
case ",$bots," in *",coderabbitai[bot],"*) bash "$here/pr-files.sh" "$R" "$pr" >"$tmp/files" 2>/dev/null || echo null >"$tmp/files" ;; esac
# Files and --slurpfile, not --argjson: a busy PR passes the 128 KiB limit of one argument on Linux.
input=$(jq -n -c --arg head "$head" --argjson bots "$(jq -n -c --arg b "$bots" '$b | split(",")')" --arg user "$user" --slurpfile reviews "$tmp/reviews" --slurpfile comments "$tmp/comments" --slurpfile issue "$tmp/issue-comments" --slurpfile checks "$tmp/checks" --slurpfile suites "$tmp/suites" --slurpfile files "$tmp/files" \
  '{reviews: ($reviews | add // []), comments: ($comments | add // []), issueComments: ($issue | add // []), suites: [$suites[].check_suites[]], checks: [$checks[].check_runs[]], files: $files[0], head: $head, bots: $bots, user: $user}') || fail "cannot build the input"
approved=$(jq -c -f "$here/bot-approval.jq" <<<"$input") || fail "cannot judge the reviews"
seen=$(jq -c --argjson approved "$approved" '. as $in
  | [$approved[] | sub(" \\((answered|approved earlier|clean review)\\)$"; "") | . as $login
    | select(([$in.reviews[] | select(.user.login == $login)] | sort_by(.submitted_at) | last | .commit_id) == $in.head
        or ([$in.checks[] | select(.status == "completed" and (.app.slug // "") != "" and (.app.slug + "[bot]") == $login)] | length) > 0)]' <<<"$input") || fail "cannot judge which bots saw the head"
finished=$(jq -c '. as $in | [$in.bots[] | select(. != "") | . as $login
  | select(([$in.reviews[] | select(.user.login == $login)] | sort_by(.submitted_at) | last | .commit_id) == $in.head
      or ([$in.checks[] | select(.status == "completed" and .conclusion != "skipped" and (.app.slug // "") != "" and (.app.slug + "[bot]") == $login)] | length) > 0)]' <<<"$input") || fail "cannot judge which bots finished on the head"
rankdef='def rankWord: ([split("\n")[] | select(test("\\S") and (test("^\\s*<!--.*-->\\s*$") | not))] | first // "") | (split("·")[0] // "") | (split("|")[0] // "") | gsub("<[^>]*>"; "") | gsub("[^A-Za-z]"; "") | .[0:20];'
ranks=$(jq -c --arg user "$user" "$rankdef"' . as $in | def answered($t): any($in.comments[]; .in_reply_to_id == $t.id and (.user.login == $t.user.login or .user.login == $user));
  [.comments[] | select(.in_reply_to_id == null and (.user.login | IN($in.bots[])) and (answered(.) | not)) | {id, rank: (.body // "" | rankWord)}]' <<<"$input") || fail "cannot read the open threads"
open=$(jq 'length' <<<"$ranks") || fail "cannot count the threads"
threadRanks=$(jq -c 'map({key: (.id | tostring), value: .rank}) | from_entries' <<<"$ranks") || fail "cannot list the thread ranks"
answeredThreads=$(jq -c --arg user "$user" "$rankdef"' . as $in
  | [.comments[] | select(.in_reply_to_id == null and (.user.login | IN($in.bots[]))) | . as $t | select(any($in.comments[]; .in_reply_to_id == $t.id and .user.login == $user))
    | {source: "thread", id, rank: (.body // "" | rankWord)}]' <<<"$input") || fail "cannot list the answered threads"
pending=$(jq -c '. as $in | [.checks[] | select(.status != "completed" and (.app.slug // "") != "" and ((.app.slug + "[bot]") | IN($in.bots[]))) | .name]' <<<"$input") || fail "cannot list the running bot checks"
answered=$(jq -c --arg prefix "<!-- pipeline-bot-answer head=$head -->" --arg user "$user" --arg all 1 -f "$here/trusted-comment.jq" <<<"$(jq -c .issueComments <<<"$input")") || fail "cannot read the answer comments"
# For answered only, a marker of any head counts: a push after the answer moves the head past the reviews it read, and their items must stay on answered.
answeredAny=$(jq -c --arg prefix "<!-- pipeline-bot-answer head=" --arg user "$user" --arg all 1 -f "$here/trusted-comment.jq" <<<"$(jq -c .issueComments <<<"$input")") || fail "cannot read the answer comments"
# The no-finding rule and the listing of review ids are in review-request.jq. A review counts unless a trusted answer comment lists its id.
reviewList=$(jq -L "$here" --arg head "$head" --argjson answered "$answered" 'include "review-request";
  . as $in
  | listedReviewIds($answered) as $listed
  | [.reviews[] | select(.commit_id == $head and (.user.login | IN($in.bots[]))) | (.body // "" | stripComments) as $b
    | select(($b | length) > 0 and ($b | nofinding | not))
    | {id, listed: ((.id | tostring) as $id | $listed | index($id) != null)}]' <<<"$input") || fail "cannot count the review bodies"
bodies=$(jq '[.[] | select(.listed | not)] | length' <<<"$reviewList") || fail "cannot count the review bodies"
reviewIds=$(jq -c '[.[] | select(.listed | not) | .id]' <<<"$reviewList") || fail "cannot list the review ids"
listedAny=$(jq -L "$here" --argjson answered "$answeredAny" 'include "review-request";
  . as $in | listedReviewIds($answered) as $listed
  | [.reviews[] | select((.user.login | IN($in.bots[])) and ((.id | tostring) as $id | $listed | index($id) != null)) | .id]' <<<"$input") || fail "cannot list the answered reviews"
wanted=$(jq -c --argjson any "$listedAny" '[.[].id] + $any | unique' <<<"$reviewList") || fail "cannot list the review ids"
items=$(jq -c --arg items 1 --argjson ids "$wanted" -f "$here/bot-approval.jq" <<<"$input") || fail "cannot read the review items"
reviewItems=$(jq -c --argjson open "$reviewIds" '[.[] | select(.review as $r | $open | index($r))]' <<<"$items") || fail "cannot list the review items"
answeredItems=$(jq -c --argjson listed "$listedAny" '[.[] | select(.review as $r | $listed | index($r)) | {source: "review", id: .review, item, rank}]' <<<"$items") || fail "cannot list the answered review items"
answeredAll=$(jq -n -c --argjson a "$answeredThreads" --argjson b "$answeredItems" '$a + $b') || fail "cannot join the answered lists"
jq -n -c --arg head "$head" --argjson approved "$approved" --argjson seen "$seen" --argjson finished "$finished" --argjson pending "$pending" --argjson open "$open" --argjson bodies "$bodies" --argjson threadRanks "$threadRanks" --argjson reviewIds "$reviewIds" --argjson reviewItems "$reviewItems" --argjson answeredAll "$answeredAll" '{head: $head, approvedBy: $approved, seenHead: $seen, finishedOnHead: $finished, pending: $pending, openThreads: $open, reviewBodies: $bodies, threadRanks: $threadRanks, reviewIds: $reviewIds, reviewItems: $reviewItems, answered: $answeredAll}'
