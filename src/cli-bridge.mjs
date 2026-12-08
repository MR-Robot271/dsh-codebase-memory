import { spawn } from 'node:child_process'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

// Resolve the codebase-memory-mcp executable. We rely on the same global
// install the MCP-client bundle uses (see cordis.patch.yml). One CLI
// invocation launches its own short-lived .exe process — startup cost is a
// few seconds, which we accept to keep the bridge dependency-free.

function resolveExecutable() {
  if (process.platform === 'win32') {
    const candidates = [
      join(process.env.APPDATA || join(homedir(), 'AppData', 'Roaming'), 'npm', 'node_modules', 'codebase-memory-mcp', 'bin', 'codebase-memory-mcp.exe'),
      ...npxCacheCandidates(),
      'C:/Program Files/nodejs/node_modules/codebase-memory-mcp/bin/codebase-memory-mcp.exe',
    ]
    for (const candidate of candidates) if (existsSync(candidate)) return candidate
    return candidates[0] // fall back; spawn will surface a clear error
  }
  const candidates = [
    '/usr/local/lib/node_modules/codebase-memory-mcp/bin/codebase-memory-mcp',
    '/usr/lib/node_modules/codebase-memory-mcp/bin/codebase-memory-mcp',
  ]
  for (const candidate of candidates) if (existsSync(candidate)) return candidate
  return candidates[0]
}

// `npx -y codebase-memory-mcp` stores the runtime under
// %LOCALAPPDATA%\npm-cache\_npx\<hash>\node_modules\... — one hash directory per
// resolved spec, so look inside every entry. Ordering is filesystem dependent;
// any match is a working runtime.
function npxCacheCandidates() {
  const root = join(process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local'), 'npm-cache', '_npx')
  try {
    return readdirSync(root)
      .map((entry) => join(root, entry, 'node_modules', 'codebase-memory-mcp', 'bin', 'codebase-memory-mcp.exe'))
      .filter((candidate) => existsSync(candidate))
  } catch {
    return []
  }
}

// `cli --json` prints the raw MCP CallToolResult envelope:
//   {"content":[{"type":"text","text":"{...}"}],"structuredContent":{...},"isError":false}
// Prefer structuredContent (a real object); otherwise parse the text payload.
// A flat payload (older runtimes, test doubles) passes through untouched.
export function unwrapToolResult(envelope) {
  if (!envelope || typeof envelope !== 'object' || Array.isArray(envelope)) return envelope
  const structured = envelope.structuredContent
  if (structured && typeof structured === 'object' && !Array.isArray(structured)) return structured
  if (!Array.isArray(envelope.content)) return envelope
  const text = envelopeText(envelope)
  if (text === '') return envelope
  try {
    return JSON.parse(text)
  } catch {
    return envelope
  }
}

function isTextBlock(block) {
  return Boolean(block) && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string'
}

function envelopeText(value) {
  if (!value || typeof value !== 'object' || !Array.isArray(value.content)) return ''
  return value.content
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('')
    .trim()
}

function parseJson(text) {
  const trimmed = text.trim()
  if (trimmed === '') return undefined
  try {
    return JSON.parse(trimmed)
  } catch {
    return undefined
  }
}

let argFileSequence = 0

// `spawnImpl` exists so the argument construction and result parsing can be
// exercised without a real runtime binary (Windows cannot spawn an
// extensionless shebang script, and the real CLI needs a native install).
export function createCliBridge({ executable = resolveExecutable(), timeoutMs = 600_000, spawnImpl = spawn } = {}) {
  return {
    executable,

    // Run `codebase-memory-mcp cli --json <tool_name> --args-file <path>` and
    // return the unwrapped tool payload on success. Throws with a wrapped
    // error so callers can surface the message in watcher state.
    // NOTE: codebase-memory-mcp >= 0.11.0 made JSON output an explicit opt-in
    // (the default response is the lean human-readable form); --json is
    // required for the raw MCP result envelope this bridge parses.
    // NOTE: >= 0.12.0 deprecates passing the JSON arguments as a bare
    // positional argument, so the arguments travel through --args-file, which
    // also sidesteps command-line length and quoting limits.
    async callTool(toolName, args = {}) {
      const argsPath = join(tmpdir(), `dsh-codebase-memory-args-${process.pid}-${++argFileSequence}.json`)
      writeFileSync(argsPath, JSON.stringify(args), 'utf8')
      const cleanup = () => {
        try { rmSync(argsPath, { force: true }) } catch { /* ignore */ }
      }

      return new Promise((resolve, reject) => {
        const child = spawnImpl(executable, ['cli', '--json', toolName, '--args-file', argsPath], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        })

        let stdout = ''
        let stderr = ''
        let settled = false
        const finish = (fn, value) => {
          if (settled) return
          settled = true
          try { child.kill() } catch { /* ignore */ }
          cleanup()
          fn(value)
        }

        const timer = setTimeout(() => {
          finish(reject, new Error(`codebase-memory-mcp cli ${toolName} timed out after ${timeoutMs}ms`))
        }, timeoutMs)

        child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8') })
        child.stderr.on('data', (chunk) => { stderr += chunk.toString('utf8') })

        child.on('error', (err) => {
          clearTimeout(timer)
          finish(reject, new Error(`codebase-memory-mcp cli ${toolName} spawn failed: ${err.message}`))
        })

        child.on('close', (code) => {
          clearTimeout(timer)
          const parsed = parseJson(stdout)
          if (code !== 0) {
            // The MCP envelope still explains the failure on stdout when the
            // tool reported isError; stderr otherwise.
            const detail = envelopeText(parsed) || stderr.trim() || `exit code ${code}`
            finish(reject, new Error(`codebase-memory-mcp cli ${toolName} failed: ${detail}`))
            return
          }
          // The CLI prints a single JSON object on success.
          if (parsed === undefined) {
            if (stdout.trim() === '') {
              finish(resolve, null)
              return
            }
            finish(reject, new Error(`codebase-memory-mcp cli ${toolName} returned non-JSON: ${stdout.trim().slice(0, 200)}`))
            return
          }
          if (parsed && parsed.isError === true) {
            finish(reject, new Error(`codebase-memory-mcp cli ${toolName} failed: ${envelopeText(parsed) || 'tool reported isError'}`))
            return
          }
          finish(resolve, unwrapToolResult(parsed))
        })
      })
    },

    async listProjects() {
      // 0.12.x renders a human-readable table unless the tool itself is asked
      // for JSON; `format` is a tool argument, not a CLI flag.
      const payload = await this.callTool('list_projects', { format: 'json' })
      if (Array.isArray(payload)) return payload
      return payload && Array.isArray(payload.projects) ? payload.projects : []
    },

    async indexRepository(repoPath, mode = 'moderate') {
      return await this.callTool('index_repository', { repo_path: repoPath, mode })
    },

    async indexStatus(projectName) {
      try {
        return await this.callTool('index_status', { project: projectName, format: 'json' })
      } catch (err) {
        return { error: err.message }
      }
    },

    // codebase-memory-mcp >= 0.12.0 keeps its state in a long-lived daemon, and
    // the thin MCP frontend cannot always start that daemon itself (the spawn
    // gives up after 30 s and the MCP server reports "disconnected"). Start it
    // once from the plugin instead: `daemon start` joins an existing daemon, so
    // firing it on every plugin load is harmless.
    startDaemon() {
      try {
        const child = spawnImpl(executable, ['daemon', 'start'], {
          stdio: 'ignore',
          detached: true,
          windowsHide: true,
        })
        child.on?.('error', () => { /* surfaced by cli-info / lastError instead */ })
        child.unref?.()
        return true
      } catch {
        return false
      }
    },
  }
}
