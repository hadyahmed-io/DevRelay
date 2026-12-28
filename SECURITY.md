# Security Policy

## Supported Versions

| Version | Supported |
| :--- | :--- |
| `2.1.x` | Yes |
| `< 2.1.0` | No |

---

## Reporting a Vulnerability

If you discover a security vulnerability in DevRelay, please **do not open a public GitHub issue** with exploit details.

Instead, report the vulnerability privately using **GitHub Private Vulnerability Reporting** on the repository's **Security -> Advisories** tab, including:

1. A description of the vulnerability and its potential impact.
2. Affected component(s) (`apps/api`, `apps/web`, `src-tauri`, `packages/agent-client`).
3. Clear reproduction steps or a proof-of-concept test case.

---

## Security Architecture Summary

DevRelay is a local desktop application and multi-agent coordination platform that spawns local CLI coding tools (`agy`, `codex`) on a developer workstation. Its defense-in-depth controls include:

1. **Process Execution Hardening**:
   - All child processes are launched via `child_process.spawn` with `shell: false` and explicit argument arrays.
   - Model identifiers are validated against strict allowlist patterns (`/^[a-zA-Z0-9._:-]{1,100}$/`) to prevent flag injection.
   - DevRelay's own secrets (the desktop sign-in secret and agent keys) are stripped from child process environments prior to spawning CLI agents.
   - Concurrent executions are capped (`MAX_CONCURRENT_EXECUTIONS = 4`), and timeouts/cancellations terminate the full process tree (`taskkill /PID <pid> /T /F` on Windows).

2. **Workspace & Path Traversal Protection**:
   - Relative file claim paths are validated by `normalizeProjectFilePath()` (`apps/api/src/utils/paths.ts`), rejecting `..` traversal, absolute paths, drive letters, UNC paths, and control characters.
   - Local workspace directories are validated and canonicalized (`fs.realpathSync`) by `validateWorkspaceDirectory()`, blocking filesystem roots (`C:\`, `/`) and operating system directories (`C:\Windows`, `C:\Program Files`, `/etc`, `/usr`, etc.).

3. **Authentication, Session & API Key Security**:
   - User passwords are hashed with `crypto.scryptSync` and a unique 16-byte random salt, verified using `crypto.timingSafeEqual`.
   - User session tokens (`dvrs_...`) and agent API keys (`dvr_live_...`) are stored only as SHA-256 digests in SQLite.
   - The desktop window signs in with a secret from its data folder. MCP requests need an agent key or a signed-in user.
   - Requests from other websites or unknown host names are refused.

4. **Model Context Protocol (MCP) Isolation**:
   - Every MCP tool execution enforces workspace boundary isolation (`actorContext.workspaceId`) and rejects cross-workspace requests (`403 FORBIDDEN`).
   - Agent-bound MCP sessions cannot impersonate another agent ID (`agentId`, `senderAgentId`, `fromAgentId`).

5. **Secret Redaction**:
   - Structured application logs, HTTP error responses, MCP audit logs, and live execution streams automatically redact `dvr_*`, `dvrs_*`, `sk-*`, `ghp_*`, `github_pat_*`, `AIza*`, `Bearer` tokens, and PEM private keys.

6. **Desktop Least Privilege (Tauri 2)**:
   - Tauri capabilities (`src-tauri/capabilities/default.json`) grant only `core:default` permissions.
   - Native folder selection and Explorer commands validate directory existence and canonical paths before execution.
