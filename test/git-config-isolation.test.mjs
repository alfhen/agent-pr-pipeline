// The tests of cloud-setup, routine-guard and land must not depend on the git config of the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const FILES = ['test/cloud-setup.test.mjs', 'test/routine-guard.test.mjs', 'test/land.test.mjs']
const SIGN = '[user]\n\tname = x\n\temail = x@x\n[commit]\n\tgpgsign = true\n[tag]\n\tgpgsign = true\n[gpg]\n\tprogram = false\n'

const childEnv = (extra) => {
  const e = { ...process.env, ...extra }
  // Under the parent runner a child that inherits this exits 0 even when its tests fail.
  delete e.NODE_TEST_CONTEXT
  for (const k of ['GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL']) delete e[k]
  return e
}
const count = (out, name) => { const m = out.match(new RegExp(`^# ${name} (\\d+)`, 'm')); return m ? Number(m[1]) : null }

const run = (extraEnv) => {
  const r = spawnSync('node', ['--test', '--test-reporter=tap', ...FILES], { cwd: root, env: childEnv(extraEnv), encoding: 'utf8', maxBuffer: 1 << 28 })
  return { out: r.stdout + r.stderr, status: r.status }
}

test('the three test files pass with a global git config that signs each commit with a failing command', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'git-config-isolation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = join(dir, 'sign.gitconfig')
  writeFileSync(cfg, SIGN)
  const env = childEnv({ GIT_CONFIG_GLOBAL: cfg, GIT_CONFIG_NOSYSTEM: '1' })
  const repo = join(dir, 'repo')
  assert.equal(spawnSync('git', ['init', '-q', '-b', 'main', repo], { env, encoding: 'utf8' }).status, 0)
  const c = spawnSync('git', ['commit', '--allow-empty', '-q', '-m', 'x'], { cwd: repo, env, encoding: 'utf8' })
  assert.notEqual(c.status, 0, 'the signing config makes a commit fail')

  const r = run({ GIT_CONFIG_GLOBAL: cfg })
  assert.ok(count(r.out, 'tests') > 0, r.out.slice(-2000))
  assert.equal(count(r.out, 'fail'), 0, r.out.slice(-4000))
})

test('the three test files pass with a system git config that signs each commit with a failing command', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'git-config-isolation-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const cfg = join(dir, 'sign.gitconfig')
  writeFileSync(cfg, SIGN)
  const env = childEnv({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: cfg })
  const repo = join(dir, 'repo')
  assert.equal(spawnSync('git', ['init', '-q', '-b', 'main', repo], { env, encoding: 'utf8' }).status, 0)
  const c = spawnSync('git', ['commit', '--allow-empty', '-q', '-m', 'x'], { cwd: repo, env, encoding: 'utf8' })
  assert.notEqual(c.status, 0, 'the system signing config makes a commit fail')

  const r = run({ GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: cfg })
  assert.ok(count(r.out, 'tests') > 0, r.out.slice(-2000))
  assert.equal(count(r.out, 'fail'), 0, r.out.slice(-4000))
})
