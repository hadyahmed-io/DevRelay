import http from 'node:http';
import dotenv from 'dotenv';
import { createApp } from '../apps/api/src/app';
import { getDb } from '../apps/api/src/db/database';
import { runMigrations } from '../apps/api/src/db/migrator';
import { DevRelayAgentClient } from '../packages/agent-client/src/index';

dotenv.config();

const DEFAULT_PORT = Number(process.env.PORT || 3001);
const BASE_URL = process.env.DEVRELAY_API_URL || `http://127.0.0.1:${DEFAULT_PORT}`;

async function isServerRunning(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function httpJson<T>(
  baseUrl: string,
  method: string,
  path: string,
  token?: string,
  body?: unknown
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${method} ${path}: ${JSON.stringify(data)}`);
  }
  return data as T;
}

export async function runTwoAgentDemoScenario(baseUrl: string): Promise<void> {
  console.log('======================================================================');
  console.log(' DevRelay — Deterministic Two-Agent Live Coordination Scenario');
  console.log(' Note: Demo Agent Alpha & Demo Agent Beta are deterministic test');
  console.log(' clients communicating over real HTTP with the DevRelay REST API.');
  console.log('======================================================================\n');

  // Step 0: Authenticate or register a developer account & workspace via real HTTP
  const devEmail = `demo-dev-${Date.now()}@devrelay.local`;
  const authRes = await httpJson<{
    user: { id: string; name: string; email: string };
    sessionToken: string;
    workspaces: Array<{ id: string; name: string }>;
  }>(baseUrl, 'POST', '/api/auth/register', undefined, {
    email: devEmail,
    name: 'Lead Developer (Demo Scenario)',
    password: 'DemoPassword123!',
  });

  const devToken = authRes.sessionToken;
  const workspaceId = authRes.workspaces[0].id;
  console.log(`[Setup] Developer "${authRes.user.name}" authenticated.`);
  console.log(`[Setup] Workspace ID: ${workspaceId} ("${authRes.workspaces[0].name}")`);

  // Create Project "Portfolio Website"
  const projRes = await httpJson<{ project: { id: string; name: string } }>(
    baseUrl,
    'POST',
    `/api/workspaces/${workspaceId}/projects`,
    devToken,
    {
      name: 'Portfolio Website',
      description: 'Full-stack TypeScript portfolio application used for multi-agent coordination verification.',
      repositoryUrl: 'https://github.com/example/portfolio-website',
      defaultBranch: 'main',
      techTags: ['TypeScript', 'React', 'Node.js', 'SQLite'],
    }
  );
  const projectId = projRes.project.id;
  console.log(`[Setup] Created Project: "${projRes.project.name}" (${projectId})\n`);

  // Generate two independent Agent API keys via the REST API
  const keyAlphaRes = await httpJson<{ rawApiKey: string; apiKey: { id: string; keyPrefix: string } }>(
    baseUrl,
    'POST',
    `/api/workspaces/${workspaceId}/api-keys`,
    devToken,
    { name: 'Demo Agent Alpha Key' }
  );
  const keyBetaRes = await httpJson<{ rawApiKey: string; apiKey: { id: string; keyPrefix: string } }>(
    baseUrl,
    'POST',
    `/api/workspaces/${workspaceId}/api-keys`,
    devToken,
    { name: 'Demo Agent Beta Key' }
  );

  // Instantiate two independent DevRelayAgentClient SDK instances
  const agentAlphaClient = new DevRelayAgentClient({
    baseUrl,
    apiKey: keyAlphaRes.rawApiKey,
  });

  const agentBetaClient = new DevRelayAgentClient({
    baseUrl,
    apiKey: keyBetaRes.rawApiKey,
  });

  // 1. Agent Alpha registers
  const alphaProfile = await agentAlphaClient.register({
    displayName: 'Demo Agent Alpha',
    agentType: 'demo-agent',
    projectId,
    capabilities: ['typescript', 'backend-api', 'unit-testing'],
    status: 'Online',
    connectionInfo: { client: 'DevRelayAgentClient SDK', role: 'Demo Agent Alpha' },
  });
  console.log(`[Step 1]  Agent Alpha registered via POST /api/agent/register -> ID: ${alphaProfile.id} (Status: ${alphaProfile.status})`);

  // 2. Agent Beta registers
  const betaProfile = await agentBetaClient.register({
    displayName: 'Demo Agent Beta',
    agentType: 'demo-agent',
    projectId,
    capabilities: ['typescript', 'security-audit', 'integration-testing'],
    status: 'Online',
    connectionInfo: { client: 'DevRelayAgentClient SDK', role: 'Demo Agent Beta' },
  });
  console.log(`[Step 2]  Agent Beta registered via POST /api/agent/register  -> ID: ${betaProfile.id} (Status: ${betaProfile.status})`);

  // 3. Both send heartbeats
  const alphaBeat = await agentAlphaClient.heartbeat({ status: 'Online' });
  const betaBeat = await agentBetaClient.heartbeat({ status: 'Online' });
  console.log(
    `[Step 3]  Heartbeats acknowledged -> Alpha: ${alphaBeat.agent.lastHeartbeatAt}, Beta: ${betaBeat.agent.lastHeartbeatAt}`
  );

  // 4. Developer creates a task
  const taskRes = await httpJson<{ task: { id: string; title: string; status: string } }>(
    baseUrl,
    'POST',
    `/api/workspaces/${workspaceId}/tasks`,
    devToken,
    {
      projectId,
      title: 'Implement user profile endpoints and RBAC middleware in src/api/users.ts',
      description: 'Create REST handlers for user profile retrieval/mutation and verify role checks.',
      priority: 'High',
      status: 'Ready',
      acceptanceCriteria: [
        'Implement GET and PATCH handlers in src/api/users.ts',
        'Add role validation and integration tests',
      ],
      labels: ['api', 'users', 'coordination-demo'],
    }
  );
  const taskId = taskRes.task.id;
  console.log(`[Step 4]  Developer created Task -> "${taskRes.task.title}" (${taskId}, Status: ${taskRes.task.status})`);

  // 5. Agent Alpha claims the task
  const claimedTask = await agentAlphaClient.claimTask(taskId, {
    role: 'primary',
    startImmediately: true,
  });
  console.log(
    `[Step 5]  Agent Alpha claimed Task -> Assigned: ${claimedTask.assignedAgentName}, Status: ${claimedTask.status}`
  );

  // 6. Agent Alpha claims src/api/users.ts
  const alphaClaim = await agentAlphaClient.claimFile({
    projectId,
    path: 'src/api/users.ts',
    taskId,
    reason: 'Implementing user profile endpoints for task ' + taskId,
    leaseSeconds: 600,
  });
  if (!alphaClaim.granted) {
    throw new Error('Expected Agent Alpha file claim to be granted!');
  }
  console.log(
    `[Step 6]  Agent Alpha claimed file "${alphaClaim.claim.filePath}" -> Claim ID: ${alphaClaim.claim.id} (Expires: ${alphaClaim.claim.expiresAt})`
  );

  // 7 & 8. Agent Beta attempts to claim the same file -> DevRelay rejects Agent Beta's conflicting claim
  const betaConflictAttempt = await agentBetaClient.claimFile({
    projectId,
    path: './src\\api/users.ts', // Also proves path normalization!
    taskId,
    reason: 'Attempting concurrent edit on users.ts',
  });
  if (betaConflictAttempt.granted) {
    throw new Error('Expected Agent Beta conflicting file claim to be rejected!');
  }
  console.log(`[Step 7]  Agent Beta attempted to claim "./src\\\\api/users.ts" (normalized: "${betaConflictAttempt.conflict.filePath}")`);
  console.log(
    `[Step 8]  DevRelay REJECTED conflicting claim (HTTP 409) -> Reason: "${betaConflictAttempt.message}"`
  );
  console.log(
    `          Conflict Owner: ${betaConflictAttempt.conflict.currentOwner.agentName} | Task: "${betaConflictAttempt.conflict.associatedTask?.taskTitle}" | Expires: ${betaConflictAttempt.conflict.expiresAt}`
  );

  // 9. Agent Alpha submits a handoff to Agent Beta
  const handoff = await agentAlphaClient.submitHandoff(taskId, {
    toAgentId: betaProfile.id,
    summary: 'Implemented GET/PATCH handlers in src/api/users.ts; ready for RBAC edge-case tests.',
    workCompleted:
      'Created user profile controller, wired Zod request validation, and enforced workspace membership checks.',
    filesModified: ['src/api/users.ts', 'src/validation/user-schemas.ts'],
    implementationDecisions:
      'Used strict Zod schema parsing before repository calls and isolated queries by workspace_id.',
    technicalAssumptions: 'Session middleware populates req.user prior to controller invocation.',
    testsExecuted: 'vitest run tests/users-unit.test.ts',
    testResults: '8 passed, 0 failed',
    remainingWork: 'Add cross-workspace 403 integration tests in src/api/users.ts and mark task Completed.',
    knownIssues: 'None',
    blockers: 'None',
    recommendedNextSteps:
      '1. Acknowledge handoff\n2. Claim src/api/users.ts after release\n3. Complete integration verification and mark task Completed',
    transferTaskOwnership: true,
    nextTaskStatus: 'In Review',
  });
  console.log(
    `[Step 9]  Agent Alpha submitted Handoff v${handoff.version} (${handoff.id}) -> Transferred to: ${handoff.toAgentName}`
  );

  // 10. Agent Alpha releases the file claim
  const releaseRes = await agentAlphaClient.releaseFileClaim(alphaClaim.claim.id);
  console.log(
    `[Step 10] Agent Alpha released file claim on "${releaseRes.claim.filePath}" -> Status: ${releaseRes.claim.status}`
  );

  // 11. Agent Beta retrieves the handoff & task context, acknowledges handoff, claims the file, and completes the task
  const taskContext = await agentBetaClient.getTaskContext(taskId);
  if (!taskContext.latestHandoff || taskContext.latestHandoff.id !== handoff.id) {
    throw new Error('Expected Agent Beta to retrieve the submitted handoff in task context.');
  }
  const ackedHandoff = await agentBetaClient.acknowledgeHandoff(handoff.id);
  const betaClaimAfterRelease = await agentBetaClient.claimFile({
    projectId,
    path: 'src/api/users.ts',
    taskId,
    reason: 'Completing final RBAC verification after handoff from Agent Alpha',
  });
  if (!betaClaimAfterRelease.granted) {
    throw new Error('Expected Agent Beta to successfully claim file after Agent Alpha released it!');
  }
  const completedTask = await agentBetaClient.updateTaskStatus(
    taskId,
    'Completed',
    'Verified RBAC checks and completed handoff checklist.'
  );
  await agentBetaClient.releaseFileClaim(betaClaimAfterRelease.claim.id);

  console.log(
    `[Step 11] Agent Beta retrieved Handoff v${taskContext.latestHandoff.version}, acknowledged (${ackedHandoff.status}), claimed "src/api/users.ts", and transitioned Task to "${completedTask.status}".`
  );

  // 12. Verify and display the persisted Activity Timeline from the backend
  const activityRes = await httpJson<{
    events: Array<{ id: string; eventType: string; title: string; createdAt: string }>;
  }>(baseUrl, 'GET', `/api/workspaces/${workspaceId}/activity?limit=25`, devToken);

  console.log(`\n[Step 12] Activity Timeline persisted in SQLite (${activityRes.events.length} events recorded):`);
  console.log('----------------------------------------------------------------------');
  for (const ev of [...activityRes.events].reverse()) {
    console.log(`  [${ev.createdAt}] (${ev.eventType.padEnd(20)}) ${ev.title}`);
  }
  console.log('----------------------------------------------------------------------');
  console.log('\nAll 12 coordination steps completed and verified against the real DevRelay API.');
}

async function main() {
  const alreadyUp = await isServerRunning(BASE_URL);
  let tempServer: http.Server | null = null;
  let activeBaseUrl = BASE_URL;

  if (!alreadyUp) {
    const db = getDb(process.env.DEMO_DATABASE_PATH || ':memory:');
    runMigrations(db);
    const app = createApp();
    tempServer = await new Promise<http.Server>((resolve) => {
      const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
    });
    const addr = tempServer.address();
    if (addr && typeof addr === 'object') {
      activeBaseUrl = `http://127.0.0.1:${addr.port}`;
    }
  }

  try {
    await runTwoAgentDemoScenario(activeBaseUrl);
  } finally {
    if (tempServer) {
      await new Promise<void>((resolve) => tempServer!.close(() => resolve()));
      getDb().close();
    }
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[Demo Error]', err);
    process.exit(1);
  });
}
