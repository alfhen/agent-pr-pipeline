// Large output of io.sh: the answer stays under the Bash tool's inline limit and the full text goes to a file in the given temp folder.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, readFileSync, readdirSync, chmodSync, accessSync, constants } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const LIMIT = Number(/^IO_LIMIT=(\d+)$/m.exec(readFileSync(join(root, 'scripts/io.sh'), 'utf8'))[1])
const INLINE_MAX = 30000

const scripts = mkdtempSync(join(tmpdir(), 'io-large-scripts-'))
copyFileSync(join(root, 'scripts/io.sh'), join(scripts, 'io.sh'))
const stub = (name, body) => writeFileSync(join(scripts, name), `#!/bin/bash\n${body}\n`)
const letters = (n, ch) => `head -c ${n} /dev/zero | tr '\\0' ${ch}`
stub('at-limit.sh', letters(LIMIT, 'a'))
stub('over-limit.sh', letters(LIMIT + 1, 'a'))
stub('big-err.sh', `${letters(100000, 'b')}; echo; echo "the stderr line" >&2; exit 3`)
stub('big-a.sh', letters(100000, 'a'))
stub('big-b.sh', letters(100000, 'b'))
stub('big-ok.sh', letters(100000, 'c'))
stub('small.sh', 'printf "0123456789"')

const fresh = prefix => mkdtempSync(join(tmpdir(), prefix))
const env = tmp => ({ PATH: process.env.PATH, HOME: fresh('io-large-home-'), ...(tmp === undefined ? {} : { PIPELINE_IO_TMP: tmp }) })
const run = (script, tmp, cwd = fresh('io-large-cwd-')) => spawnSync('bash', [join(scripts, 'io.sh'), script], { encoding: 'utf8', cwd, env: env(tmp) })
const pathOf = stdout => /saved at (\S+)\n/.exec(stdout)[1]

test('the limit leaves room for the marker lines under the inline limit of the Bash tool', () => {
  const T = fresh('io-large-t-')
  const r = run('at-limit.sh', T)
  assert.ok(r.stdout.length <= INLINE_MAX, String(r.stdout.length))
})

test('output at the limit comes back inline and writes no file', () => {
  const T = fresh('io-large-t-')
  const r = run('at-limit.sh', T)
  assert.equal(r.stdout, `pipeline-io: begin\n${'a'.repeat(LIMIT)}\npipeline-io: exit 0\n`)
  assert.deepEqual(readdirSync(T), [])
})

test('output one byte over the limit takes the large path', () => {
  const T = fresh('io-large-t-')
  const r = run('over-limit.sh', T)
  assert.ok(r.stdout.startsWith('pipeline-io: begin\npipeline-io: large output'))
  assert.ok(!r.stdout.includes('aaaa'))
  assert.ok(r.stdout.endsWith('pipeline-io: exit 0\n'))
  assert.equal(readFileSync(pathOf(r.stdout), 'utf8'), 'a'.repeat(LIMIT + 1) + '\n')
})

test('a 100 KB output keeps its exit code and comes back byte for byte, with stderr, from the named file', () => {
  const T = fresh('io-large-t-')
  const r = run('big-err.sh', T)
  assert.equal(r.status, 3)
  assert.ok(r.stdout.length < LIMIT)
  assert.ok(r.stdout.startsWith('pipeline-io: begin\n'))
  assert.ok(r.stdout.endsWith('\npipeline-io: exit 3\n'))
  const inline = spawnSync('bash', ['-c', `bash ${join(scripts, 'big-err.sh')} 2>&1`], { encoding: 'utf8' }).stdout
  assert.equal(readFileSync(pathOf(r.stdout), 'utf8').replace(/\n+$/, ''), inline.replace(/\n+$/, ''))
  assert.match(readFileSync(pathOf(r.stdout), 'utf8'), /the stderr line/)
})

test('the file is inside the given temp folder and nothing else is written', () => {
  const T = fresh('io-large-t-')
  const home = fresh('io-large-home-')
  const cwd = fresh('io-large-cwd-')
  const before = readdirSync(scripts).sort()
  const r = spawnSync('bash', [join(scripts, 'io.sh'), 'big-ok.sh'], { encoding: 'utf8', cwd, env: { PATH: process.env.PATH, HOME: home, PIPELINE_IO_TMP: T } })
  const file = resolve(pathOf(r.stdout))
  assert.ok(file.startsWith(resolve(T) + '/'), file)
  assert.deepEqual(readdirSync(home), [])
  assert.deepEqual(readdirSync(cwd), [])
  assert.deepEqual(readdirSync(scripts).sort(), before)
})

test('two large outputs at the same time get two files that each hold their own output', async () => {
  const T = fresh('io-large-t-')
  const go = script => new Promise(done => {
    const p = spawn('bash', [join(scripts, 'io.sh'), script], { env: env(T), cwd: fresh('io-large-cwd-') })
    let out = ''
    p.stdout.on('data', d => { out += d })
    p.on('close', () => done(out))
  })
  const [a, b] = await Promise.all([go('big-a.sh'), go('big-b.sh')])
  assert.notEqual(pathOf(a), pathOf(b))
  assert.equal(readFileSync(pathOf(a), 'utf8'), 'a'.repeat(100000) + '\n')
  assert.equal(readFileSync(pathOf(b), 'utf8'), 'b'.repeat(100000) + '\n')
})

test('an output file that cannot be written is a failure, never exit 0 and never a fallback folder', () => {
  const ro = fresh('io-large-ro-')
  chmodSync(ro, 0o500)
  let writable = true
  try { accessSync(ro, constants.W_OK); writable = true } catch { writable = false }
  const sysBefore = readdirSync(tmpdir()).filter(f => f.startsWith('io-large.'))
  const home = fresh('io-large-home-')
  const cwd = fresh('io-large-cwd-')
  const cases = [['missing folder', join(fresh('io-large-t-'), 'nope')], ['unset', undefined]]
  if (!writable) cases.push(['read-only folder', ro])
  for (const [name, tmp] of cases) {
    const r = spawnSync('bash', [join(scripts, 'io.sh'), 'big-ok.sh'], { encoding: 'utf8', cwd, env: { PATH: process.env.PATH, HOME: home, ...(tmp === undefined ? {} : { PIPELINE_IO_TMP: tmp }) } })
    assert.ok(r.stdout.length < LIMIT, name)
    const last = r.stdout.trimEnd().split('\n').pop()
    assert.match(last, /^pipeline-io: exit [1-9]\d*$/, name)
    assert.notEqual(r.status, 0, name)
    assert.match(r.stdout, /could not write the output file/, name)
    const small = spawnSync('bash', [join(scripts, 'io.sh'), 'small.sh'], { encoding: 'utf8', cwd, env: { PATH: process.env.PATH, HOME: home, ...(tmp === undefined ? {} : { PIPELINE_IO_TMP: tmp }) } })
    assert.equal(small.stdout, 'pipeline-io: begin\n0123456789\npipeline-io: exit 0\n', name)
  }
  assert.deepEqual(readdirSync(home), [])
  assert.deepEqual(readdirSync(cwd), [])
  assert.deepEqual(readdirSync(tmpdir()).filter(f => f.startsWith('io-large.')), sysBefore)
  if (writable) console.log('skipped the read-only case: the folder stays writable for this user')
})

// The batch form: bot-status.sh may print BATCH_STATUS and the other scripts share BATCH_OTHERS equally.
const batchLimit = name => Number(new RegExp(`^${name}=(\\d+)$`, 'm').exec(readFileSync(join(root, 'scripts/io.sh'), 'utf8'))[1])
const STATUS_SHARE = batchLimit('BATCH_STATUS_LIMIT')
const OTHERS_SHARE = batchLimit('BATCH_OTHERS_LIMIT')
test('the two batch limits are 12500 bytes each', () => {
  assert.equal(STATUS_SHARE, 12500)
  assert.equal(OTHERS_SHARE, 12500)
})
const bytes = (name, body) => stub(name, body)
const batch = (tmp, steps) => {
  const args = steps.flatMap((s, i) => (i ? [';;'] : []).concat(s))
  return spawnSync('bash', [join(scripts, 'io.sh'), '--batch', ...args], { encoding: 'utf8', cwd: fresh('io-large-cwd-'), env: env(tmp) })
}
// The parts of a batch answer, each as { code, body }.
const partsOf = stdout => stdout.split(/^pipeline-io: begin \d+\/\d+\n/m).slice(1).map(p => { const m = /^([\s\S]*?)pipeline-io: exit \d+\/\d+ (\d+)\n$/.exec(p); return { body: m[1], code: Number(m[2]) } })

test('two scripts that each print 20000 bytes give two files with their own full output, and the answer stays small', () => {
  bytes('twenty-a.sh', letters(20000, 'a'))
  bytes('twenty-b.sh', `${letters(20000, 'b')}; exit 3`)
  const T = fresh('io-large-t-')
  const r = batch(T, [['twenty-a.sh'], ['twenty-b.sh']])
  assert.ok(r.stdout.length < 25000, String(r.stdout.length))
  const parts = partsOf(r.stdout)
  assert.deepEqual(parts.map(p => p.code), [0, 3])
  const paths = parts.map(p => {
    assert.match(p.body, /^pipeline-io: large output, 20000 bytes, saved at \S+\n$/)
    return pathOf(p.body)
  })
  assert.notEqual(paths[0], paths[1])
  for (const p of paths) assert.ok(resolve(p).startsWith(resolve(T) + '/'), p)
  assert.equal(readFileSync(paths[0], 'utf8'), 'a'.repeat(20000) + '\n')
  assert.equal(readFileSync(paths[1], 'utf8'), 'b'.repeat(20000) + '\n')
})

test('the share of a script that is not bot-status.sh in a batch of two is the half of the others limit', () => {
  const share = OTHERS_SHARE / 2
  bytes('share-in.sh', letters(share, 'a'))
  bytes('share-over.sh', letters(share + 1, 'a'))
  bytes('share-other.sh', 'printf "x"')
  const T = fresh('io-large-t-')
  const inline = partsOf(batch(T, [['share-in.sh'], ['share-other.sh']]).stdout)
  assert.equal(inline[0].body, 'a'.repeat(share) + '\n')
  assert.deepEqual(readdirSync(T), [])
  const over = partsOf(batch(T, [['share-over.sh'], ['share-other.sh']]).stdout)
  assert.match(over[0].body, new RegExp(`^pipeline-io: large output, ${share + 1} bytes, saved at `))
  assert.equal(over[1].body, 'x\n')
  assert.equal(readdirSync(T).length, 1)
})

// A status line in the key order of bot-status.sh, with n open threads whose ids have 10 digits and whose rank words have up to 20 letters.
const statusLine = n => JSON.stringify({
  head: 'a'.repeat(40), approvedBy: ['gitar-bot'], seenHead: ['gitar-bot'], openThreads: n, pending: [], reviewBodies: 0,
  threadRanks: Object.fromEntries(Array.from({ length: n }, (_, i) => [String(1000000000 + i), 'Minor'.padEnd(20, 'r')])), reviewIds: [], reviewItems: [], answered: [],
})

test('in a batch of four, the status line of 250 open threads stays inline and the others keep their share', () => {
  const line = statusLine(250)
  assert.equal(Object.keys(JSON.parse(line).threadRanks).length, 250)
  assert.ok(line.length > OTHERS_SHARE / 2, String(line.length))
  const share = Math.floor(OTHERS_SHARE / 3)
  const status = name => stub(name, `printf '%s\\n' '${line}'`)
  const others = ['three-a.sh', 'three-b.sh', 'three-c.sh']
  for (const o of others) bytes(o, letters(share, 'k'))
  status('bot-status.sh')
  const T = fresh('io-large-t-')
  const run4 = (names = ['bot-status.sh', ...others]) => batch(T, names.map(n => [n]))
  const ok = run4()
  assert.ok(ok.stdout.length <= INLINE_MAX, String(ok.stdout.length))
  assert.deepEqual(readdirSync(T), [])
  const parts = partsOf(ok.stdout)
  assert.equal(parts[0].body, line + '\n')
  for (const p of parts.slice(1)) assert.equal(p.body, 'k'.repeat(share) + '\n')

  bytes('three-c.sh', letters(share + 1, 'k'))
  const over = partsOf(run4().stdout)
  assert.equal(over[0].body, line + '\n')
  assert.match(over[3].body, /^pipeline-io: large output, /)
  assert.ok(over.slice(1, 3).every(p => p.body === 'k'.repeat(share) + '\n'))
  assert.equal(readdirSync(T).length, 1)
  bytes('three-c.sh', letters(share, 'k'))

  const T2 = fresh('io-large-t-')
  const status12500 = name => stub(name, `printf '%s' "$(head -c ${STATUS_SHARE} /dev/zero | tr '\\0' s)"`)
  status12500('bot-status.sh')
  assert.equal(partsOf(batch(T2, [['bot-status.sh'], ...others.map(n => [n])]).stdout)[0].body, 's'.repeat(STATUS_SHARE) + '\n')
  assert.deepEqual(readdirSync(T2), [])
  stub('bot-status.sh', `printf '%s' "$(head -c ${STATUS_SHARE + 1} /dev/zero | tr '\\0' s)"`)
  assert.match(partsOf(batch(T2, [['bot-status.sh'], ...others.map(n => [n])]).stdout)[0].body, /^pipeline-io: large output, 12501 bytes, saved at /)

  // The same line from a script with another name gets no large share.
  status('bot-state.sh')
  const T3 = fresh('io-large-t-')
  const renamed = partsOf(batch(T3, [['bot-state.sh'], ...others.map(n => [n])]).stdout)
  assert.match(renamed[0].body, /^pipeline-io: large output, \d+ bytes, saved at /)
  assert.ok(readFileSync(pathOf(renamed[0].body), 'utf8') === line + '\n')
})
