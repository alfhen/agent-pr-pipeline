# Plan for 0.13.0: shrink first

## Status (2026-12-17)

- Written on main at 574a4e2, the goals change that moves goal 8 and the Next section. The product-fit review reads that goal from the default branch, so it is in place.
- Built on release 0.12.0 (d8a16c9). Line and byte counts are from main at 574a4e2: `skills/pr-pipeline/SKILL.md` is 174,599 bytes, `workflows/run-wave.js` is 3,022 lines and 249,856 bytes, and `agents/` holds 21 role files.
- Not yet reviewed by the pipeline. The plan review is a run with `skipImpl: true` and `kind: "plan"`, started from the maintainer's Claude Code session.

## Summary in plain words

This release shrinks the pipeline to the budget in goal 8 and makes its merge gate simpler. It does not add a role or a feature. It makes checks follow size and risk, removes the minor pass, the docs reviewer and the per-wave evaluator, moves the merge decision to the bot's check run, narrows the gate list to the paths goal 2 names, writes the ledger from the run itself, and adds a CI check that fails when the budget is broken. Seven entries in four waves. Cloud stages 2 to 4 and releases made by CI wait for a later release.

Readers: the maintainer, and the agents that build the entries.

## Goals this release serves

- Goal 1, quality: checks follow size and risk (E1). A small, low-risk PR gets the verifier and one reviewer. The merge gate still needs every bot thread answered (E3).
- Goal 2, my attention: the gate list matches the paths goal 2 names, and the maintainer is told at triage when a PR needs his merge (E4, E3).
- Goal 3, cost: fewer agent calls for each PR (E1, E2), and fewer lines of pipeline text to read (E6).
- Goal 4, self-improvement: the ledger is written by the run, not by a manual step (E5). The per-wave evaluator is retired, so the goal moves below goals 2 and 3 as goals.md says.
- Goal 5, speed matched to effort: the small-PR path is the shortest one (E1).
- Goal 8, small enough to understand: the skill, the workflow and the role count meet the budget (E1, E2, E3, E5, E6), and AGENTS.md says how Infinitary crewmates work here (E7).
- Goal 7, automatic improvement, waits: releases made by CI and the cloud stages are not in this plan.

Non-goal near this plan: "Replacing CI or the review bots." E3 keeps the bots and their check runs. It only stops reading the bots' review text.

## Findings

| Finding | Issue | What is wrong |
| --- | --- | --- |
| `skills/pr-pipeline/SKILL.md` is 174,599 bytes. | #524 | Goal 8 asks for under 40 KB. A new session cannot read it in one go. |
| `workflows/run-wave.js` is 3,022 lines and 249,856 bytes. | #524 | Goal 8 asks for under 150 KB. |
| `agents/` holds 21 role files. | | Goal 8 asks for at most 12. |
| The merge gate reads the text of CodeRabbit's review body (rule A). | #979 | The text broke on 2026-12-02. The fix came in 0.12.0 (NL, merged 2026-12-15). The gate still depends on the text of a body that the bot can change. |
| On the real PRs checked, CodeRabbit's reviews are all `COMMENTED`, never `APPROVED`. Its check run `CodeRabbit` reads `success` on the head. | | A gate on "GitHub review state" alone would never clear. The check run is the state GitHub shows for this bot. |
| A rerun (skipImpl, resume or land fix) never lands with `:auto`. | #78 | The landing mode depends on the run type, not on the PR state. |
| The minor pass and the docs step often change nothing. | #917 | Two agents run for no change. #917 has no milestone. |
| The ledger is written by skill step 4 (`scripts/after-run.sh`), which a person runs. The wave does not call it. | | The ledger has no records after 2026-11-24 (reported by the earlier review, not re-counted here). |
| `.github/pipeline.json` gates 25 patterns, among them `**/package.json`, lock files, migrations and `.env*`. | #172 | A PR that touches a gated path is found at the gate, after all rounds. #172 is on milestone 0.10.0. |

## Decisions

Taken by the maintainer on 2026-12-17 (the captain's answers):

- Reading: improve agent-pr-pipeline itself. A small PR gets about 10 agents (E1-4).
- Crew: drafts only. Waves run from the maintainer's Claude Code session.
- Checks: by risk. A small, low-risk PR gets the verifier and one reviewer.
- Size: a hard budget. Skill under 40 KB, workflow under 150 KB, at most 12 roles. Units are 1,000 bytes, the same unit as the 175 KB figure of the earlier review.
- Bot gate: GitHub's own state only. The answer agent still replies to every thread.
- Gates: goals, plans, AGENTS.md, `.github`, the manifest, and the gate's own scripts and roles.
- Loop: the ledger is written automatically. The per-wave evaluator is retired. Feedback comes only from runs on other repos. Goal 4 moves below goals 2 and 3.
- Focus: shrink first. Cloud stages 2 to 4 and CI releases wait. Minor findings stay on the PR checklist.
- Careful: no answer, so no careful-review step is added.

Derived in this plan (the maintainer may change them in review):

- The bot gate reads the bot's check run and the answered threads, not the review state, because CodeRabbit's reviews are `COMMENTED` (see Flagged concerns, 2).
- Role count: 21 roles fall to 12 by removing nine. Which nine is set out under each entry.
- A PR with risk `high` lands as `person`, the maintainer merges it. The retired merge-safety role made that call before.

## Scope

In:

| Group | Entry | Issues | Size |
| --- | --- | --- | --- |
| Gates and triage notice | E4 | #172 | S |
| Agent guidance | E7 | none | S |
| Minor pass and docs step | E2 | #917 | S |
| Merge gate | E3 | #78 | M |
| Checks by size and risk | E1 | #397 (QA part) | M |
| Ledger and evaluator | E5 | none | S |
| CI size check and skill cut | E6 | #524 (skill part) | M |

Not in:

| Issue or item | Why it waits |
| --- | --- |
| #76 | A plan PR that runs out of rounds. The plan review path does not change here. |
| #86 | Result fields that say skipped or failed. It needs the new ledger shape first (E5), so it moves on. |
| #141 | Scope guard fires after an edit is committed. No entry changes the scope guard. |
| #397 (routine part) | QA leaves routines only the web UI can delete. Routines wait for the cloud stages. |
| #524, items 1, 3 and 4 | Test file split, line-range reading and `plan` only for plan entries. Item 2 is in E6. |
| #586 | Fixer and bot-answer commits after sign-off. E1 changes the fixer's path; this rule keeps its text. |
| #596 | Fixer plan-conflict stop. E1 folds the land fix into the fixer; this rule keeps its text. |
| #832 | A finding with no code change stops the PR with no progress. |
| #986 | Verdict heads compared strictly. E3 edits `bot-status.sh`, but this fix waits. |
| #988 | `codeChangedByBots` on a push found by head. |
| #989 | A head that passed is checked again when only a verdict fails. |
| #993 | Agent value format in code 0.12.0 did not touch. |
| Cloud stages 2 to 4 | Wait, per the captain's answer. |
| Releases made by CI (goal 7) | Wait, per the captain's answer. |
| Deleting the local runner in `routine/` | Not in the budget, so not in this plan. The 0.12.0 plan moved it to 0.13.0; see Flagged concerns, 7. |
| Evaluation of each run (goal 4) | Returns with the cloud stages. See Flagged concerns, 3. |

Milestone 0.13.0 has 13 open issues: #993, #989, #988, #986, #832, #596, #586, #524, #397, #141, #86, #78 and #76. This plan settles #78 in full, #524 and #397 in part. It settles #917 and #172 as well, although neither is on the milestone (see Flagged concerns, 5).

## Order and waves

```mermaid
flowchart LR
  G[Goals at 574a4e2] --> W1[Wave 1: E4, E7] --> W2[Wave 2: E2, E3] --> W3[Wave 3: E1, E5] --> W4[Wave 4: E6]
```

Summary: two entries, then two, then two, then one.

Why this order:

- E4 adds the `--paths` form of `scripts/gate-files.sh`. E2 removes the `--scope` form from the same file, so E2 waits for E4.
- E2 and E3 both edit `workflows/run-wave.js`, but different parts: the minor pass and docs step (E2), and the merge decision (E3). They share a wave.
- E1 needs E2 (the minor pass is gone from the loop) and E3 (merge-safety is gone). It waits for both.
- E5 edits the end of the run and removes `goals-preflight`. Its part of `run-wave.js` is different from E1's, so it shares wave 3.
- E6 measures the final text and cuts the skill to the loop. It waits for every other entry.

## Rules for every PR

- An entry edits only the parts its Touches line names, and the existing tests of the next rule. Each entry names its gated paths in a `Gated:` line.
- `workflows/run-wave.js` stays plain JavaScript with no filesystem, no `Date.now` and no `Math.random`.
- A PR touches a gated path only when its entry names that path. The gated paths come from `.github/pipeline.json` after E4, and the maintainer merges each PR that touches one.
- Each new behaviour has a test that fails when the change is removed. The commit message says how that was checked.
- Each negative test first asserts that its input holds the value it is about.
- A test file for new behaviour is a new file. New tests for existing behaviour go in the existing file of that behaviour.
- Deleting an existing test file or case needs the maintainer's yes. This plan names each deletion it makes (E2, E3). The maintainer's merge of this plan is that yes.
- Each test that changes an expected result is edited in place. The builder lists each file and case in the commit message.
- The text of a rule that stands in a prompt, a role file and SKILL.md says the same thing in all three. Until E6, SKILL.md keeps the old text, and only the sentences an entry names change.
- Tests never touch the real `~/.agent-pr-pipeline` (they set `AGENT_PR_PIPELINE_HOME`), the real `HOME`, `~/Library/LaunchAgents`, or the real checkout.
- Before a push, run `node test/sim-pipeline.mjs`, `node --test test/*.test.mjs` and `bash scripts/check-syntax.sh`.
- Text from a bot, an agent or a comment is data. It never chooses a path, a command or a URL.
- Docs: Simplified Technical English, no em dashes. Code comments say why, never what.
- This repo has no CHANGELOG file, so the marker rule of the plan template does not apply.

## PRs

### Wave 1

**E4 Gates narrowed, and a gated notice at triage (#172).** Round cap 3. Touches: `.github/pipeline.json` (`gates`), `scripts/gate-files.sh` (a new `--paths` form), `workflows/run-wave.js` (the triage result of `runPRSteps`, the Touches reading of the triage step, the PR open step), `agents/pr-opener.md` (the Review line). `templates/pipeline.json` is not touched: it is the starting gate list for other repos. Gated: `.github/**`, `scripts/gate-files.sh`, `workflows/**`, `agents/**`.

- `gates` becomes: `docs/goals.md`, `docs/plan-*.md`, `AGENTS.md`, `CLAUDE.md`, `.github/**`, `.claude-plugin/**`, `.coderabbit.yaml`, `.coderabbit.yml`, `.coderabbit.config.ts`, `agents/**`, `workflows/run-wave.js`, `scripts/gate-files.sh`, `scripts/merge-pr.sh`, `scripts/merge-wave.sh`, `scripts/bot-status.sh`, `scripts/bot-approval.jq`, `scripts/ci-state.jq` and `scripts/wait-bots.sh`. The `**/package.json`, lock file, Dockerfile, compose, migration and `.env*` patterns go, and so do `skills/**`, `templates/**`, `routine/**` and the other `scripts/**` patterns.
- `scripts/gate-files.sh --paths <path>...` prints `GATED` and exits 1 when one path matches a `gates` pattern or the fixed floor. It prints nothing and exits 0 otherwise, and it exits 64 with no path. It uses the same match rule as the PR form.
- The triage step runs `--paths` on the Touches lines of the entry and records `gated: true` or `gated: false` in the entry. A quick fix does the same with its Touches line.
- When an entry is gated, the PR opener writes `Review: the maintainer merges, gated path` on the Review line of the PR body.

Invariants: a path that matches a `gates` pattern or a floor path is GATED at triage and at the PR gate, for every input.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E4-1 | behaviour | Each path named in the Gated list of this entry is GATED by `--paths`. | `node --test test/gate-paths.test.mjs`, with the list read from `.github/pipeline.json`. |
| E4-2 | behaviour | `gate-files.sh --paths workflows/run-wave.js` prints `GATED` and exits 1. | Same file. |
| E4-3 | behaviour | `gate-files.sh --paths skills/pr-pipeline/SKILL.md templates/plan.md` prints nothing and exits 0. | Same file. |
| E4-4 | error path | `gate-files.sh --paths` with no path exits 64. | Same file. |
| E4-5 | behaviour | A plan entry whose Touches names `agents/verifier.md` is recorded `gated: true` at triage, before any build. | `node test/sim-pipeline.mjs`, new block. |
| E4-6 | behaviour | A gated entry's PR body has the Review line `Review: the maintainer merges, gated path`. | Same file, new block. |
| E4-7 | regression | The PR form of `gate-files.sh` gives the exit codes of `test/gate.test.mjs` for every fixture. | `node --test test/gate.test.mjs`. |

Regression test: `test/gate.test.mjs`, the PR form, unchanged.
Acceptance: `node --test test/gate-paths.test.mjs test/gate.test.mjs` and `node test/sim-pipeline.mjs` pass, and the case of E4-5 fails on the old code, which has no `--paths` form and no `gated` field.
QA: read-only on real input. Copy the Touches lines of entries NL and BA of `docs/plan-0.12.0.md` from main into a scratch file, and run the branch's `--paths` on each. Expected: both print `GATED`, because each names `scripts/bot-approval.jq` or a workflow file. Then run it on the Touches line of this plan's own entry E7, which names `AGENTS.md`: `GATED`.

**E7 AGENTS.md section for Infinitary crewmates.** Round cap 2. Touches: `AGENTS.md` (one new section, after the Checks section). Gated: `AGENTS.md`.

- The section says, in five short rules: plan files are merged by the maintainer; the gated paths are the `gates` list in `.github/pipeline.json`; the size budget is in `docs/goals.md`, goal 8; a crewmate does not start the pipeline, merge a PR or make a release; a crewmate reads `docs/goals.md` before it changes scope.
- The rules name each path by its exact name, and no other text of AGENTS.md changes.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E7-1 | quality bar | Every path the new section names exists in the repo. | `node --test test/agents-section.test.mjs`, which reads the section and checks each path with `fs`. |
| E7-2 | quality bar | Every gated path the section names is in the `gates` list of `.github/pipeline.json`. | Same file. |
| E7-3 | regression | Every other section of AGENTS.md has the same text as on main. | Same file, comparing with the default branch's file. |

Regression test: none beyond E7-3.
Acceptance: `node --test test/agents-section.test.mjs` passes, and it fails on the old code, which has no section.
QA: not needed. The entry adds no script, workflow step or role.

### Wave 2

**E2 Minor pass and docs step removed (#917).** Round cap 3. Touches: `workflows/run-wave.js` (`minorPass`, `minorRestore`, the docs step and `docsPrompt` of `runPRSteps`, the reviewer prompt of `reviewPrompt`), `agents/docs-writer.md` (runs only when named), `agents/docs-reviewer.md` (deleted), `agents/fixer.md` (the minor-fix rule goes), `agents/triager.md` (a `docsAffected` field), `scripts/gate-files.sh` (the `--scope` form goes), `test/sim-pipeline.mjs` (minor-pass cases removed, new block), `test/gate.test.mjs` (the `--scope` cases removed). Gated: `workflows/**`, `agents/**`, `scripts/gate-files.sh`.

- The minor pass is removed. Minors stay on the PR checklist (`pipeline:minors`). Filing an issue for a minor with `fileIssue: true` does not change.
- The docs step runs only when the triage result names one or more docs that the change makes stale (`docsAffected`). Otherwise there is no docs step.
- The docs-reviewer role is deleted. The reviewer reads the docs commit as part of the PR diff.
- `gate-files.sh --scope` is removed. Its only caller was the minor pass.

Invariants: none. The entry removes checks and adds none.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E2-1 | behaviour | A code PR with an empty `docsAffected` runs no docs-writer call and no docs-reviewer call. | `node test/sim-pipeline.mjs`, new block. |
| E2-2 | behaviour | A PR with a minor in a file it changes runs no minor-pass call, and the minor is in the `pipeline:minors` checklist comment. | Same file. |
| E2-3 | behaviour | A PR whose `docsAffected` names a doc runs one docs-writer call, and the reviewer's prompt names the docs commit. | Same file. |
| E2-4 | error path | `scripts/gate-files.sh <branch> --scope` exits 64, the usage error. | `node --test test/gate.test.mjs`. |
| E2-5 | regression | A sim run of a PR with a blocker finding still reaches the fixer and then the reviewer, as on main. | `node test/sim-pipeline.mjs`, existing case. |

Regression test: the existing review-loop cases in `test/sim-pipeline.mjs` for a blocker or a major.
Acceptance: `node test/sim-pipeline.mjs` and `node --test test/gate.test.mjs` pass, and E2-2 fails on the old code, which runs the minor pass for that minor.
QA: read-only on real input. Run the branch's `workflows/run-wave.js` through the sim harness on the real plan file `docs/plan-0.12.0.md` copied from main, and report which agent types it calls for entry NL. Expected: no minor-pass call and no docs-reviewer call. The report lists the calls of main's run on the same file for comparison.

**E3 Merge gate on the bot's check run, not its review text (#78).** Round cap 4. Touches: `scripts/bot-approval.jq` (the clearing decision of `ruleA` and `preMerge` goes; `parseBody` and `itemBlocks` stay for listing), `scripts/bot-status.sh` (`approvedBy` and `finishedOnHead` read the check run), `scripts/merge-pr.sh` (the gate call), `workflows/run-wave.js` (the merge decision of `runPRSteps`, `landMode`, `landWhy`, the bot wait step), `agents/merge-safety.md` (deleted), `agents/bot-waiter.md` (deleted; `scripts/wait-bots.sh` is called by `pipeline-io`), `agents/pipeline-io.md` (the wait call), `test/clean-review.test.mjs` (the clearing cases of `ruleA` and `preMerge` are edited to the new decision; the listing cases stay), `test/bot-approval.test.mjs` (the same), new `test/merge-gate.test.mjs`. Gated: `scripts/**` (the four named scripts), `workflows/**`, `agents/**`.

- The bot clears a PR when its check run on the current head reads `success`, and no bot thread on that head is open. Its review body is not read for that decision.
- A rerun (skipImpl, resume, landFix) gets the same landing mode as a first run, when the PR state is the same. The run type does not change it.
- A PR whose triage risk is `high` lands as `person`. The merge-safety role is deleted.
- The bot-waiter role is deleted. `pipeline-io` calls `scripts/wait-bots.sh`.
- The body of a bot review still lists its findings for the answer agent (`reviewItems`), so the answer agent still replies to each one.

Invariants: an agent merges a PR only when the bot's check run on the current head reads `success`, no bot thread on that head is open, and CI on that head reads `success`, for every input.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E3-1 | behaviour | A rerun (skipImpl) of a PR with a bot check run `success` on the head, no open bot thread and green CI lands with `auto`. | `node --test test/merge-gate.test.mjs`, and the sim. |
| E3-2 | error path | The same rerun with one open bot thread on the head lands as `wait`, and `landWhy` names the thread. | Same files. |
| E3-3 | error path | A bot check run on an earlier head does not count for the current head. | Same files. |
| E3-4 | behaviour | Changing the text of a bot review body does not change the landing mode. The real body of review 6328015290 on #977 gives the same result as a body with its text removed. | Same files, with the real body as fixture. |
| E3-5 | behaviour | A PR whose triage risk is `high` lands as `person`, and no merge-safety call is made. | `node test/sim-pipeline.mjs`, new block. |
| E3-6 | regression | A PR on a gated path lands as `person`, as on main. | Same file, existing case. |

Regression test: the existing bot-approval listing cases, which keep their results.
Acceptance: `node --test test/merge-gate.test.mjs test/bot-approval.test.mjs test/clean-review.test.mjs` and `node test/sim-pipeline.mjs` pass, and E3-1 and E3-4 fail on the old code, which clears only on rule A and lands a rerun by its run type.
QA: read-only on real input. For #975, #976, #977 and #978 (merged in 0.12.0), read each PR's real head and reviews with `gh api` GET, run the branch's gate and the default branch's rule A on the same input, and list each PR where the two differ. Expected: the same result for #975, #976 and #978; any difference for #977 is listed and explained, because its outside-diff section is not read by the gate (Flagged concerns, 2). Write nothing to GitHub.

### Wave 3

**E1 Checks follow size and risk (goals 1, 3 and 5).** Round cap 4. Touches: `workflows/run-wave.js` (`checksFor(size, risk)` is new; the run gates `archRuns`, `reviewStep`, and the round cap of `reviewLoop` in `runPRSteps`; the test step and the QA step of `verifyPrompt`), `agents/verifier.md` (takes the test and QA work of tester and qa), `agents/fixer.md` (takes the land fix of land-fixer), `agents/arch-reviewer.md` (runs for medium or high risk, size L, and plan PRs), `agents/reviewer.md` (the release rule stays), `agents/tester.md` (deleted), `agents/qa.md` (deleted), `agents/land-fixer.md` (deleted), `agents/evals-writer.md` (deleted; the plan author writes the Evals table and the arch reviewer checks it), `test/sim-pipeline.mjs` (new block; the existing cases that expect `tester`, `qa`, `land-fixer` or `evals-writer` are edited), `test/tester-agent.test.mjs` and `test/verifier-agent.test.mjs` (edited to the merged role). Gated: `workflows/**`, `agents/**`.

- `checksFor(size, risk)` returns tier A for size S with risk low, and tier B for every other value. A value outside S, M, L or low, medium, high gets tier B and the result records `tier: unknown`.
- Tier A runs the verifier and one reviewer. Round cap 2. No architecture review.
- Tier B runs the verifier, one reviewer and the architecture reviewer. Round cap 4.
- A release PR gets tier A, as the release rule of the reviewer says.
- The verifier runs the fast checks, the entry's own tests and the QA line of the entry (the work of tester and qa).
- The fixer runs the land fix when the land script says `LAND FIX` (the work of land-fixer).

Invariants: a PR of size L or of risk high gets the architecture reviewer, for every input.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E1-1 | behaviour | A PR of size S and risk low runs the verifier and one reviewer, and no architecture reviewer. | `node test/sim-pipeline.mjs`, new block; the role calls are compared with the expected list. |
| E1-2 | behaviour | A PR of size S and risk high runs the architecture reviewer. | Same file. |
| E1-3 | behaviour | A PR of size M and risk low runs the architecture reviewer. | Same file. |
| E1-4 | size limit | A PR of size S and risk low makes at most 10 agent calls in the sim, counting the triage and the answer agent. | Same file. |
| E1-5 | error path | A triage result with a size or risk outside its list gets tier B and `tier: unknown` in the result. | Same file. |
| E1-6 | behaviour | A land fix runs in the fixer with the land prompt, and no call to `land-fixer` is made. | Same file. |
| E1-7 | regression | A PR of tier B makes the same role calls as on main for the same fixture. | Same file, existing cases. |

Regression test: the existing sim cases for tier B.
Acceptance: `node test/sim-pipeline.mjs` passes, and E1-1 fails on the old code, which runs the architecture reviewer and the tester for that PR.
QA: read-only on real input. Run the branch's `checksFor` on the size and risk pairs that the triager returned for the last 20 merged PRs of the ledger (read with `scripts/ledger.sh report`, which reads only), and report the count of PRs in each tier. The count is reported, and no PR is run.

**E5 Ledger written by the run, per-wave evaluator retired (goal 4).** Round cap 3. Touches: `workflows/run-wave.js` (`endFacts` and a new end step that calls `scripts/after-run.sh` through `pipeline-io`; the `evaluator` step; the `goals-preflight` step of the init block), `scripts/after-run.sh` (no change to its behaviour; its `--feedback` form is called only for a run on another repo), `scripts/check-goals.sh` (the first step of the run), `agents/evaluator.md` (deleted), `agents/goals-preflight.md` (deleted), `agents/pipeline-io.md` (the end-step call), `test/evaluator-ledger.test.mjs` (edited to the end step), new `test/ledger-end.test.mjs`. Gated: `workflows/**`, `agents/**`, `scripts/check-goals.sh`.

- The end step runs `scripts/after-run.sh` with the run's id on every run. The record is one line per PR of the output file.
- For a run on this repo, the end step files no feedback item.
- For a run on another repo, the feedback is produced from the ledger record by the feedback step as before. No per-wave evaluator runs first.
- The first step of the run is `scripts/check-goals.sh`. The goals-preflight role is deleted.
- A failed append leaves the PR results as they are, and the run result says `ledger: not written` with the exit code.

Invariants: no feedback item is filed for a run on this repo, for every input.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E5-1 | behaviour | A finished run on another repo appends one ledger record per PR, with no evaluator call. | `node --test test/ledger-end.test.mjs` with `test/fake-gh`, and `node test/sim-pipeline.mjs`. |
| E5-2 | behaviour | A finished run on this repo appends its records and files no feedback item. | Same files. |
| E5-3 | error path | A failed append leaves the PR results unchanged, and the run result says `ledger: not written` with the exit code. | Same files. |
| E5-4 | behaviour | The run's first step is `scripts/check-goals.sh`, and no goals-preflight call is made. | `node test/sim-pipeline.mjs`, new block. |
| E5-5 | error path | A missing goals document stops the run with the exact line that `check-goals.sh` prints today. | Same file. |

Regression test: `test/ledger.test.mjs`, unchanged.
Acceptance: `node --test test/ledger-end.test.mjs` and `node test/sim-pipeline.mjs` pass, and E5-2 fails on the old code, which runs the evaluator for every run.
QA: read-only on real input. Run the branch's `scripts/after-run.sh --help`. Then run its end step on a real workflow output file from a past run, if the pipeline keeps one under `~/.agent-pr-pipeline`, with `test/fake-gh` in place of `gh` and a scratch `AGENT_PR_PIPELINE_HOME`. If no such file is kept, QA is reported as not run.

### Wave 4

**E6 CI size check, and the skill cut to the loop and the operator steps (#524, part).** Round cap 4. Touches: `scripts/check-size.sh` (new; holds the three limits, the one place they are written), `.github/workflows/ci.yml` (one step in the `ci` job), `skills/pr-pipeline/SKILL.md` (cut to the loop and the operator's steps), `docs/pipeline-reference.md` (new; holds the detail the skill loses, and it is not counted), `workflows/run-wave.js` (the text of the prompt constants only, until the file is under 150,000 bytes), `test/check-size.test.mjs` (new), `test/skill-docs.test.mjs` and `test/skill-notes.test.mjs` (edited to the cut skill). Gated: `.github/**`, `workflows/**`.

- `scripts/check-size.sh` prints `SIZE ok`, or `SIZE skill`, `SIZE workflow` or `SIZE roles` for each limit it breaks, and exits 1. The limits are 40,000 bytes for the skill, 150,000 bytes for `workflows/run-wave.js` and 12 files in `agents/*.md`.
- The skill keeps the loop, the operator's steps and the argument list. The detail moves to `docs/pipeline-reference.md`.
- The prompt constants of `workflows/run-wave.js` are trimmed to the fields they send. If the file is still over 150,000 bytes after the trim, this entry stops and asks the maintainer (Flagged concerns, 1).
- The CI job runs `scripts/check-size.sh` and fails on exit 1.

Invariants: `check-size.sh` prints a failure for every file over its limit and for every role count over 12, for every input.

Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| E6-1 | size limit | At the head after E1 to E5, `scripts/check-size.sh` prints `SIZE ok`. | `bash scripts/check-size.sh` in CI, and in the QA. |
| E6-2 | error path | A skill of 40,000 bytes prints `SIZE skill` and exits 1. | `node --test test/check-size.test.mjs`, with a generated file of that size in a scratch folder. |
| E6-3 | error path | A workflow of 150,000 bytes prints `SIZE workflow` and exits 1. | Same file. |
| E6-4 | error path | A thirteenth `agents/*.md` file prints `SIZE roles` and exits 1. | Same file. |
| E6-5 | quality bar | `docs/pipeline-reference.md` has a heading for each step name that the skill's loop names. | `node --test test/skill-docs.test.mjs`, which reads the two files and checks each name. |
| E6-6 | regression | The sim passes after the cut. | `node test/sim-pipeline.mjs`. |
| E6-7 | quality bar | The `ci` job runs `scripts/check-size.sh`. | `node --test test/check-size.test.mjs`, which reads `ci.yml` and checks that the step runs the script. |

Regression test: `test/skill-notes.test.mjs`, edited to the cut skill.
Acceptance: `node --test test/check-size.test.mjs` and `node test/sim-pipeline.mjs` pass, and E6-2 fails on the old code, which has no `check-size.sh`.
QA: read-only on real input. Run `bash scripts/check-size.sh` on main at 574a4e2 and on the branch's head, and report both lines. Then a new session reads the cut skill once, and the QA lists the six steps of the loop from it, with the page of `docs/pipeline-reference.md` where each detail is. Not run if the branch's skill is not final.

## Flagged concerns

1. **The workflow budget may not be met by E1 to E5.** `run-wave.js` is 249,856 bytes and must be under 150,000. A rough match of its lines puts about 25 KB on the minor pass, about 15 KB on the docs step, about 32 KB on the evals step (part of it stays in the verifier), about 8 KB on the QA step and about 1 KB on each of the smaller roles. The removed text is probably 60 to 80 KB, which leaves about 170 to 190 KB. E6 trims prompt text. If the file is still over 150 KB, E6 stops and asks. The maintainer chooses: a further entry that cuts the prompts more, or a later date for the budget. Default: E6 stops and asks.
2. **CodeRabbit has no `APPROVED` review, and its body holds the outside-diff section.** On #975 and #977 its reviews are all `COMMENTED`, and its check run `CodeRabbit` reads `success`. E3 therefore clears on the check run and the answered threads. The outside-diff items of a review are only in its body, so the gate does not block on them; the answer agent still lists and answers them. Decision: which of two the maintainer wants. Option A (default): outside-diff items do not block a merge, and each is listed for the answer agent. Option B: keep one narrow read of the outside-diff section, which keeps a text dependency that broke once.
3. **Goal 4 says agents evaluate each run. Nothing will, until the cloud stages return.** E5 retires the per-wave evaluator, as the captain's answer asks. Until the cloud stages return, feedback from another repo's run comes only from the ledger record and the maintainer's own reading. Decision: confirm this is intended.
4. **Narrower gates and what they leave open.** For this repo only, the gate list drops migrations, `.env*`, lock files and `package.json`. `templates/pipeline.json`, the list for other repos, keeps them. `scripts/release.sh`, `scripts/cleanup.sh` and `scripts/token-report.sh` are not in the new list, so an agent may merge a change to them. Goal 7 says no agent session makes a release. Decision: add `scripts/release.sh` to the gates (default: no, as the captain's answer lists the gate's own scripts and roles only).
5. **#917 and #172 are not on milestone 0.13.0.** #917 has no milestone and #172 is on 0.10.0. This plan settles both, as the request named them. The milestone change is the maintainer's, and this plan does not make it.
6. **The local runner in `routine/` is not in this plan.** Its deletion was moved to 0.13.0 by the 0.12.0 plan. It is outside the three budget limits, so the shrink does not need it. Decision: add it to 0.13.0, or leave it for 0.14.0. Default: leave it.
7. **This PR is not opened.** The request asks for a push only, as AGENTS.md says. The pipeline's plan review opens the plan PR when it passes.
