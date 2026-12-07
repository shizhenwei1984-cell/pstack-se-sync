import { execFile } from 'node:child_process'
import { accessSync, mkdirSync, readFileSync, renameSync, statSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import { promisify } from 'node:util'
import { agentRoots, install, pstackHome, refreshInstalled, status, uninstall } from './skill-placement.mjs'

const exec = promisify(execFile)
const actions = { install, status, uninstall, refresh: refreshInstalled }
const registryName = 'wsl-targets.json'

function runCommand(command, args) {
  const child = exec(command, args, { timeout: 15000, windowsHide: true, encoding: 'buffer' })
  child.child.stdin.end()
  return child.then(({ stdout }) => stdout)
}

const lxss = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\Lxss`
export async function hasRegisteredDistro(query = runCommand) {
  try {
    const output = await query('reg.exe', ['query', lxss])
    return /^HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Lxss\\\{[0-9a-f-]{36}\}\s*$/im.test(output.toString())
  } catch (error) {
    if (error.code === 1) return false
    throw error
  }
}

function runWsl(args) {
  return runCommand('wsl.exe', args).catch(error => {
    if (error.killed) throw new Error('wsl.exe timed out')
    throw new Error(`wsl.exe failed (${error.code ?? error.message})`)
  })
}

export function distroList(bytes) {
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || bytes.some((byte, i) => i % 2 === 1 && byte === 0)
  return bytes.toString(utf16 ? 'utf16le' : 'utf8').replace(/[\uFEFF\0]/g, '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
}

function validate(distro, agentHome) {
  if (!distro || /[\\/:\x00-\x1f]/.test(distro) || /^\.{1,2}$/.test(distro)) throw new Error('invalid distribution name')
  if (!posix.isAbsolute(agentHome) || /[\\:\x00-\x1f]/.test(agentHome) || agentHome.split('/').includes('..')) throw new Error('invalid Linux home')
}

function isAgentFolder(path) {
  return statSync(path, { throwIfNoEntry: false })?.isDirectory()
}

function uncHome(distro, agentHome) {
  for (const server of ['wsl.localhost', 'wsl$']) {
    const home = win32.join(`\\\\${server}\\${distro}`, agentHome)
    try {
      accessSync(home)
      return home
    } catch {
      // Older WSL installations may expose only the wsl$ share.
    }
  }
  throw new Error('Linux home is unreachable')
}

function readRegistry(file) {
  try {
    const records = JSON.parse(readFileSync(file, 'utf8'))
    for (const { distro, agentHome } of records) validate(distro, agentHome)
    return records
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

function saveRegistry(home, records) {
  const file = join(pstackHome(home), registryName)
  if (!records.length) {
    rmSync(file, { force: true })
    return
  }
  mkdirSync(pstackHome(home), { recursive: true })
  writeFileSync(file + '.next', JSON.stringify(records, null, 2) + '\n')
  renameSync(file + '.next', file)
}

export async function runTargets(action, options = {}) {
  const { home = homedir(), platform = process.platform, run = runWsl, resolveHome = uncHome, dryRun = false } = options
  const checkRegistration = options.hasRegisteredDistro ?? hasRegisteredDistro
  const results = []
  const skips = []
  const host = { id: 'host', label: platform === 'win32' ? 'Windows' : platform, writeHome: home, agentHome: home }
  function apply(target, operation = action) {
    const agentBundle = target.id === 'host' ? undefined : posix.join(target.agentHome, '.pstack-se-sync')
    const result = actions[operation]({ ...options, home: target.writeHome, agentBundle })
    if (result) results.push({ ...result, label: platform === 'win32' ? target.label : undefined })
    return result
  }
  // Explicit scratch homes are isolated, including on Windows.
  const useWsl = platform === 'win32' && (!options.home || options.run)
  if (action !== 'refresh' && action !== 'uninstall') apply(host)
  if (useWsl) {
    try {
      let records = readRegistry(join(pstackHome(home), registryName))
      let targets = records
      let running
      if ((action !== 'refresh' || records.length) && !(await checkRegistration())) {
        if (action !== 'refresh') skips.push('WSL: not installed')
        targets = []
      } else if (action === 'install') {
        const names = distroList(await run(['-l', '-q']))
        targets = names.map(distro => ({ distro }))
        const retained = records.filter(record => names.includes(record.distro))
        if (!dryRun && retained.length !== records.length) saveRegistry(home, retained)
        records = retained
      }
      if (action === 'refresh' && targets.length) running = distroList(await run(['-l', '--running', '-q']))
      for (const record of targets) {
        const { distro } = record
        const label = `WSL ${distro}`
        try {
          if (/^docker-desktop(?:-data)?$/i.test(distro)) throw new Error('Docker internal distribution')
          if (running && !running.includes(distro)) continue
          let agentHome = record.agentHome
          if (action === 'install') agentHome = (await run(['-d', distro, '--exec', 'sh', '-c', 'printf %s "$HOME"'])).toString()
          validate(distro, agentHome)
          const writeHome = resolveHome(distro, agentHome)
          let operation = action
          if (action === 'install' && !agentRoots(writeHome).some(({ agentHome }) => isAgentFolder(agentHome))) {
            if (!records.some(record => record.distro === distro && record.agentHome === agentHome)) throw new Error('no agents installed')
            operation = 'uninstall'
            skips.push(`${label}: no agents installed`)
          }
          const applied = apply({ id: `wsl:${distro}`, label, agentHome, writeHome }, operation)
          if (!dryRun && ['install', 'uninstall'].includes(action)) {
            if (operation === 'install') {
              records = records.filter(record => record.distro !== distro || record.agentHome !== agentHome)
              records.push({ distro, agentHome })
              saveRegistry(home, records)
            } else if (operation === 'uninstall' && !applied?.keptBundle) {
              records = records.filter(record => record.distro !== distro || record.agentHome !== agentHome)
              saveRegistry(home, records)
            }
          }
        } catch (error) { skips.push(`${label}: ${error.message.split('\n')[0]}`) }
      }
    } catch (error) { skips.push(`WSL: ${error.message.split('\n')[0]}`) }
  }
  if (action === 'uninstall') apply(host)
  if (!useWsl && results.length) return results[0]
  return { ...results.find(result => result.label === host.label), results, skips }
}
