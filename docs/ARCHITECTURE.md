# DevRelay — System Architecture

*One development workspace. Multiple agents. Zero coordination chaos.*

---

## 1. Architectural Overview

DevRelay is a full-stack orchestration, collaboration, and conflict-prevention workspace built for software development teams that run multiple AI coding agents (e.g., Claude Code, OpenAI Codex, Google Antigravity, Cursor, Custom Agents) against the same repository.

DevRelay is structured as an npm workspaces monorepo with three primary modules:

```text
devrelay/
├── apps/
│   ├── api/                 # Express + TypeScript REST & SSE Backend
│   └── web/                 # React 19 + TypeScript + Vite + Tailwind Frontend
├── packages/
│   └── agent-client/        # @devrelay/agent-client TypeScript SDK for External Agents
├── database/
│   └── migrations/          # Versioned SQLite DDL migrations
├── scripts/
│   ├── migrate.ts           # CLI migration runner
│   └── demo-agents.ts       # Deterministic 2-agent live HTTP coordination runner
└── docs/                    # Architecture, Database, Agent API, Security, OpenAPI 3.1
```

---

## 2. Layered Backend Architecture (`apps/api`)

To keep business logic completely separate from HTTP transport concerns, the backend is organized into strict layers:

1. **Routes (`src/routes/`, `src/agent-api/`)**
   - Maps HTTP endpoints and attaches authentication (`requireUserAuth`, `requireWorkspaceRole`, `requireAgentAuth`) and rate-limiting middleware.
2. **Controllers (`src/controllers/`)**
   - Extracts route parameters, validates request bodies using Zod schemas (`src/validation/schemas.ts`), delegates to services, and returns structured JSON responses.
3. **Services (`src/services/`)**
   - Encapsulates domain logic, state transition rules, atomic transaction boundaries (`db.transaction()`), activity recording (`ActivityService`), and real-time event emission (`eventBroker`).
   - Core services:
     - `AuthService`: Account registration, scrypt verification, session token lifecycle, default workspace provisioning.
     - `WorkspaceService`: Multi-workspace management, RBAC role enforcement, analytics aggregation, and explicit Demo Workspace loading/resetting.
     - `ProjectService`: Project lifecycle, search/tag filtering, and aggregate task/claim counts.
     - `AgentService`: Agent registration, SHA-256 API key provisioning/rotation/revocation, heartbeat tracking, and stale-agent timeout sweeps.
     - `TaskService`: Task CRUD, strict status transition validation, exclusive vs. shared task claim semantics, dependencies, and comments.
     - `FileClaimService`: Atomic exclusive file claims (`BEGIN IMMEDIATE`), path normalization, renewal, release, conflict reporting, and expired claim sweeps.
     - `CoordinationService`: Agent-to-agent and broadcast messaging, plus versioned structured context handoffs.
4. **Repositories (`src/repositories/`)**
   - Pure parameterized SQL data access over SQLite (`AppDatabase` wrapping Node's built-in `node:sqlite` `DatabaseSync` with WAL mode and `PRAGMA foreign_keys = ON`).

---

## 3. Atomic Concurrency & Conflict Prevention

### Exclusive File Claims
When two or more agents attempt to claim the same file path in a project simultaneously:
1. **Path Normalization (`src/utils/paths.ts`)**: All paths are normalized (backslashes converted to forward slashes, leading `./` and `/` stripped, duplicate slashes collapsed). Directory traversal (`..`), null bytes, and empty paths are rejected with `400 INVALID_FILE_PATH`.
2. **Immediate Write Lock (`BEGIN IMMEDIATE`)**: `FileClaimService.claimFile` executes inside a `BEGIN IMMEDIATE` SQLite transaction, serializing concurrent write attempts at the database engine level before any read checks occur.
3. **In-Transaction Expiry Sweep**: Expired claims (`expires_at <= now`) are marked `expired` inside the same transaction prior to checking active ownership.
4. **Database Partial Unique Index**: Migration `002_indexes_and_constraints.sql` enforces:
   ```sql
   CREATE UNIQUE INDEX idx_file_claims_active_unique
     ON file_claims(project_id, file_path)
     WHERE status = 'active';
   ```
   Even under high concurrency, SQLite guarantees that at most one row with `status = 'active'` can exist for any `(project_id, file_path)` pair.
5. **Rich Conflict Diagnostics**: When a claim is rejected (`409 FILE_ALREADY_CLAIMED`), the API returns the current owner agent ID/name, associated task ID/title, and exact `expiresAt` timestamp so the requesting agent can coordinate or switch tasks.

---

## 4. Real-Time Event Streaming (Server-Sent Events)

DevRelay uses **Server-Sent Events (SSE)** via `EventBroker` (`apps/api/src/events/event-broker.ts`) at `GET /api/workspaces/:workspaceId/events`:
- Every state mutation (agent status/heartbeat, task creation/transition, file claim grant/release/expiry/conflict, message sent, handoff submitted) is persisted to `activity_events` and broadcast to connected workspace clients.
- Supports `Last-Event-ID` (header or query parameter) to replay missed events from the `activity_events` table upon reconnection.
- Includes a 15-second keep-alive heartbeat comment (`: keep-alive`) and automatic TanStack Query cache invalidation in the React frontend (`useRealtimeEvents.ts`).
