// Places pstack on this machine: one full copy in the pstack home, and one stub per skill in each agent's skills folder.
import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TREE = join(dirname(fileURLToPath(import.meta.url)), 'tree')
const MARKER = '.pstack-se-sync.json'
export const FOREIGN_MARKERS = ['.pstack-orca-sync.json']
const MODELS_FILE = 'pstack-models.md'
const DEFAULT_MODELS = join(dirname(fileURLToPath(import.meta.url)), 'adapter', MODELS_FILE)
const CODEX_POLICY = join('agents', 'openai.yaml')
const PREFIX_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*-?$/
const SKILL_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

// Same global skill folders the agents use on this machine.
export function agentRoots(home = homedir()) {
  return [
    { agent: 'claude', agentHome: join(home, '.claude'), skills: join(home, '.claude', 'skills') },
    { agent: 'codex', agentHome: join(home, '.codex'), skills: join(home, '.agents', 'skills'), codexPolicy: true },
    { agent: 'antigravity', agentHome: join(home, '.gemini'), skills: join(home, '.gemini', 'config', 'skills') },
    { agent: 'cursor', agentHome: join(home, '.cursor'), skills: join(home, '.cursor', 'skills') },
    { agent: 'grok', agentHome: join(home, '.grok'), skills: join(home, '.grok', 'skills') },
    { agent: 'opencode', agentHome: join(home, '.config', 'opencode'), skills: join(home, '.config', 'opencode', 'skills') },
    { agent: 'pi', agentHome: join(home, '.pi'), skills: join(home, '.pi', 'agent', 'skills') }
  ]
}

export function pstackHome(home = homedir()) {
  return join(resolve(home), '.pstack-se-sync')
}

export function validatePrefix(prefix = '', skills = []) {
  if (typeof prefix !== 'string' || !(prefix === '' || PREFIX_PATTERN.test(prefix))) {
    throw new Error(`prefix must be empty or lowercase kebab-case: ${JSON.stringify(prefix)}`)
  }
  for (const skill of skills) {
    const placed = `${prefix}${skill}`
    if (placed.length > 64 || !SKILL_PATTERN.test(placed)) {
      throw new Error(`prefix ${JSON.stringify(prefix)} makes invalid skill folder ${JSON.stringify(placed)}`)
    }
  }
  return prefix
}

const forward = (path) => path.split('\\').join('/')

// Why lstat: a link, even a dangling one, is the user's own entry and must not be followed or replaced.
function entryKind(path) {
  try {
    const stat = lstatSync(path)
    return stat.isSymbolicLink() ? 'link' : stat.isDirectory() ? 'dir' : 'file'
  } catch {
    return 'none'
  }
}

function isFolder(path) {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

function isOurs(dir) {
  return entryKind(dir) === 'dir' && entryKind(join(dir, MARKER)) === 'file'
}

function markerFor(dir) {
  try {
    return JSON.parse(readFileSync(join(dir, MARKER), 'utf8'))
  } catch {
    return {}
  }
}

function markerMatches(dir, prefix) {
  return (markerFor(dir).prefix ?? '') === prefix
}

function removeIfEmpty(dir) {
  try {
    if (entryKind(dir) === 'dir' && readdirSync(dir).length === 0) rmdirSync(dir)
  } catch {
    // Someone else is using the folder; leaving it is harmless.
  }
}

function stub(skill, source, target, prefix) {
  const frontmatter = source.match(/^---\r?\n[\s\S]*?\r?\n---/)?.[0]
  if (!frontmatter) throw new Error(`skills/${skill}/SKILL.md has no frontmatter`)
  const placed = `${prefix}${skill}`
  const renamed = frontmatter.replace(/^name:\s*.*$/m, `name: ${placed}`)
  if (renamed === frontmatter && !/^name:/m.test(frontmatter)) throw new Error(`skills/${skill}/SKILL.md has no name in frontmatter`)
  const root = forward(target)
  return `${renamed.replace(/\r\n/g, '\n')}

# ${placed}

This is a stub. pstack is installed at \`${root}\`.

1. Read \`${root}/docs/harness/se.md\` once per session.
2. Read \`${root}/skills/${skill}/SKILL.md\` in full and follow it. Relative links in that file resolve from its own folder.
`
}

export function install({ home = homedir(), tree = TREE, defaultModels = DEFAULT_MODELS, dryRun = false, agentBundle, prefix = '' } = {}) {
  home = resolve(home)
  const target = pstackHome(home)
  const version = readFileSync(join(tree, 'VERSION'), 'utf8').trim()
  const skills = readdirSync(join(tree, 'skills'))
  validatePrefix(prefix, skills)
  const activeNames = new Set(skills.map((skill) => `${prefix}${skill}`))
  const modelsTarget = join(target, MODELS_FILE)
  const shouldSeedModels = Boolean(defaultModels) && entryKind(modelsTarget) === 'none' && entryKind(defaultModels) === 'file'
  if (!dryRun) {
    mkdirSync(target, { recursive: true })
    // Why entry by entry: the user's model choices live beside these and must survive a copy that fails halfway.
    for (const name of readdirSync(tree)) {
      if (name === 'VERSION') continue
      rmSync(join(target, name), { recursive: true, force: true })
      cpSync(join(tree, name), join(target, name), { recursive: true })
    }
    if (shouldSeedModels) cpSync(defaultModels, modelsTarget)
  }
  const agents = []
  for (const { agent, agentHome, skills: root, codexPolicy } of agentRoots(home)) {
    if (!isFolder(agentHome)) {
      agents.push({ agent, root, status: 'not-installed', placed: 0, skipped: [] })
      continue
    }
    if (entryKind(root) !== 'none' && !isFolder(root)) {
      agents.push({ agent, root, status: 'blocked', placed: 0, skipped: [] })
      continue
    }
    if (!dryRun && isFolder(root)) {
      for (const name of readdirSync(root)) {
        const dir = join(root, name)
        if (!activeNames.has(name) && isOurs(dir)) removeStub(dir)
      }
    }
    const skipped = []
    let placed = 0
    for (const skill of skills) {
      const placedName = `${prefix}${skill}`
      const dir = join(root, placedName)
      // Why: anything already there without our marker is the user's own; never overwrite it.
      if (entryKind(dir) !== 'none' && !isOurs(dir)) {
        skipped.push(skill)
        continue
      }
      placed += 1
      if (dryRun) continue
      mkdirSync(dir, { recursive: true })
      const source = readFileSync(join(tree, 'skills', skill, 'SKILL.md'), 'utf8')
      writeFileSync(join(dir, 'SKILL.md'), stub(skill, source, agentBundle ?? target, prefix))
      writeFileSync(join(dir, MARKER), `${JSON.stringify({ version, skill, prefix })}\n`)
      // Why: Codex ignores `disable-model-invocation`; its own policy file keeps a manual skill manual.
      if (codexPolicy && /^disable-model-invocation:\s*true\s*$/m.test(source)) {
        mkdirSync(join(dir, 'agents'), { recursive: true })
        writeFileSync(join(dir, CODEX_POLICY), 'policy:\n  allow_implicit_invocation: false\n')
      } else {
        rmSync(join(dir, CODEX_POLICY), { force: true })
        removeIfEmpty(join(dir, 'agents'))
      }
    }
    agents.push({ agent, root, status: 'ok', placed, skipped })
  }
  if (!dryRun) {
    const pendingVersion = join(target, 'VERSION.next')
    cpSync(join(tree, 'VERSION'), pendingVersion)
    renameSync(pendingVersion, join(target, 'VERSION'))
  }
  return { home: target, version, dryRun, seededModels: shouldSeedModels, prefix, agents }
}

export function refreshInstalled({ home = homedir(), tree = TREE, defaultModels = DEFAULT_MODELS, agentBundle, prefix = '' } = {}) {
  const installed = join(pstackHome(home), 'VERSION')
  if (entryKind(installed) !== 'file') return null
  if (readFileSync(installed).equals(readFileSync(join(tree, 'VERSION')))) return null
  return install({ home, tree, defaultModels, agentBundle, prefix })
}

function removeStub(dir) {
  for (const file of ['SKILL.md', MARKER, CODEX_POLICY]) rmSync(join(dir, file), { force: true })
  removeIfEmpty(join(dir, 'agents'))
  removeIfEmpty(dir)
}

export function uninstall({ home = homedir(), tree = TREE, dryRun = false, prefix = '' } = {}) {
  home = resolve(home)
  validatePrefix(prefix)
  const agents = []
  for (const { agent, agentHome, skills: root } of agentRoots(home)) {
    let removed = 0
    for (const name of isFolder(root) ? readdirSync(root) : []) {
      const dir = join(root, name)
      if (!isOurs(dir) || !markerMatches(dir, prefix)) continue
      removed += 1
      if (dryRun) continue
      // Why file by file: a note the user added inside a stub folder is theirs, so the folder stays if it is not empty.
      removeStub(dir)
    }
    if (!dryRun) {
      removeIfEmpty(root)
      if (dirname(root) !== agentHome) removeIfEmpty(dirname(root))
    }
    agents.push({ agent, root, removed })
  }
  const target = pstackHome(home)
  const keptModels = entryKind(join(target, MODELS_FILE)) !== 'none'
  if (!dryRun && entryKind(target) === 'dir') {
    for (const name of readdirSync(tree)) rmSync(join(target, name), { recursive: true, force: true })
    removeIfEmpty(target)
  }
  return { home: target, dryRun, keptModels, prefix, agents }
}

export function status({ home = homedir(), prefix = '' } = {}) {
  home = resolve(home)
  validatePrefix(prefix)
  const target = pstackHome(home)
  const versionFile = join(target, 'VERSION')
  return {
    home: target,
    version: entryKind(versionFile) === 'file' ? readFileSync(versionFile, 'utf8').trim() : null,
    prefix,
    agents: agentRoots(home).map(({ agent, skills: root }) => ({
      agent,
      root,
      placed: (isFolder(root) ? readdirSync(root) : []).filter((name) => isOurs(join(root, name)) && markerMatches(join(root, name), prefix)).length
    }))
  }
}

export function summarize(result) {
  if (result.results) return [...result.results.map(summarize), ...result.skips].join('\n')
  const suffix = result.label ? ` (${result.label})` : ''
  const lines = [`pstack home${suffix}: ${result.home}${result.version ? ` (${result.version.split('\n')[0]})` : ''}`]
  if (result.dryRun) lines.unshift(`Dry run${suffix}: nothing was written.`)
  for (const entry of result.agents) {
    if (entry.status === 'not-installed') lines.push(`${entry.agent}${suffix}: agent not found, nothing placed`)
    else if (entry.status === 'blocked') lines.push(`${entry.agent}${suffix}: ${entry.root} is not a folder, nothing placed`)
    else if ('removed' in entry) lines.push(`${entry.agent}${suffix}: ${entry.removed} skills ${result.dryRun ? 'would be removed' : 'removed'}`)
    else if (entry.skipped?.length) lines.push(`${entry.agent}${suffix}: ${entry.placed} skills, kept your own ${entry.skipped.join(', ')}`)
    else lines.push(`${entry.agent}${suffix}: ${entry.placed} skills`)
  }
  if (result.seededModels) lines.push(`${result.dryRun ? 'would seed' : 'seeded'} default model choices${suffix}: ${join(result.home, MODELS_FILE)}`)
  if (result.keptModels) lines.push(`kept your model choices${suffix}: ${join(result.home, MODELS_FILE)}`)
  return lines.join('\n')
}
