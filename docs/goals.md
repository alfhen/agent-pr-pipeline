# Goals

A Claude Code plugin that builds a release as small PRs, each checked by separate agents, and merged by the main session. It is primarily for me and the Claude sessions that work with me, on my repos.

## Goals

1. **Quality.** No agent checks its own work, and no code lands that no other agent checked. How many checks a PR gets follows its size and risk. A small, low-risk PR gets the verifier and one reviewer.
2. **My attention.** I set goals and outcomes, and I decide scope and architecture questions. I do not read code or make releases. I merge changes to this file, and every PR that touches a path only I merge: the plans (`docs/plan-*.md`), `AGENTS.md`, `.github`, the plugin manifest, and the gate's own scripts and roles. An action that cannot be undone stops and asks me, in plain words about its effect.
3. **Cost.** Fewer tokens per merged PR.
4. **Self-improvement.** After each run of the pipeline on another of my repos ends, the run is written to the ledger automatically. Agents then evaluate what worked well and what didn't, and file the feedback in this repo as issues, with details of the other repo (code, data, names) left out. When I watch a run, they show me the feedback first. An unattended run files it without my approval, within limits: at most three items for each run, only items with evidence and a suggested change, a daily cap, and an item that repeats an open issue becomes a comment on that issue.
5. **Speed matched to effort.** How fast a PR goes, and how much checking it gets, follows how big or risky the change is. A single quick fix can skip the full plan, but only after a small triage step: an adversarial review checks whether its size and risk allow going straight to build.
6. **Works on all my repos:** laravel-idioms, Tagreeve, Gossamr and the rest, whatever the stack.
7. **Automatic improvement.** A scheduled routine triages the issues the evaluation agents file, plans releases from them and runs those releases through the pipeline. Agents merge a PR when its checks pass, unless it touches a path that **My attention** reserves to me. The repo's CI makes the release: it runs the release checks, then tags and publishes. No person and no agent session makes a release.
8. **Small enough to understand.** A new session can learn how the pipeline works from AGENTS.md and the skill in one read. Work on the pipeline itself is a limited share of each release. The budget is hard: the skill stays under 40 KB, the workflow stays under 150 KB, and the pipeline has at most 12 agent roles.

## Next

Shrinking comes before the 0.13.0 milestone. Until goal 8's budget holds, the cloud routine stages 2 to 4 (see `docs/cloud-routines.md`) and CI releases wait, and minor findings stay on the PR checklist.

## Non-goals

- **Code for other agent tools.** It is built for Claude Code. Another workflow host may run the workflow only if it gives `agent()`, `parallel()` and `log()` as Claude Code's Workflow tool does, with the plugin's agent types, and gives the agents Claude Code's Bash, Write and Skill tools, because their prompts assume them. It may also give the `agentPrPipelineScript()` hook, and it should set `AGENT_PR_PIPELINE_AGENT` in every shell. The pipeline keeps no code for any one other tool.
- **A product for other people.** It isn't one.
- **Replacing CI or the review bots.** It doesn't do that.
- **A hosted service.** It isn't one.

Why: this is a personal tool for me, and I decide how my agents run.

## Users

- **Me.** I set goals and outcomes, decide scope and architecture questions, and read the release reports.
- **Claude sessions that work with me.** They plan releases and run waves on my repos.
- **The scheduled routine.** It triages the filed issues, plans releases and runs them through the pipeline.

## How to change this file

Agents may propose changes to this file in a PR of their own. They may clarify wording or add an example. Adding, removing or reversing a goal or non-goal is my decision. I merge every change to this file myself, even where agents may merge other PRs. Plans are checked against this file before anything is built.
