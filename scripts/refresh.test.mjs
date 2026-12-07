import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { distroList, hasRegisteredDistro, runTargets } from '../targets.mjs'
import { install, inspectStub, MARKER, refreshInstalled, status, summarize, uninstall } from '../skill-placement.mjs'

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

const DOCTOR = fileURLToPath(new URL('./doctor.mjs', import.meta.url))

function runDoctor(home) {
  return spawnSync(process.execPath, [DOCTOR, '--home', home], { encoding: 'utf8' })
}

function writeFixtureSkill(tree, skill) {
  const dir = join(tree, 'skills', skill)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${skill}\ndescription: fixture\n---\n# ${skill}\n`)
}

function makeFixtureTree(root, skills = ['a-one', 'z-last']) {
  mkdirSync(join(root, 'skills'), { recursive: true })
  mkdirSync(join(root, 'docs', 'harness'), { recursive: true })
  writeFileSync(join(root, 'docs', 'harness', 'se.md'), 'fixture harness\n')
  writeFileSync(join(root, 'VERSION'), 'pstack 0.0.0-fixture\n')
  for (const skill of skills) writeFixtureSkill(root, skill)
}

function installWithInjectedFailure({ root, home, tree, prefix = '', writeContains = '', renameContains = '' }) {
  const harness = join(root, 'fs-injection-harness')
  mkdirSync(harness, { recursive: true })
  const loader = join(harness, 'loader.mjs')
  const mockFs = join(harness, 'mock-fs.mjs')
  const runner = join(harness, 'runner.mjs')
  writeFileSync(loader, [
    'export async function resolve(specifier, context, nextResolve) {',
    '  if (specifier === \'node:fs\') return { url: new URL(\'./mock-fs.mjs\', import.meta.url).href, shortCircuit: true }',
    '  return nextResolve(specifier, context)',
    '}',
    '',
  ].join('\n'))
  writeFileSync(mockFs, [
    'import { createRequire } from \'node:module\'',
    'const fs = createRequire(import.meta.url)(\'node:fs\')',
    'let writeNeedle = process.env.PSTACK_TEST_FAIL_WRITE_CONTAINS || \'\'',
    'let renameNeedle = process.env.PSTACK_TEST_FAIL_RENAME_CONTAINS || \'\'',
    'export const writeFileSync = (path, ...args) => {',
    '  if (writeNeedle && String(path).includes(writeNeedle)) {',
    '    writeNeedle = \'\'',
    '    const data = typeof args[0] === \'string\' ? args[0].slice(0, 8) : args[0]',
    '    fs.writeFileSync(path, data)',
    '    const error = new Error(\'injected short write\')',
    '    error.code = \'EIO\'',
    '    throw error',
    '  }',
    '  return fs.writeFileSync(path, ...args)',
    '}',
    'export const renameSync = (from, to) => {',
    '  if (renameNeedle && String(from).includes(renameNeedle)) {',
    '    renameNeedle = \'\'',
    '    const error = new Error(\'injected rename failure\')',
    '    error.code = \'EIO\'',
    '    throw error',
    '  }',
    '  return fs.renameSync(from, to)',
    '}',
    'export const cpSync = fs.cpSync',
    'export const lstatSync = fs.lstatSync',
    'export const mkdirSync = fs.mkdirSync',
    'export const mkdtempSync = fs.mkdtempSync',
    'export const readdirSync = fs.readdirSync',
    'export const readFileSync = fs.readFileSync',
    'export const rmSync = fs.rmSync',
    'export const rmdirSync = fs.rmdirSync',
    'export const statSync = fs.statSync',
    '',
  ].join('\n'))
  writeFileSync(runner, [
    'const { install } = await import(process.env.PSTACK_TEST_MODULE)',
    'install({',
    '  home: process.env.PSTACK_TEST_HOME,',
    '  tree: process.env.PSTACK_TEST_TREE,',
    '  prefix: process.env.PSTACK_TEST_PREFIX ?? \'\',',
    '})',
    '',
  ].join('\n'))
  return spawnSync(process.execPath, ['--experimental-loader', loader, runner], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PSTACK_TEST_MODULE: new URL('../skill-placement.mjs', import.meta.url).href,
      PSTACK_TEST_HOME: home,
      PSTACK_TEST_TREE: tree,
      PSTACK_TEST_PREFIX: prefix,
      PSTACK_TEST_FAIL_WRITE_CONTAINS: writeContains,
      PSTACK_TEST_FAIL_RENAME_CONTAINS: renameContains,
    },
  })
}

function claudeStatus(result) {
  return result.agents.find(entry => entry.agent === 'claude')
}

test('status without a prefix reports all active prefixed stubs and install metadata', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-status-prefix-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })

  install({ home, prefix: 'se-' })
  const metadata = JSON.parse(readFileSync(join(home, '.pstack-se-sync', 'INSTALL.json'), 'utf8'))
  assert.equal(metadata.prefix, 'se-')

  const all = status({ home })
  const active = claudeStatus(all)
  assert.equal(all.activePrefix, 'se-')
  assert.deepEqual(all.prefixes, ['se-'])
  assert.ok(active.placed > 0)
  assert.equal(claudeStatus(status({ home, prefix: 'se-' })).placed, active.placed)
  assert.equal(claudeStatus(status({ home, prefix: '' })).placed, 0)
})

test('refresh without a prefix preserves the installed prefix', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-refresh-prefix-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skills = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  install({ home, prefix: 'se-' })

  const newer = join(root, 'newer-tree')
  cpSync(new URL('../tree', import.meta.url), newer, { recursive: true })
  const version = join(newer, 'VERSION')
  writeFileSync(version, readFileSync(version, 'utf8').replace(/^pstack .+/, 'pstack 99.0.0'))
  assert.ok(refreshInstalled({ home, tree: newer }))

  assert.equal(existsSync(join(skills, 'se-poteto-mode', 'SKILL.md')), true)
  assert.equal(existsSync(join(skills, 'poteto-mode')), false)
  const marker = JSON.parse(readFileSync(join(skills, 'se-poteto-mode', '.pstack-se-sync.json'), 'utf8'))
  assert.equal(marker.prefix, 'se-')
})

async function installWslFixture(t, prefix) {
  const root = mkdtempSync(join(tmpdir(), 'pstack-wsl-prefix-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'host')
  const linux = join(root, 'linux')
  mkdirSync(join(home, '.codex'), { recursive: true })
  mkdirSync(join(linux, '.codex'), { recursive: true })
  const options = {
    platform: 'win32', hasRegisteredDistro: () => true, home,
    async run(args) {
      if (args[0] === '-l') return Buffer.from('Ubuntu\r\n', 'utf16le')
      if (args[0] === '-d') return Buffer.from('/home/lee')
      throw new Error(`unexpected WSL call: ${args.join(' ')}`)
    },
    resolveHome(distro, agentHome) {
      assert.equal(distro, 'Ubuntu')
      assert.equal(agentHome, '/home/lee')
      return linux
    }
  }
  await runTargets('install', prefix === undefined ? options : { ...options, prefix })
  return {
    home,
    linux,
    options,
    registry: join(home, '.pstack-se-sync', 'wsl-targets.json'),
    bundleVersion: join(linux, '.pstack-se-sync', 'VERSION'),
    skills: join(linux, '.agents', 'skills')
  }
}

test('wrong-prefix uninstall preserves active stubs, bundle, and WSL registry in both directions', async t => {
  await t.test('prefixed install with omitted uninstall prefix', async t => {
    const fixture = await installWslFixture(t, 'se-')
    const result = await runTargets('uninstall', fixture.options)
    assert.equal(existsSync(join(fixture.skills, 'se-poteto-mode', 'SKILL.md')), true)
    assert.equal(existsSync(fixture.bundleVersion), true)
    assert.equal(existsSync(fixture.registry), true)
    for (const target of result.results) {
      assert.equal(target.keptBundle, true)
      assert.ok(target.agents.every(entry => entry.removed === 0))
    }

    await runTargets('uninstall', { ...fixture.options, prefix: 'se-' })
    assert.equal(existsSync(join(fixture.skills, 'se-poteto-mode', 'SKILL.md')), false)
    assert.equal(existsSync(fixture.bundleVersion), false)
    assert.equal(existsSync(fixture.registry), false)
  })

  await t.test('unprefixed install with a prefixed uninstall', async t => {
    const fixture = await installWslFixture(t)
    const result = await runTargets('uninstall', { ...fixture.options, prefix: 'se-' })
    assert.equal(existsSync(join(fixture.skills, 'poteto-mode', 'SKILL.md')), true)
    assert.equal(existsSync(fixture.bundleVersion), true)
    assert.equal(existsSync(fixture.registry), true)
    for (const target of result.results) {
      assert.equal(target.keptBundle, true)
      assert.ok(target.agents.every(entry => entry.removed === 0))
    }

    await runTargets('uninstall', { ...fixture.options, prefix: '' })
    assert.equal(existsSync(join(fixture.skills, 'poteto-mode', 'SKILL.md')), false)
    assert.equal(existsSync(fixture.bundleVersion), false)
    assert.equal(existsSync(fixture.registry), false)
  })
})

test('uninstall recovers a named prefix when ambiguous stubs coexist', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-ambiguous-uninstall-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })

  const seStub = join(skillsRoot, 'se-a-one')
  const altStub = join(skillsRoot, 'alt-a-one')
  cpSync(seStub, altStub, { recursive: true })
  writeFileSync(join(altStub, 'SKILL.md'), readFileSync(join(altStub, 'SKILL.md'), 'utf8').replaceAll('se-a-one', 'alt-a-one'))
  const markerPath = join(altStub, MARKER)
  const marker = JSON.parse(readFileSync(markerPath, 'utf8'))
  marker.prefix = 'alt-'
  writeFileSync(markerPath, `${JSON.stringify(marker)}\n`)
  const beforeSeStub = readFileSync(join(seStub, 'SKILL.md'), 'utf8')
  const target = join(home, '.pstack-se-sync')

  const first = uninstall({ home, tree, prefix: 'alt-' })
  assert.equal(first.prefixMismatch, false)
  assert.equal(first.keptBundle, true)
  assert.equal(claudeStatus(first).removed, 1)
  assert.equal(existsSync(altStub), false)
  assert.equal(readFileSync(join(seStub, 'SKILL.md'), 'utf8'), beforeSeStub)
  assert.equal(existsSync(join(target, 'VERSION')), true)
  assert.equal(existsSync(join(target, 'INSTALL.json')), true)

  const second = uninstall({ home, tree, prefix: 'se-' })
  assert.equal(second.prefixMismatch, false)
  assert.equal(second.keptBundle, false)
  assert.equal(existsSync(join(seStub, 'SKILL.md')), false)
  assert.equal(existsSync(join(target, 'VERSION')), false)
  assert.equal(existsSync(join(target, 'INSTALL.json')), false)
})

test('install-time WSL uninstall that keeps the bundle preserves its registry entry', async t => {
  const fixture = await installWslFixture(t, 'se-')
  rmSync(join(fixture.linux, '.codex'), { recursive: true, force: true })

  const result = await runTargets('install', { ...fixture.options, prefix: 'alt-' })
  assert.match(summarize(result), /WSL Ubuntu: no agents installed/)
  assert.equal(existsSync(join(fixture.skills, 'se-poteto-mode', 'SKILL.md')), true)
  assert.equal(existsSync(fixture.bundleVersion), true)
  assert.equal(existsSync(fixture.registry), true)
  assert.deepEqual(JSON.parse(readFileSync(fixture.registry, 'utf8')), [{ distro: 'Ubuntu', agentHome: '/home/lee' }])

  const seen = await runTargets('status', fixture.options)
  assert.ok(seen.results.some(entry => entry.label === 'WSL Ubuntu'), summarize(seen))
})

test('injected prefix-switch failure preserves old stubs and retry succeeds cleanly', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-atomic-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })

  const broken = join(root, 'broken-tree')
  cpSync(tree, broken, { recursive: true })
  writeFileSync(join(broken, 'skills', 'z-last', 'SKILL.md'), 'no frontmatter\n')
  assert.throws(() => install({ home, tree: broken, prefix: 'alt-' }), /frontmatter/)
  for (const skill of ['a-one', 'z-last']) {
    assert.equal(existsSync(join(skillsRoot, `se-${skill}`, 'SKILL.md')), true, `${skill} old stub was retired`)
  }

  writeFixtureSkill(broken, 'z-last')
  install({ home, tree: broken, prefix: 'alt-' })
  for (const skill of ['a-one', 'z-last']) {
    assert.equal(existsSync(join(skillsRoot, `alt-${skill}`, 'SKILL.md')), true, `${skill} new stub missing`)
    assert.equal(existsSync(join(skillsRoot, `se-${skill}`)), false, `${skill} old stub survived successful retry`)
  }
})

test('multi-root prefix-switch publish failure retires nothing and retry succeeds', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-multiroot-atomic-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(home, '.codex'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })

  const failed = installWithInjectedFailure({
    root, home, tree, prefix: 'alt-', writeContains: join(home, '.agents', 'skills'),
  })
  assert.notEqual(failed.status, 0, failed.stdout + failed.stderr)
  for (const skillsRoot of [join(home, '.claude', 'skills'), join(home, '.agents', 'skills')]) {
    for (const skill of ['a-one', 'z-last']) {
      assert.equal(existsSync(join(skillsRoot, `se-${skill}`, 'SKILL.md')), true, `${skillsRoot} retired se-${skill}`)
      assert.equal(existsSync(join(skillsRoot, `alt-${skill}`)), false, `${skillsRoot} stranded alt-${skill}`)
    }
  }
  const doctor = runDoctor(home)
  assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr)

  install({ home, tree, prefix: 'alt-' })
  for (const skillsRoot of [join(home, '.claude', 'skills'), join(home, '.agents', 'skills')]) {
    for (const skill of ['a-one', 'z-last']) {
      assert.equal(existsSync(join(skillsRoot, `alt-${skill}`, 'SKILL.md')), true)
      assert.equal(existsSync(join(skillsRoot, `se-${skill}`)), false)
    }
  }
})

test('multi-root publish failure keeps the previous bundle usable when skills change', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-multiroot-bundle-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(home, '.codex'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })
  const renamed = join(root, 'renamed-tree')
  cpSync(tree, renamed, { recursive: true })
  rmSync(join(renamed, 'skills', 'z-last'), { recursive: true, force: true })

  const failed = installWithInjectedFailure({
    root, home, tree: renamed, prefix: 'alt-', writeContains: join(home, '.agents', 'skills'),
  })
  assert.notEqual(failed.status, 0, failed.stdout + failed.stderr)
  for (const skill of ['a-one', 'z-last']) {
    assert.equal(existsSync(join(home, '.claude', 'skills', `se-${skill}`, 'SKILL.md')), true)
    assert.equal(existsSync(join(home, '.claude', 'skills', `alt-${skill}`)), false)
  }
  const doctor = runDoctor(home)
  assert.equal(doctor.status, 0, doctor.stdout + doctor.stderr)

  install({ home, tree: renamed, prefix: 'alt-' })
  assert.equal(existsSync(join(home, '.claude', 'skills', 'alt-a-one', 'SKILL.md')), true)
  assert.equal(existsSync(join(home, '.claude', 'skills', 'se-z-last')), false)
  const converged = runDoctor(home)
  assert.equal(converged.status, 0, converged.stdout + converged.stderr)
})

test('fully blocked prefix switch preserves the existing install and user destinations', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-blocked-switch-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const roots = [join(home, '.claude', 'skills'), join(home, '.agents', 'skills')]
  mkdirSync(join(home, '.claude'), { recursive: true })
  mkdirSync(join(home, '.codex'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })

  for (const skillsRoot of roots) {
    for (const skill of ['a-one', 'z-last']) {
      const blocked = join(skillsRoot, `alt-${skill}`)
      mkdirSync(blocked, { recursive: true })
      writeFileSync(join(blocked, 'SKILL.md'), 'personal skill\n')
    }
  }
  const metadataPath = join(home, '.pstack-se-sync', 'INSTALL.json')
  const beforeMetadata = readFileSync(metadataPath, 'utf8')
  const result = install({ home, tree, prefix: 'alt-' })

  assert.equal(result.blockedPrefixSwitch, true)
  assert.equal(result.activePrefix, 'se-')
  assert.equal(readFileSync(metadataPath, 'utf8'), beforeMetadata)
  assert.equal(JSON.parse(beforeMetadata).prefix, 'se-')
  for (const skillsRoot of roots) {
    for (const skill of ['a-one', 'z-last']) {
      assert.equal(existsSync(join(skillsRoot, `se-${skill}`, 'SKILL.md')), true, `retired se-${skill}`)
      assert.equal(readFileSync(join(skillsRoot, `alt-${skill}`, 'SKILL.md'), 'utf8'), 'personal skill\n')
    }
  }
})

test('short marker write keeps the existing marker valid and retry succeeds', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-marker-atomic-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })
  const markerPath = join(home, '.claude', 'skills', 'se-a-one', MARKER)
  const before = readFileSync(markerPath, 'utf8')

  const failed = installWithInjectedFailure({ root, home, tree, prefix: 'se-', writeContains: markerPath })
  assert.notEqual(failed.status, 0, failed.stdout + failed.stderr)
  assert.equal(readFileSync(markerPath, 'utf8'), before)

  install({ home, tree, prefix: 'se-' })
  const marker = JSON.parse(readFileSync(markerPath, 'utf8'))
  assert.equal(marker.skill, 'a-one')
  assert.equal(marker.prefix, 'se-')
})

test('failed INSTALL publication rolls back new stubs and refresh converges the previous install', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-install-metadata-atomic-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })
  const newer = join(root, 'newer-tree')
  cpSync(tree, newer, { recursive: true })
  writeFileSync(join(newer, 'VERSION'), 'pstack 0.0.1-fixture\n')
  const target = join(home, '.pstack-se-sync')
  const versionPath = join(target, 'VERSION')
  const beforeVersion = readFileSync(versionPath, 'utf8')

  const failed = installWithInjectedFailure({
    root, home, tree: newer, prefix: 'alt-', renameContains: 'INSTALL.json.next',
  })
  assert.notEqual(failed.status, 0, failed.stdout + failed.stderr)
  const metadata = JSON.parse(readFileSync(join(target, 'INSTALL.json'), 'utf8'))
  assert.equal(metadata.prefix, 'se-')
  assert.equal(metadata.version, 'pstack 0.0.0-fixture')
  assert.equal(readFileSync(versionPath, 'utf8'), beforeVersion)
  assert.equal(status({ home }).activePrefix, 'se-')
  assert.equal(existsSync(join(skillsRoot, 'se-a-one', 'SKILL.md')), true)
  assert.equal(existsSync(join(skillsRoot, 'alt-a-one')), false)

  assert.ok(refreshInstalled({ home, tree: newer }))
  const converged = JSON.parse(readFileSync(join(target, 'INSTALL.json'), 'utf8'))
  assert.equal(converged.prefix, 'se-')
  assert.equal(converged.version, 'pstack 0.0.1-fixture')
  assert.equal(readFileSync(versionPath, 'utf8'), 'pstack 0.0.1-fixture\n')
  assert.equal(existsSync(join(skillsRoot, 'se-a-one', 'SKILL.md')), true)
  assert.equal(existsSync(join(skillsRoot, 'alt-a-one')), false)
  assert.equal(existsSync(join(target, 'VERSION.next')), false)
  assert.equal(existsSync(join(target, 'INSTALL.json.next')), false)
})

test('failed VERSION publication keeps the committed install recoverable and refresh converges it', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-metadata-atomic-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })
  const newer = join(root, 'newer-tree')
  cpSync(tree, newer, { recursive: true })
  writeFileSync(join(newer, 'VERSION'), 'pstack 0.0.1-fixture\n')
  const target = join(home, '.pstack-se-sync')
  const versionPath = join(target, 'VERSION')
  const beforeVersion = readFileSync(versionPath, 'utf8')

  const failed = installWithInjectedFailure({
    root, home, tree: newer, prefix: 'alt-', renameContains: 'VERSION.next',
  })
  assert.notEqual(failed.status, 0, failed.stdout + failed.stderr)
  const metadata = JSON.parse(readFileSync(join(target, 'INSTALL.json'), 'utf8'))
  assert.equal(metadata.prefix, 'alt-')
  assert.equal(metadata.version, 'pstack 0.0.1-fixture')
  assert.equal(readFileSync(versionPath, 'utf8'), beforeVersion)
  assert.equal(status({ home }).version, 'pstack 0.0.1-fixture')
  assert.equal(status({ home }).activePrefix, 'alt-')
  assert.equal(existsSync(join(skillsRoot, 'alt-a-one', 'SKILL.md')), true)
  assert.equal(existsSync(join(skillsRoot, 'se-a-one', 'SKILL.md')), true)

  assert.ok(refreshInstalled({ home, tree: newer }))
  const converged = JSON.parse(readFileSync(join(target, 'INSTALL.json'), 'utf8'))
  assert.equal(converged.prefix, 'alt-')
  assert.equal(converged.version, 'pstack 0.0.1-fixture')
  assert.equal(readFileSync(versionPath, 'utf8'), 'pstack 0.0.1-fixture\n')
  assert.equal(existsSync(join(skillsRoot, 'alt-a-one', 'SKILL.md')), true)
  assert.equal(existsSync(join(skillsRoot, 'se-a-one')), false)
  assert.equal(existsSync(join(target, 'VERSION.next')), false)
  assert.equal(existsSync(join(target, 'INSTALL.json.next')), false)
})

test('abandoned staging and pending metadata are cleaned without holding the bundle hostage', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-staging-recovery-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })
  const target = join(home, '.pstack-se-sync')
  const abandoned = [
    join(skillsRoot, '.pstack-se-sync-staging-empty'),
    join(skillsRoot, '.pstack-se-sync-staging-corrupt'),
  ]
  const seedInterruptedState = () => {
    mkdirSync(abandoned[0], { recursive: true })
    mkdirSync(abandoned[1], { recursive: true })
    const sentinel = `${JSON.stringify({ staging: true, pid: process.pid })}\n`
    writeFileSync(join(abandoned[0], '.pstack-se-sync-staging.json'), sentinel)
    writeFileSync(join(abandoned[1], '.pstack-se-sync-staging.json'), sentinel)
    writeFileSync(join(abandoned[1], 'SKILL.md'), 'interrupted\n')
    writeFileSync(join(abandoned[1], MARKER), '{"version')
    writeFileSync(join(target, 'VERSION.next'), 'stale version\n')
    writeFileSync(join(target, 'INSTALL.json.next'), 'stale metadata\n')
  }

  seedInterruptedState()
  install({ home, tree, prefix: 'se-' })
  for (const path of [...abandoned, join(target, 'VERSION.next'), join(target, 'INSTALL.json.next')]) {
    assert.equal(existsSync(path), false, `${path} survived install recovery`)
  }

  seedInterruptedState()
  const result = uninstall({ home, tree, prefix: 'se-' })
  assert.equal(result.keptBundle, false)
  for (const path of [...abandoned, join(target, 'VERSION'), join(target, 'INSTALL.json')]) {
    assert.equal(existsSync(path), false, `${path} survived uninstall recovery`)
  }
})

test('unmarked staging-like folders survive install cleanup', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-staging-ownership-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const notes = join(skillsRoot, '.pstack-se-sync-staging-notes')
  mkdirSync(notes, { recursive: true })
  writeFileSync(join(notes, 'notes.txt'), 'personal notes\n')
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)

  install({ home, tree, prefix: 'se-' })
  assert.equal(readFileSync(join(notes, 'notes.txt'), 'utf8'), 'personal notes\n')
})

test('mismatched uninstall performs zero filesystem mutations', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-mismatch-readonly-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)
  install({ home, tree, prefix: 'se-' })

  const target = join(home, '.pstack-se-sync')
  const notes = join(skillsRoot, '.pstack-se-sync-staging-notes')
  const owned = join(skillsRoot, '.pstack-se-sync-staging-owned')
  mkdirSync(notes, { recursive: true })
  mkdirSync(owned, { recursive: true })
  writeFileSync(join(notes, 'notes.txt'), 'personal notes\n')
  writeFileSync(join(owned, '.pstack-se-sync-staging.json'), `${JSON.stringify({ staging: true, pid: process.pid })}\n`)
  writeFileSync(join(owned, 'partial.txt'), 'owned partial\n')
  writeFileSync(join(target, 'VERSION.next'), 'stale version\n')
  writeFileSync(join(target, 'INSTALL.json.next'), 'stale metadata\n')
  const stubPath = join(skillsRoot, 'se-a-one', 'SKILL.md')
  const beforeStub = readFileSync(stubPath, 'utf8')
  const beforeVersion = readFileSync(join(target, 'VERSION'), 'utf8')
  const beforeMetadata = readFileSync(join(target, 'INSTALL.json'), 'utf8')

  const result = uninstall({ home, tree, prefix: 'alt-' })
  assert.equal(result.prefixMismatch, true)
  assert.equal(claudeStatus(result).removed, 0)
  assert.equal(readFileSync(join(notes, 'notes.txt'), 'utf8'), 'personal notes\n')
  assert.equal(readFileSync(join(owned, 'partial.txt'), 'utf8'), 'owned partial\n')
  assert.equal(readFileSync(join(target, 'VERSION.next'), 'utf8'), 'stale version\n')
  assert.equal(readFileSync(join(target, 'INSTALL.json.next'), 'utf8'), 'stale metadata\n')
  assert.equal(readFileSync(stubPath, 'utf8'), beforeStub)
  assert.equal(readFileSync(join(target, 'VERSION'), 'utf8'), beforeVersion)
  assert.equal(readFileSync(join(target, 'INSTALL.json'), 'utf8'), beforeMetadata)
})

test('empty object markers are corrupt across status, install, uninstall, and doctor', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-empty-marker-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skillsRoot = join(home, '.claude', 'skills')
  const blocked = join(skillsRoot, 'a-one')
  mkdirSync(blocked, { recursive: true })
  writeFileSync(join(blocked, 'SKILL.md'), 'user skill\n')
  writeFileSync(join(blocked, MARKER), '{}\n')
  writeFileSync(join(blocked, '.pstack-orca-sync.json'), '{"version":"other"}\n')
  assert.equal(inspectStub(blocked).ownership, 'corrupt')
  const tree = join(root, 'fixture-tree')
  makeFixtureTree(tree)

  install({ home, tree })
  assert.equal(readFileSync(join(blocked, 'SKILL.md'), 'utf8'), 'user skill\n')
  assert.equal(readFileSync(join(blocked, MARKER), 'utf8'), '{}\n')
  assert.equal(claudeStatus(status({ home })).placed, 1)

  uninstall({ home, tree })
  assert.equal(readFileSync(join(blocked, 'SKILL.md'), 'utf8'), 'user skill\n')
  install({ home, tree })
  assert.equal(readFileSync(join(blocked, 'SKILL.md'), 'utf8'), 'user skill\n')

  const doctor = runDoctor(home)
  const output = doctor.stdout + doctor.stderr
  assert.equal(doctor.status, 1, output)
  assert.match(output, /corrupt marker/i)
})

test('plain status summary includes the active prefix', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-status-summary-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(join(home, '.claude'), { recursive: true })
  install({ home, prefix: 'se-' })

  assert.match(summarize(status({ home })), /^active prefix: se-$/m)
})

test('corrupt null and mixed markers are preserved and reported without crashes', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-markers-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skills = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  install({ home })

  const nullDir = join(skills, 'tdd')
  writeFileSync(join(nullDir, '.pstack-se-sync.json'), 'null\n')
  const invalidDir = join(skills, 'research')
  writeFileSync(join(invalidDir, '.pstack-se-sync.json'), '{not json\n')
  const mixedDir = join(skills, 'how')
  const mixedBefore = readFileSync(join(mixedDir, 'SKILL.md'), 'utf8')
  writeFileSync(join(mixedDir, '.pstack-orca-sync.json'), '{"version":"other"}\n')

  assert.doesNotThrow(() => status({ home }))
  assert.doesNotThrow(() => uninstall({ home, dryRun: true }))
  uninstall({ home })
  assert.equal(existsSync(join(nullDir, 'SKILL.md')), true)
  assert.equal(existsSync(join(invalidDir, 'SKILL.md')), true)
  assert.equal(readFileSync(join(mixedDir, 'SKILL.md'), 'utf8'), mixedBefore)
  assert.equal(existsSync(join(mixedDir, '.pstack-orca-sync.json')), true)

  const doctor = runDoctor(home)
  const output = doctor.stdout + doctor.stderr
  assert.equal(doctor.status, 1, output)
  assert.match(output, /invalid|corrupt|null/i)
  assert.match(output, /mixed|conflict/i)
  assert.doesNotMatch(output, /unprefixed \.pstack-orca-sync\.json/)
})

test('doctor reports missing stubs in an installed agent', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-doctor-missing-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  const skills = join(home, '.claude', 'skills')
  mkdirSync(join(home, '.claude'), { recursive: true })
  install({ home })
  rmSync(join(skills, 'tdd'), { recursive: true, force: true })

  const doctor = runDoctor(home)
  const output = doctor.stdout + doctor.stderr
  assert.equal(doctor.status, 1, output)
  assert.match(output, /missing|incomplete/i)
})

test('wrong-prefix uninstall preserves a recorded zero-stub install', t => {
  const root = mkdtempSync(join(tmpdir(), 'pstack-se-zero-stub-mismatch-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const home = join(root, 'home')
  mkdirSync(home, { recursive: true })

  install({ home, prefix: 'se-' })
  const current = status({ home })
  assert.equal(current.activePrefix, 'se-')
  assert.deepEqual(current.prefixes, [])

  const mismatch = uninstall({ home, prefix: 'alt-' })
  assert.equal(mismatch.prefixMismatch, true)
  assert.equal(mismatch.keptBundle, true)
  assert.equal(existsSync(join(home, '.pstack-se-sync', 'INSTALL.json')), true)
  assert.equal(existsSync(join(home, '.pstack-se-sync', 'VERSION')), true)
  assert.match(summarize(mismatch), /active prefix is "se-"; uninstall with --prefix se-/)

  const matching = uninstall({ home, prefix: 'se-' })
  assert.equal(matching.prefixMismatch, false)
  assert.equal(matching.keptBundle, false)
  assert.equal(existsSync(join(home, '.pstack-se-sync', 'INSTALL.json')), false)
})
