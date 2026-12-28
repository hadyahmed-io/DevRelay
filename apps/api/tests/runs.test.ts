import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LocalAgentRunner } from '../src/runner/local-runner';
import { toSpawnable } from '../src/utils/executable';
import { DESKTOP_TOKEN, FAKE_CLI, startApi, TestApi } from './helpers';

const DONE = ['completed', 'failed', 'cancelled', 'timed_out', 'interrupted'];

describe('Runs', () => {
  let api: TestApi;
  let folder: string;
  let token: string;
  let userId: string;
  let ws: string;
  let projectId: string;
  let agentId: string;

  beforeEach(async () => {
    process.env.AGY_CLI_PATH = FAKE_CLI;
    process.env.CODEX_CLI_PATH = FAKE_CLI;
    process.env.SESSION_SECRET = 'must-not-leak';
    process.env.DEVRELAY_DESKTOP_TOKEN = DESKTOP_TOKEN;
    api = await startApi();
    folder = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'devrelay-run-')));
    const person = await api.person();
    token = person.token;
    userId = person.userId;
    ws = `/api/workspaces/${person.workspaceId}`;
    projectId = (await api.call('POST', `${ws}/projects`, { token, body: { name: 'Shop', workspacePath: folder } })).body.project.id;
    agentId = await addAgent('Ada');
  });

  afterEach(async () => {
    await new LocalAgentRunner(api.db).shutdownAllExecutions();
    await api.close();
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
    for (const name of ['AGY_CLI_PATH', 'CODEX_CLI_PATH', 'SESSION_SECRET', 'DEVRELAY_DESKTOP_TOKEN']) delete process.env[name];
  });

  async function addAgent(displayName: string): Promise<string> {
    const res = await api.call('POST', `${ws}/agents`, {
      token,
      body: { displayName, agentType: 'antigravity', providerId: 'google-antigravity-cli', projectId },
    });
    return res.body.agent.id;
  }
  async function addTask(extra: Record<string, unknown> = {}): Promise<string> {
    const res = await api.call('POST', `${ws}/tasks`, {
      token,
      body: { projectId, title: 'Add a basket', relevantFiles: ['src/basket.ts'], ...extra },
    });
    return res.body.task.id;
  }
  const start = (body: Record<string, unknown>) =>
    api.call('POST', `${ws}/executions`, { token, body: { projectId, providerId: 'google-antigravity-cli', ...body } });
  async function finished(id: string) {
    for (let i = 0; i < 150; i += 1) {
      const { body } = await api.call('GET', `${ws}/executions/${id}`, { token });
      if (DONE.includes(body.execution.status)) return body;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error('The run did not finish.');
  }
  const task = async (id: string) => (await api.call('GET', `${ws}/tasks/${id}`, { token })).body.task;
  const agent = async (id: string) => (await api.call('GET', `${ws}/agents/${id}`, { token })).body.agent;
  const claims = async () => (await api.call('GET', `${ws}/file-claims?status=active`, { token })).body.claims;

  it('records a finished run, sends the task to review, and frees the agent and its files', async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId, customPrompt: 'FAKE:write' });
    expect(started.status).toBe(201);
    const { execution, events } = await finished(started.body.execution.id);

    expect(execution.status).toBe('completed');
    expect(execution.resultSummary).toBe('READY تم ✓');
    expect(execution.filesModified).toEqual(['made.txt (created)']);
    expect(events.map((event: { eventType: string }) => event.eventType)).toContain('coordination.file_claimed');
    expect((await task(taskId)).status).toBe('In Review');
    expect(await agent(agentId)).toMatchObject({ status: 'Idle', currentTaskId: null });
    expect(await claims()).toEqual([]);
  });

  it('puts the task back and explains what went wrong when the CLI fails', async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId, customPrompt: 'FAKE:fail' });
    const { execution } = await finished(started.body.execution.id);
    expect(execution).toMatchObject({ status: 'failed', exitCode: 3, errorMessage: 'Error: the fake CLI was told to fail' });
    expect((await task(taskId)).status).toBe('Claimed');
    expect((await agent(agentId)).status).toBe('Idle');
    expect(await claims()).toEqual([]);
    const { body } = await api.call('GET', `${ws}/dashboard`, { token });
    expect(body.coordinationIssues).toContainEqual(expect.objectContaining({ type: 'run_failed', taskId }));
  });

  it.each(['google-antigravity-cli', 'openai-codex-cli'])('does not call a run finished when %s was refused everything', async (providerId) => {
    const taskId = await addTask();
    const started = await start({ taskId, providerId, customPrompt: 'FAKE:denied' });
    const { execution } = await finished(started.body.execution.id);
    expect(execution).toMatchObject({ status: 'failed', exitCode: 0 });
    expect(execution.errorMessage).toContain('needed to run a command');
    expect((await task(taskId)).status).toBe('Ready');
  });

  it('does not call a task finished when Codex only talked about it', async () => {
    const taskId = await addTask();
    const talked = await finished((await start({ taskId, providerId: 'openai-codex-cli', customPrompt: 'FAKE:idle' })).body.execution.id);
    expect(talked.execution).toMatchObject({ status: 'failed', exitCode: 0, resultSummary: 'READY تم ✓' });
    expect(talked.execution.errorMessage).toContain('the task was not done');
    expect(talked.execution.promptContext).toContain('request escalated permissions');
    const worked = await finished((await start({ taskId, providerId: 'openai-codex-cli' })).body.execution.id);
    expect(worked.execution.status).toBe('completed');
    const asked = await finished((await start({ taskId, providerId: 'openai-codex-cli', customPrompt: 'FAKE:idle', permissions: { mode: 'plan' } })).body.execution.id);
    expect(asked.execution.status).toBe('completed');
    expect(asked.execution.promptContext).not.toContain('request escalated permissions');
  });

  it('lets Codex review its own commands, because nobody can answer during a run', async () => {
    const allowed = await start({ providerId: 'openai-codex-cli', permissions: { mode: 'auto' } });
    expect((await finished(allowed.body.execution.id)).execution.args.join(' ')).toContain('--sandbox workspace-write --approvals-reviewer auto-review');
    const reading = await start({ providerId: 'openai-codex-cli', permissions: { mode: 'plan' } });
    expect((await finished(reading.body.execution.id)).execution.args).not.toContain('--approvals-reviewer');
  });

  it('leaves the task status alone after a read-only run', async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId, permissions: { mode: 'plan' } });
    const { execution } = await finished(started.body.execution.id);
    expect(execution.status).toBe('completed');
    expect(execution.args).toContain('plan');
    expect((await task(taskId)).status).toBe('Claimed');
  });

  it('stops a run, and refuses to stop it twice', async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId, customPrompt: 'FAKE:hang' });
    const url = `${ws}/executions/${started.body.execution.id}/cancel`;
    const stopped = await api.call('POST', url, { token });
    expect(stopped.body.execution.status).toBe('cancelled');
    expect((await api.call('POST', url, { token })).status).toBe(409);
    expect(await claims()).toEqual([]);
  });

  it('stops a run at its time limit', async () => {
    // Started directly, because the API does not accept limits this short.
    const started = await new LocalAgentRunner(api.db).startExecution(ws.split('/')[3], userId, {
      projectId,
      providerId: 'google-antigravity-cli',
      customPrompt: 'FAKE:hang',
      permissions: { mode: 'accept-edits', sandbox: true, allowFileEdits: true, autoClaimFiles: true, timeoutSeconds: 1 },
    });
    expect((await finished(started.id)).execution.status).toBe('timed_out');
  });

  it('allows one run per task and per agent, even when requests arrive together', async () => {
    const taskId = await addTask();
    const other = await addAgent('Grace');
    const replies = await Promise.all([
      start({ taskId, agentId, customPrompt: 'FAKE:hang' }),
      start({ taskId, agentId: other, customPrompt: 'FAKE:hang' }),
      start({ agentId, customPrompt: 'FAKE:hang' }),
    ]);
    expect(replies.map((reply) => reply.status).sort()).toEqual([201, 409, 409]);
  });

  it('refuses tasks and agents from another workspace', async () => {
    const stranger = await api.person('Kim');
    const theirs = await api.call('POST', `/api/workspaces/${stranger.workspaceId}/agents`, {
      token: stranger.token,
      body: { displayName: 'Theirs', agentType: 'custom' },
    });
    expect((await start({ agentId: theirs.body.agent.id })).status).toBe(404);
    expect((await start({ taskId: 'tsk_missing' })).status).toBe(404);
  });

  it('asks for a folder instead of falling back to its own', async () => {
    const bare = await api.call('POST', `${ws}/projects`, { token, body: { name: 'No folder' } });
    const res = await start({ projectId: bare.body.project.id });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_WORKSPACE_PATH');
  });

  it("keeps DevRelay's secrets out of the CLI, and gives it a key that dies with the run", async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId, customPrompt: 'FAKE:env FAKE:mcp' });
    await finished(started.body.execution.id);
    const env = JSON.parse(fs.readFileSync(path.join(folder, 'env.json'), 'utf8'));
    expect(env.SESSION_SECRET).toBeUndefined();
    expect(env.DEVRELAY_DESKTOP_TOKEN).toBeUndefined();

    const reply = JSON.parse(fs.readFileSync(path.join(folder, 'mcp.json'), 'utf8'));
    expect(JSON.parse(reply.result.content[0].text).tasks[0].id).toBe(taskId);
    const later = await api.call('POST', '/api/mcp', {
      headers: { Authorization: `Bearer ${env.DEVRELAY_AGENT_API_KEY}` },
      body: { jsonrpc: '2.0', id: 1, method: 'ping' },
    });
    expect(later.status).toBe(401);
    const names = (await api.call('GET', `${ws}/api-keys`, { token })).body.apiKeys.map((key: { name: string }) => key.name);
    expect(names).toEqual(['Ada Default Key']);
  });

  it('keeps a bounded amount of output', async () => {
    const started = await start({ customPrompt: 'FAKE:flood' });
    const { execution, events } = await finished(started.body.execution.id);
    expect(execution.status).toBe('completed');
    expect(events.length).toBeLessThan(5010);
    expect(events.at(-1).eventType).toBe('execution.completed');
  });

  it('sends Codex its prompt on standard input', async () => {
    const started = await start({ providerId: 'openai-codex-cli', customPrompt: `FAKE:write ${'x'.repeat(19_000)}` });
    const { execution } = await finished(started.body.execution.id);
    expect(execution).toMatchObject({ status: 'completed', resultSummary: 'READY تم ✓' });
    expect(execution.args.at(-1)).toBe('-');
  });

  it('closes runs that a crash left open', async () => {
    const taskId = await addTask();
    const started = await start({ taskId, agentId });
    const { execution } = await finished(started.body.execution.id);
    api.db.run(`UPDATE executions SET status = 'running' WHERE id = ?`, execution.id);
    api.db.run(`UPDATE tasks SET status = 'In Progress' WHERE id = ?`, taskId);
    expect(new LocalAgentRunner(api.db).recoverOrphanedExecutions()).toBe(1);
    expect((await finished(execution.id)).execution.status).toBe('interrupted');
    expect((await task(taskId)).status).toBe('Claimed');
  });

  it('checks a tool without creating a project or a run', async () => {
    const before = (await api.call('GET', `${ws}/projects`, { token })).body.projects.length;
    const res = await api.call('POST', `${ws}/providers/google-antigravity-cli/test-execution`, { token });
    expect(res.body).toMatchObject({ ok: true, reply: 'READY تم ✓' });
    expect((await api.call('GET', `${ws}/projects`, { token })).body.projects).toHaveLength(before);
    expect((await api.call('GET', `${ws}/executions`, { token })).body.executions).toEqual([]);
  });

  it('asks before closing while a run is in progress', async () => {
    await start({ customPrompt: 'FAKE:hang' });
    const headers = { 'x-devrelay-desktop': DESKTOP_TOKEN };
    const asked = await api.call('POST', '/api/desktop/shutdown', { headers, body: {} });
    expect(asked.body).toEqual({ state: 'ask', activeRuns: 1 });
    expect((await api.call('POST', '/api/desktop/shutdown', { body: {} })).status).toBe(401);
  });

  it('starts npm command shims without a shell', () => {
    const shim = path.join(folder, 'codex.cmd');
    fs.mkdirSync(path.join(folder, 'node_modules'));
    fs.writeFileSync(path.join(folder, 'node_modules', 'codex.js'), '');
    fs.writeFileSync(shim, '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\codex.js" %*\r\n');
    expect(toSpawnable(shim)).toEqual({
      command: process.execPath,
      prefixArgs: [path.join(folder, 'node_modules', 'codex.js')],
    });
  });
});
