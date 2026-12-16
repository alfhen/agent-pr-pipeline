// Runs release.sh and bot-status.sh against test/fake-gh on fixtures built in each test.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, renameSync, rmSync, existsSync, cpSync, copyFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const P = 'repos__o__r'
const HEAD = 'a'.repeat(40)
const TAG = 'b'.repeat(40)
const C1 = 'c'.repeat(40)
const C2 = 'd'.repeat(40)
const H1 = 'e'.repeat(40)
const H2 = 'f'.repeat(40)
const WORKFLOW = 'on:\n  release:\n    types: [published]\njobs:\n  release:\n    runs-on: ubuntu-latest\n'
const cleared = (mode, sha) => `<!-- pipeline:merge-cleared ${mode} ${sha} -->`

const put = (fx, name, v) => writeFileSync(join(fx, name), typeof v === 'string' ? v : JSON.stringify(v))
const pr = (number, merge, head) => [{ number, merged_at: '2026-01-01T00:00:00Z', merge_commit_sha: merge, head: { sha: head } }]

const setup = (over = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'release-test-'))
  const bin = join(dir, 'bin'); const fx = join(dir, 'fx')
  mkdirSync(bin); mkdirSync(fx)
  copyFileSync(join(root, 'test/fake-gh'), join(bin, 'gh')); chmodSync(join(bin, 'gh'), 0o755)
  const o = {
    settings: { gates: [], autoRelease: true }, workflow: WORKFLOW, conclusion: 'success', tags: [{ name: 'v0.2.0', commit: { sha: TAG } }],
    commits: [C1], manifest: { version: '0.3.0' }, prs: { [C1]: pr(5, C1, H1) }, comments: { 5: [{ user: { login: 'bot' }, body: cleared('auto', H1) }] }, ...over,
  }
  put(fx, `${P}.json`, { default_branch: 'main' })
  put(fx, 'user.json', { login: 'bot' })
  put(fx, `${P}__commits__main.json`, { sha: HEAD })
  put(fx, `${P}__contents__.github__pipeline.json.json`, o.settings)
  put(fx, `${P}__contents__.github__workflows.json`, [{ name: 'release.yml', path: '.github/workflows/release.yml' }])
  put(fx, `${P}__contents__.github__workflows__release.yml.json`, o.workflow)
  put(fx, `${P}__commits__${HEAD}__check-runs.json`, { check_runs: [{ name: 'ci', status: 'completed', conclusion: o.conclusion }] })
  put(fx, `${P}__commits__${HEAD}__status.json`, { state: 'success', statuses: [] })
  put(fx, `${P}__tags.json`, o.tags)
  put(fx, `${P}__compare__${TAG}...${HEAD}.json`, { total_commits: o.commits.length, commits: o.commits.map((sha) => ({ sha })) })
  for (const [sha, list] of Object.entries(o.prs)) put(fx, `${P}__commits__${sha}__pulls.json`, list)
  for (const sha of o.commits) if (!o.prs[sha]) put(fx, `${P}__commits__${sha}__pulls.json`, [])
  for (const [n, list] of Object.entries(o.comments)) put(fx, `${P}__issues__${n}__comments.json`, list)
  if (o.manifest) put(fx, `${P}__contents__.claude-plugin__plugin.json.json`, o.manifest)
  return { dir, bin, fx, log: join(dir, 'log'), settings: o.settings }
}

const run = (s, script, args, extra = {}) => {
  const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: s.fx, FAKE_GH_LOG: s.log, PIPELINE_TEST_FAST: '1', ...extra }
  const r = spawnSync('bash', [join(root, 'scripts', script), ...args], { env, encoding: 'utf8' })
  const log = existsSync(s.log) ? readFileSync(s.log, 'utf8').split('\n').filter(Boolean) : []
  return { code: r.status, out: r.stdout + r.stderr, log }
}
const release = (s, ...flags) => run(s, 'release.sh', [...flags, 'o/r', '0.3.0'])
const releaseWith = (s, extra, ...flags) => run(s, 'release.sh', [...flags, 'o/r', '0.3.0'], extra)
const writes = (r) => r.log.filter((l) => /^(POST|PUT|PATCH|DELETE) /.test(l))

const refused = (r, text) => {
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, text)
  assert.match(r.out, /NOT released/)
  assert.deepEqual(writes(r), [])
}

test('release: every check passes, the release pins the checked sha', () => {
  const r = release(setup())
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(writes(r).map((l) => l.replace(/\\n/g, ' ')), [`POST /repos/o/r/releases tag_name=v0.3.0 target_commitish=${HEAD} name=v0.3.0 generate_release_notes=true`])
  assert.match(r.out, /ok: all 1 commits since v0\.2\.0/)
})

test('release: the settings and the workflows are read with a full branch ref', () => {
  const r = release(setup(), '--dry-run')
  assert.equal(r.code, 0, r.out)
  for (const p of ['.github/pipeline.json', '.github/workflows', '.github/workflows/release.yml']) {
    assert.ok(r.log.includes(`GET /repos/o/r/contents/${p}?ref=refs/heads/main`), `${p}\n${r.log.join('\n')}`)
  }
  assert.equal(r.log.some((l) => /\?ref=main$/.test(l)), false)
})

test('release: --dry-run prints each check and the release, and calls no write endpoint', () => {
  const r = release(setup(), '--dry-run')
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(writes(r), [])
  assert.match(r.out, /ok: autoRelease is true/)
  assert.match(r.out, /ok: \.github\/workflows\/release\.yml runs on a release/)
  assert.match(r.out, new RegExp(`release: v0\\.3\\.0 on o/r, target ${HEAD}`))
  assert.match(r.out, /dry run: no release made/)
})

test('release: autoRelease false refuses', () => {
  const s = setup({ settings: { gates: [], autoRelease: false } })
  assert.equal(s.settings.autoRelease, false)
  refused(release(s), /MISSING: autoRelease is not true/)
})

test('release: a repo without a settings file refuses', () => {
  const s = setup()
  put(s.fx, `${P}__contents__.github__pipeline.json.GET.error`, 'fake-gh: no fixture (HTTP 404)')
  refused(release(s), /MISSING: autoRelease is not true/)
})

test('release: a workflow without a release or tag trigger refuses, even with a job named release', () => {
  const workflow = 'on:\n  pull_request:\njobs:\n  release:\n    runs-on: ubuntu-latest\n'
  assert.match(workflow, /^  release:/m)
  refused(release(setup({ workflow })), /MISSING: no workflow has a release or tag trigger/)
})

test('release: a tag trigger counts', () => {
  const r = release(setup({ workflow: 'on:\n  push:\n    tags:\n      - "v*"\n' }), '--dry-run')
  assert.equal(r.code, 0, r.out)
})

test('release: an inline list and a bare name count as release triggers', () => {
  for (const on of ['on: [release]', 'on: [push, release]', 'on: release', 'on: { release: { types: [published] } }']) {
    const r = release(setup({ workflow: `${on}\njobs:\n  x:\n    runs-on: ubuntu-latest\n` }), '--dry-run')
    assert.equal(r.code, 0, `${on}\n${r.out}`)
  }
})

test('release: a workflow_dispatch input named release or tags, or a similar word, is not a trigger', () => {
  const dispatch = name => `on:\n  workflow_dispatch:\n    inputs:\n      ${name}:\n        description: x\njobs:\n  x:\n    runs-on: ubuntu-latest\n`
  for (const workflow of [dispatch('release'), dispatch('tags'), 'on: [push, prerelease]\n', 'on:\n  push:\n    branches: [main]\n  pull_request:\n    tags: [x]\n']) {
    refused(release(setup({ workflow })), /MISSING: no workflow has a release or tag trigger/)
  }
})

const withOn = (on) => `${on}\njobs:\n  x:\n    runs-on: ubuntu-latest\n`
const NO_TRIGGER = /MISSING: no workflow has a release or tag trigger/

test('release: a release word in a comment on the on: line is not a trigger', () => {
  for (const on of ['on: workflow_dispatch # add release later', 'on: workflow_dispatch # release', 'on: [push] # release', 'on: [push]\t# release', "on: [push] # don't release", 'on: [push] # say "release"']) {
    refused(release(setup({ workflow: withOn(on) })), NO_TRIGGER)
  }
})

test('release: a release key nested in a flow mapping is not a trigger', () => {
  for (const on of ['on: { workflow_dispatch: { inputs: { release: { description: x } } } }', 'on: { workflow_dispatch: { inputs: { release: {} } } }', 'on: { workflow_dispatch: { release: {} } }']) {
    refused(release(setup({ workflow: withOn(on) })), NO_TRIGGER)
  }
})

test('release: a first-level release key in a flow mapping or after a comment still counts', () => {
  for (const on of [
    'on: { release: {} }',
    'on: { workflow_dispatch: {}, release: {} }',
    'on: { workflow_dispatch: { inputs: { why: { description: "#reason" } } }, release: {} }',
    "on: { workflow_dispatch: { inputs: { why: { description: 'see #12' } } }, release: {} }",
    'on: { workflow_dispatch: { inputs: { why: { description: "a \\" b" } } }, release: {} }',
    'on: { workflow_dispatch: { inputs: { why: { description: "a \\" #1" } } }, release: {} }',
    "on: { workflow_dispatch: { inputs: { why: { description: don't } } }, release: {} }",
    'on: { workflow_dispatch: { inputs: { why: { description: say "hi now } } }, release: {} }',
    'on: { "release": {} }',
    'on: release # nightly',
    'on: [push, release] # release',
  ]) {
    const r = release(setup({ workflow: withOn(on) }), '--dry-run')
    assert.equal(r.code, 0, `${on}\n${r.out}`)
    assert.match(r.out, /runs on a release or a tag/)
  }
})

test('release: a quoted first-level release key in block form counts', () => {
  for (const key of ['"release"', "'release'"]) {
    const r = release(setup({ workflow: withOn(`on:\n  ${key}:\n    types: [published]`) }), '--dry-run')
    assert.equal(r.code, 0, `${key}\n${r.out}`)
    assert.match(r.out, /runs on a release or a tag/)
  }
  refused(release(setup({ workflow: withOn('on:\n  "releases":\n    types: [published]') })), NO_TRIGGER)
})

test('release: a flow key that only starts with release is not a trigger', () => {
  refused(release(setup({ workflow: withOn('on: { releases: {} }') })), NO_TRIGGER)
})

test('release: a red default branch refuses', () => {
  const s = setup({ conclusion: 'failure' })
  assert.match(readFileSync(join(s.fx, `${P}__commits__${HEAD}__check-runs.json`), 'utf8'), /"failure"/)
  refused(release(s), /MISSING: main is not green at aaaaaaa: ci/)
})

test('release: a ci-state.jq that fails never reports a green default branch', () => {
  const s = setup({ conclusion: 'failure' })
  const copy = mkdtempSync(join(tmpdir(), 'rel-copy-'))
  cpSync(join(root, 'scripts'), copy, { recursive: true })
  writeFileSync(join(copy, 'ci-state.jq'), 'error("x")')
  const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: s.fx, FAKE_GH_LOG: s.log, PIPELINE_TEST_FAST: '1' }
  const r = spawnSync('bash', [join(copy, 'release.sh'), '--dry-run', 'o/r', '0.3.0'], { env, encoding: 'utf8' })
  const out = r.stdout + r.stderr
  assert.doesNotMatch(out, /ok: main is green/)
  assert.match(out, /cannot judge the check runs|not green/)
})

test('release: a manifest version that differs from the release version refuses', () => {
  const s = setup({ manifest: { version: '0.2.9' } })
  refused(release(s), /MISSING: \.claude-plugin\/plugin\.json has version '0\.2\.9', not 0\.3\.0/)
})

test('release: a repo with no manifest refuses', () => {
  const s = setup({ manifest: null })
  refused(release(s), /MISSING: no manifest with a version at aaaaaaa/)
})

test('release: the manifest check covers package.json too', () => {
  const s = setup()
  put(s.fx, `${P}__contents__package.json.json`, { version: '0.1.0' })
  refused(release(s), /MISSING: package\.json has version '0\.1\.0'/)
})

test('release: a commit with no merge-cleared comment refuses', () => {
  const s = setup({ commits: [C1, C2], prs: { [C1]: pr(5, C1, H1), [C2]: pr(6, C2, H2) }, comments: { 5: [{ user: { login: 'bot' }, body: cleared('auto', H1) }], 6: [] } })
  refused(release(s), /MISSING: since v0\.2\.0: #6 has no merge-cleared comment by bot/)
})

test('release: a merge-cleared comment by another account does not count', () => {
  const s = setup({ comments: { 5: [{ user: { login: 'mallory' }, body: cleared('auto', H1) }] } })
  assert.match(readFileSync(join(s.fx, `${P}__issues__5__comments.json`), 'utf8'), /mallory/)
  refused(release(s), /#5 has no merge-cleared comment by bot/)
})

test('release: a merge-cleared comment for an older head refuses', () => {
  const s = setup({ comments: { 5: [{ user: { login: 'bot' }, body: cleared('person', H2) }] } })
  refused(release(s), /#5: the merge-cleared comment is for fffffff, the merged head is eeeeeee/)
})

test('release: a person record clears like an auto record', () => {
  const r = release(setup({ comments: { 5: [{ user: { login: 'bot' }, body: cleared('person', H1) }] } }), '--dry-run')
  assert.equal(r.code, 0, r.out)
})

test('release: two trusted merge-cleared comments refuse', () => {
  const both = { user: { login: 'bot' }, body: cleared('auto', H1) }
  refused(release(setup({ comments: { 5: [both, both] } })), /#5 has two merge-cleared comments/)
})

test('release: a commit with no merged PR (a hand merge) refuses', () => {
  const s = setup({ commits: [C1, C2], prs: { [C1]: pr(5, C1, H1) } })
  assert.equal(readFileSync(join(s.fx, `${P}__commits__${C2}__pulls.json`), 'utf8'), '[]')
  refused(release(s), /MISSING: since v0\.2\.0: ddddddd has no merged PR/)
})

test('release: with no tag it always refuses, even when every commit has a merge-cleared record', () => {
  const s = setup({ tags: [] })
  assert.equal(readFileSync(join(s.fx, `${P}__tags.json`), 'utf8'), '[]')
  assert.match(readFileSync(join(s.fx, `${P}__issues__5__comments.json`), 'utf8'), /merge-cleared auto/)
  refused(release(s), /MISSING: no tag yet: the first release needs the maintainer/)
  refused(release(setup({ tags: [] }), '--dry-run'), /no tag yet: the first release needs the maintainer/)
})

test('release: a tag for the version that exists already refuses', () => {
  refused(release(setup({ tags: [{ name: 'v0.3.0', commit: { sha: TAG } }, { name: 'v0.2.0', commit: { sha: TAG } }] })), /the tag for 0\.3\.0 exists already/)
})

test('release: a bad version is a usage error and calls nothing', () => {
  const s = setup()
  const r = run(s, 'release.sh', ['o/r', 'latest'])
  assert.equal(r.code, 2)
  assert.deepEqual(r.log, [])
})

const BOT = 'gitar-bot[bot]'
const GITAR = { slug: 'gitar-bot' }
const statusSetup = (reviews, comments, checks = [{ name: 'Gitar', status: 'completed', conclusion: 'success', app: GITAR }]) => {
  const s = setup()
  put(s.fx, 'user.json', { login: 'alfhen' })
  put(s.fx, `${P}__commits__${HEAD}__check-suites.json`, { total_count: 0, check_suites: [] })
  put(s.fx, `${P}__pulls__7.json`, { head: { sha: HEAD } })
  put(s.fx, `${P}__pulls__7__reviews.json`, reviews)
  put(s.fx, `${P}__pulls__7__comments.json`, comments)
  put(s.fx, `${P}__issues__7__comments.json`, [])
  put(s.fx, `${P}__commits__${HEAD}__check-runs.json`, { check_runs: checks })
  return s
}
const rv = (state, commit, at, body = 'x') => ({ id: Number(at), user: { login: BOT }, state, body, commit_id: commit, submitted_at: `2026-01-0${at}T00:00:00Z` })
const status = (s) => JSON.parse(run(s, 'bot-status.sh', ['o/r', '7']).out)
// The finding lists of the status line when no finding is open and none was answered.
const NO_FINDINGS = { threadRanks: {}, reviewIds: [], reviewItems: [], answered: [] }

test('bot-status: approvedBy is the land gate rule, so an approval of an older commit counts', () => {
  const r = status(statusSetup([rv('APPROVED', 'old'.padEnd(40, '0'), '1')], []))
  assert.deepEqual(r, { head: HEAD, approvedBy: [`${BOT} (approved earlier)`], seenHead: [BOT], finishedOnHead: [BOT], pending: [], openThreads: 0, reviewBodies: 0, ...NO_FINDINGS })
})

test('bot-status: an approval of an older commit with the bot check still running has not seen the head', () => {
  const r = status(statusSetup([rv('APPROVED', 'old'.padEnd(40, '0'), '1')], [], [{ name: 'Gitar', status: 'in_progress', conclusion: null, app: GITAR }]))
  assert.deepEqual(r, { head: HEAD, approvedBy: [], seenHead: [], finishedOnHead: [], pending: ['Gitar'], openThreads: 0, reviewBodies: 0, ...NO_FINDINGS })
})

test('bot-status: an approval on the head has seen it', () => {
  const r = status(statusSetup([rv('APPROVED', HEAD, '1')], [], []))
  assert.deepEqual(r.seenHead, [BOT])
})

test('bot-status: a reply-only review after an approval does not take the approval away', () => {
  const s = statusSetup([rv('APPROVED', HEAD, '1'), rv('COMMENTED', HEAD, '2', '')], [{ id: 9, pull_request_review_id: 2, in_reply_to_id: 4, user: { login: 'alfhen' } }])
  assert.deepEqual(status(s).approvedBy, [BOT])
})

test('bot-status: an unanswered bot thread is counted and nothing clears', () => {
  const thread = (id) => ({ id, pull_request_review_id: 1, in_reply_to_id: null, user: { login: BOT } })
  const s = statusSetup([rv('COMMENTED', 'old'.padEnd(40, '0'), '1')], [thread(4), thread(5), { id: 9, in_reply_to_id: 4, user: { login: 'alfhen' } }])
  assert.deepEqual(status(s), { head: HEAD, approvedBy: [], seenHead: [], finishedOnHead: [BOT], pending: [], openThreads: 1, reviewBodies: 0, ...NO_FINDINGS, threadRanks: { 5: '' }, answered: [{ source: 'thread', id: 4, rank: '' }] })
})

const KEYS = ['head', 'approvedBy', 'seenHead', 'finishedOnHead', 'pending', 'openThreads', 'reviewBodies', 'threadRanks', 'reviewIds', 'reviewItems', 'answered']
const SUITES = `${P}__commits__${HEAD}__check-suites`
const thread4 = { id: 4, pull_request_review_id: 1, in_reply_to_id: null, user: { login: BOT } }
const OLD = 'old'.padEnd(40, '0')

test('bot-status: a check run with no App counts for nothing, with the App it counts', () => {
  const bare = { name: 'Gitar', status: 'completed', conclusion: 'success' }
  assert.deepEqual(status(statusSetup([rv('APPROVED', OLD, '1')], [], [bare])), { head: HEAD, approvedBy: [], seenHead: [], finishedOnHead: [], pending: [], openThreads: 0, reviewBodies: 0, ...NO_FINDINGS })
  assert.deepEqual(status(statusSetup([rv('APPROVED', OLD, '1')], [], [{ ...bare, app: GITAR }])).approvedBy, [`${BOT} (approved earlier)`])
  const running = { name: 'CodeRabbit', status: 'in_progress', conclusion: null }
  assert.deepEqual(status(statusSetup([], [], [running])).pending, [])
  assert.deepEqual(status(statusSetup([], [], [{ ...running, app: { slug: 'coderabbitai' } }])).pending, ['CodeRabbit'])
  assert.deepEqual(status(statusSetup([], [], [{ name: 'ci-gitar', status: 'in_progress', conclusion: null, app: { slug: 'github-actions' } }])).pending, [])
})

test('bot-status: the thread of a bot is answered only by the bot or the user', () => {
  const reply = (login) => ({ id: 9, in_reply_to_id: 4, user: { login } })
  for (const [login, open] of [['alfhen', 0], [BOT, 0], ['stranger', 1], ['coderabbitai[bot]', 1]]) {
    assert.equal(status(statusSetup([], [thread4, reply(login)])).openThreads, open, login)
  }
})

test('bot-status: BOT_LOGINS is a list of exact logins', () => {
  const comment = (login) => [{ id: 4, in_reply_to_id: null, user: { login } }]
  assert.equal(status(statusSetup([], comment('dependabot[bot]'))).openThreads, 0)
  assert.equal(status(statusSetup([], comment('gitar-fan'))).openThreads, 0)
  assert.equal(status(statusSetup([], comment(BOT))).openThreads, 1)
  const withBots = (bots, login) => { const e = process.env.BOT_LOGINS; process.env.BOT_LOGINS = bots; try { return status(statusSetup([], comment(login))).openThreads } finally { if (e === undefined) delete process.env.BOT_LOGINS; else process.env.BOT_LOGINS = e } }
  assert.equal(withBots('my-reviewer[bot]', 'my-reviewer[bot]'), 1)
  assert.equal(withBots('my-reviewer[bot]', BOT), 0)
})

test('bot-status: a BOT_LOGINS item that is not a login stops the script with the format', () => {
  for (const bots of ['coderabbit|gitar|\\[bot\\]', 'gitar.*', 'gitar-bot[bot],bad login']) {
    process.env.BOT_LOGINS = bots
    try {
      const r = run(statusSetup([], []), 'bot-status.sh', ['o/r', '7'])
      assert.notEqual(r.code, 0, bots)
      assert.match(r.out, /BOT_LOGINS must be a comma-separated list of logins.*\[bot\]/)
      assert.doesNotMatch(r.out, /^\{/m)
    } finally { delete process.env.BOT_LOGINS }
  }
})

test('bot-status: the check suites are read on all pages as one call, and the line keeps its keys', () => {
  const s = statusSetup([], [])
  rmSync(join(s.fx, `${SUITES}.json`))
  put(s.fx, `${SUITES}.1.json`, { total_count: 1, check_suites: [{ id: 1 }] })
  put(s.fx, `${SUITES}.2.json`, { total_count: 1, check_suites: [{ id: 2 }] })
  const r = run(s, 'bot-status.sh', ['o/r', '7'])
  assert.equal(r.code, 0, r.out)
  assert.deepEqual(Object.keys(JSON.parse(r.out)), KEYS)
  assert.equal(r.log.filter((l) => l.startsWith(`GET /repos/o/r/commits/${HEAD}/check-suites`)).length, 1)
  assert.doesNotMatch(readFileSync(join(root, 'scripts/bot-status.sh'), 'utf8'), /<\(gh api/)
})

test('bot-status: a failed check suites read exits 1', () => {
  const s = statusSetup([], [])
  put(s.fx, `${SUITES}.GET.error`, 'fake-gh: server error (HTTP 500)')
  const r = run(s, 'bot-status.sh', ['o/r', '7'])
  assert.equal(r.code, 1)
  assert.match(r.out, /bot-status: cannot read the check suites/)
  assert.doesNotMatch(r.out, /^\{/m)
})

test('bot-status: a failed GitHub read exits 1', () => {
  const s = statusSetup([], [])
  put(s.fx, `${P}__pulls__7__reviews.GET.error`, 'fake-gh: server error (HTTP 500)')
  const r = run(s, 'bot-status.sh', ['o/r', '7'])
  assert.equal(r.code, 1)
  assert.match(r.out, /bot-status: cannot read the reviews/)
})

const big = (n, conclusion) => Array.from({ length: n }, (_, i) => ({ name: `job${i}`, status: 'completed', conclusion: i === 0 ? conclusion : 'success', output: { text: 'x'.repeat(20000) } }))

test('release: a red branch with check runs over 128 KiB still refuses', () => {
  const s = setup()
  put(s.fx, `${P}__commits__${HEAD}__check-runs.json`, { check_runs: big(60, 'failure') })
  refused(release(s, '--dry-run'), /MISSING: main is not green at aaaaaaa: job0/)
})

test('bot-status: reviews and comments over 128 KiB still work', () => {
  const thread = (id) => ({ id, pull_request_review_id: 1, in_reply_to_id: null, user: { login: BOT }, body: 'x'.repeat(40000) })
  const s = statusSetup([rv('COMMENTED', 'old'.padEnd(40, '0'), '1')], Array.from({ length: 30 }, (_, i) => thread(i + 1)))
  assert.deepEqual(status(s), { head: HEAD, approvedBy: [], seenHead: [], finishedOnHead: [BOT], pending: [], openThreads: 30, reviewBodies: 0, ...NO_FINDINGS, threadRanks: Object.fromEntries(Array.from({ length: 30 }, (_, i) => [i + 1, 'x'.repeat(20)])) })
})

// The plugin's own repo: the fixtures of setup() moved to its name, plus a files.txt and a tree.
const PP = 'repos__alfhen__agent-pr-pipeline'
const S1 = '1'.repeat(40); const S2 = '2'.repeat(40); const S3 = '3'.repeat(40); const S4 = '4'.repeat(40)
const shippedTree = [['.claude-plugin/plugin.json', S1], ['agents/tester.md', S2], ['scripts/x.sh', S3]]
const pluginSetup = ({ files = shippedTree, tree = shippedTree, releases = 'v0.3.0\nv0.2.0\n' } = {}) => {
  const s = setup()
  for (const f of readdirSync(s.fx)) if (f.startsWith(`${P}`)) renameSync(join(s.fx, f), join(s.fx, f.replace(P, PP)))
  if (files) put(s.fx, `${PP}__contents__.claude-plugin__files.txt.json`, files.map(([p, sha]) => `${sha} ${p}`).join('\n') + '\n')
  if (releases !== null) put(s.fx, `${PP}__contents__.claude-plugin__releases.txt.json`, releases)
  put(s.fx, `${PP}__git__trees__${HEAD}.json`, {
    truncated: false,
    tree: [...tree, ['README.md', S4], ['.claude-plugin/files.txt', S4], ['docs/plan.md', S4]].map(([path, sha]) => ({ type: 'blob', path, sha })),
  })
  return s
}
const releasePlugin = (s, ...flags) => run(s, 'release.sh', [...flags, 'alfhen/agent-pr-pipeline', '0.3.0'])

test('release: the plugin repo with a manifest that matches its tree releases', () => {
  const r = releasePlugin(pluginSetup())
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /ok: files\.txt matches the tree/)
  assert.equal(writes(r).length, 1)
  assert.match(writes(r)[0], /^POST \/repos\/alfhen\/agent-pr-pipeline\/releases /)
})

test('release: the plugin repo with a changed, added or missing shipped file stops and makes no release', () => {
  const cases = [
    [[['.claude-plugin/plugin.json', S1], ['agents/tester.md', S4], ['scripts/x.sh', S3]], /MANIFEST changed agents\/tester\.md/],
    [[...shippedTree, ['scripts/new.sh', S4]], /MANIFEST added scripts\/new\.sh/],
    [shippedTree.slice(0, 2), /MANIFEST missing scripts\/x\.sh/],
  ]
  for (const [tree, text] of cases) {
    const s = pluginSetup({ tree })
    const r = releasePlugin(s)
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /files\.txt does not match the tree/)
    assert.match(r.out, text)
    assert.deepEqual(writes(r), [])
  }
  const s = pluginSetup({ files: [...shippedTree, ['scripts/gone.sh', S4]] })
  const r = releasePlugin(s)
  assert.match(r.out, /MANIFEST missing scripts\/gone\.sh/)
  assert.deepEqual(writes(r), [])
})

test('release: a plugin manifest with no usable repository stops and makes no release', () => {
  const s = pluginSetup()
  const copy = mkdtempSync(join(tmpdir(), 'release-copy-'))
  cpSync(join(root, 'scripts'), join(copy, 'scripts'), { recursive: true })
  mkdirSync(join(copy, '.claude-plugin'))
  writeFileSync(join(copy, '.claude-plugin/plugin.json'), '{}')
  const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: s.fx, FAKE_GH_LOG: s.log }
  const r = spawnSync('bash', [join(copy, 'scripts/release.sh'), 'alfhen/agent-pr-pipeline', '0.3.0'], { env, encoding: 'utf8' })
  assert.equal(r.status, 1, r.stdout + r.stderr)
  assert.match(r.stdout, /cannot read the plugin repo/)
  const log = existsSync(s.log) ? readFileSync(s.log, 'utf8') : ''
  assert.doesNotMatch(log, /^POST /m)
})

test('release: the plugin repo without a files.txt stops and makes no release', () => {
  const s = pluginSetup({ files: null })
  const r = releasePlugin(s)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /cannot go on: \.claude-plugin\/files\.txt is missing/)
  assert.deepEqual(writes(r), [])
})

test('release: another repo with no files.txt releases as before and never reads one', () => {
  const s = setup()
  assert.equal(existsSync(join(s.fx, `${P}__contents__.claude-plugin__files.txt.json`)), false)
  const r = release(s)
  assert.equal(r.code, 0, r.out)
  assert.equal(r.log.filter((l) => /files\.txt|git\/trees/.test(l)).length, 0)
  assert.equal(writes(r).length, 1)
})

test('release: a cut tree in the plugin repo stops', () => {
  const s = pluginSetup()
  put(s.fx, `${PP}__git__trees__${HEAD}.json`, { truncated: true, tree: [] })
  const r = releasePlugin(s)
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /is cut/)
  assert.deepEqual(writes(r), [])
})

test('release: the plugin repo with releases.txt starting with the version releases', () => {
  const r = releasePlugin(pluginSetup())
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, /ok: releases\.txt lists v0\.3\.0 first/)
  assert.equal(writes(r).length, 1)
})

test('release: the plugin repo with another first line, a missing list or an empty list stops and makes no release', () => {
  for (const releases of ['v0.2.0\nv0.3.0\n', 'v0.3.1\n', null, '']) {
    const r = releasePlugin(pluginSetup({ releases }))
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /MISSING: \.claude-plugin\/releases\.txt does not start with v0\.3\.0/)
    assert.deepEqual(writes(r), [])
  }
})

test('release: another repo never reads releases.txt', () => {
  const r = release(setup())
  assert.equal(r.code, 0, r.out)
  assert.equal(r.log.filter((l) => /releases\.txt/.test(l)).length, 0)
})

const HINT = { FAKE_GH_HINT: '/' }

test('release: a hint on the stderr of every gh call does not change the dry run', () => {
  const a = releaseWith(setup(), {}, '--dry-run')
  const b = releaseWith(setup(), HINT, '--dry-run')
  assert.equal(a.code, 0, a.out)
  assert.equal(b.code, 0, b.out)
  assert.equal(b.out, a.out)
  assert.doesNotMatch(b.out, /cannot go on/)
})

test('release: a hint with a 404 on the settings read still refuses with autoRelease not true', () => {
  const s = setup()
  put(s.fx, `${P}__contents__.github__pipeline.json.GET.error`, 'fake-gh: no fixture (HTTP 404)')
  refused(releaseWith(s, HINT), /MISSING: autoRelease is not true/)
})

test('release: a failing read prints the stderr text and the stdout text of gh in the brackets', () => {
  const s = setup()
  const bin = join(s.dir, 'bad'); mkdirSync(bin)
  writeFileSync(join(bin, 'gh'), '#!/bin/bash\necho \'{"message":"Bad credentials"}\'\necho "gh: Bad credentials (HTTP 401)" >&2\nexit 1\n')
  chmodSync(join(bin, 'gh'), 0o755)
  const r = run({ ...s, bin }, 'release.sh', ['--dry-run', 'o/r', '0.3.0'])
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /^release\.sh: cannot go on: cannot read the default branch \(.*"Bad credentials".*\)/m)
  assert.match(r.out, /\(.*\(HTTP 401\)\)/)
})

test('release: a failing read of the settings or the workflows prints both texts of gh in the brackets', () => {
  for (const [part, text] of [['pipeline.json', /cannot read \.github\/pipeline\.json \(.*"Server Error".*\)/], ['.github/workflows', /cannot list the workflows \(.*"Server Error".*\)/]]) {
    const s = setup()
    const bin = join(s.dir, 'bad'); mkdirSync(bin)
    writeFileSync(join(bin, 'gh'), `#!/bin/bash\ncase "$*" in *"${part}"*) echo '{"message":"Server Error"}'; echo "gh: Server Error (HTTP 500)" >&2; exit 1;; esac\nexec bash "${join(root, 'test/fake-gh')}" "$@"\n`)
    chmodSync(join(bin, 'gh'), 0o755)
    const r = run({ ...s, bin }, 'release.sh', ['--dry-run', 'o/r', '0.3.0'])
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /^release\.sh: cannot go on: /m)
    assert.match(r.out, text)
    assert.match(r.out, /\(HTTP 500\)\)/)
  }
})

const loggedMktemp = (dir) => {
  const wrap = join(dir, 'wrap'); mkdirSync(wrap)
  const log = join(dir, 'mktemp.log')
  writeFileSync(join(wrap, 'mktemp'), '#!/bin/bash\np=$(PATH="$REAL_PATH" mktemp "$@") || exit $?\necho "$p" >> "$MKTEMP_LOG"\necho "$p"\n')
  chmodSync(join(wrap, 'mktemp'), 0o755)
  return { log, env: { PATH: `${wrap}:${process.env.PATH}`, REAL_PATH: process.env.PATH, MKTEMP_LOG: log } }
}
const assertTempRemoved = (log) => {
  const made = existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  assert.ok(made.length > 0, 'the script made no temp file')
  for (const p of made) assert.equal(existsSync(p), false, p)
}

test('release: the temp file for stderr is removed after a normal and a refused run', () => {
  for (const settings of [{ autoRelease: true }, null]) {
    const s = setup(); const m = loggedMktemp(s.dir)
    if (!settings) put(s.fx, `${P}__commits__main.GET.error`, 'fake-gh: server error (HTTP 500)')
    run(s, 'release.sh', ['--dry-run', 'o/r', '0.3.0'], m.env)
    assertTempRemoved(m.log)
  }
})

// M06: the CI result of the default branch head comes from scripts/ci-state.jq.
const CHECKS_FX = `${P}__commits__${HEAD}__check-runs.json`
const STATUS_FX = `${P}__commits__${HEAD}__status.json`
const dry = (s, scripts) => {
  const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: s.fx, FAKE_GH_LOG: s.log, PIPELINE_TEST_FAST: '1' }
  const r = spawnSync('bash', [join(scripts || join(root, 'scripts'), 'release.sh'), '--dry-run', 'o/r', '0.3.0'], { env, encoding: 'utf8' })
  return r.stdout + r.stderr
}

for (const [name, runs, status, want] of [
  ['a cancelled run', [{ name: 'ci', status: 'completed', conclusion: 'cancelled' }], [], /MISSING: main is not green at aaaaaaa: ci/],
  ['a failed commit status', [{ name: 'ci', status: 'completed', conclusion: 'success' }], [{ context: 'ext/ci', state: 'failure' }], /MISSING: main is not green at aaaaaaa: ext\/ci/],
  ['no check run and a green status', [], [{ context: 'ext/ci', state: 'success' }], /MISSING: main is not green at aaaaaaa: no check runs/],
  ['a run in progress', [{ name: 'ci', status: 'in_progress', conclusion: null }], [], /MISSING: main is not green at aaaaaaa: ci/],
]) {
  test(`release: ${name} on the default branch refuses`, () => {
    const s = setup()
    put(s.fx, CHECKS_FX, { check_runs: runs })
    put(s.fx, STATUS_FX, { state: 'x', statuses: status })
    assert.match(dry(s), want)
  })
}

test('release: the saved real check runs of PR 805 are green', () => {
  const s = setup()
  const runs = JSON.parse(readFileSync(join(root, 'test/fixtures/clean-review/pr805-f36bb8e.json'), 'utf8')).checks
  put(s.fx, CHECKS_FX, { check_runs: runs })
  assert.match(dry(s), /ok: main is green at aaaaaaa/)
})

test('release: a different rule in ci-state.jq changes what release.sh reports', () => {
  const copy = join(mkdtempSync(join(tmpdir(), 'release-stub-')), 'scripts')
  cpSync(join(root, 'scripts'), copy, { recursive: true })
  writeFileSync(join(copy, 'ci-state.jq'), '{state: "failure", failed: ["stub-check"], failedRuns: [{name: "stub-check", details_url: ""}], pending: [], noRuns: false}')
  const s = setup()
  assert.match(dry(s, copy), /MISSING: main is not green at aaaaaaa: stub-check/)
  assert.match(dry(setup()), /ok: main is green at aaaaaaa/)
})

const mergedBy = (login, type = 'User') => ({ number: 0, merged_at: '2026-01-01T00:00:00Z', merged_by: { login, type } })
const putPull = (s, n, v = mergedBy('bot')) => put(s.fx, `${P}__pulls__${n}.json`, { ...v, number: n })
const two = (over = {}) => setup({ commits: [C1, C2], prs: { [C1]: pr(5, C1, H1), [C2]: pr(6, C2, H2) }, comments: { 5: [{ user: { login: 'bot' }, body: cleared('auto', H1) }], 6: [] }, ...over })
const pullReads = (r, n) => r.log.filter((l) => new RegExp(`^GET /repos/o/r/pulls/${n}(\\?|$)`).test(l))
const HAND6 = /ok: #6 merged by hand, named by the maintainer/

test('release: --hand-merged accepts a PR with no record that the GET /user login merged as a User', () => {
  const s = two(); putPull(s, 5); putPull(s, 6)
  const r = release(s, '--hand-merged', '6')
  assert.equal(r.code, 0, r.out)
  assert.match(r.out, HAND6)
  assert.match(r.out, /ok: all 2 commits since v0\.2\.0 came from PRs with a merge-cleared record or named as merged by hand \(1 by hand\)/)
  assert.doesNotMatch(r.out, /record$/m)
  assert.equal(pullReads(r, 6).length, 1)
  assert.equal(writes(r).length, 1)
  assert.match(writes(r)[0], new RegExp(`^POST /repos/o/r/releases .*target_commitish=${HEAD}`))
  const s2 = setup(); putPull(s2, 5)
  assert.equal(release(s2, '--hand-merged', '5').code, 0)
})

test('release: with no option a PR with no record refuses and the line says the maintainer must name it', () => {
  const s = two(); putPull(s, 6)
  assert.deepEqual(JSON.parse(readFileSync(join(s.fx, `${P}__issues__6__comments.json`), 'utf8')), [])
  const r = release(s)
  refused(r, /MISSING: since v0\.2\.0: #6 has no merge-cleared comment by bot/)
  const lines = r.out.split('\n'); const lastMiss = lines.map((l) => l.startsWith('MISSING')).lastIndexOf(true)
  const after = lines.slice(lastMiss + 1).filter((l) => /#6\b/.test(l) && /maintainer/.test(l))
  assert.equal(after.length, 1, r.out)
  assert.doesNotMatch(r.out, /ok: #6 merged by hand/)
  assert.equal(r.log.some((l) => /^GET \/repos\/o\/r\/pulls\/\d+/.test(l)), false)
})

test('release: a named PR with a record for another head is refused', () => {
  const s = setup({ comments: { 5: [{ user: { login: 'bot' }, body: cleared('person', H2) }] } }); putPull(s, 5)
  assert.match(readFileSync(join(s.fx, `${P}__issues__5__comments.json`), 'utf8'), new RegExp(H2))
  const r = release(s, '--hand-merged', '5')
  refused(r, /#5: the merge-cleared comment is for fffffff, the merged head is eeeeeee/)
  assert.doesNotMatch(r.out, /ok: #5 merged by hand/)
  const s2 = setup({ comments: { 5: [] } }); putPull(s2, 5)
  const r2 = release(s2, '--hand-merged', '5')
  assert.equal(r2.code, 0, r2.out)
  assert.match(r2.out, /ok: #5 merged by hand, named by the maintainer/)
})

test('release: a named PR whose trusted merge-cleared comment cannot be read is refused', () => {
  const s = setup({ comments: { 5: [{ user: { login: 'bot' }, body: '<!-- pipeline:merge-cleared person not-a-sha -->' }] } }); putPull(s, 5)
  assert.match(readFileSync(join(s.fx, `${P}__issues__5__comments.json`), 'utf8'), /not-a-sha/)
  for (const args of [['--hand-merged', '5'], []]) {
    const r = release(s, ...args)
    refused(r, /MISSING: since v0\.2\.0: #5 has a merge-cleared comment by bot that the script cannot read/)
    assert.doesNotMatch(r.out, /ok: #5 merged by hand/)
    assert.equal(pullReads(r, 5).length, 0)
  }
})

test('release: a named PR that another login merged is refused', () => {
  const s = two(); putPull(s, 5); putPull(s, 6, mergedBy('mallory'))
  assert.match(readFileSync(join(s.fx, `${P}__pulls__6.json`), 'utf8'), /mallory/)
  assert.match(readFileSync(join(s.fx, 'user.json'), 'utf8'), /bot/)
  const r = release(s, '--hand-merged', '6')
  refused(r, /MISSING: since v0\.2\.0: #6 has no merge-cleared comment by bot/)
  assert.doesNotMatch(r.out, /ok: #6 merged by hand/)
})

test('release: a named PR that a Bot account with the same login merged is refused', () => {
  const s = two(); putPull(s, 5); putPull(s, 6, mergedBy('bot', 'Bot'))
  assert.match(readFileSync(join(s.fx, `${P}__pulls__6.json`), 'utf8'), /"type":"Bot"/)
  const r = release(s, '--hand-merged', '6')
  refused(r, /MISSING: since v0\.2\.0: #6 /)
  assert.doesNotMatch(r.out, /ok: #6 merged by hand/)
})

test('release: a bad --hand-merged list is a usage error before any call, and a PR outside the range is refused', () => {
  for (const list of ['', '12,x']) {
    const r = release(setup(), '--hand-merged', list)
    assert.equal(r.code, 2, r.out)
    assert.match(r.out, /^usage: release\.sh.*--hand-merged/m)
    assert.deepEqual(r.log, [])
  }
  const s = setup(); putPull(s, 4); putPull(s, 5)
  assert.deepEqual(JSON.parse(readFileSync(join(s.fx, `${P}__compare__${TAG}...${HEAD}.json`), 'utf8')).commits.map((c) => c.sha), [C1])
  assert.deepEqual(JSON.parse(readFileSync(join(s.fx, `${P}__commits__${C1}__pulls.json`), 'utf8')).map((p) => p.number), [5])
  const r = release(s, '--hand-merged', '4')
  refused(r, /MISSING: since v0\.2\.0: #4 is not a PR in the range, so --hand-merged does not apply/)
  assert.equal(release(s, '--hand-merged', '5').code, 0)
})

test('release: a failed read of a named PR stops with no release', () => {
  const s = two(); putPull(s, 5); putPull(s, 6)
  put(s.fx, `${P}__pulls__6.GET.error`, 'fake-gh: server error (HTTP 500)')
  assert.ok(existsSync(join(s.fx, `${P}__pulls__6.GET.error`)))
  const r = release(s, '--hand-merged', '6')
  assert.equal(r.code, 1, r.out)
  assert.match(r.out, /^release\.sh: cannot go on:/m)
  assert.doesNotMatch(r.out, HAND6)
  assert.deepEqual(writes(r), [])
})

test('release: the other checks still refuse when a number is given', () => {
  const cases = [
    [{ conclusion: 'failure' }, `${P}__commits__${HEAD}__check-runs.json`, '"failure"', /MISSING: main is not green at aaaaaaa: ci/],
    [{ settings: { gates: [], autoRelease: false } }, `${P}__contents__.github__pipeline.json.json`, '"autoRelease":false', /MISSING: autoRelease is not true/],
    [{ manifest: { version: '0.2.9' } }, `${P}__contents__.claude-plugin__plugin.json.json`, '0.2.9', /MISSING: \.claude-plugin\/plugin\.json has version '0\.2\.9', not 0\.3\.0/],
  ]
  for (const [over, file, needle, re] of cases) {
    const s = two(over); putPull(s, 5); putPull(s, 6)
    assert.ok(readFileSync(join(s.fx, file), 'utf8').includes(needle))
    const r = release(s, '--hand-merged', '6')
    refused(r, re)
    assert.match(r.out, /ok: #6 merged by hand/)
  }
})

test('release: a number for one PR does not clear another PR with no record, and a list clears both', () => {
  const s = two({ comments: { 5: [], 6: [] } }); putPull(s, 5); putPull(s, 6)
  for (const n of [5, 6]) assert.deepEqual(JSON.parse(readFileSync(join(s.fx, `${P}__issues__${n}__comments.json`), 'utf8')), [])
  const r = release(s, '--hand-merged', '6')
  refused(r, /MISSING: since v0\.2\.0: #5 has no merge-cleared comment by bot/)
  assert.match(r.out, /ok: #6 merged by hand/)
  assert.doesNotMatch(r.out, /ok: #5 merged by hand/)
  const r2 = release(s, '--hand-merged', '5,6')
  assert.equal(r2.code, 0, r2.out)
  assert.equal(writes(r2).filter((l) => /^POST \/repos\/o\/r\/releases /.test(l)).length, 1)
})

test('release: a named PR with two trusted records is refused', () => {
  const both = { user: { login: 'bot' }, body: cleared('auto', H1) }
  const s = setup({ comments: { 5: [both, both] } }); putPull(s, 5)
  const c = JSON.parse(readFileSync(join(s.fx, `${P}__issues__5__comments.json`), 'utf8'))
  assert.equal(c.filter((x) => x.body.includes('merge-cleared')).length, 2)
  const r = release(s, '--hand-merged', '5')
  refused(r, /#5 has two merge-cleared comments/)
  assert.doesNotMatch(r.out, /ok: #5 merged by hand/)
  const s2 = setup({ comments: { 5: [both] } }); putPull(s2, 5)
  assert.equal(release(s2, '--hand-merged', '5').code, 0)
})

test('release: a run with no option reads no single PR', () => {
  const r = release(setup())
  assert.equal(r.code, 0, r.out)
  assert.equal(r.log.some((l) => /^GET \/repos\/o\/r\/pulls\/\d+/.test(l)), false)
})
