import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { distroList, hasRegisteredDistro, runTargets } from '../targets.mjs'
import { install, refreshInstalled, status, summarize, uninstall } from '../skill-placement.mjs'

test('automatically refreshes an existing install and preserves model and custom skill files', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-sync-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const workspace = join(root, 'bundle')
  mkdirSync(join(home, '.codex'), { recursive: true })
  cpSync(new URL('../tree', import.meta.url), workspace, { recursive: true })

  const options = { home, tree: workspace }
  const installed = join(home, '.pstack-se-sync')
  assert.equal(refreshInstalled(options), null)
  assert.equal(existsSync(installed), false)

  const skills = join(home, '.agents', 'skills')
  const custom = join(skills, 'tdd', 'SKILL.md')
  mkdirSync(join(skills, 'tdd'), { recursive: true })
  writeFileSync(custom, 'existing user skill\n')
  const retired = join(workspace, 'skills', 'old-skill')
  mkdirSync(retired)
  writeFileSync(join(retired, 'SKILL.md'), '---\nname: old-skill\n---\n')
  install(options)
  assert.ok(existsSync(join(skills, 'old-skill', 'SKILL.md')))
  assert.equal(refreshInstalled(options), null)

  const preferences = join(installed, 'pstack-models.md')
  const bundledDefaults = readFileSync(new URL('../adapter/pstack-models.md', import.meta.url), 'utf8')
  assert.equal(readFileSync(preferences, 'utf8'), bundledDefaults)
  writeFileSync(preferences, 'test model preferences\n')
  const newer = join(root, 'next-bundle')
  cpSync(new URL('../tree', import.meta.url), newer, { recursive: true })
  const version = join(newer, 'VERSION')
  const updatedVersion = readFileSync(version, 'utf8').replace(/^pstack .+/, 'pstack 99.0.0')
  writeFileSync(version, updatedVersion)

  assert.ok(refreshInstalled({ home, tree: newer }))
  assert.equal(status({ home }).version, updatedVersion.trim())
  assert.equal(readFileSync(preferences, 'utf8'), 'test model preferences\n')
  assert.equal(readFileSync(custom, 'utf8'), 'existing user skill\n')
  assert.equal(existsSync(join(skills, 'old-skill', 'SKILL.md')), false)

  uninstall({ home, tree: newer })
  assert.equal(refreshInstalled({ home, tree: newer }), null)
  assert.equal(readFileSync(preferences, 'utf8'), 'test model preferences\n')
  assert.equal(readFileSync(custom, 'utf8'), 'existing user skill\n')
})

test('dry-run does not seed default models and reinstall preserves edited models', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-sync-models-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.gemini'), { recursive: true })

  const dry = install({ home, dryRun: true })
  assert.equal(dry.seededModels, true)
  const modelsPath = join(home, '.pstack-se-sync', 'pstack-models.md')
  assert.equal(existsSync(modelsPath), false)

  const first = install({ home })
  assert.equal(first.seededModels, true)
  const bundledDefaults = readFileSync(new URL('../adapter/pstack-models.md', import.meta.url), 'utf8')
  assert.equal(readFileSync(modelsPath, 'utf8'), bundledDefaults)

  writeFileSync(modelsPath, '# custom override\n')
  const second = install({ home })
  assert.equal(second.seededModels, false)
  assert.equal(readFileSync(modelsPath, 'utf8'), '# custom override\n')
})

test('opencode and pi roots use the super.engineering home, marker, and adapter paths', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-roots-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.config', 'opencode'), { recursive: true })
  mkdirSync(join(home, '.pi'), { recursive: true })

  install({ home })
  for (const [skillsRoot, label] of [
    [join(home, '.config', 'opencode', 'skills'), 'opencode'],
    [join(home, '.pi', 'agent', 'skills'), 'pi'],
  ]) {
    const stub = join(skillsRoot, 'poteto-mode')
    const text = readFileSync(join(stub, 'SKILL.md'), 'utf8')
    assert.ok(text.includes('/docs/harness/se.md'), `${label} stub does not point at se.md`)
    assert.ok(text.includes('/skills/poteto-mode/SKILL.md'), `${label} stub does not point at the canonical skill`)
    const marker = JSON.parse(readFileSync(join(stub, '.pstack-se-sync.json'), 'utf8'))
    assert.equal(marker.skill, 'poteto-mode')
    assert.equal(marker.prefix, '')
    assert.ok(marker.version.includes('pstack '))
  }
  assert.ok(existsSync(join(home, '.pstack-se-sync', 'VERSION')))
})

test('prefixes place kebab-case stubs, coexist with Orca stubs, and clean retired prefixed stubs', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-prefix-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skills = join(home, '.claude', 'skills')
  mkdirSync(join(skills, 'poteto-mode'), { recursive: true })
  writeFileSync(join(skills, 'poteto-mode', 'SKILL.md'), 'orca-owned stub\n')
  writeFileSync(join(skills, 'poteto-mode', '.pstack-orca-sync.json'), '{"version":"other"}\n')

  install({ home, prefix: 'se-' })
  assert.equal(readFileSync(join(skills, 'poteto-mode', 'SKILL.md'), 'utf8'), 'orca-owned stub\n')
  const prefixed = join(skills, 'se-poteto-mode')
  const text = readFileSync(join(prefixed, 'SKILL.md'), 'utf8')
  assert.match(text, /^name: se-poteto-mode$/m)
  assert.match(text, /^# se-poteto-mode$/m)
  const marker = JSON.parse(readFileSync(join(prefixed, '.pstack-se-sync.json'), 'utf8'))
  assert.equal(marker.skill, 'poteto-mode')
  assert.equal(marker.prefix, 'se-')
  assert.ok(existsSync(join(skills, 'se-tdd')))

  install({ home })
  assert.equal(existsSync(join(skills, 'se-tdd')), false)
  assert.equal(readFileSync(join(skills, 'poteto-mode', 'SKILL.md'), 'utf8'), 'orca-owned stub\n')
  assert.ok(existsSync(join(skills, 'tdd', '.pstack-se-sync.json')))
  assert.equal(JSON.parse(readFileSync(join(skills, 'tdd', '.pstack-se-sync.json'), 'utf8')).prefix, '')

  assert.throws(() => install({ home, prefix: 'SE-' }), /prefix/)
  assert.throws(() => install({ home, prefix: 'bad_prefix' }), /prefix/)
})

test('WSL discovery, native placement, running-only refresh and registered uninstall', async t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-wsl-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const linux = join(root, 'fake-unc')
  const home = join(root, 'host')
  const bundle = join(linux, '.pstack-se-sync')
  const skills = join(linux, '.agents', 'skills')
  const models = join(bundle, 'pstack-models.md')
  const registry = join(home, '.pstack-se-sync', 'wsl-targets.json')
  const stub = join(skills, 'setup-pstack', 'SKILL.md')
  const own = join(skills, 'tdd', 'SKILL.md')
  mkdirSync(join(linux, '.codex'), { recursive: true })
  mkdirSync(join(skills, 'tdd'), { recursive: true })
  writeFileSync(own, 'my skill')

  let running = ''
  const calls = []
  const options = {
    platform: 'win32', hasRegisteredDistro: () => true, home,
    async run(args) {
      calls.push(args)
      if (args[0] === '-l') {
        const list = args.includes('--running') ? running : '\uFEFFdocker-desktop\r\ndocker-desktop-data\r\nBroken\r\n\0Ubuntu\r\n'
        return Buffer.from(list, 'utf16le')
      }
      assert.deepEqual(args.slice(2), ['--exec', 'sh', '-c', 'printf %s "$HOME"'])
      if (args[1] === 'Broken') throw new Error('home lookup timed out')
      assert.equal(args[1], 'Ubuntu')
      return Buffer.from('/home/lee')
    },
    resolveHome(distro, agentHome) {
      assert.equal(distro, 'Ubuntu')
      assert.equal(agentHome, '/home/lee')
      return linux
    }
  }
  const installed = await runTargets('install', options)
  assert.match(installed.skips.join('\n'), /WSL Broken: home lookup timed out/)
  assert.equal(calls.filter(args => args[0] === '-d').length, 2)
  assert.match(summarize(installed), /codex \(WSL Ubuntu\): \d+ skills/)
  const content = readFileSync(stub, 'utf8')
  assert.ok(content.includes('/home/lee/.pstack-se-sync/skills/setup-pstack/SKILL.md'))
  assert.doesNotMatch(content, /[A-Z]:\/|\\|\/mnt\/c\//i)
  assert.match(readFileSync(join(skills, 'how', 'agents', 'openai.yaml'), 'utf8'), /allow_implicit_invocation: false/)
  assert.equal(readFileSync(own, 'utf8'), 'my skill')
  assert.equal((await runTargets('status', options)).results.length, 2)
  writeFileSync(models, 'my choices')
  writeFileSync(join(bundle, 'VERSION'), 'stale')
  calls.length = 0
  assert.equal(summarize(await runTargets('refresh', options)), '')
  assert.deepEqual(calls, [['-l', '--running', '-q']])
  assert.equal(readFileSync(join(bundle, 'VERSION'), 'utf8'), 'stale')
  running = 'Ubuntu'
  await runTargets('refresh', options)
  assert.equal(readFileSync(join(bundle, 'VERSION'), 'utf8'), readFileSync(new URL('../tree/VERSION', import.meta.url), 'utf8'))
  assert.equal(readFileSync(stub, 'utf8'), content)
  await runTargets('uninstall', options)
  assert.equal(existsSync(registry), false)
  assert.equal(existsSync(stub), false)
  assert.equal(readFileSync(own, 'utf8'), 'my skill')
  assert.equal(readFileSync(models, 'utf8'), 'my choices')
})

test('WSL discovery failures leave host placement usable and empty distros untouched', async t => {
  const home = mkdtempSync(join(tmpdir(), 'pstack-host-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(join(home, '.codex'))
  const empty = join(home, 'empty-linux-home')
  mkdirSync(empty)
  const options = { home, platform: 'win32', hasRegisteredDistro: () => true, resolveHome: () => empty }
  const missing = await runTargets('install', {
    ...options, run: async () => { throw new Error('wsl.exe not found') }
  })
  assert.match(summarize(missing), /WSL: wsl.exe not found/)
  assert.ok(existsSync(join(home, '.agents', 'skills', 'setup-pstack', 'SKILL.md')))
  const noAgent = await runTargets('install', {
    ...options, run: async args => args[0] === '-l' ? Buffer.from('Empty', 'utf16le') : Buffer.from('/root')
  })
  assert.match(summarize(noAgent), /WSL Empty: no agents installed/)
  assert.equal(existsSync(join(empty, '.pstack-se-sync')), false)
  assert.equal(existsSync(join(home, '.pstack-se-sync', 'wsl-targets.json')), false)
})
for (const encoding of ['utf8', 'utf16le']) {
  for (const bom of ['', '\uFEFF']) {
    test(`distro names in ${encoding} ${bom ? 'with' : 'without'} BOM`, () => {
      const output = Buffer.from(bom + 'Ubuntu\r\n測試\r\n', encoding)
      assert.deepEqual(distroList(output), ['Ubuntu', '測試'])
    })
  }
}

test('registry probe recognizes a distro subkey and ignores root settings', async () => {
  const key = String.raw`HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Lxss`
  const settings = `${key}\r\n    DefaultVersion    REG_DWORD    0x2\r\n`
  assert.equal(await hasRegisteredDistro(async () => Buffer.from(settings)), false)
  const distro = `${key}\\{12345678-aaaa-bbbb-cccc-123456789abc}\r\n`
  assert.equal(await hasRegisteredDistro(async () => Buffer.from(settings + distro)), true)
})

test('absent WSL never invokes the runner or resolves a WSL home', async t => {
  const home = mkdtempSync(join(tmpdir(), 'pstack-absent-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  let checks = 0
  let calls = 0
  const options = {
    home, platform: 'win32', dryRun: true,
    hasRegisteredDistro() { checks++; return false },
    run() { calls++; throw Error('unexpected WSL call') },
    resolveHome() { calls++; throw Error('unexpected UNC access') }
  }
  assert.equal(summarize(await runTargets('refresh', options)), '')
  assert.equal(checks, 0)
  const bundle = join(home, '.pstack-se-sync')
  mkdirSync(bundle)
  writeFileSync(join(bundle, 'wsl-targets.json'), JSON.stringify([{ distro: 'Gone', agentHome: '/root' }]))
  for (const name of ['install', 'status', 'uninstall']) {
    assert.match(summarize(await runTargets(name, options)), /WSL: not installed/)
  }
  assert.equal(summarize(await runTargets('refresh', options)), '')
  assert.equal(checks, 4)
  assert.equal(calls, 0)
})

test('Install forgets missing distros and cleans recorded homes with no agents', async t => {
  const home = mkdtempSync(join(tmpdir(), 'pstack-clean-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const linux = join(home, 'linux')
  const agent = join(linux, '.codex')
  mkdirSync(agent, { recursive: true })
  const options = {
    home, platform: 'win32', hasRegisteredDistro: () => true,
    run: async args => Buffer.from(args[0] === '-l' ? 'Ubuntu\r\n' : '/root'),
    resolveHome: () => linux
  }
  await runTargets('install', options)
  const registry = join(home, '.pstack-se-sync', 'wsl-targets.json')
  const records = JSON.parse(readFileSync(registry))
  records.push({ distro: 'Deleted', agentHome: '/root' })
  writeFileSync(registry, JSON.stringify(records))
  rmSync(agent, { recursive: true })
  const skills = join(linux, '.agents', 'skills')
  const stub = join(skills, 'setup-pstack', 'SKILL.md')
  const user = join(skills, 'private')
  mkdirSync(user)
  writeFileSync(join(user, 'SKILL.md'), 'mine')
  const models = join(linux, '.pstack-se-sync', 'pstack-models.md')
  writeFileSync(models, 'choices')
  await runTargets('install', { ...options, dryRun: true })
  assert.deepEqual(JSON.parse(readFileSync(registry)), records)
  assert.ok(existsSync(stub))
  assert.match(summarize(await runTargets('install', options)), /codex \(WSL Ubuntu\): [1-9]\d* skills removed/)
  assert.equal(existsSync(registry), false)
  assert.equal(existsSync(stub), false)
  assert.equal(readFileSync(join(user, 'SKILL.md'), 'utf8'), 'mine')
  assert.equal(readFileSync(models, 'utf8'), 'choices')
})
