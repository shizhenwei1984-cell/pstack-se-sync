// Places pstack on this machine: one full copy in the pstack home, and one stub per skill in each agent's skills folder.
import { cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const TREE = join(dirname(fileURLToPath(import.meta.url)), 'tree')
export const MARKER = '.pstack-se-sync.json'
export const INSTALL_FILE = 'INSTALL.json'
export const FOREIGN_MARKERS = ['.pstack-orca-sync.json']
const MODELS_FILE = 'pstack-models.md'
const DEFAULT_MODELS = join(dirname(fileURLToPath(import.meta.url)), 'adapter', MODELS_FILE)
const CODEX_POLICY = join('agents', 'openai.yaml')
const PREFIX_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*-?$/
const SKILL_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const STAGING_PREFIX = '.pstack-se-sync-staging-'
const STAGING_SENTINEL = '.pstack-se-sync-staging.json'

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

function markerSchemaError(parsed) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 'marker is not an object'
  if (typeof parsed.version !== 'string' || parsed.version.length === 0) return 'marker version is not a non-empty string'
  if (typeof parsed.skill !== 'string' || !SKILL_PATTERN.test(parsed.skill)) return 'marker skill is not a valid skill name'
  if ('prefix' in parsed && typeof parsed.prefix !== 'string') return 'marker prefix is not a string'
  try {
    validatePrefix(parsed.prefix ?? '')
  } catch {
    return 'marker prefix is not valid kebab-case'
  }
  return null
}

export function inspectStub(dir) {
  const kind = entryKind(dir)
  const foreignMarkers = kind === 'dir' ? FOREIGN_MARKERS.filter((name) => entryKind(join(dir, name)) === 'file') : []
  const hasMarker = kind === 'dir' && entryKind(join(dir, MARKER)) === 'file'
  let marker = null
  let markerError = null
  if (hasMarker) {
    try {
      const parsed = JSON.parse(readFileSync(join(dir, MARKER), 'utf8'))
      markerError = markerSchemaError(parsed)
      if (!markerError) marker = { ...parsed, prefix: parsed.prefix ?? '' }
    } catch {
      markerError = 'marker is not valid JSON'
    }
  }

  let ownership
  if (kind !== 'dir') ownership = kind === 'none' ? 'none' : 'not-dir'
  else if (hasMarker && !marker) ownership = 'corrupt'
  else if (hasMarker && foreignMarkers.length) ownership = 'mixed'
  else if (hasMarker) ownership = 'ours'
  else if (foreignMarkers.length) ownership = 'foreign'
  else ownership = 'user'

  return {
    kind,
    ownership,
    hasMarker,
    marker,
    markerError,
    foreignMarkers,
    prefix: marker ? marker.prefix ?? '' : null
  }
}

function scanSkillDirs(home) {
  const records = []
  for (const { agent, skills: root } of agentRoots(home)) {
    if (!isFolder(root)) continue
    for (const name of readdirSync(root)) {
      const dir = join(root, name)
      records.push({ agent, root, name, dir, inspection: inspectStub(dir), staging: name.startsWith(STAGING_PREFIX) })
    }
  }
  return records
}

export function readInstallMetadata(home = homedir()) {
  try {
    const parsed = JSON.parse(readFileSync(join(pstackHome(home), INSTALL_FILE), 'utf8'))
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    if (typeof parsed.version !== 'string' || parsed.version.length === 0 || typeof parsed.prefix !== 'string') return null
    validatePrefix(parsed.prefix)
    return parsed
  } catch {
    return null
  }
}

function installedPrefixes(home) {
  const prefixes = new Set()
  for (const { inspection, staging } of scanSkillDirs(home)) {
    if (!staging && inspection.marker && ['ours', 'mixed'].includes(inspection.ownership)) prefixes.add(inspection.prefix)
  }
  return [...prefixes].sort()
}

export function activeInstallPrefix(home = homedir()) {
  const metadata = readInstallMetadata(home)
  if (metadata) return metadata.prefix
  const prefixes = installedPrefixes(home)
  return prefixes.length === 1 ? prefixes[0] : null
}

export function installedVersion(home = homedir()) {
  const metadata = readInstallMetadata(home)
  if (metadata) return metadata.version
  try {
    return readFileSync(join(pstackHome(home), 'VERSION'), 'utf8').trim()
  } catch {
    return null
  }
}

function writeFileAtomic(path, content) {
  const pending = `${path}.next`
  try {
    writeFileSync(pending, content)
    renameSync(pending, path)
  } catch (error) {
    rmSync(pending, { force: true })
    throw error
  }
}

function cleanupPendingMetadata(target) {
  for (const name of [`${INSTALL_FILE}.next`, 'VERSION.next']) {
    rmSync(join(target, name), { recursive: true, force: true })
  }
}

function commitInstallMetadata(target, versionBytes, version, prefix) {
  const installFile = join(target, INSTALL_FILE)
  const versionFile = join(target, 'VERSION')
  const installPending = `${installFile}.next`
  const versionPending = `${versionFile}.next`
  cleanupPendingMetadata(target)
  let installCommitted = false
  try {
    writeFileSync(installPending, `${JSON.stringify({ version, prefix })}\n`)
    renameSync(installPending, installFile)
    installCommitted = true
    writeFileSync(versionPending, versionBytes)
    renameSync(versionPending, versionFile)
  } catch (error) {
    error.installMetadataCommitted = installCommitted
    rmSync(installPending, { force: true })
    rmSync(versionPending, { force: true })
    throw error
  }
}

function backupTreeEntries(target, tree) {
  const backup = mkdtempSync(join(tmpdir(), 'pstack-se-sync-backup-'))
  try {
    for (const name of readdirSync(tree)) {
      if (name === 'VERSION') continue
      const existing = join(target, name)
      if (entryKind(existing) !== 'none') cpSync(existing, join(backup, name), { recursive: true })
    }
    return backup
  } catch (error) {
    rmSync(backup, { recursive: true, force: true })
    throw error
  }
}

function restoreTreeEntries(target, tree, backup) {
  for (const name of readdirSync(tree)) {
    if (name === 'VERSION') continue
    const destination = join(target, name)
    rmSync(destination, { recursive: true, force: true })
    const saved = join(backup, name)
    if (entryKind(saved) !== 'none') cpSync(saved, destination, { recursive: true })
  }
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

function writeStubFiles(dir, skillText, markerText, policyText) {
  writeFileSync(join(dir, 'SKILL.md'), skillText)
  if (policyText) {
    mkdirSync(join(dir, 'agents'), { recursive: true })
    writeFileSync(join(dir, CODEX_POLICY), policyText)
  } else {
    rmSync(join(dir, CODEX_POLICY), { force: true })
    removeIfEmpty(join(dir, 'agents'))
  }
  writeFileAtomic(join(dir, MARKER), markerText)
}

function ownsStaging(dir) {
  const sentinel = join(dir, STAGING_SENTINEL)
  if (entryKind(sentinel) !== 'file') return false
  try {
    const parsed = JSON.parse(readFileSync(sentinel, 'utf8'))
    return parsed?.staging === true && Number.isInteger(parsed.pid)
  } catch {
    return false
  }
}

function cleanupStaging(root) {
  if (!isFolder(root)) return
  for (const name of readdirSync(root)) {
    if (!name.startsWith(STAGING_PREFIX)) continue
    const dir = join(root, name)
    if (entryKind(dir) === 'dir' && ownsStaging(dir)) rmSync(dir, { recursive: true, force: true })
  }
}

function publishStub(dir, skillText, markerText, policyText) {
  const inspection = inspectStub(dir)
  if (inspection.kind === 'none') {
    const root = dirname(dir)
    mkdirSync(root, { recursive: true })
    const staging = mkdtempSync(join(root, STAGING_PREFIX))
    try {
      writeFileSync(join(staging, STAGING_SENTINEL), `${JSON.stringify({ staging: true, pid: process.pid })}\n`)
      writeStubFiles(staging, skillText, markerText, policyText)
      rmSync(join(staging, STAGING_SENTINEL), { force: true })
      renameSync(staging, dir)
    } catch (error) {
      rmSync(staging, { recursive: true, force: true })
      throw error
    }
    return true
  }
  if (inspection.ownership !== 'ours') throw new Error(`refusing to claim unowned skill folder ${dir}`)
  writeStubFiles(dir, skillText, markerText, policyText)
  return false
}

export function install({ home = homedir(), tree = TREE, defaultModels = DEFAULT_MODELS, dryRun = false, agentBundle, prefix = '' } = {}) {
  home = resolve(home)
  const target = pstackHome(home)
  const versionBytes = readFileSync(join(tree, 'VERSION'))
  const version = versionBytes.toString('utf8').trim()
  const skills = readdirSync(join(tree, 'skills'))
  validatePrefix(prefix, skills)
  const activeNames = new Set(skills.map((skill) => `${prefix}${skill}`))
  const preparedSkills = skills.map((skill) => {
    const source = readFileSync(join(tree, 'skills', skill, 'SKILL.md'), 'utf8')
    return {
      skill,
      text: stub(skill, source, agentBundle ?? target, prefix),
      markerText: `${JSON.stringify({ version, skill, prefix })}\n`,
      manual: /^disable-model-invocation:\s*true\s*$/m.test(source),
    }
  })
  const modelsTarget = join(target, MODELS_FILE)
  const shouldSeedModels = Boolean(defaultModels) && entryKind(modelsTarget) === 'none' && entryKind(defaultModels) === 'file'
  const previousActivePrefix = activeInstallPrefix(home)
  const previousPrefixes = installedPrefixes(home)
  const agents = []
  const plans = []
  for (const { agent, agentHome, skills: root, codexPolicy } of agentRoots(home)) {
    if (!isFolder(agentHome)) {
      agents.push({ agent, root, status: 'not-installed', placed: 0, skipped: [] })
      continue
    }
    if (entryKind(root) !== 'none' && !isFolder(root)) {
      agents.push({ agent, root, status: 'blocked', placed: 0, skipped: [] })
      continue
    }
    const retired = []
    if (isFolder(root)) {
      for (const name of readdirSync(root)) {
        if (name.startsWith(STAGING_PREFIX) || activeNames.has(name)) continue
        const dir = join(root, name)
        if (inspectStub(dir).ownership === 'ours') retired.push(dir)
      }
    }
    const skipped = []
    const publishes = []
    let placed = 0
    for (const prepared of preparedSkills) {
      const { skill } = prepared
      const placedName = `${prefix}${skill}`
      const dir = join(root, placedName)
      // Why: anything already there without a valid marker is the user's own or a conflict; never overwrite it.
      const inspection = inspectStub(dir)
      if (inspection.kind !== 'none' && inspection.ownership !== 'ours') {
        skipped.push(skill)
        continue
      }
      placed += 1
      if (dryRun) continue
      // Why: Codex ignores `disable-model-invocation`; its own policy file keeps a manual skill manual.
      const policyText = codexPolicy && prepared.manual
        ? 'policy:\n  allow_implicit_invocation: false\n'
        : null
      publishes.push({ dir, text: prepared.text, markerText: prepared.markerText, policyText })
    }
    agents.push({ agent, root, status: 'ok', placed, skipped })
    plans.push({ root, retired, publishes })
  }
  const eligibleAgents = agents.filter((entry) => entry.status === 'ok').length
  const totalPlaced = agents.reduce((total, entry) => total + entry.placed, 0)
  const switchingPrefix = previousActivePrefix !== null && previousActivePrefix !== prefix && previousPrefixes.includes(previousActivePrefix)
  const blockedPrefixSwitch = switchingPrefix && eligibleAgents > 0 && totalPlaced === 0
  if (blockedPrefixSwitch) {
    return { home: target, version, dryRun, seededModels: false, prefix, activePrefix: previousActivePrefix, blockedPrefixSwitch: true, agents }
  }
  if (!dryRun) {
    mkdirSync(target, { recursive: true })
    cleanupPendingMetadata(target)
    const hadInstall = entryKind(join(target, INSTALL_FILE)) === 'file' || entryKind(join(target, 'VERSION')) === 'file'
    const bundleBackup = hadInstall ? backupTreeEntries(target, tree) : null
    const newlyPublished = []
    try {
      // Why entry by entry: the user's model choices live beside these and must survive a copy that fails halfway.
      for (const name of readdirSync(tree)) {
        if (name === 'VERSION') continue
        rmSync(join(target, name), { recursive: true, force: true })
        cpSync(join(tree, name), join(target, name), { recursive: true })
      }
      if (shouldSeedModels) cpSync(defaultModels, modelsTarget)
      for (const plan of plans) cleanupStaging(plan.root)
      for (const plan of plans) {
        for (const published of plan.publishes) {
          if (publishStub(published.dir, published.text, published.markerText, published.policyText)) newlyPublished.push(published.dir)
        }
      }
      commitInstallMetadata(target, versionBytes, version, prefix)
    } catch (error) {
      if (!error.installMetadataCommitted) {
        for (const dir of newlyPublished.reverse()) {
          try {
            removeStub(dir)
          } catch {}
        }
        if (bundleBackup) {
          try {
            restoreTreeEntries(target, tree, bundleBackup)
          } catch {}
        }
      }
      throw error
    } finally {
      if (bundleBackup) {
        try {
          rmSync(bundleBackup, { recursive: true, force: true })
        } catch {}
      }
    }
    for (const plan of plans) {
      for (const dir of plan.retired) removeStub(dir)
    }
  }
  return { home: target, version, dryRun, seededModels: shouldSeedModels, prefix, agents }
}

export function refreshInstalled({ home = homedir(), tree = TREE, defaultModels = DEFAULT_MODELS, agentBundle, prefix } = {}) {
  const installed = join(pstackHome(home), 'VERSION')
  const metadata = readInstallMetadata(home)
  const hasVersionFile = entryKind(installed) === 'file'
  if (!metadata && !hasVersionFile) return null
  const versionBytes = readFileSync(join(tree, 'VERSION'))
  const treeVersion = versionBytes.toString('utf8').trim()
  const authoritativeVersion = metadata?.version ?? readFileSync(installed, 'utf8').trim()
  const versionFileMatches = hasVersionFile && readFileSync(installed).equals(versionBytes)
  if (authoritativeVersion === treeVersion && versionFileMatches) return null
  let resolvedPrefix = prefix
  if (resolvedPrefix === undefined) {
    resolvedPrefix = activeInstallPrefix(home)
    if (resolvedPrefix === null) {
      if (installedPrefixes(home).length) return null
      resolvedPrefix = ''
    }
  }
  return install({ home, tree, defaultModels, agentBundle, prefix: resolvedPrefix })
}

function removeStub(dir) {
  for (const file of ['SKILL.md', MARKER, CODEX_POLICY]) rmSync(join(dir, file), { force: true })
  removeIfEmpty(join(dir, 'agents'))
  removeIfEmpty(dir)
}

function remainingMarkers(home, excluded = () => false) {
  return scanSkillDirs(home).filter(({ inspection, staging }) => !staging && inspection.hasMarker && !excluded(inspection))
}

export function uninstall({ home = homedir(), tree = TREE, dryRun = false, prefix } = {}) {
  home = resolve(home)
  const requestedPrefix = prefix === undefined ? '' : prefix
  validatePrefix(requestedPrefix)
  const activePrefix = activeInstallPrefix(home)
  const installedStubs = scanSkillDirs(home).filter(({ inspection, staging }) => (
    !staging && inspection.ownership === 'ours' && inspection.marker
  ))
  const requestedStubExists = installedStubs.some(({ inspection }) => inspection.prefix === requestedPrefix)
  const otherStubExists = installedStubs.some(({ inspection }) => inspection.prefix !== requestedPrefix)
  const prefixMismatch = !requestedStubExists && (otherStubExists || (activePrefix !== null && activePrefix !== requestedPrefix))
  const agents = []
  const target = pstackHome(home)
  const mutate = !dryRun && !prefixMismatch
  if (mutate) cleanupPendingMetadata(target)

  for (const { agent, agentHome, skills: root } of agentRoots(home)) {
    let removed = 0
    if (mutate) cleanupStaging(root)
    if (!prefixMismatch) {
      for (const name of isFolder(root) ? readdirSync(root) : []) {
        if (name.startsWith(STAGING_PREFIX)) continue
        const dir = join(root, name)
        const inspection = inspectStub(dir)
        if (inspection.ownership !== 'ours' || inspection.prefix !== requestedPrefix) continue
        removed += 1
        if (dryRun) continue
        // Why file by file: a note the user added inside a stub folder is theirs, so the folder stays if it is not empty.
        removeStub(dir)
      }
      if (!dryRun) {
        removeIfEmpty(root)
        if (dirname(root) !== agentHome) removeIfEmpty(dirname(root))
      }
    }
    agents.push({ agent, root, removed })
  }

  const excluded = dryRun && !prefixMismatch
    ? (inspection) => inspection.ownership === 'ours' && inspection.prefix === requestedPrefix
    : () => false
  const remaining = remainingMarkers(home, excluded)
  const remainingPrefixes = [...new Set(remaining.filter(({ inspection }) => inspection.marker).map(({ inspection }) => inspection.prefix))].sort()
  const keptBundle = prefixMismatch || remaining.length > 0
  const keptModels = entryKind(join(target, MODELS_FILE)) !== 'none'
  if (!dryRun && !keptBundle && entryKind(target) === 'dir') {
    const removable = new Set([...readdirSync(tree), INSTALL_FILE, `${INSTALL_FILE}.next`, 'VERSION.next'])
    for (const name of removable) rmSync(join(target, name), { recursive: true, force: true })
    removeIfEmpty(target)
  }
  return { home: target, dryRun, keptModels, keptBundle, prefix: requestedPrefix, activePrefix, prefixMismatch, remainingPrefixes, agents }
}

export function status({ home = homedir(), prefix } = {}) {
  home = resolve(home)
  const filter = prefix === undefined ? null : prefix
  if (filter !== null) validatePrefix(filter)
  const target = pstackHome(home)
  const records = scanSkillDirs(home).filter(({ inspection, staging }) => !staging && inspection.marker && ['ours', 'mixed'].includes(inspection.ownership))
  return {
    home: target,
    version: installedVersion(home),
    prefix: filter,
    activePrefix: activeInstallPrefix(home),
    prefixes: installedPrefixes(home),
    agents: agentRoots(home).map(({ agent, skills: root }) => ({
      agent,
      root,
      placed: records.filter((record) => record.root === root && (filter === null || record.inspection.prefix === filter)).length
    }))
  }
}

export function summarize(result) {
  if (result.results) return [...result.results.map(summarize), ...result.skips].join('\n')
  const suffix = result.label ? ` (${result.label})` : ''
  const lines = [`pstack home${suffix}: ${result.home}${result.version ? ` (${result.version.split('\n')[0]})` : ''}`]
  if (Array.isArray(result.prefixes)) {
    let active = '(none)'
    if (result.activePrefix) active = result.activePrefix
    else if (result.activePrefix === null && result.prefixes.length > 1) active = `ambiguous (${result.prefixes.join(', ')})`
    lines.push(`active prefix${suffix}: ${active}`)
  }
  if (result.dryRun) lines.unshift(`Dry run${suffix}: nothing was written.`)
  if (result.blockedPrefixSwitch) lines.push(`kept the existing install${suffix}: every ${result.prefix} destination is blocked`)
  for (const entry of result.agents) {
    if (entry.status === 'not-installed') lines.push(`${entry.agent}${suffix}: agent not found, nothing placed`)
    else if (entry.status === 'blocked') lines.push(`${entry.agent}${suffix}: ${entry.root} is not a folder, nothing placed`)
    else if ('removed' in entry) lines.push(`${entry.agent}${suffix}: ${entry.removed} skills ${result.dryRun ? 'would be removed' : 'removed'}`)
    else if (entry.skipped?.length) lines.push(`${entry.agent}${suffix}: ${entry.placed} skills, kept your own ${entry.skipped.join(', ')}`)
    else lines.push(`${entry.agent}${suffix}: ${entry.placed} skills`)
  }
  if (result.prefixMismatch) {
    if (result.activePrefix === null) {
      lines.push(`kept the install${suffix}: the active prefix is ambiguous; pass --prefix explicitly`)
    } else {
      const instruction = result.activePrefix ? `--prefix ${result.activePrefix}` : 'no --prefix'
      lines.push(`kept the install${suffix}: active prefix is ${JSON.stringify(result.activePrefix)}; uninstall with ${instruction}`)
    }
  }
  if (result.seededModels) lines.push(`${result.dryRun ? 'would seed' : 'seeded'} default model choices${suffix}: ${join(result.home, MODELS_FILE)}`)
  if (result.keptModels) lines.push(`kept your model choices${suffix}: ${join(result.home, MODELS_FILE)}`)
  return lines.join('\n')
}
