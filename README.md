# agent-pr-pipeline

A Claude Code plugin for building a release as a series of small PRs. Separate role agents implement, test from a clean clone, review adversarially, fix, update the docs, open the PR and answer the review bots. The main session merges a PR that passed the path gate and the merge-safety agent. The maintainer merges every other PR, including every rerun.

It grew out of building [Tagreeve](https://github.com/alfhen/tagreeve) (first called Pingwright) 0.1 to 0.4 this way: more than 150 PRs, each one through the same loop.

## What is in it

- **Skills.** `pr-pipeline` runs the loop: plan, waves, land and merge. `write-goals` interviews the maintainer and writes the product goals document that the pipeline needs before its first run.
- **Role agents.** `evals-writer`, `implementer`, `tester`, `verifier`, `reviewer`, `qa`, `arch-reviewer`, `product-reviewer`, `fixer`, `docs-writer`, `docs-reviewer`, `pr-opener`, `bot-waiter`, `bot-answerer`, `land-fixer`, `merge-safety`, `goals-preflight`, `triager`, `pipeline-io`, `evaluator` and `feedback-redactor`. Each has its own rules, model, effort and the smallest tool set its role needs.
- **Workflow.** `run-wave` runs one wave of PRs through the loop with the role agents.
- **Scripts and templates.** The land and merge scripts, `gate-files.sh`, `pr-files.sh`, `plugin-version.sh`, `role-files.sh`, `semver.sh`, `bot-status.sh`, `request-review.sh`, `wait-bots.sh`, `quick-brief.sh`, `pr-overlap.sh`, `io.sh`, `recover-evals.sh`, `check-syntax.sh`, `cleanup.sh`, `check-version.sh`, `scripts/release.sh`, the goals check, `scripts/file-feedback.sh`, `scripts/token-report.sh`, `scripts/ledger.sh`, `scripts/after-run.sh`, `scripts/resume-args.sh`, and the plan, goals, `AGENTS.md` and `pipeline.json` templates.

## Install

The repo is its own plugin marketplace. You need `gh` signed in, with git using it (`gh auth setup-git`), because the repo is private.

For yourself:

```bash
claude plugin marketplace add alfhen/agent-pr-pipeline
claude plugin install agent-pr-pipeline@agent-pr-pipeline
```

In a session, `/plugin marketplace add alfhen/agent-pr-pipeline` and `/plugin install agent-pr-pipeline@agent-pr-pipeline` do the same.

On Claude Code 2.1.275 or later, one step also works: `/plugin install agent-pr-pipeline --marketplace alfhen/agent-pr-pipeline`.

For a team repo, add this to the repo's `.claude/settings.json`. Claude Code offers the plugin to each person who trusts the folder. If someone does not get it, they run the install command above with `--scope project`.

```json
{
  "extraKnownMarketplaces": {
    "agent-pr-pipeline": { "source": { "source": "github", "repo": "alfhen/agent-pr-pipeline" } }
  },
  "enabledPlugins": { "agent-pr-pipeline@agent-pr-pipeline": true }
}
```

Updates: `claude plugin update agent-pr-pipeline@agent-pr-pipeline`. A new version reaches users when `version` in `.claude-plugin/plugin.json` changes.

## Before the first run in a repo

Run `/agent-pr-pipeline:write-goals`. It asks you for the product's goals, non-goals and users, writes the goals document (for example `docs/goals.md`) and checks it. Merge it in its own PR. The pipeline refuses to start without it.

Then copy `templates/pipeline.json` to `.github/pipeline.json` and add the paths the repo wants gated. The template already gates the CodeRabbit settings files (`.coderabbit.yaml`, `.coderabbit.yml`, `.coderabbit.config.ts`), because a PR can change how the review bot judges it. Keep them in the list. Without the file, `gate-files.sh` uses the plugin's default gates, and `release.sh` refuses because `autoRelease` is not true. `knownFlakes` in the same file lists check names that may fail for reasons outside a PR. `land-wave.sh` reruns the failed jobs of those checks, once. It also reruns once a failed check that is not listed, when the PR head is a merge of the default branch into the previous head and each parent has at least one run of that check and every such run succeeded. It also reruns once a failed Actions run when every failed job in it failed in a setup or install step, or lost its runner, and the run is on its first attempt. A failed commit status is never rerun. On the infra path, a failed test step or a `timed_out` job does not qualify. Otherwise it prints `NO RERUN` with the cause. `ciChecks` (default `["ci"]`) lists the CI checks that may stand in for an eval the verifier could not run.

## Use

Ask Claude Code to plan and build a release or a set of issues with the pipeline. It will:

1. triage the issues against the code,
2. write a plan with waves, Touches and Acceptance lines, and put the plan through review,
3. run each wave with the `run-wave` workflow. A single issue can skip the plan with the `quick` option: a triager agent first decides `build`, `plan` or `decline`, and a build of size L or risk high becomes a plan. A small, low-risk build gets lighter checks,
4. land the ready PRs with `scripts/land-wave.sh`.
   - It merges only the commit the pipeline checked, with green CI and a review bot's approval (or its comments answered and nothing new raised, or a clean CodeRabbit review that was asked for after the push).
   - First a script checks the changed files against the gated paths. The merge-safety agent then decides `safe` or `person` for the rest.
   - The land value from the workflow ends in `:auto` only for a PR that passed both. Only a `:auto` PR is merged by an agent.
   - A PR with an untested item (a check that was refused or could not run, or a QA scenario that did not run) never gets `:auto`. Its body lists the items, and the maintainer runs them before the merge.
   - A rerun PR (land fix, `skipImpl`, resume or decision rerun) skips both checks and never gets `:auto`. The maintainer merges it.
   - Code that a land fix adds is tested and reviewed by other agents before the PR can land.
   - For a merge you asked for in the conversation, the merge scripts take `--person`.
5. show the maintainer the feedback items from the end-of-run evaluation and, after approval, file them with `scripts/file-feedback.sh`. The evaluation also assesses token cost from waste signals, and `scripts/token-report.sh` prints the real token numbers after the workflow ends. `scripts/after-run.sh` runs the token report and `scripts/ledger.sh` in one command, and `scripts/resume-args.sh` makes the resume item of a PR from an earlier result. The ledger writes one record for each PR of the run as a comment on the repo's ledger issue (label `pipeline-ledger`), and `ledger.sh <repo> report` prints a report in plain words. Only `ledger.sh <repo> init`, run on the maintainer's go-ahead, makes the issue. For a wave in another repo, a redactor and a denylist keep that repo's details out of the issues.
6. clean up. When a PR's work ends, a small agent deletes its clones and its finished worktrees, and after the evaluation the rest of the temp folder goes too, with the `io-large.*` files of large agent output. `cleanup: false` turns this off, and the result has a `cleanup` field that lists what was removed or kept. At the wave start, when `checkout` is set, the workflow also runs `cleanup.sh sweep` once to remove finished worktrees and local branches. The result has a `sweep` field with its lines. `sweep: false` turns it off, and `sweep: "dry-run"` only reports.

Read [skills/pr-pipeline/SKILL.md](skills/pr-pipeline/SKILL.md) for the loop, the workflow arguments, the role agents, cost and caching, and what to do when a step fails.

## Cloud routines

From 0.8.0 the routine runs as Claude Code cloud routines: triage, build and collect, on schedules only (no webhooks). A setup script installs the release that a repo pins in `.github/pipeline.json`. The routines label issues, build the small ones into PRs and file feedback within limits. Routines are told never to merge; the maintainer merges every PR (see "What holds and what does not" in [docs/cloud-routines.md](docs/cloud-routines.md)). See that page for setup, the settings, onboarding a repo and retiring the local routine, and use the `cloud-routines` skill to create the routines.

## The local triage routine

The local routine is replaced by the cloud routines once it is retired (docs/cloud-routines.md). An optional scheduled job triages the open `pipeline-feedback` issues of a repo, with guards that let it read and record but not build or merge. It runs at the installed minutes of each hour (`install.sh --minutes`, default 7). It starts in `observe` mode, which changes nothing on GitHub. Install it with `routine/install.sh <owner/repo>`. See [docs/routine.md](docs/routine.md).

## Needs

- Claude Code with the Workflow tool and `gh` signed in.
- A review bot on the repo, such as CodeRabbit or Gitar. Its approval is the merge gate. For CodeRabbit only, a clean review that was asked for with `@coderabbitai full review` also clears the gate. That is a completed review run of CodeRabbit whose findings, when it has any, are inline comments ranked Minor or Trivial that the maintainer's account answered. A PR that changes a CodeRabbit settings file (`.coderabbit.yaml`, `.coderabbit.yml` or `.coderabbit.config.ts`, also by a rename), or whose changed files cannot be read, or whose changed-file list holds 3000 files or more, does not clear the gate this way. A review text that counts 0 comments, or that holds more than CodeRabbit's standard frame, does not clear the gate and goes to a person. Another review bot clears it by approval or by answered comments, and needs its exact login in `BOT_LOGINS`. Set `BOT_LOGINS` to the bots that are installed: the bot wait stops only when every listed bot has finished on the head, so a listed bot that is absent makes every wait run to its limit.
- CI that runs the same checks the agents run, and the full e2e suite.

## Develop

- Load your working copy without installing: `claude --plugin-dir .`
- Check the manifests: `claude plugin validate .` and `claude plugin validate .claude-plugin/plugin.json`
- Simulate the workflow with a fake `agent()`: `node test/sim-pipeline.mjs`. Run it after every change to `workflows/run-wave.js` or `agents/`. Set `SIM_CASE_FILTER` to run only the cases whose name holds that text. The run exits non-zero when no case matches. Script tests: `node --test test/*.test.mjs`.
- Run the checks in [AGENTS.md](AGENTS.md) before you push. The `ci` workflow runs the same checks on every PR.
- The `ci` workflow also runs `scripts/check-version.sh`. The manifest version must be semantic and, in a PR that changes it, higher than the latest tag.
- The `release` workflow runs when a release is published. It runs the simulation and checks that the manifest version matches the tag.
- `.github/pipeline.json` lists the gated paths of this repo, its `knownFlakes`, `ciChecks` and `autoRelease`. A PR that touches a gated path is merged by the maintainer, never by an agent. `templates/pipeline.json` is the starting file for another repo.
- `scripts/release.sh` makes a release from the main session after the last wave. It runs only when `autoRelease` is true and its checks pass. The skill lists the checks. It refuses until a tag exists, so the maintainer makes the first release. A PR merged by hand has no merge record: the maintainer can name its number with `--hand-merged`. It never publishes a package: the repo's CI does that.

## Explainer

`docs/explainer.html` explains the loop in plain words, for people who will not run it. It is a page fragment for a host that adds the HTML skeleton.

## License

MIT
