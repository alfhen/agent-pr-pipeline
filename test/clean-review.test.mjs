// The fourth way to clear the gate: a clean CodeRabbit review that the session asked for. Runs scripts/merge-pr.sh and
// scripts/bot-status.sh against test/fake-gh with fixtures from test/fixtures/clean-review/ (real answers of PRs 793, 794, 800, 801, 804, 805 and 909, and one made fixture).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, chmodSync, cpSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const P = 'repos__o__r'
const BOT = 'coderabbitai[bot]'
const CLEAN = `approved=[${BOT} (clean review)]`
const fixture = (name) => JSON.parse(readFileSync(join(root, 'test/fixtures/clean-review', name), 'utf8'))
const pr794 = () => fixture('pr794-33b6f35.json')
const pr793 = () => fixture('pr793-334a3cb.json')
const made = () => fixture('made-pr794-900bd64.json')
const pr800 = () => fixture('pr800-3ecb04e.json')
const pr801 = () => fixture('pr801-da0b70d.json')
const pr804 = () => fixture('pr804-f57c99a.json')
const pr805 = () => fixture('pr805-f36bb8e.json')
const pr909 = () => fixture('pr909-81139d3.json')
const nit823 = () => fixture('made-pr823-c48a68f.json')
const mut = (base, f) => { const fx = base(); f(fx); return fx }
const botRun = (fx) => fx.checks.find((c) => c.app.slug === 'coderabbitai' && c.conclusion === 'success')
const ciRun = (fx) => fx.checks.find((c) => c.app.slug === 'github-actions')
const request = (fx) => fx.issueComments.filter((c) => c.body === '@coderabbitai full review').at(-1)
const botReview = (fx) => fx.reviews.find((r) => r.user.login === BOT)
const answer = (fx) => fx.issueComments.find((c) => c.body.startsWith('<!-- pipeline-bot-answer'))
const nitSection = (body) => body.slice(body.indexOf('<details>'), body.indexOf('\n---\n') + 1)
// The made fixture without its nitpick section: one answered inline Minor and the frame only, which clears.
const madeClean = () => mut(made, (fx) => { botReview(fx).body = botReview(fx).body.replace(nitSection(botReview(fx).body), '') })

// A scripts folder other than the repo's can be run, to test a changed rule.
const run = (fx, { scripts = join(root, 'scripts'), script = 'merge-pr.sh', args = ['--person'], pr = 7, files = [{ filename: 'src/a.js', status: 'modified' }], gates = null } = {}) => {
  const dir = mkdtempSync(join(tmpdir(), 'clean-review-'))
  const bin = join(dir, 'bin'); const fxd = join(dir, 'fx'); const home = join(dir, 'home')
  mkdirSync(bin); mkdirSync(fxd); mkdirSync(home)
  copyFileSync(join(root, 'test/fake-gh'), join(bin, 'gh')); chmodSync(join(bin, 'gh'), 0o755)
  const put = (name, v) => writeFileSync(join(fxd, name), JSON.stringify(v))
  const head = fx.head
  const pull = { merged: false, mergeable: true, title: 't', body: '', head: { sha: head, ref: 'feat/x', repo: { full_name: 'o/r' } } }
  put(`${P}.json`, { default_branch: 'main' })
  put(`${P}__pulls__${pr}.json`, pull)
  put('pull-merged.json', { ...pull, merged: true })
  writeFileSync(join(fxd, `${P}__pulls__${pr}__merge.PUT.then`), `pull-merged.json ${P}__pulls__${pr}.json\n`)
  put(`${P}__pulls__${pr}__merge.PUT.json`, { merged: true })
  put(`${P}__commits__${head}__check-runs.json`, { check_runs: fx.checks })
  put(`${P}__commits__${head}__status.json`, { state: 'success', statuses: [] })
  fx.suites.forEach((page, i) => put(`${P}__commits__${head}__check-suites.${i + 1}.json`, { check_suites: page }))
  if (fx.suites.length === 0) put(`${P}__commits__${head}__check-suites.json`, { check_suites: [] })
  put('user.json', { login: fx.user })
  if (gates) put(`${P}__contents__.github__pipeline.json.json`, { gates })
  // files: null makes the changed-files read fail.
  if (files === null) writeFileSync(join(fxd, `${P}__pulls__${pr}__files.GET.error`), 'fake-gh: server error (HTTP 500)')
  else put(`${P}__pulls__${pr}__files.json`, files)
  put(`${P}__pulls__${pr}__reviews.json`, fx.reviews)
  put(`${P}__pulls__${pr}__comments.json`, fx.comments)
  put(`${P}__issues__${pr}__comments.json`, fx.issueComments)
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, HOME: home, FAKE_GH_FIXTURES: fxd, FAKE_GH_LOG: join(dir, 'log'), PIPELINE_TEST_FAST: '1' }
  delete env.CLAUDECODE; delete env.AGENT_PR_PIPELINE_AGENT; delete env.BOT_LOGINS; env.PIPELINE_TEST_TERMINAL = '1'
  const argv = script === 'merge-pr.sh' ? [join(scripts, script), ...args, 'o/r', String(pr), head, 'feat/x'] : [join(scripts, script), 'o/r', String(pr)]
  const r = spawnSync('bash', argv, { env, encoding: 'utf8' })
  let log = ''
  try { log = readFileSync(join(dir, 'log'), 'utf8') } catch {}
  return { status: r.status, out: r.stdout + r.stderr, log, why: (r.stdout.match(/^clean review: .*$/m) || [''])[0] }
}
const puts = (x) => x.log.split('\n').filter((l) => /^PUT \/repos\/o\/r\/pulls\/\d+\/merge/.test(l))
const merged = (x) => {
  assert.equal(x.status, 0, x.out)
  assert.ok(x.out.includes(CLEAN), x.out)
  assert.equal(puts(x).length, 1, x.log)
}
// A refused case prints the empty list, a clean review line that holds `word`, and makes no merge call.
const refused = (x, word) => {
  assert.equal(x.status, 1, x.out)
  assert.ok(x.out.includes('approved=[]'), x.out)
  assert.ok(x.out.includes('NOT merged'), x.out)
  assert.match(x.why, /^clean review: /, x.out)
  assert.match(x.why, word, x.why)
  assert.equal(puts(x).length, 0, x.log)
}
const BOT_RUN = /bot's run/
const CI = /green CI/
const REQUEST = /request comment|push time/
const REPLIES = /replies/
const CHANGES = /CHANGES_REQUESTED/
const RULE_A = /rule A/

test('positive: the clean run of PR 794 at 33b6f35 merges as a clean review', () => {
  const fx = pr794()
  assert.equal(fx.reviews.filter((r) => r.user.login === BOT).length, 0)
  const x = run(fx)
  merged(x)
  assert.match(x.out.split('\n')[0], /^PR \d+ mergeable=\S+ head=\w{7} approved=\[.*\] failing=\[.*\] mode=\w+$/)
})

test('positive: the answered review of PR 793 merges as a clean review', () => {
  const fx = pr793()
  assert.equal(botReview(fx).commit_id, fx.head)
  assert.equal(answer(fx), undefined)
  merged(run(fx))
})

test('positive: the real reviews of PRs 800 and 801 (one inline Minor, a Note answer) merge as a clean review', () => {
  for (const fx of [pr800(), pr801()]) {
    assert.ok(fx.issueComments.some((c) => c.user.login === 'alfhen' && c.body === '@coderabbitai full review'))
    assert.ok(fx.comments.some((c) => c.body.startsWith('Note, not filed:')))
    merged(run(fx))
  }
})

test('the gate never reads the date of the commit', () => {
  const x = run(pr794())
  merged(x)
  assert.equal(x.log.split('\n').filter((l) => /^GET \/repos\/o\/r\/commits\/\w+$/.test(l) || l.includes('/git/commits/')).length, 0, x.log)
  const src = ['review-request.jq', 'bot-approval.jq', 'merge-pr.sh', 'bot-status.sh'].map((f) => readFileSync(join(root, 'scripts', f), 'utf8')).join('\n')
  assert.doesNotMatch(src, /committer|author\.date|\.commit\./)
})

test('the fourth way clears coderabbitai only: the same run made by the App of another bot clears nothing', () => {
  refused(run(mut(pr794, (fx) => { botRun(fx).app.slug = 'gitar-bot' })), BOT_RUN)
})

test('only the newest run of the bot App decides', () => {
  merged(run(madeClean()))
  const fx = mut(madeClean, (f) => { f.checks.find((c) => c.conclusion === 'skipped').started_at = '2026-11-15T00:50:00Z' })
  assert.ok(fx.checks.find((c) => c.conclusion === 'skipped').started_at > request(fx).created_at)
  refused(run(fx), BOT_RUN)
  assert.match(run(fx).why, /skipped/)
})

test('green CI is a successful run of an App that is not a review bot', () => {
  refused(run(mut(pr794, (fx) => { fx.checks = fx.checks.filter((c) => c !== ciRun(fx)) })), CI)
  refused(run(mut(pr794, (fx) => { ciRun(fx).app.slug = 'gitar-bot' })), CI)
  refused(run(mut(pr794, (fx) => { ciRun(fx).conclusion = 'failure' })), CI)
  refused(run(mut(pr794, (fx) => { ciRun(fx).conclusion = 'neutral' })), CI)
})

test('the request: its author, its whole text, its time and the check suites of every page', () => {
  const fx0 = pr794()
  assert.equal(fx0.suites.length, 2)
  assert.ok(fx0.suites[0][0].created_at > request(fx0).created_at)
  assert.ok(fx0.suites[1].every((s) => s.created_at < request(fx0).created_at))
  merged(run(fx0))
  refused(run(mut(pr794, (fx) => { request(fx).user.login = 'someone' })), REQUEST)
  refused(run(mut(pr794, (fx) => { request(fx).body = '@coderabbitai full review please' })), REQUEST)
  refused(run(mut(pr794, (fx) => { request(fx).body = '@coderabbitai review' })), REQUEST)
  refused(run(mut(pr794, (fx) => { request(fx).created_at = '2026-11-15T01:02:00Z'; fx.issueComments = fx.issueComments.filter((c) => c === request(fx) || c.body !== '@coderabbitai full review') })), REQUEST)
  refused(run(mut(pr794, (fx) => { fx.suites = [] })), /push time/)
})

test('a request that is after the start of the run clears nothing', () => {
  refused(run(mut(pr794, (fx) => { request(fx).created_at = '2026-11-15T01:54:30Z' })), REQUEST)
})

test('replies: every top-level inline comment of the bot needs a reply of the user, and a change request blocks', () => {
  merged(run(pr793()))
  refused(run(mut(pr793, (fx) => { fx.comments = fx.comments.filter((c) => c.id !== fx.comments.find((d) => d.user.login === 'alfhen').id) })), REPLIES)
  refused(run(mut(pr793, (fx) => { fx.comments.find((c) => c.user.login === 'alfhen').user.login = BOT })), REPLIES)
  refused(run(mut(pr793, (fx) => { fx.reviews.push({ id: 5, user: { login: BOT }, state: 'CHANGES_REQUESTED', body: '', commit_id: 'a'.repeat(40), submitted_at: '2026-11-14T21:41:00Z' }) })), CHANGES)
  merged(run(mut(pr793, (fx) => {
    fx.reviews.push({ id: 5, user: { login: BOT }, state: 'CHANGES_REQUESTED', body: '', commit_id: 'a'.repeat(40), submitted_at: '2026-11-14T21:00:00Z' })
    fx.reviews.push({ id: 6, user: { login: BOT }, state: 'APPROVED', body: '', commit_id: 'a'.repeat(40), submitted_at: '2026-11-14T21:01:00Z' })
  })))
})

test('rule A, inline findings: the count, the rank and an answer with an issue number or a Note', () => {
  const replies = pr793().comments.filter((c) => c.user.login === 'alfhen')
  assert.equal(replies.length, 2)
  for (const r of replies) assert.ok(/#\d+/.test(r.body) && !r.body.startsWith('Note, not filed:'))
  merged(run(pr793()))
  for (const base of [pr800, pr801]) {
    const [r] = base().comments.filter((c) => c.user.login === 'alfhen')
    assert.ok(r.body.startsWith('Note, not filed:') && !/#\d+/.test(r.body))
    merged(run(base()))
  }
  refused(run(mut(pr800, (fx) => { const r = fx.comments.find((c) => c.user.login === 'alfhen'); r.body = r.body.replace('Note, not filed:', 'Not filed:') })), RULE_A)
  refused(run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('posted: 2', 'posted: 3') })), RULE_A)
  refused(run(mut(pr793, (fx) => { const c = fx.comments.find((d) => d.user.login === BOT); c.body = c.body.replace('Minor', 'Major') })), RULE_A)
  refused(run(mut(pr793, (fx) => { fx.comments.filter((c) => c.user.login === 'alfhen')[0].body = 'fixed' })), RULE_A)
  refused(run(mut(pr793, (fx) => { fx.comments.filter((c) => c.user.login === 'alfhen')[1].body = 'Note: not filed, fixed' })), RULE_A)
})

test('rule A refuses an inline comment whose rank it cannot read', () => {
  refused(run(mut(pr793, (fx) => {
    fx.comments.find((c) => c.user.login === BOT).body = '<!-- coderabbit-ai-generated:v1 -->\n\n_⚠️ Potential issue_ | _🔴 Critical_\n\n**Data loss on throw.**'
  })), RULE_A)
})

test('rule A refuses a body section or finding line in a form no real fixture has', () => {
  refused(run(mut(pr793, (fx) => {
    botReview(fx).body = botReview(fx).body.replace('---', '<details>\n<summary>Potential issues (1)</summary>\n\n`10-12`: _🔴 Critical_ · **Data loss**\n\n</details>\n\n---')
  })), RULE_A)
  refused(run(mut(pr793, (fx) => {
    botReview(fx).body = botReview(fx).body.replace('---', '<details>\n<summary>Nitpick comments</summary>\n\nLine 50: **Trivial** · **Quick win**\n\n</details>\n\n---')
  })), RULE_A)
})

test('rule A refuses what it cannot rank', () => {
  const body = (f) => (fx) => { botReview(fx).body = f(botReview(fx).body) }
  refused(run(mut(pr793, body((b) => b.replace('---', '<details>\n<summary>Outside diff range comments (1)</summary>\n`9-9`: **Minor**\n</details>\n\n---')))), RULE_A)
  refused(run(mut(pr793, body((b) => b + '\n<summary>Duplicate comments (1)</summary>'))), RULE_A)
  refused(run(mut(pr793, body((b) => b.replace('**Actionable comments posted: 2**\n\n', '')))), RULE_A)
  refused(run(mut(pr793, (fx) => { const c = fx.comments.find((d) => d.user.login === BOT); c.body = c.body.replace('Minor', 'Critical') })), RULE_A)
  refused(run(mut(pr793, (fx) => { fx.comments.filter((c) => c.user.login === 'alfhen')[0].body = 'ok' })), RULE_A)
  refused(run(mut(pr793, (fx) => { fx.reviews.push({ ...botReview(fx), id: 2, body: 'Some new format', submitted_at: '2026-11-14T21:41:00Z' }) })), RULE_A)
})

test('rule A refuses a body of a form no real fixture has, whatever its count line says', () => {
  const crit = '<details>\n<summary>Potential issues (1)</summary>\n\n`10-12`: _🔴 Critical_ · **Data loss**\n\n</details>\n'
  refused(run(mut(madeClean, (fx) => { botReview(fx).body = '<!-- coderabbit-ai-generated:v1 -->\n\n**Actionable comments posted: 1**\n\n' + crit })), RULE_A)
  refused(run(mut(madeClean, (fx) => { botReview(fx).body = botReview(fx).body.replace('---', '<details>\n<summary>Refactor comments: 1</summary>\n\n`50-50`: **Trivial** · **Quick win**\n\n</details>\n\n---') })), RULE_A)
  refused(run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('---', '<details>\n<summary>Issues: 1</summary>\n\n- Line 10: **Critical** data loss\n\n</details>\n\n---') })), RULE_A)
  refused(run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('---', '### Potential issues\n\n- Line 10: **Critical** data loss\n\n---') })), RULE_A)
})

test('rule A refuses a body with text left after the known blocks are cut', () => {
  const sentence = 'Also check the null input of parse in foo.js; it can lose data.'
  refused(run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('---', sentence + '\n\n---') })), RULE_A)
  refused(run(mut(madeClean, (fx) => { botReview(fx).body += '\n' + sentence })), RULE_A)
  refused(run(mut(madeClean, (fx) => { botReview(fx).body = '<!-- coderabbit-ai-generated:v1 -->\n\n**Actionable comments posted: 1**\n\n' + sentence + '\n' })), RULE_A)
  merged(run(pr793())); merged(run(madeClean()))
  const noCheckbox = mut(pr793, (fx) => { const b = botReview(fx).body; botReview(fx).body = b.slice(0, b.indexOf('<!-- autofix_checkbox_start -->')) + b.slice(b.indexOf('<!-- autofix_checkbox_end -->') + '<!-- autofix_checkbox_end -->'.length) })
  assert.doesNotMatch(botReview(noCheckbox).body, /Fix comments/)
  merged(run(noCheckbox))
})

test('a run that is not a clean, completed review of the head clears nothing', () => {
  const change = (f, word = BOT_RUN) => refused(run(mut(pr794, (fx) => f(botRun(fx), fx))), word)
  for (const title of ['Review skipped', 'Review paused', 'No files to review', 'Too many files to review', 'Incremental review skipped']) {
    change((r) => { r.conclusion = 'skipped'; r.output.title = title })
  }
  change((r) => { r.conclusion = 'neutral'; r.output.title = 'Review rate limited' })
  change((r) => { r.conclusion = 'cancelled' })
  change((r) => { r.conclusion = 'failure' })
  change((r) => { r.output.title = 'Review failed' })
  change((r) => { r.output.summary = 'Result: Success - Review failed' })
  change((r) => { r.status = 'in_progress'; r.conclusion = null })
  change((r) => { r.head_sha = 'c'.repeat(40) })
  change((r, fx) => { fx.checks = fx.checks.filter((c) => c !== r) })
  change((r) => { r.started_at = '2026-11-15T01:53:00Z' }, REQUEST)
})

test('the line names the first condition that did not hold', () => {
  const x = run(mut(pr794, (fx) => { botRun(fx).conclusion = 'skipped'; fx.checks = fx.checks.filter((c) => c !== ciRun(fx)) }))
  assert.match(x.why, BOT_RUN)
  const y = run(mut(pr794, (fx) => { fx.checks = fx.checks.filter((c) => c !== ciRun(fx)); fx.issueComments = fx.issueComments.filter((c) => c !== request(fx)) }))
  assert.match(y.why, CI); assert.doesNotMatch(y.why, /request/)
  const z = run(mut(pr794, (fx) => {
    fx.issueComments = fx.issueComments.filter((c) => c !== request(fx))
    fx.comments.push({ id: 77, user: { login: BOT }, in_reply_to_id: null, pull_request_review_id: 1, body: '**Minor**' })
  }))
  assert.match(z.why, REQUEST); assert.doesNotMatch(z.why, /replies/)
})

test('a bot that approved the head clears by the old way and prints no clean review line', () => {
  const fx = mut(pr794, (f) => {
    f.reviews.push({ id: 3, user: { login: 'gitar-bot[bot]' }, state: 'APPROVED', body: '', commit_id: f.head, submitted_at: '2026-11-15T01:50:00Z' })
    f.issueComments = f.issueComments.filter((c) => c !== request(f))
  })
  const x = run(fx)
  assert.equal(x.status, 0, x.out)
  assert.ok(x.out.includes('approved=[gitar-bot[bot]]'), x.out)
  assert.doesNotMatch(x.out, /^clean review:/m)
})

test('bot-status.sh prints the bare login in seenHead and keeps its keys', () => {
  const x = run(pr794(), { script: 'bot-status.sh' })
  const j = JSON.parse(x.out.trim().split('\n').at(-1))
  assert.deepEqual(Object.keys(j), ['head', 'approvedBy', 'seenHead', 'finishedOnHead', 'pending', 'openThreads', 'reviewBodies', 'threadRanks', 'reviewIds', 'reviewItems', 'answered'])
  assert.deepEqual(j.approvedBy, [`${BOT} (clean review)`])
  assert.deepEqual(j.seenHead, [BOT])
})

// A copy of scripts/ with one rule changed, run on the clean case.
const changedScripts = (from, to, file = 'review-request.jq') => {
  const dir = mkdtempSync(join(tmpdir(), 'clean-review-scripts-'))
  const scripts = join(dir, 'scripts')
  cpSync(join(root, 'scripts'), scripts, { recursive: true })
  const text = readFileSync(join(scripts, file), 'utf8')
  assert.ok(text.includes(from), from)
  writeFileSync(join(scripts, file), text.replace(from, to))
  return scripts
}

test('the request rule and the completed-review rule are in review-request.jq, and the gate reads them from there', () => {
  merged(run(pr794()))
  refused(run(pr794(), { scripts: changedScripts('@coderabbitai full review', '@coderabbitai full reviewX') }), REQUEST)
  refused(run(pr794(), { scripts: changedScripts('Result: Success - Review completed', 'Result: Success - Review done') }), BOT_RUN)
  const grep = (text) => spawnSync('grep', ['-rl', '-F', text, join(root, 'scripts')], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).map((p) => p.split('/').at(-1))
  assert.deepEqual(grep('@coderabbitai full review'), ['review-request.jq'])
  assert.deepEqual(grep('Review completed'), ['review-request.jq'])
  assert.deepEqual(grep('Actionable comments posted: 0'), ['review-request.jq'])
})

test('(doc) four ways to clear the gate are described, with the clean review that was asked for', () => {
  const read = (f) => readFileSync(join(root, f), 'utf8')
  const skill = read('skills/pr-pipeline/SKILL.md')
  const step10 = skill.split('\n').find((l) => l.startsWith('10. **Bots.**'))
  assert.match(step10, /clean review/); assert.match(step10, /@coderabbitai full review/)
  const gate = skill.split('\n').find((l) => l.includes('bot-approval.jq') && l.includes('three ways') === false && /fourth|four ways/.test(l))
  assert.ok(gate, 'the gate paragraph of Step 3 names a fourth way')
  assert.match(gate, /clean review/); assert.match(gate, /@coderabbitai full review/)
  const row = skill.split('\n').find((l) => l.startsWith('|') && l.includes('approved=[]'))
  assert.match(row, /clean review:/)
  assert.ok(skill.split('\n').some((l) => l.includes('scripts/review-request.jq')))
  for (const f of ['README.md', 'docs/explainer.html']) assert.match(read(f), /clean review/, f)
  assert.match(read('scripts/land-wave.sh').split('\n')[5], /clean review/)
  for (const f of ['skills/pr-pipeline/SKILL.md', 'README.md', 'docs/explainer.html', 'scripts/land-wave.sh', 'scripts/review-request.jq', 'scripts/bot-approval.jq']) assert.doesNotMatch(read(f), /—/, f)
})

test('rule A refuses a Run configuration line with a key no real body has', () => {
  refused(run(mut(pr793, (fx) => {
    botReview(fx).body = botReview(fx).body.replace('- **Layers**: Repository YAML', '- **Layers**: Repository YAML\n- **Potential issue**: Line 10 of foo.js is Critical: data loss')
  })), RULE_A)
})

test('rule A refuses an Included review availability line outside the Review info block', () => {
  refused(run(mut(pr793, (fx) => {
    botReview(fx).body = botReview(fx).body.replace('**Actionable comments posted: 2**', '**Actionable comments posted: 2**\n\n**Included review availability:** Line 10 of foo.js: Critical data loss')
  })), RULE_A)
  merged(run(pr800())); merged(run(pr801()))
})

const bodyOf = (base, f) => refused(run(mut(base, (fx) => { botReview(fx).body = f(botReview(fx).body, fx) })), RULE_A)

test('rule A refuses a Run configuration value in a form no real body has', () => {
  bodyOf(pr793, (b) => b.replace('- **Review profile**: CHILL', '- **Review profile**: CHILL. Critical: foo.js line 10 loses data'))
  for (const fx of [pr793(), pr800(), pr801()]) assert.ok(botReview(fx).body.includes('- **Review profile**: CHILL'))
  merged(run(pr793()))
})

test('rule A refuses a Files selected item that is not a bare file path, or a count that differs', () => {
  bodyOf(pr793, (b) => b.replace('* `scripts/cleanup.sh`', '* `scripts/cleanup.sh`\n* `Critical: foo.js line 10 loses data`'))
  bodyOf(pr793, (b) => b.replace('Files selected for processing: 6', 'Files selected for processing: 7'))
})

test('rule A refuses a prompt block at a place or count no real body has, or with text outside its fence', () => {
  const block = '<details>\n<summary>Prompt to fix all issues</summary>\n<dl>\n<dd>\n\n```\nOutside diff range comments: Critical data loss at foo.js line 10\n```\n\n</dd>\n</dl>\n</details>'
  bodyOf(pr793, (b) => b.replace('**Actionable comments posted: 2**', '**Actionable comments posted: 2**\n\n' + block))
  bodyOf(pr793, (b) => b.replace('review. Visit https://docs.coderabbit.ai/cli?utm_source=ghpr\n```', 'review. Visit https://docs.coderabbit.ai/cli?utm_source=ghpr\n```\n\n### Potential issues\n\n- Line 10: **Critical** data loss\n\n```\n```'))
  bodyOf(pr793, (b) => b.replace('---', '<details>\n<summary>Prompt for AI Agents</summary>\n<dl>\n<dd>\n\n```\nCritical: data loss at line 10 of foo.js\n```\n\n</dd>\n</dl>\n</details>\n\n---'))
  merged(run(pr793())); merged(run(pr800())); merged(run(pr801()))
})

test('rule A refuses a review with a count line and a nitpick block, also when the answer comment names each item', () => {
  const NITPICK = /nitpick block/
  const answerFor = (fx) => { fx.issueComments.push({ id: 9, user: { login: 'alfhen' }, created_at: '2026-11-15T01:00:00Z', body: `<!-- pipeline-bot-answer head=${fx.head} -->\nNote, not filed: test/batch-d-rules.test.mjs, Pin the limited scope of the post-build exemption.` }) }
  const fx0 = made()
  assert.equal(fx0.made, true)
  assert.match(botReview(fx0).body, /\*\*Actionable comments posted: 1\*\*/)
  assert.match(botReview(fx0).body, /Nitpick comments: 1<\/summary>/)
  const inline = fx0.comments.filter((c) => c.user.login === BOT && c.in_reply_to_id === null)
  assert.equal(inline.length, 1)
  assert.match(inline[0].body, /<\/picture> Minor\*\*/)
  assert.ok(fx0.comments.some((c) => c.user.login === 'alfhen' && c.in_reply_to_id === inline[0].id))
  assert.equal(answer(fx0), undefined)
  merged(run(madeClean()))
  const x = run(fx0)
  refused(x, RULE_A); assert.match(x.why, NITPICK)
  const withAnswer = mut(made, answerFor)
  assert.ok(answer(withAnswer).created_at > botReview(withAnswer).submitted_at)
  const y = run(withAnswer)
  refused(y, RULE_A); assert.match(y.why, NITPICK)
  const z = run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('---', nitSection(botReview(made()).body) + '\n---') }))
  refused(z, RULE_A); assert.match(z.why, NITPICK)
  for (const f of ['review-request.jq', 'merge-pr.sh']) assert.doesNotMatch(readFileSync(join(root, 'scripts', f), 'utf8'), /pipeline-bot-answer/, f)
})

// The nitpick-only review of PR 823: no count line, no inline comment, one Trivial item for NIT_PATH.
const NIT_PATH = 'test/wave-prompts.test.mjs'
const NIT_TITLE = 'Check generated prompts for non-plan and quick-fix inputs.'
const NOTE = (path, title) => `Note, not filed: ${path}, ${title}`
const answerWith = (fx, lines, { login = fx.user, head = fx.head, at = '2026-11-15T01:00:00Z', id = 90 } = {}) => {
  fx.issueComments.push({ id, user: { login }, created_at: at, body: `<!-- pipeline-bot-answer head=${head} -->\n${lines.join('\n')}` })
}
const nitAnswered = () => mut(nit823, (fx) => answerWith(fx, [NOTE(NIT_PATH, NIT_TITLE)]))
const itemOf = (body) => body.slice(body.indexOf('`233-234`'), body.indexOf('_Source: Learnings_') + '_Source: Learnings_'.length)
const groupOf = (body) => { const a = body.indexOf(`<details>\n<summary>${NIT_PATH}: 1`); const t = '</blockquote></details>\n\n'; return body.slice(a, body.indexOf(t + '</dd>', a) + t.length) }
const SECOND = 'Pin the closing line of a quick fix.'
const secondItem = (body) => itemOf(body).replace('233-234', '300-301').replace(NIT_TITLE.replace(/\.$/, ''), SECOND.replace(/\.$/, ''))
const countTo = (body, n) => body.replace('Nitpick comments: 1<', `Nitpick comments: ${n}<`)
// Two items in the same file (item 2 ranked `rank`), as one block of 2 items.
const twoInOneFile = (rank = 'Trivial') => (fx) => {
  const r = botReview(fx); const two = secondItem(r.body).replace('Trivial**', `${rank}**`)
  r.body = countTo(r.body.replace(itemOf(r.body), itemOf(r.body) + '\n\n' + two), 2).replace(`${NIT_PATH}: 1<`, `${NIT_PATH}: 2<`)
}
const twoInTwoFiles = (fx) => {
  const r = botReview(fx); const g = groupOf(r.body)
  const g2 = g.replace(NIT_PATH, 'scripts/second.sh').replace('233-234', '300-301').replace(NIT_TITLE.replace(/\.$/, ''), SECOND.replace(/\.$/, '')).replace('Trivial**', 'Minor**')
  r.body = countTo(r.body.replace(g, g + g2), 2)
}
const bodyOfNit = (base, f) => mut(base, (fx) => { botReview(fx).body = f(botReview(fx).body) })
const withInline = (fx) => {
  const rv = botReview(fx)
  fx.comments.push({ id: 7001, user: { login: BOT }, in_reply_to_id: null, pull_request_review_id: rv.id, body: '<!-- coderabbit-ai-generated:v1 -->\n\n**<picture><img src="https://example.invalid/minor.svg" alt=""></picture> Minor** · **Quick win**\n\n**Pin the scope.**' })
  fx.comments.push({ id: 7002, user: { login: fx.user }, in_reply_to_id: 7001, pull_request_review_id: 8000, body: 'Note, not filed: pinned.' })
}
// The second review of the same head after a request comment of the user and a newer clean run.
const secondReview = (fx, { body = botReview(fx).body } = {}) => {
  const rv = botReview(fx)
  fx.issueComments.push({ id: 91, user: { login: fx.user }, created_at: '2026-11-15T01:10:00Z', body: '@coderabbitai full review' })
  fx.checks.push({ ...botRun(fx), id: 9999, started_at: '2026-11-15T01:10:30Z', completed_at: '2026-11-15T01:11:30Z' })
  fx.reviews.push({ ...rv, id: rv.id + 1, submitted_at: '2026-11-15T01:12:00Z', body })
}

test('rule A clears a review whose only findings are a nitpick block, when the answer comment has a line for each item', () => {
  const fx = nitAnswered()
  const rv = botReview(fx)
  assert.equal(fx.comments.filter((c) => c.user.login === BOT).length, 0)
  assert.match(rv.body, /Nitpick comments: 1<\/summary>/)
  assert.doesNotMatch(rv.body, /Actionable comments posted/)
  assert.ok(answer(fx).created_at > rv.submitted_at)
  merged(run(fx))
  const two = run(mut(nit823, (f) => { twoInTwoFiles(f); answerWith(f, ['#12 scripts/second.sh, ' + SECOND, NOTE(NIT_PATH, NIT_TITLE)]) }))
  merged(two)
  const bad = mut(nit823, (f) => { twoInTwoFiles(f); answerWith(f, [NOTE(NIT_PATH, NIT_TITLE)]) })
  const y = run(bad)
  refused(y, RULE_A); assert.match(y.why, /scripts\/second\.sh/)
  const x = run(mut(nitAnswered, (f) => { withInline(f) }))
  refused(x, RULE_A); assert.match(x.why, /nitpick block and an inline comment/)
})

test('rule A clears the answer line as the prompt tells the agent to write it, with the title in bold', () => {
  const bold = (t) => `**${t}**`
  merged(run(mut(nit823, (f) => answerWith(f, [NOTE(NIT_PATH, bold(NIT_TITLE))]))))
  merged(run(mut(nit823, (f) => answerWith(f, [NOTE(NIT_PATH, bold(NIT_TITLE.replace(/\.$/, '')))]))))
  merged(run(mut(nit823, (f) => answerWith(f, ['#12 ' + NIT_PATH + ', ' + bold(NIT_TITLE)]))))
  // A bold title that only starts the real one, or has a reason glued after it, still does not name the item.
  for (const l of [NOTE(NIT_PATH, bold(NIT_TITLE.slice(0, 20))), NOTE(NIT_PATH, bold(NIT_TITLE.replace(/\.$/, '')) + ' because it is fine')]) {
    refused(run(mut(nit823, (f) => answerWith(f, [l]))), RULE_A)
  }
})

test('rule A refuses a nitpick item whose path has an answer line but whose title has none', () => {
  const two = (f) => { twoInOneFile()(f); return f }
  const lines = [NOTE(NIT_PATH, NIT_TITLE), NOTE(NIT_PATH, SECOND)]
  merged(run(mut(nit823, (f) => { two(f); answerWith(f, lines) })))
  const cases = [
    [NOTE(NIT_PATH, NIT_TITLE)],
    [NOTE(NIT_PATH, NIT_TITLE), '#14 ' + NIT_PATH + ' ' + NIT_TITLE],
    [`Note, not filed: ${NIT_PATH} ${NIT_TITLE}; ${NIT_PATH} ${SECOND}`],
  ]
  for (const ls of cases) {
    const x = run(mut(nit823, (f) => { two(f); answerWith(f, ls) }))
    refused(x, RULE_A); assert.doesNotMatch(x.why, /has no count line/); assert.match(x.why, /answer line of its own/)
  }
  const one = run(mut(nit823, (f) => answerWith(f, [NOTE(NIT_PATH, 'Another title.')])))
  refused(one, RULE_A); assert.match(one.why, /answer line of its own/)
})

test('rule A does not compare the time of the answer comment, so a later review of the head with the same items clears', () => {
  const fx = nitAnswered()
  secondReview(fx)
  assert.ok(answer(fx).created_at < fx.reviews.at(-1).submitted_at)
  merged(run(fx))
})

test('rule A refuses a nitpick-only review with no answer comment of the head', () => {
  merged(run(nitAnswered()))
  for (const f of [(fx) => { fx.issueComments = fx.issueComments.filter((c) => c !== answer(fx)) }, (fx) => { answer(fx).body = answer(fx).body.replace(fx.head, '0'.repeat(40)) }]) {
    const x = run(mut(nitAnswered, f))
    refused(x, RULE_A); assert.match(x.why, /answer/); assert.doesNotMatch(x.why, /has no count line/)
  }
})

test('rule A counts the answer comment of the user from GET /user only', () => {
  merged(run(nitAnswered()))
  for (const login of ['someone', BOT]) {
    const x = run(mut(nitAnswered, (fx) => { answer(fx).user.login = login }))
    refused(x, RULE_A); assert.match(x.why, /answer/); assert.doesNotMatch(x.why, /has no count line/)
  }
})

const listsFirst = () => mut(nit823, (fx) => answerWith(fx, ['<!-- pipeline-reviews ' + botReview(fx).id + ' -->', NOTE(NIT_PATH, NIT_TITLE)]))
const lastOf = (r) => JSON.parse(r.out.trim().split('\n').at(-1))

test('rule A refuses a later review with a nitpick item whose path the answer comment does not name, and bot-status.sh counts the later review the comment does not list', () => {
  const ok = listsFirst(); secondReview(ok)
  merged(run(ok))
  const fx = listsFirst()
  secondReview(fx, { body: botReview(fx).body.replace(NIT_PATH, 'scripts/new-item.sh') })
  const x = run(fx)
  refused(x, RULE_A); assert.match(x.why, /scripts\/new-item\.sh/)
  const st = lastOf(run(fx, { script: 'bot-status.sh' }))
  assert.equal(st.reviewBodies, 1); assert.equal(st.openThreads, 0)
  const both = mut(() => fx, (g) => { answer(g).body = answer(g).body.replace(/pipeline-reviews (\d+)/, 'pipeline-reviews $1,' + (botReview(g).id + 1)) })
  assert.equal(lastOf(run(both, { script: 'bot-status.sh' })).reviewBodies, 0)
  fx.issueComments = fx.issueComments.filter((c) => c !== answer(fx))
  assert.ok(lastOf(run(fx, { script: 'bot-status.sh' })).reviewBodies > 0)
})

test('rule A clears two reviews of one head with one nitpick item each when two answer comments each answer one', () => {
  const build = (path) => {
    const fx = listsFirst()
    secondReview(fx, { body: botReview(fx).body.replace(NIT_PATH, 'scripts/new-item.sh') })
    answerWith(fx, ['<!-- pipeline-reviews ' + (botReview(fx).id + 1) + ' -->', NOTE(path, NIT_TITLE)], { id: 92, at: '2026-11-15T01:20:00Z' })
    return fx
  }
  const fx = build('scripts/new-item.sh')
  merged(run(fx))
  assert.equal(lastOf(run(fx, { script: 'bot-status.sh' })).reviewBodies, 0)
  refused(run(build('scripts/other.sh')), RULE_A)
})

test('rule A refuses a nitpick answer comment with no answer line', () => {
  merged(run(nitAnswered()))
  for (const line of ['no finding', `Not filed: ${NIT_PATH}, ${NIT_TITLE}`]) {
    const x = run(mut(nit823, (fx) => answerWith(fx, [line])))
    refused(x, RULE_A); assert.match(x.why, /answer line/); assert.doesNotMatch(x.why, /has no count line/)
  }
})

test('rule A refuses a nitpick block whose count differs from its summary', () => {
  merged(run(nitAnswered()))
  const wrong = [(fx) => { botReview(fx).body = countTo(botReview(fx).body, 2) }, (fx) => twoInOneFile()(fx)]
  for (const f of wrong) {
    const x = run(mut(nit823, (fx) => { f(fx); if (f === wrong[1]) botReview(fx).body = botReview(fx).body.replace('Nitpick comments: 2<', 'Nitpick comments: 1<'); answerWith(fx, [NOTE(NIT_PATH, NIT_TITLE), NOTE(NIT_PATH, SECOND)]) }))
    refused(x, RULE_A); assert.doesNotMatch(x.why, /has no count line/); assert.match(x.why, /number of items/)
  }
})

test('rule A refuses a nitpick item ranked above Minor or with no rank', () => {
  merged(run(nitAnswered()))
  for (const f of [(b) => b.replace('</picture> Trivial**', '</picture> Major**'), (b) => b.replace('</picture> Trivial**', '</picture> Critical**'), (b) => b.replace('</picture> Trivial**', '</picture> **')]) {
    const x = run(bodyOfNit(nitAnswered, f))
    refused(x, RULE_A); assert.doesNotMatch(x.why, /has no count line/)
  }
  const m = run(bodyOfNit(nitAnswered, (b) => b.replace('</picture> Trivial**', '</picture> Major**')))
  assert.match(m.why, /above Minor/)
})

test('rule A refuses a nitpick review with text outside the frame, also when every item has an answer', () => {
  merged(run(nitAnswered()))
  const sentence = 'Also check the null input of parse in foo.js; it can lose data.'
  const outside = '<details>\n<summary>Outside diff range comments (1)</summary>\n`9-9`: **Minor**\n</details>'
  for (const f of [(b) => b.replace('\n---\n', `\n${sentence}\n\n---\n`), (b) => b.replace('\n---\n', `\n${outside}\n\n---\n`), (b) => b.replace('_Source: Learnings_', `_Source: Learnings_\n\n${sentence}`)]) {
    const x = run(bodyOfNit(nitAnswered, f))
    refused(x, RULE_A); assert.match(x.why, /^clean review: rule A: review \d+ has /)
  }
})

test('rule A refuses a body with no count line and no nitpick block, also when the answer comment exists', () => {
  const x = run(mut(pr804, (fx) => answerWith(fx, ['Note, not filed: no finding.'], { head: fx.head })))
  refused(x, RULE_A); assert.match(x.why, /has no count line \(Actionable comments posted: N\)/)
})

test('rule A matches the whole path and the whole title of an answer line, not a part of them', () => {
  const shorter = bodyOfNit(nit823, (b) => b.replace(`<summary>${NIT_PATH}: 1`, '<summary>wave-prompts.test.mjs: 1'))
  answerWith(shorter, [NOTE(NIT_PATH, NIT_TITLE)])
  const x = run(shorter)
  refused(x, RULE_A); assert.match(x.why, /wave-prompts\.test\.mjs/); assert.match(x.why, /answer line of its own/)
  const LONG = NIT_TITLE.replace(/\.$/, '') + ' in detail.'
  const holds = (lines) => mut(nit823, (fx) => {
    twoInOneFile()(fx); botReview(fx).body = botReview(fx).body.replace(SECOND.replace(/\.$/, ''), LONG.replace(/\.$/, ''))
    answerWith(fx, lines)
  })
  merged(run(holds([NOTE(NIT_PATH, NIT_TITLE), NOTE(NIT_PATH, LONG)])))
  const y = run(holds([NOTE(NIT_PATH, NIT_TITLE), NOTE(NIT_PATH, NIT_TITLE)]))
  refused(y, RULE_A); assert.match(y.why, /answer line of its own/)
})

test('rule A accepts an answer line with a reason after the title, and a title that holds backticks', () => {
  merged(run(mut(nit823, (fx) => answerWith(fx, [NOTE(NIT_PATH, NIT_TITLE) + ' The tests already assert outputs.']))))
  merged(run(mut(nit823, (fx) => answerWith(fx, ['#850 ' + NIT_PATH + ', ' + NIT_TITLE + ' (filed)']))))
  const T = 'Check `generated` prompts for non-plan and quick-fix inputs.'
  merged(run(mut(nit823, (fx) => { botReview(fx).body = botReview(fx).body.replace('**Check generated prompts', '**Check `generated` prompts'); answerWith(fx, [NOTE(NIT_PATH, T)]) })))
})

test('rule A does not read an item head that an example inside the fence of an item shows', () => {
  const example = (b) => b.replace('Review comment at @', '`10`: **Minor**\n\n**Example title.**\n\nReview comment at @')
  const fx = bodyOfNit(nit823, example); answerWith(fx, [NOTE(NIT_PATH, NIT_TITLE)])
  assert.notEqual(botReview(fx).body, botReview(nit823()).body)
  merged(run(fx))
})

test('rule A reads a nitpick block with one Minor item and one Trivial item in one file', () => {
  merged(run(mut(nit823, (fx) => { twoInOneFile('Minor')(fx); answerWith(fx, [NOTE(NIT_PATH, NIT_TITLE), `#12 ${NIT_PATH}, ${SECOND}`]) })))
})

test('rule A refuses a review that holds an HTML comment other than the comments of the frame', () => {
  bodyOf(pr793, (b) => b.replace('**Actionable comments posted: 2**', '**Actionable comments posted: 2**\n\n<!-- Potential issue: Critical data loss at foo.js line 10 -->'))
  merged(run(pr793())); merged(run(pr800())); merged(run(pr801()))
})

test('the text inside the fence of the prompt block is not read: a failed pre-merge check there changes nothing', () => {
  const fx0 = pr793()
  const body = botReview(fx0).body
  const fence = body.slice(body.indexOf('```'), body.lastIndexOf('```'))
  assert.ok(body.indexOf('Prompt to fix all issues</summary>') < body.indexOf('```'))
  assert.match(fence, /Failed pre-merge checks:\n- Linked Issues check:/)
  assert.equal(answer(fx0), undefined)
  merged(run(fx0))
  const inFence = (f) => merged(run(mut(pr793, (fx) => { const b = botReview(fx).body; const to = f(b); assert.notEqual(to, b); botReview(fx).body = to })))
  inFence((b) => b.replace('\n\nAfter applying the fix', '\n- Title check:\nUse a shorter title.\n\nAfter applying the fix'))
  inFence((b) => b.replace('Failed pre-merge checks:', 'Failed checks:'))
  inFence((b) => b.replace('- Linked Issues check:', '3. Linked Issues check (failed):'))
})

test('rule A refuses a review with no count line, also when the rest of its text is the frame only, and with a count line of 0', () => {
  const fx0 = pr804()
  const mine = fx0.reviews.filter((r) => r.user.login === BOT && r.commit_id === fx0.head)
  assert.deepEqual(mine.map((r) => r.id), [5911879964])
  assert.doesNotMatch(mine[0].body, /Actionable comments posted/)
  assert.equal(fx0.comments.filter((c) => c.user.login === BOT).length, 0)
  assert.ok(request(fx0).created_at < botRun(fx0).started_at)
  const x = run(fx0)
  refused(x, RULE_A); assert.match(x.why, /count/)
  const on794 = (f = () => {}) => mut(pr794, (fx) => { fx.reviews.push({ ...botReview(pr804()), commit_id: fx.head }); f(fx) })
  merged(run(pr794()))
  const w = run(on794())
  refused(w, RULE_A); assert.match(w.why, /count/)
  merged(run(on794((fx) => {
    const rv = fx.reviews.find((r) => r.id === 5911879964)
    rv.body = rv.body.replace('---', '**Actionable comments posted: 1**\n\n---')
    fx.comments.push({ id: 8, user: { login: BOT }, in_reply_to_id: null, pull_request_review_id: rv.id, body: pr800().comments.find((c) => c.user.login === BOT).body, created_at: '2026-11-15T01:58:00Z' })
    fx.comments.push({ id: 9, user: { login: 'alfhen' }, in_reply_to_id: 8, pull_request_review_id: 7, body: 'Note, not filed: made reply for the test.', created_at: '2026-11-15T01:59:00Z' })
  })))
  const y = run(mut(pr793, (fx) => { botReview(fx).body = botReview(fx).body.replace('**Actionable comments posted: 2**\n\n', '') }))
  refused(y, RULE_A); assert.match(y.why, /has a section in its prompt block other than Failed pre-merge checks/)
  const z = run(mut(madeClean, (fx) => { botReview(fx).body = botReview(fx).body.replace('**Actionable comments posted: 1**', '**Actionable comments posted: 0**'); fx.comments = [] }))
  refused(z, RULE_A); assert.match(z.why, /count/)
})

test('an empty review of the bot that holds only replies is not read, and with a top-level comment it refuses', () => {
  const fx0 = pr805()
  const mine = fx0.reviews.filter((r) => r.user.login === BOT && r.commit_id === fx0.head)
  assert.deepEqual(mine.map((r) => r.id), [5912147219, 5912158174])
  assert.equal(mine[1].body, '')
  const held = fx0.comments.filter((c) => c.pull_request_review_id === 5912158174)
  assert.equal(held.length, 1)
  assert.equal(held[0].in_reply_to_id, 4579602537)
  assert.ok(held[0].created_at > fx0.comments.find((c) => c.id === 4579610201).created_at)
  assert.ok(answer(fx0))
  merged(run(fx0))
  const x = run(mut(pr805, (fx) => {
    fx.comments.push({ id: 8, user: { login: BOT }, in_reply_to_id: null, pull_request_review_id: 5912158174, body: fx.comments.find((c) => c.id === 4579602537).body, created_at: '2026-11-15T18:22:03Z' })
    fx.comments.push({ id: 9, user: { login: 'alfhen' }, in_reply_to_id: 8, pull_request_review_id: 7, body: 'Note, not filed: made reply for the test.', created_at: '2026-11-15T18:23:00Z' })
  }))
  refused(x, RULE_A); assert.match(x.why, /5912158174/); assert.match(x.why, /empty/)
})

test('rule A cuts no picture element outside the summary of a frame block', () => {
  bodyOf(pr800, (b) => b.replace('---', '<picture>\n### Potential issues\n- Line 10: **Critical** data loss\n</picture>\n\n---'))
  const x = run(mut(pr794, (fx) => {
    fx.reviews.push({ id: 99, user: { login: BOT }, state: 'COMMENTED', commit_id: fx.head, submitted_at: '2026-11-15T23:00:00Z', body: '<picture>Outside diff range comments (1): foo.js line 10 is Critical: data loss</picture>' })
  }))
  refused(x, RULE_A)
  for (const b of [pr793, pr800, pr801, pr805]) merged(run(b()))
})

test('a review whose raw body holds only frame comments is not an empty container and has text outside the frame', () => {
  const x = run(mut(pr794, (fx) => {
    fx.reviews.push({ id: 99, user: { login: BOT }, state: 'COMMENTED', commit_id: fx.head, submitted_at: '2026-11-15T23:00:00Z', body: '<!-- coderabbit-ai-generated:v1 -->\n\n<!-- This is an auto-generated comment by CodeRabbit for review status -->' })
  }))
  refused(x, RULE_A); assert.match(x.why, /^clean review: rule A: review 99 has text outside the frame of a review, which rule A does not read$/)
  merged(run(pr805()))
})

test('(doc) SKILL.md says that rule A reads the answer comment for a nitpick-only review and refuses a review text that holds more than the frame', () => {
  const skill = readFileSync(join(root, 'skills/pr-pipeline/SKILL.md'), 'utf8')
  const gate = skill.split('\n').find((l) => l.includes('bot-approval.jq') && /fourth|four ways/.test(l) && l.includes('rule A'))
  assert.ok(gate, 'the gate paragraph of Step 3 names rule A')
  assert.match(gate, /inline/); assert.match(gate, /frame/); assert.match(gate, /[Nn]itpick/); assert.match(gate, /refuses/)
  assert.doesNotMatch(gate, /findings in a review body have/)
  assert.match(gate, /pipeline-bot-answer/); assert.match(gate, /path/); assert.match(gate, /answer line/)
  assert.doesNotMatch(gate, /So a review with a nitpick section, an outside-diff section or any other block is refused/)
  assert.doesNotMatch(gate, /—/)
  for (const f of ['review-request.jq', 'merge-pr.sh']) assert.doesNotMatch(readFileSync(join(root, 'scripts', f), 'utf8'), /pipeline-bot-answer/, f)
})

test('rule A matches the frame from the first character of the body', () => {
  const marker = '**Actionable comments posted'
  const line = 'Major finding requiring a fix.\n'
  bodyOf(pr793, (b) => b.replace(marker, line + marker))
  bodyOf(pr793, (b) => line + b)
  merged(run(pr793()))
})

test('rule A reads the rank of an inline comment only from its start', () => {
  const rank = (text) => mut(pr793, (fx) => { fx.comments.find((c) => c.user.login === BOT && !c.in_reply_to_id).body = text })
  refused(run(rank('Some header with no rank\n**Minor**\n\ntext')), RULE_A)
  refused(run(rank('<!-- coderabbit-ai-generated:v1 -->\n\nSome header\n\n**Minor**\n\ntext')), RULE_A)
  merged(run(pr793()))
})

const NOREV_PIC = '<picture><img src="https://storage.googleapis.com/coderabbit_public_assets/review-comment-icons-v1/file-minus.svg" width="16" height="16" align="absmiddle" alt=""></picture>'
const noRev = (n, items) => `<details>\n<summary>${NOREV_PIC} Files with no reviewable changes: ${n}</summary>\n<dl>\n<dd>\n<br>\n\n${items.map((i) => '* ' + i).join('\n')}\n\n</dd>\n</dl>\n</details>\n\n`
const AVAIL = '**Included review availability:**'
const atAvail = (blk) => (b) => b.replace(AVAIL, blk + AVAIL)
const with800 = (f) => run(mut(pr800, (fx) => { botReview(fx).body = f(botReview(fx).body) }))
const OUTSIDE_FRAME = /has text outside the frame of a review, which rule A does not read/

test('rule A reads the block "Files with no reviewable changes" once, after Files selected, as the frame', () => {
  merged(run(pr800()))
  for (const x of [with800(atAvail(noRev(1, ['pnpm-lock.yaml']))), with800(atAvail(noRev(2, ['pnpm-lock.yaml', 'apps/web/pnpm-workspace.yaml'])))]) {
    merged(x); assert.doesNotMatch(x.out, OUTSIDE_FRAME)
  }
})

test('rule A refuses the block "Files with no reviewable changes" when its count differs from its items', () => {
  merged(with800(atAvail(noRev(1, ['pnpm-lock.yaml']))))
  for (const x of [with800(atAvail(noRev(2, ['pnpm-lock.yaml']))), with800(atAvail(noRev(1, ['pnpm-lock.yaml', 'apps/web/pnpm-workspace.yaml'])))]) {
    refused(x, RULE_A); assert.match(x.why, OUTSIDE_FRAME)
  }
})

test('rule A refuses the block "Files with no reviewable changes" twice or at another place', () => {
  merged(with800(atAvail(noRev(1, ['a.yaml']))))
  const bad = [
    atAvail(noRev(1, ['a.yaml']) + noRev(1, ['b.yaml'])),
    (b) => { const i = b.lastIndexOf('<details>', b.indexOf('Files selected')); return b.slice(0, i) + noRev(1, ['a.yaml']) + b.slice(i) },
    (b) => b.replace(/(Included review availability:\*\*[^\n]*\n)/, '$1\n' + noRev(1, ['a.yaml'])),
    (b) => b.replace('</h6>', '</h6>\n\n' + noRev(1, ['a.yaml'])),
    (b) => b.replace(/(\*\*Actionable comments posted: 1\*\*\s*)/, '$1' + noRev(1, ['a.yaml'])),
  ]
  for (const f of bad) { const x = with800(f); refused(x, RULE_A); assert.match(x.why, OUTSIDE_FRAME) }
})

test('rule A refuses an item of the block "Files with no reviewable changes" that is not one path', () => {
  merged(with800(atAvail(noRev(1, ['pnpm-lock.yaml']))))
  for (const item of ['pnpm lock.yaml', 'Critical data loss in foo.js line 10', '`pnpm-lock.yaml`', 'foo.js:10', '<b>foo.js</b>', 'pnpm-lock.yaml\nMajor: foo.js loses data']) {
    const x = with800(atAvail(noRev(1, [item]))); refused(x, RULE_A); assert.match(x.why, OUTSIDE_FRAME)
  }
})

test('rule A still refuses other blocks and a Files selected item without backticks', () => {
  const unknown = [
    atAvail(noRev(1, ['a.yaml']).replace('Files with no reviewable changes', 'Files ignored due to path filters')),
    atAvail('<details>\n<summary>Potential issues (1)</summary>\n<dl>\n<dd>\n<br>\n\n* foo.js\n\n</dd>\n</dl>\n</details>\n\n'),
    (b) => b.replace('* `README.md`', '* README.md'),
  ]
  for (const f of unknown) { const x = with800(f); refused(x, RULE_A); assert.match(x.why, OUTSIDE_FRAME) }
  for (const b of [pr793, pr800, pr801]) merged(run(b()))
})

// Review 6014661001 of PR 883 (real body): a count line, an outside-diff block and an Additional comments block, one Minor item each.
// Its inline comment already has a reply of the user. The answer comment of the user is built here, as answerPrompt step 7 says.
const pr883 = () => fixture('pr883-e099bb5.json')
const OUT_PATH = 'workflows/run-wave.js'
const OUT_TITLE = 'Retry a blocked opener response that has no commands.'
const ADD_TITLE = 'Include the failed login command and error.'
const OUT_LINE = NOTE(OUT_PATH, OUT_TITLE)
const ADD_LINE = NOTE(OUT_PATH, ADD_TITLE)
const with883 = (lines, f = () => {}) => mut(pr883, (fx) => { if (lines) answerWith(fx, ['<!-- pipeline-reviews 6014661001 -->', ...lines], { at: '2026-11-22T21:45:00Z' }); f(fx) })
const body883 = (fx) => fx.reviews.find((r) => r.id === 6014661001).body
const edit883 = (fn) => (fx) => { const r = fx.reviews.find((x) => x.id === 6014661001); r.body = fn(r.body) }
const RANK = /above Minor/
const COUNT = /number of items differs/

test('rule A clears the real review 883 when each item of the outside-diff and Additional comments blocks has an answer line', () => {
  const fx = pr883()
  assert.match(body883(fx), /Outside diff range comments \(1\)/)
  assert.match(body883(fx), /Additional comments: 1<\/summary>/)
  merged(run(with883([OUT_LINE, ADD_LINE])))
  // The reason goes on the next line, so it never reaches the answer line.
  merged(run(with883([OUT_LINE, 'Not in this PR.', ADD_LINE])))
})

test('rule A clears a count-free body that starts with the quoted outside-diff block and goes on to a nitpick block', () => {
  const noCount = (b) => b.replace(/^[\s\S]*?\*\*Actionable comments posted: 1\*\*\s*/, '').replace('Additional comments: 1', 'Nitpick comments: 1')
  // Rule A reads a count-free nitpick block only when the review has no inline comment.
  const f = (lines) => with883(lines, (fx) => { edit883(noCount)(fx); fx.comments = fx.comments.filter((c) => c.pull_request_review_id !== 6014661001) })
  const full = f([OUT_LINE, NOTE('workflows/run-wave.js-1027-1027', ADD_TITLE)])
  assert.match(body883(full), /^> \[!CAUTION\]/)
  assert.match(body883(full), /Nitpick comments: 1<\/summary>/)
  merged(run(full))
  refused(run(f([OUT_LINE])), RULE_A)
})

test('rule A clears a review with only one of the two blocks', () => {
  const noOut = edit883((b) => b.replace(/> \[!CAUTION\][\s\S]*?> <\/blockquote><\/details>\n\n/, ''))
  const noAdd = edit883((b) => b.replace(/<details>\n<summary>[^\n]*Additional comments: 1<\/summary>[\s\S]*?<\/blockquote><\/details>\n\n(?=---)/, ''))
  assert.doesNotMatch(body883(with883(null, noOut)), /CAUTION/)
  assert.doesNotMatch(body883(with883(null, noAdd)), /Additional comments: 1/)
  merged(run(with883([ADD_LINE], noOut)))
  merged(run(with883([OUT_LINE], noAdd)))
})

test('rule A clears an outside-diff or Additional comments item ranked Trivial', () => {
  merged(run(with883([OUT_LINE, ADD_LINE], edit883((b) => b.replace('Minor** · **Functional', 'Trivial** · **Functional')))))
  merged(run(with883([OUT_LINE, ADD_LINE], edit883((b) => b.replace('Minor</strong> · Retry', 'Trivial</strong> · Retry').replace('Minor** · **Stability', 'Trivial** · **Stability')))))
})

test('rule A does not clear a line with the path as the Additional comments summary prints it', () => {
  const x = run(with883([OUT_LINE, NOTE('workflows/run-wave.js-1027-1027', ADD_TITLE)]))
  refused(x, RULE_A); assert.match(x.why, /Include the failed login command and error/)
  const y = run(with883([NOTE('run-wave.js:2333', OUT_TITLE), ADD_LINE]))
  refused(y, RULE_A); assert.match(y.why, /Retry a blocked opener/)
})

test('rule A names the first item with no answer line, whichever block it is in', () => {
  const a = run(with883([OUT_LINE]))
  refused(a, RULE_A); assert.match(a.why, /Include the failed login command and error/); assert.doesNotMatch(a.why, /Retry a blocked/)
  const b = run(with883([ADD_LINE]))
  refused(b, RULE_A); assert.match(b.why, /Retry a blocked opener response that has no commands/); assert.doesNotMatch(b.why, /Include the failed login/)
  const c = run(with883([]))
  refused(c, RULE_A); assert.match(c.why, /Retry a blocked opener response that has no commands/); assert.doesNotMatch(c.why, /Include the failed login/)
  assert.doesNotMatch(c.why, OUTSIDE_FRAME)
})

test('rule A does not count a plain comment or the marked comment of another login as an answer to these items', () => {
  const plain = mut(pr883, (fx) => fx.issueComments.push({ id: 90, user: { login: fx.user }, created_at: '2026-11-22T21:45:00Z', body: `<!-- pipeline-reviews 6014661001 -->\n${OUT_LINE}\n${ADD_LINE}` }))
  const x = run(plain)
  refused(x, RULE_A); assert.match(x.why, /answer/); assert.doesNotMatch(x.why, OUTSIDE_FRAME)
  const other = mut(pr883, (fx) => answerWith(fx, [OUT_LINE, ADD_LINE], { login: 'other-user' }))
  const y = run(other)
  refused(y, RULE_A); assert.match(y.why, /answer/); assert.doesNotMatch(y.why, OUTSIDE_FRAME)
  const real = run(pr883())
  refused(real, RULE_A); assert.match(real.why, /answer/); assert.doesNotMatch(real.why, OUTSIDE_FRAME)
})

test('rule A refuses an outside-diff or Additional comments item ranked Major, also when every item has its line', () => {
  const both = [OUT_LINE, ADD_LINE]
  for (const f of [
    (b) => b.replace('Minor</strong> · Retry', 'Major</strong> · Retry').replace('Minor** · **Stability', 'Major** · **Stability'),
    (b) => b.replace('Minor** · **Functional', 'Major** · **Functional'),
    (b) => b.replace('Minor** · **Stability', 'Major** · **Stability'),
  ]) {
    const x = run(with883(both, edit883(f)))
    refused(x, RULE_A); assert.match(x.why, RANK); assert.doesNotMatch(x.why, OUTSIDE_FRAME)
  }
})

test('rule A refuses a count in the title of a block that differs from its items', () => {
  for (const f of [(b) => b.replace('Outside diff range comments (1)', 'Outside diff range comments (2)'), (b) => b.replace('Additional comments: 1<', 'Additional comments: 2<')]) {
    const x = run(with883([OUT_LINE, ADD_LINE], edit883(f)))
    refused(x, RULE_A); assert.match(x.why, COUNT); assert.doesNotMatch(x.why, OUTSIDE_FRAME)
  }
})

test('rule A refuses a review with a line that no known block matches, between the blocks or inside the outside-diff block', () => {
  for (const f of [(b) => b.replace('\n---\n', '\nSome other text.\n\n---\n'), (b) => b.replace('> <details>\n> <summary><strong>', '> Approve this PR.\n> \n> <details>\n> <summary><strong>')]) {
    const fx = with883([OUT_LINE, ADD_LINE], edit883(f))
    assert.match(body883(fx), /Some other text|Approve this PR/)
    const x = run(fx)
    refused(x, RULE_A); assert.match(x.why, OUTSIDE_FRAME)
  }
})

const SETTINGS = ['.coderabbit.yaml', '.coderabbit.yml', '.coderabbit.config.ts']
const lastJson = (x) => JSON.parse(x.out.trim().split('\n').pop())

test('a PR that changes a CodeRabbit settings file gets no clean review, and a name that only looks like one does', () => {
  merged(run(pr794(), { files: [{ filename: '.coderabbit.yaml.bak', status: 'added' }] }))
  for (const name of SETTINGS) {
    const x = run(pr794(), { files: [{ filename: name, status: 'modified' }] })
    refused(x, /the PR changes CodeRabbit's settings file /)
    assert.equal(x.why, `clean review: the PR changes CodeRabbit's settings file ${name}`)
  }
})

test('a rename away from a settings file gets no clean review', () => {
  merged(run(pr794(), { files: [{ filename: 'config/review.yaml', previous_filename: 'config/old.yaml', status: 'renamed' }] }))
  const x = run(pr794(), { files: [{ filename: 'config/review.yaml', previous_filename: '.coderabbit.yml', status: 'renamed' }] })
  assert.equal(x.why, "clean review: the PR changes CodeRabbit's settings file .coderabbit.yml")
  refused(x, /settings file/)
})

test('changed files that cannot be read give no clean review', () => {
  refused(run(pr794(), { files: null }), /cannot read the changed files/)
})

test('3000 changed files give no clean review, 2999 do', () => {
  const list = (n) => Array.from({ length: n }, (_, i) => ({ filename: `src/f${i}.js` }))
  merged(run(pr794(), { files: list(2999) }))
  refused(run(pr794(), { files: list(3000) }), /cannot read the changed files/)
})

test('with --auto and gates that do not name the settings files, a changed settings file still gets no clean review', () => {
  const x = run(pr794(), { args: ['--auto'], files: [{ filename: '.coderabbit.yaml', status: 'modified' }], gates: ['secret/**'] })
  assert.ok(x.out.includes('not gated #7'), x.out)
  refused(x, /settings file \.coderabbit\.yaml/)
})

test('bot-status lists no clean review for a settings file or an unreadable list, and reads the files once', () => {
  const ok = run(pr794(), { script: 'bot-status.sh' })
  assert.deepEqual(lastJson(ok).approvedBy, [`${BOT} (clean review)`], ok.out)
  assert.equal(ok.log.split('\n').filter((l) => l.startsWith('GET /repos/o/r/pulls/7/files')).length, 1, ok.log)
  assert.deepEqual(lastJson(run(pr794(), { script: 'bot-status.sh', files: [{ filename: '.coderabbit.yaml' }] })).approvedBy, [])
  assert.deepEqual(lastJson(run(pr794(), { script: 'bot-status.sh', files: null })).approvedBy, [])
})

// Review 6080765634 of PR 909: no count line, no inline comment, and a prompt block that holds two failed pre-merge checks only.
const ID909 = 6080765634
const LIST909 = '<!-- pipeline-reviews 6080765634 -->'
const NOLIST = /^clean review: rule A: review 6080765634 has no count line \(Actionable comments posted: N\) and no pipeline-reviews line of a trusted answer comment for the head lists it$/
const review909 = (fx) => fx.reviews.find((r) => r.id === ID909)
const answer909 = (fx) => fx.issueComments.find((c) => c.body.startsWith('<!-- pipeline-bot-answer head='))
const body909 = (f) => mut(pr909, (fx) => { const r = review909(fx); const to = f(r.body); assert.notEqual(to, r.body); r.body = to })
const ans909 = (f) => mut(pr909, (fx) => { const a = answer909(fx); const to = f(a.body); assert.notEqual(to, a.body); a.body = to })
const inline909 = (login = BOT) => (fx) => {
  fx.comments.push({ id: 7001, user: { login }, in_reply_to_id: null, pull_request_review_id: ID909, created_at: '2026-11-26T21:41:00Z', body: '<!-- coderabbit-ai-generated:v1 -->\n\n**<picture><img src="https://example.invalid/minor.svg" alt=""></picture> Minor** · **Quick win**\n\n**Pin the scope.**' })
  fx.comments.push({ id: 7002, user: { login: fx.user }, in_reply_to_id: 7001, pull_request_review_id: 8000, created_at: '2026-11-26T21:41:30Z', body: 'Note, not filed: pinned.' })
}
const NOLIST_ANY = /no pipeline-reviews line of a trusted answer comment for the head lists it/
const reviewBodies = (fx, scripts) => lastJson(run(fx, { script: 'bot-status.sh', scripts })).reviewBodies

test('rule A clears a count-free review that holds only failed pre-merge checks when a trusted answer comment lists it', () => {
  const fx0 = pr909()
  const rv = review909(fx0)
  assert.doesNotMatch(rv.body, /Actionable comments posted/)
  assert.equal(fx0.comments.length, 0)
  assert.equal(answer909(fx0).body.split('\n')[1], LIST909)
  assert.equal(answer909(fx0).user.login, fx0.user)
  assert.ok(request(fx0).created_at < botRun(fx0).started_at)
  merged(run(fx0))
  const x = run(fx0, { script: 'bot-status.sh' })
  assert.deepEqual(lastJson(x).approvedBy, [`${BOT} (clean review)`], x.out)
  assert.equal(lastJson(x).reviewBodies, 0)
})

test('rule A reads two ids on the pipeline-reviews line, in either order', () => {
  merged(run(ans909((b) => b.replace('pipeline-reviews 6080765634 -->', 'pipeline-reviews 6080765634,6080765635 -->'))))
  merged(run(ans909((b) => b.replace('pipeline-reviews 6080765634 -->', 'pipeline-reviews 6080765635,6080765634 -->'))))
  refused(run(ans909((b) => b.replace('pipeline-reviews 6080765634 -->', 'pipeline-reviews 6080765635,6080765636 -->'))), RULE_A)
})

test('rule A refuses the pre-merge-only review when no trusted answer comment of the head lists it', () => {
  const cases = {
    'no pipeline-reviews line': ans909((b) => b.replace('\n' + LIST909, '')),
    'another id': ans909((b) => b.replace('pipeline-reviews 6080765634', 'pipeline-reviews 6080765635')),
    'line 3': ans909((b) => b.replace('\n<!-- pipeline-reviews', '\nAnswer.\n<!-- pipeline-reviews')),
    'another head': ans909((b) => b.replace('head=81139d3939666c0082765a218e88afc6796b8af5', 'head=0000000000000000000000000000000000000000')),
    'login of the bot': mut(pr909, (fx) => { answer909(fx).user.login = BOT }),
    'login of someone': mut(pr909, (fx) => { answer909(fx).user.login = 'someone' }),
    'no marker line': ans909((b) => b.replace('<!-- pipeline-bot-answer head=81139d3939666c0082765a218e88afc6796b8af5 -->\n', '')),
  }
  for (const [name, fx] of Object.entries(cases)) {
    const x = run(fx)
    refused(x, RULE_A); assert.match(x.why, NOLIST, name)
  }
})

test('rule A refuses text outside the frame of the pr909 review, also when the answer comment lists it', () => {
  const fx = body909((b) => b.replace('\n---\n', '\nAlso check the null input of foo.js line 10.\n\n---\n'))
  assert.ok(answer909(fx).body.includes(LIST909))
  const x = run(fx)
  refused(x, RULE_A); assert.equal(x.why, 'clean review: rule A: review 6080765634 has text outside the frame of a review, which rule A does not read')
})

test('rule A refuses a prompt block of the pr909 review with a section other than one Failed pre-merge checks section', () => {
  const OTHER = /^clean review: rule A: review 6080765634 has a section in its prompt block other than Failed pre-merge checks \(/
  const cases = [
    ['Inline comments', (b) => b.replace('Failed pre-merge checks:', 'Inline comments:\n- foo.js:10: Fix the null input.\n\nFailed pre-merge checks:')],
    ['Nitpick comments', (b) => b.replace('\n\nAfter applying the fix', '\n\nNitpick comments:\n- foo.js:12: Rename x.\n\nAfter applying the fix')],
    ['Outside diff comments', (b) => b.replace('\n\nAfter applying the fix', '\n\nOutside diff comments:\n- foo.js:12: Rename x.\n\nAfter applying the fix')],
    ['---', (b) => b.replace('\n\nAfter applying the fix', '\n\n---\n\nAfter applying the fix')],
    ['Failed pre-merge checks', (b) => b.replace('\n\nAfter applying the fix', '\n\nFailed pre-merge checks:\n- Title check:\nUse a shorter title.\n\nAfter applying the fix')],
    // A section placed after the text of a check.
    ['Inline comments', (b) => b.replace('current title.\n', 'current title.\nInline comments:\n- foo.js:10: Fix the null input.\n')],
    // A header with digits and parentheses must end the check text too.
    ['Inline comments (1)', (b) => b.replace('current title.\n', 'current title.\nInline comments (1):\n- foo.js:10: Fix the null input.\n')],
  ]
  for (const [name, f] of cases) {
    const x = run(body909(f))
    refused(x, OTHER); assert.ok(x.why.includes('(' + name + ')'), x.why)
  }
  // No section, or free text the form does not have: an ordinary review with no count line.
  const PLAIN = /^clean review: rule A: review 6080765634 has no count line \(Actionable comments posted: N\)/
  refused(run(body909((b) => b.replace(/Failed pre-merge checks:[\s\S]*?\n\nAfter applying/, 'After applying'))), PLAIN)
  refused(run(body909((b) => b.replace('\n\nAfter applying the fix', '\n\nFree text.\n\nAfter applying the fix'))), PLAIN)
  refused(run(body909((b) => b.replace('Failed pre-merge checks:', 'Failed pre-merge checks:\n- foo.js:10: Fix the null input.\n'))), PLAIN)
})

test('rule A refuses a top-level inline comment of the bot on the pre-merge-only review, and ignores one of another login', () => {
  const x = run(mut(pr909, inline909()))
  refused(x, RULE_A); assert.equal(x.why, 'clean review: rule A: review 6080765634 has a top-level inline comment and no count line, which rule A does not read together')
  merged(run(mut(pr909, inline909('someone'))))
})

test('rule A still refuses the review of PR 804 with no pipeline-reviews line, and clears a body with a count line and a failed pre-merge check', () => {
  const fx0 = pr804()
  assert.equal(fx0.issueComments.filter((c) => c.body.includes('<!-- pipeline-reviews')).length, 0)
  const x = run(fx0)
  refused(x, RULE_A); assert.match(x.why, /^clean review: rule A: review 5911879964 has no count line \(Actionable comments posted: N\)/)
  assert.match(botReview(pr793()).body, /Failed pre-merge checks:/)
  merged(run(pr793()))
})

test('the wait counts the pr909 review only when no trusted answer comment lists it', () => {
  assert.equal(reviewBodies(pr909()), 0)
  assert.equal(reviewBodies(ans909((b) => b.replace('\n' + LIST909, ''))), 1)
})

test('the pipeline-reviews parse is only in review-request.jq, and the wait and the gate read it from there', () => {
  // Comment lines are left out: bot-status.sh describes the line in a comment.
  const code = spawnSync('grep', ['-rn', '-F', '<!-- pipeline-reviews', join(root, 'scripts')], { encoding: 'utf8' }).stdout.trim().split('\n').filter((l) => l && !/^[^:]+:\d+:\s*#/.test(l))
  assert.deepEqual([...new Set(code.map((l) => l.split(':')[0].split('/').at(-1)))], ['review-request.jq'])
  const scripts = changedScripts('capture("^<!-- pipeline-reviews ', 'capture("^<!-- pipeline-reviewsX ')
  refused(run(pr909(), { scripts }), NOLIST_ANY)
  assert.equal(reviewBodies(pr909(), scripts), 1)
  assert.equal(reviewBodies(pr909()), 0)
})

// CodeRabbit's new review layout (0.12.0 NL). The fixtures nl-pr*.json hold the real bodies of reviews 6323728603 (PR 975), 6324173896 (PR 976),
// 6327239494 and 6328015290 (PR 977) and the real inline comments 4907887343 and 4910341123, on the scaffold of pr909. They hold no answer of the
// user: each test adds the reply and the answer comment it needs.
const nl975 = () => fixture('nl-pr975-6323728603.json')
const nl976 = () => fixture('nl-pr976-6324173896.json')
const nl977 = () => fixture('nl-pr977-6327239494.json')
const nl974 = () => fixture('nl-pr974-6321561610.json')
const nl977b = () => fixture('nl-pr977-6328015290.json')
const NL_REPLY_976 = 'Fixed in 493238a. `release.sh` now refuses a trusted merge-cleared comment that does not match the record format, with or without `--hand-merged`. The hand-merge path runs only when there is no trusted record (`null`). A new test in `test/release.test.mjs` covers both cases and fails on the old code. A separate review checked the commit.\n\n_🤖 Addressed by [Claude Code](https://claude.com/claude-code)_\n'
const NL_REPLY_977 = 'Fixed in 2a451717d75aa882a26be6c9668645d3e4abab81. `--base` now sets a flag, so an empty value is a supplied base that is not a full sha: both forms end with exit code 1 before the clone. Omitting `--base` still uses `origin/HEAD`. The base refusal test in `test/land-commits.test.mjs` has an empty case, which fails on the old script.\n\n_🤖 Addressed by [Claude Code](https://claude.com/claude-code)_\n'
const NL_NOTE = 'Note, not filed: '
const nlReview = (fx) => fx.reviews[0]
const nlList = (fx) => `<!-- pipeline-reviews ${nlReview(fx).id} -->`
const nlReply = (fx, commentId, text, login = fx.user) => { fx.comments.push({ id: commentId + 1, user: { login }, in_reply_to_id: commentId, pull_request_review_id: 8000, created_at: '2026-12-14T10:00:00Z', body: text }) }
// An answer comment of the user for the head: the marker line, then the lines given (the listing line is one of them).
const nlAnswer = (fx, lines) => { fx.issueComments.push({ id: 8101, user: { login: fx.user }, created_at: '2026-12-14T10:01:00Z', body: [`<!-- pipeline-bot-answer head=${fx.head} -->`, ...lines].join('\n') }) }
const nlAnswerOf = (fx) => fx.issueComments.find((c) => c.body.startsWith('<!-- pipeline-bot-answer head='))
const nlBody = (fx, f) => { const r = nlReview(fx); const to = f(r.body); assert.notEqual(to, r.body); r.body = to; return fx }
const nlWhy = (id, rest) => `clean review: rule A: review ${id} ${rest}`
const NL_NOLIST = (id) => nlWhy(id, 'has a failed pre-merge check and no pipeline-reviews line of a trusted answer comment for the head lists it')
const NL_DIFFER = (id) => nlWhy(id, 'has failed pre-merge checks in its body that differ from the items of its prompt block in number, name or order')
const NL_OUTSIDE = (id) => nlWhy(id, 'has text outside the frame of a review, which rule A does not read')
const exact = (x, why) => { refused(x, RULE_A); assert.equal(x.why, why) }

const nl1 = () => { const fx = nl977b(); nlAnswer(fx, [nlList(fx), 'Review 6328015290 holds one failed pre-merge check. Note, not filed: out of scope.']); return fx }
const nl3 = () => { const fx = nl976(); nlReply(fx, 4907887343, NL_NOTE + NL_REPLY_976); return fx }
const nl6 = (f = (l) => l, start = NL_NOTE) => { const fx = nl977(); nlReply(fx, 4910341123, start + NL_REPLY_977); nlAnswer(fx, f([nlList(fx), 'Review 6327239494 has one inline finding and one failed pre-merge check.'])); return fx }
const NL8_LINES = [`${NL_NOTE}skills/pr-pipeline/SKILL.md, Update the writer tool summary.`, `${NL_NOTE}skills/pr-pipeline/SKILL.md, Update the cache-write weights in the script list.`]
const nl8 = (lines = NL8_LINES, list = true) => { const fx = nl975(); nlAnswer(fx, [...(list ? [nlList(fx)] : []), 'Review 6323728603 has two findings outside the diff.', ...lines]); return fx }

test('NL-1 the real review 6328015290 (a body pre-merge block, no count line) clears when a trusted answer comment lists it', () => {
  const fx = nl1()
  assert.ok(fx.reviews[0].body.includes('**Failed pre-merge checks (1)**'))
  assert.doesNotMatch(fx.reviews[0].body, /actionable comment|Actionable comments posted/)
  merged(run(fx))
})

test('NL-2 the review 6328015290 with no pipeline-reviews listing is refused with the line of the missing listing', () => {
  const fx0 = nl1()
  assert.ok(nlAnswerOf(fx0).body.includes('<!-- pipeline-reviews 6328015290 -->'))
  merged(run(fx0))
  const fx = nl1(); nlAnswerOf(fx).body = nlAnswerOf(fx).body.replace('<!-- pipeline-reviews 6328015290 -->\n', '')
  assert.ok(!nlAnswerOf(fx).body.includes('pipeline-reviews'))
  exact(run(fx), NL_NOLIST('6328015290'))
})

test('NL-3 the real review 6324173896 (count line 1, one Minor inline comment) clears when the user answered the comment', () => {
  const fx = nl3()
  assert.equal(fx.comments[0].id, 4907887343)
  assert.match(fx.reviews[0].body, /\*\*1 actionable comment inline\*\*/)
  merged(run(fx))
})

test('NL-4 the review 6324173896 is refused when its count is 2, and when the badge counts do not add up to N', () => {
  const fx0 = nl3()
  assert.ok(fx0.reviews[0].body.includes('**1 actionable comment inline**'))
  merged(run(fx0))
  exact(run(nlBody(nl3(), (b) => b.replace('**1 actionable comment inline**', '**2 actionable comments inline**').replace('</picture></sub> 1\n', '</picture></sub> 2\n'))),
    'clean review: rule A: review 6324173896 says 2 inline comments and has 1')
  exact(run(nlBody(nl3(), (b) => b.replace('</picture></sub> 1\n', '</picture></sub> 2\n'))), nlWhy('6324173896', 'has a count line whose badge counts do not add up to 1'))
})

test('NL-5 the review 6324173896 with the badge alt Major is refused with the above-Minor line, while its comment stays Minor', () => {
  const fx0 = nl3()
  assert.ok(fx0.reviews[0].body.includes('alt="Minor"'))
  assert.ok(fx0.comments[0].body.includes('</picture> Minor**'))
  merged(run(fx0))
  const x = run(nlBody(nl3(), (b) => b.replace('alt="Minor"', 'alt="Major"')))
  exact(x, nlWhy('6324173896', 'has a count line with a badge above Minor or with no rank'))
  assert.ok(x.why.includes('above Minor'))
})

test('NL-6 the real review 6327239494 clears only with both the answer of its inline comment and the pipeline-reviews listing', () => {
  merged(run(nl6()))
  exact(run(nl6((l) => l.filter((x) => !x.startsWith('<!-- pipeline-reviews')))), NL_NOLIST('6327239494'))
  exact(run(nl6((l) => l, '')), nlWhy('6327239494', 'has an inline finding with no answer of the user'))
})

test('NL-7 a body pre-merge block whose names differ, whose N differs from its lines, or whose order differs from the fence is refused, with a listing', () => {
  merged(run(nl1()))
  exact(run(nlBody(nl1(), (b) => b.replace('- `Out of Scope Changes check`', '- `Title check`'))), NL_DIFFER('6328015290'))
  exact(run(nlBody(nl1(), (b) => b.replace('**Failed pre-merge checks (1)**', '**Failed pre-merge checks (2)**'))), NL_DIFFER('6328015290'))
  const two = (bodyOrder) => nlBody(nl1(), (b) => b
    .replace('**Failed pre-merge checks (1)**\n\n- `Out of Scope Changes check`', '**Failed pre-merge checks (2)**\n\n' + bodyOrder.map((n) => `- \`${n}\``).join('\n'))
    .replace('- Out of Scope Changes check:', '- Out of Scope Changes check:\nMove the extra work out.\n\n- Title check:\nShorten the title.\n\n- Out of Scope Changes check:').replace('\n\n- Out of Scope Changes check:\nMove the', '\n\nMove the'))
  const fence = (fx) => nlReview(fx).body.match(/```\n([\s\S]*?)\n```/)[1]
  const same = two(['Out of Scope Changes check', 'Title check'])
  assert.deepEqual(fence(same).split('\n').filter((l) => /^- .* check:$/.test(l)), ['- Out of Scope Changes check:', '- Title check:'])
  merged(run(same))
  exact(run(two(['Title check', 'Out of Scope Changes check'])), NL_DIFFER('6328015290'))
})

test('NL-8 the real review 6323728603 gives two outside-diff items with the real paths and titles, and clears when the answer comment names each', () => {
  merged(run(nl8()))
  const first = 'skills/pr-pipeline/SKILL.md: Update the writer tool summary'
  const second = 'skills/pr-pipeline/SKILL.md: Update the cache-write weights in the script list'
  const x1 = run(nl8([NL8_LINES[1]]))
  exact(x1, nlWhy('6323728603', `has an item (${first}.) with no answer line of its own that names its path and its title`))
  const x2 = run(nl8([NL8_LINES[0]]))
  exact(x2, nlWhy('6323728603', `has an item (${second}.) with no answer line of its own that names its path and its title`))
  assert.ok(x1.why.includes(first) && x1.why.includes('no answer line') && !x1.why.includes(second))
  assert.ok(x2.why.includes(second) && x2.why.includes('no answer line') && !x2.why.includes(first))
})

test('NL-9 a new-layout body with free text, a marker that is not 64 hex, another layout comment or an old count line is refused as text outside the frame', () => {
  const fx0 = nl3()
  const b0 = fx0.reviews[0].body
  assert.ok(b0.includes('<!-- actionable-findings-layout:v1 -->'))
  assert.match(b0, /<!-- actionable-inline:[0-9a-f]{64} -->/)
  assert.ok(!b0.includes('Actionable comments posted'))
  merged(run(fx0))
  const why = NL_OUTSIDE('6324173896')
  exact(run(nlBody(nl3(), (b) => b.replace('</picture></sub> 1\n', '</picture></sub> 1\nCheck the foo.\n'))), why)
  exact(run(nlBody(nl3(), (b) => b.replace(/(<!-- actionable-inline:[0-9a-f]{63})[0-9a-f] -->/, '$1 -->'))), why)
  exact(run(nlBody(nl3(), (b) => b.replace('<!-- actionable-findings-layout:v1 -->', '<!-- actionable-findings-layout:v2 -->'))), why)
  exact(run(nlBody(nl3(), (b) => b.replace('</picture></sub> 1\n', '</picture></sub> 1\n\n**Actionable comments posted: 1**\n'))), why)
})

test('NL-11 an answer comment, an inline comment or an inline reply of another login is not counted', () => {
  const a = nl1()
  assert.equal(nlAnswerOf(a).user.login, 'alfhen'); merged(run(a))
  nlAnswerOf(a).user.login = 'someone'
  exact(run(a), NL_NOLIST('6328015290'))
  const b = nl3()
  assert.equal(b.comments[0].user.login, BOT); merged(run(b))
  b.comments[0].user.login = 'someone'
  exact(run(b), 'clean review: rule A: review 6324173896 says 1 inline comments and has 0')
  const c = nl3()
  assert.equal(c.comments[1].user.login, 'alfhen'); merged(run(c))
  c.comments[1].user.login = 'someone'
  const xc = run(c)
  refused(xc, REPLIES); assert.equal(xc.why, 'clean review: not every top-level inline comment of the bot has a reply of the user (replies missing)')
})

test('NL-12 a failed pre-merge check in the fence of a new-layout body never clears without a listing, with or without a count line', () => {
  const section = '\n\nFailed pre-merge checks:\n- Title check:\nUse a shorter title.\n\nAfter applying the fix'
  const fx0 = nl3()
  assert.ok(!fx0.issueComments.some((c) => c.body.includes('pipeline-reviews')))
  merged(run(fx0))
  const a = nlBody(nl3(), (b) => b.replace('\n\nAfter applying the fix', section))
  assert.match(nlReview(a).body, /```\n[\s\S]*Failed pre-merge checks:\n- Title check:\nUse a shorter title\.[\s\S]*```/)
  const xa = run(a)
  exact(xa, NL_NOLIST('6324173896')); assert.ok(xa.why.includes('pipeline-reviews'))
  const fx1 = nl8(NL8_LINES, false)
  assert.ok(!/actionable comment/.test(nlReview(fx1).body))
  assert.match(nlReview(fx1).body, /```\n[\s\S]*Outside diff comments:[\s\S]*```/)
  assert.ok(!fx1.issueComments.some((c) => c.body.includes('pipeline-reviews')))
  merged(run(fx1))
  const b = nlBody(nl8(NL8_LINES, false), (x) => x.replace('\n\nAfter applying the fix', '\n\nFailed pre-merge checks:\n- Title check:\n\nAfter applying the fix'))
  const xb = run(b)
  exact(xb, NL_NOLIST('6323728603')); assert.ok(xb.why.includes('pipeline-reviews'))
})

test('NL-13 an inline comment with no answer line, above Minor or of another review makes rule A refuse a new-layout count line', () => {
  const fx0 = nl3()
  assert.ok(fx0.comments[1].body.startsWith(NL_NOTE)); merged(run(fx0))
  const a = nl3(); a.comments[1].body = NL_REPLY_976
  assert.ok(a.comments[1].body.startsWith('Fixed in 493238a.'))
  exact(run(a), nlWhy('6324173896', 'has an inline finding with no answer of the user'))
  const b = nl3(); assert.ok(b.comments[0].body.includes('</picture> Minor**'))
  b.comments[0].body = b.comments[0].body.replace('</picture> Minor**', '</picture> Major**')
  assert.ok(nlReview(b).body.includes('alt="Minor"'))
  exact(run(b), nlWhy('6324173896', 'has an inline comment above Minor or with no rank'))
  const c = nl3(); assert.equal(c.comments[0].pull_request_review_id, 6324173896)
  c.comments[0].pull_request_review_id = 6324173897
  exact(run(c), 'clean review: rule A: review 6324173896 says 1 inline comments and has 0')
})

test('NL-14 an outside-diff item ranked Major, or a count that differs from its items, is refused also when every item has its answer line', () => {
  merged(run(nl8()))
  const a = nlBody(nl8(), (b) => b.replace('alt="Minor"', 'alt="Major"'))
  const xa = run(a)
  exact(xa, nlWhy('6323728603', 'has an item above Minor or with no rank')); assert.ok(xa.why.includes('above Minor'))
  const b = nlBody(nl8(), (x) => x.replace('### Outside the diff (2)', '### Outside the diff (3)'))
  exact(run(b), nlWhy('6323728603', 'has an outside-diff block whose number of items differs from its summary'))
})

test('NL-R1-1 the real review 6321561610 (count line 2, two markers, two Minor inline comments) clears when the user answered both, and refuses a marker count that differs from N', () => {
  const two = () => { const fx = nl974(); fx.comments.forEach((c) => nlReply(fx, c.id, NL_NOTE + 'Not a defect: ' + c.id)); return fx }
  const fx0 = two()
  assert.deepEqual(fx0.comments.filter((c) => c.in_reply_to_id === null).map((c) => c.id), [4905651275, 4905651278])
  assert.equal(fx0.reviews[0].body.match(/<!-- actionable-inline:[0-9a-f]{64} -->/g).length, 2)
  merged(run(fx0))
  const marker = /\n<!-- actionable-inline:[0-9a-f]{64} -->(?=\n<!-- actionable-inline)/
  exact(run(nlBody(two(), (b) => b.replace(marker, ''))), NL_OUTSIDE('6321561610'))
  exact(run(nlBody(two(), (b) => b.replace('\n---\n', '\n<!-- actionable-inline:' + 'a'.repeat(64) + ' -->\n---\n'))), NL_OUTSIDE('6321561610'))
})

test('BA-17 bot-status.sh reads the items of a real review body, and a body it cannot read is one item with no rank', () => {
  const fx0 = () => fixture('nl-pr975-6323728603.json')
  const items = (fx) => lastJson(run(fx, { script: 'bot-status.sh' })).reviewItems
  assert.deepEqual(items(fx0()).map((i) => [i.item, i.rank]), [[0, 'Minor'], [1, 'Minor']])
  const major = fx0()
  const body = major.reviews[0].body
  const at = body.lastIndexOf('alt="Minor"')
  major.reviews[0].body = body.slice(0, at) + 'alt="Major"' + body.slice(at + 'alt="Minor"'.length)
  assert.ok(major.reviews[0].body.includes('alt="Major"'))
  assert.deepEqual(items(major).map((i) => [i.item, i.rank]), [[0, 'Minor'], [1, 'Major']])
  const free = fx0()
  free.reviews[0].body += '\nOne line of free text.\n'
  assert.ok(free.reviews[0].body.includes('One line of free text.'))
  assert.deepEqual(items(free).map((i) => [i.item, i.rank]), [[0, '']])
})
