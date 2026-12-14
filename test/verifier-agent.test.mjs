import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const body = read('agents/verifier.md').replace(/^---\n[\s\S]*?\n---\n/, '');

test('verifier gives each eval id one result and never changes the list', () => {
  assert.match(body, /exactly one result: `pass`, `fail` or `ci`/);
  assert.match(body, /Never change, reword, drop or skip an eval/);
});

test('verifier uses ci only for a refused command and names the check', () => {
  assert.match(body, /Use `ci` only when a permission check denied the command/);
  assert.match(body, /set `ciCheck`/);
});

test('verifier adds at most 3 checks of its own', () => {
  assert.match(body, /up to 3 checks of your own/);
});

test('verifier has the same Rules block as the other agents', () => {
  const tester = read('agents/tester.md');
  assert.equal(body.slice(body.indexOf('## Rules')), tester.slice(tester.indexOf('## Rules')));
});

test('verifier has the tester related-tests and acceptance rules', () => {
  assert.match(body, /import or name the modules the PR touches/);
  assert.match(body, /at most 10 other files/);
  assert.match(body, /`declared` is true only when the plan entry has an Acceptance line that names a runnable test/);
  assert.match(body, /character for character/);
  assert.match(body, /never a sentence/);
});

test('template has ciChecks', () => {
  assert.deepEqual(JSON.parse(read('templates/pipeline.json')).ciChecks, ['ci']);
});

test('E03b-4 and E03b-7: the break check pushes nothing, restores the clone and treats added and changed files differently', () => {
  assert.match(body, /Never push, and never touch the branch/);
  assert.match(body, /then restore the clone/);
  assert.match(body, /Reset a file the PR changes with `git checkout \$\(git merge-base origin\/HEAD HEAD\) -- <file>`/);
  assert.match(body, /Delete a file the PR adds, because it is not on `origin\/HEAD`/);
});

test('E03b-10: a load, import, syntax, missing-file or exit 127 error is not-run, not a proof', () => {
  assert.match(body, /fails without the change for any reason other than a load, import, syntax, missing-file or exit 127 error/);
  assert.match(body, /A load, import, syntax, missing-file or exit 127 error is not that/);
  assert.match(body, /set `not-run`\. A `not-run` reason in `breakWhy` names which cause applied/);
  assert.doesNotMatch(body, /own assertion/);
});

test('E03b-8 and E03b-9: kinds that pass by design are not-applicable, an unmapped eval is not-run, a ci eval gets none', () => {
  assert.match(body, /`not-applicable` for kinds `regression`, `quality bar`, `size limit`, `time bound` and `reference`/);
  assert.match(body, /cannot map the eval to a test/);
  assert.match(body, /A `ci` eval gets no break check/);
});

test('F659: a tests-only branch gets not-applicable and no break check', () => {
  assert.match(body, /a script found that every file the PR changes is a test[^.]*`not-applicable`[^.]*`tests only: no change to take out`/);
});

const sentencesOf = text => text.replace(/`/g, '').split(/(?<=\.)\s/);

test('VE-11: the role file holds the script rule, the guard rule, the never rule and the no-test cause', () => {
  const S = sentencesOf(body);
  assert.ok(S.some(s => /script/i.test(s) && /no test file/i.test(s) && /without the change/.test(s)));
  assert.ok(S.some(s => /guard/i.test(s) && /fails-without-change/.test(s)));
  assert.ok(S.some(s => /never/i.test(s) && /not-applicable/.test(s) && /behaviour/.test(s) && /error path/.test(s)));
  assert.ok(S.some(s => /no test for the eval/.test(s) && /neither/i.test(s) && /command/.test(s)));
});
