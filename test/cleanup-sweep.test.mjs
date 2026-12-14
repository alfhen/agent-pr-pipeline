// cleanup.sh sweep against real temporary git repos and worktrees, with test/fake-gh for GitHub. Every run sets AGENT_PR_PIPELINE_HOME to a
// temp folder, so nothing touches the real ~/.agent-pr-pipeline, and the repos are built in a temp folder, never in the checkout.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, copyFileSync, chmodSync, realpathSync, readdirSync, statSync, rmSync, renameSync, appendFileSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const DAY = 86400000
const OLD = '2020-01-01T00:00:00Z'
const GIT_ENV = {
  ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_AUTHOR_DATE: OLD, GIT_COMMITTER_DATE: OLD, PIPELINE_TEST_FAST: '1',
}
// A caller's repository variables would point every git command of the tests at the caller's repo.
for (const n of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR']) delete GIT_ENV[n]
const REAL_GIT = spawnSync('which', ['git'], { encoding: 'utf8' }).stdout.trim()
const dirs = []
process.on('exit', () => { for (const d of dirs) rmSync(d, { recursive: true, force: true }) })

const git = (cwd, args, env = {}) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', env: { ...GIT_ENV, ...env } })
  return { status: r.status, out: r.stdout.trim() }
}
const must = (cwd, ...args) => { const r = git(cwd, args); assert.equal(r.status, 0, args.join(' ')); return r.out }
const stamp = ms => {
  const d = new Date(Date.now() - ms); const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}`
}
const ageAll = (path, ms) => spawnSync('find', [path, '-exec', 'touch', '-h', '-t', stamp(ms), '{}', '+'])
const ageOne = (path, ms) => spawnSync('touch', ['-h', '-t', stamp(ms), path])
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const put = (t, name, v) => writeFileSync(join(t.fx, `${name}.json`), typeof v === 'string' ? v : JSON.stringify(v))
const MERGED = [{ state: 'closed', merged_at: '2020-01-02T00:00:00Z' }]
const OPEN = [{ state: 'open', merged_at: null }]

// The repo has two commits on main, both pushed to a bare origin whose configured URL is https://github.com/o/r.git (insteadOf sends the
// transfers to the local bare repo, so the configured URL is what the origin check reads). fx holds the GitHub fixtures.
const build = () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sweep-test-'))); dirs.push(dir)
  const t = { dir, repo: join(dir, 'repo'), bin: join(dir, 'bin'), fx: join(dir, 'fx'), home: join(dir, 'home'), hh: join(dir, 'hh'), origin: join(dir, 'origin.git'), log: join(dir, 'ghlog') }
  for (const d of [t.repo, t.bin, t.fx, t.home, t.hh]) mkdirSync(d)
  copyFileSync(join(root, 'test/fake-gh'), join(t.bin, 'gh')); chmodSync(join(t.bin, 'gh'), 0o755)
  must(dir, 'init', '-q', '--bare', t.origin)
  must(t.repo, 'init', '-q', '-b', 'main')
  must(t.repo, 'config', `url.${t.origin}.insteadOf`, 'https://github.com/o/r.git')
  must(t.repo, 'remote', 'add', 'origin', 'https://github.com/o/r.git')
  writeFileSync(join(t.repo, 'a.txt'), 'a\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'base')
  writeFileSync(join(t.repo, 'a.txt'), 'a2\n'); must(t.repo, 'commit', '-qam', 'second')
  must(t.repo, 'push', '-q', 'origin', 'main')
  t.mainSha = must(t.repo, 'rev-parse', 'main')
  t.baseSha = must(t.repo, 'rev-parse', 'main~1')
  put(t, 'repos__o__r', { default_branch: 'main' })
  put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  // GitHub knows a sha. o.pulls lists the PRs of the commit, o.compare is the compare status, o.search the open PRs the search finds, and
  // o.open and o.closed answer the head lookups of branch o.name for the owner o.owner.
  t.known = (sha, o = {}) => {
    put(t, `repos__o__r__commits__${sha}`, { sha })
    if (o.pulls2) { put(t, `repos__o__r__commits__${sha}__pulls.1`, o.pulls ?? []); put(t, `repos__o__r__commits__${sha}__pulls.2`, o.pulls2) } else put(t, `repos__o__r__commits__${sha}__pulls`, o.pulls ?? [])
    put(t, `repos__o__r__compare__main...${sha}`, { status: o.compare ?? 'diverged' })
    put(t, `search__issues@q=repo:o__r+is:pr+is:open+${sha}`, { incomplete_results: false, items: o.search ?? [] })
    if (o.name) t.lookup(o.name, o)
  }
  t.lookup = (name, o = {}) => {
    const owner = o.owner ?? 'o'
    put(t, `repos__o__r__pulls@state=open&head=${owner}:${name}`, o.open ?? [])
    put(t, `repos__o__r__pulls@state=closed&head=${owner}:${name}`, o.closed ?? [])
  }
  // o.addOnly stages only the case's own files, so a checked-out file that the attributes would re-encode keeps its stored blob.
  // A worktree under .claude/worktrees with one commit, pushed with an upstream, with every file and folder aged.
  t.wt = (name, o = {}) => {
    const path = join(t.repo, '.claude/worktrees', name)
    const branch = o.branch === undefined ? `worktree-${name}` : o.branch
    if (branch) must(t.repo, 'worktree', 'add', '-q', '-b', branch, path, o.from ?? 'main')
    else must(t.repo, 'worktree', 'add', '-q', '--detach', path, o.from ?? 'main')
    if (o.commit !== false) {
      writeFileSync(join(path, 'work'), 'work\n'); writeFileSync(join(path, `id-${name}`), `${name}\n`); must(path, 'add', ...(o.addOnly ? ['work', `id-${name}`] : ['.'])); must(path, 'commit', '-qm', `work ${name}`)
      if (branch && o.push !== false) must(path, 'push', '-q', '-u', 'origin', branch)
    }
    const sha = must(path, 'rev-parse', 'HEAD')
    ageAll(path, o.age ?? 2 * DAY)
    return { path, branch, sha, name }
  }
  // A worktree whose tip GitHub holds and lists one merged PR for.
  t.doneWt = (name, o = {}) => {
    const w = t.wt(name, o)
    t.known(w.sha, { pulls: MERGED, name: w.branch, ...o })
    return w
  }
  return t
}
// commit-tree needs a tree: build the one-file tree through a temporary index, so the main checkout is never changed.
const commitOn = (t, parent, text) => {
  const env = { GIT_INDEX_FILE: join(t.dir, `idx-${Math.random().toString(36).slice(2)}`) }
  assert.equal(git(t.repo, ['read-tree', parent], env).status, 0)
  writeFileSync(join(t.dir, 'blob.txt'), text)
  const h = must(t.repo, 'hash-object', '-w', join(t.dir, 'blob.txt'))
  assert.equal(git(t.repo, ['update-index', '--add', '--cacheinfo', `100644,${h},branch.txt`], env).status, 0)
  const tree = git(t.repo, ['write-tree'], env).out
  return must(t.repo, 'commit-tree', tree, '-p', parent, '-m', text)
}
// A branch with no worktree. By default it holds one commit of its own, is pushed with an upstream, and GitHub knows the tip.
const branch = (t, name, o = {}) => {
  const sha = o.at ?? commitOn(t, t.baseSha, name)
  must(t.repo, 'branch', name, sha)
  if (o.push !== false) must(t.repo, 'push', '-q', '-u', 'origin', name)
  if (o.known !== false) t.known(sha, { name, ...o })
  return sha
}

const run = (t, args, { cwd, env = {} } = {}) => {
  const r = spawnSync('bash', [join(root, 'scripts/cleanup.sh'), ...args], {
    cwd: cwd ?? t.dir, encoding: 'utf8',
    env: { ...GIT_ENV, PATH: `${env.PATHPRE ? env.PATHPRE + ':' : ''}${t.bin}:${process.env.PATH}`, FAKE_GH_FIXTURES: t.fx, FAKE_GH_LOG: t.log, HOME: t.hh, AGENT_PR_PIPELINE_HOME: t.home, ...env },
  })
  const out = r.stdout + r.stderr
  return { status: r.status, out, lines: out.split('\n').filter(Boolean) }
}
const sweep = (t, o = {}) => run(t, ['sweep', o.repo ?? 'o/r', o.folder ?? t.repo, ...(o.args ?? [])], o)
const branches = t => must(t.repo, 'branch', '--format=%(refname:short)').split('\n')
const worktreeList = t => must(t.repo, 'worktree', 'list')
const hasLine = (r, re) => r.lines.some(l => re.test(l))
const keptLine = (r, subject, why) => hasLine(r, new RegExp(`^KEPT ${esc(subject)} .*${esc(why)}`))
const assertKept = (r, subject, why) => assert.ok(keptLine(r, subject, why), `no "KEPT ${subject} ... ${why}" in:\n${r.out}`)
const assertRemoved = (r, subject) => assert.ok(hasLine(r, new RegExp(`^REMOVED ${esc(subject)}( |$)`)), `no "REMOVED ${subject}" in:\n${r.out}`)
// A done sibling that the same run removes, so a run that prints nothing cannot pass a test of a KEPT line.
const sibling = t => t.doneWt('wf_ok-1')
const assertSibling = (t, r, s) => { assertRemoved(r, s.path); assert.ok(!existsSync(s.path)) }

const dirty = w => {
  writeFileSync(join(w.path, 'work'), 'modified\n')
  writeFileSync(join(w.path, 'new.txt'), 'UNIQUE-MARKER-123\n')
  writeFileSync(join(w.path, 'bin.dat'), Buffer.from([0, 1, 2, 255, 0, 254, 7]))
  ageAll(w.path, 8 * DAY)
}
const archived = t => { const d = join(t.home, 'archive/o-r'); return existsSync(d) ? readdirSync(d).map(f => join(d, f)) : [] }

// A git stand-in first on PATH. FAKE_GIT_MODE picks what it does once, then it runs the real git.
const fakeGit = t => {
  const d = join(t.dir, 'fakegit'); mkdirSync(d, { recursive: true })
  writeFileSync(join(d, 'git'), `#!/bin/bash
a=" $* "
has() { [[ $a == *"$1"* ]]; }
fire() { [ -e "$FAKE_GIT_DONE" ] && return 1; : > "$FAKE_GIT_DONE"; return 0; }
hook() {
  case "$FAKE_GIT_ACTION" in
    edit) echo more >> "$FAKE_GIT_FILE" ;;
    ignore) echo secret > "$FAKE_GIT_FILE" ;;
    repo) "$REAL_GIT" init -q "$FAKE_GIT_FILE" ;;
    commit) "$REAL_GIT" -C "$FAKE_GIT_FILE" commit -q --allow-empty -m moved ;;
    wtref) "$REAL_GIT" -C "$FAKE_GIT_FILE" update-ref refs/rewritten/late HEAD ;;
  esac
}
case "$FAKE_GIT_MODE" in
  applyfail) if has " apply " && has "--check"; then echo "fake git: apply failed" >&2; exit 1; fi ;;
  onapply) if has " apply " && has "--check"; then fire && hook; fi ;;
  applynoop) if has " apply " && ! has "--check"; then exit 0; fi ;;
  lsfail) if has " ls-files " && has "--ignored"; then echo "fake git: ls-files failed" >&2; exit 1; fi ;;
  attrfail) if has " check-attr "; then echo "fake git: check-attr failed" >&2; exit 1; fi ;;
  lsvfail) if has " ls-files -v"; then echo "fake git: ls-files -v failed" >&2; exit 1; fi ;;
  reflogfail)if has " reflog "; then echo "fake git: reflog failed" >&2; exit 1; fi ;;
  onrevlist) if has " rev-list "; then fire && hook; fi ;;
  onpatch) if has " diff " && has "--cached" && has "--binary"; then fire && hook; fi ;;
  hashfail) if has " hash-object " && ! has "--no-filters"; then : > "$FAKE_GIT_DONE"; echo "fake git: hash-object failed" >&2; exit 1; fi ;;
  hashnffail) if has " hash-object " && has "--no-filters"; then : > "$FAKE_GIT_DONE"; echo "fake git: hash-object failed" >&2; exit 1; fi ;;
  stagezfail) if has " ls-files " && { has " -s " || has "--stage"; } && has " -z "; then : > "$FAKE_GIT_DONE"; echo "fake git: ls-files failed" >&2; exit 1; fi ;;
  hashdrop) if has " hash-object " && ! has "--no-filters"; then : > "$FAKE_GIT_DONE"; "$REAL_GIT" "$@" | sed '$d'; exit "\${PIPESTATUS[0]}"; fi ;;
  hashnfdrop) if has " hash-object " && has "--no-filters"; then : > "$FAKE_GIT_DONE"; "$REAL_GIT" "$@" | sed '$d'; exit "\${PIPESTATUS[0]}"; fi ;;
esac
exec "$REAL_GIT" "$@"
`)
  chmodSync(join(d, 'git'), 0o755)
  return { PATHPRE: d, REAL_GIT, FAKE_GIT_DONE: join(t.dir, 'fake-git-done') }
}

test('sweep removes a finished pipeline worktree and its branch', () => {
  const t = build()
  const w = t.doneWt('wf_x-1')
  const r = sweep(t)
  assert.equal(r.status, 0)
  assertRemoved(r, w.path)
  assert.ok(hasLine(r, /^REMOVED branch worktree-wf_x-1$/), r.out)
  assert.ok(!existsSync(w.path))
  assert.ok(!worktreeList(t).includes('wf_x-1'))
  assert.ok(!branches(t).includes('worktree-wf_x-1'))
  assert.ok(branches(t).includes('main'))
})

// ---- commit reads: not on GitHub, cannot read ----
const failCommit = (t, w, text) => writeFileSync(join(t.fx, `repos__o__r__commits__${w.sha}.GET.error`), text)
const keptAndThere = (t, r, w, why) => {
  assertKept(r, w.path, why)
  assert.ok(existsSync(w.path)); assert.ok(branches(t).includes(w.branch))
  assert.ok(!hasLine(r, new RegExp(`^REMOVED (branch )?${esc(w.branch)}$|^REMOVED ${esc(w.path)}`)), r.out)
}

test('a 422 with the real text prints KEPT not on GitHub', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  failCommit(t, w, `No commit found for SHA: ${w.sha} (HTTP 422)`)
  const r = sweep(t)
  keptAndThere(t, r, w, 'not on GitHub'); assertSibling(t, r, s)
  assert.ok(!hasLine(r, new RegExp(`^KEPT ${esc(w.path)} .*cannot read`)))
})
test('a commit that GitHub answers with a 404 prints KEPT not on GitHub', () => {
  const t = build(); const s = sibling(t); const w = t.wt('wf_x-1')
  const r = sweep(t)
  keptAndThere(t, r, w, 'not on GitHub'); assertSibling(t, r, s)
})
test('a branch whose tip is not on GitHub prints KEPT not on GitHub', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'done-b', { compare: 'behind' })
  branch(t, 'far-b', { known: false })
  const r = sweep(t)
  assertKept(r, 'branch far-b', 'not on GitHub'); assert.ok(branches(t).includes('far-b'))
  assertRemoved(r, 'branch done-b'); assertSibling(t, r, s)
})
test('a commit read that fails with a network error prints KEPT cannot read and removes nothing', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  failCommit(t, w, 'error connecting to api.github.com')
  const r = sweep(t)
  keptAndThere(t, r, w, 'cannot read')
  assert.ok(!hasLine(r, /not on GitHub/)); assert.ok(!hasLine(r, /^REMOVED/))
})
test('a 422 with another text prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  failCommit(t, w, 'Validation Failed (HTTP 422)')
  const r = sweep(t)
  keptAndThere(t, r, w, 'cannot read'); assert.ok(!hasLine(r, /not on GitHub/)); assertSibling(t, r, s)
})
test('a failed search prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  writeFileSync(join(t.fx, 'search__issues.GET.error'), 'HTTP 403: rate limit exceeded')
  rmSync(join(t.fx, `search__issues@q=repo:o__r+is:pr+is:open+${w.sha}.json`))
  const r = sweep(t)
  keptAndThere(t, r, w, 'cannot read')
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)))
  void s
})
test('a search with incomplete_results true and no items prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  put(t, `search__issues@q=repo:o__r+is:pr+is:open+${w.sha}`, { incomplete_results: true, items: [] })
  const r = sweep(t)
  keptAndThere(t, r, w, 'cannot read'); assertSibling(t, r, s)
})
test('a search answer with no items array prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  put(t, `search__issues@q=repo:o__r+is:pr+is:open+${w.sha}`, { incomplete_results: false })
  const r = sweep(t)
  keptAndThere(t, r, w, 'cannot read'); assertSibling(t, r, s)
})
test('a failed branch read prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'done-b', { compare: 'behind' })
  const sha = branch(t, 'bad-b', { compare: 'behind' })
  writeFileSync(join(t.fx, `repos__o__r__commits__${sha}__pulls.GET.error`), 'error connecting to api.github.com')
  const r = sweep(t)
  assertKept(r, 'branch bad-b', 'cannot read'); assert.ok(branches(t).includes('bad-b'))
  assertRemoved(r, 'branch done-b'); assertSibling(t, r, s)
})
test('a failed closed lookup prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'done-b', { compare: 'behind' })
  branch(t, 'bad-b')
  failCall(t, 'state=closed&head=o:bad-b', 'error connecting to api.github.com')
  const r = sweep(t)
  assertKept(r, 'branch bad-b', 'cannot read'); assert.ok(branches(t).includes('bad-b'))
  assertRemoved(r, 'branch done-b'); assertSibling(t, r, s)
})
test('a closed lookup answered with HTTP 404 prints KEPT cannot read', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'done-b', { compare: 'behind' })
  branch(t, 'bad-b')
  rmSync(join(t.fx, 'repos__o__r__pulls@state=closed&head=o:bad-b.json'))
  const r = sweep(t)
  assertKept(r, 'branch bad-b', 'cannot read'); assert.ok(!hasLine(r, /branch bad-b .*not on GitHub/)); assert.ok(branches(t).includes('bad-b'))
  assertRemoved(r, 'branch done-b'); assertSibling(t, r, s)
})

// ---- local keep rules ----
test('a file changed in the last 24 hours under an old top folder prints KEPT changed in the last 24 hours', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  mkdirSync(join(w.path, 'sub')); writeFileSync(join(w.path, 'sub/n.txt'), 'n')
  ageOne(join(w.path, 'sub'), 3 * DAY); ageOne(w.path, 3 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'changed in the last 24 hours'); assertSibling(t, r, s)
})
test('a tracked file deleted one hour ago prints KEPT changed in the last 24 hours', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  rmSync(join(w.path, 'work')); ageOne(w.path, 3600000)
  const r = sweep(t)
  keptAndThere(t, r, w, 'changed in the last 24 hours'); assertSibling(t, r, s)
})
test('a branch reflog entry from the last hour prints KEPT changed in the last 24 hours, also at a 30-day-old commit', () => {
  const t = build(); const s = sibling(t)
  const hour = new Date(Date.now() - 3600000).toISOString().replace(/\.\d+Z$/, 'Z')
  const sha = commitOn(t, t.baseSha, 'fresh'); must(t.repo, 'push', '-q', 'origin', `${sha}:refs/heads/fresh`)
  git(t.repo, ['branch', 'fresh', sha], { GIT_COMMITTER_DATE: hour }); t.known(sha, { name: 'fresh', compare: 'behind' })
  const r = sweep(t)
  assertKept(r, 'branch fresh', 'changed in the last 24 hours'); assert.ok(branches(t).includes('fresh'))
  // The same branch made one hour ago at a commit 30 days old.
  const u = build(); const s2 = sibling(u)
  git(u.repo, ['branch', 'recent', u.baseSha], { GIT_COMMITTER_DATE: hour }); u.known(u.baseSha, { name: 'recent', compare: 'behind' })
  const r2 = sweep(u)
  assertKept(r2, 'branch recent', 'changed in the last 24 hours'); assert.ok(branches(u).includes('recent'))
  assertSibling(t, r, s); assertSibling(u, r2, s2)
})
test('a dirty worktree whose files are 8 days old and a tracked file deleted 2 days ago prints KEPT changed in the last 7 days', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  ageAll(w.path, 8 * DAY); rmSync(join(w.path, 'work')); ageOne(w.path, 2 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'changed in the last 7 days'); assertSibling(t, r, s)
  assert.equal(archived(t).length, 0)
})
test('a dirty worktree newer than 7 days prints KEPT uncommitted changes', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  writeFileSync(join(w.path, 'work'), 'edited\n'); ageAll(w.path, 3 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'uncommitted changes'); assertSibling(t, r, s)
  assert.equal(readFileSync(join(w.path, 'work'), 'utf8'), 'edited\n')
})
test('the worktree that holds the current folder prints KEPT current folder', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  mkdirSync(join(w.path, 'sub'))
  ageAll(w.path, 3 * DAY)
  const r = sweep(t, { cwd: join(w.path, 'sub') })
  keptAndThere(t, r, w, 'current folder'); assertSibling(t, r, s)
})
test('a checkout folder inside an aged wf_ worktree, started from another cwd, prints KEPT current folder', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  mkdirSync(join(w.path, 'sub')); ageAll(w.path, 3 * DAY)
  const r = sweep(t, { folder: join(w.path, 'sub') })
  keptAndThere(t, r, w, 'current folder'); assertSibling(t, r, s)
})
test('a locked worktree prints KEPT locked', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  must(t.repo, 'worktree', 'lock', w.path)
  const r = sweep(t)
  keptAndThere(t, r, w, 'locked'); assertSibling(t, r, s)
})
test('an untracked nested repo in a dirty worktree prints KEPT nested repo', () => {
  const t = build(); const s = sibling(t); const w = t.doneWt('wf_x-1')
  mkdirSync(join(w.path, 'inner')); must(join(w.path, 'inner'), 'init', '-q'); writeFileSync(join(w.path, 'inner/f'), 'f')
  ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'nested repo'); assertSibling(t, r, s); assert.equal(archived(t).length, 0)
})
test('a clean worktree with an ignored .env prints KEPT ignored files and .env stays', () => {
  const t = build(); const s = sibling(t)
  writeFileSync(join(t.repo, '.gitignore'), '.env\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'ignore'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, '.env'), 'SECRET=1\n'); ageAll(w.path, 3 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'ignored files'); assert.equal(readFileSync(join(w.path, '.env'), 'utf8'), 'SECRET=1\n')
  assert.ok(s)
})
test('a dirty worktree with an ignored file prints KEPT ignored files', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitignore'), '.env\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'ignore'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); dirty(w); writeFileSync(join(w.path, '.env'), 'SECRET=1\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'ignored files'); assert.equal(archived(t).length, 0)
})
test('a dirty tracked submodule prints KEPT submodule changes', () => {
  const t = build()
  const sub = join(t.dir, 'sub.git'); must(t.dir, 'init', '-q', '-b', 'main', sub)
  writeFileSync(join(sub, 's.txt'), 's\n'); must(sub, 'add', '.'); must(sub, 'commit', '-qm', 's')
  git(t.repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'subm'])
  must(t.repo, 'commit', '-qm', 'add submodule'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.wt('wf_x-1', { commit: false })
  git(w.path, ['-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '-q'])
  t.known(w.sha, { pulls: MERGED, name: w.branch })
  writeFileSync(join(w.path, 'subm/s.txt'), 'edited\n'); ageAll(w.path, 8 * DAY)
  assert.match(must(w.path, 'status', '--porcelain', '--ignore-submodules=none'), /subm/)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodule changes'); assert.equal(archived(t).length, 0)
})
test('a dirty submodule in a path with a space prints KEPT submodule changes, also with another edited file', () => {
  const t = build()
  const sub = join(t.dir, 'sub.git'); must(t.dir, 'init', '-q', '-b', 'main', sub)
  writeFileSync(join(sub, 's.txt'), 's\n'); must(sub, 'add', '.'); must(sub, 'commit', '-qm', 's')
  git(t.repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'vendor SDK'])
  must(t.repo, 'commit', '-qm', 'add submodule'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.wt('wf_x-1', { commit: false })
  git(w.path, ['-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '-q'])
  t.known(w.sha, { pulls: MERGED, name: w.branch })
  writeFileSync(join(w.path, 'vendor SDK/s.txt'), 'edited\n'); writeFileSync(join(w.path, 'a.txt'), 'other edit\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodule changes'); assert.equal(archived(t).length, 0)
  assert.equal(readFileSync(join(w.path, 'vendor SDK/s.txt'), 'utf8'), 'edited\n')
})
test('a dirty worktree with an initialized submodule holding a local-only commit prints KEPT and keeps the commit', () => {
  const t = build()
  const sub = join(t.dir, 'sub.git'); must(t.dir, 'init', '-q', '-b', 'main', sub)
  writeFileSync(join(sub, 's.txt'), 's\n'); must(sub, 'add', '.'); must(sub, 'commit', '-qm', 's')
  git(t.repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'vendor'])
  must(t.repo, 'commit', '-qm', 'add submodule'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.wt('wf_x-1', { commit: false })
  git(w.path, ['-c', 'protocol.file.allow=always', 'submodule', 'update', '--init', '-q'])
  t.known(w.sha, { pulls: MERGED, name: w.branch })
  const v = join(w.path, 'vendor')
  must(v, 'checkout', '-q', '-b', 'local'); writeFileSync(join(v, 'n.txt'), 'n\n'); must(v, 'add', '.')
  must(v, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'local only')
  const c = must(v, 'rev-parse', 'HEAD').trim()
  must(v, 'checkout', '-q', '--detach', 'HEAD~1')
  writeFileSync(join(w.path, 'a.txt'), 'edit\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodules or worktree refs'); assert.equal(archived(t).length, 0)
  assert.equal(git(v, ['cat-file', '-e', c]).status, 0)
})
test('a dirty worktree with a submodule cloned in place holding a local-only commit prints KEPT and keeps the commit', () => {
  const t = build()
  const sub = join(t.dir, 'sub.git'); must(t.dir, 'init', '-q', '-b', 'main', sub)
  writeFileSync(join(sub, 's.txt'), 's\n'); must(sub, 'add', '.'); must(sub, 'commit', '-qm', 's')
  git(t.repo, ['-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', sub, 'vendor'])
  must(t.repo, 'commit', '-qm', 'add submodule'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.wt('wf_x-1', { commit: false })
  const v = join(w.path, 'vendor')
  rmSync(v, { recursive: true, force: true })
  must(w.path, 'clone', '-q', sub, v)
  t.known(w.sha, { pulls: MERGED, name: w.branch })
  must(v, 'checkout', '-q', '-b', 'local'); writeFileSync(join(v, 'n.txt'), 'n\n'); must(v, 'add', '.')
  must(v, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'local only')
  const c = must(v, 'rev-parse', 'HEAD').trim()
  must(v, 'checkout', '-q', '--detach', 'HEAD~1')
  writeFileSync(join(w.path, 'a.txt'), 'edit\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodules or worktree refs'); assert.equal(archived(t).length, 0)
  assert.equal(git(v, ['cat-file', '-e', c]).status, 0)
})
test('a dirty worktree with a per-worktree ref prints KEPT and keeps the ref', () => {
  const t = build()
  const w = t.wt('wf_x-1', { commit: false })
  t.known(w.sha, { pulls: MERGED, name: w.branch })
  must(w.path, 'config', 'extensions.worktreeConfig', 'true')
  must(w.path, 'update-ref', 'refs/worktree/keep', w.sha)
  writeFileSync(join(w.path, 'a.txt'), 'edit\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodules or worktree refs'); assert.equal(archived(t).length, 0)
  assert.equal(git(w.path, ['rev-parse', '--verify', 'refs/worktree/keep']).status, 0)
})
test('a clean worktree with a per-worktree ref to an unpushed commit prints KEPT and keeps the commit', () => {
  const t = build()
  const w = t.doneWt('wf_x-1')
  must(w.path, 'config', 'extensions.worktreeConfig', 'true')
  writeFileSync(join(w.path, 'n.txt'), 'only here\n')
  must(w.path, 'add', 'n.txt'); must(w.path, 'commit', '-qm', 'local only')
  const c = must(w.path, 'rev-parse', 'HEAD').trim()
  must(w.path, 'update-ref', 'refs/worktree/k', c)
  must(w.path, 'reset', '-q', '--hard', w.sha); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodules or worktree refs')
  assert.equal(git(w.path, ['cat-file', '-e', c]).status, 0)
})
test('core.autocrlf=input with an untracked CRLF file prints KEPT converted files', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); must(t.repo, 'config', 'core.autocrlf', 'input')
  writeFileSync(join(w.path, 'crlf.txt'), 'one\r\ntwo\r\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
  assert.equal(readFileSync(join(w.path, 'crlf.txt'), 'utf8'), 'one\r\ntwo\r\n')
})
test('core.autocrlf=2 (true to git) with an untracked CRLF file prints KEPT converted files', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); must(t.repo, 'config', 'core.autocrlf', '2')
  writeFileSync(join(w.path, 'crlf.txt'), 'one\r\ntwo\r\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
})
test('a bare core.autocrlf line (true to git) with an untracked CRLF file prints KEPT converted files', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); appendFileSync(join(t.repo, '.git/config'), '[core]\n\tautocrlf\n')
  assert.equal(git(t.repo, ['config', '--type=bool', '--get', 'core.autocrlf']).out, 'true')
  writeFileSync(join(w.path, 'crlf.txt'), 'one\r\ntwo\r\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
  assert.equal(readFileSync(join(w.path, 'crlf.txt'), 'utf8'), 'one\r\ntwo\r\n')
})
test('core.autocrlf=false still archives an untracked file', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); must(t.repo, 'config', 'core.autocrlf', 'false')
  writeFileSync(join(w.path, 'crlf.txt'), 'one\r\ntwo\r\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  assert.ok(hasLine(r, /^ARCHIVED /), r.out); assertRemoved(r, w.path)
})
test('a worktree with a refs/rewritten ref to a commit nothing else holds prints KEPT and keeps the commit', () => {
  const t = build()
  const w = t.doneWt('wf_x-1')
  const c = commitOn(t, t.baseSha, 'only-rewritten')
  must(w.path, 'update-ref', 'refs/rewritten/keep', c); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'submodules or worktree refs')
  assert.equal(git(w.path, ['rev-parse', '--verify', 'refs/rewritten/keep']).status, 0)
  assert.equal(git(t.repo, ['cat-file', '-e', c]).status, 0)
})
test('a failed ls-files read keeps a clean worktree (ignored files)', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'lsfail' } })
  assertKept(r, w.path, 'ignored files'); assert.ok(existsSync(w.path)); assert.ok(!hasLine(r, /^REMOVED/), r.out)
})
test('a per-worktree ref made after the GitHub reads keeps a clean worktree', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'wtref', FAKE_GIT_FILE: w.path } })
  assertKept(r, w.path, 'submodules or worktree refs'); assert.ok(existsSync(w.path))
  assert.equal(git(w.path, ['rev-parse', '--verify', 'refs/rewritten/late']).status, 0)
})
test('an ignored file made after the GitHub reads keeps a clean worktree', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitignore'), '.env\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'ignore'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1')
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'ignore', FAKE_GIT_FILE: join(w.path, '.env') } })
  assertKept(r, w.path, 'ignored files'); assert.equal(readFileSync(join(w.path, '.env'), 'utf8'), 'secret\n')
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
})
test('a commit made after the checks keeps a clean worktree (head moved)', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'commit', FAKE_GIT_FILE: w.path } })
  assertKept(r, w.path, 'head moved'); assert.ok(existsSync(w.path))
})
test('a commit made after the archive keeps a dirty worktree and its patch (head moved)', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'commit', FAKE_GIT_FILE: w.path } })
  assertKept(r, w.path, 'head moved'); assert.ok(existsSync(w.path)); assert.equal(archived(t).length, 1)
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
})
test('a worktree path with a newline is removed whole', () => {
  const t = build()
  const w = t.doneWt('wf_a\nb', { branch: '' })
  assert.ok(existsSync(w.path))
  const r = sweep(t)
  assert.ok(!existsSync(w.path), r.out)
  assert.ok(hasLine(r, /^REMOVED .*wf_a b$/), r.out)
})
test('a changed file with a filter attribute prints KEPT converted files', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitattributes'), '*.dat filter=lfs\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'attr'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'work'), 'edited\n'); writeFileSync(join(w.path, 'x.dat'), 'dat'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
})
test('an untracked UTF-16 file with working-tree-encoding prints KEPT converted files', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitattributes'), '*.u16 working-tree-encoding=UTF-16\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'attr'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'n.u16'), Buffer.from('﻿hello\n', 'utf16le')); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
})
test('a failed check-attr read prints KEPT converted files and keeps the worktree', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'n.txt'), 'x\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'attrfail' } })
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
})
test('a failed ls-files -v read prints KEPT hidden changes and the skip-worktree edit stays on disk', () => {
  const t = build()
  const w = t.doneWt('wf_x-1'); must(w.path, 'update-index', '--skip-worktree', 'work'); writeFileSync(join(w.path, 'work'), 'hidden edit\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'lsvfail' } })
  keptAndThere(t, r, w, 'hidden changes'); assert.equal(archived(t).length, 0)
  assert.equal(readFileSync(join(w.path, 'work'), 'utf8'), 'hidden edit\n')
})
test('an untracked file with the legacy crlf=input attribute prints KEPT converted files', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitattributes'), '*.txt crlf=input\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'attr'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'mixed.txt'), 'one\r\ntwo\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); assert.equal(archived(t).length, 0)
})
test('a branch whose tip is the default head prints KEPT default head', () => {
  const t = build(); const s = sibling(t)
  must(t.repo, 'branch', 'fresh-from-main', 'main'); t.known(t.mainSha, { name: 'fresh-from-main', compare: 'identical' })
  const r = sweep(t)
  assertKept(r, 'branch fresh-from-main', 'default head'); assert.ok(branches(t).includes('fresh-from-main')); assertSibling(t, r, s)
})
test('a branch with a done tip whose old reflog holds an unpushed commit prints KEPT unpushed reflog commits', () => {
  const t = build(); const s = sibling(t)
  const lost = commitOn(t, t.baseSha, 'lost')
  must(t.repo, 'branch', 'amended', lost)
  const tip = commitOn(t, t.baseSha, 'amended-tip')
  must(t.repo, 'update-ref', '-m', 'amend', 'refs/heads/amended', tip)
  must(t.repo, 'push', '-q', 'origin', 'amended')
  t.known(tip, { name: 'amended', compare: 'behind' })
  const r = sweep(t)
  assertKept(r, 'branch amended', 'unpushed reflog commits'); assert.ok(branches(t).includes('amended')); assertSibling(t, r, s)
})
test('a done branch whose remote branch was deleted and pruned is removed', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'pruned-b', { compare: 'diverged', pulls: MERGED })
  must(t.repo, 'push', '-q', 'origin', '--delete', 'pruned-b'); must(t.repo, 'fetch', '-q', '--prune', 'origin')
  assert.equal(git(t.repo, ['show-ref', '--quiet', 'refs/remotes/origin/pruned-b']).status, 1)
  const r = sweep(t)
  assertRemoved(r, 'branch pruned-b'); assert.ok(!branches(t).includes('pruned-b')); assertSibling(t, r, s)
})
test('a relative folder prints KEPT . not an absolute path and removes nothing', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  const r = run(t, ['sweep', 'o/r', '.'], { cwd: t.repo })
  assert.equal(r.status, 0)
  assert.ok(hasLine(r, /^KEPT \. not an absolute path$/), r.out)
  assert.ok(existsSync(w.path)); assert.ok(!hasLine(r, /^REMOVED/))
  assert.ok(!existsSync(t.log) || readFileSync(t.log, 'utf8') === '')
})

// ---- open PRs ----
test('an open PR for a worktree prints KEPT open PR', () => {
  const t = build(); const s = sibling(t); const w = t.wt('wf_x-1')
  t.known(w.sha, { pulls: OPEN, name: w.branch })
  const r = sweep(t)
  keptAndThere(t, r, w, 'open PR'); assertSibling(t, r, s)
})
test('an aged worktree on the default branch with an open PR to another base prints KEPT open PR', () => {
  const t = build(); const s = sibling(t)
  const w = t.wt('wf_x-1', { commit: false })
  t.known(w.sha, { compare: 'identical', name: w.branch, open: [{ number: 5 }] })
  const r = sweep(t)
  keptAndThere(t, r, w, 'open PR'); assertSibling(t, r, s)
})
test('the same case with no upstream and a differing local name is found only by the search: open PR', () => {
  const t = build(); const s = sibling(t)
  const w = t.wt('wf_x-1', { commit: false })
  t.known(w.sha, { compare: 'identical', name: w.branch, search: [{ number: 5 }] })
  const r = sweep(t)
  keptAndThere(t, r, w, 'open PR'); assertSibling(t, r, s)
  assert.ok(readFileSync(t.log, 'utf8').includes('search/issues'))
})
test('an open PR on page 2 of commits pulls prints KEPT open PR', () => {
  const t = build(); const s = sibling(t); const w = t.wt('wf_x-1')
  t.known(w.sha, { pulls: MERGED, pulls2: OPEN, name: w.branch })
  const r = sweep(t)
  keptAndThere(t, r, w, 'open PR'); assertSibling(t, r, s)
})
test('a branch with no worktree and one open PR prints KEPT open PR', () => {
  const t = build(); const s = sibling(t)
  branch(t, 'done-b', { compare: 'behind' })
  branch(t, 'open-b', { pulls: OPEN })
  const r = sweep(t)
  assertKept(r, 'branch open-b', 'open PR'); assert.ok(branches(t).includes('open-b'))
  assertRemoved(r, 'branch done-b'); assertSibling(t, r, s)
})
test('a branch whose upstream remote has owner bob is looked up with head=bob:<branch>', () => {
  const t = build(); const s = sibling(t)
  must(t.repo, 'remote', 'add', 'bob', 'https://github.com/bob/r.git')
  const sha = commitOn(t, t.baseSha, 'bobwork'); must(t.repo, 'branch', 'bob-b', sha)
  must(t.repo, 'config', 'branch.bob-b.remote', 'bob'); must(t.repo, 'config', 'branch.bob-b.merge', 'refs/heads/bob-b')
  t.known(sha, { compare: 'behind', name: 'bob-b', owner: 'bob' })
  writeFileSync(t.log, '')
  const r = sweep(t)
  const log = readFileSync(t.log, 'utf8')
  assert.ok(log.includes('head=bob:bob-b'), log)
  assert.ok(!log.includes('head=o:bob-b'), log)
  assert.ok(!hasLine(r, /KEPT branch bob-b .*cannot read/), r.out)
  void s
})
test('a branch with an upstream on origin is looked up with head=o:<branch> (the o case of bob)', () => {
  const t = build()
  branch(t, 'own-b', { compare: 'behind' })
  const r = sweep(t)
  const log = readFileSync(t.log, 'utf8')
  assert.ok(log.includes('head=o:own-b')); assert.ok(!log.includes('head=bob:'))
  assertRemoved(r, 'branch own-b')
})

// ---- archive ----
test('sweep archives a dirty wf_ worktree older than 7 days: ARCHIVED, then the patch restores every change', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t)
  const line = r.lines.find(l => l.startsWith('ARCHIVED '))
  assert.ok(line, r.out)
  const patch = line.slice('ARCHIVED '.length)
  assert.ok(patch.startsWith(join(t.home, 'archive/o-r') + '/'), patch)
  assert.equal(statSync(patch).mode & 0o777, 0o600)
  assert.ok(readFileSync(patch, 'utf8').includes('UNIQUE-MARKER-123'))
  assertRemoved(r, w.path); assert.ok(!existsSync(w.path))
  assert.ok(r.lines.indexOf(line) < r.lines.findIndex(l => l.startsWith(`REMOVED ${w.path}`)))
  const chk = join(t.dir, 'chk')
  must(t.repo, 'worktree', 'add', '-q', '--detach', chk, w.sha)
  must(chk, 'apply', patch)
  assert.equal(readFileSync(join(chk, 'work'), 'utf8'), 'modified\n')
  assert.equal(readFileSync(join(chk, 'new.txt'), 'utf8'), 'UNIQUE-MARKER-123\n')
  assert.deepEqual([...readFileSync(join(chk, 'bin.dat'))], [0, 1, 2, 255, 0, 254, 7])
})
test('sweep archives a dirty agent- worktree on the default-branch head the same way: ARCHIVED', () => {
  const t = build()
  const w = t.wt('agent-abc', { branch: null, commit: false })
  t.known(w.sha, { compare: 'identical' })
  writeFileSync(join(w.path, 'a.txt'), 'modified\n'); writeFileSync(join(w.path, 'new.txt'), 'UNIQUE-MARKER-123\n')
  writeFileSync(join(w.path, 'bin.dat'), Buffer.from([0, 1, 2, 255, 0, 254, 7])); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  const line = r.lines.find(l => l.startsWith('ARCHIVED '))
  assert.ok(line, r.out)
  const patch = line.slice('ARCHIVED '.length)
  assert.equal(statSync(patch).mode & 0o777, 0o600)
  assert.ok(readFileSync(patch, 'utf8').includes('UNIQUE-MARKER-123'))
  assertRemoved(r, w.path); assert.ok(!existsSync(w.path))
  const chk = join(t.dir, 'chk')
  must(t.repo, 'worktree', 'add', '-q', '--detach', chk, w.sha)
  must(chk, 'apply', patch)
  assert.equal(readFileSync(join(chk, 'a.txt'), 'utf8'), 'modified\n')
  assert.equal(readFileSync(join(chk, 'new.txt'), 'utf8'), 'UNIQUE-MARKER-123\n')
  assert.deepEqual([...readFileSync(join(chk, 'bin.dat'))], [0, 1, 2, 255, 0, 254, 7])
})
test('an archive path that is a file prints KEPT cannot archive and the worktree stays', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  writeFileSync(join(t.home, 'archive'), 'not a folder')
  const r = sweep(t)
  assertKept(r, w.path, 'cannot archive'); assert.ok(existsSync(w.path)); assert.ok(!hasLine(r, /^ARCHIVED|^REMOVED/))
  assert.equal(readFileSync(join(w.path, 'new.txt'), 'utf8'), 'UNIQUE-MARKER-123\n')
})
test('a patch that fails the read-back (a fake git apply --check) prints KEPT cannot archive', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'applyfail' } })
  assertKept(r, w.path, 'cannot archive'); assert.ok(existsSync(w.path)); assert.ok(!hasLine(r, /^ARCHIVED|^REMOVED/))
  assert.equal(archived(t).length, 0)
})
test('an edit during the read-back prints KEPT changed during archive and the worktree and the patch stay', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'edit', FAKE_GIT_FILE: join(w.path, 'work') } })
  assertKept(r, w.path, 'changed during archive'); assert.ok(existsSync(w.path)); assert.equal(archived(t).length, 1)
  assert.ok(readFileSync(join(w.path, 'work'), 'utf8').includes('more'))
  assert.ok(!hasLine(r, /^REMOVED/))
})
test('an edit after the first write-tree and before the patch, with the status still M, prints KEPT changed during archive', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onpatch', FAKE_GIT_ACTION: 'edit', FAKE_GIT_FILE: join(w.path, 'work') } })
  assertKept(r, w.path, 'changed during archive'); assert.ok(existsSync(w.path)); assert.equal(archived(t).length, 1)
  assert.match(must(w.path, 'status', '--porcelain', '--', 'work'), /^ ?M/)
})
test('an ignored file made during the archive prints KEPT ignored files', () => {
  const t = build()
  writeFileSync(join(t.repo, '.gitignore'), '.env\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'ignore'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'ignore', FAKE_GIT_FILE: join(w.path, '.env') } })
  assertKept(r, w.path, 'ignored files'); assert.ok(existsSync(join(w.path, '.env'))); assert.ok(!hasLine(r, /^REMOVED/))
})
test('a folder that becomes a repo during the archive prints KEPT nested repo', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  mkdirSync(join(w.path, 'later')); writeFileSync(join(w.path, 'later/f'), 'f'); ageAll(w.path, 8 * DAY)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'repo', FAKE_GIT_FILE: join(w.path, 'later') } })
  assertKept(r, w.path, 'nested repo'); assert.ok(existsSync(join(w.path, 'later/.git'))); assert.ok(!hasLine(r, /^REMOVED/))
})
test('a second archive of the same name gets the -2 suffix and the first patch is unchanged (suffix)', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r1 = sweep(t)
  const first = r1.lines.find(l => l.startsWith('ARCHIVED ')).slice(9)
  const before = readFileSync(first)
  const u = t.doneWt('wf_x-1', { branch: 'worktree-wf_x-2' }); dirty(u)
  const r2 = sweep(t)
  const second = r2.lines.find(l => l.startsWith('ARCHIVED ')).slice(9)
  assert.equal(second, first.replace(/\.patch$/, '-2.patch'))
  assert.ok(readFileSync(first).equals(before))
  assert.equal(archived(t).length, 2)
})
test('a staged deletion with an untracked replacement and a newline in the name prints KEPT staged changes', () => {
  const t = build(); const n = 'we\nird'
  writeFileSync(join(t.repo, n), 'x\n'); must(t.repo, 'add', '-A'); must(t.repo, 'commit', '-qm', 'odd'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1')
  must(w.path, 'rm', '-q', '--', n); writeFileSync(join(w.path, n), 'again\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  assert.equal(readFileSync(join(w.path, n), 'utf8'), 'again\n'); assertKept(r, w.path, 'staged changes'); assert.equal(archived(t).length, 0); assert.ok(!hasLine(r, /^ARCHIVED|^REMOVED/), r.out)
})
test('an aged dirty worktree with a staged then edited file prints KEPT staged changes and gets no patch', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  writeFileSync(join(w.path, 'work'), 'staged\n'); must(w.path, 'add', 'work'); writeFileSync(join(w.path, 'work'), 'edited again\n'); ageAll(w.path, 8 * DAY)
  assert.equal(git(w.path, ['diff', '--cached', '--quiet', 'HEAD']).status, 1)
  assert.equal(git(w.path, ['diff', '--quiet']).status, 1)
  const r = sweep(t)
  assertKept(r, w.path, 'staged changes'); assert.ok(!hasLine(r, /^ARCHIVED|^REMOVED/)); assert.equal(archived(t).length, 0)
  assert.equal(must(w.path, 'show', ':work'), 'staged'); assert.equal(readFileSync(join(w.path, 'work'), 'utf8'), 'edited again\n')
})

test('a staged deletion with an untracked replacement prints KEPT staged changes and gets no patch', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  must(w.path, 'rm', '-q', 'work'); writeFileSync(join(w.path, 'work'), 'again\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  assertKept(r, w.path, 'staged changes'); assert.ok(!hasLine(r, /^ARCHIVED|^REMOVED/)); assert.equal(archived(t).length, 0)
  assert.equal(must(w.path, 'status', '--porcelain', '--', 'work'), 'D  work\n?? work')
})
test('an external diff driver that prints nothing does not make the patch empty (no-ext-diff)', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { GIT_EXTERNAL_DIFF: 'true' } })
  const line = r.lines.find(l => l.startsWith('ARCHIVED '))
  assert.ok(line, r.out)
  assert.ok(readFileSync(line.slice(9), 'utf8').includes('UNIQUE-MARKER-123'))
  assertRemoved(r, w.path)
})
test('a patch that does not rebuild the snapshot prints KEPT cannot archive and the worktree stays', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'applynoop' } })
  assertKept(r, w.path, 'cannot archive'); assert.ok(existsSync(w.path)); assert.ok(!hasLine(r, /^REMOVED/))
  assert.equal(archived(t).length, 0)
})
test('a reflog that cannot be read prints KEPT cannot read the reflog, for a worktree and for a branch', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); const b = 'done-b'
  branch(t, b, { compare: 'behind' })
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'reflogfail' } })
  assertKept(r, w.path, 'cannot read the reflog'); assert.ok(existsSync(w.path))
  assertKept(r, `branch ${b}`, 'cannot read the reflog'); assert.ok(branches(t).includes(b))
})

// ---- local branches ----
test('sweep removes a finished local branch', () => {
  const t = build()
  branch(t, 'done-b', { compare: 'behind' })
  const r = sweep(t)
  assertRemoved(r, 'branch done-b'); assert.ok(!branches(t).includes('done-b'))
})
test('a local branch with no PR is kept: pulls empty and compare diverged (no PR)', () => {
  const t = build()
  branch(t, 'done-b', { compare: 'behind' }); branch(t, 'lone-b', { compare: 'diverged' })
  const r = sweep(t)
  assertKept(r, 'branch lone-b', 'no PR'); assert.ok(branches(t).includes('lone-b')); assertRemoved(r, 'branch done-b')
})
test('a local origin/main that holds the tip does not make a branch done when compare answers diverged (no PR)', () => {
  const t = build()
  branch(t, 'done-b', { compare: 'behind' })
  const sha = branch(t, 'lone-b', { compare: 'diverged' })
  must(t.repo, 'update-ref', 'refs/remotes/origin/main', commitOn(t, sha, 'child of the tip'))
  assert.equal(git(t.repo, ['merge-base', '--is-ancestor', sha, 'origin/main']).status, 0)
  const r = sweep(t)
  assertKept(r, 'branch lone-b', 'no PR'); assert.ok(branches(t).includes('lone-b')); assertRemoved(r, 'branch done-b')
})
test('a closed PR list whose head sha is another commit keeps the branch (no PR, closed)', () => {
  const t = build()
  branch(t, 'done-b', { compare: 'behind' })
  branch(t, 'lone-b', { compare: 'diverged', closed: [{ head: { sha: 'f'.repeat(40) } }] })
  const r = sweep(t)
  assertKept(r, 'branch lone-b', 'no PR'); assert.ok(branches(t).includes('lone-b')); assertRemoved(r, 'branch done-b')
})
test('a closed, unmerged PR with the tip as head sha removes the branch (closed)', () => {
  const t = build()
  const sha = commitOn(t, t.baseSha, 'closed-work')
  must(t.repo, 'branch', 'closed-b', sha); must(t.repo, 'push', '-q', '-u', 'origin', 'closed-b')
  t.known(sha, { compare: 'diverged', name: 'closed-b', closed: [{ head: { sha } }], pulls: [] })
  const r = sweep(t)
  assertRemoved(r, 'branch closed-b'); assert.ok(!branches(t).includes('closed-b'))
})
test('a branch checked out in a kept worktree prints KEPT checked out', () => {
  const t = build(); const s = sibling(t)
  const w = t.doneWt('wf_x-1')
  writeFileSync(join(w.path, 'work'), 'edited\n'); ageAll(w.path, 3 * DAY)
  const r = sweep(t)
  assertKept(r, w.path, 'uncommitted changes'); assertKept(r, `branch ${w.branch}`, 'checked out')
  assert.ok(branches(t).includes(w.branch)); assertSibling(t, r, s)
})
test('a branch whose upstream name differs from its local name is looked up by the upstream name', () => {
  const t = build()
  const sha = commitOn(t, t.baseSha, 'renamed')
  must(t.repo, 'push', '-q', 'origin', `${sha}:refs/heads/remote-name`)
  must(t.repo, 'branch', 'local-name', sha)
  must(t.repo, 'config', 'branch.local-name.remote', 'origin'); must(t.repo, 'config', 'branch.local-name.merge', 'refs/heads/remote-name')
  t.known(sha, { compare: 'diverged', name: 'remote-name', closed: [{ head: { sha } }] })
  const r = sweep(t)
  const log = readFileSync(t.log, 'utf8')
  assert.ok(log.includes('head=o:remote-name'), log); assert.ok(!log.includes('head=o:local-name'), log)
  assertRemoved(r, 'branch local-name')
})

// ---- which worktrees, which checkout ----
test('an aged, merged session-x worktree stays while a wf_ worktree is removed (session-x)', () => {
  const t = build()
  const a = t.doneWt('wf_a-1'); const x = t.doneWt('session-x', { branch: 'x-branch' })
  const r = sweep(t)
  assertRemoved(r, a.path)
  assert.ok(existsSync(x.path)); assert.ok(worktreeList(t).includes('session-x'))
  assert.ok(!r.out.includes('session-x'), r.out)
  assert.ok(branches(t).includes('x-branch'))
})
test('a sweep started inside a session-s worktree with its absolute path cleans the main checkout and prints no line for session-s', () => {
  const t = build()
  const a = t.doneWt('wf_a-1')
  const sess = join(t.repo, '.claude/worktrees/session-s')
  must(t.repo, 'worktree', 'add', '-q', '-b', 'sess-branch', sess)
  const r = run(t, ['sweep', 'o/r', sess], { cwd: sess })
  assert.equal(r.status, 0)
  assertRemoved(r, a.path)
  assert.ok(!r.out.includes('session-s'), r.out)
  assert.ok(existsSync(sess))
})
test('a folder that is not a checkout of the repo prints KEPT not a checkout of o/r', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  for (const [repo, folder] of [['p/r', t.repo], ['o/r', t.dir]]) {
    const r = sweep(t, { repo, folder })
    assert.equal(r.status, 0)
    assert.ok(hasLine(r, new RegExp(`^KEPT ${esc(folder)} not a checkout of ${esc(repo)}$`)), r.out)
    assert.ok(!hasLine(r, /^REMOVED/)); assert.ok(existsSync(w.path))
  }
  assert.ok(!existsSync(t.log) || readFileSync(t.log, 'utf8') === '')
})

// ---- remote branches, dry run ----
test('sweep prints a REMOTE line for a remote branch of a merged PR and deletes no remote branch', () => {
  const t = build()
  const w = t.doneWt('wf_x-1')
  const r = sweep(t)
  assertRemoved(r, w.path)
  assert.ok(hasLine(r, /^REMOTE origin\/worktree-wf_x-1 /), r.out)
  assert.match(must(t.repo, 'ls-remote', '--heads', 'origin', 'worktree-wf_x-1'), /worktree-wf_x-1/)
  assert.ok(!hasLine(r, /^REMOTE origin\/main/))
})
test('--dry-run prints the same lines as a real run and changes nothing (dry-run)', () => {
  const t = build()
  const done = t.doneWt('wf_x-1'); const dirtyW = t.doneWt('wf_y-1'); dirty(dirtyW)
  branch(t, 'done-b', { compare: 'behind' })
  const snap = () => [worktreeList(t), must(t.repo, 'branch'), JSON.stringify(archived(t)), JSON.stringify(readdirSync(t.home))].join('\n--\n')
  const before = snap()
  const dry = sweep(t, { args: ['--dry-run'] })
  assert.equal(snap(), before)
  const logDry = readFileSync(t.log, 'utf8').trim().split('\n')
  assert.ok(logDry.length > 0 && logDry.every(l => l.startsWith('GET ')), logDry.join('\n'))
  assert.ok(existsSync(done.path) && existsSync(dirtyW.path))
  writeFileSync(t.log, '')
  const real = sweep(t)
  assert.ok(dry.lines.some(l => /^ARCHIVED .* \(dry run: not written\)$/.test(l)), dry.out)
  assert.deepEqual(dry.lines.map(l => l.replace(/ \(dry run: not written\)$/, '')), real.lines)
  assert.ok(real.lines.some(l => l.startsWith('ARCHIVED ')) && real.lines.some(l => l.startsWith('REMOTE ')) && real.lines.some(l => l.startsWith('REMOVED branch done-b')))
  const logReal = readFileSync(t.log, 'utf8').trim().split('\n')
  assert.ok(logReal.length > 0 && logReal.every(l => l.startsWith('GET ')), logReal.join('\n'))
  assert.ok(!existsSync(done.path) && !existsSync(dirtyW.path))
})

// ---- a real checkout whose GitHub reads all fail ----
// A gh in front of fake-gh that fails the calls whose arguments hold a pattern.
const failCall = (t, pattern, text) => {
  renameSync(join(t.bin, 'gh'), join(t.bin, 'gh-fake'))
  writeFileSync(join(t.bin, 'gh'), `#!/bin/bash\ncase "$*" in *${JSON.stringify(pattern)}*) echo ${JSON.stringify(text)} >&2; exit 1 ;; esac\nexec "$(dirname "$0")/gh-fake" "$@"\n`)
  chmodSync(join(t.bin, 'gh'), 0o755)
}
const failingGh = (t, text) => {
  const log2 = `'${join(t.dir, 'ghlog2').replace(/'/g, `'\\''`)}'`
  writeFileSync(join(t.bin, 'gh'), `#!/bin/bash\necho "gh $*" >> ${log2}\necho ${JSON.stringify(text)} >&2\nexit 1\n`); chmodSync(join(t.bin, 'gh'), 0o755)
}
for (const [label, text] of [['a network error', 'error connecting to api.github.com'], ['a 422 with No commit found for SHA', null]]) {
  test(`when every GitHub read fails with ${label}, the sweep removes nothing, exits 0 and sends no write call`, () => {
    const t = build(); const w = t.wt('wf_x-1')
    failingGh(t, text ?? `No commit found for SHA: ${w.sha} (HTTP 422)`)
    const r = sweep(t)
    assert.equal(r.status, 0)
    assert.ok(!r.out.includes('not a checkout'))
    assert.ok(!hasLine(r, /^REMOVED|^ARCHIVED/))
    assert.ok(hasLine(r, /^KEPT .*cannot read/), r.out)
    assert.ok(existsSync(w.path)); assert.ok(branches(t).includes(w.branch))
    assert.match(must(t.repo, 'ls-remote', '--heads', 'origin', w.branch), new RegExp(w.branch))
    assert.equal(readdirSync(t.home).length, 0)
    const log = readFileSync(join(t.dir, 'ghlog2'), 'utf8')
    assert.ok(log.trim().split('\n').every(l => l.startsWith('gh api ')))
    assert.doesNotMatch(log, /--method [^G]|-X [^G]|--field|--raw-field|--input| -f | -F /)
  })
}

// ---- temp folders listed by init ----
// A marked, listed temp folder that holds a git checkout and an io-large file, aged 8 days. Every case builds one old sibling beside it.
const listFile = t => join(t.home, 'tmp-folders.txt')
const listLines = t => (existsSync(listFile(t)) ? readFileSync(listFile(t), 'utf8').split('\n').filter(Boolean) : [])
const tmpFolder = (t, name, { age = 8 * DAY, io = 'io-large.x' } = {}) => {
  const d = join(t.dir, 'tf', name); mkdirSync(d, { recursive: true })
  assert.match(run(t, ['init', d]).out, /^MARKED /)
  must(d, 'init', '-q', 'clone')
  if (io) writeFileSync(join(d, io), 'x')
  if (age) ageAll(d, age)
  return d
}
const assertListed = (t, d) => assert.ok(listLines(t).includes(d), `${d} not in ${listLines(t)}`)
const assertNotListed = (t, d) => assert.ok(!listLines(t).includes(d), `${d} still in the list`)
const oldSibling = t => tmpFolder(t, 'old-sibling')
const assertSiblingGone = (t, r, s) => { assertRemoved(r, s); assert.ok(!existsSync(s)); assertNotListed(t, s) }

test('sweep deletes a listed temp folder that is 8 days old', () => {
  const t = build(); const d = tmpFolder(t, 'a')
  assertListed(t, d)
  const r = sweep(t)
  assert.equal(r.status, 0)
  assertRemoved(r, d)
  assert.ok(!existsSync(d)); assertNotListed(t, d)
})

test('sweep keeps a listed folder with a file changed 2 days ago deep in the tree, and one with an open-<id> folder', () => {
  const t = build(); const s = oldSibling(t)
  const fresh = tmpFolder(t, 'fresh'); mkdirSync(join(fresh, 'clone/deep/er'), { recursive: true })
  const f = join(fresh, 'clone/deep/er/f.txt'); writeFileSync(f, 'd'); ageAll(fresh, 8 * DAY); ageOne(f, 2 * DAY)
  const open = tmpFolder(t, 'open'); mkdirSync(join(open, 'open-P1')); writeFileSync(join(open, 'open-P1/result.json'), 'r'); ageAll(open, 8 * DAY)
  const r = sweep(t)
  assertSiblingGone(t, r, s)
  assertKept(r, fresh, 'changed in the last 7 days'); assert.ok(existsSync(f)); assertListed(t, fresh)
  assertKept(r, open, 'open-P1 folder'); assert.ok(existsSync(join(open, 'open-P1'))); assertListed(t, open)
  assert.ok(!hasLine(r, new RegExp(`^REMOVED (${esc(fresh)}|${esc(open)})`)))
})

test('sweep keeps a listed folder without a marker on the list, and drops a folder that is gone', () => {
  const t = build(); const s = oldSibling(t)
  const nm = tmpFolder(t, 'nomark'); rmSync(join(nm, '.pipeline-tmp')); ageAll(nm, 8 * DAY)
  const gone = join(t.dir, 'tf', 'gone'); appendFileSync(listFile(t), `${gone}\n`)
  const r = sweep(t)
  assertSiblingGone(t, r, s)
  assertKept(r, nm, 'no marker'); assert.ok(existsSync(join(nm, 'clone/.git'))); assertListed(t, nm)
  assertNotListed(t, gone)
  assert.ok(!r.out.includes(gone))
})

test('init refuses a name with a newline, lists a folder once and still marks when the list cannot be written', () => {
  const t = build()
  const nl = `${join(t.dir, 'tf', 'a')}\nb`
  const r1 = run(t, ['init', nl])
  assert.match(r1.out, /^KEPT /m); assert.doesNotMatch(r1.out, /^MARKED/m)
  assert.equal(listLines(t).length, 0)
  const d = join(t.dir, 'tf', 'd')
  run(t, ['init', d]); run(t, ['init', d])
  assert.deepEqual(listLines(t), [d])
  // A folder at the list path makes the list unwritable, also for root.
  const home2 = join(t.dir, 'home2'); mkdirSync(join(home2, 'tmp-folders.txt'), { recursive: true })
  const u = join(t.dir, 'tf', 'u')
  const r2 = run(t, ['init', u], { env: { AGENT_PR_PIPELINE_HOME: home2 } })
  assert.match(r2.out, new RegExp(`^MARKED ${esc(u)}$`, 'm'))
  assert.match(r2.out, /^KEPT .* not listed: cannot write/m)
  assert.ok(existsSync(join(u, '.pipeline-tmp')))
})

test('init refuses a symlink that resolves to a path with a newline', () => {
  const t = build()
  const real = `${join(t.dir, 'tf', 'w')}\nother`
  mkdirSync(real, { recursive: true })
  const alias = join(t.dir, 'alias'); symlinkSync(real, alias)
  const r = run(t, ['init', alias])
  assert.match(r.out, /^KEPT .* refused: newline in the resolved path/m); assert.doesNotMatch(r.out, /^MARKED/m)
  assert.ok(!existsSync(join(real, '.pipeline-tmp')))
  assert.equal(listLines(t).length, 0)
})

test('init refuses a symlink whose target name ends in a newline, and marks no sibling', () => {
  const t = build()
  const sibling = join(t.dir, 'tf', 'w')
  const real = `${sibling}\n`
  mkdirSync(real, { recursive: true }); mkdirSync(sibling, { recursive: true })
  const alias = join(t.dir, 'alias2'); symlinkSync(real, alias)
  const r = run(t, ['init', alias])
  assert.match(r.out, /^KEPT .* refused: newline in the resolved path/m); assert.doesNotMatch(r.out, /^MARKED/m)
  assert.ok(!existsSync(join(sibling, '.pipeline-tmp')) && !existsSync(join(real, '.pipeline-tmp')))
  assert.equal(listLines(t).length, 0)
})

test('sweep keeps a listed path that became a symlink to a folder whose name ends in a newline', () => {
  const t = build(); oldSibling(t)
  const d = join(t.dir, 'tf', 'w2'); mkdirSync(d, { recursive: true })
  assert.match(run(t, ['init', d]).out, /^MARKED /)
  const real = `${d}\n`
  mkdirSync(real, { recursive: true }); writeFileSync(join(real, '.pipeline-tmp'), ''); writeFileSync(join(real, 'f.txt'), 'x'); ageAll(real, 8 * DAY)
  rmSync(d, { recursive: true }); symlinkSync(real, d)
  const r = sweep(t)
  assert.ok(existsSync(join(real, 'f.txt')))
  assertKept(r, d, 'refused: not the real path')
})

test('sweep keeps a listed old folder with a plain sub-folder, until it is gone, and removes one with loose files', () => {
  const t = build(); const s = oldSibling(t)
  const n1 = tmpFolder(t, 'n1'); mkdirSync(join(n1, 'notes')); writeFileSync(join(n1, 'notes/n.txt'), 'n'); ageAll(n1, 8 * DAY)
  const n2 = tmpFolder(t, 'n2', { io: 'io-large.notes-old' })
  const n3 = tmpFolder(t, 'n3'); writeFileSync(join(n3, 'keep.txt'), 'k'); ageAll(n3, 8 * DAY)
  const r = sweep(t)
  assertSiblingGone(t, r, s)
  assertKept(r, n1, 'holds files the pipeline did not make')
  assert.ok(existsSync(join(n1, 'clone/.git')) && existsSync(join(n1, '.pipeline-tmp')) && existsSync(join(n1, 'notes/n.txt')) && existsSync(join(n1, 'io-large.x')))
  assertListed(t, n1)
  for (const d of [n2, n3]) { assertRemoved(r, d); assert.ok(!existsSync(d)); assertNotListed(t, d) }
  rmSync(join(n1, 'notes'), { recursive: true })
  const r2 = sweep(t)
  assertRemoved(r2, n1); assert.ok(!existsSync(n1)); assertNotListed(t, n1)
})

test('sweep --dry-run and the real run agree when a listed child comes before its listed parent', () => {
  const t = build(); const s = oldSibling(t)
  const par = join(t.dir, 'tf', 'par'); mkdirSync(par, { recursive: true })
  const kid = join(par, 'kid')
  assert.match(run(t, ['init', par]).out, /^MARKED /); mkdirSync(kid)
  for (const d of [par, kid]) { if (d === kid) assert.match(run(t, ['init', d]).out, /^MARKED /); must(d, 'init', '-q', 'clone'); ageAll(d, 8 * DAY) }
  writeFileSync(listFile(t), `${s}\n${kid}\n${par}\n`)
  const dry = sweep(t, { args: ['--dry-run'] })
  assertRemoved(dry, kid); assertRemoved(dry, par)
  const real = sweep(t)
  assert.equal(real.out, dry.out)
  assert.ok(!existsSync(par))
})
test('sweep --dry-run removes a listed parent whose listed child open-1 comes first, and keeps one whose child is not gone', () => {
  const t = build(); const s = oldSibling(t)
  const mk = name => {
    const par = join(t.dir, 'tf', name); mkdirSync(par, { recursive: true })
    const kid = join(par, 'open-1')
    assert.match(run(t, ['init', par]).out, /^MARKED /); mkdirSync(kid)
    assert.match(run(t, ['init', kid]).out, /^MARKED /)
    must(par, 'init', '-q', 'clone'); must(kid, 'init', '-q', 'clone')
    return { par, kid }
  }
  const a = mk('p1'); const b = mk('p2')
  writeFileSync(join(b.kid, 'notes.txt'), 'fresh')
  for (const d of [a.par, b.par]) ageAll(d, 8 * DAY)
  ageAll(b.kid, 8 * DAY); ageOne(join(b.kid, 'notes.txt'), 2 * DAY)
  writeFileSync(listFile(t), `${s}\n${a.kid}\n${a.par}\n${b.kid}\n${b.par}\n`)
  const before = readFileSync(listFile(t), 'utf8')
  const dry = sweep(t, { args: ['--dry-run'] })
  assertRemoved(dry, a.kid); assertRemoved(dry, a.par)
  assert.ok(dry.lines.indexOf(`REMOVED ${a.kid}`) < dry.lines.indexOf(`REMOVED ${a.par}`))
  assert.ok(!hasLine(dry, new RegExp(`^KEPT ${esc(a.par)} .*open-1 folder`)), dry.out)
  assertKept(dry, b.kid, 'changed in the last 7 days'); assertKept(dry, b.par, 'open-1 folder')
  assert.ok(!hasLine(dry, new RegExp(`^REMOVED ${esc(b.par)}`)))
  assert.ok(existsSync(join(a.kid, 'clone/.git')) && existsSync(join(a.par, 'clone/.git')))
  assert.equal(readFileSync(listFile(t), 'utf8'), before)
  const real = sweep(t)
  assert.equal(real.out, dry.out)
  assert.ok(!existsSync(a.par) && existsSync(b.par))
})
test('sweep removes a listed folder in the state a finished wave leaves it', () => {
  const t = build(); const s = oldSibling(t)
  const d = join(t.dir, 'tf', 'wave'); mkdirSync(d, { recursive: true })
  assert.match(run(t, ['init', d]).out, /^MARKED /)
  must(d, 'init', '-q', 'review-X-r1')
  mkdirSync(join(d, 'ev')); writeFileSync(join(d, 'ev/x.log'), 'l'); writeFileSync(join(d, 'sim.log'), 'l')
  assert.match(run(t, ['clones', d, '--all']).out, /REMOVED/)
  assert.ok(existsSync(join(d, 'sim.log')) && !existsSync(join(d, 'ev')))
  ageAll(d, 8 * DAY)
  const r = sweep(t)
  assertSiblingGone(t, r, s)
  assertRemoved(r, d); assert.ok(!existsSync(d)); assertNotListed(t, d)
})

test('a failed rmdir keeps the folder, puts the marker back with its old mtime and keeps the list line', () => {
  const t = build(); const d = tmpFolder(t, 'a')
  const fr = join(t.dir, 'fakermdir'); mkdirSync(fr); writeFileSync(join(fr, 'rmdir'), '#!/bin/sh\nexit 1\n'); chmodSync(join(fr, 'rmdir'), 0o755)
  const m0 = statSync(join(d, '.pipeline-tmp')).mtimeMs
  const r = sweep(t, { env: { PATHPRE: fr } })
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(d)}`)), r.out)
  assert.ok(existsSync(d)); assert.equal(statSync(join(d, '.pipeline-tmp')).mtimeMs, m0); assertListed(t, d)
  const r2 = sweep(t)
  assertRemoved(r2, d); assert.ok(!existsSync(d)); assertNotListed(t, d)
})

test('a failed rmdir restores the marker mtime when TMPDIR points inside the folder', () => {
  const t = build(); const d = tmpFolder(t, 'a')
  const cache = join(d, 'clone', 'cache'); mkdirSync(cache)
  const fr = join(t.dir, 'fakermdir'); mkdirSync(fr); writeFileSync(join(fr, 'rmdir'), '#!/bin/sh\nexit 1\n'); chmodSync(join(fr, 'rmdir'), 0o755)
  // GNU mktemp puts a bare `mktemp` in TMPDIR, BSD mktemp does not, so the fake makes both act like GNU.
  writeFileSync(join(fr, 'mktemp'), '#!/bin/bash\n[ "$#" -eq 0 ] && set -- "$TMPDIR/tmp.XXXXXX"\nfor m in /usr/bin/mktemp /bin/mktemp; do [ -x "$m" ] && exec "$m" "$@"; done\nexit 1\n'); chmodSync(join(fr, 'mktemp'), 0o755)
  const m0 = statSync(join(d, '.pipeline-tmp')).mtimeMs
  const r = sweep(t, { env: { PATHPRE: fr, TMPDIR: cache } })
  assertKept(r, d, 'cannot remove the folder')
  assert.equal(statSync(join(d, '.pipeline-tmp')).mtimeMs, m0); assertListed(t, d)
})

test('a failed write of the list keeps the old list', () => {
  // Mode trunc: /dev/full fails the truncate on macOS (no such device) and the append on Linux. Mode append: the truncate works and a
  // printf function that fails on that file makes the append fail on every system.
  for (const mode of ['trunc', 'append']) {
    const t = build(); const s = oldSibling(t); tmpFolder(t, 'k', { age: 0 })
    const before = readFileSync(listFile(t), 'utf8')
    const target = mode === 'trunc' ? join(t.dir, 'full') : join(t.dir, 'failing-list')
    if (mode === 'trunc') symlinkSync('/dev/full', target)
    const fm = join(t.dir, 'fakemktemp'); mkdirSync(fm)
    writeFileSync(join(fm, 'mktemp'), `#!/bin/bash\ncase "$1" in *tmp-folders.txt.XXXXXX) echo ${JSON.stringify(target)}; exit 0 ;; esac\nfor m in /usr/bin/mktemp /bin/mktemp; do [ -x "$m" ] && exec "$m" "$@"; done\nexit 1\n`); chmodSync(join(fm, 'mktemp'), 0o755)
    const fn = { 'BASH_FUNC_printf%%': '() {  if [ "$1" = "%s\\n" ] && [ "$2" = "$FAIL_APPEND_LINE" ]; then return 1; fi;\n builtin printf "$@"\n}' }
    const r = sweep(t, { env: { PATHPRE: fm, FAIL_APPEND_LINE: join(t.dir, 'tf', 'k'), ...(mode === 'append' ? fn : {}) } })
    assertRemoved(r, s)
    assert.equal(readFileSync(listFile(t), 'utf8'), before, mode)
    assert.ok(!existsSync(target), mode)
  }
})

test('sweep refuses a listed folder that is the top of a git repo, $HOME, TMPDIR or holds the current checkout', () => {
  const t = build(); const s = oldSibling(t)
  const g = tmpFolder(t, 'gittop'); must(g, 'init', '-q'); ageAll(g, 8 * DAY)
  const raw = d => { mkdirSync(d, { recursive: true }); writeFileSync(join(d, '.pipeline-tmp'), ''); must(d, 'init', '-q', 'clone'); writeFileSync(join(d, 'io-large.x'), 'x'); appendFileSync(listFile(t), `${d}\n`); ageAll(d, 8 * DAY) }
  raw(t.hh); const tt = join(t.dir, 'tt'); raw(tt)
  const co = tmpFolder(t, 'co'); const inner = join(co, 'clone2'); must(t.repo, 'worktree', 'add', '-q', '--detach', inner); ageAll(co, 8 * DAY)
  const r = sweep(t, { folder: inner, env: { TMPDIR: tt } })
  assertSiblingGone(t, r, s)
  assertKept(r, g, 'refused: top of a git repo'); assert.ok(existsSync(join(g, '.git')))
  assertKept(r, t.hh, 'refused:'); assert.ok(existsSync(join(t.hh, 'clone/.git')))
  assertKept(r, tt, 'refused:'); assert.ok(existsSync(join(tt, 'clone/.git')))
  assertKept(r, co, 'holds the current folder'); assert.ok(existsSync(join(co, 'clone/.git')) && existsSync(inner))
  for (const d of [g, t.hh, tt, co]) assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(d)}$`)))
})

test('sweep --dry-run prints the lines of the real run and changes no folder and no list', () => {
  const t = build(); const s = oldSibling(t)
  const fresh = tmpFolder(t, 'fresh'); writeFileSync(join(fresh, 'clone/f.txt'), 'f'); ageAll(fresh, 8 * DAY); ageOne(join(fresh, 'clone/f.txt'), 2 * DAY)
  const open = tmpFolder(t, 'open'); mkdirSync(join(open, 'open-P1')); ageAll(open, 8 * DAY)
  const gone = join(t.dir, 'tf', 'gone'); appendFileSync(listFile(t), `${gone}\n`)
  const unlisted = join(t.dir, 'tf', 'unlisted'); mkdirSync(unlisted); writeFileSync(join(unlisted, '.pipeline-tmp'), ''); must(unlisted, 'init', '-q', 'clone'); ageAll(unlisted, 8 * DAY)
  const snap = () => `${readFileSync(listFile(t), 'utf8')}--${spawnSync('find', [join(t.dir, 'tf')], { encoding: 'utf8' }).stdout.split('\n').sort().join('\n')}`
  const before = snap()
  const dry = sweep(t, { args: ['--dry-run'] })
  assert.equal(snap(), before)
  assertRemoved(dry, s); assert.ok(!hasLine(dry, new RegExp(`^REMOVED (${esc(fresh)}|${esc(open)})`))); assert.ok(!dry.out.includes(unlisted))
  const real = sweep(t)
  assert.equal(real.out, dry.out)
  assert.ok(!existsSync(s)); assertNotListed(t, gone); assert.ok(existsSync(join(unlisted, 'clone')) && existsSync(fresh) && existsSync(join(open, 'open-P1')))
})

// ---- 0.11.1 SA: the worktree pass ----
const stripDry = lines => lines.map(l => l.replace(/ \(dry run: not written\)$/, ''))
const assertNoRemoval = (r, w) => {
  assert.ok(!hasLine(r, /^ARCHIVED/), r.out)
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
  assert.ok(!hasLine(r, new RegExp(`^REMOVED branch ${esc(w.branch)}$`)), r.out)
  assert.ok(existsSync(w.path))
}

for (const state of ['a', 'b', 'c', 'd', 'e']) {
  test(`a dry run keeps a dirty worktree when the archive folder cannot be made (home state ${state})`, () => {
    const ok = (flag, p) => spawnSync('test', [flag, p]).status === 0
    const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
    const a = join(t.home, 'archive')
    if (state === 'a') { chmodSync(t.home, 0o555); assert.ok(!ok('-w', t.home)) }
    if (state === 'b') { writeFileSync(a, 'x'); assert.ok(statSync(a).isFile()) }
    if (state === 'c') { symlinkSync(join(t.dir, 'nowhere'), a); assert.ok(ok('-L', a)); assert.equal(existsSync(a), false) }
    if (state === 'd') { writeFileSync(join(t.dir, 'afile'), 'x'); symlinkSync(join(t.dir, 'afile'), a); assert.ok(ok('-L', a)); assert.ok(statSync(a).isFile()) }
    if (state === 'e') { chmodSync(t.home, 0o655); assert.ok(!ok('-x', t.home)); assert.ok(ok('-w', t.home)) }
    let r
    try { r = sweep(t, { args: ['--dry-run'] }) } finally { chmodSync(t.home, 0o755) }
    assertKept(r, w.path, 'cannot archive'); assertNoRemoval(r, w)
  })
}
test('a file that blocks the archive folder gives the same lines in a dry run and a real run', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  writeFileSync(join(t.home, 'archive'), 'x'); assert.ok(statSync(join(t.home, 'archive')).isFile())
  const dry = sweep(t, { args: ['--dry-run'] }); const real = sweep(t)
  assert.deepEqual(stripDry(dry.lines), real.lines)
  assertKept(real, w.path, 'cannot archive')
  assert.ok(real.lines.includes('KEPT branch worktree-wf_x-1 checked out'), real.out)
  assertNoRemoval(dry, w); assertNoRemoval(real, w)
})
test('a dry run with a writable home and no archive folder predicts the archive and the removal', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  assert.equal(existsSync(join(t.home, 'archive')), false)
  assert.equal(spawnSync('test', ['-w', t.home]).status, 0); assert.equal(spawnSync('test', ['-x', t.home]).status, 0)
  const r = sweep(t, { args: ['--dry-run'] })
  assert.ok(hasLine(r, /^ARCHIVED .* \(dry run: not written\)$/), r.out)
  assertRemoved(r, w.path)
  assert.ok(r.lines.includes('REMOVED branch worktree-wf_x-1'), r.out)
  assert.equal(existsSync(join(t.home, 'archive')), false); assert.ok(existsSync(w.path))
})

const lossy = t => {
  writeFileSync(join(t.repo, '.gitattributes'), '*.lossy filter=lossy\n'); writeFileSync(join(t.repo, 'f.lossy'), 'keep\n')
  must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'lossy'); must(t.repo, 'push', '-q', 'origin', 'main')
  must(t.repo, 'config', 'filter.lossy.clean', "sed '/SECRET/d'"); must(t.repo, 'config', 'core.autocrlf', 'false')
  const w = t.doneWt('wf_x-1')
  writeFileSync(join(w.path, 'f.lossy'), 'keep\nSECRET\n'); must(w.path, 'add', 'f.lossy')
  return w
}
test('a clean worktree with a lossy clean filter or core.autocrlf input is kept with converted files', () => {
  const t = build(); const w = lossy(t); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'status', '--porcelain'), ''); assert.equal(must(w.path, 'check-attr', 'filter', 'f.lossy'), 'f.lossy: filter: lossy')
  for (const args of [['--dry-run'], []]) {
    const r = sweep(t, { args }); assertKept(r, w.path, 'converted files')
    assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
  }
  assert.ok(existsSync(w.path)); assert.equal(readFileSync(join(w.path, 'f.lossy'), 'utf8'), 'keep\nSECRET\n')
  const t2 = build(); must(t2.repo, 'config', 'core.autocrlf', 'input')
  const w2 = t2.doneWt('wf_x-1'); writeFileSync(join(w2.path, 'work'), 'work\r\n'); must(w2.path, 'add', 'work'); ageAll(w2.path, 8 * DAY)
  assert.equal(must(w2.path, 'status', '--porcelain'), '')
  for (const args of [['--dry-run'], []]) {
    const r = sweep(t2, { args }); assertKept(r, w2.path, 'converted files')
    assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w2.path)}`)), r.out)
  }
  assert.ok(existsSync(w2.path))
})
test('a dirty worktree whose only converting file looks clean is kept with converted files and gets no patch', () => {
  const t = build(); const w = lossy(t)
  writeFileSync(join(w.path, 'work'), 'edited\n'); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'status', '--porcelain'), 'M work')
  const r = sweep(t)
  assertKept(r, w.path, 'converted files')
  assert.ok(!hasLine(r, /^ARCHIVED/) && !hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
  assert.equal(archived(t).length, 0); assert.equal(readFileSync(join(w.path, 'f.lossy'), 'utf8'), 'keep\nSECRET\n')
})

// ---- converted files: the sweep reads ids of the candidate files (0.12.0 TF) ----
const commitAll = (t, msg) => { must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', msg); must(t.repo, 'push', '-q', 'origin', 'main') }
const textAuto = t => { writeFileSync(join(t.repo, '.gitattributes'), '* text=auto\n'); commitAll(t, 'text auto') }
const gone = (t, w) => { assert.ok(!existsSync(w.path)); assert.ok(!branches(t).includes(w.branch)) }
const notRemoved = (r, w) => assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)

test('a clean worktree of a repo with text=auto and LF files is removed', () => {
  const t = build(); textAuto(t)
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'check-attr', 'text', 'work'), 'work: text: auto')
  const r = sweep(t)
  assertRemoved(r, w.path); assert.ok(!hasLine(r, /converted files/), r.out); assert.ok(!existsSync(w.path))
})
test('a repo with text=auto and one tracked file with CRLF ends on disk keeps the worktree', () => {
  const t = build(); must(t.repo, 'config', 'core.eol', 'crlf'); textAuto(t)
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  assert.ok(readFileSync(join(w.path, 'a.txt'), 'utf8').includes('\r\n'))
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); notRemoved(r, w)
})
test('a file with a required clean filter that fails keeps the worktree', () => {
  const t = build()
  writeFileSync(join(t.repo, 'x.dat'), 'dat\n'); commitAll(t, 'dat')
  writeFileSync(join(t.repo, '.gitattributes'), '*.dat filter=bad\n'); commitAll(t, 'attr')
  const flag = join(t.dir, 'fail-clean')
  must(t.repo, 'config', 'filter.bad.required', 'true'); must(t.repo, 'config', 'filter.bad.smudge', 'cat')
  must(t.repo, 'config', 'filter.bad.clean', `if [ -e ${flag} ]; then exit 1; fi; cat`)
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  must(w.path, 'status', '--porcelain'); writeFileSync(flag, '')
  assert.equal(must(w.path, 'check-attr', 'filter', 'x.dat'), 'x.dat: filter: bad')
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
test('a file with a filter driver that changes bytes keeps the worktree', () => {
  const t = build()
  must(t.repo, 'config', 'filter.up.clean', 'tr a-z A-Z'); must(t.repo, 'config', 'filter.up.smudge', 'tr A-Z a-z')
  writeFileSync(join(t.repo, '.gitattributes'), '*.dat filter=up\n'); writeFileSync(join(t.repo, 'x.dat'), 'banana\n'); commitAll(t, 'up')
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'check-attr', 'filter', 'x.dat'), 'x.dat: filter: up')
  assert.equal(readFileSync(join(w.path, 'x.dat'), 'utf8'), 'banana\n')
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
test('core.autocrlf=input with only LF files removes a clean worktree', () => {
  const t = build(); must(t.repo, 'config', 'core.autocrlf', 'input')
  assert.equal(must(t.repo, 'config', '--get', 'core.autocrlf'), 'input')
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  assertRemoved(r, w.path); assert.ok(!hasLine(r, /converted files/), r.out)
})
test('a symlink, a gitlink and a file deleted on disk are not candidates', () => {
  const t = build(); must(t.repo, 'config', 'core.autocrlf', 'input')
  symlinkSync('a.txt', join(t.repo, 'ln')); commitAll(t, 'link')
  const w1 = t.doneWt('wf_a-1')
  assert.match(must(w1.path, 'ls-files', '-s', 'ln'), /^120000 /)
  must(t.repo, 'update-index', '--add', '--cacheinfo', `160000,${t.mainSha},sub`); must(t.repo, 'commit', '-qm', 'gitlink'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w2 = t.doneWt('wf_b-1')
  assert.match(must(w2.path, 'ls-files', '-s', 'sub'), /^160000 /)
  const w3 = t.doneWt('wf_c-1'); rmSync(join(w3.path, 'work')); ageAll(w3.path, 8 * DAY)
  assert.ok(!existsSync(join(w3.path, 'work')))
  const r = sweep(t, { args: ['--dry-run'] })
  for (const w of [w1, w2, w3]) assertRemoved(r, w.path)
  assert.ok(hasLine(r, /^ARCHIVED .* \(dry run: not written\)$/), r.out)
  assert.ok(!hasLine(r, /^KEPT/) && !hasLine(r, /cannot/), r.out)
})
test('a regular file that replaced a tracked symlink keeps the worktree', () => {
  const t = build(); must(t.repo, 'config', 'core.autocrlf', 'input')
  symlinkSync('a.txt', join(t.repo, 'ln')); commitAll(t, 'link')
  const w = t.doneWt('wf_x-1')
  rmSync(join(w.path, 'ln')); writeFileSync(join(w.path, 'ln'), 'other bytes\n'); ageAll(w.path, 8 * DAY)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files'); notRemoved(r, w)
  assert.equal(readFileSync(join(w.path, 'ln'), 'utf8'), 'other bytes\n')
})
test('a failed paste of the id rows keeps the worktree', () => {
  const t = build(); must(t.repo, 'config', 'core.autocrlf', 'true')
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'n.txt'), 'x\n'); ageAll(w.path, 8 * DAY)
  const d = fakeGit(t).PATHPRE
  writeFileSync(join(d, 'paste'), '#!/bin/sh\necho "fake paste: failed" >&2\nexit 1\n'); chmodSync(join(d, 'paste'), 0o755)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'none' } })
  keptAndThere(t, r, w, 'converted files'); notRemoved(r, w)
})
test('a candidate whose path holds a newline, ends in CR or starts with a double quote keeps the worktree', () => {
  const names = [['a\nb.txt', null], ['cr.txt\r', 'cr.txt'], ['"q.txt"', 'q.txt']]
  for (const [name, twin] of names) {
    const t = build()
    writeFileSync(join(t.repo, name), 'same\n'); if (twin) writeFileSync(join(t.repo, twin), 'same\n')
    textAuto(t)
    const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
    assert.ok(must(w.path, 'ls-files', '-z').split('\0').includes(name))
    if (name.startsWith('"')) assert.ok(must(w.path, 'ls-files', '-z').split('\0').some((n) => n.startsWith('"')))
    const r = sweep(t)
    keptAndThere(t, r, w, 'converted files')
  }
})
test('a smudge-only filter keeps the worktree, also when both hash-object ids match', () => {
  const t = build()
  must(t.repo, 'config', 'filter.up.clean', 'cat'); must(t.repo, 'config', 'filter.up.smudge', 'tr a-z A-Z')
  writeFileSync(join(t.repo, '.gitattributes'), '*.dat filter=up\n'); writeFileSync(join(t.repo, 'x.dat'), 'banana\n'); commitAll(t, 'up')
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  const f = join(w.path, 'x.dat')
  assert.equal(readFileSync(f, 'utf8'), 'BANANA\n')
  assert.equal(must(w.path, 'hash-object', f), must(w.path, 'hash-object', '--no-filters', f))
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
const iconvOk = spawnSync('iconv', ['-f', 'UTF-8', '-t', 'CP932'], { input: '¥' }).status === 0
test('a file with working-tree-encoding=CP932 whose text holds a yen sign keeps the worktree', { skip: !iconvOk && 'iconv cannot encode to CP932' }, () => {
  const t = build()
  writeFileSync(join(t.repo, 'y.txt'), '¥\n'); commitAll(t, 'y')
  // Adding y.txt again under the new attribute would re-encode its stored text, so only the attribute file is added.
  writeFileSync(join(t.repo, '.gitattributes'), 'y.txt working-tree-encoding=CP932\n')
  must(t.repo, 'add', '.gitattributes'); must(t.repo, 'commit', '-qm', 'attr'); must(t.repo, 'push', '-q', 'origin', 'main')
  const w = t.doneWt('wf_x-1', { addOnly: true }); ageAll(w.path, 8 * DAY)
  const f = join(w.path, 'y.txt')
  const id = must(w.path, 'hash-object', f)
  assert.equal(id, must(w.path, 'hash-object', '--no-filters', f))
  // The stored blob is the yen text, and the attribute would hash the file to another id.
  const stored = must(w.path, 'ls-files', '-s', 'y.txt').split(/\s+/)[1]
  assert.equal(stored, must(t.repo, 'rev-parse', 'main:y.txt'))
  assert.notEqual(stored, id)
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
test('a stored CRLF file under text=auto that is LF on disk keeps the worktree', () => {
  const t = build()
  writeFileSync(join(t.repo, 'c.txt'), 'one\r\ntwo\r\n'); commitAll(t, 'crlf'); textAuto(t)
  const w = t.doneWt('wf_x-1')
  writeFileSync(join(w.path, 'c.txt'), 'one\ntwo\n'); ageAll(w.path, 8 * DAY)
  const f = join(w.path, 'c.txt')
  const id = must(w.path, 'hash-object', f)
  assert.equal(id, must(w.path, 'hash-object', '--no-filters', f))
  assert.notEqual(id, must(w.path, 'ls-files', '-s', 'c.txt').split(/\s+/)[1])
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
test('each failed or short read of the converted-files check keeps the worktree', () => {
  for (const mode of ['hashfail', 'hashnffail', 'stagezfail', 'hashdrop', 'hashnfdrop']) {
    const t = build(); textAuto(t)
    const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
    const fake = fakeGit(t)
    const r = sweep(t, { env: { ...fake, FAKE_GIT_MODE: mode } })
    keptAndThere(t, r, w, 'converted files'); notRemoved(r, w)
    assert.ok(existsSync(fake.FAKE_GIT_DONE), `${mode}: the fake did not answer its call`)
    const r2 = sweep(t, { args: ['--dry-run'] })
    assertRemoved(r2, w.path)
  }
})
test('a file with a working-tree-encoding attribute counts as converted when all three ids match', () => {
  const t = build()
  writeFileSync(join(t.repo, 'asc.txt'), 'hello\n'); writeFileSync(join(t.repo, '.gitattributes'), 'asc.txt working-tree-encoding=CP932\n'); commitAll(t, 'asc')
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  const f = join(w.path, 'asc.txt')
  const id = must(w.path, 'hash-object', f)
  assert.equal(id, must(w.path, 'hash-object', '--no-filters', f))
  assert.equal(id, must(w.path, 'ls-files', '-s', 'asc.txt').split(/\s+/)[1])
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
})
test('under text=auto an edited tracked LF file keeps the worktree and gets no patch', () => {
  const t = build(); textAuto(t)
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'work'), 'other\n'); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'status', '--porcelain'), 'M work')
  const r = sweep(t)
  keptAndThere(t, r, w, 'converted files')
  assert.ok(!hasLine(r, /^ARCHIVED/), r.out); assert.equal(archived(t).length, 0)
})
test('under text=auto an untracked LF file is not converted, so an old worktree is archived', () => {
  const t = build(); textAuto(t)
  const w = t.doneWt('wf_x-1'); writeFileSync(join(w.path, 'new.txt'), 'new\n'); ageAll(w.path, 8 * DAY)
  assert.equal(must(w.path, 'status', '--porcelain'), '?? new.txt')
  assert.equal(must(w.path, 'check-attr', 'text', 'new.txt'), 'new.txt: text: auto')
  const r = sweep(t, { args: ['--dry-run'] })
  assert.ok(hasLine(r, /^ARCHIVED .* \(dry run: not written\)$/), r.out); assertRemoved(r, w.path)
  assert.ok(!hasLine(r, /converted files/), r.out)
})
test('the sweep reads the ids of all candidates with two hash-object calls', () => {
  const t = build(); textAuto(t)
  const w = t.doneWt('wf_x-1'); ageAll(w.path, 8 * DAY)
  const d = join(t.dir, 'logbin'); mkdirSync(d); const log = join(t.dir, 'git-calls')
  writeFileSync(join(d, 'git'), `#!/bin/bash\necho "$*" >> "${log}"\nexec "$REAL_GIT" "$@"\n`); chmodSync(join(d, 'git'), 0o755)
  const r = sweep(t, { env: { PATHPRE: d, REAL_GIT } })
  assertRemoved(r, w.path)
  const calls = readFileSync(log, 'utf8').split('\n').filter(l => / hash-object /.test(` ${l} `))
  assert.equal(calls.length, 2, calls.join('\n'))
  assert.ok(calls.every(l => l.includes('--stdin-paths')))
  assert.equal(calls.filter(l => l.includes('--no-filters')).length, 1)
})

test('a refusal after the read-back names the kept patch, and the patch exists', () => {
  const runs = []
  {
    const t = build()
    writeFileSync(join(t.repo, '.gitignore'), '.env\n'); must(t.repo, 'add', '.'); must(t.repo, 'commit', '-qm', 'ignore'); must(t.repo, 'push', '-q', 'origin', 'main')
    const w = t.doneWt('wf_x-1'); dirty(w)
    runs.push([t, w, { FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'ignore', FAKE_GIT_FILE: join(w.path, '.env') }])
  }
  {
    const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
    mkdirSync(join(w.path, 'later')); writeFileSync(join(w.path, 'later/f'), 'f'); ageAll(w.path, 8 * DAY)
    runs.push([t, w, { FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'repo', FAKE_GIT_FILE: join(w.path, 'later') }])
  }
  {
    const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
    runs.push([t, w, { FAKE_GIT_MODE: 'onapply', FAKE_GIT_ACTION: 'wtref', FAKE_GIT_FILE: w.path }])
  }
  for (const [t, w, env] of runs) {
    const r = sweep(t, { env: { ...fakeGit(t), ...env } })
    const files = archived(t); assert.equal(files.length, 1, r.out)
    assert.ok(r.lines.some(l => l.startsWith(`KEPT ${w.path} `) && l.includes(`patch kept: ${files[0]}`)), r.out)
    assert.ok(existsSync(files[0])); assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
  }
})
test('an edit after the 7-day check and before the forced removal keeps the worktree and names the patch', () => {
  const t = build(); const w = t.doneWt('wf_x-1'); dirty(w)
  const r = sweep(t, { env: { ...fakeGit(t), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'edit', FAKE_GIT_FILE: join(w.path, 'work') } })
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out)
  assert.ok(existsSync(w.path)); assert.ok(readFileSync(join(w.path, 'work'), 'utf8').includes('more'))
  const files = archived(t); assert.equal(files.length, 1); assert.ok(existsSync(files[0]))
  assert.ok(r.lines.some(l => l.startsWith(`KEPT ${w.path} `) && l.includes(`patch kept: ${files[0]}`)), r.out)
})
test('a control byte in the folder name gives a patch name with an underscore, and the lines name a file that exists', () => {
  const name = p => p.split('/').pop()
  const t = build(); const w = t.doneWt('wf_a\nb', { branch: '' }); dirty(w); assert.ok(w.path.includes('\n'))
  const dry = sweep(t, { args: ['--dry-run'] }); const real = sweep(t)
  const P = real.lines.find(l => l.startsWith('ARCHIVED ')).slice(9)
  const D = dry.lines.find(l => l.startsWith('ARCHIVED ')).slice(9).replace(' (dry run: not written)', '')
  assert.ok(existsSync(P)); assert.ok(name(P).startsWith('wf_a_b-')); assert.ok(!/[\x00-\x1f]/.test(name(P))); assert.equal(D, P)
  const t2 = build(); const w2 = t2.doneWt('wf_a\tb', { branch: '' }); dirty(w2)
  const r2 = sweep(t2); const P2 = r2.lines.find(l => l.startsWith('ARCHIVED ')).slice(9)
  assert.ok(name(P2).startsWith('wf_a_b-')); assert.ok(existsSync(P2))
  const t3 = build(); const w3 = t3.doneWt('wf_a\nb', { branch: '' }); dirty(w3)
  const r3 = sweep(t3, { env: { ...fakeGit(t3), FAKE_GIT_MODE: 'onrevlist', FAKE_GIT_ACTION: 'commit', FAKE_GIT_FILE: w3.path } })
  const m = r3.lines.filter(l => l.startsWith(`KEPT ${w3.path.replace(/\n/g, ' ')} `)).map(l => /patch kept: (.*)\)$/.exec(l)).find(Boolean)
  assert.ok(m, r3.out); assert.ok(existsSync(m[1]))
})
test('the header of cleanup.sh says that a newline in a path prints as a space', () => {
  const head = readFileSync(join(root, 'scripts/cleanup.sh'), 'utf8').split(/^usage\(\)/m)[0]
  assert.ok(head.split('\n').some(l => /newline/i.test(l) && /space/i.test(l)))
})
test('an ignored file whose name is only a newline keeps a clean worktree', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  appendFileSync(join(t.repo, '.git/info/exclude'), '?\n'); writeFileSync(join(w.path, '\n'), 'secret\n'); ageAll(w.path, 8 * DAY)
  const ls = spawnSync('git', ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'], { cwd: w.path, encoding: 'utf8' })
  assert.equal(ls.status, 0); assert.equal(ls.stdout, '\n\0'); assert.equal(must(w.path, 'status', '--porcelain'), '')
  const r = sweep(t)
  assertKept(r, w.path, 'ignored files')
  assert.ok(!hasLine(r, new RegExp(`^REMOVED ${esc(w.path)}`)), r.out); assert.equal(readFileSync(join(w.path, '\n'), 'utf8'), 'secret\n')
})
test('a skip-worktree edit made after the early checks of a clean worktree keeps it with hidden changes', () => {
  const t = build(); const w = t.doneWt('wf_x-1')
  const d = join(t.dir, 'hidegit'); mkdirSync(d)
  writeFileSync(join(d, 'git'), `#!/bin/bash
if [[ " $* " == *" rev-list "* ]] && [ ! -e "${join(t.dir, 'hide-done')}" ]; then
  : > "${join(t.dir, 'hide-done')}"
  "$REAL_GIT" -C "${w.path}" update-index --skip-worktree work
  echo 'hidden' > "${join(w.path, 'work')}"
fi
exec "$REAL_GIT" "$@"
`)
  chmodSync(join(d, 'git'), 0o755)
  const r = sweep(t, { env: { PATHPRE: d, REAL_GIT } })
  assertKept(r, w.path, 'hidden changes')
  assert.ok(existsSync(w.path)); assert.equal(readFileSync(join(w.path, 'work'), 'utf8'), 'hidden\n')
})

// ---- the branch pass: default head on GitHub, moves, fresh reads ----
test('a branch at the GitHub default head is kept when local main and origin/main are older', () => {
  const t = build(); const s = sibling(t)
  const head = commitOn(t, t.mainSha, 'gh head'); const other = commitOn(t, t.mainSha, 'other')
  branch(t, 'gh-head-b', { at: head, pulls: MERGED, compare: 'identical' }); branch(t, 'other-b', { at: other, pulls: MERGED, compare: 'identical' })
  put(t, 'repos__o__r__commits__main', { sha: head })
  assert.equal(must(t.repo, 'rev-parse', 'main'), t.mainSha); assert.equal(must(t.repo, 'rev-parse', 'origin/main'), t.mainSha)
  assert.notEqual(head, t.mainSha); assert.notEqual(other, head)
  const dry = sweep(t, { args: ['--dry-run'] })
  assertKept(dry, 'branch gh-head-b', 'default head'); assertRemoved(dry, 'branch other-b'); assert.ok(branches(t).includes('other-b'))
  const r = sweep(t)
  assertKept(r, 'branch gh-head-b', 'default head'); assert.equal(must(t.repo, 'rev-parse', 'refs/heads/gh-head-b'), head)
  assertRemoved(r, 'branch other-b'); assert.ok(!branches(t).includes('other-b')); assertSibling(t, r, s)
})
for (const fail of [false, true]) {
  test(`a failed read of the GitHub default head keeps every branch (read fails: ${fail})`, () => {
    const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
    branch(t, 'done-b', { compare: 'behind' }); branch(t, 'merged-b', { pulls: MERGED })
    if (fail) writeFileSync(join(t.fx, 'repos__o__r__commits__main.GET.error'), 'error connecting to api.github.com')
    assert.equal(existsSync(join(t.fx, 'repos__o__r__commits__main.GET.error')), fail)
    const r = sweep(t)
    assert.equal(r.status, 0)
    if (!fail) { assertRemoved(r, 'branch done-b'); assertRemoved(r, 'branch merged-b'); return }
    assertKept(r, 'branch done-b', 'cannot read'); assertKept(r, 'branch merged-b', 'cannot read')
    assert.ok(!hasLine(r, /^REMOVED branch /), r.out); assert.ok(branches(t).includes('done-b') && branches(t).includes('merged-b'))
  })
}
test('the default head read encodes a # in the default branch name', () => {
  const t = build(); put(t, 'repos__o__r', { default_branch: 'release#stable' })
  sweep(t)
  const log = readFileSync(t.log, 'utf8')
  assert.match(log, /^GET \/repos\/o\/r\/commits\/release%23stable($|\?)/m); assert.doesNotMatch(log, /commits\/release($|\?|#)/m)
})
test('the default head read encodes braces in the default branch name', () => {
  const t = build(); put(t, 'repos__o__r', { default_branch: 'release{owner}' })
  sweep(t)
  const log = readFileSync(t.log, 'utf8')
  assert.match(log, /^GET \/repos\/o\/r\/commits\/release%7Bowner%7D($|\?)/m); assert.doesNotMatch(log, /commits\/releaseo($|\?)/m)
})
test('the sweep reads the GitHub default head once', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha }); t.doneWt('wf_x-1')
  branch(t, 'done-b', { compare: 'behind' }); branch(t, 'merged-b', { pulls: MERGED }); branch(t, 'lone-b', { compare: 'diverged' })
  sweep(t)
  const n = readFileSync(t.log, 'utf8').split('\n').filter(l => /^GET \/repos\/o\/r\/commits\/main($|\?)/.test(l)).length
  assert.equal(n, 1)
})
// A git stand-in that runs one command of the test, once, when a git call that matches cond starts.
const gitHook = (t, cond, action) => {
  const d = join(t.dir, 'evsbgit'); mkdirSync(d); const done = join(t.dir, 'evsb-done')
  writeFileSync(join(d, 'git'), `#!/bin/bash\na=" $* "\nif [[ ${cond} ]] && [ ! -e "${done}" ]; then : > "${done}"; ${action}; fi\nexec "${REAL_GIT}" "$@"\n`)
  chmodSync(join(d, 'git'), 0o755)
  return { d, done }
}
test('a branch that moves after its tip was assessed is not deleted', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  const tip = branch(t, 'a-moved', { compare: 'behind' }); branch(t, 'z-done', { compare: 'behind' })
  const moved = commitOn(t, tip, 'late commit'); assert.notEqual(moved, tip)
  const h = gitHook(t, `$a == *" rev-list "* && $a == *"${tip}"*`, `"${REAL_GIT}" -C "${t.repo}" update-ref refs/heads/a-moved ${moved}`)
  const r = sweep(t, { env: { PATHPRE: h.d } })
  assert.ok(existsSync(h.done), 'the move did not run')
  assert.ok(hasLine(r, /^KEPT branch a-moved( |$)/), r.out); assert.ok(!hasLine(r, /^REMOVED branch a-moved$/), r.out)
  assert.equal(must(t.repo, 'rev-parse', 'refs/heads/a-moved'), moved)
  assertRemoved(r, 'branch z-done'); assert.ok(!branches(t).includes('z-done'))
})
test('a deleted branch loses its branch config, a branch with no config is deleted with no error, a kept branch keeps its config', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  branch(t, 'done-b', { compare: 'behind' }); branch(t, 'noconf-b', { push: false, compare: 'behind' }); branch(t, 'lone-b', { compare: 'diverged' })
  assert.equal(must(t.repo, 'config', '--get', 'branch.done-b.merge'), 'refs/heads/done-b')
  assert.equal(git(t.repo, ['config', '--get-regexp', '^branch\\.noconf-b\\.']).status, 1)
  const r = sweep(t)
  assertRemoved(r, 'branch done-b'); assertRemoved(r, 'branch noconf-b'); assertKept(r, 'branch lone-b', 'no PR')
  assert.ok(!branches(t).includes('done-b') && !branches(t).includes('noconf-b'))
  assert.equal(git(t.repo, ['config', '--get-regexp', '^branch\\.done-b\\.']).status, 1)
  assert.equal(must(t.repo, 'config', '--get', 'branch.lone-b.merge'), 'refs/heads/lone-b')
  assert.ok(r.lines.every(l => /^(REMOVED|KEPT|ARCHIVED|REMOTE) /.test(l)), r.out)
})
test('a worktree that checks the branch out after the first worktree read keeps the branch', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  const tip = branch(t, 'a-late', { compare: 'behind' }); branch(t, 'z-done', { compare: 'behind' })
  const late = join(t.dir, 'late-wt')
  const h = gitHook(t, `$a == *" rev-list "* && $a == *"${tip}"*`, `"${REAL_GIT}" -C "${t.repo}" worktree add -q "${late}" a-late`)
  const r = sweep(t, { env: { PATHPRE: h.d } })
  assert.ok(existsSync(join(late, 'a.txt')), 'the worktree was not added')
  assert.ok(hasLine(r, /^KEPT branch a-late( |$)/), r.out); assert.ok(branches(t).includes('a-late')); assert.equal(must(late, 'rev-parse', 'HEAD'), tip)
  assertRemoved(r, 'branch z-done')
})
test('the branch pass reads GitHub again and keeps a branch whose PR opened after the worktree pass', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  const w = t.doneWt('wf_x-1')
  writeFileSync(join(t.fx, 'evsb-open.json'), JSON.stringify(OPEN))
  renameSync(join(t.bin, 'gh'), join(t.bin, 'gh-evsb'))
  writeFileSync(join(t.bin, 'gh'), `#!/bin/bash\n[ -e "${w.path}" ] || cp "${join(t.fx, 'evsb-open.json')}" "${join(t.fx, `repos__o__r__commits__${w.sha}__pulls.json`)}"\nexec "$(dirname "$0")/gh-evsb" "$@"\n`)
  chmodSync(join(t.bin, 'gh'), 0o755)
  const r = sweep(t)
  assertRemoved(r, w.path); assert.ok(!existsSync(w.path))
  assertKept(r, `branch ${w.branch}`, 'open PR'); assert.ok(branches(t).includes(w.branch))
})

test('a branch that a worktree is rebasing is not deleted', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  branch(t, 'rb', { compare: 'behind' }); branch(t, 'z-done', { compare: 'behind' })
  const wt = join(t.dir, 'rbwt'); must(t.repo, 'worktree', 'add', '-q', wt, 'rb')
  git(wt, ['rebase', '--exec', 'false', 'main'])
  assert.ok(existsSync(join(t.repo, '.git/worktrees/rbwt/rebase-merge')), 'no rebase in progress')
  const r = sweep(t)
  assert.ok(hasLine(r, /^KEPT branch rb( |$)/), r.out)
  assertRemoved(r, 'branch z-done'); assert.ok(branches(t).includes('rb'), r.out)
})

test('a worktree folder deleted by hand does not stop the branch pass', () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha }); branch(t, 'z-done', { compare: 'behind' })
  const wt = join(t.dir, 'gonewt'); must(t.repo, 'worktree', 'add', '-q', '-b', 'scratch', wt, 'main')
  rmSync(wt, { recursive: true, force: true })
  assert.ok(must(t.repo, 'worktree', 'list', '--porcelain').includes('prunable'))
  const r = sweep(t)
  assertRemoved(r, 'branch z-done'); assert.ok(!branches(t).includes('z-done'), r.out)
})

// worktree add --relative-paths needs git 2.48; older git skips this case.
const gitVer = (spawnSync('git', ['--version'], { encoding: 'utf8' }).stdout.match(/(\d+)\.(\d+)/) || []).slice(1).map(Number)
const hasRelPaths = gitVer[0] > 2 || (gitVer[0] === 2 && gitVer[1] >= 48)
test('a branch that a relative-path worktree is rebasing is not deleted', { skip: !hasRelPaths && 'git before 2.48 has no --relative-paths' }, () => {
  const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
  branch(t, 'rp', { compare: 'behind' }); branch(t, 'rp-done', { compare: 'behind' })
  const wt = join(t.dir, 'relwt')
  must(t.repo, 'worktree', 'add', '--relative-paths', '-q', wt, 'rp')
  git(wt, ['rebase', '--exec', 'false', 'main'])
  assert.ok(!readFileSync(join(t.repo, '.git/worktrees/relwt/gitdir'), 'utf8').startsWith('/'))
  assert.ok(existsSync(join(t.repo, '.git/worktrees/relwt/rebase-merge')))
  const r = sweep(t)
  assert.ok(hasLine(r, /^KEPT branch rp( |$)/), r.out); assert.ok(branches(t).includes('rp'), r.out)
  assertRemoved(r, 'branch rp-done')
})
for (const dry of [true, false]) {
  test(`a failed worktree list before the delete keeps the branch (dry run: ${dry})`, () => {
    const t = build(); put(t, 'repos__o__r__commits__main', { sha: t.mainSha })
    const tip = branch(t, 'a-wl', { compare: 'behind' })
    const d = join(t.dir, 'wlgit'); mkdirSync(d); const mark = join(t.dir, 'wl-mark')
    writeFileSync(join(d, 'git'), `#!/bin/bash\na=" $* "\n[[ $a == *" rev-list "* && $a == *"${tip}"* ]] && : > "${mark}"\nif [ -e "${mark}" ] && [[ $a == *" worktree list "* ]]; then exit 1; fi\nexec "${REAL_GIT}" "$@"\n`)
    chmodSync(join(d, 'git'), 0o755)
    const r = sweep(t, { args: dry ? ['--dry-run'] : [], env: { PATHPRE: d } })
    assert.ok(existsSync(mark), 'the hook did not run')
    assertKept(r, 'branch a-wl', 'cannot read the worktrees'); assert.ok(!hasLine(r, /^REMOVED branch a-wl$/), r.out); assert.ok(branches(t).includes('a-wl'))
  })
}
