# DevRelay

**One development workspace. Multiple agents. Zero coordination chaos.**

DevRelay is a native Windows desktop application and full-stack multi-agent orchestration platform (built with **Tauri 2**, **React 19**, **Node.js / Express**, **TypeScript**, and **SQLite**) designed for software engineering teams that run multiple AI coding agents against the same codebase.

DevRelay is **not** another AI coding agent and does not replace CLI coding tools such as **Google Antigravity CLI** (`agy`) or **OpenAI Codex CLI** (`codex`). Instead, DevRelay serves as the shared desktop control center, local process runner, atomic file-locking authority, and **Model Context Protocol (MCP)** coordination server that allows multiple coding agents and human developers to collaborate safely without overwriting each other's work.

---

## Table of Contents

1. [Why DevRelay Exists](#1-why-devrelay-exists)
2. [How Multi-Agent Orchestration Works](#2-how-multi-agent-orchestration-works)
3. [Supported AI Coding Providers](#3-supported-ai-coding-providers)
4. [Model Context Protocol (MCP) Integration](#4-model-context-protocol-mcp-integration)
5. [Architecture Overview](#5-architecture-overview)
6. [Main Features](#6-main-features)
7. [Prerequisites & Installation](#7-prerequisites--installation)
8. [Development Setup](#8-development-setup)
9. [Windows Desktop Build Instructions](#9-windows-desktop-build-instructions)
10. [Configuration](#10-configuration)
11. [Security Considerations](#11-security-considerations)
12. [Troubleshooting](#12-troubleshooting)
13. [Known Limitations](#13-known-limitations)

---

## 1. Why DevRelay Exists

When multiple AI coding agents work concurrently on a single repository, teams routinely encounter coordination failures:

- **Conflicting File Edits**: Two agents simultaneously modify the same source file and overwrite each other's changes.
- **Duplicate Work**: Agents lack visibility into which tasks are already claimed or in progress.
- **Lost Implementation Context**: Decisions, architectural assumptions, and remaining work are lost when one agent hands off a task to another agent or developer.
- **Opaque Execution State**: Developers have to juggle multiple separate terminal windows without a unified view of live process streams, active file locks, blockers, and modified files.

DevRelay solves these problems by combining **atomic SQLite file-claim leases**, **structured task context injection**, **real headless CLI execution**, **versioned context handoffs**, and a **13-tool MCP server** in a single desktop workspace.

---

## 2. How Multi-Agent Orchestration Works

1. **Workspace & Project Registration**: Developers register a project pointing to a local repository directory on disk.
2. **Task Definition & Target Files**: Tasks specify descriptions, acceptance criteria, implementation instructions, task dependencies, and target relative file paths (`relevantFiles`).
3. **Pre-Execution Lock Acquisition**: When a developer launches an agent execution on a task, DevRelay's `LocalAgentRunner` automatically requests exclusive file claims (`BEGIN IMMEDIATE` SQLite transaction) on the task's target files.
   - Files granted to the agent are listed in the prompt under `Exclusive File Claims Granted to You`.
   - Files currently locked by other active agents are injected under `PROTECTED FILES CLAIMED BY OTHER AGENTS (DO NOT MODIFY)` so the agent avoids conflicting edits.
4. **Context-Enriched Prompt Assembly**: DevRelay builds an execution prompt combining project metadata, task requirements, active file claims, recent coordination messages, and the latest incoming handoff package.
5. **Real CLI Process Spawning & Live Streaming**: DevRelay spawns the selected provider CLI (`agy` or `codex`) with `shell: false`, streams structured JSON/JSONL and raw `stdout`/`stderr` over Server-Sent Events (SSE) to the **Executions** monitor, and redacts sensitive tokens in real time.
6. **Post-Execution Diffing & Lock Release**: When the CLI process exits, DevRelay snapshots the workspace directory to compute verified file modifications (`created`, `modified`, `deleted`), records a task completion comment, and automatically releases task-scoped file claims on successful completion.

---

## 3. Supported AI Coding Providers

DevRelay includes built-in provider adapters (`apps/api/src/providers/provider-registry.ts`) that perform real binary discovery, version checks, authentication verification, and headless execution:

| Provider | Provider ID | Binary | Headless Execution Command | Authentication Check | MCP CLI Registration |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Google Antigravity CLI** | `google-antigravity-cli` | `agy` / `agy.exe` | `agy -p "<prompt>" --output-format stream-json --mode <accept-edits\|plan\|auto> --add-dir "<workspace>"` | `agy models` | `agy mcp add --type http devrelay http://127.0.0.1:3001/api/mcp` |
| **OpenAI Codex CLI** | `openai-codex-cli` | `codex` / `codex.exe` | `codex exec --json --skip-git-repo-check --cd "<workspace>" --sandbox <workspace-write\|read-only> "<prompt>"` | `codex doctor --json`, `codex login status`, `~/.codex/auth.json`, or `OPENAI_API_KEY` | `codex mcp add devrelay --url http://127.0.0.1:3001/api/mcp` |

---

## 4. Model Context Protocol (MCP) Integration

DevRelay embeds a JSON-RPC 2.0 **MCP Server** (`apps/api/src/mcp/mcp-server.ts`, protocol version `2025-03-26`) accessible via two transports:

- **Streamable HTTP Transport**: `http://127.0.0.1:3001/api/mcp`
- **Stdio Transport**: `npm run mcp:stdio` (`scripts/mcp-stdio-server.ts`)

### Available MCP Tools (13 Tools)

| Tool Name | Purpose |
| :--- | :--- |
| `get_task_context` | Retrieve full task details, acceptance criteria, instructions, dependencies, comments, active file claims, and handoffs. |
| `get_project_context` | Retrieve project metadata, workspace path, tasks, agents, and active file claims. |
| `get_assigned_tasks` | List tasks assigned to an agent or filtered by project/status. |
| `update_task_status` | Transition task status (`Backlog`, `Ready`, `Claimed`, `In Progress`, `Blocked`, `In Review`, `Completed`, `Cancelled`). |
| `claim_file` | Atomically acquire an exclusive lease on a relative project file path before editing. |
| `renew_file_claim` | Extend the lease duration of an active file claim. |
| `release_file_claim` | Release an active file claim after completing edits. |
| `get_active_file_claims` | List all active exclusive file claims in a workspace or project. |
| `send_agent_message` | Send a direct, broadcast, or task-scoped coordination message. |
| `get_agent_messages` | Retrieve recent coordination messages for a workspace, project, task, or agent. |
| `create_handoff` | Submit a structured, versioned context handoff package to another agent or developer. |
| `submit_task_completion` | Mark a task `Completed`, post a summary comment, and release active task file claims. |
| `report_blocker` | Mark a task `Blocked` and broadcast a blocker alert to the workspace. |

Every MCP tool call is validated, scoped to the caller's authorized workspace, redacted for sensitive values, and recorded in `mcp_audit_logs`.

---

## 5. Architecture Overview

```text
devrelay/
├── src-tauri/                        # Tauri 2 Native Windows Desktop Shell (Rust)
│   ├── src/main.rs                   # Local backend lifecycle, folder dialog, Explorer, toast notifications
│   ├── capabilities/default.json     # Least-privilege Tauri 2 security capabilities
│   ├── icons/                        # Application icons (ICO & PNG)
│   ├── Cargo.toml                    # Rust crate manifest
│   └── tauri.conf.json               # Tauri 2 window & NSIS installer configuration
├── apps/
│   ├── api/                          # Express + TypeScript Backend, Runner & MCP Server
│   │   ├── src/
│   │   │   ├── providers/            # Google Antigravity CLI & OpenAI Codex CLI adapters
│   │   │   ├── runner/               # LocalAgentRunner (spawn, stream, cancel, workspace diff)
│   │   │   ├── mcp/                  # 13-tool DevRelay MCP Server (JSON-RPC 2.0)
│   │   │   ├── controllers/          # Auth, Workspace, and Orchestration HTTP controllers
│   │   │   ├── services/             # Domain services (Task, FileClaim, Agent, Project, Coordination)
│   │   │   ├── repositories/         # Parameterized SQLite repositories
│   │   │   ├── events/               # Real-time SSE EventBroker
│   │   │   ├── utils/                # Cryptography, path normalization, workspace validation, redaction
│   │   │   └── db/                   # SQLite WAL connection & versioned migration runner
│   │   └── tests/                    # Unit, Concurrency, API Integration, and Runner/MCP test suites
│   └── web/                          # React 19 + TypeScript + Vite + Tailwind CSS Frontend
│       ├── src/
│       │   ├── components/           # QuickRunModal, ErrorBoundary, Badges, ToastContainer
│       │   ├── pages/                # Overview, Projects, Task Board, Agents, Executions,
│       │   │                         # Coordination Hub, Providers, Runner & MCP, Settings, etc.
│       │   ├── layouts/              # WorkspaceLayout with offline resilience & status banner
│       │   ├── hooks/                # Real-time SSE event subscription hook
│       │   ├── services/             # Typed REST & Tauri IPC client
│       │   └── stores/               # Zustand client state store
│       └── tests/                    # React Testing Library + end-to-end UI integration tests
├── packages/
│   └── agent-client/                 # @devrelay/agent-client TypeScript SDK for external agents
├── database/
│   └── migrations/                   # Versioned SQLite migrations (001, 002, 003)
├── scripts/
│   ├── mcp-stdio-server.ts           # Standalone Stdio MCP Server entry point
│   ├── migrate.ts                    # Database migration CLI
│   ├── demo-agents.ts                # Two-agent HTTP coordination demonstration script
│   └── generate-desktop-icons.ts     # Icon asset generator
└── docs/                             # Detailed Architecture, Database, Agent API, Security & OpenAPI specs
```

---

## 6. Main Features

- **Native Windows Desktop Shell (Tauri 2)**: Automatic local backend process management, native Windows folder picker dialog, Windows Explorer integration, and Windows toast notifications.
- **Provider Detection & Verification**: Live CLI detection, model discovery, authentication status checks, remediation guidance, and 1-click diagnostic test execution.
- **Live Execution Monitor**: Split-pane execution inspector separating real process output (`stdout`, `stderr`, structured JSON events) from DevRelay lifecycle/coordination events, with process-tree cancellation (`taskkill /PID <pid> /T /F`) and modified file verification.
- **Atomic Exclusive File Claims**: Database-enforced unique active file locks (`idx_file_claims_active_unique`) with configurable lease TTLs, automatic expiration sweeps, renewal, and conflict diagnostics.
- **Kanban Task Board & Dependency Tracking**: Full task lifecycle (`Backlog`, `Ready`, `Claimed`, `In Progress`, `Blocked`, `In Review`, `Completed`, `Cancelled`) with acceptance criteria, target files, and comments.
- **Coordination Hub**: Unified view of active file locks, agent-to-agent / broadcast messages, and versioned context handoffs.
- **Offline & Error Resilience**: Root and route-level React Error Boundaries and automatic backend reconnection polling so the desktop UI shell remains responsive even if the local API restarts.

---

## 7. Prerequisites & Installation

### System Requirements
- **Node.js**: `>= 22.5.0` (uses Node's built-in `node:sqlite` module)
- **npm**: `>= 10.0.0`
- **Rust & Cargo** *(required only for building the native Tauri Windows desktop executable)*: Rust stable toolchain (`1.77+`) with MSVC build tools and Microsoft Edge WebView2 Runtime (pre-installed on Windows 10/11).
- **Optional AI Coding CLIs** *(for live agent execution)*:
  - Google Antigravity CLI (`agy`)
  - OpenAI Codex CLI (`codex`)

### Install Dependencies & Run Database Migrations
```bash
npm install
npm run db:migrate
```

---

## 8. Development Setup

### Start Full-Stack Web + Local Runner in Development Mode
```bash
npm run dev
```
- **Backend API, Local Runner & HTTP MCP Server**: `http://127.0.0.1:3001`
- **Frontend Vite Dev Server**: `http://localhost:5173`

### Start Native Tauri Desktop Window in Development Mode
```bash
npm run desktop:dev
```

### Run Verification & Test Suites
```bash
# Run all 6 automated test suites (Unit, Concurrency, Integration, Runner/MCP, SDK, Frontend UI)
npm test

# Run TypeScript typechecking across all workspaces
npm run typecheck

# Run Rust checks and unit tests for the Tauri desktop crate
cargo test --manifest-path src-tauri/Cargo.toml
```

---

## 9. Windows Desktop Build Instructions

To compile the TypeScript workspaces (`@devrelay/agent-client`, `@devrelay/api`, `@devrelay/web`) and package the native Windows desktop application and NSIS installer:

```bash
npm run desktop:build
```

Build outputs are generated in `src-tauri/target/release/`:
- **Standalone Windows Executable**: `src-tauri/target/release/devrelay-desktop.exe`
- **Windows NSIS Installer**: `src-tauri/target/release/bundle/nsis/DevRelay_2.0.0_x64-setup.exe`

When `devrelay-desktop.exe` starts, it checks if `http://127.0.0.1:3001` is reachable and automatically spawns the compiled local backend (`apps/api/dist/server.js`) using runtime path discovery (`DEVRELAY_BACKEND_ENTRY`, `DEVRELAY_ROOT`, or ancestor traversal from the working/executable directory).

---

## 10. Configuration

Copy `.env.example` to `.env` in the repository root to customize runtime settings:

```bash
cp .env.example .env
```

| Variable | Default | Description |
| :--- | :--- | :--- |
| `NODE_ENV` | `development` | Runtime environment (`development`, `production`, `test`). |
| `PORT` | `3001` | Local HTTP port for the DevRelay API, SSE stream, and HTTP MCP server. |
| `HOST` | `127.0.0.1` | Bind address (defaults to loopback `127.0.0.1` for local desktop security). |
| `CORS_ORIGIN` | `http://localhost:5173` | Additional allowed origin for browser development. |
| `DATABASE_PATH` | `./database/devrelay.db` | Path to the local SQLite database file. |
| `SESSION_SECRET` | *(placeholder)* | Secret string for session configuration. |
| `SESSION_TTL_HOURS` | `168` | User session lifetime in hours (default 7 days). |
| `DEFAULT_HEARTBEAT_TIMEOUT_SECONDS` | `60` | Seconds before an unresponsive agent is marked `Offline`. |
| `DEFAULT_FILE_CLAIM_LEASE_SECONDS` | `1800` | Default exclusive file claim lease duration in seconds (30 minutes). |
| `STALE_AGENT_CHECK_INTERVAL_MS` | `10000` | Background sweep interval for stale agents and expired file claims. |
| `AGY_CLI_PATH` | *(auto-detected)* | Optional explicit path to the Google Antigravity CLI executable (`agy`). |
| `CODEX_CLI_PATH` | *(auto-detected)* | Optional explicit path to the OpenAI Codex CLI executable (`codex`). |

---

## 11. Security Considerations

- **Safe Process Execution (`shell: false`)**: All CLI provider invocations (`agy`, `codex`, `where.exe`, `taskkill.exe`) are spawned via `child_process.spawn` with `shell: false` and explicit argument arrays, preventing shell command injection.
- **Sanitized Child Environment**: Internal server secrets (such as `SESSION_SECRET`) are stripped from the environment before spawning external CLI processes.
- **Workspace & File Path Validation**:
  - Relative file claims are normalized and validated via `normalizeProjectFilePath()` to block path traversal (`..`), absolute paths, drive prefixes, UNC paths, and control characters.
  - Project working directories are canonicalized via `fs.realpathSync()` in `validateWorkspaceDirectory()` and blocked from targeting filesystem roots (`C:\`, `/`) or operating system directories (`C:\Windows`, `C:\Program Files`, `/etc`, `/usr`, etc.).
- **Authentication & RBAC**:
  - User passwords are hashed with `crypto.scryptSync` and a 16-byte random salt, verified with `crypto.timingSafeEqual`.
  - Session tokens (`dvrs_...`) and agent API keys (`dvr_live_...`) are stored exclusively as SHA-256 digests in SQLite.
  - Every workspace endpoint enforces role-based access control (`Owner`, `Admin`, `Member`, `Viewer`).
  - Local desktop bootstrap (`/api/auth/desktop-bootstrap`) and unauthenticated local MCP bridge calls are restricted strictly to loopback addresses (`127.0.0.1` / `::1`).
- **MCP Isolation**: MCP tool execution enforces strict workspace isolation (`actorContext.workspaceId`) and prevents agent identity spoofing in agent-bound sessions.
- **Automatic Secret Redaction**: Structured logs, error responses, MCP audit logs, and live execution streams automatically redact `dvr_*`, `dvrs_*`, `sk-*`, `ghp_*`, `github_pat_*`, `AIza*`, `Bearer` tokens, and private keys.

See [SECURITY.md](./SECURITY.md) and [docs/SECURITY.md](./docs/SECURITY.md) for full details.

---

## 12. Troubleshooting

- **Provider shows "Not Installed"**:
  - Ensure `agy` or `codex` is on your system `PATH`, or set `AGY_CLI_PATH` / `CODEX_CLI_PATH` in `.env`, then click **Verify All Providers** in the **Providers** tab.
- **OpenAI Codex CLI `config.toml` null-byte warning**:
  - If `~/.codex/config.toml` contains corrupted null bytes on Windows, DevRelay automatically detects this and passes `--ignore-user-config` during headless `codex exec` runs so execution is not blocked.
- **Backend Connection Banner ("Cannot connect to local DevRelay backend")**:
  - Verify that the backend server is running on port `3001` (`npm run dev:api` or `npm start`) and click **Retry Connection** in the top banner.
- **Port 3001 Already in Use**:
  - Stop any existing Node process listening on `127.0.0.1:3001` or configure a custom `PORT` and `VITE_API_BASE_URL` in `.env`.

---

## 13. Known Limitations

- **Local Single-Node Architecture**: DevRelay uses local SQLite in WAL mode and a local process runner designed for a single developer workstation. Distributed multi-host runner clusters are out of scope for v2.0.
- **Supported Native CLI Providers**: Built-in headless execution adapters currently target **Google Antigravity CLI** (`agy`) and **OpenAI Codex CLI** (`codex`). Other external agents can still connect and coordinate via the REST Agent API (`/api/agent/*`), the `@devrelay/agent-client` TypeScript SDK, or the 13-tool DevRelay MCP Server.
- **Advisory File Claims for Uncooperative Processes**: While DevRelay enforces atomic exclusive file locks in its database/MCP layer and injects protected-file rules into every agent prompt, OS-level mandatory kernel file locking is not applied to workspace files so standard Git and IDE operations remain unobstructed.
