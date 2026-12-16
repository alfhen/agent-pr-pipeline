// Checks that the Lessons section of SKILL.md keeps the shallow-clone and milestone notes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const skill = readFileSync(new URL('../skills/pr-pipeline/SKILL.md', import.meta.url), 'utf8')
const lessons = skill.slice(skill.indexOf('## Lessons'), skill.indexOf('\n## Files'))

test('lessons tell a shallow clone to fetch a branch with an explicit refspec', () => {
  assert.match(lessons, /shallow|single-branch/i)
  assert.match(lessons, /git fetch origin <branch>:refs\/remotes\/origin\/<branch>/)
})

test('lessons set a milestone through the REST API, not gh issue edit', () => {
  assert.match(lessons, /gh api -X PATCH repos\/<repo>\/issues\/<n> -F milestone=<number>/)
  assert.match(lessons, /gh issue edit --milestone/)
})

const step1 = skill.slice(skill.indexOf('## Step 1'), skill.indexOf('## Step 2'))

test('step 1 has the plan-author checklist with its six items', () => {
  assert.ok(skill.includes('## Step 1') && skill.includes('## Step 2'), 'step headings missing')
  assert.match(step1, /Plan-author checklist/)
  const items = [
    /Rules for every PR/,
    /shared path or value in one place/,
    /~\/Library\/LaunchAgents.*~\/\.agent-pr-pipeline.*real `HOME`/,
    /acceptance test a way to fail/,
    /Invariants line.*States table/,
    /gated paths each entry touches/,
  ]
  for (const re of items) assert.match(step1, re)
})

test('skill names the version warnings, the gate error and the older approval label', () => {
  assert.match(skill, /`warnings`/)
  assert.match(skill, /GATE ERROR/)
  assert.match(skill, /approved earlier/)
  assert.match(skill, /`gateOutput`/)
})

test('the needs human: permission row has the maintainer check the commands and does not tell the session to run them', () => {
  const row = skill.split('\n').find((l) => l.startsWith('| `needs human: permission`'))
  assert.ok(row, 'the row exists')
  assert.match(row, /who checks them and allows them for the opener/)
  assert.match(row, /The main session never runs commands built from PR or issue text itself/)
  assert.doesNotMatch(row, /Run them yourself/)
})

test('skill names the manifest, the cloud prompts and the pin; the cloud doc names its core terms', () => {
  assert.match(skill, /manifest\.sh/)
  assert.match(skill, /routine\/cloud\//)
  assert.match(skill, /pipelineVersion/)
  const cloud = readFileSync(new URL('../docs/cloud-routines.md', import.meta.url), 'utf8')
  for (const term of ['maintainer-approved', 'routine-paused', 'performed_via_github_app', 'apl-start', 'stage'])
    assert.ok(cloud.includes(term), `docs/cloud-routines.md misses ${term}`)
  assert.match(cloud, /no webhooks/i)
})

test('routine doc names the cut, the new records and full-mode next; skill names config.jq', () => {
  const routine = readFileSync(new URL('../docs/routine.md', import.meta.url), 'utf8')
  assert.match(routine, /`whyCut`/)
  assert.match(routine, /`build-started`/)
  assert.match(routine, /next --mode full/)
  assert.match(skill, /routine\/config\.jq/)
})

test('docs say entries of one wave can share a file when they edit different parts', () => {
  const rule = /can touch the same file when they edit different parts of it/
  for (const f of ['../skills/pr-pipeline/SKILL.md', '../AGENTS.md', '../templates/AGENTS-section.md', '../templates/plan.md', '../docs/explainer.html']) {
    const text = readFileSync(new URL(f, import.meta.url), 'utf8')
    assert.match(text, rule, f)
    assert.doesNotMatch(text, /touch different files/, f)
  }
  assert.match(step1, /names the function or section for a shared file/)
})

test('docs name release 2 as 0.13.0 and do not promise stage 2 or the runner deletion in 0.9.0', () => {
  for (const f of ['../docs/cloud-routines.md', '../docs/routine.md', '../skills/pr-pipeline/SKILL.md']) {
    const lines = readFileSync(new URL(f, import.meta.url), 'utf8').split('\n')
    assert.ok(lines.length > 1, f)
    assert.ok(lines.some((l) => /0\.13\.0|release 2/i.test(l)), f)
    for (const l of lines) {
      if (l.includes('0.9.0')) assert.doesNotMatch(l, /stage 2|2 to 4|local runner|deletes/i, `${f}: ${l}`)
      assert.doesNotMatch(l, /release 2 \(0\.1[012]\.0\)/i, `${f}: ${l}`)
    }
  }
  const text = readFileSync(new URL('../docs/cloud-routines.md', import.meta.url), 'utf8')
  assert.match(text.split('\n').find((l) => l.startsWith('| 2 to 4 |')), /Release 2 \(0\.13\.0\)/)
  const needs = readFileSync(new URL('../README.md', import.meta.url), 'utf8').split('\n').find((l) => l.startsWith('- A review bot on the repo'))
  assert.match(needs, /whose changed files cannot be read, or whose changed-file list holds 3000 files or more, does not clear the gate this way/)
  const targets = [
    ['../docs/routine.md', (l) => l.startsWith('Cloud routines replace the local routine'), /until release 2 \(0\.12\.0\) deletes the local runner code\./],
    ['../skills/pr-pipeline/SKILL.md', (l) => l.startsWith('- `routine/`:'), /release 2 \(0\.12\.0\) deletes it\./],
    ['../docs/cloud-routines.md', (l) => /deletes the local runner code/.test(l), /Release 2 \(0\.12\.0\) deletes the local runner code\./],
  ]
  for (const [f, pick, want] of targets) {
    const found = readFileSync(new URL(f, import.meta.url), 'utf8').split('\n').filter(pick)
    assert.equal(found.length, 1, `${f}: one runner line`)
    assert.match(found[0], want, f)
  }
})

test('skill says BOT_LOGINS is a list of exact logins, a bot check is found by its App, and the bots example is exact', () => {
  assert.doesNotMatch(skill, /`BOT_LOGINS` regex/)
  assert.doesNotMatch(skill, /found by name/)
  assert.match(skill, /`BOT_LOGINS`, a comma-separated list of exact logins, default `coderabbitai\[bot\],gitar-bot\[bot\]`/)
  assert.match(skill, /The bot's check is found by its App/)
  assert.match(skill, /Another review bot needs its (exact )?login in `BOT_LOGINS`/)
  const example = skill.split('\n').find((l) => l.trim().startsWith('"bots":'))
  assert.ok(example.includes('coderabbitai[bot]') && example.includes('gitar-bot[bot]'), example)
  assert.equal(example.includes('login contains'), false)
  assert.match(skill, /approved earlier/)
})
