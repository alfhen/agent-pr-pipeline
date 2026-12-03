# Plan for 0.11.1: the review-minor batch after 0.11.0

## Status (2026-12-02)

- For plan review. Nothing is built.
- Built on release 0.11.0 (badc278).
- Written from two triage passes on 2026-12-02 that checked each open `review-minor` issue against the code on `main` at badc278. Line numbers are from that base. Each Touches line names functions, sections and case titles, because line numbers move.
- The entries have no eval tables. What must be true is in each issue the batch closes, as in plan 0.9.7.
- The batches run with `pluginRoot` at the installed v0.11.0.

## Summary in plain words

On 2026-12-02, 25 `review-minor` issues were open. This plan fixes 19 of them in six batch PRs in two waves. Four need a new step, a new record path or a change of the merge path, so the maintainer moved them to 0.12.0. Two are closed.

Readers: the maintainer and the session that runs the batches.

## Decisions

Taken by the maintainer on 2026-12-02:

- #481, #586 and #609 are not in this plan. Each needs a new step or a merge-path design. They moved to the 0.12.0 milestone.
- #596 is not in this plan. The plan review showed that its fix needs a new record path for fixer deviations (every `fixPrompt` caller, a source for each deviation, a reviewer rule for each source and the result field). It moved to the 0.12.0 milestone.
- #385 is closed: only the version PR runs `manifest.sh --write`, and `release.sh` already refuses a manifest that does not match the tree.
- #947 is closed: `canon` now fails for a path with a trailing newline, so `wt_check` keeps the worktree.
- #124, #938, #952 and #957 are below the bar but small, and they are fixed.
- #943: the dry run of the sweep checks the permissions the archive folder needs, and prints the `KEPT ... cannot archive` line of a real run when it cannot. Then it adds no worktree to `GONE`, so the branch pass does not predict a `REMOVED branch` line either. A failure that only a write shows, such as a full disk, is not predicted.
- #946: the clean removal path runs the same autocrlf check as the dirty path, and keeps the worktree with `KEPT ... converted files` when it finds a file that Git would convert.

Taken by the driving session, inside this plan (say before the merge to change one):

- #945: the sweep reads the head of the default branch on GitHub once, in `sweep_main`. A branch whose tip is that head is kept, as choice 4 of plan 0.11.0 says. When the read fails, the sweep keeps every branch in this run with `KEPT branch <b> cannot read`, the same text as other failed reads. This fails closed.
- #948: the branch pass calls `assess_run`, not the cached `assess`, right before it deletes a branch.
- #949: a refusal after the patch was read back names the patch in its `KEPT` line (`patch kept: <file>`). The patch stays on disk, as in the other keep paths.
- #951: `say` keeps its rule (a newline becomes a space). `arch_file` replaces each control byte (newline included) in the folder name with `_`, so the patch name has no newline. This holds when the path of the pipeline home has no newline; a home path with one is out of scope, because `say` still turns it into a space. After a real archive, every `ARCHIVED` and `patch kept` line names a file that exists. A dry run writes no patch, so its `ARCHIVED` line names the file that a real run would write. The header of `cleanup.sh` says so.
- #705: a break check of a case that cannot run alone with the change gives `not-run` with the cause `case cannot run alone`. This adds a seventh cause to the list in `agents/verifier.md`, `verifyPrompt` and SKILL.md step 2. The full-file run counts as `fails-without-change` only when the eval's own case ran in it and failed.
- #939: on a retry of the bot answer, a remote head that extends the pinned head with commits of the dead attempt is the expected head, when the pinned head is an ancestor of it and every extra commit is by the agent's own login and carries the trailer `Pipeline-Answer: <pinned sha>`. The bot answer agent adds that trailer to each commit it makes, so a late push of another step, which has the same login but no such trailer, stays `headMoved`. The trailer does not tell two bot answers on the same pinned head apart. That is safe because only one bot answer of a PR runs at a time: in a run the steps of one PR run in order, and the main session starts no second run on a PR while one runs. Two runs on one PR at once are out of scope. The agent checks out that remote head and goes on from it, and the answer reports `codeChanged: true`, so the bot check runs. The answer prompt, the `RETRY` note (for the bot answer only), `agents/bot-answerer.md`, the SKILL.md step 10 paragraph that starts "The answer agent works on the pinned head" and the expected-head text of the SKILL.md row `bot answer: head moved` state this in the same words.

## Rules for every PR

- What must be true is in each issue the batch closes. The evals writer builds the list from the issues, with one coverage item for each issue.
- A batch PR edits only the parts its Touches line names.
- No eval statement holds the trigger words of the PR-text rule: "PR body", "PR title", "PR description", "pull request body", "pull request title", "pull request description", "Closes line", or a closing keyword with "#" and a number.
- Each closing line is on its own line in the description of the PR.
- `workflows/run-wave.js` stays plain JavaScript with no filesystem, no `Date.now` and no `Math.random`. No batch adds a role, a step or a run-wave argument.
- Every batch touches a gated path, so the maintainer merges each PR.
- In `test/cleanup-sweep.test.mjs` only batch SB edits `build()`. The other batches add their cases as new blocks and do not edit `build()` or `sweep()`, except batch SC, which edits `GIT_ENV` and the list-write failure case.
- In `test/sim-pipeline.mjs` each batch adds its cases as one block and edits only the cases its Touches line names.
- Tests never touch the real `~/.agent-pr-pipeline` (set `AGENT_PR_PIPELINE_HOME`) or the real checkout.
- Docs: Simplified Technical English, no em dashes. Code comments say why, never what.

## Waves

```mermaid
flowchart LR
  P[Plan 0.11.1] --> W1[Wave 1: SA, WB, LR] --> W2[Wave 2: SB, SC, PW] --> V[Version PR, release 0.11.1]
```

Summary: three batches in each wave, then the version PR and the release.

Why two waves: each wave holds one sweep batch with its own functions of `cleanup.sh`, and one or two batches in other files. SA and SB both change what the dry run prints for a branch (SA through `GONE`, SB in `sweep_branch`), so they land one after the other. SB changes `build()`, which the cases of SA use.

| Part | SA | WB | LR | SB | SC | PW |
| --- | --- | --- | --- | --- | --- | --- |
| `scripts/cleanup.sh` | `sweep_worktree`, `sweep_archive`, `has_ignored`, header | | | `sweep_branch`, `sweep_main` | `sweep_tmp_one` | |
| `test/cleanup-sweep.test.mjs` | new cases | | | `build()`, new cases | `GIT_ENV`, list-write case, new case | |
| `test/wave-prompts.test.mjs` | | new cases | | | | new cases |
| `workflows/run-wave.js` | | init block, `call()` RETRY note, `answerPrompt` step 1 | | | | `verifyPrompt` |
| `agents/` | | `bot-answerer.md` | | | | `verifier.md` |
| `skills/pr-pipeline/SKILL.md` | | failure table row, step 10 expected-head paragraph | | | | step 2 |
| `scripts/land-wave.sh`, `scripts/release.sh` | | | yes | | | |

## Entries

### SA: the worktree pass of the sweep

Closes #943, #946, #949, #950, #951, #953.

- #943: in a dry run, `sweep_worktree` checks that `arch_dir` can be made, as the `mkdir -p` of the real run would make it: it walks up from `arch_dir` to the nearest path that exists, and that path must be a folder that is writable and searchable (`-d`, `-w`, `-x`). A file, or a link to a file, at any level fails the check. The walk tests each level with `-L` before `-e`, so a dangling link also fails the check and is not skipped as a missing path. A home with no `archive` folder yet passes when the home is writable. When the check fails, the dry run prints the `KEPT ... cannot archive` line and adds nothing to `GONE`. The check predicts permissions only: a `mkdir -p` that fails for another cause, such as a full disk, is not detected without a write, and the dry run predicts removal there.
- #946: the clean removal path calls `converted_files` and keeps the worktree with `KEPT ... converted files` when it finds one. On both paths, `converted_files` runs its autocrlf part and its attribute part, and the attribute part reads every tracked file (`git ls-files -z`) and every untracked file, not only changed files: a clean filter or another converting attribute can make a file look clean while its bytes differ from the commit, and the archive of a dirty worktree does not keep those bytes.
- #949: the late refusals in `sweep_archive` name the patch file in their `KEPT` text.
- #950: after `sweep_archive`, and before the forced removal, `sweep_worktree` checks again that nothing changed in 7 days (`recent "$p" 10080`), and keeps the worktree with the patch named when something did.
- #951: `arch_file` replaces each control byte in the folder name with `_`, so the patch name has no newline. After a real archive, the `ARCHIVED` and `patch kept` lines name a file that exists. A dry run writes no patch, so its `ARCHIVED` line names the file that a real run would write, by the same `arch_next` rule. The header says that `say` turns a newline in a path into a space.
- #953: `has_ignored` writes the `-z` output to a temp file and tests it with `[ -s ]`, so an ignored name made only of newlines counts. A new test covers the hidden-changes recheck on the clean path.

**Touches:** `scripts/cleanup.sh` (`sweep_worktree`, `sweep_archive`, `converted_files`, `has_ignored`, `arch_file`, `arch_next`, the header); `test/cleanup-sweep.test.mjs` (new cases only; the cases '--dry-run prints the same lines as a real run', 'an ignored file made during the archive' and 'a folder that becomes a repo during the archive' may change their expected text).

**Invariants:**

- A dry run never prints `REMOVED <worktree>` for a worktree that the archive-folder check of #943 or the autocrlf check of #946 keeps. Other refusals of a real run (the snapshot, the patch write, the read-back, the apply and the rechecks before removal) run only in a real run, so the dry run only predicts them.
- A worktree that holds a file Git would convert is never removed, on the clean path or the dirty path.

**Acceptance:** `node --test test/cleanup-sweep.test.mjs` passes, with one new case for each issue that fails on badc278. A case for #946 builds a clean, aged worktree with a tracked file whose `filter` attribute names a lossy clean filter and `core.autocrlf` false, and expects `KEPT ... converted files`. A second #946 case makes the same worktree dirty with one other edited tracked file and expects the same line. The case for #951 builds a dirty, aged worktree whose folder name holds a newline, runs the sweep, takes the path after `ARCHIVED` and checks that the file exists.

QA: read-only. Precondition: the real checkout holds a `wf_` worktree of a merged PR, made by hand if none exists. It is dirty (one edited tracked file), every file and folder in it is older than 7 days (`touch -t`), and it passes the conversion check: `core.autocrlf` is unset or false for it, and no tracked or untracked file in it has a converting attribute. Run `cleanup.sh sweep alfhen/agent-pr-pipeline <folder> --dry-run` on the real checkout with `AGENT_PR_PIPELINE_HOME` set to a new empty folder made read-only (`chmod a-w`, no `archive` folder in it, and the QA does not run as root), then set to a new empty writable folder. Report each line. Expected: for that worktree and its branch, the first run prints `KEPT <worktree> ... cannot archive` and no `REMOVED <worktree>` or `REMOVED branch <its branch>` line, the second prints `ARCHIVED <file>` and `REMOVED <worktree>`. Lines for other worktrees and branches are not checked, and nothing is deleted or written. A QA whose precondition does not hold is reported as not run.

### WB: the workflow and the bot answer

Closes #938, #939, #958.

- #958: the init block of `run-wave.js` keeps each `KEPT ... not listed` line of `cleanup.sh init` and adds it to `warnings` (declared before the init block).
- #939: `answerPrompt` step 1, the `RETRY` note that `call()` adds for the `botAnswer` role only, `agents/bot-answerer.md`, the SKILL.md step 10 paragraph that starts "The answer agent works on the pinned head" and the expected-head text of the row `bot answer: head moved` state one rule in the same words. A remote head that extends the pinned head is the expected head when `git merge-base --is-ancestor <pinned> <remote head>` holds and every extra commit is by the agent's own login (`gh api user`) and carries the trailer `Pipeline-Answer: <pinned sha>` (`git log --format='%(trailers:key=Pipeline-Answer,valueonly)'`). Each commit of the bot answer agent carries that trailer with its pinned head. Another step's late push has the same login but no such trailer, so it is not taken as the dead attempt's work. The agent checks out that remote head, so its next push is a fast-forward, and the answer reports `codeChanged: true`. Any other remote head is `headMoved`, as before.
- #938: the row `bot answer: head moved` of the SKILL.md failure table says to remove `answer` and `headSha` from the item, then rerun with `skipImpl: true`.

**Touches:** `workflows/run-wave.js` (the init block after `cleanupReady`, the `warnings` declaration, the `RETRY` text in `call()`, `answerPrompt` step 1); `agents/bot-answerer.md`; `skills/pr-pipeline/SKILL.md` (the row `bot answer: head moved` of the failure table, and the step 10 paragraph that starts "The answer agent works on the pinned head"); `test/sim-pipeline.mjs` (a new block of cases); `test/wave-prompts.test.mjs` (new cases).

**Acceptance:** `node test/sim-pipeline.mjs` passes, with a case where `init` prints a `KEPT ... not listed` line and the result's `warnings` holds it, and a case where a bot answer retry after its own push reaches the bot check. In that case the fake `botAnswer` returns `headMoved: true` on the retry unless the retry prompt holds the new rule text, so it fails on badc278 and when the `RETRY` change is removed. `node --test test/wave-prompts.test.mjs` also passes, with a case that reads `answerPrompt`, the `botAnswer` retry prompt and `agents/bot-answerer.md` and checks that each holds the ancestor check, the own-login rule and the `Pipeline-Answer` trailer rule.

QA: first a read-only part. A scratch script outside the checkout loads the branch's `workflows/run-wave.js` as `test/sim-pipeline.mjs` does. Its fake `init` agent returns the real output of `cleanup.sh init` on a new folder, with `AGENT_PR_PIPELINE_HOME` set to a scratch folder whose `tmp-folders.txt` is unwritable. Its bot item is built from the real entry WB of `docs/plan-0.11.1.md` on the default branch. Report `warnings` and step 1 of `answerPrompt`. Expected: `warnings` holds the `KEPT ... not listed` line, and step 1 holds the ancestor check, the own-login rule and the `Pipeline-Answer` trailer rule. Then a real run, which writes to the scratch repo `alfhen/pipeline-dogfood` (the build and bot steps push commits and post on its PR), and writes nothing to this repo or the real checkout. Precondition: `alfhen/pipeline-dogfood` has a scratch docs wave, the `tmp` folder of the run is new and not yet in `tmp-folders.txt` (`init` writes the list only for a new folder), and `AGENT_PR_PIPELINE_HOME` is set to a new scratch folder whose `tmp-folders.txt` is made unwritable (`chmod a-w`) before the run. Run one real `run-wave` with `sweep: "dry-run"` from the branch's own `workflows/run-wave.js` (`Workflow({scriptPath})` on that file, with `pluginRoot` still set), not the installed plugin's workflow, and report `result.warnings`. Expected: a `KEPT ... not listed` line from `init` is in `warnings`. Then print the `answerPrompt` of a real bot-answer item and check that step 1 holds the rule. A QA whose precondition does not hold is reported as not run.

### LR: land and release

Closes #124, #543, #894.

- #543: after `wait_rerun_started` finds the new run, `land-wave.sh` waits one third of its poll pause before `wait_ci` reads the check runs.
- #894: each `read_failing` call sets `pending` from the count it reads, so a run queued after the last `wait_ci` poll and before the last `read_failing` call keeps the review request back: the `pending` test before `ask_review` uses the count of the last `read_failing` call, and a non-zero count stops with `WAITING` before `request-review.sh` runs. A head with no runs and no statuses after the last poll keeps `pending=1`, so the land still reports `WAITING`. `land()` in `test/land.test.mjs` takes options, so the existing `--review` case runs with `--review`.
- #124: the trigger check of `release.sh` strips a `#` comment from the `on:` line, where a comment starts at a `#` that is outside quotes and follows a space or tab (a `#` inside a quoted string, such as `description: "#reason"`, is kept), and does not count a `release` key nested inside a flow mapping (`{ ... }`), such as a `workflow_dispatch` input. A first-level `release` key in `on: { ... }` still counts.

**Touches:** `scripts/land-wave.sh` (the rerun block of the main loop, `read_failing`); `scripts/release.sh` (the trigger check); `test/land.test.mjs` (`land()`, new cases); `test/release.test.mjs` (new cases).

**Invariants:**

- A head with a check that is pending or queued at the last `read_failing` call is never sent the review request. A check that queues after that read is not seen: `request-review.sh` reads no CI state before it posts, and it is outside this entry.
- A first-level `release` key under `on:` is always found as a release trigger.

**Acceptance:** `node --test test/land.test.mjs test/release.test.mjs` passes, with a late-queue case (a check queues after the last `wait_ci` poll and before the last `read_failing` call; expected: `WAITING` and no review request), a case for a head with no runs and no statuses that still reports `WAITING`, a case for #543 that records the pauses of a rerun (a fake `sleep` first on `PATH`) and fails when the wait after `wait_rerun_started` is removed, and the two trigger cases of #124. Each of these fails on badc278. Two further cases keep a first-level `release` key found: one in `on: { ... }`, and one in `on: { workflow_dispatch: { inputs: { why: { description: "#reason" } } }, release: {} }`, where the `#` is inside quotes. They can pass on badc278 too, so the new rule cannot drop the key.

QA: read-only. For #124: precondition, a scratch copy of `scripts/release.sh` can read a local workflow folder through a fake `gh` (as `test/release.test.mjs` does), with three workflow folders of one file each: one whose `on:` line ends with a `# release` comment, one with `on: { workflow_dispatch: { inputs: { release: {} } } }`, and one with `on: { release: {} }`. Run the dry run on each folder and report the trigger line. Expected: `MISSING: no workflow has a release or tag trigger` for the first two, and the trigger found for the third. Then run the same dry run on the real `.github/workflows/` folder of `alfhen/agent-pr-pipeline` at the head of the default branch, read through `gh` without a write. Expected: the trigger of `release.yml` is found. For #894: precondition, a real open PR of `alfhen/pipeline-dogfood` that is `CONFLICTING`, with every check and status of its head finished and successful, and a checked sha equal to its head. Run `land-wave.sh alfhen/pipeline-dogfood <pr>:<head sha>` and report the output. Expected: `LAND FIX #<pr> state=CONFLICTING failing=[]`, exit 3, no merge and no rerun call. Report it as not run when no such PR exists. #543 is reported as not run: only a rerun reaches the changed wait, and a rerun is a write. The #543 case of the Acceptance line covers it.

### SB: the branch pass of the sweep

Closes #944, #945, #948.

- #944: `sweep_branch` keeps the tip that `assess_run` assessed. Right before it deletes the branch, it reads the tip again and deletes only when the new read equals the assessed tip and no worktree has the branch checked out. It deletes with `git update-ref -d refs/heads/<b> <assessed tip>`, so a branch that moves after the read is not deleted either. `git branch -D` also removed the `branch.<b>` config, and `update-ref -d` does not, so after a successful delete the sweep removes that section (`git config --remove-section branch.<b>`, where a missing section is not an error). When the delete fails, the config stays.
- #945: `sweep_main` reads the head of the default branch on GitHub once. `sweep_branch` keeps a branch whose tip is that head. A failed read keeps every branch with `KEPT branch <b> cannot read`.
- #948: `sweep_branch` calls `assess_run`, not `assess`, before it deletes a branch.

**Touches:** `scripts/cleanup.sh` (`sweep_branch`, `sweep_main`); `test/cleanup-sweep.test.mjs` (`build()` for the new default-head read, new cases; the cases 'a branch whose tip is the default head' and the all-reads-fail loop may change).

**Invariants:**

- The sweep never deletes a branch whose tip differs from the tip `assess_run` assessed.
- The sweep never deletes a branch that a worktree has checked out at the worktree check, which runs right before the delete. A checkout that runs after that check and before `update-ref -d` is not prevented. `update-ref -d` also removes the branch's own reflog, so recovery of the commits is not guaranteed.
- The sweep never deletes a branch at the default head on GitHub as `sweep_main` read it at the start of the sweep, and deletes no branch when that head cannot be read. A head that moves on GitHub after that read is not seen until the next sweep.

**Acceptance:** `node --test test/cleanup-sweep.test.mjs` passes, with one new case for each issue that fails on badc278.

QA: read-only. Precondition: the real checkout holds two local branches made by hand and older than 24 hours (made with `GIT_COMMITTER_DATE` set in the past, which the reflog entry also takes, or left for a day): one at the head of a merged PR, one at the head of the default branch on GitHub. The local default branch and its remote-tracking ref both point at an older commit than the default head on GitHub (the old sweep already keeps a branch at either of them), and the QA reports the three SHAs. Run `cleanup.sh sweep alfhen/agent-pr-pipeline <folder> --dry-run` with `AGENT_PR_PIPELINE_HOME` set to a new scratch folder, and report each line. Then run it again, with the same scratch home and a `gh` wrapper first on `PATH` that fails only the read of the default head (`repos/<repo>/commits/<default>`) and passes every other call to the real `gh`. Expected: the first run keeps the branch at the default head and prints `REMOVED branch` for the other, the second prints `KEPT branch <b> cannot read` for both, and no branch is deleted. When a branch cannot be aged, that scenario is reported as not run, and the unit cases cover it. A QA whose precondition does not hold is reported as not run.

### SC: temp folders and the test harness

Closes #952, #956, #957.

- #956: in a dry run, the `open-*` check of `sweep_tmp_one` skips entries that the dry run already counts as gone (`DRY_GONE`), so the dry run prints what a real run prints.
- #957: the list-write failure case reaches the failure branch on macOS too, with a fake that fails after the truncate.
- #952: `GIT_ENV` removes the inherited git repository variables (`GIT_DIR`, `GIT_WORK_TREE`, `GIT_INDEX_FILE`, `GIT_OBJECT_DIRECTORY`, `GIT_ALTERNATE_OBJECT_DIRECTORIES`, `GIT_COMMON_DIR`).

**Touches:** `scripts/cleanup.sh` (`sweep_tmp_one`); `test/cleanup-sweep.test.mjs` (`GIT_ENV`, the list-write failure case, one new case).

**Acceptance:** `node --test test/cleanup-sweep.test.mjs` passes, with a dry-run case for a listed child named `open-1` that fails on badc278.

QA: read-only. Precondition: `AGENT_PR_PIPELINE_HOME` is set to a new folder, so the real list is not touched. A marked parent folder holds a marked child folder `open-1`. Both are listed in `<home>/tmp-folders.txt`, the child on the first line, and every file in both is older than 7 days (`touch -t`). Run `cleanup.sh sweep alfhen/agent-pr-pipeline <folder> --dry-run` and report each line. Expected: `REMOVED <child>`, then `REMOVED <parent>`, and no `KEPT <parent> ... open-1 folder` line. Nothing is deleted. A QA whose precondition does not hold is reported as not run.

### PW: the break-check rule of the verifier

Closes #705.

- #705: `agents/verifier.md`, `verifyPrompt` and SKILL.md step 2 say that the full-file run counts as `fails-without-change` only when the eval's own case ran in it and failed. A case that cannot run alone with the change gives `not-run` with the cause `case cannot run alone`.

**Touches:** `workflows/run-wave.js` (`verifyPrompt`); `agents/verifier.md`; `skills/pr-pipeline/SKILL.md` (step 2, the break-check sentences); `test/break-check-rule.test.mjs` (the cause list case); `test/wave-prompts.test.mjs` (new cases).

**Acceptance:** `node --test test/break-check-rule.test.mjs test/wave-prompts.test.mjs` passes, with cases that read the new rule in `verifyPrompt`, `agents/verifier.md` and SKILL.md step 2 and fail on badc278.

QA: first a read-only part. A scratch script outside the checkout loads the branch's `workflows/run-wave.js` as `test/sim-pipeline.mjs` does, with a code item built from the real entry PW of `docs/plan-0.11.1.md` on the default branch and one `error path` eval. Report the prompt of the `verify:<id>#1` agent. Expected: it holds the new rule text and the cause `case cannot run alone`. Then a real run, which writes to the scratch repo `alfhen/pipeline-dogfood` (the build pushes its branch before the verifier runs, and later steps can update its PR), and writes nothing to this repo or the real checkout. Precondition: a scratch code item of `alfhen/pipeline-dogfood` (kind `code`, not `docs`) with one eval of kind `error path` given in `prs[].evals`, so the list passes the list rules and can pass the evals check and the run reaches the verifier. When the run stops before the verifier (for example `evals refused:` or `evals check:`), the QA is reported as not run. Run one real `run-wave` on it from the branch's own `workflows/run-wave.js` (`Workflow({scriptPath})` on that file, with `pluginRoot` still set), not the installed plugin's workflow, read the prompt of the `verify:<id>#1` agent from the run's agent transcripts, and report it. Expected: it holds the new rule text and the cause `case cannot run alone`. A QA whose precondition does not hold is reported as not run.

## After the waves

The version PR sets 0.11.1 in `.claude-plugin/plugin.json`, `VERSION` in `run-wave.js`, the release line of `agents/goals-preflight.md` and `.claude-plugin/releases.txt`, then writes the manifest. The main session runs `release.sh` after the maintainer merges it.
