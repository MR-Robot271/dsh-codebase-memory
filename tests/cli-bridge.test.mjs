import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync } from 'node:fs'
import { createCliBridge, unwrapToolResult } from '../src/cli-bridge.mjs'

// A fake `spawn` that records the invocation, captures the --args-file payload
// while it still exists, and replays the canned stdout / stderr / exit code.
// Injecting spawn keeps the test portable: on Windows an extensionless script
// with a shebang cannot be executed, and the real runtime needs a native
// install the unit tests must not depend on.
function makeFakeSpawn({ stdout = '', stderr = '', code = 0 }) {
  const calls = []
  function spawnImpl(file, args, options) {
    const argsIndex = args.indexOf('--args-file')
    const argsPath = argsIndex >= 0 ? args[argsIndex + 1] : null
    calls.push({
      file,
      args,
      options,
      argsPath,
      argsFileContent: argsPath && existsSync(argsPath) ? readFileSync(argsPath, 'utf8') : null,
    })
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    child.kill = () => {}
    child.unref = () => { child.unreferenced = true }
    setImmediate(() => {
      if (stdout !== '') child.stdout.emit('data', Buffer.from(stdout, 'utf8'))
      if (stderr !== '') child.stderr.emit('data', Buffer.from(stderr, 'utf8'))
      child.emit('close', code)
    })
    return child
  }
  return { spawnImpl, calls }
}

// Shape printed by `codebase-memory-mcp cli --json`: the raw MCP CallToolResult
// envelope with the tool payload as a JSON string inside content[0].text.
function envelope(payload, { isError = false } = {}) {
  return JSON.stringify({
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    isError,
  })
}

test('callTool passes --json and the tool name, with arguments in an --args-file', async () => {
  const { spawnImpl, calls } = makeFakeSpawn({ stdout: envelope({ projects: [] }) })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  await cli.listProjects()

  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, 'cbm')
  assert.deepEqual(calls[0].args.slice(0, 3), ['cli', '--json', 'list_projects'])
  assert.equal(calls[0].args[3], '--args-file')
  // 0.12.x only emits JSON when the tool itself is asked for it.
  assert.deepEqual(JSON.parse(calls[0].argsFileContent), { format: 'json' })
  // The temporary argument file must not outlive the call.
  assert.equal(existsSync(calls[0].argsPath), false)
})

test('listProjects unwraps the raw MCP envelope', async () => {
  const payload = { projects: [{ name: 'alpha', root_path: '/a' }, { name: 'beta', root_path: '/b' }] }
  const { spawnImpl } = makeFakeSpawn({ stdout: envelope(payload) })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  assert.deepEqual(await cli.listProjects(), payload.projects)
})

test('listProjects prefers structuredContent over the rendered text', async () => {
  // What `cli --json list_projects` actually prints: a human table in
  // content[].text plus the machine-readable object in structuredContent.
  const stdout = JSON.stringify({
    content: [{ type: 'text', text: 'projects: 1  (cols: name root_path branch)\n  alpha /a main\n' }],
    structuredContent: { projects: [{ name: 'alpha', root_path: '/a', branch: 'main' }] },
    isError: false,
  })
  const { spawnImpl } = makeFakeSpawn({ stdout })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  assert.deepEqual(await cli.listProjects(), [{ name: 'alpha', root_path: '/a', branch: 'main' }])
})

test('listProjects also accepts a flat payload (older runtimes, test doubles)', async () => {
  const { spawnImpl } = makeFakeSpawn({ stdout: JSON.stringify({ projects: [{ name: 'legacy' }] }) })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  assert.deepEqual(await cli.listProjects(), [{ name: 'legacy' }])
})

test('indexRepository forwards repo_path and mode args through the args file', async () => {
  const { spawnImpl, calls } = makeFakeSpawn({ stdout: envelope({ status: 'indexed' }) })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  await cli.indexRepository('/tmp/repo', 'fast')

  assert.deepEqual(calls[0].args.slice(0, 3), ['cli', '--json', 'index_repository'])
  assert.equal(calls[0].argsFileContent, '{"repo_path":"/tmp/repo","mode":"fast"}')
})

test('an isError envelope rejects with the tool message', async () => {
  const { spawnImpl } = makeFakeSpawn({ stdout: envelope('project not found', { isError: true }), code: 1 })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  await assert.rejects(() => cli.indexRepository('/tmp/repo'), /project not found/)
})

test('indexStatus catches CLI failures and returns { error }', async () => {
  const { spawnImpl } = makeFakeSpawn({ stdout: 'not-json-output' })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  const result = await cli.indexStatus('missing')
  assert.ok(result.error && result.error.includes('non-JSON'))
})

test('a stderr failure surfaces in the wrapped error', async () => {
  const { spawnImpl } = makeFakeSpawn({ stderr: 'runtime unavailable', code: 2 })
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })
  await assert.rejects(() => cli.indexRepository('/tmp/repo'), /runtime unavailable/)
})

test('startDaemon launches a detached `daemon start` and does not wait for it', () => {
  const { spawnImpl, calls } = makeFakeSpawn({})
  const cli = createCliBridge({ executable: 'cbm', spawnImpl, timeoutMs: 10_000 })

  assert.equal(cli.startDaemon(), true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].file, 'cbm')
  assert.deepEqual(calls[0].args, ['daemon', 'start'])
  assert.equal(calls[0].options.detached, true)
  assert.equal(calls[0].options.stdio, 'ignore')
})

test('unwrapToolResult leaves a flat payload and unparseable text alone', () => {
  assert.deepEqual(unwrapToolResult({ projects: [] }), { projects: [] })
  const broken = { content: [{ type: 'text', text: 'not json' }], isError: false }
  assert.equal(unwrapToolResult(broken), broken)
  assert.equal(unwrapToolResult(null), null)
})
