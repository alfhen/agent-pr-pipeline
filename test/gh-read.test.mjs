// scripts/gh-read.sh: a read of the GitHub API that is tried again after a transient failure. A counting stub gh fails a named call of
// a path and delegates the rest to test/fake-gh.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync, chmodSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const S = 'a'.repeat(40)
const P = 'repos__o__r'
const PULL = `${P}__pulls__7`
const CHECKS = `${P}__commits__${S}__check-runs`
const PRC = `${P}__issues__7__comments`
const REQ = '@coderabbitai full review'
const put = (fx, name, v) => writeFileSync(join(fx, name), typeof v === 'string' ? v : JSON.stringify(v))
const iso = (min) => new Date(Date.now() - min * 60000).toISOString().replace(/\.\d+Z$/, 'Z')

// STUB_FAILS holds lines "<path>|<call number or all>|<message>". The path is the first argument that names a repos/ path or user,
// without its query. Each call is counted in <STUB_DIR>/calls as "<n> <path>".
const STUB = `#!/bin/bash
p=
for a in "$@"; do case $a in repos/*|user) p=\${a%%\\?*}; break ;; esac; done
k=\${p//\\//_}
n=$(( $(cat "$STUB_DIR/n.$k" 2>/dev/null || echo 0) + 1 )); echo $n > "$STUB_DIR/n.$k"
echo "$n $p" >> "$STUB_DIR/calls"
while IFS='|' read -r fp fn fm; do
  [ -n "$fp" ] && [ "$fp" = "$p" ] && { [ "$fn" = all ] || [ "$fn" = "$n" ]; } && { printf '%s\\n' "$fm" >&2; exit 1; }
done <<<"$STUB_FAILS"
exec "$STUB_FAKE" "$@"
`

const base = () => {
  const dir = mkdtempSync(join(tmpdir(), 'gh-read-'))
  const bin = join(dir, 'bin'); const fx = join(dir, 'fx')
  mkdirSync(bin); mkdirSync(fx)
  writeFileSync(join(bin, 'gh'), STUB); chmodSync(join(bin, 'gh'), 0o755)
  copyFileSync(join(root, 'test/fake-gh'), join(dir, 'fake')); chmodSync(join(dir, 'fake'), 0o755)
  writeFileSync(join(dir, 'calls'), '')
  return { dir, bin, fx, log: join(dir, 'log') }
}
const env = (s, fails, extra = {}) => ({ ...process.env, PATH: `${s.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: s.fx, FAKE_GH_LOG: s.log, PIPELINE_TEST_FAST: '1',
  STUB_DIR: s.dir, STUB_FAKE: join(s.dir, 'fake'), STUB_FAILS: fails.map((f) => f.join('|')).join('\n'), ...extra })
const count = (s, path) => readFileSync(join(s.dir, 'calls'), 'utf8').split('\n').filter((l) => l.endsWith(` ${path}`)).length
const fakeLog = (s) => (existsSync(s.log) ? readFileSync(s.log, 'utf8').split('\n').filter(Boolean) : [])

// A request-review.sh setup like the one of request-review.test.mjs: no request yet, a run of the bot appears after the POST.
const reviewSetup = () => {
  const s = base()
  put(s.fx, `${PULL}.json`, { merged: false, mergeable: true, head: { sha: S, ref: 'feat/x' } })
  put(s.fx, 'user.json', { login: 'alfhen' })
  put(s.fx, `${P}__commits__${S}__check-suites.json`, { check_suites: [{ created_at: iso(120) }] })
  put(s.fx, `${CHECKS}.json`, { check_runs: [{ id: 1, name: 'ci', app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success', started_at: iso(100), output: { title: 'ok', summary: '' } }] })
  put(s.fx, `${PRC}.json`, [])
  put(s.fx, `${P}__issues__comments.json`, [])
  const posted = { id: 9000, user: { login: 'alfhen' }, body: REQ, created_at: new Date(Date.now() - 30000).toISOString().replace(/\.\d+Z$/, 'Z') }
  put(s.fx, `${PRC}.POST.json`, posted)
  put(s.fx, 'runs-after.json', { check_runs: [{ id: 5151, name: 'CodeRabbit', app: { slug: 'coderabbitai' }, status: 'completed', conclusion: 'success',
    started_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), output: { title: 'Finished', summary: 'Result: Success - Review completed' } }] })
  put(s.fx, 'comments-after.json', [posted])
  put(s.fx, `${PRC}.POST.then`, `runs-after.json ${CHECKS}.json\ncomments-after.json ${PRC}.json\ncomments-after.json ${P}__issues__comments.json\n`)
  return s
}
const review = (s, fails) => {
  const r = spawnSync('bash', [join(root, 'scripts/request-review.sh'), 'o/r', '7', S], { env: env(s, fails), encoding: 'utf8' })
  const lines = r.stdout.split('\n').filter(Boolean)
  return { code: r.status, out: r.stdout + r.stderr, lines, last: lines[lines.length - 1] ?? '' }
}
const CR = `repos/o/r/commits/${S}/check-runs`
const NO_READ = 'NO REVIEW #7: cannot read the check runs'

test('a read that fails once with error connecting is retried and succeeds', () => {
  const s = reviewSetup()
  const r = review(s, [[CR, '1', 'error connecting to api.github.com']])
  assert.equal(r.code, 0, r.out)
  assert.ok(r.lines.some((l) => l.startsWith('REVIEWED #7 run')), r.out)
  assert.ok(!r.lines.some((l) => l.startsWith('NO REVIEW')), r.out)
  assert.equal(fakeLog(s).filter((l) => l.startsWith('POST /repos/o/r/issues/7/comments')).length, 1)
  assert.equal(count(s, CR), 2)
})

test('a read that fails with HTTP 404 is not retried', () => {
  const s = reviewSetup()
  const r = review(s, [[CR, 'all', 'gh: Not Found (HTTP 404)']])
  assert.equal(r.code, 1)
  assert.equal(r.last, NO_READ)
  assert.equal(count(s, CR), 1)
})

test('a read that fails with HTTP 404 and the word timeout is not retried', () => {
  const s = reviewSetup()
  const r = review(s, [[CR, 'all', 'gh: Not Found (HTTP 404) after timeout']])
  assert.equal(r.code, 1)
  assert.equal(r.last, NO_READ)
  assert.equal(count(s, CR), 1)
})

test('a read that fails 3 times with HTTP 502 ends NO REVIEW after exactly 3 calls', () => {
  const s = reviewSetup()
  const r = review(s, [[CR, 'all', 'gh: Bad Gateway (HTTP 502)']])
  assert.equal(r.code, 1)
  assert.equal(r.last, NO_READ)
  assert.equal(count(s, CR), 3)
})

test('a write that fails with HTTP 502 is sent once', () => {
  const s = reviewSetup()
  put(s.fx, `${PRC}.POST.error`, 'gh: Server Error (HTTP 502)')
  const r = review(s, [])
  assert.equal(r.code, 1)
  assert.equal(r.last, 'NO REVIEW #7: cannot post the request')
  assert.equal(fakeLog(s).filter((l) => l.startsWith('POST /repos/o/r/issues/7/comments')).length, 1)
})

const sourced = (s, fails, args, extra = {}) => spawnSync('bash', ['-c', `source scripts/gh-read.sh; gh_read ${args}`],
  { cwd: root, env: env(s, fails, extra), encoding: 'utf8' })

test('gh_read -X POST <path> exits 2 with a line that names the method and calls nothing', () => {
  const s = base()
  const r = sourced(s, [], '-X POST repos/o/r')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /POST/)
  assert.equal(count(s, 'repos/o/r'), 0)
})

test('gh_read <path> -f a=b exits 2 with a line that names the flag and calls nothing', () => {
  const s = base()
  const r = sourced(s, [], 'repos/o/r -f a=b')
  assert.equal(r.status, 2)
  assert.match(r.stderr, /-f\b/)
  assert.equal(count(s, 'repos/o/r'), 0)
})

test('gh_read refuses every form that makes gh api send a request other than GET and accepts the GET forms', () => {
  const refused = ['-X POST', '-XPOST', '-X=POST', '--method=POST', '--method POST', '-X post', '--method=patch', '-X DELETE', '-X PUT', '-iXPOST',
    '-f a=b', '-fa=b', '-f=a=b', '-F a=b', '-Fa=b', '-F=a=b', '--field a=b', '--field=a=b', '--raw-field a=b', '--raw-field=a=b', '--input f.json', '--input=f.json']
  for (const a of refused) {
    const s = base()
    const r = sourced(s, [], `repos/o/r ${a}`)
    assert.equal(r.status, 2, a)
    assert.equal(count(s, 'repos/o/r'), 0, a)
    const want = /^(-X|--method)|^-iX/.test(a) ? /POST|PATCH|DELETE|PUT/i : /-f|-F|--field|--raw-field|--input/
    assert.match(r.stderr, want, a)
  }
  for (const a of ['-X GET', '-XGET', '-X=GET', '--method=get', '--method GET']) {
    const s = base(); put(s.fx, `${P}.json`, { ok: 1 })
    const r = sourced(s, [], `repos/o/r ${a}`)
    assert.equal(r.status, 0, `${a} ${r.stderr}`)
    assert.equal(count(s, 'repos/o/r'), 1, a)
  }
})

test('gh_read retries only the transient texts and a 4xx status is final', () => {
  const tries = { 'error connecting to api.github.com': 3, 'read: connection reset by peer': 3, 'net/http: TLS handshake timeout': 3, 'dial tcp: i/o timeout': 3,
    'unexpected EOF': 3, 'gh: Server Error (HTTP 500)': 3, 'gh: Bad Gateway (HTTP 502)': 3, 'HTTP 503': 3, 'HTTP 504': 3, 'HTTP 501': 1,
    'gh: Not Found (HTTP 404)': 1, 'HTTP 422': 1, 'HTTP 403': 1, 'gh: Not Found (HTTP 404) after timeout': 1, 'HTTP 422 connection reset': 1, boom: 1 }
  for (const [m, n] of Object.entries(tries)) {
    const s = base()
    sourced(s, [['repos/o/r', 'all', m]], 'repos/o/r')
    assert.equal(count(s, 'repos/o/r'), n, m)
  }
})

test('gh_read passes the arguments after the word api once and prints the answer', () => {
  const s = base(); put(s.fx, `${PULL}.json`, { head: { sha: S } })
  const r = sourced(s, [], 'repos/o/r/pulls/7 --jq .head.sha')
  assert.equal(r.status, 0, r.stderr)
  assert.equal(r.stdout, `${S}\n`)
  assert.deepEqual(fakeLog(s), ['GET /repos/o/r/pulls/7'])
})

test('a stub that prints one page and exits 1 on all 3 tries gives no stdout and the last exit code', () => {
  const s = base()
  writeFileSync(join(s.bin, 'gh'), '#!/bin/bash\nn=$(( $(cat "$STUB_DIR/n" 2>/dev/null || echo 0) + 1 )); echo $n > "$STUB_DIR/n"\necho \'[{"page":1}]\'\necho "try $n (HTTP 502)" >&2; exit $((10 + n))\n')
  const r = sourced(s, [], '--paginate repos/o/r/pulls/7/files')
  assert.equal(r.stdout, '')
  assert.equal(r.status, 13)
  assert.equal(readFileSync(join(s.dir, 'n'), 'utf8').trim(), '3')
  assert.match(r.stderr, /try 3 \(HTTP 502\)/)
  writeFileSync(join(s.dir, 'n'), '')
  writeFileSync(join(s.bin, 'gh'), '#!/bin/bash\nn=$(( $(cat "$STUB_DIR/n" 2>/dev/null || echo 0) + 1 )); echo $n > "$STUB_DIR/n"\necho \'[{"page":1}]\'\n[ "$n" = 3 ] && exit 0\necho "try $n (HTTP 502)" >&2; exit 1\n')
  const ok = sourced(s, [], '--paginate repos/o/r/pulls/7/files')
  assert.equal(ok.status, 0)
  assert.equal(ok.stdout, '[{"page":1}]\n')
})

test('a paginated read that fails with HTTP 502 on stderr is tried 3 times when a page on stdout holds HTTP 404', () => {
  const s = base()
  writeFileSync(join(s.bin, 'gh'), '#!/bin/bash\necho x >> "$STUB_DIR/log"\necho \'[{"body":"the call got HTTP 404 here"}]\'\necho "gh: Bad Gateway (HTTP 502)" >&2; exit 1\n')
  const r = sourced(s, [], '--paginate repos/o/r/issues/7/comments')
  assert.equal(r.status, 1)
  assert.equal(readFileSync(join(s.dir, 'log'), 'utf8').split('\n').filter(Boolean).length, 3)
})

test('a failed read with a body on stdout and the error on stderr keeps both in the printed line', () => {
  const s = base()
  writeFileSync(join(s.bin, 'gh'), '#!/bin/bash\necho \'{"message":"Not Found"}\'\necho "gh: Not Found (HTTP 404)" >&2\nexit 1\n')
  const e = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, PIPELINE_TEST_FAST: '1' }
  const f = spawnSync('bash', [join(root, 'scripts/pr-files.sh'), 'o/r', '7'], { env: e, encoding: 'utf8' })
  assert.equal(f.status, 1)
  assert.equal(f.stderr.trim(), 'cannot list the changed files ({"message":"Not Found"} gh: Not Found (HTTP 404))')
  const g = spawnSync('bash', [join(root, 'scripts/gate-files.sh'), 'o/r', '7'], { env: e, encoding: 'utf8' })
  assert.equal(g.status, 3)
  assert.equal(g.stdout.trim(), 'GATE ERROR #7: cannot read the default branch ({"message":"Not Found"} gh: Not Found (HTTP 404))')
})

// merge-pr.sh --auto with the gate in front, on the fixtures of gate.test.mjs.
const mergeSetup = () => {
  const s = base()
  const FX = join(root, 'test/fixtures/gate')
  put(s.fx, `${P}.json`, { default_branch: 'main' })
  copyFileSync(join(FX, 'pipeline.json'), join(s.fx, `${P}__contents__.github__pipeline.json.json`))
  for (const f of readdirSync(join(FX, 'files')).filter((n) => n.startsWith('clean.'))) copyFileSync(join(FX, 'files', f), join(s.fx, `${PULL}__files.${f.split('.')[1]}.json`))
  const pull = (merged) => ({ merged, mergeable: true, head: { sha: S, ref: 'feat/x', repo: { full_name: 'o/r' } } })
  put(s.fx, `${PULL}.json`, pull(false)); put(s.fx, 'pull-merged.json', pull(true))
  put(s.fx, `${PULL}__merge.PUT.then`, `pull-merged.json ${PULL}.json\n`)
  put(s.fx, `${PULL}__merge.PUT.json`, { merged: true })
  put(s.fx, `${CHECKS}.json`, { check_runs: [{ name: 'ci', status: 'completed', conclusion: 'success', app: { slug: 'github-actions' } },
    { name: 'gitar', status: 'completed', conclusion: 'success', app: { slug: 'gitar-bot' } }] })
  put(s.fx, 'user.json', { login: 'alfhen' })
  put(s.fx, `${PRC}.json`, [])
  put(s.fx, `${P}__commits__${S}__check-suites.json`, { total_count: 0, check_suites: [] })
  put(s.fx, `${P}__commits__${S}__status.json`, { state: 'success', statuses: [] })
  put(s.fx, `${PULL}__reviews.json`, [{ id: 1, user: { login: 'gitar-bot[bot]' }, state: 'APPROVED', body: '', commit_id: S, submitted_at: '2026-01-01T10:00:00Z' }])
  put(s.fx, `${PULL}__comments.json`, [])
  return s
}
const merge = (s, fails) => {
  const e = env(s, fails, { CLAUDECODE: '1' })
  const r = spawnSync('bash', [join(root, 'scripts/merge-pr.sh'), '--auto', 'o/r', '7', S, 'feat/x'], { env: e, encoding: 'utf8' })
  return { code: r.status, out: r.stdout + r.stderr, merges: fakeLog(s).filter((l) => /^PUT \/repos\/o\/r\/pulls\/7\/merge/.test(l)).length }
}

test('merge-pr --auto still merges when the first read of repos/<repo> of gate-files.sh fails once', () => {
  const s = mergeSetup()
  const r = merge(s, [['repos/o/r', '1', 'gh: Bad Gateway (HTTP 502)']])
  assert.equal(r.code, 0, r.out)
  assert.equal(r.merges, 1)
  assert.equal(count(s, 'repos/o/r'), 2)
})

test('merge-pr --auto still merges when the files read of pr-files.sh fails once', () => {
  const s = mergeSetup()
  const r = merge(s, [['repos/o/r/pulls/7/files', '1', 'error connecting to api.github.com']])
  assert.equal(r.code, 0, r.out)
  assert.equal(r.merges, 1)
  assert.equal(count(s, 'repos/o/r/pulls/7/files'), 3) // one failed try, then the gate read and the bot-files read
})

test('no gh api read is left outside gh_read in the land-path scripts, except the named single writes', () => {
  const files = ['land-wave', 'request-review', 'bot-status', 'merge-pr', 'merge-wave', 'gate-files', 'pr-files']
  for (const f of files) {
    const src = readFileSync(join(root, `scripts/${f}.sh`), 'utf8')
    assert.match(src, /gh-read\.sh/, `${f}.sh does not source gh-read.sh`)
    const bad = src.split('\n').filter((l) => !/^\s*#/.test(l) && /(^|[^_\w])gh api/.test(l) && !/gh api -X (POST|PUT|DELETE) /.test(l))
    assert.deepEqual(bad, [], `scripts/${f}.sh reads with gh api`)
  }
  assert.doesNotMatch(readFileSync(join(root, 'scripts/gh-read.sh'), 'utf8'), /gh (pr|issue)/)
})

test('no script or test calls gh_read with the word api', () => {
  for (const dir of ['scripts', 'test']) {
    for (const f of readdirSync(join(root, dir)).filter((n) => /\.(sh|mjs)$/.test(n) && n !== 'gh-read.test.mjs')) {
      assert.doesNotMatch(readFileSync(join(root, dir, f), 'utf8'), /gh_read\s+api(\s|$)/, `${dir}/${f}`)
    }
  }
})

test('with PIPELINE_TEST_FAST=1 a failed read does not wait', () => {
  const s = base(); const t = Date.now()
  const r = sourced(s, [['repos/o/r', 'all', 'gh: Bad Gateway (HTTP 502)']], 'repos/o/r')
  assert.equal(r.status, 1)
  assert.equal(count(s, 'repos/o/r'), 3)
  assert.ok(Date.now() - t < 5000)
})

test('a read whose output copy fails returns nonzero', () => {
  const s = base(); put(s.fx, 'repos__o__r.json', { a: 1 })
  assert.equal(sourced(s, [], 'repos/o/r').status, 0)
  // A FIFO with no reader makes the write fail with EPIPE. A closed fd 1 does not: on Linux the temp file of gh_read takes fd 1.
  // exec, not a redirection on the call: bash keeps a saved copy of fd 3 for a call redirection, and that copy is a reader.
  const fifo = join(s.dir, 'fifo'); spawnSync('mkfifo', [fifo])
  const cmd = `source scripts/gh-read.sh; exec 3<>${fifo} >${fifo} 3>&-; gh_read repos/o/r 2>/dev/null`
  assert.notEqual(spawnSync('bash', ['-c', cmd], { cwd: root, env: env(s, []), encoding: 'utf8' }).status, 0)
})
