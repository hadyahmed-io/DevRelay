import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { AppDatabase, setDb } from '../../../apps/api/src/db/database';
import { runMigrations } from '../../../apps/api/src/db/migrator';
import { createApp } from '../../../apps/api/src/app';
import { DevRelayAgentClient, DevRelayApiError } from '../src/index';

describe('DevRelayAgentClient SDK & Two-Agent End-to-End Coordination Scenario', () => {
  let db: AppDatabase;
  let server: http.Server;
  let baseUrl: string;

  beforeEach(async () => {
    db = new AppDatabase(':memory:');
    runMigrations(db);
    setDb(db);
    const app = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDb(null);
    db.close();
  });

  it('executes the complete 12-step two-agent coordination scenario over real HTTP', async () => {
    // Setup developer account and project
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'sdk-e2e@devrelay.dev',
        name: 'SDK E2E Lead',
        password: 'Password123!',
      }),
    }).then((r) => r.json());

    const token = regRes.sessionToken as string;
    const wsId = regRes.workspaces[0].id as string;

    const projRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Portfolio Website' }),
    }).then((r) => r.json());
    const projectId = projRes.project.id as string;

    const keyAlphaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Agent Alpha Key' }),
    }).then((r) => r.json());
    const keyBetaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Agent Beta Key' }),
    }).then((r) => r.json());

    const alpha = new DevRelayAgentClient({ baseUrl, apiKey: keyAlphaRes.rawApiKey });
    const beta = new DevRelayAgentClient({ baseUrl, apiKey: keyBetaRes.rawApiKey });

    // 1. Agent Alpha registers
    const alphaProfile = await alpha.register({
      displayName: 'Demo Agent Alpha',
      agentType: 'demo-agent',
      projectId,
      capabilities: ['typescript', 'backend'],
    });
    expect(alphaProfile.displayName).toBe('Demo Agent Alpha');

    // 2. Agent Beta registers
    const betaProfile = await beta.register({
      displayName: 'Demo Agent Beta',
      agentType: 'demo-agent',
      projectId,
      capabilities: ['testing', 'security'],
    });
    expect(betaProfile.displayName).toBe('Demo Agent Beta');

    // 3. Both send heartbeats
    const beatAlpha = await alpha.heartbeat({ status: 'Online' });
    const beatBeta = await beta.heartbeat({ status: 'Online' });
    expect(beatAlpha.agent.status).toBe('Online');
    expect(beatBeta.agent.status).toBe('Online');

    // 4. Developer creates a task
    const taskRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        projectId,
        title: 'Implement user profile endpoints in src/api/users.ts',
        priority: 'High',
      }),
    }).then((r) => r.json());
    const taskId = taskRes.task.id as string;

    // 5. Agent Alpha claims the task
    const claimedTask = await alpha.claimTask(taskId, { startImmediately: true });
    expect(claimedTask.assignedAgentId).toBe(alphaProfile.id);
    expect(claimedTask.status).toBe('In Progress');

    const myTasks = await alpha.getAssignedTasks();
    expect(myTasks.some((t) => t.id === taskId)).toBe(true);

    // 6. Agent Alpha claims src/api/users.ts
    const alphaClaim = await alpha.claimFile({
      projectId,
      path: 'src/api/users.ts',
      taskId,
    });
    expect(alphaClaim.granted).toBe(true);
    if (!alphaClaim.granted) throw new Error('Expected granted claim');

    // 7 & 8. Agent Beta attempts to claim the same file -> rejected with conflict details
    const betaConflict = await beta.claimFile({
      projectId,
      path: 'src/api/users.ts',
      taskId,
    });
    expect(betaConflict.granted).toBe(false);
    if (!betaConflict.granted) {
      expect(betaConflict.conflict.currentOwner.agentId).toBe(alphaProfile.id);
      expect(betaConflict.conflict.associatedTask?.taskId).toBe(taskId);
    }

    // 9. Agent Alpha submits a handoff
    const handoff = await alpha.submitHandoff(taskId, {
      toAgentId: betaProfile.id,
      summary: 'Implemented core handlers in src/api/users.ts',
      workCompleted: 'Built GET and PATCH endpoints',
      filesModified: ['src/api/users.ts'],
      recommendedNextSteps: 'Verify RBAC and complete task',
      transferTaskOwnership: true,
      nextTaskStatus: 'In Review',
    });
    expect(handoff.version).toBe(1);
    expect(handoff.toAgentId).toBe(betaProfile.id);

    // 10. Agent Alpha releases the file
    const released = await alpha.releaseFileClaim(alphaClaim.claim.id);
    expect(released.released).toBe(true);
    expect(released.claim.status).toBe('released');

    // 11. Agent Beta retrieves the handoff and continues the task
    const ctx = await beta.getTaskContext(taskId);
    expect(ctx.latestHandoff?.id).toBe(handoff.id);
    const acked = await beta.acknowledgeHandoff(handoff.id);
    expect(acked.status).toBe('acknowledged');

    const betaClaimAfterRelease = await beta.claimFile({
      projectId,
      path: 'src/api/users.ts',
      taskId,
    });
    expect(betaClaimAfterRelease.granted).toBe(true);

    const completed = await beta.updateTaskStatus(taskId, 'Completed', 'All checks passed');
    expect(completed.status).toBe('Completed');

    // 12. Activity timeline displays the actual sequence
    const actRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/activity`, {
      headers: { Authorization: `Bearer ${token}` },
    }).then((r) => r.json());
    const eventTypes = actRes.events.map((e: { eventType: string }) => e.eventType);
    expect(eventTypes).toContain('agent.registered');
    expect(eventTypes).toContain('task.claimed');
    expect(eventTypes).toContain('file.claimed');
    expect(eventTypes).toContain('file.conflict');
    expect(eventTypes).toContain('handoff.created');
    expect(eventTypes).toContain('file.released');
    expect(eventTypes).toContain('handoff.acknowledged');
    expect(eventTypes).toContain('task.status_changed');
  });

  it('rejects unauthenticated or invalid API keys with DevRelayApiError', async () => {
    const badClient = new DevRelayAgentClient({
      baseUrl,
      apiKey: 'dvr_live_invalid_nonexistent_key_00000000',
    });

    await expect(badClient.getMe()).rejects.toThrowError(DevRelayApiError);
  });
});
