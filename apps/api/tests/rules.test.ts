import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import { DESKTOP_TOKEN, startApi, TestApi } from './helpers';

type Person = Awaited<ReturnType<TestApi['person']>>;

describe('Coordination rules', () => {
  let api: TestApi;
  let owner: Person;
  let ws: string;
  let projectId: string;

  beforeEach(async () => {
    api = await startApi();
    owner = await api.person('Olive');
    ws = `/api/workspaces/${owner.workspaceId}`;
    projectId = (await as(owner, 'POST', `${ws}/projects`, { name: 'Shop' })).body.project.id;
  });
  afterEach(() => api.close());

  const as = (person: Person, method: string, url: string, body?: unknown) =>
    api.call(method, url, { token: person.token, body });
  async function join(name: string, role: string): Promise<Person> {
    const person = await api.person(name);
    const res = await as(owner, 'POST', `${ws}/members`, { email: person.email, role });
    expect(res.status).toBe(201);
    return person;
  }
  /** An agent with its own key. */
  async function connect(name: string): Promise<{ id: string; key: string }> {
    const created = await as(owner, 'POST', `${ws}/agents`, { displayName: name, agentType: 'custom', projectId });
    const id = created.body.agent.id as string;
    const key = await as(owner, 'POST', `${ws}/api-keys`, { name, agentId: id });
    return { id, key: key.body.rawApiKey };
  }
  async function mcp(key: string, name: string, args: Record<string, unknown> = {}) {
    const res = await api.call('POST', '/api/mcp', {
      headers: { Authorization: `Bearer ${key}` },
      body: { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name, arguments: args } },
    });
    return { failed: res.body.result.isError as boolean, data: JSON.parse(res.body.result.content[0].text) };
  }
  const addTask = async (body: Record<string, unknown> = {}) =>
    (await as(owner, 'POST', `${ws}/tasks`, { projectId, title: 'Task', ...body })).body.task;

  it('keeps read state and private messages separate for each reader', async () => {
    const sam = await join('Sam', 'Member');
    const kim = await join('Kim', 'Member');
    const everyone = (await as(owner, 'POST', `${ws}/messages`, { content: 'Hello all' })).body.message;
    await as(owner, 'POST', `${ws}/messages`, { content: 'For Sam', recipientUserId: sam.userId });

    const list = async (person: Person) => (await as(person, 'GET', `${ws}/messages`)).body.messages;
    expect((await list(kim)).map((m: { content: string }) => m.content)).toEqual(['Hello all']);
    expect(await list(sam)).toHaveLength(2);

    await as(sam, 'PATCH', `${ws}/messages/${everyone.id}/read`);
    expect((await list(sam)).find((m: { id: string }) => m.id === everyone.id).isRead).toBe(true);
    expect((await list(kim))[0].isRead).toBe(false);
  });

  it('refuses dependency loops and starting before dependencies are done', async () => {
    const first = await addTask({ title: 'First' });
    const second = await addTask({ title: 'Second', dependencyTaskIds: [first.id] });
    const loop = await as(owner, 'PATCH', `${ws}/tasks/${first.id}`, { dependencyTaskIds: [second.id] });
    expect(loop.body.error.code).toBe('DEPENDENCY_CYCLE');
    const early = await as(owner, 'PATCH', `${ws}/tasks/${second.id}/status`, { status: 'In Progress' });
    expect(early.body.error.code).toBe('DEPENDENCIES_INCOMPLETE');
  });

  it('moves the task, its files and both agents on a handoff', async () => {
    const [ada, grace] = [await connect('Ada'), await connect('Grace')];
    const task = await addTask({ assignedAgentId: ada.id });
    await mcp(ada.key, 'update_task_status', { taskId: task.id, status: 'In Progress' });
    expect((await mcp(ada.key, 'claim_file', { projectId, path: 'a.ts', taskId: task.id })).failed).toBe(false);
    const refused = await mcp(grace.key, 'claim_file', { projectId, path: './a.ts' });
    expect(refused.data.code).toBe('FILE_CLAIM_CONFLICT');

    const { data } = await mcp(ada.key, 'create_handoff', {
      taskId: task.id, toAgentId: grace.id, summary: 'Half done', workCompleted: 'The first half',
    });
    const moved = (await as(owner, 'GET', `${ws}/tasks/${task.id}`)).body;
    expect(moved.task).toMatchObject({ assignedAgentId: grace.id, status: 'Claimed' });
    const past = api.db.all<{ status: string }>(
      'SELECT status FROM task_assignments WHERE task_id = ? AND agent_id = ?', task.id, ada.id
    );
    expect(past.map((row) => row.status)).toEqual(['transferred']);
    expect((await mcp(grace.key, 'claim_file', { projectId, path: 'a.ts', taskId: task.id })).failed).toBe(false);

    const url = `${ws}/handoffs/${data.handoff.id}/acknowledge`;
    expect((await as(owner, 'POST', url)).body.handoff.status).toBe('acknowledged');
  });

  it('completes a blocked task through MCP and tells everyone about blockers', async () => {
    const ada = await connect('Ada');
    const task = await addTask({ assignedAgentId: ada.id });
    await mcp(ada.key, 'update_task_status', { taskId: task.id, status: 'In Progress' });
    await mcp(ada.key, 'report_blocker', { taskId: task.id, blockerDescription: 'No access' });
    const { messages } = (await as(owner, 'GET', `${ws}/messages`)).body;
    expect(messages.at(-1).content).toContain('No access');
    const done = await mcp(ada.key, 'submit_task_completion', { taskId: task.id, summary: 'Sorted' });
    expect(done.data.task.status).toBe('Completed');
  });

  it('only answers MCP clients that prove which agent they are', async () => {
    const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
    expect((await api.call('POST', '/api/mcp', { body: ping })).status).toBe(401);
    const [ada, grace] = [await connect('Ada'), await connect('Grace')];
    const posing = await mcp(ada.key, 'send_agent_message', { senderAgentId: grace.id, content: 'hi' });
    expect(posing.data.error).toContain('Cannot impersonate another agent');
    const bad = await mcp(ada.key, 'claim_file', { projectId });
    expect(bad.data.code).toBe('INVALID_INPUT');

    // A reply with Content-Length is broken by some security tools, see chunkedReplies.
    const raw = await fetch(`${api.baseUrl}/api/mcp`, { method: 'POST' });
    expect(raw.headers.get('content-length')).toBeNull();

    const headers = { Authorization: `Bearer ${ada.key}` };
    const silent = await api.call('POST', '/api/mcp', {
      headers, body: { jsonrpc: '2.0', method: 'notifications/initialized' },
    });
    expect(silent).toMatchObject({ status: 202, body: null });
    const hello = await api.call('POST', '/api/mcp', {
      headers, body: { ...ping, method: 'initialize', params: { protocolVersion: '2024-11-05' } },
    });
    expect(hello.body.result.protocolVersion).toBe('2024-11-05');
  });

  it('keeps an owner in every workspace and lets members leave', async () => {
    const sam = await join('Sam', 'Viewer');
    expect((await as(owner, 'DELETE', `${ws}/members/${owner.userId}`)).status).toBeGreaterThanOrEqual(400);
    expect((await as(sam, 'POST', `${ws}/tasks`, { projectId, title: 'No' })).status).toBe(403);
    expect((await as(sam, 'DELETE', `${ws}/members/${sam.userId}`)).status).toBe(200);
    expect((await as(sam, 'GET', `${ws}/projects`)).status).toBe(403);
  });

  it('makes an archived workspace read-only', async () => {
    expect((await as(owner, 'PATCH', ws, { status: 'archived' })).status).toBe(200);
    expect((await as(owner, 'GET', `${ws}/projects`)).status).toBe(200);
    const res = await as(owner, 'POST', `${ws}/projects`, { name: 'Late' });
    expect(res.body.error.code).toBe('WORKSPACE_ARCHIVED');
  });

  it('counts the dashboard from what is really there', async () => {
    const ada = await connect('Ada');
    const first = await addTask({ title: 'First', assignedAgentId: ada.id });
    await addTask({ title: 'Second', dependencyTaskIds: [first.id] });
    await mcp(ada.key, 'create_handoff', { taskId: first.id, summary: 'Over to you', workCompleted: 'Some' });
    const { metrics, coordinationIssues } = (await as(owner, 'GET', `${ws}/dashboard`)).body;
    expect(metrics).toMatchObject({ totalTasksCount: 2, blockedTasksCount: 1, pendingHandoffsCount: 1 });
    expect(coordinationIssues.map((issue: { type: string }) => issue.type)).toEqual(['task_blocked', 'pending_handoff']);
  });

  it('runs the two-agent walk-through more than once and leaves no keys behind', async () => {
    for (let i = 0; i < 2; i += 1) {
      const res = await as(owner, 'POST', `${ws}/demo/run-scenario`);
      expect(res.body).toMatchObject({ completed: true });
      expect(res.body.steps).toHaveLength(7);
    }
    expect((await as(owner, 'GET', `${ws}/agents`)).body.agents).toHaveLength(2);
    expect((await as(owner, 'GET', `${ws}/api-keys`)).body.apiKeys).toEqual([]);
  });

  it('refuses other websites and other host names', async () => {
    const foreign = await api.call('GET', '/api/health', { headers: { Origin: 'https://evil.example' } });
    expect(foreign.status).toBe(403);
    const rebound = await new Promise<number>((resolve) => {
      http.get(`${api.baseUrl}/api/health`, { headers: { Host: 'evil.example' } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
    });
    expect(rebound).toBe(403);
  });

  it('does not take session tokens from the address, and answers broken requests properly', async () => {
    expect((await api.call('GET', `${ws}/projects?token=${owner.token}`)).status).toBe(401);
    const res = await fetch(`${api.baseUrl}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken',
    });
    expect(res.status).toBe(400);
    expect((await api.call('GET', '/api/nothing-here')).status).toBe(404);
  });

  it('changes a password and signs out the other sessions', async () => {
    const other = await api.call('POST', '/api/auth/login', { body: { email: owner.email, password: 'a-long-password-1' } });
    const change = (currentPassword: string) =>
      as(owner, 'POST', '/api/auth/password', { currentPassword, newPassword: 'another-password-2' });
    expect((await change('wrong')).status).toBeGreaterThanOrEqual(400);
    expect((await change('a-long-password-1')).status).toBe(200);
    expect((await api.call('GET', '/api/auth/me', { token: other.body.sessionToken })).status).toBe(401);
    expect((await as(owner, 'GET', '/api/auth/me')).status).toBe(200);
  });

  it('signs the desktop window in only with its own token', async () => {
    process.env.DEVRELAY_DESKTOP_TOKEN = DESKTOP_TOKEN;
    try {
      expect((await api.call('POST', '/api/auth/desktop-bootstrap')).status).toBeGreaterThanOrEqual(401);
      const res = await api.call('POST', '/api/auth/desktop-bootstrap', { headers: { 'x-devrelay-desktop': DESKTOP_TOKEN } });
      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(owner.userId);
    } finally {
      delete process.env.DEVRELAY_DESKTOP_TOKEN;
    }
  });
});
