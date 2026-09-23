# Changelog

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
