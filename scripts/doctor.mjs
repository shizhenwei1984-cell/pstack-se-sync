#!/usr/bin/env node
// Checks an install without writing: each stub must point at a pstack home that has its skill, and carry the installed version.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { activeInstallPrefix, agentRoots, inspectStub, pstackHome, readInstallMetadata } from '../skill-placement.mjs'

const USAGE = 'Usage: node scripts/doctor.mjs --home <dir>'
const SHOWN = 5

// Why 2: exit code 1 means a broken, missing, or stale stub.
function fail(message) {
  console.error(`${message}\n${USAGE}`)
  process.exit(2)
}

function attempt(read) {
  try {
    return read()
  } catch {
    return undefined
  }
}

const isFolder = (path) => attempt(() => statSync(path).isDirectory()) === true
// Why: a VERSION saved with CRLF is still the same version.
const clean = (version) => (typeof version === 'string' ? version.replace(/\r\n/g, '\n').trim() : '')

function markerProblem(marker) {
  if (typeof marker.skill !== 'string' || !marker.skill) return 'marker names no canonical skill'
  if (typeof marker.prefix !== 'string') return 'marker names no prefix'
  return null
}

function broken(dir, marker) {
  const text = attempt(() => readFileSync(join(dir, 'SKILL.md'), 'utf8'))
  const pointed = text?.match(/^This is a stub\. pstack is installed at `([^`\r\n]+)`\./m)?.[1]
  if (!pointed) return 'names no pstack home'
  if (!isFolder(pointed)) return `points at ${pointed}, which does not exist`
  if (attempt(() => statSync(join(pointed, 'docs', 'harness', 'se.md')).isFile()) !== true) return `${pointed} does not have docs/harness/se.md`
  if (attempt(() => statSync(join(pointed, 'skills', marker.skill, 'SKILL.md')).isFile()) !== true) return `${pointed} does not have canonical skill ${marker.skill}`
  if (!text.includes(`/skills/${marker.skill}/SKILL.md`)) return `stub does not point at canonical skill ${marker.skill}`
  if (!text.includes(`/docs/harness/se.md`)) return 'stub does not point at docs/harness/se.md'
  return null
}

// Why the first differing line: VERSION has several lines, and the first one often still matches.
function stale(recorded, installed) {
  if (recorded === installed && installed) return null
  if (!recorded) return 'records no version'
  if (!installed) return 'pstack home has no VERSION'
  const [have, want] = [recorded.split('\n'), installed.split('\n')]
  let line = 0
  while (have[line] === want[line]) line += 1
  return `records "${have[line] ?? ''}", pstack home has "${want[line] ?? ''}"`
}

function bundleSkills(target) {
  const root = join(target, 'skills')
  if (!isFolder(root)) return []
  return readdirSync(root).filter((name) => attempt(() => statSync(join(root, name, 'SKILL.md')).isFile()) === true).sort()
}

// Why no default: a check must never land on the real home folder by accident.
const [flag, value, ...extra] = process.argv.slice(2)
if (flag !== '--home' || !value || value.startsWith('-') || extra.length) fail('--home needs a folder, and is the only option')
const home = resolve(value)
if (!isFolder(home)) fail(`Not a folder: ${home}`)

const target = pstackHome(home)
const installed = clean(attempt(() => readFileSync(join(target, 'VERSION'), 'utf8')))
console.log(`pstack home: ${target} (${installed.split('\n')[0] || 'no VERSION'})`)

const skills = bundleSkills(target)
const installExists = Boolean(installed)
const metadata = readInstallMetadata(home)
const activePrefix = metadata?.prefix ?? activeInstallPrefix(home) ?? ''
let bad = 0
let foreign = 0
for (const { agent, agentHome, skills: root } of agentRoots(home)) {
  const counts = { broken: 0, stale: 0 }
  const found = new Map()
  const note = (kind, reason, skill) => {
    if (!reason) return
    counts[kind] += 1
    found.set(`${kind}, ${reason}`, [...(found.get(`${kind}, ${reason}`) ?? []), skill])
  }
  const names = isFolder(root) ? readdirSync(root) : []
  const records = names.map((name) => {
    const dir = join(root, name)
    return { name, dir, inspection: inspectStub(dir) }
  })
  const ours = records.filter(({ inspection }) => inspection.ownership === 'ours')
  foreign += records.filter(({ inspection }) => inspection.ownership === 'foreign').length

  for (const { name, dir, inspection } of records) {
    if (inspection.ownership === 'mixed') {
      note('broken', 'mixed marker conflict', name)
      continue
    }
    if (inspection.ownership === 'corrupt') {
      note('broken', `corrupt marker: ${inspection.markerError}`, name)
      continue
    }
    if (inspection.ownership !== 'ours') continue
    const problem = markerProblem(inspection.marker)
    if (problem) {
      note('broken', problem, name)
      continue
    }
    note('broken', broken(dir, inspection.marker), name)
    note('stale', stale(clean(inspection.marker.version), installed), name)
  }

  if (installExists && skills.length && isFolder(agentHome)) {
    const present = new Set(
      ours
        .filter(({ inspection }) => inspection.prefix === activePrefix && !markerProblem(inspection.marker))
        .map(({ inspection }) => inspection.marker.skill)
    )
    const missing = []
    for (const skill of skills) {
      if (present.has(skill)) continue
      const expectedName = `${activePrefix}${skill}`
      const blocking = records.find((record) => record.name === expectedName)
      if (!blocking) missing.push(skill)
    }
    for (const skill of missing) note('broken', 'missing installed stub', `${activePrefix}${skill}`)
  }

  bad += counts.broken + counts.stale
  console.log(`${agent}: ${ours.length} stubs, ${counts.broken} broken, ${counts.stale} stale`)
  // Why capped: one changed VERSION makes every stub stale, and sixty names say nothing the count does not.
  for (const [problem, names] of found) {
    const all = names.length === ours.length && ours.length > 1
    const more = names.length > SHOWN ? `, +${names.length - SHOWN} more` : ''
    console.log(`  ${problem}: ${all ? `all ${ours.length}` : names.slice(0, SHOWN).join(', ') + more}`)
  }
}
if (foreign) console.log(`hint: found ${foreign} .pstack-orca-sync.json stub${foreign === 1 ? '' : 's'}; they are informational only and were not checked or modified`)
if (bad) {
  console.log('Run the installer again to fix broken, missing, or stale stubs.')
  process.exitCode = 1
}
