# Plan for 0.12.0: cost and reliability

## Status (2026-12-12)

- Reviewed in five pipeline runs on 2026-12-12. The last run had one open finding, on the fixtures of three QA lines. It is fixed here, and no later run checked that fix. Nothing was built then.
- Built on release 0.11.1 (2e11ad6). Line numbers are from that base. Each Touches line names functions, sections and case titles, because line numbers move.
- Written from a triage of the open issues against the code, the pipeline ledger (196 merged PRs) and the transcripts of 2,091 pipeline agents.
- 2026-12-14: wave 1 is merged. AC (#975) and RH (#976) landed through the land script. The merge gate could not clear LC (#977), because rule A cannot read CodeRabbit's new review layout (#979), nor TF (#978), whose CodeRabbit run on the head was skipped. The maintainer merged both by hand. Entry NL, in a new wave 1b, fixes the gate before wave 2.

## Summary in plain words

This release makes a merged PR cheaper and removes stops that were false. Nine PRs in four waves. It adds no role. Cloud stages 2 to 4, the deletion of the local runner and releases made by CI move to 0.13.0.

Readers: the maintainer and the agents that build the entries.

## Goals this release serves

- Goal 4, cost: fewer tokens for each merged PR (AC, LC, BA, CR, IO).
- Goal 3, the maintainer's attention: fewer false stops, and fewer PRs that need a person for no reason (LC, RH, TF, NL, and VE for #914).
- Goal 2, quality: a bot finding that was declined in words gets a second look (BA), and a break check says what it proved (VE).
- Goal 5, speed matched to effort: a release PR and a later plan round get a smaller review (CR), and script reads share one agent (IO).
- Goal 7, automatic improvement, waits: releases made by CI and the cloud stages move to 0.13.0. `--hand-merged` is a stopgap until CI makes the release.

Goal 8 asks for a pipeline that is small enough to understand. The plan adds these things, and each one is named here: the kind `release`, the eval flag `stability`, the option `--hand-merged`, the batch form of `io.sh`, the review of declined bot findings, the result field `botFindings`, the no-push rule for minor-only bot reviews, the `plan conflict:` stop in the bot check, the required `findings` list of the bot answer, the lists `threadRanks`, `reviewIds` and `reviewItems` of `bot-status.sh`, the `--check` form of `land-commits.sh`, the stop `unknown kind`, the function `shaOf`, the round 2 reading rule for plan PRs, the reading rule for files over 600 lines and the reading of CodeRabbit's new review layout in rule A. All nine entries are work on the pipeline itself. The maintainer chose that scope. The gain is that later PRs in every repo cost less. No entry touches a non-goal.

## Findings

Cost is in weighted tokens: input 1, cache read 0.1, 5-minute cache write 1.25, 1-hour cache write 2, output 5.

| Finding | Issue | What is wrong |
| --- | --- | --- |
| The median merged PR costs 2.64M weighted tokens (87 PRs with token data). | | This is the baseline for goal 4. |
| Cache that expired between two turns cost 21.1M of 214.2M (9.9%), and 24% in the last six runs. | | The verifier waits on test runs longer than 5 minutes, then writes its whole history again. A 1-hour cache on the verifier saves about 11% of the last six runs. |
| The writers load about 30k tokens of tool schemas at each start. The estimate is 18.9M (8.8%). | | They carry every MCP server of the user, and use shell, files, skills and Context7. |
| The answer of `land-commits.sh` comes back changed. An agent altered the text in 4 of 8 diffs it copied. | #935 | The sum check refuses the answer, so a good land fix stops. |
| The land-fix check says `head moved` for a short sha. | #934 | The same commit in two lengths is not a move. |
| The stop `PR body not updated with the untested items` was false in 7 of 16 body edits. | | The check compares whole lines, and the reason text of an item changes in each run. |
| One bot-answer round costs 1.16M to 1.98M. | #924 | Each push draws a new bot review, often with minors only. PR SB of 0.11.1 had four rounds. |
| A bot finding that the answer agent declines gets no review. | #481 | A real regression can be declined in words. |
| Release PRs run the full review stack. | #916, #920 | Two reviewers, two architecture reviews and a minor pass found nothing. |
| 6 of 7 minor-pass revert agents had nothing to revert (0.58M). | #917 | A script can see that the head did not change. |
| `pipeline-io` started 1,096 times (12.2M). | #428, #882 | Script steps that run one after another each start an agent. |
| `release.sh` refused 0.11.1, because six PRs were merged by hand. | | The maintainer had to make the release outside the script. |
| Since 2026-12-02 (first seen on #960) CodeRabbit writes its review body in a new layout. Rule A reads none of it, so no review on the head clears a PR. | #979 | #977 and #978 could not land, and every later PR whose last review is in the new layout stops the same way. |

## Decisions

Taken by the maintainer on 2026-12-12:

- The scope is cost and reliability, in about eight PRs. NL (2026-12-14) makes it nine.
- The five writers (implementer, fixer, bot-answerer, docs-writer, land-fixer) keep shell, file tools, skills and Context7, and lose every other MCP server. QA keeps all its tools.
- `release.sh` accepts a PR that was merged by hand only when the maintainer names its number in the conversation.
- A reviewer checks each bot finding that the answer agent fixed or declined and that the bot ranked major or higher. Smaller findings are listed in the result.
- Agent answers are untrusted (threat model). Each entry checks the format of every agent value that reaches a command or a prompt in code the entry adds or changes. CR also covers the signed-off head of the minor pass. Older cases in other code are out of scope: they go into one issue for 0.13.0, which the main session files when this plan is merged, and they do not block an entry.
- These issues move to 0.13.0: #78, #86, #141, #397, #596, #832 and #76.

Taken by the maintainer on 2026-12-14:

- #979 gets its own entry, NL, in a wave of its own before wave 2. BA reads the same parser, so NL cannot share a wave with BA.
- #977 and #978 are merged by hand, and the release names both with `--hand-merged 977,978`.

Taken by the maintainer on 2026-12-04:

- #962: the sweep counts only attributes that change bytes.

Taken by the driving session, inside this plan (say before the merge to change one):

- **Minor-only bot reviews get no push.** When every open bot finding of a round is below major, and the PR is a plan PR or already has an answer comment of the pipeline, the answer agent answers in words and pushes nothing. A push would draw a new review for about 1.5M tokens. Each such finding is listed in the result. On a first answer round of a code PR the agent still fixes minors.
- **#915:** a new flag `stability` on an eval of kind `regression`, not a new kind. Regression evals already have no break check. The flag puts one line in the untested list, so a person merges a flake fix that nobody could prove.
- **#16:** from round 2 of a plan PR, the reviewer reads the fix commits and the open findings first, then does one pass over the rest with a higher bar.
- **`kind: 'release'`** is a third value next to `plan` and `docs`. It is for a PR that changes only version numbers, release text and the manifest.
- **#524:** only the reading rule is in this release. Splitting the large files moves to 0.13.0.
- **A 1-hour cache only for the verifier.** The measurement shows no gain for the reviewer, the tester and the fixer.

## Scope

In:

| Entry | Issues | Size |
| --- | --- | --- |
| AC: agent cost settings | #524 in part | S |
| LC: land-fix check and body sync | #934, #935 | M |
| RH: release script | | S |
| TF: tests and the sweep | #970, #962 | M |
| BA: bot answers | #481, #586 in part, #924, #967 | M |
| VE: verifier and evals | #899, #914, #915, #921 | M |
| CR: cheaper reviews | #16, #916, #917 in part, #920 | M |
| IO: batched script steps | #428, #882 | M |
| NL: CodeRabbit's new review layout | #979 | M |

Not in:

| Issue | Why it waits |
| --- | --- |
| Cloud stages 2 to 4, deletion of the local runner, releases made by CI | The maintainer chose cost and reliability for this release. They move to 0.13.0. |
| #78, #86, #141, #397, #596, #832, #76 | The maintainer moved them to 0.13.0. |
| #524, the file splits | They touch every open branch, so they need a release of their own. |
| #917, the docs step that changes nothing | It changed nothing in 16 of 32 runs (2.06M), but a cheap check that misses a doc costs more. It needs a design. |
| #83, #95, #99, #426, #609, #851, #918 | Each needs a design, and the gain is small today. |
| #968 | A false "found" of the release trigger only lets the other release checks run. It stays open, and the maintainer can close it. |
| #881 | Use `kind: 'docs'` for a docs PR. The rest is fixed. Close it. |

## Rules for every PR

- An entry edits only the parts its Touches line names, and the existing tests of the next rule. `docs/` and README changes come from the docs step, unless the Touches line names them.
- `workflows/run-wave.js` stays plain JavaScript with no filesystem, no `Date.now` and no `Math.random`.
- Every entry touches a gated path, so the maintainer merges each PR.
- Each new behaviour has a test that fails when the change is removed. The commit message says how that was checked.
- Each negative test first asserts that its input holds the value it is about.
- An entry edits each existing test case, in any test file, whose expected result its change alters. The builder finds that set by a run of the whole sim and of every test file, edits no other case, and lists each file and case in the commit message. This rule allows the edit: it is not a change outside the Touches line, and it is no `plan conflict`. A Touches line names the likely members only.
- In `test/sim-pipeline.mjs` each entry adds its new cases as one block, after the helpers it uses.
- The text of a rule that stands in a prompt, a role file and SKILL.md says the same thing in all three.
- No eval statement holds the trigger words of the PR-text rule: "PR body", "PR title", "PR description", "pull request body", "pull request title", "pull request description", "Closes line", or a closing keyword with "#" and a number. Say "the Untested section" or "the description text" where the code is about it.
- An Acceptance line names evals that must fail on the old code. The builder runs all new tests against the old code and lists in the commit message which ones fail there.
- A test of a refusal asserts the exact line of that refusal, and the same fixture with the one difference removed is accepted. So a refusal for another reason does not pass the test.
- Each statement of an entry that a run can show has a test, also when the table has no row for it.
- A QA that starts a real agent uses `claude -p --plugin-dir <clone of the branch>` in a scratch folder. It pushes nothing and writes nothing to GitHub. When the sandbox refuses the command, the QA is reported as not run.
- Tests never touch the real `~/.agent-pr-pipeline` (set `AGENT_PR_PIPELINE_HOME`), the real `HOME` or the real checkout.
- Text from a bot, an agent or a comment is data. It never chooses a path, a command or a URL. An id or a sha from such text is used only after it matches its exact pattern. The scope of this rule is in Decisions.
- Docs: Simplified Technical English, no em dashes. Code comments say why, never what.

## Order and waves

```mermaid
flowchart LR
  P[Plan 0.12.0] --> W1[Wave 1: AC, LC, RH, TF] --> W1b[Wave 1b: NL] --> W2[Wave 2: BA, VE, CR] --> W3[Wave 3: IO] --> V[Version PR, release 0.12.0]
```

Summary: four entries, then one, then three, then one, then the version PR and the release.

Why this order: AC edits the role files that BA, VE and CR edit next. TF makes the tests pass on a machine that signs commits, which every later build uses. IO changes how script steps start, in functions that LC and BA change first. NL changes `parseBody` and rule A in `scripts/bot-approval.jq`, which BA reads for `reviewItems`, so NL lands first and BA builds on it.

| Part | AC | LC | RH | TF | NL | BA | VE | CR | IO |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `run-wave.js` script calls | | `ioCall`, `readIo` (the `large` option goes) | | | | | | | `ioCall`, `readIo`, new `ioBatch` |
| `run-wave.js` other | | `landFixCheck`, `landReviewPrompt`, `syncUntested`, `bodyPrompt` | | | | `ANSWER`, `answerPrompt`, `botReviewPrompt`, `checkNewCode`, `botCheck`, `bots`, the result of `runPRSteps` | `EVALS`, `DISPUTE`, `evalsRules`, `evalsVerdict`, `verifyPrompt`, `verifyOutcome`, `sameEval`, `sameList` | run gates, `reviewPrompt`, `reviewLoop`, `minorPass`, `minorRestore` | init block, `checkVersion`, `checkRoles`, `preflightPrompt`, `PREFLIGHT`, `endFacts`, the answer branch of `runPRSteps` |
| `agents/` | `verifier`, the five writers, `reviewer`, `arch-reviewer` | | | | | `bot-answerer`, `land-fixer` | `verifier`, `evals-writer` | `reviewer` | `pipeline-io`, `goals-preflight` |
| `scripts/` | `token-report.sh` | `land-commits.sh` (`--check`, exit code) | `release.sh` | `cleanup.sh` | `bot-approval.jq` (rule A, `parseBody`) | `bot-status.sh` (id lists, `reviewItems`) | `recover-evals.sh` | | `io.sh` (batch) |
| SKILL.md | prompt-cache list, role table | land-fix part of step 11, body-edit part of step 9, two failure rows | release part | sweep part of step 12 | the rule A sentences of the bot gate | step 10 | steps 1 and 2 | steps 3 and 7, arguments | script steps, preflight |

## PRs

### Wave 1

**AC Agent cost settings.** Round cap 3. Touches: `agents/verifier.md` (front matter), `agents/implementer.md`, `agents/fixer.md`, `agents/bot-answerer.md`, `agents/docs-writer.md`, `agents/land-fixer.md` (front matter), `agents/reviewer.md`, `agents/arch-reviewer.md` (the reading rule, which the implementer and the fixer get too), `scripts/token-report.sh` (the row extraction and the role sum, which keep the 1-hour count in a field of its own, the three weight lines and the header), `skills/pr-pipeline/SKILL.md` (the prompt-cache list, the role table), `test/sim-pipeline.mjs` (cases "only the land fixer keeps a 1-hour cache" and "read-only agents have no edit tools, except pipeline-io with Write"), `test/reviewer-agent.test.mjs`, `test/token-report.test.mjs`. Gated: `agents/**`, `scripts/**`, `skills/**`.

Part of #524. It does not settle the issue.

- The verifier has `experimental: cacheTtl: 1h`, in the same form as the land fixer.
- Each of the five writers has `tools: Bash, Read, Edit, Write, Glob, Grep, Skill, mcp__context7__*` and keeps `disallowedTools: Agent`. The server is named `context7` in the maintainer's setup. SKILL.md says that a server with another name needs its own name in the entry, and that the agent works without it. This was tested on Claude Code 2.1.332 on 2026-12-12 with two stand-in servers: the agent could call the server `context7`, had no tool of the second server, also with tool search on, and started when neither server existed.
- QA has no `tools` line, as today.
- The reviewer, the architecture reviewer, the implementer and the fixer read a file over 600 lines by line range: the changed parts, the functions they call and the callers. The reviewer rule "Read the full diff and the touched files in full" becomes "Read the full diff, and each touched file in full when it has 600 lines or less". The reviewer still reads more of a large file when a finding needs it.
- `token-report.sh` prices a 1-hour cache write at 2 and a 5-minute write at 1.25. It reads `cache_creation.ephemeral_1h_input_tokens` into a row field `cacheWrite1h`, adds it up per role like the other counts, and counts the rest of `cache_creation_input_tokens` at 1.25.
- A usage record with no `cache_creation` object is priced as today.
- SKILL.md no longer says that every role but the land fixer stays inside 5 minutes.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| AC-1 | quality bar | Only the land fixer and the verifier keep a 1-hour cache. | The renamed sim case reads each role file. |
| AC-2 | quality bar | Each writer has exactly the eight tools, and QA has no tools line. | The sim case compares the sets. |
| AC-3 | behaviour | A transcript with 1,000 one-hour cache-write tokens and nothing else weighs 2,000. | `node --test test/token-report.test.mjs`; the old code gives 1,250. |
| AC-4 | regression | A transcript with no `cache_creation` object weighs the same as before. | Same file, with the fixed number in the test. |
| AC-5 | error path | A `cache_creation` object whose one-hour number is larger than the total never gives a negative 5-minute part. | Same file: the 5-minute part is 0. |

Acceptance: `node test/sim-pipeline.mjs` and `node --test test/token-report.test.mjs test/reviewer-agent.test.mjs` pass. AC-1, AC-2 and AC-3 fail on the old code: the verifier has no `cacheTtl`, the writers have no `tools` line, and the old price is 1,250.
QA: read-only. Run the branch's `scripts/token-report.sh` and the one on the default branch on the workflow output file and the transcript folder of a real earlier run on this machine, and report both totals per role. Expected: the land fixer weighs more when its transcripts hold 1-hour writes, and every role without them weighs the same. Then start the implementer and the verifier of the branch, each with a task that only asks for its list of tools and one `git --version`. Expected: both start, and the implementer has no MCP tool apart from Context7. Read the usage of the verifier's transcript: its cache writes are 1-hour writes. Then start the fixer, the bot-answerer, the docs-writer and the land-fixer of the branch the same way. Expected: each starts, and has no MCP tool apart from Context7. Start the reviewer and the architecture reviewer with a task that asks only for the first line of their reading rule and the tool list. Expected: the reviewer line holds `600 lines`.

**LC Land-fix check and body sync (#934, #935).** Round cap 3. Touches: `workflows/run-wave.js` (`landFixCheck`, `landReviewPrompt`, `readIo` and `ioCall` (the `large` option goes), `syncUntested`, `bodyPrompt`), `scripts/land-commits.sh` (the `--check` form, the `--base` option, the exit code for no code, the write check, the sum line goes), `skills/pr-pipeline/SKILL.md` (the land-fix sentences of step 11, the body-edit sentences of step 9, the failure rows of both stops), `test/land-commits.test.mjs`, `test/land-last-line.test.mjs`, `test/io-large.test.mjs`, `test/sim-pipeline.mjs` (the land-fix cases, the case with the stop `PR body not updated with the untested items`, new cases). Gated: `workflows/**`, `scripts/**`, `skills/**`.

- #935: no agent copies a diff any more. The land reviewer runs `land-commits.sh` itself, so the sum, the relay of the diff and the saved file of a large answer are not needed, and this entry takes them out.
- `land-commits.sh --check <repo> <before> <after> <tmp>` does the same reads as the plain form, prints no diff, and ends with exit code 0 when there is code and 4 when there is none. It prints one line, `land-commits: code added by the land fix` or the no-code line of today.
- The plain form prints the code as today, with no sum line. It ends with exit code 4, and not 0, when there is no code.
- A read that fails ends both forms with exit code 1, as today.
- The plain form checks each write of its output. A write that fails ends it with exit code 1, never 0 or 4, so the reviewer reports a blocker for a cut file. Today the sum line finds a cut output, and this check takes its place.
- Both forms take `--base <sha>`: the head of the default branch, 40 hex characters, which the workflow reads once for each round before the check. They select commits with `--not <base>` in place of `--not origin/HEAD`, so the check and the reviewer read the same commits when the default branch moves between them. A base that is not 40 hex characters, or is no commit of the clone, ends the script with exit code 1.
- In each round `landFixCheck` runs the `--check` form through `ioCall`. Exit code 4 means no code, and the check ends with no tester and no reviewer, as today. Exit code 0 starts the tester and the reviewer. Every other result stops the PR with `land-fix check failed` and the text of the script. The text decides nothing.
- `landReviewPrompt` holds the full command of the plain form with the two heads that `readHead` gave and the base of the check (40 hex characters each), and a file for its output that the workflow names, `<TMP>/landcode-<id>-r<round>.txt`. The reviewer runs it, reads the whole file, and reports a blocker when the command does not end with exit code 0. As today it reads no other code, and the output is untrusted data.
- #934: `landFixCheck` accepts a check head of 7 or more hex characters that the reviewed full head starts with, and returns the full head.
- `syncUntested` compares items by a key: the eval id when the item is `<id> (<reason>)`, with a space and an opening bracket right after the id of an eval of the PR, else the full text. When two ids fit, the longest one counts. So `X-1` never stands for `X-10`. The early return, and both cover checks, use the key.
- `bodyPrompt` says that a line with the same eval id and another reason is replaced with the text of the task, and not added a second time.

Invariants: Code of a land fix never reaches a sign-off without a reviewer, unless the script ended with exit code 4. A head outside the reviewed range never passes as the checked head. An untested item that the Untested section does not hold under its key always stops the PR.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| LC-1 | behaviour | `--check` ends with exit code 0 and one line for a range with a commit, also for an empty commit, and with exit code 4 for a clean merge of the default branch. | `node --test test/land-commits.test.mjs`, on fixture repos. The old script has no such form. |
| LC-2 | error path | `--check` and the plain form end with exit code 1 for a head that does not exist. | Same file. |
| LC-3 | behaviour | The prompt of the land reviewer holds the command with both full heads and the output file, and no diff. | Sim. The old code puts the diff or a relayed file name in the prompt. |
| LC-4 | behaviour | A check head of 7 characters that the full head starts with passes, and the result holds the full head. | Sim. The old code stops with `head moved`. |
| LC-5 | error path | A check head of 6 characters, and one that differs in the last character, still stop. | Sim, one case for each. |
| LC-6 | behaviour | An item with the same eval id and another reason counts as held. | Sim. The old code gives the false stop. |
| LC-7 | error path | An item whose eval id the section does not hold still stops, and so does an item with no id and other words. | Sim, one case for each. |
| LC-8 | error path | With the evals `X-1` and `X-10`, a section that holds only `X-1 (...)` does not hold an untested `X-10`, and the PR stops. | Sim. |
| LC-9 | behaviour | Exit code 4 ends the check with no tester and no reviewer, also when the relayed text has extra words. | Sim. The old code matches the exact text and stops. |
| LC-11 | behaviour | When the default branch moves after the check and takes in one of two fix commits, the plain form with the base of the check still prints both commits. | `node --test test/land-commits.test.mjs`, on a fixture repo. The old script prints one. |
| LC-12 | error path | The plain form with its standard output closed (`>&-`) ends with exit code 1 for a range with code. | `node --test test/land-commits.test.mjs`. The old script ends with 0. |
| LC-10 | error path | Exit code 1, exit code 70 and an answer with no marker each stop the PR with `land-fix check failed`, and no reviewer starts. | Sim, one case for each. |

Acceptance: `node test/sim-pipeline.mjs` and `node --test test/land-commits.test.mjs test/land-last-line.test.mjs test/io-large.test.mjs` pass, and LC-1, LC-3, LC-4, LC-6, LC-9, LC-11 and LC-12 fail on the old code for the reasons in the table.
QA: read-only. In the scratch folder make a repo with a default branch, and a work branch with two commits that add code and then a clean merge of the default branch. `LAND_COMMITS_REMOTE` names this repo in every step. (1) Run both forms of `land-commits.sh` for the two commits, for the merge alone, and with `<before>` equal to `<after>`. Expected: exit code 0 and the code, then 4 and 4, and no clone left in the folder. (2) A scratch script outside the checkout loads the branch's `workflows/run-wave.js` as `test/sim-pipeline.mjs` does. Its script hook runs the real `io.sh` for `land-commits.sh`, and answers `bot-status.sh` with a made-up line: the head before the land fix is the first commit of the work branch, and the head after it is the second. Agent answers are made up. Print the prompt of the land reviewer. (3) Start the real reviewer of the branch with that prompt. Expected: it runs the command, reads the file, and gives findings or none. (4) Give `syncUntested` the Untested section of a real merged PR with other reason texts. Expected: no stop. The edit that `bodyPrompt` asks for writes to GitHub, so no QA runs it.

**RH Release script: PRs merged by hand.** Round cap 3. Touches: `scripts/release.sh` (the usage, the argument loop, the commit loop), `test/release.test.mjs` (new cases), `skills/pr-pipeline/SKILL.md` (the release part), `AGENTS.md` (the release paragraph), `templates/AGENTS-section.md` (the same paragraph). Gated: `scripts/**`, `skills/**`, `AGENTS.md`, `templates/**`.

- The new option is `--hand-merged <n>[,<n>...]`. It names PRs that the maintainer said they merged by hand.
- A named PR with no merge-cleared comment by the account of `GET /user` passes when `merged_by.login` is the login of `GET /user` and `merged_by.type` is `User`. The script prints `ok: #<n> merged by hand, named by the maintainer`.
- The script reads `merged_by` with one more call for each named PR, `GET /repos/<repo>/pulls/<n>`, because the list of PRs of a commit has no such field. A failed read stops the script.
- A named PR that has a merge-cleared record for another head is refused, as today. The option covers a missing record only.
- A named PR with two records is refused, as today.
- A named PR that is not in the range since the last tag is refused, and the line names it.
- A list that is empty or holds something that is not a number gives the usage line and exit 2, before any GitHub call.
- With no option, the result is as today. After the list of missing records, the script prints one line with the numbers that have no record, and says that the maintainer must name them.
- Every other check stays: the default branch is green, `autoRelease` is true, the versions match.
- SKILL.md and AGENTS.md say that the session passes a number only when the maintainer named it in the conversation, and never takes it from the script's own list alone.

Invariants: No PR passes without a matching record unless its number was given. A number never overrides a record that exists.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| RH-1 | behaviour | A range with one PR that has no record releases when its number is given. | `node --test test/release.test.mjs`; the old code refuses the option. |
| RH-2 | error path | The same range without the number refuses, makes no write call and names the number. | Same file. |
| RH-3 | error path | A named PR with a record for another head refuses. | Same file. |
| RH-4 | error path | A named PR that another login merged refuses. The fixture differs only in the login. | Same file. |
| RH-5 | error path | A named PR that a `Bot` account with the same login merged refuses. The fixture differs only in the type. | Same file. |
| RH-6 | error path | `--hand-merged ""`, `--hand-merged 12,x` and a number outside the range refuse. | Same file. |
| RH-8 | error path | A failed read of a named PR stops the script, and no release is made. | Same file. |
| RH-7 | regression | A red default branch refuses also when the number is given. | Same file. |

Acceptance: `node --test test/release.test.mjs` passes, and RH-1 fails on the old code because the option is unknown.
QA: read-only. Run `scripts/release.sh --dry-run alfhen/agent-pr-pipeline 0.12.0` without the option, then with `--hand-merged` and the number of a real merged PR after the last tag (the plan PR, or a PR of wave 1) and report each line of both. Expected when that PR has no record: the first run lists it as missing, the second prints `merged by hand`. Expected when it has a record: both runs accept it. Then run the second command with the number of a PR from before the tag: it is refused as out of range. Every run ends with a refusal for the version, and makes no release.

**TF Tests and the sweep (#970, #962).** Round cap 3. Touches: `test/cloud-setup.test.mjs` (`ident`), `test/routine-guard.test.mjs` (both `git` helpers, `env`, the calls of `install.sh`), `test/land.test.mjs` (the git call near line 154), a new `test/git-config-isolation.test.mjs`, `scripts/cleanup.sh` (`converted_files`, the header), `test/cleanup-sweep.test.mjs` (the converted-files cases, new cases), `skills/pr-pipeline/SKILL.md` (the sweep sentences of step 12, and the `converted files` cause in the `KEPT` row of the failure table). Gated: `scripts/**`, `skills/**`.

- Every git call of the three test files runs with `GIT_CONFIG_GLOBAL=/dev/null` and `GIT_CONFIG_NOSYSTEM=1`, also the git calls that a script under test makes.
- `converted_files` keeps the attribute and `core.autocrlf` reads as a filter: they choose the candidate files. With `core.autocrlf` set to `true` or `input`, every regular file is a candidate.
- A candidate with a `filter` or a `working-tree-encoding` attribute always counts as converted. A filter driver is outside code, and its clean side need not undo its smudge side: a smudge-only filter can write `BANANA` for a stored `banana` while its clean side leaves `BANANA` as it is, so both ids below match while the bytes on disk differ from the blob. An encoding can lose a character on checkout: a stored UTF-8 `¥` becomes `\` under `CP932`, and `\` encodes back to itself.
- Any other candidate counts as not converted only when three ids are the same: `git hash-object` with filters and with `--no-filters` for the file on disk, and, for a tracked file, the blob id in the index (`git ls-files -s -z`). The two `hash-object` calls run with `--stdin-paths`, once for all candidates. So a file whose bytes on disk differ from the stored blob keeps the worktree, also when both `hash-object` ids match, for example a stored CRLF file under `text=auto` that was changed to LF on disk. A file that was edited in such a worktree also keeps it, as on the old code. An untracked candidate has no blob and needs only the two ids to match.
- A repo with `* text=auto` and files with LF line ends has no converted file, so the sweep can remove its clean worktree.
- A repo with LFS content therefore keeps its worktrees, as the decision of 2026-12-04 says. SKILL.md names it, and the comment that closes #962 does too.
- The `converted files` cause in the `KEPT` row of the SKILL.md failure table says today that `* text=auto` alone keeps a worktree "even when no byte would change". That is no longer true. The row keeps the LFS filter example, names CRLF line ends under `text=auto` as the case that still keeps the worktree, and drops `* text=auto` alone as an example. Step 12 gets the same correction where it gives the same example.
- A file with a filter driver, such as a file with LFS content, and a file that a built-in conversion changes, such as a file with CRLF line ends under `text=auto`, still keep the worktree.
- A symlink, a submodule and a tracked file that is deleted on disk are not candidates. Git does not convert them.
- A candidate whose path holds a newline or a carriage return, or starts with a double quote, keeps the worktree. `--stdin-paths` cannot name a newline, it reads a path that ends in a carriage return as another file, and it unquotes a path that starts with `"` (`"a"` hashes the file `a`), so it would read another file.
- A failed read, a failed filter, or two lists of different length keep the worktree.

Invariants: A worktree with a file whose bytes on disk differ from what Git stores for it is always kept. Every failed read keeps the worktree.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| TF-1 | regression | The three test files pass with a global git config that signs each commit with a command that fails. | The new test file starts `node --test --test-reporter=tap` on the three files with `GIT_CONFIG_GLOBAL` set to such a config. It deletes `NODE_TEST_CONTEXT` from the child env, because under the parent runner (`node --test test/*.test.mjs`) a child that inherits it exits 0 even when its tests fail. It asserts the counts of the child report: tests above 0 and fail 0, and does not rely on the exit code alone. On the old code 14 of 37 and 30 of 49 cases fail. The builder runs it under `node --test test/*.test.mjs` on the old code and sees it fail there. |
| TF-2 | behaviour | A clean, finished worktree of a repo with `* text=auto` and LF files is removed. | `node --test test/cleanup-sweep.test.mjs`; the old code prints `KEPT ... converted files`. |
| TF-3 | error path | The same repo with one CRLF file keeps the worktree. | Same file. The fixture differs only in the line ends. |
| TF-4 | error path | A clean filter that fails keeps the worktree. | Same file, with a required filter that exits 1. |
| TF-5 | regression | A filter that changes bytes keeps the worktree. | Same file, with a filter driver in the fixture. |
| TF-9 | error path | A smudge-only filter keeps the old worktree: the smudge side is `tr a-z A-Z`, the clean side is `cat`, and the stored file is `banana`. | Same file. The case first asserts that both ids of the file match, so it fails when the rule reads only the ids. |
| TF-10 | error path | A file with `working-tree-encoding=CP932` whose stored text holds `¥` keeps the old worktree. | Same file. The case first asserts that both ids of the file match. |
| TF-11 | error path | A stored CRLF file under `text=auto` whose bytes on disk were changed to LF keeps the old worktree. | Same file. The case first asserts that both `hash-object` ids match and that the blob id differs. |
| TF-6 | behaviour | `core.autocrlf=input` with LF files does not keep the worktree. | Same file. The old code keeps it. |
| TF-8 | error path | A candidate with a newline in its path, a candidate whose path ends in a carriage return (with a file of the name without it and other content next to it), a candidate whose path starts with a double quote (with a file `a` of the same content next to it), a `hash-object` call that fails, and two lists of different length each keep the worktree. | Same file, one case for each, with a fake `git` for the last two. The quote case first asserts that the path starts with `"`, and the carriage return case first asserts that the path ends in CR. |
| TF-7 | behaviour | A symlink, and a file deleted on disk, do not make the read fail. | Same file. |

Acceptance: `node --test test/cleanup-sweep.test.mjs test/cloud-setup.test.mjs test/routine-guard.test.mjs test/land.test.mjs` passes, with `test/git-config-isolation.test.mjs`, also when run through `node --test test/*.test.mjs` with a signing config exported in the shell, and TF-1, TF-2 and TF-6 fail on the old code. TF-9, TF-10 and TF-11 pass on the old code, which keeps every file with an attribute, and fail on a build that reads only the two ids.
QA: nothing is deleted. Precondition: `AGENT_PR_PIPELINE_HOME` is a new folder. Make a scratch clone of this repo. In it, put `* text=auto` in `.git/info/attributes`, and add a worktree named `wf_qa` under `.claude/worktrees/` on a branch whose tip is a commit of the default branch. Make it old enough for the sweep in the way the fixtures of `test/cleanup-sweep.test.mjs` do. Run `cleanup.sh sweep alfhen/agent-pr-pipeline <clone> --dry-run` with the script of the branch and with the script of the default branch, and report both. Expected: the old script keeps `wf_qa` with `converted files`, and the new one does not. After each change to the worktree below, make it old again in the same way, so the sweep does not stop at `changed in the last 24 hours`. Then give one tracked file of the worktree CRLF line ends: the new script keeps it. Restore that file and run the new script again: it does not keep `wf_qa`. The QA has no step for a name that starts with a double quote: no commit on GitHub holds such a name, and an unpushed commit keeps the worktree for another reason. TF-8 covers that case.

### Wave 1b

**NL CodeRabbit's new review layout (#979).** Round cap 3. Touches: `scripts/bot-approval.jq` (`frameComment`, `topRe`, new parts for the count line, the body pre-merge block and the outside-diff section, `parseBody`, the count-line tests of `ruleA`, `preMerge`), `test/clean-review.test.mjs` (new cases), new fixtures in `test/fixtures/clean-review/` (the real bodies named below), `skills/pr-pipeline/SKILL.md` (the rule A sentences of the bot gate). Gated: `scripts/**`, `skills/**`.

The new layout, first seen on #960 on 2026-12-02, and on these reviews: #975 review 6323728603, #976 reviews 6324173896 and 6324551396, #977 reviews 6327239494 and 6328015290. Its parts:

- A frame comment `<!-- actionable-findings-layout:v1 -->`, and a frame comment `<!-- actionable-inline:<64 hex> -->`.
- A count line `**N actionable comment(s) inline** · <sub><picture>...</picture></sub> k`, with one badge and count for each rank. The `alt` of the badge `img` is the rank word. A body with no inline finding has no count line.
- A body pre-merge block: `---`, a line `**Failed pre-merge checks (N)**` and N lines `` - `<Name> check` ``. The prompt fence then also has a `Failed pre-merge checks:` section.
- An outside-diff section `### Outside the diff (N)`: one `<details>` for each item, with a rank badge and the title in the summary, a `<div>` with the path and the lines, a `<div>` of text, a prompt block and a `cr-comment` marker.

Decisions:

- The new count line gives `n` as the old one does. The counts of the badges add up to N, and each badge rank is a rank word that `isRankMinor` reads. A badge above Minor is a problem of rule A, as an inline comment above Minor is today.
- A body pre-merge block needs a `pipeline-reviews` line of a trusted answer comment for the head that lists the review, with or without a count line. Its names are the same, in the same order, as the `- <Name> check:` items of the fence. This is stricter than the old layout with a count line, where the fence is not read, because the new layout shows the block in the body.
- The outside-diff section gives `out` items with the same fields as `outParse` (path, title, rank), so `nitProblems` and BA's `reviewItems` read them unchanged.
- The two frame comments are cut only in their exact form. Any other part of a new-layout body that this entry does not name keeps the refusal `has text outside the frame of a review`.
- The old layout keeps every result it has today.

Invariants:

- No body that rule A refused before NL clears after NL, unless it is in the new layout and every part of it is one this entry names.
- A body in either layout that has text outside the parts rule A reads is refused.
- For each count line, the review clears only with the same number of top-level inline comments of the bot on that review, each at Minor or below and each answered by the user.
- A failed pre-merge check in the body block, or in the fence of a new-layout body or of a body with no count line, never clears without a `pipeline-reviews` listing of the review. An old-layout body with a count line is unchanged: its fence is not read (fixture pr793 clears with no listing).

| Id | Kind | Eval | Check |
| --- | --- | --- | --- |
| NL-1 | behaviour | Review 6328015290 (pre-merge block only) clears when a trusted answer comment for the head lists it. | `node --test test/clean-review.test.mjs`, real body as fixture. |
| NL-2 | error path | The same fixture with no `pipeline-reviews` listing is refused with the line of the missing listing. | Same file. |
| NL-3 | behaviour | Review 6324173896 (count line 1, one Minor inline comment) clears when the inline comment has an answer of the user. | Same file. |
| NL-4 | error path | The same fixture with N set to 2, or with a badge count that does not add up to N, is refused. | Same file. |
| NL-5 | error path | The same fixture with the badge `alt` set to `Major` is refused with the above-Minor line. | Same file. |
| NL-6 | behaviour | Review 6327239494 (count line and a pre-merge block) clears only when both the inline answer and the listing are there. | Same file, three fixtures. |
| NL-7 | error path | A pre-merge block whose names differ from the fence items, or whose N differs from its lines, is refused. | Same file. |
| NL-8 | behaviour | Review 6323728603 (outside-diff section) gives two `out` items with the real paths and titles, and clears when the answer comment names each. | Same file. |
| NL-9 | error path | A new-layout body with one extra line of free text, or an `actionable-inline` marker that is not 64 hex, is refused with the outside-the-frame line. | Same file. |
| NL-10 | regression | Every old-layout fixture of `test/clean-review.test.mjs` and `test/bot-approval.test.mjs` gives the same result as before. | Both files. |

Acceptance: `node --test test/clean-review.test.mjs test/bot-approval.test.mjs` and `node test/sim-pipeline.mjs` pass, and NL-1, NL-3, NL-6 and NL-8 fail on the old code.
QA: read-only. For #975, #976, #977 and #978, run the branch's `scripts/bot-status.sh alfhen/agent-pr-pipeline <n>` and report `approvedBy`. Then a scratch script outside the checkout builds the input that `merge-pr.sh` builds, from real data, for six real reviews: the new-layout reviews 6323728603 (#975), 6324173896 (#976), 6327239494 and 6328015290 (#977), and two controls in the old layout, 6120198386 (#954, the last old-layout review of this repo, 2026-11-30) and 6087704298 (#925). For each one it makes that review the one bot review of its PR and sets its `commit_id` to the head, because rule A reads only reviews on the head. It keeps the real body and the real inline comments of that review. The script adds only these inputs, and the QA report lists each one: (1) for each inline comment, one reply by the user, whose text is the user's real reply on GitHub with `Note, not filed: ` put before it, because a real reply such as `Fixed in <sha>` is not an answer line; (2) one trusted answer comment with the `pipeline-reviews` listing of the review, which holds one `Note, not filed: <path> <title>` line for each outside-diff item, with the path and title of that item (two lines for 6323728603); (3) nothing else, so a request comment and a check run are as on the real PR. The script runs the branch's `bot-approval.jq` with `--arg why 1` on each input, and the same with the default branch's file, and reports both lines. Expected: for the four new-layout reviews the default file gives a line that names rule A (text outside the frame), and the branch gives no line that names rule A. For both controls the two lines are the same. For the real heads of #975, #976 and #978, run both files without changes: the lines are the same. Then run both files on the real head of #977, as the second check. Write nothing to GitHub.

### Wave 2

**BA Bot answers (#481, #586 in part, #924, #967).** Round cap 4. Touches: `workflows/run-wave.js` (`ANSWER`, `answerPrompt`, `botReviewPrompt`, a new `declinedPrompt` and its schema, the rank map, `checkNewCode`, `botCheck`, `bots`, the bot fields of the result in `runPRSteps`), `agents/bot-answerer.md`, `agents/land-fixer.md` (one rule), `scripts/bot-status.sh` (the id lists, `reviewItems`, `answered`), `scripts/bot-approval.jq` (only so that `bot-status.sh` can use `parseBody` and `itemBlocks`, as NL leaves them; the gate does not change), `skills/pr-pipeline/SKILL.md` (step 10, the result fields), `test/sim-pipeline.mjs` (the case that pins "words only gets no check", new cases), `test/wave-prompts.test.mjs` (new cases), `test/bot-approval.test.mjs`, `test/clean-review.test.mjs`, `test/release.test.mjs` (the key lists of the status line). Gated: `workflows/**`, `agents/**`, `skills/**`.

- #481: the answer agent must return `findings`: one row for each bot finding it handled, `{ source, id, title, rankText, action, reason }`. `source` is `thread` or `review`. `id` is the number of the thread's first comment or of the review. A review row also has `item`, the index of the item in the body that the script printed. `action` is `fixed`, `declined` or `none`, and `none` is only for a review with no finding of its own.
- `findings` is required. An answer without the list, or with no row for an open thread or an open review that the status script printed, stops the PR with `bot answer: <n> findings without a row`. `bot-status.sh` also prints `reviewIds`, the ids of the reviews with no answer, and `threadRanks`, a map from the id of each open thread to its rank word. The rank word is the part before the first `·` or `|` of the first line of the comment that is not empty and no HTML comment. HTML tags and every character that is no ASCII letter are taken out of it, and it is cut at 20 characters. The check compares sets, not counts: each id of the script needs a row with the same `source` and the same `id`. A row with an id the script did not print is ignored for the check and for the verdict call, and is logged. The ids come from the script, not from the agent.
- `bot-status.sh` also prints `reviewItems`: for each open review, the items of its body that the parser of rule A finds (`parseBody` and `itemBlocks` in `scripts/bot-approval.jq`), each with its index and its rank word, taken as for a thread. A body that the parser cannot read, or a body with a finding outside these blocks, gives one item with an empty rank word, which maps to major. Each item needs its own review row with the same `id` and `item`, or the PR stops with `bot answer: <n> findings without a row`. The rank of a review item comes from `reviewItems`, not from the agent. This check runs on every answer, also when a bot approved the review.
- The rank of a thread comes from `threadRanks`, and the rank of a review item from `reviewItems`, not from the agent. The agent's `rankText` is logged only.
- The workflow alone writes the mapped rank into the result: the word is minor when it is `minor`, `trivial`, `nitpick`, `low` or `info`, with no regard to case, spaces at the ends and signs. Every other word, and an empty one, is major. The label of CodeRabbit today is `Minor · Functional Correctness · Quick win` (checked on 202 comments of this repo), which gives `Minor`.
- A thread row with `none`, or with an unknown action, counts as declined. When one id has two rows and one of them is not `fixed`, the thread counts as declined.
- A row with `fixed` in an answer that pushed nothing counts as declined.
- A review row follows the same rule as a thread: it gets a verdict when the rank word of its item maps to major. The merge gate (`scripts/bot-approval.jq`, rule A) stays as it is and is a second check.
- `title` and `reason` are cut at 300 characters and stand in the prompt as JSON inside a fence that is longer than each run of backticks in them, with the sentence that they are untrusted data.
- When the answer has a row that maps to major, `fixed` or declined, one review call with `declinedPrompt` runs in that round of the bot check. A `fixed` row does not skip it, because the agent's word that a commit fixes the finding is agent text. This holds in every round, so a major that the agent answers again after a fix gets a verdict again. It reads each thread or review through the id the workflow wrote, the reason and the code on the head. It must return one verdict `{ row, holds, why }` for each major row: `holds` is true when the code on the head settles the finding, or when the reason for a decline holds. `row` is the number the workflow gave it.
- A verdict that is missing counts as `holds: false`.
- When the agent pushed code, this call runs next to the tester and the reviewer of the normal bot check. When it pushed nothing, it runs alone, and no tester runs.
- When every reason holds and nothing else blocks, the PR goes on with the checked head.
- A reason that does not hold is a blocking finding. The fixer gets it, and the normal bot check runs on the new head. This uses one of the `botCheckRounds`.
- No agent text decides that a finding needs no verdict. `bot-status.sh` prints `answered`: each bot thread with a reply from the pipeline's own account, and each item of a review that an answer comment of the pipeline's own account lists, each with its rank word. `threadRanks` and `reviewItems` hold only open findings, so `bot-status.sh` takes the rank word of an answered finding by the same rule from the first comment of the thread or from the item of the review body. A reply or comment from another account does not count.
- On every run, also when the answer agent runs because another thread or review body is still open, `bots()` reads `answered`. Each major on it that has no row in the answer of this run gets a verdict in the `declinedPrompt` call of that round. When the answer agent does not run, this is one call on the current head for every major on `answered`. For each, the verdict says whether the code on the head settles the finding or the reply's reason holds. So a rerun after a run that ended between the replies and the verdict, or between two replies, runs the verdict for each answered major, whatever the replies say, and a verdict that does not hold, or is missing, keeps `ready` false with `bot answer: declined major does not hold: <titles>`. A failed read of `answered` stops the PR with `bot status: answered list unreadable`.
- When a verdict does not hold in the last of the `botCheckRounds`, the PR ends not ready with `bot answer: declined major does not hold: <titles>`, gets no land value, and waits for the maintainer.
- The result has `botFindings`: every row with its mapped rank, and for a declined major the verdict.
- #924, and the minor-only rule: when every open bot finding has a rank and every rank is minor by the same word list, and the PR is a plan PR or has an earlier `pipeline-bot-answer` comment by the pipeline's own account, the agent pushes nothing. It answers each thread, and gives each item of a review body its answer line. A comment by another account does not count.
- The minor-only rule does not change the gate. A round with no push does not clear the PR by itself: the land step asks for a clean review of the same head (`land-wave.sh --review`, rule 4 of `bot-approval.jq`). When that review raises an item again, the next answer round of that head is not minor-only: the agent fixes and pushes, as today, and the bot clears the new head by rule 3 or rule 4. The agent finds this round by a `pipeline-bot-answer` comment of the pipeline's own account whose marker names the same head. So the rule saves at most one push for each head.
- On the first answer round of a code or docs PR, the agent fixes minors as today.
- #586, bot part: the bot check asks the reviewer to check each commit after sign-off against the decisions of the plan, with the paragraph the architecture review uses. The paragraph stands in one constant. The land-fix check is not changed beyond the one rule in `agents/land-fixer.md`: its reviewer reads only the land-commits file and not the repo, so it cannot check plan decisions. #586 stays open for the land-fix check, and the `plan conflict:` stop there needs a later design.
- A finding whose title starts with `plan conflict:` stops `checkNewCode` with `needs human: plan conflict` and the `conflict` text, before any fixer runs. This holds for the bot check only (the tag `bots`), not for the land-fix check, which uses the same function. A plan PR does not stop there: its fixer edits the plan, as in the main loop.
- `agents/bot-answerer.md` and `agents/land-fixer.md` hold the rule of the fixer: never add a mechanism that the plan decided against.
- `bots()` checks `status.head` against `^[0-9a-f]{40}$` before any use, also when it passes the prefix test against the tester head. Otherwise it stops with `bot status: head not a sha`. The value never reaches `git checkout`, `ownCommitsRule`, `answerPrompt` or `botReviewPrompt` unchecked.
- #967: the answer marker names the head whose reviews step 3 read. When a later head check accepts another head before the agent has made a commit, the agent reads the reviews again for that head. `answerPrompt` and `agents/bot-answerer.md` say it in the same words.

Invariants: A row that maps to major, `fixed` or declined, never reaches `ready: true` without a verdict that holds, also on a rerun with no open thread or review body. An open thread or an open review with no row stops the PR. An item of a review body that the script printed and that has no row stops the PR, also when the bot approved the review. The rank in the result comes only from the workflow, and a text the workflow does not know is major. The agent uses the same word list only to decide if it pushes.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| BA-1 | behaviour | A declined major with no push gives one review call, no tester, and `ready` when the verdict holds. | Sim. The old code starts no reviewer. |
| BA-2 | behaviour | A declined major whose verdict does not hold starts the fixer, then the tester and the reviewer. | Sim. |
| BA-3 | regression | A declined minor with no push starts no reviewer. | Sim. |
| BA-4 | behaviour | The result lists each row with its mapped rank. | Sim. |
| BA-5 | error path | An empty rank word, `Quality` and `Major` map to major. `Minor` and ` minor ` map to minor. | Sim, one case for each. |
| BA-14 | behaviour | `bot-status.sh` gives `Minor` for a comment with the real CodeRabbit first line, and `Major` for one with a major line. A status line of 300 open threads is under 12500 bytes. | `node --test test/bot-approval.test.mjs`, with the text of a real comment. |
| BA-17 | error path | A review body with two items, one of them major, and one row for the review stops the PR with `bot answer: 1 findings without a row`. A body that the parser cannot read gives one major item. Both hold when the review is `APPROVED`. | Sim, one case for each, with the text of a real CodeRabbit review body. The old code accepts the answer. |
| BA-15 | error path | A major thread whose only row says `none`, and one with a `fixed` row and a `declined` row, each get a verdict call, and `ready` stays false when the verdict does not hold. | Sim, one case for each. |
| BA-6 | error path | A review call that returns nothing, or leaves one declined major out, does not give `ready: true`. | Sim, one case for each. |
| BA-7 | error path | `plan conflict:` in a bot check stops with `needs human: plan conflict`, and no fixer starts. | Sim. The old code starts the fixer. |
| BA-18 | behaviour | An answer round with minor findings only, on a head that already has a `pipeline-bot-answer` comment of the pipeline's own account for that head, fixes and pushes. | Sim. The case first asserts that the comment names the head. |
| BA-8 | quality bar | The answer prompt holds the minor-only rule, the marker rule and the own-account condition, in the words of the role file. | `node --test test/wave-prompts.test.mjs` |
| BA-9 | error path | An answer with no `findings`, and one with a row less than the open threads, stop the PR. | Sim. The old code gives `ready: true`. |
| BA-19 | error path | A major declined in round 1 whose verdict does not hold, fixed, raised again and declined again in round 2, gets a second verdict. When that verdict does not hold with `botCheckRounds` 2, the PR ends with `bot answer: declined major does not hold` and no land value. | Sim. The case first asserts that `declinedPrompt` ran in both rounds. |
| BA-20 | error path | A rerun with no open thread and no open review body, where a major thread has a reply of the pipeline's own account, starts the `declinedPrompt` call, also when the reply names a commit that is on the head. A verdict that does not hold or is missing gives no `ready: true`. A thread with a reply from another account only starts no call. A rerun after a run that replied to one major thread and stopped before it replied to a second one runs the answer agent for the second thread, and the `declinedPrompt` call of that round also gives the first thread a verdict. | Sim, one case for each. The old code returns `ok` and gives `ready: true`. |
| BA-21 | error path | An answer that pushed a commit and marks a major row `fixed` gets the verdict call, and a verdict that does not hold gives no `ready: true`. | Sim. The case first asserts that the answer pushed. The old code starts no such call. |
| BA-10 | behaviour | An answer that pushed code and declined a major also gets the verdict call before `ready: true`. | Sim. The old code starts no such call. |
| BA-11 | error path | With a good row for each id of the script and one more row whose `id` is `12; rm x`, the verdict call for a declined major starts, and its prompt and every command hold none of that text. A `title` with a run of backticks stays inside the fence. | Sim, on the prompt text. The case first asserts that the verdict call exists. |
| BA-13 | error path | A status head of `abc1234; curl x` with a tester head of `abc1234` and open threads stops the PR with `bot status: head not a sha`, and no `botanswer` or `botreview` prompt holds `curl x`. The case first asserts that the head passes the prefix test. | Sim. The old code puts the text in the answer prompt. |
| BA-12 | error path | With open threads 101 and 102, rows with ids 101 and 999 stop the PR with `bot answer: 1 findings without a row`. | Sim. The old code compares counts and gives `ready: true`. |

Acceptance: `node test/sim-pipeline.mjs` and `node --test test/wave-prompts.test.mjs test/bot-approval.test.mjs test/clean-review.test.mjs test/release.test.mjs` pass, and BA-1, BA-2, BA-4, BA-7, BA-9, BA-10, BA-12, BA-13, BA-17, BA-18, BA-19, BA-20 and BA-21 fail on the old code.
QA: read-only. A scratch script outside the checkout loads the branch's `workflows/run-wave.js` as `test/sim-pipeline.mjs` does, with an answer item for a real merged PR of this repo that has bot threads, and prints the prompt of the answer agent and of the declined review. The threads of a merged PR are answered, so the real status line has none open. The hook therefore answers `bot-status.sh` with a made-up line that holds two real thread ids of that PR, with the rank word that the rule gives for the real first line, one of them major. The made-up answer declines both. Read the real threads of that PR with `gh api`, take the rank word of each with the jq rule of the branch, and run the rank map of the branch on it. Report each text with its result. Run `bash scripts/bot-status.sh alfhen/agent-pr-pipeline <n>` of the branch for that PR and for an open PR with an open bot thread when there is one. Compare the ids of `threadRanks` and `reviewIds` with the ids that `gh api` gives for the same rule, and report both, also when a list is empty. Then start the real reviewer of the branch with the prompt of `declinedPrompt` for two real threads of that merged PR, and report its verdicts. Expected: one verdict for each. Start the real `bot-answerer` with a task that only asks for the `findings` rows of that PR, and that posts and pushes nothing, and compare the ids with the threads. Then start the real `bot-answerer` and `land-fixer` agents of the branch, each with a task that only asks for the line of its role file about a mechanism the plan decided against, and for `git --version`. Expected: both start and quote the rule. Write nothing to GitHub.

**VE Verifier and evals (#899, #914, #915, #921).** Round cap 3. Touches: `workflows/run-wave.js` (`EVALS`, `DISPUTE`, `evalsRules`, `evalsVerdict`, `verifyPrompt`, `verifyOutcome`, `sameEval`, `sameList`), `scripts/recover-evals.sh` (the comparison of an eval), `agents/verifier.md`, `agents/evals-writer.md`, `skills/pr-pipeline/SKILL.md` (steps 1 and 2), `templates/plan.md` (the Evals note), `test/break-check-rule.test.mjs`, `test/evals-writer-rubric.test.mjs`, `test/verifier-agent.test.mjs`, `test/recover-evals.test.mjs`, `test/sim-pipeline.mjs` (new cases). Gated: `workflows/**`, `scripts/**`, `agents/**`, `skills/**`, `templates/**`.

- #899: the verifier never gives `not-applicable` for an eval of kind `behaviour` or `error path`. The two exceptions stay: a PR that changes tests only, and a subject in a test file. A guard that exists only because of the change is taken out with the change, and then its test fails: that is `fails-without-change`.
- #914: when the check of an eval is a command or a script and no test file ran it, the verifier runs that same check without the change. A result that breaks what the eval says is `fails-without-change`, under the same rule for load, import, syntax, missing-file and exit 127 errors.
- The cause `no test for the eval` is only for a check that is neither a command nor a test.
- #915: an eval can have `stability: true`. The flag is valid only with the kind `regression`. The list is refused with `eval <id> has stability and is not a regression` for any other kind.
- The evals writer sets the flag for a claim that a flaky test is stable now. The check names the number of runs.
- A `stability` eval that passes adds `<id> (flake fix not proven: the test passed every run, but it also never failed here before the fix)` to the untested items, so a person merges the PR. One that fails is a major finding, as today.
- The flag survives a dispute, a record, a resume and a given list. Two evals that differ only in the flag are not the same eval, also in `recover-evals.sh`: a dispute that changes only the flag makes the old verifier result stale.
- #921: for an entry that changes how items are paired, matched or compared, the writer adds an eval for equal inputs and one for a partly paired rest, up front. The evals check asks for both.

Invariants: Outside the two exceptions of #899, no `behaviour` or `error path` eval leaves the untested list without a run that failed when the change was out. A `stability` flag never takes the break check away from a `behaviour` or `error path` eval.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| VE-1 | behaviour | A `stability` eval that passes is an untested item, and the PR gets no `:auto`. | Sim. The old code drops the flag. |
| VE-2 | error path | A list with `stability` on a `behaviour` eval is refused with the text above. | Sim. |
| VE-3 | behaviour | The flag is in the list after a dispute that keeps the eval, and after a resume. | Sim. |
| VE-4 | regression | `not-applicable` for an `error path` eval outside the two exceptions is an untested item. | Sim. |
| VE-6 | behaviour | `recover-evals.sh` gives no old verifier result for an eval whose flag a dispute changed. | `node --test test/recover-evals.test.mjs`; the old script gives the old result. |
| VE-5 | quality bar | The script-check rule, the guard rule and the pairing rule stand in the prompt, the role file and SKILL.md. | `node --test test/break-check-rule.test.mjs test/evals-writer-rubric.test.mjs test/verifier-agent.test.mjs` |

Acceptance: `node test/sim-pipeline.mjs` and the test files of the table pass, and VE-1, VE-2, VE-3 and VE-6 fail on the old code.
QA: nothing is pushed. First, make a local bare clone of this repo, and in it a work branch with one commit that adds a small script. A scratch script prints the real prompt of `verifyPrompt` for that branch, with one `behaviour` eval whose check runs the script and which has no test file. In the printed prompt, put the path of the bare clone in place of the GitHub address in step 1. Start the verifier of the branch with it. Report its `breakCheck` and `breakWhy`. Expected: `fails-without-change`, because the missing file is one the change adds. Do the same with a commit that changes one line of a script that exists so that it prints another word, and an eval whose check runs the script and asserts the new word. Expected: `fails-without-change` again, and never `not-applicable`. Then start the evals writer of the branch with the real prompt of `evalsPrompt` for a made-up entry on this repo that says a named test file is stable now. Report the list. Expected: one `regression` eval with `stability: true` and a number of runs. A command that cannot run is reported as not run. Last, run `bash scripts/recover-evals.sh` of the branch (read-only) on the transcript folder of a real earlier run on this machine that holds an evals answer and a dispute, once as it is and once with a dispute whose eval differs only in the `stability` flag. Report both lists. Expected: the second run does not count the two as the same eval.

**CR Cheaper reviews (#16, #916, #920).** Round cap 3. Touches: `workflows/run-wave.js` (the run gates `reviewStep` to `archRuns`, `evalsRuns`, `reviewPrompt`, `reviewLoop` (the head of the last round), `minorPass`, `minorRestore`, `restoredHead`, a new `shaOf`, the assignments of `loop.headSha` in `runPRSteps`), `agents/reviewer.md` (the plan-PR rules, the release rule), `skills/pr-pipeline/SKILL.md` (steps 3 and 7, the `kind` argument, the release part), `test/sim-pipeline.mjs` (the `#minorsame` default of the mock, the minor-pass cases that expect `minorrevert`, new cases), `test/reviewer-agent.test.mjs`. Gated: `workflows/**`, `agents/**`, `skills/**`.

It also settles the first half of #917 (the revert agent). The second half waits.

- `kind: 'release'` runs no evals writer, no architecture review, no product review, no QA, no docs step and no minor pass. It runs the tester and one reviewer in each round, the opener and the bot step.
- The reviewer of a release PR runs on the model and effort of a code review (`reviewStep` gives `STEPS.review`) and gets one more rule: a change that is not a version number, release text or the manifest is a blocker, because no other review reads it.
- The path gate and the merge-safety step run for a release PR as for a code PR.
- A `kind` that is given and is not `code`, `plan`, `docs` or `release` stops the PR with `unknown kind: <value>`, and no agent starts for it.
- #16: from round 2 of a plan PR, the prompt names the head that the last round reviewed. The reviewer reads `git diff <that head>..HEAD` and the open findings first. Then it does one pass over the rest, with at most 20 tool calls. When the calls are used up, it stops reading and says in the summary which parts it did not read again. It reports a new finding on unchanged text only when a builder would build the wrong thing or could not meet an Acceptance line.
- The named head goes into the prompt only when it matches `^[0-9a-f]{7,40}$`. Otherwise it counts as unknown. The text comes from an agent answer, so it is data and never reaches a command as it is.
- When the last head is unknown, the prompt is as today.
- The workflow cannot see the reviewer's clone, so the prompt says what to do when `git diff <that head>..HEAD` fails, for example because the head is not in the clone: the reviewer reviews the whole plan as in round 1 and says in the summary that the diff could not be read.
- The text of round 2 is only for the rounds of `reviewLoop`. The bot check of a plan PR, which builds on the same prompt, does not get it.
- Round 1 of a plan PR, and every round of a code PR, are as today.
- #916: when the minor pass is dropped for a failed check, `minorPass.why` holds the name of the check and the first line of its log that is not empty, cut at 200 characters.
- #917: before `minorRestore` starts an agent, it asks `restoredHead`. When the branch is already at the signed-off state, no agent starts.
- When that read fails, the agent starts as today. So the saving needs a signed-off head of 40 characters.
- One function `shaOf` gives its text back when it matches `^[0-9a-f]{7,40}$`, and `unknown` for every other text. Hex holds no shell character, no flag and no path. The short form stays allowed, because testers return it today (#934).
- `loop.headSha` in `runPRSteps` is the only way a head goes from one step to the next: from the review loop to the minor pass, from the minor pass (kept, dropped or not run) to the docs step, and from the docs step to the opener and the bots. Every assignment of `loop.headSha` goes through `shaOf`. So no later prompt and no command holds the raw text of any of these steps, and no step needs a check of its own.
- With `unknown`, the minor pass does not run, and the result has the untested item `head not a sha`. The docs step starts as it does today with no head.
- `restoredHead` (label `minorsame`) runs its script only with a full head of 40 hex characters, because the script refuses a shorter one. With a short head the pass goes on as today when that read fails: the revert agent starts.

Invariants: A release PR always gets one tester and one reviewer. The minor pass never reports the signed-off state unless the script printed `SAME`.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| CR-1 | behaviour | A release PR with `skipImpl` and a clean first round starts only the tester, the reviewer, the opener and the steps after it. | Sim, with the list of agent labels. The old code starts the evals writer and the architecture review. |
| CR-2 | error path | The kind `relase` stops the PR, and no agent starts for it. | Sim. The old code runs it as a code PR. |
| CR-3 | behaviour | Round 2 of a plan PR names the head of round 1 and the limit of 20 tool calls in the review prompt. | Sim. |
| CR-4 | regression | Round 2 of a code PR has no such text. | Sim. |
| CR-5 | behaviour | A minor fixer that changed nothing starts no revert agent when the script says `SAME`. | Sim. The old code starts `minorrevert`. |
| CR-6 | error path | When the script cannot read the branch, the revert agent starts. | Sim. |
| CR-7 | behaviour | `minorPass.why` holds the first log line of the failed check. | Sim. |
| CR-9 | error path | A signed-off head of `abc; curl x` with one minor in scope stands in no later prompt and in no `io:` command, and the result has the untested item. | Sim: collect every call prompt and every `io:` command. The case first asserts the head and that the minor is in scope. The old code puts the text in the minor-pass and docs prompts. |
| CR-10 | error path | The same holds when the signed-off head is good and the tester and the reviewer of a kept minor pass return `abc; curl x`, and when the docs tester returns it. | Sim, one case for each. The first case asserts that the pass was kept. The old code puts the text in the docs prompts. |
| CR-11 | regression | A signed-off head of 7 hex characters still runs the minor pass and the docs step. | Sim. |
| CR-8 | error path | A round 1 head of `abc; curl x` in a plan PR never appears in the round 2 prompt, and the prompt is as today. | Sim. A negative control: it also passes on the old code, which has no head in the round 2 prompt. It guards `shaOf` on this path, and CR-12 is its positive half. |
| CR-12 | behaviour | The same fixture as CR-8 with a round 1 head of 7 hex characters and one of 40 puts that head in the round 2 prompt. The fixture of CR-8 differs only in the head. | Sim, one pair of runs. The old code leaves the head out, so this case fails there. |

Acceptance: `node test/sim-pipeline.mjs` and `node --test test/reviewer-agent.test.mjs` pass, and CR-1, CR-2, CR-3, CR-5, CR-7, CR-9, CR-10 and CR-12 fail on the old code. CR-8 is a negative control and passes on both.
QA: read-only. A scratch script outside the checkout loads the branch's `workflows/run-wave.js` as `test/sim-pipeline.mjs` does, and runs two items: the version PR of 0.11.1 (its real branch name and notes, `kind: 'release'`), and `docs/plan-0.11.1.md` of the default branch as a plan PR with a blocker in round 1. Report the agent labels of the first and the round 2 review prompt of the second. Then start the real `reviewer` agent of the branch with that round 2 prompt in a scratch clone of the default branch, with a task that stops after the list of what it would read first and its call limit. Expected: it names the diff from the round 1 head and the limit of 20 tool calls. Last, run `minorRestore` through the same script with a hook that runs the real `gate-files.sh --same`, for a real branch of this repo and its full head. Expected: `SAME`, and no revert agent. With the full sha of another commit, the revert agent starts (a mock, which pushes nothing). No role file of the entry other than the reviewer changes.

### Wave 3

**IO Batched script steps (#428, #882).** Round cap 4. Touches: `scripts/io.sh` (the batch form), `workflows/run-wave.js` (`ioCall`, `readIo`, a new `ioBatch`, the init block, `checkVersion`, `checkRoles`, `preflightPrompt`, `PREFLIGHT`, the last `parallel` of the preflight, `endFacts`, the `landFix` and `answer` branch of `runPRSteps`, `bots` (a status that was read already)), `agents/pipeline-io.md`, `agents/goals-preflight.md` (not its release line), `skills/pr-pipeline/SKILL.md` (the script steps, the preflight, the host hook), `test/io.test.mjs`, `test/io-large.test.mjs`, `test/role-files.test.mjs`, `test/sim-pipeline.mjs` (the cases that list `io:` labels, new cases). Gated: `workflows/**`, `scripts/**`, `agents/**`, `skills/**`.

- `io.sh --batch <script> <args>... ';;' <script> <args>...` runs the scripts in order, each between its own markers: `pipeline-io: begin <i>/<n>` and `pipeline-io: exit <i>/<n> <code>`.
- A script that fails does not stop the next ones. The exit code of `io.sh --batch` is 0 when every script ran, and the workflow reads the codes from the markers only.
- In a batch, `bot-status.sh` may print 12500 bytes, and the other scripts share the other 12500 equally. Each other script may print 12500 divided by their number. More goes to a file, as today.
- No batch caller reads a saved file. 12500 bytes hold the status line of about 300 open threads. When the output of any script of a batch went to a file, the workflow runs that script once more in a call of its own, with the limit of 25000 that a single call has today, and uses that answer. This holds for the status line, the CI check names and every other script of a batch. A head that the second call reads must equal the head of the batch, or the step stops with `head moved while reading`. Only an output over 25000 fails as today. So the batch never fails a read that the old code makes.
- A script name that is not a file of the folder refuses the whole batch with exit 64, before any script runs. An empty step does too.
- `ioBatch` returns one result for each script, in the form `ioCall` returns.
- When a marker is missing, stands twice or has another count, every result of the batch is a failed call (exit code -1).
- A call with one script keeps its form and its markers.
- These steps become one agent each: (1) `init` and the version check at the start of a wave; (2) the CI check names, the PR head, the branch head and the bot status at the start of an answer run with `botWaitMinutes` 0; (3) the branch head, the bot status and the CI state at the end of an answer run; (4) the bot status and the CI state at the end of every other run; (5) the CI check names and the PR head at the start of a land fix.
- Every script of a batch only reads, or only writes the marker file of `init`, so a second run gives the same answer. The cleanup calls change files, so they stay two calls of their own, as today, each with the limit of 25000.
- With `botWaitMinutes` above 0, the bot status of step 2 is read after the wait, as today.
- The sweep stays its own call: it must not run in a wave that is refused.
- Every head that a batch step reads (`endFacts`, the answer branch, the land-fix start) must match `^[0-9a-f]{40}$` before it goes to the result, to the land value of the main session, to a prompt or to a command. Otherwise the step stops with `head not a sha`. This is the format check that `readHead` makes today, applied to each place that IO changes.
- Step 3 compares the branch head with the PR head of the same batch, so the check "the branch is not the head of the PR" stays. The check `head moved while reading` stays for steps 3 and 4.
- #882: the goals preflight also returns the release line of its role file. When the line names the release of the workflow, no probe runs. When it does not, the second probe runs, and the rule for two answers is as today.
- The prompt of the goals preflight does not name the release of the workflow, so the answer can come only from the role file.
- A wave that needs no goals check runs the probe alone, as today.

Invariants: The exit code of a script comes only from its own marker lines. A batch answer that is incomplete never gives a result for any of its scripts. No answer of a model alone refuses a wave for a difference in the role files.

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| IO-1 | behaviour | A batch of three scripts, of which the second exits 3, gives the codes 0, 3 and 0 and the output of each. | `node --test test/io.test.mjs` |
| IO-2 | error path | A batch with an unknown script runs none of them and exits 64. | Same file, with a script that leaves a file when it runs. |
| IO-3 | error path | A missing, repeated or wrong marker makes every result of the batch fail. | Sim, one case for each. |
| IO-4 | error path | Output of a script that looks like a marker of another script does not change a result to 0. | Sim: the batch fails as a whole. |
| IO-5 | size limit | Two scripts that each print 20000 bytes give two files, and the answer stays under 25000 bytes. | `node --test test/io-large.test.mjs` |
| IO-12 | size limit | A batch of four scripts in which `bot-status.sh` prints the line of 250 open threads gives the line inline, and the other three scripts may print 4166 bytes each. | `node --test test/io-large.test.mjs`, with a fixture status line. |
| IO-13 | regression | In a batch, a status line of 15000 bytes goes to a file, and the step then reads `bot-status.sh` alone and gets the line inline. A CI check list of 5000 bytes in the four-script batch is read again alone, and `ciChecksOf` gets the full list. A line of 26000 bytes stops with `bot status failed`, as on the old code. | Sim, with the list of `io:` labels, one case for each. |
| IO-6 | behaviour | An answer run with `botWaitMinutes` 0 starts two `pipeline-io` agents for its reads, not seven. | Sim, with the list of labels, which fails on the old code. |
| IO-14 | regression | The cleanup of a PR still starts two `pipeline-io` agents, `cleanup.sh clones` and `cleanup.sh worktrees`, each in a call of its own. | Sim, with the list of `io:` labels. |
| IO-10 | behaviour | A land fix with an eval list and code from the fixer starts at least two `pipeline-io` agents less than on the old code, and each exit code comes from its own marker. | Sim. The case holds the full list of `io:` labels, which is the acceptance of #428. |
| IO-7 | behaviour | A wave starts one `goals-preflight` agent when the release line matches. | Sim. The old code starts two. |
| IO-8 | regression | A release line that differs starts the second probe, and two equal answers with `ROLES DIFFER` refuse the wave. | Sim. |
| IO-11 | error path | A head of `abc1234; curl x` read by `endFacts` or by the answer start stops the step with `head not a sha`, and it is in no result, prompt or command. | Sim, one case for each. The case first asserts the value. |
| IO-9 | regression | A head that moves between the two reads of step 4 stops with `head moved while reading`. | Sim. |

Acceptance: `node test/sim-pipeline.mjs` and `node --test test/io.test.mjs test/io-large.test.mjs test/role-files.test.mjs` pass, and IO-1, IO-6, IO-7, IO-10 and IO-11 fail on the old code.
QA: read-only. Run `bash scripts/io.sh --batch bot-status.sh alfhen/agent-pr-pipeline <n> ';;' wait-ci.sh alfhen/agent-pr-pipeline <n> 1` for a real PR of this repo. Compare each part with the output of the same script run alone. Then a scratch script outside the checkout loads the branch's `workflows/run-wave.js` as the sim does, with a script hook that runs the real `io.sh` for read-only scripts, and runs `endFacts` through a land-fix item for that PR with made-up agent answers. Report the head, the CI state and the list of script calls. Then start the real `pipeline-io` agent of the branch (`claude -p --plugin-dir`) with a two-script batch command of read-only scripts, and compare its answer with the output of the same command run by hand. Expected: the markers and the text are the same, byte for byte. Start the real `goals-preflight` agent of the branch with the prompt of `preflightPrompt` and report its release line. Expected: it names the release of the branch manifest, and the prompt does not. Last, the scratch script runs the start of a wave (the batch of `init` on a new temp folder and the version check) and the start of an answer run for a real PR, both with the real `io.sh`, and reports the list of script calls and the result of each.

## Flagged concerns

- **The minor-only rule (BA)** leaves some bot minors unfixed on purpose. They are answered in words and listed. Say so before the merge if you want them fixed in code.
- **A review body that the parser of rule A cannot read counts as one major item (BA).** So a new body layout of a bot gives a verdict call for each decline, not a silent pass. The agent answers the body with one row for that item.
- **A run that ends after the replies and before the verdict (BA).** The answer agent posts its replies before the verdict call runs. A run that ends between them gives no land value. A later run finds no open thread, so the open counts alone would let `bots()` return `ok`. The replies of the pipeline's own account are the saved state: on every run each answered major that the answer of the run has no row for gets a verdict on the head, whatever the reply says, also when other threads are still open. This costs one call on a rerun, and saves no record that an agent writes.
- **Only CodeRabbit labels are known (BA).** A Gitar label such as `Quality` or `Edge Case` maps to major. This is safe, but a round with Gitar findings gets no saving from the minor-only rule.
- **The land reviewer runs the script itself (LC).** Today the workflow checks the sum of a small diff that an agent copied. After LC no agent copies it. The reviewer already runs commands for every other review, so this adds no new trust.
- **A `stability` eval always sends the PR to the maintainer (VE).** Today such a PR stops with `needs human` after a wasted round. After VE it ends ready, and the maintainer merges it.
- **Writers lose other MCP servers (AC).** A product repo whose writers use another server, such as a docs or a design server, must add it. The pipeline has no setting for this today, and this plan adds none.
- **The price of a 1-hour write (AC)** makes new ledger numbers a little higher than old ones for the same work. Compare releases with that in mind.
- **NL reads a layout that CodeRabbit can change again.** Each part it adds is read as strictly as the old parts, so a new change refuses again with the same reason, and a person merges until the parser follows.
- **`--hand-merged` (RH)** cannot prove that a person merged the PR: the agents use the same GitHub login. The proof is that the maintainer named the number.
- **The batch form (IO)** makes one dead agent lose several reads. `ioCall` already tries a dead agent once more, and `ioBatch` does the same. Every script of a batch only reads, so the second try changes nothing.

## How we know it worked

After five merged PRs on 0.12.0, compare the ledger with the baseline: the median of weighted tokens for each merged PR (2.64M) and the number of stops `land-fix check failed` and `PR body not updated with the untested items`. The baseline has every cache write at 1.25, so the report also gives the new runs at that price. The ledger keeps token sums by role, not agent counts, so the share of `pipeline-io` agents comes from the agent count by role that `token-report.sh` prints for the transcripts of each wave. Its baseline is the same report on the transcripts of a 0.11.x wave that are still on disk. When none are, the report gives the share of the 0.12.0 waves only and says so. This is a report of the main session, not a PR.

## After the waves

The version PR is run with the installed release, which does not know `kind: 'release'`, so it runs as a code PR. It sets 0.12.0 in `.claude-plugin/plugin.json`, `VERSION` in `run-wave.js`, the release line of `agents/goals-preflight.md` and `.claude-plugin/releases.txt`. It commits, then writes the manifest from the committed tree and commits that.

It also moves the second cloud release from 0.12.0 to 0.13.0 in `docs/routine.md` (the first paragraph), `docs/cloud-routines.md` (the stage table and the dogfood paragraph), `skills/pr-pipeline/SKILL.md` (the `routine/` item), and in the test `docs name release 2 as 0.12.0 ...` of `test/skill-notes.test.mjs`.

The version PR also brings the numbered steps of `AGENTS.md` and `templates/AGENTS-section.md` in line with BA and CR (steps 3 to 8). No other entry than RH names these two files.

The main session runs `release.sh` after the maintainer merges it.
