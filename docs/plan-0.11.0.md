# Plan for 0.11.0: the pipeline cleans up its own leftovers

## Status (2026-11-28)

- Draft. Built on release 0.10.4, which is not out yet. This plan is reviewed and built after 0.10.4 ships.
- The maintainer set the scope: 0.11.0 is only the automatic cleanup. The cost and speed issues that were on the 0.11.0 milestone moved to 0.12.0.

## Summary in plain words

Each PR cleans up after itself today (step 12, `scripts/cleanup.sh`). It deletes its clones and the worktrees its writers pushed from. Many things stay behind:

- A worktree with uncommitted changes, or one whose head commit is not on GitHub, is kept with a `KEPT` line, and nobody comes back for it.
- The worktrees that the Agent tool makes (`agent-*`) are never cleaned.
- Local branches stay after their PR merged. PRs land by squash merge, so `git branch -d` never removes them.
- Temp folders of old waves stay until a reboot clears them.

On 2026-11-28 the main checkout held 7 such worktrees and 28 such branches, all from the 0.10.0 waves, and their PRs had all merged. SKILL.md says to clean them by hand after a release. This plan makes that a script, `cleanup.sh sweep`, that the workflow runs at the start of each wave and the main session runs after each release.

The sweep runs from a session worktree too: it finds the main checkout by itself (choice 9).

What you do: merge this plan. Say before the merge if you want a different pick for choice 8, which moves earlier promises of 0.11.0.

## Choices for the maintainer

Merging this plan accepts the pick of each line. Say so before the merge to change one.

| # | Choice | Pick | Why |
| --- | --- | --- | --- |
| 1 | When a leftover is done. | Its head commit is on GitHub, and it is on the default branch, or every PR that GitHub lists for it (`GET repos/<repo>/commits/<sha>/pulls`) is merged or closed. A commit with no PR and not on the default branch is not done. | A squash merge leaves the branch commits off the default branch, but GitHub still lists the PR for them. Work that GitHub does not hold is never deleted. |
| 2 | Which worktrees the sweep may touch. | Only worktrees under `<repo>/.claude/worktrees/` whose name starts with `wf_` (the workflow) or `agent-` (the Agent tool), and only when no file in them changed for 24 hours. "Changed" means the newest mtime of any file in the tree (`find <dir> -mmin -1440`, which works on macOS and Linux; no `stat` flags), not the mtime of the top folder. Never the worktree that holds the current folder, and never a session worktree of another name. | A live session or a running wave may still use a newer worktree. The names are the ones the pipeline makes. |
| 3 | A worktree with uncommitted changes. | When its head is done by choice 1 and no file in it changed for 7 days, the sweep first writes an archive patch to `<home>/archive/<owner>-<repo>/<worktree>-<date>.patch` (`<home>` is in choice 6). The patch holds every change: it stages all tracked and untracked files that are not ignored into a temporary index (`GIT_INDEX_FILE`, `git add -A`, so the real index is not touched) and writes `git diff --cached --binary HEAD`. It then reads the patch back: the file is not empty and `git apply --check --cached` passes against `HEAD` in a second temporary index. Only then does it run `git worktree remove --force`, and the branch goes by choice 4. If the write or the read-back fails, it prints `KEPT ... cannot archive` and removes nothing. A locked worktree is kept. Ignored files (build output) are not archived: a comment at the top of the patch lists their names, and they are deleted with the worktree. Otherwise the worktree is kept with `KEPT ... uncommitted changes`. This is the one place the pipeline uses `--force` for a worktree, and the SW PR says so in SKILL.md step 12 and in the header of `cleanup.sh`. | On 2026-11-28 three such worktrees held edits of minor passes that had shipped. Choice 1 proves the commits only, so the patch is the proof for the edits: a new file or a binary change is in it, and it applies. The `--force` is needed because git refuses a dirty tree without it. |
| 4 | Local branches. | The sweep deletes a local branch when choice 1 holds for its tip, no worktree has it checked out, it is not the default branch, and it has no open PR. A branch whose tip is not on GitHub is kept. | It keeps every commit that exists only on this machine. |
| 5 | Remote branches. | Report only. The sweep prints one `REMOTE` line for each remote branch whose PRs are all merged or closed, and deletes none. | Deleting a remote branch is outward-facing. `merge-pr.sh` already deletes the branch of each PR it merges. |
| 6 | Temp folders, and where the pipeline keeps its files on the machine. | The one per-machine home is the one `routine/install.sh` uses: `<home>` is `${AGENT_PR_PIPELINE_HOME:-$HOME/.agent-pr-pipeline}`. `cleanup.sh` gets one function that computes it, with the same expression, and the archive and the list use only that function. `cleanup.sh init` adds each marked temp folder to `<home>/tmp-folders.txt`. The sweep deletes a listed folder only when it still has the `.pipeline-tmp` marker, no file in its whole tree changed for 7 days (newest mtime, as in choice 2), and it holds no `open-*` entry at its top. A folder with an `open-*` entry is kept with `KEPT ... open-<id> folder`: the opener of a blocked PR names files in it (SKILL.md step 12), and it stays until the maintainer deletes it. The sweep drops a deleted or missing folder from the list. `init` refuses a folder name with a newline, like its other refusals, so a list line is one folder. If `init` cannot write the list, it still marks the folder and prints `KEPT <folder> not listed: cannot write <list>`; the wave-end `clones --all` then cleans that folder. | The workflow has no filesystem access, so the folders must be listed when they are made. The marker rule is the one `cleanup.sh clones` already uses. A second home next to `~/.agent-pr-pipeline` would need a second test override, and `~/.claude` is Claude Code's folder, where the sandbox refused a write in plan 0.7.0. |
| 7 | When the sweep runs. | Once at the start of each wave, through a `pipeline-io` agent, before the first build. And in Step 3 of SKILL.md, after the release. Args `sweep: false` turns it off, and `sweep: "dry-run"` runs it with `--dry-run` (for the QA of WS). A routine may not set `sweep` (it joins the refused `waveArgs`, like `cleanup`). | The start of a wave has no worktree of that wave yet. A failed sweep never stops a wave. |
| 8 | Earlier promises of 0.11.0, which this cleanup-only scope leaves open: routine stages 2 to 4, releases made by CI, the deletion of the local runner (`routine/`), and #78 (a clean rerun can never get `:auto`). Plan 0.10.0 (choices 2 and 6) moved all four to 0.11.0. | Proposed: move all four to 0.12.0 with the cost issues. The version PR of 0.11.0 edits every line that promises them: `docs/routine.md` line 3, `docs/cloud-routines.md` lines 70 and 297, `skills/pr-pipeline/SKILL.md` line 433 and the pinned test `test/skill-notes.test.mjs` (the test at line 78 and its list at lines 93 and 94). The maintainer moves #78 to the milestone of the new release. | Only the maintainer changes product scope. If you want any of the four to stay in 0.11.0, say so before the merge, and this plan gets an entry for it. |
| 9 | Which checkout the sweep cleans. | `sweep <owner/repo> <folder>` takes any folder of the repo, a session worktree included. It resolves `git -C <folder> rev-parse --git-common-dir` to an absolute path (portable: `cd` and `pwd -P`); the main checkout is the parent of that `.git` folder. It checks that `origin` of the main checkout names `<owner/repo>`, and otherwise prints `KEPT <folder> not a checkout of <owner/repo>` and stops. The workflow passes `.`, the folder of the `pipeline-io` agent, so no new path argument exists. | The maintainer's main session runs in `<repo>/.claude/worktrees/session-*`. Taken as the top of the current worktree, the path finds no `wf_` worktree and the sweep cleans nothing on the real path. |

## Decisions

- **The plan review runs with `maxRounds` 2.**
- The sweep prints one line per item, `REMOVED`, `KEPT <why>`, `ARCHIVED <patch>` or `REMOTE`, and exits 0, like the other `cleanup.sh` commands. `--dry-run` prints what it would do and changes nothing.
- The sweep reads GitHub only with `GET`, through `gh_read` of `scripts/gh-read.sh` (GET-only, tries a transient failure again, keeps a 4xx as final). A 404 for the commit means `KEPT ... not on GitHub`. Any other failed read, a network error included, means `KEPT ... cannot read`. It never pushes and never deletes a remote branch.

## Rules for every PR

- A PR edits only the parts its Touches line names.
- A test of a statement that says nothing happens is built from the case where it does happen, with one change. The same test file holds that positive case, and the negative test asserts the printed line that names its cause.
- Tests build real git repos and worktrees in a temp folder and use `test/fake-gh` for GitHub. No test touches the real `~/.agent-pr-pipeline`: every test sets `AGENT_PR_PIPELINE_HOME` to a temp folder, and the archive and the list read it only through the one function in `cleanup.sh`.
- Scripts under `scripts/` use `gh api` only, and no command that exists on only one of macOS and Linux. CI runs on Linux.
- Docs: Simplified Technical English, no em dashes.

## Waves

```mermaid
flowchart LR
  SW[SW sweep of worktrees and branches] --> TF[TF temp folder list]
  SW --> WS[WS wave start and release step run the sweep]
  TF --> V[Version PR and release 0.11.0]
  WS --> V
```

Summary: wave 1 builds the sweep of worktrees and branches. Wave 2 adds the temp folder list and has the workflow and the release step run the sweep. Then the version PR and the release.

### Wave 1

**SW `cleanup.sh sweep` removes finished worktrees and local branches.**
Touches: `scripts/cleanup.sh` (a new `sweep <owner/repo> <folder> [--dry-run]` command, the one function that computes `<home>`, and the usage lines; the existing commands are not changed), a new `test/cleanup-sweep.test.mjs`, `test/fake-gh` (only to answer `commits/<sha>/pulls`, when it does not already), `skills/pr-pipeline/SKILL.md` (the file list line for `cleanup.sh`, and the `KEPT` row of "When things go wrong").
Acceptance: a new test 'sweep removes a finished pipeline worktree and its branch' builds a repo with a worktree `wf_x-1` on branch `worktree-wf_x-1`, ages it past 24 hours, and has fake-gh list one merged PR for its tip. `cleanup.sh sweep` prints `REMOVED` for the worktree and the branch, and both are gone. Sibling tests, one change each, assert the printed cause: a PR that is open prints `KEPT ... open PR`; a tip that GitHub does not hold prints `KEPT ... not on GitHub`; a worktree whose top folder is old but that holds a file changed less than 24 hours ago prints `KEPT ... changed in the last 24 hours`; the worktree that holds the current folder prints `KEPT ... current folder`; a dirty worktree newer than 7 days prints `KEPT ... uncommitted changes`; a commit that GitHub answers with a 404 prints `KEPT ... not on GitHub`; a commit read that fails with a `.error` fixture of a network error prints `KEPT ... cannot read` and removes nothing; an archive that cannot be written (the archive path is a file) prints `KEPT ... cannot archive` and the worktree stays.
Positive and invariant tests: a dirty worktree older than 7 days, with a modified tracked file, an untracked file `new.txt` holding `UNIQUE-MARKER-123` and a binary file, prints `ARCHIVED <patch>`; the patch is read back, `grep` finds the marker in it, and `git apply` of the patch in a clean checkout of the same commit restores all three files. The same case with an `agent-*` worktree on the default-branch head is archived the same way (a done head is no proof for the edits). One run that prints `REMOVED` for a `wf_` worktree also holds a `session-x` worktree, and the test asserts that `session-x` is still on disk and in `git worktree list`. A test that starts the sweep from inside a `session-s` worktree of the same repo (`cleanup.sh sweep o/r .`) prints `REMOVED` for an aged merged `wf_a-1` of the main checkout and no line for `session-s`; a folder that is not a checkout of the repo prints `KEPT ... not a checkout of o/r`. A remote branch of a merged PR prints `REMOTE`, and the test asserts with `git ls-remote` that it still exists. `--dry-run` runs on the same repo as the real run: it prints the same lines, and the worktree, the branch, the archive folder and the list file are unchanged. In the real run and in the `--dry-run` run the test reads `FAKE_GH_LOG` and asserts it is not empty and every line is a `GET`. The first test fails on the current main, which has no `sweep` command.
Invariants:
- Nothing whose commits GitHub does not hold is deleted, and no uncommitted content is deleted unless a patch that holds it has been written and read back.
- No remote branch is deleted, and no write call is made to GitHub.
- A failed GitHub read keeps the item, with `KEPT ... cannot read`. Only a 404 means `not on GitHub`.
QA: read-only. Run `cleanup.sh sweep alfhen/agent-pr-pipeline <folder> --dry-run` twice on the real checkout: once with the main checkout as the folder, once from inside the session worktree. Report each line. Expected: both runs print the same lines, every `REMOVED` line names a worktree or branch whose PR is merged, no line names the session worktree, and no archive folder is made.

### Wave 2

**TF The sweep deletes old temp folders of the pipeline.**
Touches: `scripts/cleanup.sh` (`init`, which adds the folder to the list after it writes the marker; the `sweep` command, which reads the list), `test/cleanup-sweep.test.mjs` (new tests), `skills/pr-pipeline/SKILL.md` (the `tmp` argument line of "Workflow arguments").
Acceptance: a new test 'sweep deletes a listed temp folder that is 8 days old' runs `cleanup.sh init` on a folder, ages every file in it 8 days, then runs `sweep`: it prints `REMOVED <folder>` and the folder and its list line are gone. Sibling tests, each in a run that also prints `REMOVED` for a second old folder of the same list, so a run that prints nothing fails: a folder with a file 2 days old deep in the tree, whose top folder is 8 days old, prints `KEPT ... changed in the last 7 days` and stays; an old folder with an `open-P1` sub-folder prints `KEPT ... open-<id> folder` and stays; a listed folder with no marker prints `KEPT ... no marker` and stays listed; a folder that is gone is dropped from the list; `init` on a name with a newline refuses and writes no list line; `init` with an unwritable list prints `KEPT ... not listed: cannot write` and still writes the marker; `--dry-run` prints the same lines and changes no folder and no list. The first test fails on main, where `init` writes no list.
Invariants:
- Only a folder with the marker is deleted. The refusal rules of `init` (home folder, the top of a git repo, a shared temp folder) also hold for the sweep.
- A folder with an `open-*` entry, or with any file changed in the last 7 days, is never deleted.
QA: read-only, on real input. Run one real `init` in a `pipeline-io` agent first, to prove that `<home>` is writable from that agent (if it is not, the PR stops and asks the maintainer). Then run `cleanup.sh sweep alfhen/agent-pr-pipeline <folder> --dry-run` against the real list and the real temp folders. Expected: no `REMOVED` line for a folder with a recent file or an `open-<id>` folder, no line for a folder that is not listed, and the list file and the folders are the same after the run. Report each line.

**WS The wave start and the release step run the sweep.**
Touches: `workflows/run-wave.js` (one `pipeline-io` call of `cleanup.sh sweep <A.repo> .` before the first build, when `cleanupReady` and `A.sweep !== false`, with `--dry-run` when `A.sweep === "dry-run"`; its lines go to `result.sweep`), `test/sim-pipeline.mjs` (new cases), `skills/pr-pipeline/SKILL.md` (the `sweep` argument line, the result field, and one sentence in Step 3 after the release), `routine/config.jq` (the refusal list of `waveArgs` gets `sweep`), `docs/cloud-routines.md` (the `waveArgs` row names `sweep` as refused), `test/routine-settings.test.mjs` (`sweep` joins the refused keys), `docs/routine.md` (one sentence: the routine works in its own clone and does not sweep the maintainer's checkout; the page stays until the runner is deleted, choice 8).
Acceptance: `node test/sim-pipeline.mjs` has a new case 'a wave runs the sweep once before the first build': the sweep io call comes before the first implementer call, its prompt holds the repo and the folder `.`, and `result.sweep` holds its lines. Sibling cases, each beside a wave of the default that runs the sweep: `sweep: false` makes no sweep call; `sweep: "dry-run"` adds `--dry-run` to the call; a sweep call that fails adds one warning and the wave goes on; a resumed wave makes the call once. `test/routine-settings.test.mjs` refuses `waveArgs.sweep`. The first case fails on main, which makes no sweep call.
Invariants:
- A sweep failure never stops a wave or a PR.
- The sweep runs at most once per wave.
QA: run the real step read-only. Run one real `run-wave` on a scratch docs wave of `alfhen/pipeline-dogfood` with `sweep: "dry-run"`. Report `result.sweep`, the number of `pipeline-io` agents and the warnings. Expected: the lines match a hand run of `cleanup.sh sweep alfhen/pipeline-dogfood . --dry-run` from the same folder, nothing is deleted, no warning names the sweep, and the exit code and the output of the real io agent reach `result.sweep`.

### Version PR

The version PR bumps the version to 0.11.0 and edits the lines of choice 8 (the four promise lines and the pinned test), as plan 0.10.0 did for its own.
