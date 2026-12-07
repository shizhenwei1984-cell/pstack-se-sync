#!/usr/bin/env node
// Checks an install without writing: each stub must point at a pstack home that has its skill, and carry the installed version.
import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { agentRoots, FOREIGN_MARKERS, pstackHome } from '../skill-placement.mjs'

const USAGE = 'Usage: node scripts/doctor.mjs --home <dir>'
const MARKER = '.pstack-se-sync.json'
const ORCA_MARKER = FOREIGN_MARKERS[0]
const SHOWN = 5

// Why 2: exit code 1 means a broken or stale stub.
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

// Why lstat: same test as the installer, so a link the user made is never counted as a stub.
function stubs(root, marker = MARKER) {
  if (!isFolder(root)) return []
  return readdirSync(root).filter(
    (name) => attempt(() => lstatSync(join(root, name)).isDirectory() && lstatSync(join(root, name, marker)).isFile()) === true
  )
}

function readMarker(dir) {
  const text = attempt(() => readFileSync(join(dir, MARKER), 'utf8'))
  if (!text) return { error: 'has an unreadable marker' }
  try {
    const marker = JSON.parse(text)
    if (typeof marker.skill !== 'string' || !marker.skill) return { error: 'marker names no canonical skill' }
    if (typeof marker.prefix !== 'string') return { error: 'marker names no prefix' }
    return { marker }
  } catch {
    return { error: 'marker is not valid JSON' }
  }
}

function broken(dir, folderName, marker) {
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

// Why no default: a check must never land on the real home folder by accident.
const [flag, value, ...extra] = process.argv.slice(2)
if (flag !== '--home' || !value || value.startsWith('-') || extra.length) fail('--home needs a folder, and is the only option')
const home = resolve(value)
if (!isFolder(home)) fail(`Not a folder: ${home}`)

const target = pstackHome(home)
const installed = clean(attempt(() => readFileSync(join(target, 'VERSION'), 'utf8')))
console.log(`pstack home: ${target} (${installed.split('\n')[0] || 'no VERSION'})`)

let bad = 0
let foreign = 0
for (const { agent, skills: root } of agentRoots(home)) {
  const counts = { broken: 0, stale: 0 }
  const found = new Map()
  const note = (kind, reason, skill) => {
    if (!reason) return
    counts[kind] += 1
    found.set(`${kind}, ${reason}`, [...(found.get(`${kind}, ${reason}`) ?? []), skill])
  }
  const names = stubs(root)
  foreign += stubs(root, ORCA_MARKER).length
  for (const folderName of names) {
    const dir = join(root, folderName)
    const { marker, error } = readMarker(dir)
    if (error) {
      note('broken', error, folderName)
      continue
    }
    note('broken', broken(dir, folderName, marker), folderName)
    note('stale', stale(clean(marker.version), installed), folderName)
  }
  bad += counts.broken + counts.stale
  console.log(`${agent}: ${names.length} stubs, ${counts.broken} broken, ${counts.stale} stale`)
  // Why capped: one changed VERSION makes every stub stale, and sixty names say nothing the count does not.
  for (const [problem, skills] of found) {
    const all = skills.length === names.length && names.length > 1
    const more = skills.length > SHOWN ? `, +${skills.length - SHOWN} more` : ''
    console.log(`  ${problem}: ${all ? `all ${names.length}` : skills.slice(0, SHOWN).join(', ') + more}`)
  }
}
if (foreign) console.log(`hint: found ${foreign} unprefixed .pstack-orca-sync.json stub${foreign === 1 ? '' : 's'}; they are informational only and were not checked or modified`)
if (bad) {
  console.log('Run the installer again to fix broken or stale stubs.')
  process.exitCode = 1
}
