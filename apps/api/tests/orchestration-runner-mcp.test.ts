import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppDatabase, setDb } from '../src/db/database';
import { runMigrations } from '../src/db/migrator';
import { createApp } from '../src/app';
import { DevRelayMcpServer } from '../src/mcp/mcp-server';
import { DESKTOP_TOKEN, FAKE_CLI } from './helpers';

// Set DEVRELAY_TEST_REAL_CLI=1 to use the installed CLIs. The last test then spends real quota.
const USE_REAL_CLI = process.env.DEVRELAY_TEST_REAL_CLI === '1';

describe('DevRelay Desktop v2.0 — Providers, MCP Server & Real CLI Execution Tests', () => {
  let db: AppDatabase;
  let server: http.Server;
  let baseUrl: string;
  let tempWorkspaceDir: string;

  async function apiCall(
    method: string,
    urlPath: string,
    options?: { token?: string; body?: unknown; desktop?: boolean }
  ): Promise<{ status: number; body: any }> {
    const headers: Record<string, string> = {};
    if (options?.token) {
      headers.Authorization = `Bearer ${options.token}`;
    }
    if (options?.desktop) headers['x-devrelay-desktop'] = DESKTOP_TOKEN;
    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(`${baseUrl}${urlPath}`, {
      method,
      headers,
      body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const body = await res.json().catch(() => ({}));
    return { status: res.status, body };
  }

  beforeEach(async () => {
    process.env.DEVRELAY_DESKTOP_TOKEN = DESKTOP_TOKEN;
    if (!USE_REAL_CLI) {
      process.env.AGY_CLI_PATH = FAKE_CLI;
      process.env.CODEX_CLI_PATH = FAKE_CLI;
    }
    db = new AppDatabase(':memory:');
    runMigrations(db);
    setDb(db);
    const expressApp = createApp();
    server = await new Promise<http.Server>((resolve) => {
      const s = expressApp.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
    tempWorkspaceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'devrelay-test-ws-'));
  });

  afterEach(async () => {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    setDb(null);
    db.close();
    for (const name of ['DEVRELAY_DESKTOP_TOKEN', 'AGY_CLI_PATH', 'CODEX_CLI_PATH']) delete process.env[name];
    try {
      fs.rmSync(tempWorkspaceDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors on Windows
    }
  });

  it('bootstraps local desktop session and detects the CLI providers', async () => {
    const bootRes = await apiCall('POST', '/api/auth/desktop-bootstrap', { desktop: true });
    expect(bootRes.status).toBe(200);
    expect(bootRes.body.sessionToken).toBeDefined();
    expect(bootRes.body.workspaces.length).toBeGreaterThan(0);

    const token = bootRes.body.sessionToken as string;
    const wsId = bootRes.body.workspaces[0].id as string;

    // Verify /api/desktop/runtime requires user authentication
    const unauthRuntimeRes = await apiCall('GET', '/api/desktop/runtime');
    expect(unauthRuntimeRes.status).toBe(401);

    const authRuntimeRes = await apiCall('GET', '/api/desktop/runtime', { token });
    expect(authRuntimeRes.status).toBe(200);
    expect(authRuntimeRes.body.appVersion).toBe('2.1.2');

    const provRes = await apiCall('GET', `/api/workspaces/${wsId}/providers`, { token });
    expect(provRes.status).toBe(200);
    expect(Array.isArray(provRes.body.providers)).toBe(true);
    expect(provRes.body.providers.length).toBe(2);

    const agy = provRes.body.providers.find(
      (p: { id: string }) => p.id === 'google-antigravity-cli'
    );
    const codex = provRes.body.providers.find(
      (p: { id: string }) => p.id === 'openai-codex-cli'
    );

    expect(agy).toBeDefined();
    expect(codex).toBeDefined();

    // Verify provider verification endpoint records history
    const verifyRes = await apiCall(
      'POST',
      `/api/workspaces/${wsId}/providers/google-antigravity-cli/verify`,
      { token }
    );
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.provider.id).toBe('google-antigravity-cli');
    expect(Array.isArray(verifyRes.body.history)).toBe(true);
    expect(verifyRes.body.history.length).toBeGreaterThan(0);
  }, 45000);

  it('exposes all 13 required DevRelay MCP tools over JSON-RPC 2.0 and records MCP audit logs', async () => {
    const bootRes = await apiCall('POST', '/api/auth/desktop-bootstrap', { desktop: true });
    const token = bootRes.body.sessionToken as string;
    const wsId = bootRes.body.workspaces[0].id as string;

    // Create a project, agent, and task
    const projRes = await apiCall('POST', `/api/workspaces/${wsId}/projects`, {
      token,
      body: {
        name: 'MCP Test Repo',
        description: 'Testing all 13 MCP tools',
        workspacePath: tempWorkspaceDir,
        techTags: ['TypeScript', 'MCP'],
      },
    });
    expect(projRes.status).toBe(201);
    const projectId = projRes.body.project.id as string;

    const agentRes = await apiCall('POST', `/api/workspaces/${wsId}/agents`, {
      token,
      body: {
        displayName: 'Antigravity MCP Tester',
        agentType: 'antigravity',
        providerId: 'google-antigravity-cli',
        roleDescription: 'Full-stack coding agent',
        projectId,
        capabilities: ['typescript', 'mcp'],
      },
    });
    expect(agentRes.status).toBe(201);
    const agentId = agentRes.body.agent.id as string;

    const taskRes = await apiCall('POST', `/api/workspaces/${wsId}/tasks`, {
      token,
      body: {
        projectId,
        title: 'Implement MCP Coordination Client',
        description: 'Ensure all 13 MCP tools work seamlessly',
        acceptanceCriteria: ['All 13 tools execute and record audit logs'],
        instructions: 'Claim src/mcp-client.ts before editing',
        relevantFiles: ['src/mcp-client.ts'],
        priority: 'High',
        assignedAgentId: agentId,
      },
    });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.task.id as string;

    // 1. JSON-RPC 2.0 protocol verification (initialize & tools/list)
    const mcpServer = new DevRelayMcpServer(db);
    const initRpc = mcpServer.handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          clientInfo: { name: 'vitest-mcp-client', version: '1.0.0' },
        },
      },
      { workspaceId: wsId, agentId }
    ) as { result: { serverInfo: { name: string } } };
    expect(initRpc.result.serverInfo.name).toBe('devrelay-mcp-server');

    const listRpc = mcpServer.handleJsonRpcRequest(
      {
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/list',
      },
      { workspaceId: wsId, agentId }
    ) as { result: { tools: Array<{ name: string }> } };
    const toolNames = listRpc.result.tools.map((t) => t.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        'get_task_context',
        'get_project_context',
        'get_assigned_tasks',
        'update_task_status',
        'claim_file',
        'renew_file_claim',
        'release_file_claim',
        'get_active_file_claims',
        'send_agent_message',
        'get_agent_messages',
        'create_handoff',
        'submit_task_completion',
        'report_blocker',
      ])
    );
    expect(toolNames.length).toBe(13);

    // 2. Execute MCP tools over HTTP (/api/workspaces/:wsId/mcp/call-tool) & JSON-RPC
    const getTaskCtxRes = await apiCall('POST', `/api/workspaces/${wsId}/mcp/call-tool`, {
      token,
      body: {
        toolName: 'get_task_context',
        agentId,
        arguments: { workspaceId: wsId, taskId },
      },
    });
    expect(getTaskCtxRes.status).toBe(200);
    expect(getTaskCtxRes.body.result.task.id).toBe(taskId);

    // Claim file via MCP
    const claimRes = await apiCall('POST', `/api/workspaces/${wsId}/mcp/call-tool`, {
      token,
      body: {
        toolName: 'claim_file',
        agentId,
        arguments: {
          workspaceId: wsId,
          projectId,
          taskId,
          agentId,
          path: 'src/mcp-client.ts',
          reason: 'Implementing MCP client',
        },
      },
    });
    expect(claimRes.status).toBe(200);
    const claimId = claimRes.body.result.claim.id as string;
    expect(claimId).toBeDefined();

    // Renew file claim via MCP
    const renewRes = await apiCall('POST', `/api/workspaces/${wsId}/mcp/call-tool`, {
      token,
      body: {
        toolName: 'renew_file_claim',
        agentId,
        arguments: {
          workspaceId: wsId,
          claimId,
          agentId,
          leaseSeconds: 900,
        },
      },
    });
    expect(renewRes.status).toBe(200);
    expect(renewRes.body.result.claim.id).toBe(claimId);

    // Send agent message via MCP
    const msgRes = await apiCall('POST', `/api/workspaces/${wsId}/mcp/call-tool`, {
      token,
      body: {
        toolName: 'send_agent_message',
        agentId,
        arguments: {
          workspaceId: wsId,
          projectId,
          taskId,
          senderAgentId: agentId,
          messageType: 'task',
          content: 'Adopted JSON-RPC 2.0 transport for MCP tools.',
        },
      },
    });
    expect(msgRes.status).toBe(200);
    expect(msgRes.body.result.message.id).toBeDefined();

    // Submit task completion via MCP
    const completeRes = await apiCall('POST', `/api/workspaces/${wsId}/mcp/call-tool`, {
      token,
      body: {
        toolName: 'submit_task_completion',
        agentId,
        arguments: {
          workspaceId: wsId,
          taskId,
          agentId,
          summary: 'Implemented and verified all 13 MCP tools.',
        },
      },
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.result.completed).toBe(true);

    // Verify MCP audit logs are recorded and returned
    expect(Array.isArray(completeRes.body.auditLogs)).toBe(true);
    expect(completeRes.body.auditLogs.length).toBeGreaterThanOrEqual(5);
    const persistedLogs = mcpServer.listAuditLogs(wsId, 40);
    expect(persistedLogs.length).toBeGreaterThanOrEqual(5);
  });

  it.runIf(USE_REAL_CLI)('executes a real Google Antigravity CLI process and/or captures real CLI execution streams, file claims, and diffs', async () => {
    const bootRes = await apiCall('POST', '/api/auth/desktop-bootstrap', { desktop: true });
    const token = bootRes.body.sessionToken as string;
    const wsId = bootRes.body.workspaces[0].id as string;

    // Seed a file inside tempWorkspaceDir
    const sampleFilePath = path.join(tempWorkspaceDir, 'hello.txt');
    fs.writeFileSync(sampleFilePath, 'Initial content\n', 'utf-8');

    const projRes = await apiCall('POST', `/api/workspaces/${wsId}/projects`, {
      token,
      body: {
        name: 'Real Execution Project',
        description: 'Live CLI process test project',
        workspacePath: tempWorkspaceDir,
        techTags: ['TypeScript'],
      },
    });
    const projectId = projRes.body.project.id as string;

    const agentRes = await apiCall('POST', `/api/workspaces/${wsId}/agents`, {
      token,
      body: {
        displayName: 'Antigravity Runner Agent',
        agentType: 'antigravity',
        providerId: 'google-antigravity-cli',
        roleDescription: 'Real CLI Runner Agent',
        projectId,
        capabilities: ['typescript'],
      },
    });
    const agentId = agentRes.body.agent.id as string;

    const taskRes = await apiCall('POST', `/api/workspaces/${wsId}/tasks`, {
      token,
      body: {
        projectId,
        title: 'Reply with READY confirmation',
        description: 'Confirm task context receipt in one short sentence without editing files.',
        acceptanceCriteria: ['Outputs a short confirmation response.'],
        relevantFiles: ['hello.txt'],
        priority: 'Medium',
        assignedAgentId: agentId,
      },
    });
    const taskId = taskRes.body.task.id as string;

    const startRes = await apiCall('POST', `/api/workspaces/${wsId}/executions`, {
      token,
      body: {
        projectId,
        taskId,
        agentId,
        providerId: 'google-antigravity-cli',
        workingDirectory: tempWorkspaceDir,
        permissions: {
          mode: 'accept-edits',
          sandbox: true,
          autoClaimFiles: true,
          timeoutSeconds: 30,
        },
      },
    });

    expect(startRes.status).toBe(201);
    const executionId = startRes.body.execution.id as string;
    expect(executionId).toBeDefined();

    // Verify automatic file claim was created for hello.txt
    const claimsRes = await apiCall(
      'GET',
      `/api/workspaces/${wsId}/file-claims?status=active`,
      { token }
    );
    expect(
      claimsRes.body.claims.some(
        (c: { filePath: string; agentId: string }) =>
          c.filePath === 'hello.txt' && c.agentId === agentId
      )
    ).toBe(true);

    // Wait up to 8 seconds for initial CLI output events, then cancel if still running
    let finalExec = startRes.body.execution;
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const detailRes = await apiCall(
        'GET',
        `/api/workspaces/${wsId}/executions/${executionId}`,
        { token }
      );
      finalExec = detailRes.body.execution;
      if (['completed', 'failed', 'cancelled', 'timed_out'].includes(finalExec.status)) {
        break;
      }
    }

    if (finalExec.status === 'running' || finalExec.status === 'starting') {
      const cancelRes = await apiCall(
        'POST',
        `/api/workspaces/${wsId}/executions/${executionId}/cancel`,
        { token }
      );
      expect(cancelRes.status).toBe(200);
      finalExec = cancelRes.body.execution;
    }

    const detailRes = await apiCall(
      'GET',
      `/api/workspaces/${wsId}/executions/${executionId}`,
      { token }
    );
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.events.length).toBeGreaterThan(0);
  }, 45000);
});
