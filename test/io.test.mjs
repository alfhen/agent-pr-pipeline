// Runs scripts/io.sh from a temp scripts/ folder with stub scripts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, cpSync, readFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const dir = mkdtempSync(join(tmpdir(), 'io-test-'))
mkdirSync(join(dir, 'scripts'))
copyFileSync(join(root, 'scripts/io.sh'), join(dir, 'scripts/io.sh'))
const stub = (name, body) => writeFileSync(join(dir, 'scripts', name), `#!/bin/bash\n${body}\n`)
stub('ok-stub.sh', 'echo "hello $1"')
stub('fail-stub.sh', 'echo "partial"; exit 65')
stub('err-stub.sh', 'echo "out"; echo "oops" >&2; exit 3')
stub('quiet-stub.sh', 'exit 0')
writeFileSync(join(dir, 'secret.sh'), 'echo escaped\n')

const io = (...args) => spawnSync('bash', [join(dir, 'scripts/io.sh'), ...args], { encoding: 'utf8', cwd: tmpdir() })

test('exit 0 prints the begin line, the output and the exit line', () => {
  const r = io('ok-stub.sh', 'world')
  assert.equal(r.status, 0)
  assert.equal(r.stdout, 'pipeline-io: begin\nhello world\npipeline-io: exit 0\n')
})

test('exit 65 is the last line and the exit code of io.sh', () => {
  const r = io('fail-stub.sh')
  assert.equal(r.status, 65)
  assert.equal(r.stdout.trim().split('\n').at(-1), 'pipeline-io: exit 65')
  assert.match(r.stdout, /partial/)
})

test('stderr of the script is part of the output', () => {
  const r = io('err-stub.sh')
  assert.equal(r.status, 3)
  assert.match(r.stdout, /out\noops\npipeline-io: exit 3/)
})

test('a script with no output gives only the two lines', () => {
  assert.equal(io('quiet-stub.sh').stdout, 'pipeline-io: begin\npipeline-io: exit 0\n')
})

test('a name with a slash, .., a bad shape or no file gives exit 64 and runs nothing', () => {
  for (const name of ['../secret.sh', 'a/b.sh', '..', 'secret.sh', 'missing.sh', 'Upper.sh', 'ok-stub.sh.bak', '']) {
    const r = io(name)
    assert.equal(r.status, 64, name)
    assert.doesNotMatch(r.stdout, /escaped|hello/, name)
    assert.match(r.stdout, /pipeline-io: exit 64\n$/, name)
  }
})

test('a batch runs every script in order, each between its own markers, and exits 0', () => {
  assert.equal(io('err-stub.sh').status, 3)
  const r = io('--batch', 'ok-stub.sh', 'a b', ';;', 'err-stub.sh', ';;', 'ok-stub.sh', 'z')
  assert.equal(r.status, 0)
  assert.deepEqual(r.stdout.trimEnd().split('\n'), [
    'pipeline-io: begin 1/3', 'hello a b', 'pipeline-io: exit 1/3 0',
    'pipeline-io: begin 2/3', 'out', 'oops', 'pipeline-io: exit 2/3 3',
    'pipeline-io: begin 3/3', 'hello z', 'pipeline-io: exit 3/3 0',
  ])
})

test('a batch of real role-files.sh steps gives each its own answer', () => {
  const t = mkdtempSync(join(tmpdir(), 'io-roles-'))
  cpSync(join(root, 'agents'), join(t, 'agents'), { recursive: true })
  const file = join(t, 'agents/goals-preflight.md')
  writeFileSync(file, readFileSync(file, 'utf8').replace(/^Role files of release .*$/m, 'Role files of release 9.9.9.'))
  const r = spawnSync('bash', [join(root, 'scripts/io.sh'), '--batch', 'role-files.sh', t, root, ';;', 'role-files.sh', join(t, 'missing'), root], { encoding: 'utf8', cwd: tmpdir() })
  assert.equal(r.status, 0)
  const parts = r.stdout.split(/^pipeline-io: begin \d\/2\n/m).slice(1).map(p => /^([\s\S]*)pipeline-io: exit \d\/2 (\d+)\n$/.exec(p).slice(1))
  assert.equal(parts.length, 2)
  assert.equal(parts[0][0].trim(), 'ROLES SAME')
  assert.equal(parts[0][1], '0')
  assert.ok(parts[1][0].startsWith('ROLES MISSING '), parts[1][0])
  assert.equal(parts[1][1], '0')
})

test('a bad step runs none of the scripts and exits 64', () => {
  const marker = join(dir, 'marker')
  stub('mark-stub.sh', `echo hello > "${marker}"`)
  const good = ['mark-stub.sh', ';;', 'ok-stub.sh']
  const ran = () => existsSync(marker)
  assert.equal(io('--batch', ...good).status, 0)
  assert.ok(ran())
  for (const bad of [['missing.sh'], ['../secret.sh'], ['Upper.sh'], ['io.sh'], []]) {
    rmSync(marker, { force: true })
    const r = io('--batch', 'mark-stub.sh', ';;', ...bad)
    assert.equal(r.status, 64, bad.join(' '))
    assert.ok(!ran(), `${bad.join(' ')}: the first script ran`)
    assert.doesNotMatch(r.stdout, /hello|escaped/)
  }
  rmSync(marker, { force: true })
  const middle = io('--batch', 'mark-stub.sh', ';;', ';;', 'ok-stub.sh')
  assert.equal(middle.status, 64)
  assert.ok(!ran())
  assert.equal(io('--batch', ';;', 'mark-stub.sh').status, 64)
  assert.equal(io('--batch').status, 64)
  assert.ok(!ran())
})
