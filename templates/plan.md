# Plan for <version>

<One paragraph: the goal of this release, who reads its output, and what is in and out. Each item is one small PR. A PR is done when its acceptance test passes in CI, an adversarial review reports no blockers or majors, and it is squash-merged.>

## Goals this release serves

<Name the product goals (from the goals document) this release moves forward, and any non-goal it comes close to. The product-fit review checks every entry against this.>

## Findings

| Finding | Issue | What is wrong |
| --- | --- | --- |
| <what a user saw> | #<n> | <why it matters> |

## Scope

In:

| Group | Issues | Size |
| --- | --- | --- |
| <name> | #<n>, #<n> | S / M / L |

Not in:

| Issue | Why it waits |
| --- | --- |
| #<n> | <reason> |

## States

<Optional. Use it when the plan adds states (a status, a mode, a lock). The reviewer reports a state that nothing ends.>

| State | How it starts | What ends it |
| --- | --- | --- |
| <name> | <trigger> | <exit> |

## Order and waves

```mermaid
flowchart LR
  W1[Wave 1: A01, A02, A03] --> W2[Wave 2: B01]
```

<One-line summary of the diagram. Then why this order: which entries share files, which build on others.>

## Rules for every PR

- <Hard rules from AGENTS.md that matter for this plan, in short.>
- Each PR adds a regression test that fails when the change is removed. The PR description says how that was checked.
- Each negative test checks that its input really contains what the check looks for. A test that passes because the input never had it proves nothing (for example, a compressed body that no longer holds the literal text).
- Entries in one wave can touch the same file when they edit different parts of it. Each Touches line names the function or section of a shared file. Entries that edit the same part go in different waves.
- New e2e tests go in new files. Named exceptions: <entry and file>.
- CHANGELOG: this plan PR adds the `## <version>` heading with one marker per PR, a blank line between each pair. Each PR replaces only its own marker.

```markdown
## <version>

<!-- A01 -->

<!-- A02 -->
```

## PRs

### Wave 1

**A01 <Title> (#<n>).** Round cap <n>. Touches: `<file>`, `<file>`, `<test file>`, `<doc page the change affects>`, `CHANGELOG.md` (the A01 marker).
- <What changes, in concrete terms: functions, messages, field names. Each behaviour and each invariant of the entry is its own bullet, because the evals writer maps one item to each bullet.>
- <Edge cases and what the output says in each, one bullet for each.>
Invariants: <optional; required for an entry that adds a check (a gate, a guard, a refusal or a trust rule). One sentence per property that must hold for every input.>
Algorithm: <yes when the entry adds or changes an algorithm; leave the line out otherwise. An algorithm entry needs a time bound, a size limit and a reference eval (a slow, simple version of the same function, compared on generated inputs), or a written reason for the reference.>
Evals:

| Id | Kind | What must be true | How to check |
| --- | --- | --- | --- |
| A01-1 | behaviour | <one plain sentence a person can read> | <the command or steps, with the expected result> |
| A01-2 | error path | <what happens on bad input> | <the command or steps> |

An entry that changes how items are paired, matched or compared needs an eval for equal inputs and one for a partly paired rest. A `regression` eval for a flaky test that is stable now can carry `stability: true`, with a check that names the number of runs. A PR with such a passing eval goes to the maintainer, because it never failed before the fix.

Regression test: <the unit and e2e tests, with fixture inputs>.
Acceptance: <the command that passes>, and <the test> fails on the old code because <reason>.
QA: <optional. What a person would try by hand: commands, inputs, combinations with existing options. Leave it out for refactors and internal changes that add or change no script, workflow step or role agent. For a script, a workflow step or a role agent, the QA line runs the built thing read-only on real input, such as a real file from the default branch, and made-up input alone is not enough.>

### Wave 2

**B01 <Title>.** Touches: ...

## Flagged concerns

- <Anything the reviewer or the person must decide, with the default you chose.>
