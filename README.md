# DSH Codebase Memory（代码库记忆）

[English](README.en.md) | 简体中文

本地 DSH bundle，通过官方 `@deepseek-ai/dsh-mcp-client` 桥接 [Codebase Memory MCP](https://github.com/DeusData/codebase-memory-mcp)，并内置一个文件系统 watcher，让知识图谱随代码变更保持最新。

## 运行时

- `codebase-memory-mcp@0.12.1`
- Windows AMD64 发布件（`codebase-memory-mcp-windows-amd64.zip`）SHA-256：`4e4e0f16b45233af5c757a1fcbe3c3b16e9056375b1fbe2ce020b6de75dedcc0`
- MCP 命名空间：`mcp__codebase_memory__*`
- 常驻 daemon：插件加载时会执行一次 `<运行时> daemon start`（detached，已在运行则直接加入；`startDaemon: false` 可关闭）。0.12.x 的状态都在这个 daemon 里
- 图谱 UI：http://127.0.0.1:9749（自运行时 v0.12.0 起为 CBM Lens Beta，由 `--ui=true` 启动）

## Bundle 注册

本包在 `cordis.patch.yml` 中注册两个 Cordis bundle：

| Bundle id | 用途 |
|---|---|
| `mcp-codebase-memory` | 把上游 MCP 服务器桥接进 DSH，原生暴露全部 `mcp__codebase_memory__*` 工具（search_graph、detect_changes、get_architecture、index_repository 等）。 |
| `dsh-codebase-memory-watcher` | 同一包内的第二个 bundle：为每个项目启动 chokidar watcher，防抖文件变更后通过 `codebase-memory-mcp` CLI 重新执行 `index_repository`。 |

watcher 不持有 MCP 客户端连接——每次重建都通过 `codebase-memory-mcp cli --json index_repository --args-file <path>` 子进程完成（`--json` 自运行时 v0.11.0 起必需；工具参数自 v0.12.0 起改由 `--args-file` 传入，内联 JSON 位置参数已被上游标记为弃用）。上游索引器在小项目上足够快（`dsh-github` 30 秒内），可以接受。

## Watcher 路由（webServer 可用时自动注册）

| 方法 + 路径 | 请求体 / 查询参数 | 效果 |
|---|---|---|
| `GET /api/dsh-codebase-memory/watcher/list` | – | 列出全部持久化 watcher，含 `status`、`lastRun`、`lastDurationMs`、`lastError` 等 |
| `GET /api/dsh-codebase-memory/watcher/status?id=<id>` | – | 返回单个 watcher 的相同载荷 |
| `POST /api/dsh-codebase-memory/watcher/start` | `{ repoPath, debounceMs?, mode?, ignored?, watchedExtensions? }` | 启动 watcher（持久化状态，返回新 `id`） |
| `POST /api/dsh-codebase-memory/watcher/stop` | `{ id }` 或 `?id=` | 停止并标记 stopped（保留状态） |
| `POST /api/dsh-codebase-memory/watcher/rebuild` | `{ id }` | 忽略待处理变更，立即触发一次重建 |
| `POST /api/dsh-codebase-memory/watcher/restart` | – | 按持久化状态重启所有非 stopped watcher |
| `POST /api/dsh-codebase-memory/watcher/auto-attach` | – | 调 MCP 服务器的 `list_projects`，为尚未覆盖的每个项目启动 watcher |
| `GET /api/dsh-codebase-memory/watcher/cli-info` | – | 报告解析到的 `codebase-memory-mcp.exe` 路径 |

### 默认值（可在 `cordis.patch.yml` 配置）

- `debounceMs`：`5000`（5 秒静默期后重建）
- `mode`：`moderate`（类型感知 LSP 调用/使用解析；`fast` 跳过相似度，`full` 启用相似度并索引全部文件）
- `autoAttach`：`true`（启动时为 MCP 服务器已知的每个项目自动开 watcher）
- `usePolling`：`false`（默认原生文件通知；仅当文件系统丢事件时再开轮询，因为它会增加 CPU 与磁盘开销）
- `ignored`：`**/node_modules/**`、`**/.git/**`、`**/dist/**`、`**/build/**`、`**/.next/**`、`**/.turbo/**`、`**/.codebase-memory/**`、`**/.pnpm-store/**`、`**/target/**`、`**/__pycache__/**`、`**/.venv/**`
- `watchedExtensions`：`.ts`、`.tsx`、`.js`、`.jsx`、`.mjs`、`.cjs`、`.py`、`.go`、`.rs`、`.java`、`.cs`、`.rb`、`.php`、`.vue`、`.svelte`

### 状态持久化

watcher 记录保存在 `~/.dsh/dsh-codebase-memory/watcher.json`，在支持的平台上以仅所有者可读的权限写入。插件卸载时只关闭运行中的句柄、不改持久化意图；下次 DSH Web 启动会重建所有未被用户显式停止的 watcher。

## 截图

![dsh-codebase-memory 截图](docs/screenshots/codebase-memory-cli.png)


## 安装

从 GitHub 安装（自动写入依赖并加入 `dsh.profile.bundles` 层）：

```bash
dsh plugin --profile web add github:MR-Robot271/dsh-codebase-memory
```

固定版本安装（可复现）：

```bash
dsh plugin --profile web add github:MR-Robot271/dsh-codebase-memory#0.4.4
```

本地开发可改用 checkout 链接安装：

```bash
dsh plugin --profile web add link:/path/to/dsh-codebase-memory
```

安装后重启 DSH Web 宿主。注意：0.12.x 把索引格式从 1 升到 2（新增文档层与基础设施图，部分 qualified name 变更），安装后首次 `index_repository` 会对已有索引做一次全量重建（预期行为——ADR 与索引元数据保留）；该次重建会丢弃跨仓库 `CROSS_*` 边，需要的话重跑 `index_repository(mode="cross-repo-intelligence")`。

## 卸载

```bash
dsh plugin --profile web remove dsh-codebase-memory
```

已持久化的 watcher 状态保存在 `~/.dsh/dsh-codebase-memory/watcher.json`——卸载不会动它，需要重置时手动删除该文件。MCP 桥接部分通过 `npx -y` 按需拉取运行时；watcher 则解析全局安装的同版本运行时（Linux 下为 npm 全局前缀，Windows 下为 npm 的 `APPDATA`/`LOCALAPPDATA` 路径）——若装过全局版，可用 `npm uninstall -g codebase-memory-mcp` 卸载。
