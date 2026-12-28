# Changelog

All notable changes to **DevRelay** are documented in this file.

## [Unreleased]

## [2.1.4] - 2026-12-28

### Fixed
- Codex sometimes gave up on a task because its sandbox looked read-only. It is now told to ask for permission first.
- A task that Codex only talked about, without running a command or changing a file, is shown as failed instead of finished.

## [2.1.3] - 2026-12-28

### Changed
- A run started from the app may run commands as well as change files. The tool reviews each command first. "Change files, but run no commands" and read-only remain available for Antigravity, and read-only for Codex.
- The page of a run lists the commands and files Antigravity used, without raw JSON from Codex.

### Fixed
- A run in which the tool was refused everything it tried was shown as finished. It now fails, says why and what to choose, and the task can be tried again.
- Codex could not change any file on Windows, because it asked for an approval nobody could give.
- Agents are told where the Desktop really is, so files no longer end up in an old folder when OneDrive has moved it.

## [2.1.2] - 2026-12-28

### Changed
- Refused fields are explained in plain words, such as "Use at least 2 characters."

### Security
- Updated Zod to 4.6 for a published advisory. The same input is accepted and refused as before, and runs still start with the sandbox on by default.

## [2.1.1] - 2026-12-28

### Changed
- Choosing a folder opens the current File Explorer window, dark when Windows is dark, instead of the old folder tree.

## [2.1.0] - 2026-12-28

### Changed
- New interface for every page, in light and dark, from phone width up. Each agent is drawn as a line, and Overview shows activity, runs and handoffs along it.
- Pages were merged: Coordination into Overview, Analytics into Activity, Providers and Runner & MCP into Tools. Old addresses still lead to the right page.
- The stdio MCP server is now a small bridge to the running server, so both follow the same rules.
- The installed app contains its server in one bundle and keeps its data in its own folder. It no longer looks for a project folder.
- Tailwind was removed.

### Fixed
- One person reading a message marked it read for everyone.
- Failed runs were easy to miss. They now appear under "Needs you".
- MCP replies broke on computers where a security program rewrites addresses ending in `/mcp`.
- Creating something from a link could cancel the move to the new item.
- Type checking and the web test, which did not pass.

### Security
- Other websites and unknown host names can no longer reach the API.
- Being on the same computer is no longer enough to sign in as the desktop user or to call MCP.
- The session token is no longer kept in browser storage.

## [2.0.0] — 2026-11-05

### Added
- **Native Windows Desktop Application (Tauri 2)**:
  - Native Windows desktop shell (`src-tauri/`) with automatic local backend lifecycle management, per-process WebView2 profile isolation, native Windows folder selection dialog, Windows Explorer integration, and Windows toast notifications.
  - Production NSIS installer packaging (`npm run desktop:build`).
- **Real AI Coding Provider Adapters (`apps/api/src/providers/`)**:
  - **Google Antigravity CLI (`google-antigravity-cli`)** adapter with binary discovery, version & model verification (`agy models`), and headless `stream-json` execution.
  - **OpenAI Codex CLI (`openai-codex-cli`)** adapter with binary discovery, doctor & login status checks, corrupted `config.toml` resilience (`--ignore-user-config`), and headless JSONL execution (`codex exec --json`).
- **Local Agent Runner (`apps/api/src/runner/local-runner.ts`)**:
  - Automatic pre-execution task context assembly (task requirements, active file claims, protected files warning, recent agent messages, and incoming handoff packages).
  - Automatic exclusive file claiming for task target files prior to spawning CLI agents.
  - Live `stdout`, `stderr`, structured JSON, system lifecycle, and coordination event streaming over Server-Sent Events (SSE).
  - Before/after workspace directory snapshotting to verify modified, created, and deleted files.
  - Process-tree cancellation (`taskkill /PID <pid> /T /F`) and configurable execution timeouts.
- **13-Tool Model Context Protocol (MCP) Server (`apps/api/src/mcp/mcp-server.ts`)**:
  - JSON-RPC 2.0 MCP server (`protocolVersion: 2025-03-26`) supporting both Streamable HTTP (`POST /api/mcp`) and Stdio (`npm run mcp:stdio`) transports.
  - 13 coordination tools with real-time audit logging (`mcp_audit_logs`) and 1-click CLI registration for Antigravity and Codex.
- **Complete Desktop UI/UX Redesign (`apps/web/`)**:
  - Developer-grade dark-first interface with light theme support across Overview, Projects, Task Board, Agents, Executions, Coordination Hub, Providers, Runner & MCP, and Settings.
  - Root and route-level React Error Boundaries (`ErrorBoundary.tsx`) with diagnostic copy and recovery actions.
  - Offline backend connection resilience with automatic reconnection polling and status banner.

### Security
- Added `validateWorkspaceDirectory()` with symlink canonicalization (`fs.realpathSync`) and protection against targeting root drives or OS system directories.
- Enforced strict workspace isolation and agent identity binding in `DevRelayMcpServer.executeTool()`.
- Restricted local desktop bootstrap (`/api/auth/desktop-bootstrap`) and unauthenticated local MCP HTTP requests to loopback addresses (`127.0.0.1` / `::1`).
- Stripped internal server secrets (`SESSION_SECRET`) from spawned CLI child process environments.
- Expanded secret redaction across logs, error responses, MCP audit logs, and execution output streams.

---

## [1.0.0] — 2026-11-01

### Added
- Initial full-stack multi-agent coordination platform with Express REST API, SQLite WAL persistence, Server-Sent Events (SSE), React 19 web interface, and `@devrelay/agent-client` TypeScript SDK.
- Atomic exclusive file claims (`BEGIN IMMEDIATE` transactions and `idx_file_claims_active_unique` partial unique index).
- Task state machine, task dependencies, agent heartbeats, direct/broadcast messaging, and versioned context handoffs.
