# Changelog

## 0.4.5 - 2026-12-08

### Fixed

- `list_projects` and `index_status` now ask the tool itself for `format: "json"`. On 0.12.1 `cli --json` wraps the human-rendered table in the MCP envelope, so the watcher's auto-attach parsed no projects and never attached anything; the CLI-level `--format json` flag documented on the upstream main branch does not exist in 0.12.1 (it is read as a tool name and fails with `unknown tool: --format`). Verified against the real binary: `list_projects {"format":"json"}` returns `structuredContent.projects`.
- `unwrapToolResult` prefers `structuredContent`, then parses `content[].text`, then returns the envelope as-is.

## 0.4.4 - 2026-12-08

### Added

- The watcher bundle warms the upstream daemon at load: `<runtime> daemon start`, detached and fire-and-forget, `startDaemon: false` to disable. Runtime 0.12.x keeps its state in a long-lived daemon, and the thin MCP frontend's own auto-start does not work here — it gives up after `CBM daemon could not start within 30000 ms` and the bridge row stays `disconnected`, while a daemon started out of band lets the same frontend complete the handshake immediately. Starting the daemon alongside the plugin lets the MCP client's reconnect budget land on a live daemon.

## 0.4.3 - 2026-12-08

### Fixed

- The MCP row pointed `cwd` at `%TEMP%/dsh-codebase-memory-session`, a directory nothing ever created. Node's `spawn` rejects a missing working directory with `ENOENT` before the process starts, so `codebase_memory` could never connect on a machine that had not happened to create that path. The server now runs in the system temp directory itself (`TEMP`, else `TMPDIR`, else `/tmp`), which always exists.

## 0.4.2 - 2026-12-08

### Fixed

- The Windows MCP bridge never connected under the Electron Host. The bundle spawned `process.execPath` with npm's `npx-cli.js` as an argument, but in the desktop app `process.execPath` is `DeepSeek Harness.exe`, not `node.exe`, so the assembled path did not exist and the server stayed `disconnected`. Windows now runs `npx -y codebase-memory-mcp@0.12.1` through `%ComSpec%` (`cmd.exe /d /s /c …`), which also covers npm installs that ship `npx.cmd` rather than an executable shim.
- The watcher's executable resolver now looks inside every `%LOCALAPPDATA%\npm-cache\_npx\<hash>\node_modules\codebase-memory-mcp\bin` directory. The old candidate omitted the per-spec hash directory, so an npx-provided runtime was never found without a global install.

## 0.4.1 - 2026-12-08

### Fixed

- Widen the `@deepseek-ai/dsh-mcp-client` peer range to `^0.1.0-rc.7 || ^0.2.2-rc.5`. The `^0.1.0-rc.7`-only declaration made DSH 0.2.2-rc.5 refuse the install (`incompatible-version`) even though every configuration field this bundle passes — `serverName`, `transport`, `command`/`args`/`cwd`, `toolCallTimeoutMs`, `failOnStartupError`, `reconnect.{enabled,initialDelayMs,maxDelayMs,maxAttempts}` — is still accepted by the 0.2.2-rc.5 client.
- Install pin in both READMEs moves to `#0.4.1`.

## 0.4.0 - 2026-12-08

### Changed

- Upgrade the bridged upstream runtime from `codebase-memory-mcp@0.11.0` to `@0.12.1` (index format 2, documentation layer, Helm and infrastructure-as-code graphs, CBM Lens graph UI, faster indexing). `0.12.1` rather than `0.12.0` because `0.12.0` shipped broken npm/pnpm/pip/Go installs upstream.
- CLI bridge passes tool arguments in `--args-file <path>` instead of the inline JSON positional argument, which v0.12.0 deprecated and now warns about on stderr for every rebuild. `--json` remains required: it is still the only way to get machine-readable output.
- CLI bridge unwraps the raw MCP result envelope (`content[]…text`) before reading the tool payload. `list_projects` auto-attach and the `index_repository` result summary previously looked for `projects` / `status` on the envelope itself and silently saw nothing; a flat payload from an older runtime still parses.
- A tool error (`isError` in the envelope) now surfaces the tool's own message instead of a bare exit code.

### Notes

- The first `index_repository` after upgrading rebuilds each existing index once: v0.12.0 changed macro, enumerator and field identities and moved the index format from 1 to 2. ADRs carry over.
- That rebuild drops cross-repo `CROSS_*` edges; re-run `index_repository(mode="cross-repo-intelligence")` for linked projects.
- `index_repository` now executes daemon-side (v0.12.0 moved indexing into the upstream daemon), so the first CLI rebuild after a reboot pays a one-time cold-start cost.

## 0.3.0 - 2026-09-23

### Changed

- Upgrade the bridged upstream runtime from `codebase-memory-mcp@0.10.8` to `@0.11.0` (ordinal release: index format move, lean-by-default tool output contract, 40–80% lower peak memory on large corpora).
- CLI bridge now passes `--json` to `codebase-memory-mcp cli` — v0.11.0 made JSON output an explicit opt-in, and the watcher parses the raw MCP result envelope.

### Notes

- The first `index_repository` after upgrading rebuilds each existing index once (File-node qualified names now keep their file extension; ADRs and index metadata are preserved). One harmless `orphan_removed` line may appear on that first run.

## 0.2.0 - 2026-08-22

### Added

- Bridges the Codebase Memory MCP server into DSH via `@deepseek-ai/dsh-mcp-client`, exposing all `mcp__codebase_memory__*` tools natively.
- Second bundle id (`dsh-codebase-memory-watcher`) runs a chokidar watcher per project with debounced rebuilds through the global `codebase-memory-mcp` CLI.
- Watcher HTTP routes: list / status / start / stop / rebuild / restart / auto-attach / cli-info.
- Watcher state persists in `~/.dsh/dsh-codebase-memory/watcher.json` and is restored on DSH Web start unless explicitly stopped.
- Graph UI from the upstream server remains available at `http://127.0.0.1:9749`.
