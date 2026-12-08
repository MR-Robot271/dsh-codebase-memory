# DSH Codebase Memory

[简体中文](README.md) | English

Local DSH bundle that connects [Codebase Memory MCP](https://github.com/DeusData/codebase-memory-mcp) through the official `@deepseek-ai/dsh-mcp-client` bridge, and ships a file-system watcher that keeps the knowledge graph fresh.

## Runtime

- `codebase-memory-mcp@0.12.1`
- Windows AMD64 release (`codebase-memory-mcp-windows-amd64.zip`) SHA-256: `4e4e0f16b45233af5c757a1fcbe3c3b16e9056375b1fbe2ce020b6de75dedcc0`
- MCP namespace: `mcp__codebase_memory__*`
- Long-lived daemon: the plugin runs `<runtime> daemon start` once at load (detached; joins a daemon that is already up, disable with `startDaemon: false`). Runtime 0.12.x keeps its state there
- Graph UI: http://127.0.0.1:9749 (CBM Lens Beta since runtime v0.12.0, started with `--ui=true`)

## Bundles

The package registers two Cordis bundles in `cordis.patch.yml`:

| Bundle id | Purpose |
|---|---|
| `mcp-codebase-memory` | Bridges the upstream MCP server into DSH so all `mcp__codebase_memory__*` tools (search_graph, detect_changes, get_architecture, index_repository, …) are exposed natively. |
| `dsh-codebase-memory-watcher` | Same package, second bundle id; spins up a chokidar watcher per project, debounces file edits, and re-runs `index_repository` via the `codebase-memory-mcp` CLI. |

The watcher never owns the MCP client connection — it shells out to `codebase-memory-mcp cli --json index_repository --args-file <path>` for each rebuild (`--json` is required since runtime v0.11.0; since v0.12.0 the tool arguments travel in an `--args-file` because the inline JSON positional argument is deprecated upstream), which is acceptable because the upstream indexer is fast enough on small projects (< 30 s for `dsh-github`).

## Watcher routes (auto-registered when `webServer` is available)

| Method + path | Body / query | Effect |
|---|---|---|
| `GET /api/dsh-codebase-memory/watcher/list` | – | List every persisted watcher with `status`, `lastRun`, `lastDurationMs`, `lastError`, … |
| `GET /api/dsh-codebase-memory/watcher/status?id=<id>` | – | Same payload for a single watcher. |
| `POST /api/dsh-codebase-memory/watcher/start` | `{ repoPath, debounceMs?, mode?, ignored?, watchedExtensions? }` | Start a watcher (persists state, returns the new `id`). |
| `POST /api/dsh-codebase-memory/watcher/stop` | `{ id }` or `?id=` | Stop + mark stopped (state kept). |
| `POST /api/dsh-codebase-memory/watcher/rebuild` | `{ id }` | Trigger an immediate rebuild regardless of pending edits. |
| `POST /api/dsh-codebase-memory/watcher/restart` | – | Restart every non-stopped watcher from persisted state. |
| `POST /api/dsh-codebase-memory/watcher/auto-attach` | – | Call `list_projects` on the MCP server and start a watcher for each project not already covered. |
| `GET /api/dsh-codebase-memory/watcher/cli-info` | – | Report the resolved `codebase-memory-mcp.exe` path. |

### Defaults (configurable in `cordis.patch.yml`)

- `debounceMs`: `5000` (5 s quiet period before rebuild)
- `mode`: `moderate` (type-aware LSP call/usage resolution; `fast` skips similarity, `full` enables similarity + every file)
- `autoAttach`: `true` (start a watcher for every project the MCP server already knows at boot)
- `usePolling`: `false` (native file notifications by default; enable polling only for filesystems that miss events because it increases CPU and disk activity)
- `ignored`: `**/node_modules/**`, `**/.git/**`, `**/dist/**`, `**/build/**`, `**/.next/**`, `**/.turbo/**`, `**/.codebase-memory/**`, `**/.pnpm-store/**`, `**/target/**`, `**/__pycache__/**`, `**/.venv/**`
- `watchedExtensions`: `.ts`, `.tsx`, `.js`, `.jsx`, `.mjs`, `.cjs`, `.py`, `.go`, `.rs`, `.java`, `.cs`, `.rb`, `.php`, `.vue`, `.svelte`

### State persistence

Watcher records live in `~/.dsh/dsh-codebase-memory/watcher.json` and are written with owner-only permissions where the platform supports them. Plugin disposal closes live handles without changing the persisted intent; the next DSH Web start re-creates every watcher that the user did not explicitly stop.

## Screenshots

![dsh-codebase-memory screenshot](docs/screenshots/codebase-memory-cli.png)


## Install

Install from GitHub (adds the dependency and joins the `dsh.profile.bundles` layer automatically):

```bash
dsh plugin --profile web add github:MR-Robot271/dsh-codebase-memory
```

Pin a release for reproducible installs:

```bash
dsh plugin --profile web add github:MR-Robot271/dsh-codebase-memory#0.4.4
```

For local development, install from a checkout instead:

```bash
dsh plugin --profile web add link:/path/to/dsh-codebase-memory
```

Restart the DSH Web host after installation. Note: 0.12.x moves the index format from 1 to 2 (documentation layer and infrastructure graph, some qualified names changed), so the first `index_repository` run after installing a 0.12.1-based build rebuilds each existing index once (expected — ADRs and index metadata are preserved). That rebuild drops cross-repo `CROSS_*` edges; re-run `index_repository(mode="cross-repo-intelligence")` for linked projects.

## Remove

```bash
dsh plugin --profile web remove dsh-codebase-memory
```

Persisted watcher state stays in `~/.dsh/dsh-codebase-memory/watcher.json` — removal does not touch it; delete the file to reset. The MCP bridge pulls the runtime on demand via `npx -y`, while the watcher resolves a global installation of the same runtime (npm's global prefix on Linux, npm's `APPDATA`/`LOCALAPPDATA` paths on Windows) — remove it with `npm uninstall -g codebase-memory-mcp` if you installed one.
