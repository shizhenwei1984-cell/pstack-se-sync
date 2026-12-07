import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('review-finding-triage encodes mechanical pre-filter, security-first gate, edge-case bounds, follow-up tracking, and 2-round cap', () => {
  const overlay = readFileSync(join(ROOT, 'adapter', 'poteto-mode', 'references', 'review-finding-triage.md'), 'utf8')
  const generated = readFileSync(join(ROOT, 'tree', 'skills', 'poteto-mode', 'references', 'review-finding-triage.md'), 'utf8')
  assert.equal(generated, overlay, 'tree copy must match adapter overlay byte for byte')

  const requiredTokens = [
    'Step 1 → Step 2 → Step 3 → Step 4',
    '`P1`',
    '`P2`',
    '`P3`',
    '`S1`',
    '`S2`',
    '`S3`',
    '`S4`',
    '`E1`',
    '`E2`',
    '`E3`',
    '`E4`',
    'never deferred as edge cases',
    '≥ 2 independent unlikely faults',
    '≤ 2 files',
    '≤ 20 changed lines',
    'Zero-`MUST_FIX` stop',
    'Hard cap of 2 fix-and-re-verify rounds',
    'mechanically `DEFER`',
    'gh issue create',
    'recurrence frequency',
    'Required reviewer brief fields',
    'Required triage ledger',
  ]
  for (const token of requiredTokens) {
    assert.ok(overlay.includes(token), `missing rubric token: ${token}`)
  }

  // Mechanical ordering: security/data gate (Step 2) must precede edge-case deferral (Step 3),
  // and loop termination (Step 4) must follow Step 3.
  const step1 = overlay.indexOf('### Step 1:')
  const step2 = overlay.indexOf('### Step 2:')
  const step3 = overlay.indexOf('### Step 3:')
  const step4 = overlay.indexOf('### Step 4:')
  assert.ok(step1 > 0 && step2 > step1 && step3 > step2 && step4 > step3, 'steps must appear in strict 1→2→3→4 order')
})

test('poteto-mode, review-bearing playbooks, interrogate, and enhancements point to review-finding-triage.md', () => {
  const poteto = readFileSync(join(ROOT, 'tree', 'skills', 'poteto-mode', 'SKILL.md'), 'utf8')
  assert.ok(poteto.includes('references/review-finding-triage.md'))
  assert.ok(poteto.includes('2-round fix cap'))
  assert.ok(poteto.includes('Only `MUST_FIX` findings open a fix wave'))

  for (const file of [
    'tree/skills/poteto-mode/playbooks/feature.md',
    'tree/skills/poteto-mode/playbooks/bug-fix.md',
    'tree/skills/poteto-mode/playbooks/autopilot-full.md',
    'tree/skills/poteto-mode/playbooks/shipping.md',
  ]) {
    const text = readFileSync(join(ROOT, file), 'utf8')
    assert.ok(text.includes('../references/review-finding-triage.md'), `${file} must point to review-finding-triage.md`)
  }

  const interrogate = readFileSync(join(ROOT, 'tree', 'skills', 'interrogate', 'SKILL.md'), 'utf8')
  assert.ok(interrogate.includes('../poteto-mode/references/review-finding-triage.md'))
  assert.ok(interrogate.includes('affected HEAD file and line'), 'interrogate brief must require affected HEAD file/line')
  assert.ok(interrogate.includes('S1/S2'), 'interrogate brief must require explicit S1/S2 security/data-loss statement')
  assert.ok(interrogate.includes('exact public trigger preconditions'), 'interrogate brief must require exact public trigger preconditions')

  const enhancements = readFileSync(join(ROOT, 'adapter', 'enhancements.md'), 'utf8')
  assert.ok(enhancements.includes('review-finding-triage.md'))
})
