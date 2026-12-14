// The list rules in the evals writer agent file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
const src = read('workflows/run-wave.js').replace('export const meta', 'const meta')
const runWave = new Function('args', 'agent', 'parallel', 'log', `return (async () => { ${src} })()`)

// The first evals writer prompt of a run with a fake agent.
const writerPrompt = async () => {
  let prompt = null
  const agent = async (p, o) => {
    if (o.label === 'evals:C1') { prompt ??= p; return null }
    if (o.label.startsWith('preflight')) return { ok: true, exists: true, goals: 3, nonGoals: 2, missing: [] }
    return null
  }
  const parallel = async thunks => Promise.all(thunks.map(t => t().catch(() => null)))
  await runWave({ evals: true, repo: 'o/r', tmp: '/x', plan: 'docs/p.md', architecture: 'docs/design.md', goals: 'docs/goals.md', pluginRoot: '/plug', prs: [{ id: 'C1', title: 't', branch: 'b1' }] }, agent, parallel, () => {})
  return prompt
}
const normal = s => s.replace(/`/g, '').replace(/\s+/g, ' ')
const sentencesIn = s => normal(s).split(/(?<=\.)\s/)
const skill = read('skills/pr-pipeline/SKILL.md')
const section = (from, to) => skill.slice(skill.indexOf(from), skill.indexOf(to, skill.indexOf(from)))
const prompt = await writerPrompt()
const rulesPart = prompt.slice(prompt.indexOf('Rules for the list'))
const places = { 'agents/evals-writer.md': read('agents/evals-writer.md'), 'evals prompt rules': rulesPart, 'SKILL.md step 1': section('1. **Implement.**', '\n2. ') }

test('the sim run gave a writer prompt with the shared rules', () => {
  assert.ok(rulesPart.length > 100)
})

for (const [name, text] of Object.entries(places)) {
  test(`${name}: an entry that changes how items are paired gets an eval for equal inputs and one for a partly paired rest`, () => {
    assert.ok(sentencesIn(text).some(s => /equal inputs/i.test(s) && /partly paired/i.test(s) && /paired, matched or compared/i.test(s)))
  })
}

test('the writer file sets stability only on a regression eval and names the number of runs in the check', () => {
  const S = sentencesIn(places['agents/evals-writer.md'])
  assert.ok(S.some(s => /stability/.test(s) && /regression/.test(s) && /flaky/.test(s) && /\bruns\b/.test(s)))
})

test('SKILL.md names the refusal text in step 1 and the flag in step 2', () => {
  assert.ok(places['SKILL.md step 1'].includes('has stability and is not a regression'))
  assert.match(section('2. **Test from a clean clone.**', '\n3. '), /stability/)
})

const rules = readFileSync(new URL('../agents/evals-writer.md', import.meta.url), 'utf8').split('\n').filter(l => l.startsWith('- '))

test('one rule holds the list size for an issue and for a batch PR', () => {
  assert.ok(rules.some(r => r.includes('3 to 6') && r.includes('20')))
})

test('one rule says a quality bar eval needs a check that can fail, with a general rule as the example', () => {
  assert.ok(rules.some(r => r.includes('`quality bar`') && /check that can fail/.test(r) && r.includes('house style')))
})

test('the kind bullets say a text-only check gives the kind quality bar', () => {
  const T = rules.filter(l => l.startsWith('- `kind` is one of') || l.startsWith('- A `quality bar` eval needs its own check')).join(' ')
  const S = T.split(/(?<=\.)\s/)
  const has = (...w) => S.some(t => w.every(x => t.includes(x)))
  assert.ok(has('only reads', 'quality bar'))
  for (const w of ['search', 'doc', 'changelog', 'export', 'test file']) assert.ok(T.includes(w), w)
  assert.ok(has('behaviour', 'error path', 'runs'))
  assert.ok(has('quality bar', 'default branch'))
  assert.ok(has('quality bar', 'refused'))
  assert.ok(has('item', 'regression', 'runs'))
  assert.ok(has('runs', 'test', 'only reads', 'quality bar'))
  assert.ok(S.some(t => /refused/.test(t) && t.includes('item') && t.includes('text-only')))
  assert.ok(has('test file', 'quality bar', 'item'))
})

const sentencesOf = line => line.split(/(?<=\.)\s/)
const afterKinds = (() => {
  const all = readFileSync(new URL('../agents/evals-writer.md', import.meta.url), 'utf8').split('\n')
  const k = all.findIndex(l => l.startsWith('- `kind` is one of'))
  return all.slice(k + 1, all.indexOf('## Disputes')).filter(l => l.startsWith('- '))
})()

test('a bullet after the kinds says an identity rule has a fixture that differs only in the identity', () => {
  assert.ok(afterKinds.some(l => ['identity', 'login', 'App', 'owner', 'fixture', 'differs'].every(w => l.includes(w)) && /not count/.test(l)))
})

test('a bullet after the kinds says a regression eval holds its result in the test and a skipped compare is refused', () => {
  assert.ok(afterKinds.some(l => {
    const S = sentencesOf(l)
    return S.some(t => t.includes('`regression`') && t.includes('expected result') && /in the test/.test(t)) &&
      S.some(t => /compar/.test(t) && t.includes('default branch') && /skip/.test(t) && /refuse/.test(t))
  }))
})
