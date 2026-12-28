import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import http from 'node:http';
import { AppDatabase, setDb } from '../src/db/database';
import { runMigrations } from '../src/db/migrator';
import { createApp } from '../src/app';

describe('DevRelay API Integration Tests', () => {
  let db: AppDatabase;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    db = new AppDatabase(':memory:');
    runMigrations(db);
    setDb(db);
    app = createApp();
  });

  afterEach(() => {
    setDb(null);
    db.close();
  });

  it('registers a user, logs in, manages workspaces, and loads/resets demo workspace', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      email: 'alice@devrelay.dev',
      name: 'Alice Engineer',
      password: 'StrongPassword123!',
    });

    expect(regRes.status).toBe(201);
    expect(regRes.body.user.email).toBe('alice@devrelay.dev');
    expect(regRes.body.workspaces.length).toBe(1);
    const token = regRes.body.sessionToken as string;

    const loginRes = await request(app).post('/api/auth/login').send({
      email: 'alice@devrelay.dev',
      password: 'StrongPassword123!',
    });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.sessionToken).toBeDefined();

    // Create an additional workspace
    const createWsRes = await request(app)
      .post('/api/workspaces')
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'Platform Core Team',
        description: 'Backend microservices coordination',
        heartbeatTimeoutSeconds: 45,
      });
    expect(createWsRes.status).toBe(201);
    expect(createWsRes.body.workspace.name).toBe('Platform Core Team');

    // Load Demo Workspace
    const demoRes = await request(app)
      .post('/api/workspaces/demo/load')
      .set('Authorization', `Bearer ${token}`);
    expect(demoRes.status).toBe(201);
    expect(demoRes.body.workspace.isDemo).toBe(true);

    // Reset Demo Workspace
    const resetRes = await request(app)
      .delete('/api/workspaces/demo/reset')
      .set('Authorization', `Bearer ${token}`);
    expect(resetRes.status).toBe(200);
    expect(resetRes.body.removedCount).toBe(1);
  });

  it('supports full Project CRUD, Task CRUD, Agent registration/heartbeat, Messaging, Handoffs, and Activity persistence', async () => {
    const regRes = await request(app).post('/api/auth/register').send({
      email: 'bob@devrelay.dev',
      name: 'Bob Architect',
      password: 'StrongPassword123!',
    });
    const token = regRes.body.sessionToken as string;
    const wsId = regRes.body.workspaces[0].id as string;

    // 1. Project CRUD
    const projRes = await request(app)
      .post(`/api/workspaces/${wsId}/projects`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        name: 'API Gateway',
        description: 'Core routing and auth layer',
        techTags: ['TypeScript', 'Express'],
      });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.project.id as string;

    const updateProjRes = await request(app)
      .patch(`/api/workspaces/${wsId}/projects/${projectId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ description: 'Updated gateway description' });
    expect(updateProjRes.status).toBe(200);
    expect(updateProjRes.body.project.description).toBe('Updated gateway description');

    // 2. Create API Keys and Register External Agents
    const key1Res = await request(app)
      .post(`/api/workspaces/${wsId}/api-keys`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Agent Alpha Key' });
    expect(key1Res.status).toBe(201);
    const alphaKey = key1Res.body.rawApiKey as string;

    const key2Res = await request(app)
      .post(`/api/workspaces/${wsId}/api-keys`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Agent Beta Key' });
    const betaKey = key2Res.body.rawApiKey as string;

    const alphaReg = await request(app)
      .post('/api/agent/register')
      .set('Authorization', `Bearer ${alphaKey}`)
      .send({
        displayName: 'Agent Alpha',
        agentType: 'claude-code',
        projectId,
        capabilities: ['typescript', 'sql'],
      });
    expect(alphaReg.status).toBe(200);
    const alphaId = alphaReg.body.agent.id as string;

    const betaReg = await request(app)
      .post('/api/agent/register')
      .set('Authorization', `Bearer ${betaKey}`)
      .send({
        displayName: 'Agent Beta',
        agentType: 'openai-codex',
        projectId,
        capabilities: ['testing'],
      });
    expect(betaReg.status).toBe(200);
    const betaId = betaReg.body.agent.id as string;

    // 3. Heartbeat
    const beatRes = await request(app)
      .post('/api/agent/heartbeat')
      .set('Authorization', `Bearer ${alphaKey}`)
      .send({ status: 'Working' });
    expect(beatRes.status).toBe(200);
    expect(beatRes.body.agent.status).toBe('Working');

    // 4. Task CRUD & Agent Task Assignment
    const taskRes = await request(app)
      .post(`/api/workspaces/${wsId}/tasks`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        projectId,
        title: 'Implement rate limiting middleware',
        priority: 'High',
        acceptanceCriteria: ['Return 429 on limit exceeded'],
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.task.id as string;

    const claimTaskRes = await request(app)
      .post(`/api/agent/tasks/${taskId}/claim`)
      .set('Authorization', `Bearer ${alphaKey}`)
      .send({ role: 'primary', startImmediately: true });
    expect(claimTaskRes.status).toBe(200);
    expect(claimTaskRes.body.task.status).toBe('In Progress');
    expect(claimTaskRes.body.task.assignedAgentId).toBe(alphaId);

    // 5. Agent Messaging
    const msgRes = await request(app)
      .post('/api/agent/messages')
      .set('Authorization', `Bearer ${alphaKey}`)
      .send({
        projectId,
        taskId,
        recipientAgentId: betaId,
        messageType: 'direct',
        content: 'Claiming rate-limit.ts now; handoff coming shortly.',
      });
    expect(msgRes.status).toBe(201);

    const betaMsgs = await request(app)
      .get('/api/agent/messages?unreadOnly=true')
      .set('Authorization', `Bearer ${betaKey}`);
    expect(betaMsgs.status).toBe(200);
    expect(betaMsgs.body.messages.length).toBe(1);
    expect(betaMsgs.body.messages[0].content).toContain('Claiming rate-limit.ts');

    // 6. Handoff Creation & Retrieval via Context Endpoint
    const handoffRes = await request(app)
      .post(`/api/agent/tasks/${taskId}/handoffs`)
      .set('Authorization', `Bearer ${alphaKey}`)
      .send({
        toAgentId: betaId,
        summary: 'Implemented core sliding window limiter',
        workCompleted: 'Added middleware and unit test harness',
        filesModified: ['src/middleware/rate-limit.ts'],
        recommendedNextSteps: 'Add route integration test and mark Completed',
        transferTaskOwnership: true,
        nextTaskStatus: 'In Review',
      });
    expect(handoffRes.status).toBe(201);
    expect(handoffRes.body.handoff.version).toBe(1);

    const contextRes = await request(app)
      .get(`/api/agent/tasks/${taskId}/context`)
      .set('Authorization', `Bearer ${betaKey}`);
    expect(contextRes.status).toBe(200);
    expect(contextRes.body.latestHandoff.summary).toBe('Implemented core sliding window limiter');
    expect(contextRes.body.task.assignedAgentId).toBe(betaId);

    // 7. Activity Event Persistence
    const activityRes = await request(app)
      .get(`/api/workspaces/${wsId}/activity`)
      .set('Authorization', `Bearer ${token}`);
    expect(activityRes.status).toBe(200);
    expect(activityRes.body.events.length).toBeGreaterThanOrEqual(6);
  });

  it('delivers real-time SSE events to subscribed workspace clients', async () => {
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    try {
      const regRes = await request(baseUrl).post('/api/auth/register').send({
        email: 'sse@devrelay.dev',
        name: 'SSE Tester',
        password: 'StrongPassword123!',
      });
      const token = regRes.body.sessionToken as string;
      const wsId = regRes.body.workspaces[0].id as string;

      const receivedChunks: string[] = [];
      const controller = new AbortController();

      const ssePromise = (async () => {
        const res = await fetch(
          `${baseUrl}/api/workspaces/${wsId}/events`,
          { signal: controller.signal, headers: { Authorization: `Bearer ${token}` } }
        );
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          receivedChunks.push(decoder.decode(value));
          if (receivedChunks.join('').includes('project.created')) {
            controller.abort();
            break;
          }
        }
      })().catch(() => {
        // expected abort on completion
      });

      // Wait briefly for initial SSE connection
      await new Promise((r) => setTimeout(r, 80));

      // Trigger a real backend mutation
      await request(baseUrl)
        .post(`/api/workspaces/${wsId}/projects`)
        .set('Authorization', `Bearer ${token}`)
        .send({ name: 'Realtime Project' });

      await ssePromise;

      const combinedStream = receivedChunks.join('');
      expect(combinedStream).toContain('event: connected');
      expect(combinedStream).toContain('"type":"project.created"');
      expect(combinedStream).toContain('Realtime Project');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
