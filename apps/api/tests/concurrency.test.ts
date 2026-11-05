import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { AppDatabase, setDb } from '../src/db/database';
import { runMigrations } from '../src/db/migrator';
import { createApp } from '../src/app';
import { DevRelayAgentClient } from '../../../packages/agent-client/src/index';

describe('DevRelay Concurrency & Atomic File Claim Tests', () => {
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

  it('guarantees that two independent agent clients racing simultaneously for the same file result in exactly 1 grant and 1 conflict', async () => {
    // Setup developer workspace, project, and task
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'concurrency@devrelay.dev',
        name: 'Concurrency Lead',
        password: 'Password123!',
      }),
    }).then((r) => r.json());

    const token = regRes.sessionToken as string;
    const wsId = regRes.workspaces[0].id as string;

    const projRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/projects`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ name: 'Portfolio Website' }),
    }).then((r) => r.json());
    const projectId = projRes.project.id as string;

    const taskRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/tasks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        projectId,
        title: 'Update users API',
      }),
    }).then((r) => r.json());
    const taskId = taskRes.task.id as string;

    // Create two independent API keys and agent clients
    const keyAlphaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Alpha Key' }),
    }).then((r) => r.json());

    const keyBetaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Beta Key' }),
    }).then((r) => r.json());

    const clientAlpha = new DevRelayAgentClient({
      baseUrl,
      apiKey: keyAlphaRes.rawApiKey,
    });
    const clientBeta = new DevRelayAgentClient({
      baseUrl,
      apiKey: keyBetaRes.rawApiKey,
    });

    await clientAlpha.register({ displayName: 'Agent Alpha', projectId });
    await clientBeta.register({ displayName: 'Agent Beta', projectId });

    // Fire simultaneous file claim requests for the same normalized path
    const [resAlpha, resBeta] = await Promise.all([
      clientAlpha.claimFile({
        projectId,
        path: 'src/api/users.ts',
        taskId,
        reason: 'Alpha concurrent modification',
      }),
      clientBeta.claimFile({
        projectId,
        path: './src\\api/users.ts',
        taskId,
        reason: 'Beta concurrent modification',
      }),
    ]);

    const grantedResults = [resAlpha, resBeta].filter((r) => r.granted);
    const conflictResults = [resAlpha, resBeta].filter((r) => !r.granted);

    expect(grantedResults.length).toBe(1);
    expect(conflictResults.length).toBe(1);

    const conflict = conflictResults[0];
    if (!conflict.granted) {
      expect(conflict.conflict.filePath).toBe('src/api/users.ts');
      expect(conflict.conflict.currentOwner.agentId).toBeDefined();
      expect(conflict.conflict.associatedTask?.taskId).toBe(taskId);
      expect(conflict.conflict.expiresAt).toBeDefined();
    }

    // Verify at the SQLite database level that only ONE active claim exists
    const activeRows = db.all(
      `SELECT * FROM file_claims WHERE project_id = ? AND file_path = 'src/api/users.ts' AND status = 'active'`,
      projectId
    );
    expect(activeRows.length).toBe(1);
  });

  it('expires abandoned claims and allows another agent to re-claim the file after expiration', async () => {
    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'expiry@devrelay.dev',
        name: 'Expiry Tester',
        password: 'Password123!',
      }),
    }).then((r) => r.json());

    const token = regRes.sessionToken as string;
    const wsId = regRes.workspaces[0].id as string;

    const projRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Lease Expiry Repo' }),
    }).then((r) => r.json());
    const projectId = projRes.project.id as string;

    const keyAlphaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Alpha Key' }),
    }).then((r) => r.json());
    const keyBetaRes = await fetch(`${baseUrl}/api/workspaces/${wsId}/api-keys`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: 'Beta Key' }),
    }).then((r) => r.json());

    const clientAlpha = new DevRelayAgentClient({ baseUrl, apiKey: keyAlphaRes.rawApiKey });
    const clientBeta = new DevRelayAgentClient({ baseUrl, apiKey: keyBetaRes.rawApiKey });

    const alpha = await clientAlpha.register({ displayName: 'Agent Alpha', projectId });
    const beta = await clientBeta.register({ displayName: 'Agent Beta', projectId });

    // Alpha claims the file
    const firstClaim = await clientAlpha.claimFile({
      projectId,
      path: 'src/core/engine.ts',
      leaseSeconds: 60,
    });
    expect(firstClaim.granted).toBe(true);

    // Simulate lease expiration in the database by setting expires_at to 10 seconds ago
    const pastIso = new Date(Date.now() - 10_000).toISOString();
    db.run(`UPDATE file_claims SET expires_at = ? WHERE agent_id = ?`, pastIso, alpha.id);

    // Beta now claims the same file -> expired claim is automatically swept inside the atomic transaction and Beta is granted ownership!
    const betaClaim = await clientBeta.claimFile({
      projectId,
      path: 'src/core/engine.ts',
      leaseSeconds: 300,
    });
    expect(betaClaim.granted).toBe(true);
    if (betaClaim.granted) {
      expect(betaClaim.claim.agentId).toBe(beta.id);
    }

    // Verify Alpha's previous claim is marked 'expired' in history
    const oldClaimRow = db.get<{ status: string }>(
      `SELECT status FROM file_claims WHERE agent_id = ?`,
      alpha.id
    );
    expect(oldClaimRow?.status).toBe('expired');
  });
});
