# DevRelay — Security & Access Control

---

## 1. User Authentication & Session Security
- **Password Hashing**: Passwords are hashed using Node's native `crypto.scryptSync` (`N=16384, r=8, p=1`) with a unique 16-byte cryptographic random salt per user and verified via constant-time `crypto.timingSafeEqual`.
- **Session Tokens**: High-entropy 32-byte random session tokens (`dvr_sess_...`) are hashed with SHA-256 before persistence in the `sessions` table.
- **Transport**: Delivered via `HttpOnly`, `SameSite=Lax` cookies (`devrelay_session`). The web app never keeps the token where scripts can read it.
- **Local requests only**: requests must use a local host name (or one in `ALLOWED_HOSTS`) and come from DevRelay's own page, so other websites cannot use the API through your browser.
- **Desktop sign-in**: the window proves itself with a secret kept in its data folder. Being on the same computer is not enough.

---

## 2. Role-Based Authorization (RBAC)
Every workspace route enforces membership and role permissions via `requireWorkspaceRole`:
- **`Owner`**: Full control over workspace settings, archiving, member roles, API keys, projects, tasks, agents, file claims, and demo resets.
- **`Admin`**: Can manage projects, agents, API keys, members, tasks, file claims, messages, and handoffs.
- **`Member`**: Can create/update projects, tasks, file claims, messages, and handoffs.
- **`Viewer`**: Read-only access to workspace dashboards, tasks, agents, file claims, messages, handoffs, and activity streams.

---

## 3. Agent Authentication & Key Management
- **Scoped API Keys**: Agent API keys (`dvr_live_...`) are bound to a specific `(workspace_id, agent_id)` pair.
- **One-Time Plaintext Display**: Only the SHA-256 digest (`key_hash`) is stored in SQLite. Plaintext keys are never stored or returned after creation.
- **Instant Revocation & Rotation**: Admins and Owners can revoke or rotate keys at any time via `/api/workspaces/:workspaceId/api-keys/:keyId/revoke` or `/agents/:agentId/rotate-key`.
- **Log Redaction (`apps/api/src/utils/logger.ts`)**: Structured logger recursively redacts sensitive keys (`password`, `token`, `apiKey`, `authorization`, `cookie`) and masks any `dvr_live_*` or `dvr_sess_*` tokens.

---

## 4. Path Normalization, Workspace Validation & Process Isolation
- `normalizeProjectFilePath` (`apps/api/src/utils/paths.ts`) validates all relative file claim paths:
  - Rejects null bytes, control characters, drive prefixes (`C:`), UNC paths, and `..` traversal segments.
  - Normalizes backslashes to forward slashes and strips leading `./` or `/` so `./src//api/users.ts` and `src/api/users.ts` resolve to the exact same canonical path `src/api/users.ts`.
- `validateWorkspaceDirectory` (`apps/api/src/utils/paths.ts`) canonicalizes project workspace directories via `fs.realpathSync` and blocks filesystem roots (`C:\`, `/`) and OS system directories (`C:\Windows`, `C:\Program Files`, `/etc`, `/usr`, etc.).
- `LocalAgentRunner` (`apps/api/src/runner/local-runner.ts`) spawns CLI providers (`agy`, `codex`) with `shell: false`, strips DevRelay's own secrets from child environments, enforces a maximum concurrent execution limit (`4`), and redacts sensitive tokens from all stdout/stderr/structured streams.
- `DevRelayMcpServer` (`apps/api/src/mcp/mcp-server.ts`) enforces strict workspace isolation (`actorContext.workspaceId`) and prevents agent identity spoofing across all 13 MCP tools.
