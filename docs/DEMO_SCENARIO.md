# DevRelay — Two-Agent Live Coordination Demo Scenario

DevRelay enforces a strict separation between **real workspace state** and **explicitly labeled demo scenarios**:
- On initial startup, the database starts completely clean with **zero fabricated agent activity**.
- You can trigger a live, deterministic two-agent coordination walkthrough in two ways:
  1. **CLI Live HTTP Runner**: `npm run demo:agents` (`scripts/demo-agents.ts`)
  2. **UI Demo Workspace Button**: Click **Load Demo Workspace** in the top navigation bar or empty workspace banner (all demo records are badged with `DEMO` and can be wiped cleanly via **Reset Demo**).

---

## 12-Step Live Coordination Sequence (`npm run demo:agents`)

When you run `npm run demo:agents`, `scripts/demo-agents.ts` connects over real HTTP using two independent instances of `DevRelayAgentClient` (**Agent Alpha** and **Agent Beta**):

1. **Developer Account & Workspace Provisioning**: Registers/authenticates the demo lead developer (`demo.lead@devrelay.local`) and creates a workspace (`Live Two-Agent Demo Workspace`) and project (`Portfolio Website`).
2. **Task Creation**: Creates two tasks in `Ready` state:
   - Task 1: *Implement user profile & role management endpoints*
   - Task 2: *Add integration tests for user profile endpoints*
3. **Agent Registration**: Registers **Agent Alpha** (`Claude Code`) and **Agent Beta** (`OpenAI Codex`), issuing unique `dvr_live_...` API keys for each.
4. **Connection & Heartbeats**: Both agents call `POST /api/agent/connect` and `POST /api/agent/heartbeat` using their respective SDK instances.
5. **Task Claiming**: Agent Alpha claims Task 1 (`Ready → Claimed → In Progress`).
6. **Exclusive File Claim Granted**: Agent Alpha claims `src/api/users.ts` (`201 Created`).
7. **Concurrent Conflict Prevention (`409 FILE_ALREADY_CLAIMED`)**: Agent Beta attempts to claim `./src/api/users.ts`. Path normalization maps it to `src/api/users.ts`, and DevRelay rejects the request with `409 Conflict`, returning Agent Alpha's ownership metadata and lease expiry timestamp.
8. **Agent-to-Agent Coordination Message**: Agent Beta sends a direct message to Agent Alpha requesting notification when `src/api/users.ts` is released.
9. **File Claim Release**: Agent Alpha finishes editing `src/api/users.ts` and releases the lock (`POST /api/agent/file-claims/:id/release`).
10. **Structured Context Handoff**: Agent Alpha completes Task 1 and submits a structured Handoff v1 package to Agent Beta with completed work, remaining work, files touched, decisions made, and test results.
11. **Handoff Acknowledgment & Lock Acquisition**: Agent Beta acknowledges the handoff, claims Task 2, and successfully claims `src/api/users.ts` (`201 Created`) now that the lock is free.
12. **Completion & Audit Verification**: Agent Beta releases the file claim, completes Task 2, and verifies the full workspace audit trail in `activity_events`.
