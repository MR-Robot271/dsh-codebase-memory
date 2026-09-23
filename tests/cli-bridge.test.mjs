import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCliBridge } from '../src/cli-bridge.mjs'

// A fake executable that records its argv and prints a canned JSON envelope.
// It stands in for codebase-memory-mcp >= 0.11.0, whose `cli` subcommand only
// emits JSON when --json is passed explicitly.
function makeFakeBin(cannedJson, argvFile) {
  const dir = mkdtempSync(join(tmpdir(), 'cbm-bridge-test-'))
  const bin = join(dir, 'fake-cbm')
  const script = `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(${JSON.stringify(argvFile)}, JSON.stringify(process.argv.slice(2)) + '\\n')
process.stdout.write(${JSON.stringify(cannedJson)})
process.exit(Number(process.env.CBM_EXIT || 0))
`
  writeFileSync(bin, script)
  chmodSync(bin, 0o755)
  return { dir, bin }
}

test('callTool passes --json before the tool name (v0.11.0 contract)', async () => {
  const argvFile = join(tmpdir(), `cbm-argv-${Date.now()}.json`)
  const { dir, bin } = makeFakeBin('{"projects":[]}', argvFile)
  try {
    const cli = createCliBridge({ executable: bin, timeoutMs: 10_000 })
    await cli.listProjects()
    const argv = JSON.parse(readFileSync(argvFile, 'utf8'))
    assert.deepEqual(argv, ['cli', '--json', 'list_projects', '{}'])
  } finally {
    rmSync(argvFile, { force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test('listProjects parses the raw envelope projects array', async () => {
  const argvFile = join(tmpdir(), `cbm-argv-${Date.now()}.json`)
  const { dir, bin } = makeFakeBin(JSON.stringify({ projects: [{ name: 'alpha' }, { name: 'beta' }] }), argvFile)
  try {
    const cli = createCliBridge({ executable: bin, timeoutMs: 10_000 })
    const projects = await cli.listProjects()
    assert.deepEqual(projects, [{ name: 'alpha' }, { name: 'beta' }])
  } finally {
    rmSync(argvFile, { force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test('indexRepository forwards repo_path and mode args', async () => {
  const argvFile = join(tmpdir(), `cbm-argv-${Date.now()}.json`)
  const { dir, bin } = makeFakeBin('{"ok":true}', argvFile)
  try {
    const cli = createCliBridge({ executable: bin, timeoutMs: 10_000 })
    await cli.indexRepository('/tmp/repo', 'fast')
    const argv = JSON.parse(readFileSync(argvFile, 'utf8'))
    assert.deepEqual(argv, ['cli', '--json', 'index_repository', '{"repo_path":"/tmp/repo","mode":"fast"}'])
  } finally {
    rmSync(argvFile, { force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})

test('indexStatus catches CLI failures and returns { error }', async () => {
  const argvFile = join(tmpdir(), `cbm-argv-${Date.now()}.json`)
  // Plain-text output (not JSON) must surface as { error } after a reject.
  const { dir, bin } = makeFakeBin('not-json-output', argvFile)
  try {
    const cli = createCliBridge({ executable: bin, timeoutMs: 10_000 })
    const result = await cli.indexStatus('missing')
    assert.ok(result.error && result.error.includes('non-JSON'))
  } finally {
    rmSync(argvFile, { force: true })
    rmSync(dir, { recursive: true, force: true })
  }
})