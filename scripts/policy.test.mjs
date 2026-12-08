import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    if (name === '.DS_Store' || name === '__pycache__') return []
    const path = join(dir, name)
    return statSync(path).isDirectory() ? walk(path) : [path]
  })
}

test('adapter overlays match tree copies byte for byte', () => {
  assert.equal(
    readFileSync(join(ROOT, 'adapter', 'se.md'), 'utf8'),
    readFileSync(join(ROOT, 'tree', 'docs', 'harness', 'se.md'), 'utf8'),
  )
  assert.equal(
    readFileSync(join(ROOT, 'adapter', 'enhancements.md'), 'utf8'),
    readFileSync(join(ROOT, 'tree', 'docs', 'harness', 'enhancements.md'), 'utf8'),
  )
  const overlayDir = join(ROOT, 'adapter', 'poteto-mode')
  for (const rel of [
    'scripts/design_preflight.py',
    'scripts/pre_pr_gate.py',
    'scripts/readonly_guard.py',
    'references/preflight-and-pr-gates.md',
  ]) {
    assert.ok(existsSync(join(overlayDir, rel)), `missing adapter overlay ${rel}`)
  }
  const overlayFiles = walk(overlayDir)
  assert.ok(overlayFiles.length >= 6, 'expected poteto-mode overlay scripts and references')
  for (const source of overlayFiles) {
    const rel = relative(overlayDir, source)
    const target = join(ROOT, 'tree', 'skills', 'poteto-mode', rel)
    assert.ok(existsSync(target), `missing tree copy for ${rel}`)
    assert.deepEqual(readFileSync(source), readFileSync(target), `tree copy drifted for ${rel}`)
  }
})

test('the super.engineering port replaces Orca plugin artifacts', () => {
  for (const rel of ['orca-plugin.json', 'main.mjs', 'adapter/orca.md', '.agents/skills/verify-pstack-orca/SKILL.md']) {
    assert.equal(existsSync(join(ROOT, rel)), false, `retired Orca artifact remains: ${rel}`)
  }
  assert.ok(existsSync(join(ROOT, 'package.json')), 'missing CLI package.json')
  assert.ok(existsSync(join(ROOT, '.agents', 'skills', 'verify-pstack-se', 'SKILL.md')), 'missing verify-pstack-se skill')
})

test('adapter/se.md covers every Cursor term required by scripts/build-tree.mjs', () => {
  const buildScript = readFileSync(join(ROOT, 'scripts', 'build-tree.mjs'), 'utf8')
  const adapter = readFileSync(join(ROOT, 'adapter', 'se.md'), 'utf8')
  const keys = [...buildScript.matchAll(/\{\s*key:\s*(["'`])(.+?)\1\s*,/g)].map((m) => m[2])
  assert.ok(keys.length >= 25, 'expected build-tree TERMS keys')
  for (const key of keys) {
    assert.ok(adapter.includes(key), `adapter/se.md is missing TERMS key: ${key}`)
  }
  assert.ok(adapter.includes('Run another pstack skill'))
})

test('fork model defaults and policy invariants are present', () => {
  const models = readFileSync(join(ROOT, 'adapter', 'pstack-models.md'), 'utf8')
  const adapter = readFileSync(join(ROOT, 'adapter', 'se.md'), 'utf8')
  const enhancements = readFileSync(join(ROOT, 'adapter', 'enhancements.md'), 'utf8')

  for (const line of [
    'delegate-external-docs: true',
    'explore: cursor composer-2.5',
    'generalPurpose: cursor composer-2.5',
    'judgment: antigravity gemini-4-neon xhigh',
    'prose: antigravity gemini-4-hydrogen high',
    'e2e: antigravity gemini-4-neon high',
    'arena runners: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh',
    'arena cross-judge pool: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh',
    'interrogate reviewers: codex gpt-6.2-astra high, antigravity gemini-4-neon xhigh',
    'comment-review: antigravity gemini-4-hydrogen medium',
  ]) {
    assert.ok(models.includes(line), `adapter/pstack-models.md missing: ${line}`)
  }

  for (const phrase of [
    'enhancements.md',
    'Observed-Red TDD',
    'delegate-external-docs',
    'Git delivery stays with the coordinator',
    'comment-review',
    'Parent review',
    'Interrogate working-tree copy',
    '<project>/.pstack-models.md',
    'se team run',
    'se layout capabilities --output json',
    'readonly_guard.py snapshot',
    'super.engineering custom role set',
  ]) {
    assert.ok(adapter.includes(phrase), `adapter/se.md missing: ${phrase}`)
  }

  for (const phrase of [
    'Observed-Red TDD',
    'executed',
    'independent_recheck',
    'historical_secondary',
    'Recipient review',
    'CI handoff',
    'task_evidence.py',
    'guarded_document.py',
    'validation-evidence.py',
    'design_preflight.py',
    'pre_pr_gate.py',
    'readonly_guard.py',
  ]) {
    assert.ok(enhancements.includes(phrase), `adapter/enhancements.md missing: ${phrase}`)
  }
})

test('every build-time rewrite in adapter/rewrites.json is applied to tree/', () => {
  const rewrites = JSON.parse(readFileSync(join(ROOT, 'adapter', 'rewrites.json'), 'utf8'))
  assert.ok(Array.isArray(rewrites) && rewrites.length >= 18, 'expected strong-binding rewrites')
  for (const [index, entry] of rewrites.entries()) {
    assert.ok(entry.file && entry.find && entry.replace, `rewrite #${index + 1} missing required fields`)
    const target = join(ROOT, 'tree', entry.file)
    assert.ok(existsSync(target), `missing rewrite target tree/${entry.file}`)
    const text = readFileSync(target, 'utf8')
    assert.ok(text.includes(entry.replace), `rewrite #${index + 1} (${entry.file}) not applied in tree/`)
    if (!entry.replace.includes(entry.find)) {
      assert.ok(!text.includes(entry.find), `rewrite #${index + 1} (${entry.file}) still has unreplaced find text`)
    }
  }
})

test('adapter enforces human-invoked pstack model dispatch and non-pstack opt-in boundary', () => {
  const adapter = readFileSync(join(ROOT, 'adapter', 'se.md'), 'utf8')
  const normalized = adapter.replaceAll('\\|', '|')
  for (const phrase of [
    'explicit human invocation of a pstack skill',
    'configured role models in the active `pstack-models.md` via `se`',
    'unless the human explicitly asks for single-agent or native-subagent execution',
    'absent from `pstack-models.md`, commented out, or set to `auto` / `inherit-parent`',
    'Outside a human-invoked pstack skill',
    'not merely a provider mention',
    'ordinary review',
    'native subagent request',
    'enabled capability',
    'se agent send --to label:<name> --prompt <text> [--queue|--steer]',
    'se agent send --from-file <path>',
    'Read <pstack>/skills/poteto-mode/worker.md before anything else.',
    'devin swe-2-1-medium xhigh',
  ]) {
    assert.ok(normalized.includes(phrase), `adapter/se.md missing: ${phrase}`)
  }
  assert.ok(!normalized.includes('devin swe-2-1-xhigh'), 'adapter keeps the invalid Devin model example')
  assert.ok(
    !normalized.includes('names another provider or model, or asks for orchestration'),
    'provider mentions must not authorize orchestration',
  )
})

test('poteto-agent file-indirection prompts put worker.md on line one', () => {
  const adapter = readFileSync(join(ROOT, 'adapter', 'se.md'), 'utf8')
  const prompt = "$'Read <pstack>/skills/poteto-mode/worker.md before anything else.\\nRead /absolute/path/to/<task-dir>/brief-<role>.md next and follow it.'"
  assert.ok(
    adapter.split(prompt).length - 1 >= 2,
    'layout and team short prompts must both start with worker.md and point at the role brief on line two',
  )
})

test('generated skill rewrites bind human-invoked pstack roles to pstack-models.md with native fallback when unconfigured', () => {
  const rewrites = JSON.parse(readFileSync(join(ROOT, 'adapter', 'rewrites.json'), 'utf8'))
  const how = rewrites.filter((entry) => entry.file === 'skills/how/SKILL.md')
  assert.ok(how.length > 0, 'missing /how rewrite')
  for (const entry of how) {
    assert.match(entry.replace, /`explore` role from the active `pstack-models\.md` via `se`/, '/how rewrite must dispatch configured explore role via se')
    assert.match(entry.replace, /native read-only subagent|current agent/, '/how rewrite must fall back to current agent or native read-only subagent when unconfigured')
  }

  const poteto = rewrites.filter((entry) => entry.file === 'skills/poteto-mode/SKILL.md').map((entry) => entry.replace).join('\n')
  assert.match(poteto, /human-invoked pstack skill/i)
  assert.match(poteto, /pstack-models\.md/)
  assert.match(poteto, /native subagent/i)
  for (const entry of rewrites) {
    assert.ok(
      !entry.replace.includes('Use delegated `se` roles only when the human explicitly requested orchestration'),
      `${entry.file} rewrite still blocks human-invoked pstack skills from using configured models`,
    )
  }
})

test('building and checking the tree uses Git executable modes', { skip: process.platform === 'win32' }, async (t) => {
  const fixture = mkdtempSync(join(tmpdir(), 'pstack-tree-mode-'))
  t.after(() => rmSync(fixture, { recursive: true, force: true }))
  function make(path, content = '') {
    const target = join(fixture, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
    return target
  }
  const script = make('fork/scripts/build-tree.mjs')
  copyFileSync(join(ROOT, 'scripts', 'build-tree.mjs'), script)
  make('fork/adapter/se.md')
  const executable = make('fork/adapter/poteto-mode/scripts/gate.py', '#!/usr/bin/env python3\n')
  chmodSync(executable, 0o755)
  make('cursor/pstack/skills/poteto-mode/SKILL.md', '---\nname: poteto-mode\n---\n# Poteto mode\n')
  mkdirSync(join(fixture, 'cursor/pstack/agents'), { recursive: true })
  make('cursor/pstack/docs/guide/index.md')
  make('cursor/pstack/README.md')
  make('cursor/pstack/LICENSE')
  make('cursor/pstack/plugin.json', '{"version":"0.0.0"}')
  make('cursor/cursor-team-kit/skills/deslop/SKILL.md')
  make('cursor/cursor-team-kit/LICENSE')
  make('matt/LICENSE')
  for (const name of [
    'productivity/grilling', 'productivity/writing-for-agents', 'engineering/diagnosing-bugs',
    'engineering/research', 'engineering/wizard',
  ]) {
    make(`matt/skills/${name}/SKILL.md`)
  }
  const repos = ['cursor', 'matt'].map((name) => join(fixture, name))
  for (const path of repos) {
    execFileSync('git', ['-C', path, 'init', '-q'])
    execFileSync('git', ['-C', path, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'fixture', '--allow-empty'])
  }
  execFileSync(process.execPath, [script, ...repos])
  const generated = join(fixture, 'fork/tree/skills/poteto-mode/scripts/gate.py')
  assert.equal(statSync(generated).mode & 0o777, 0o755)
  const check = () => execFileSync(process.execPath, [script, ...repos, '--check'], { encoding: 'utf8' })
  await t.test('different permission bits with the same executability pass', () => {
    chmodSync(executable, 0o775)
    assert.match(check(), /tree\/ is up to date/)
  })
  await t.test('stale executable bit on a non-executable overlay fails', () => {
    chmodSync(executable, 0o644)
    assert.throws(check, (error) => error.status === 1 && error.stdout.includes('gate.py'))
  })
})
