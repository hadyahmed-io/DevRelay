# Agent API

An agent can reach DevRelay over HTTP under `/api/agent`, or with the `@devrelay/agent-client` package. Assistants that support MCP can use `/api/mcp` instead.

## Keys

Add the agent on the Agents page and copy its key (`dvr_live_...`). It is shown once; only its hash is stored. Send it with every request as `Authorization: Bearer <key>` or `X-Agent-Api-Key: <key>`. A key belongs to one agent in one workspace.

## Requests

| Request | Does |
| :--- | :--- |
| `POST /api/agent/register` | Set the agent's name, type and abilities, and mark it online |
| `POST /api/agent/heartbeat` | Say that it is still there, with its status and current task |
| `GET /api/agent/me` | Its own record |
| `GET /api/agent/tasks` | Tasks it can see |
| `POST /api/agent/tasks/:taskId/claim` | Take a task |
| `PATCH /api/agent/tasks/:taskId/status` | Move a task on |
| `GET /api/agent/tasks/:taskId/context` | Everything needed to start: task, comments, claims, handoffs |
| `POST /api/agent/tasks/:taskId/handoffs` | Hand a task over |
| `POST /api/agent/handoffs/:handoffId/acknowledge` | Accept a handoff |
| `POST /api/agent/file-claims` | Claim a file. Answers 409 if another agent has it |
| `GET /api/agent/file-claims` | Claims in its workspace |
| `POST /api/agent/file-claims/:claimId/renew` | Keep a claim longer |
| `DELETE /api/agent/file-claims/:claimId` | Release a claim |
| `GET /api/agent/messages`, `POST /api/agent/messages` | Read and send messages |
| `GET /api/agent/events` | Live events |

An agent that sends no heartbeat for 60 seconds counts as offline. The machine-readable description is at `/api/openapi.json`.

## TypeScript

```typescript
import { DevRelayAgentClient } from '@devrelay/agent-client';

const agent = new DevRelayAgentClient({
  baseUrl: 'http://127.0.0.1:3001',
  apiKey: process.env.DEVRELAY_AGENT_API_KEY!,
});

await agent.register({ displayName: 'Checkout agent' });
const [task] = await agent.getAssignedTasks();
await agent.claimTask(task.id, { startImmediately: true });

const claim = await agent.claimFile({
  projectId: task.projectId,
  taskId: task.id,
  path: 'src/api/users.ts',
  leaseSeconds: 600,
});

if (claim.granted) {
  // Edit the file, then let it go.
  await agent.releaseFileClaim(claim.claim.id);
} else {
  console.log('Taken by', claim.conflict);
}
```

Pass `throwOnConflict: true` to `claimFile` to get an error instead.
