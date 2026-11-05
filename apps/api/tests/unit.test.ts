import { beforeEach, afterEach, describe, expect, it } from 'vitest';
import { AppDatabase } from '../src/db/database';
import { runMigrations } from '../src/db/migrator';
import { AuthService } from '../src/services/auth-service';
import { WorkspaceService } from '../src/services/workspace-service';
import { ProjectService } from '../src/services/project-service';
import { AgentService } from '../src/services/agent-service';
import { TaskService } from '../src/services/task-service';
import { FileClaimService } from '../src/services/file-claim-service';
import { CoordinationService } from '../src/services/coordination-service';
import { normalizeProjectFilePath, validateWorkspaceDirectory, isLoopbackAddress } from '../src/utils/paths';
import { isValidTaskStatusTransition } from '../src/validation/schemas';
import { redactObject, redactString } from '../src/utils/logger';
import { redactSensitiveText } from '../src/providers/provider-registry';
import { DevRelayMcpServer } from '../src/mcp/mcp-server';
import { AppError } from '../src/utils/errors';

describe('DevRelay Unit Tests — Domain Logic, Security, & Isolation', () => {
  let db: AppDatabase;
  let authService: AuthService;
  let workspaceService: WorkspaceService;
  let projectService: ProjectService;
  let agentService: AgentService;
  let taskService: TaskService;
  let fileClaimService: FileClaimService;
  let coordService: CoordinationService;

  beforeEach(() => {
    db = new AppDatabase(':memory:');
    runMigrations(db);
    authService = new AuthService(db);
    workspaceService = new WorkspaceService(db);
    projectService = new ProjectService(db);
    agentService = new AgentService(db);
    taskService = new TaskService(db);
    fileClaimService = new FileClaimService(db);
    coordService = new CoordinationService(db);
  });

  afterEach(() => {
    db.close();
  });

  it('normalizes valid relative project file paths and rejects traversal/invalid paths', () => {
    expect(normalizeProjectFilePath('src/api/users.ts')).toBe('src/api/users.ts');
    expect(normalizeProjectFilePath('./src\\api//./users.ts')).toBe('src/api/users.ts');
    expect(normalizeProjectFilePath('  packages/agent-client/src/index.ts  ')).toBe(
      'packages/agent-client/src/index.ts'
    );

    expect(() => normalizeProjectFilePath('../secrets.env')).toThrowError(AppError);
    expect(() => normalizeProjectFilePath('src/../../etc/passwd')).toThrowError(AppError);
    expect(() => normalizeProjectFilePath('/etc/passwd')).toThrowError(AppError);
    expect(() => normalizeProjectFilePath('C:\\Windows\\System32\\cmd.exe')).toThrowError(AppError);
    expect(() => normalizeProjectFilePath('src/api/users.ts\0.jpg')).toThrowError(AppError);
    expect(() => normalizeProjectFilePath('   ')).toThrowError(AppError);
  });

  it('validates task state transitions deterministically', () => {
    expect(isValidTaskStatusTransition('Backlog', 'Ready')).toBe(true);
    expect(isValidTaskStatusTransition('Ready', 'Claimed')).toBe(true);
    expect(isValidTaskStatusTransition('Claimed', 'In Progress')).toBe(true);
    expect(isValidTaskStatusTransition('In Progress', 'In Review')).toBe(true);
    expect(isValidTaskStatusTransition('In Review', 'Completed')).toBe(true);

    // Invalid transitions
    expect(isValidTaskStatusTransition('Backlog', 'Completed')).toBe(false);
    expect(isValidTaskStatusTransition('Cancelled', 'Completed')).toBe(false);
    expect(isValidTaskStatusTransition('Completed', 'Backlog')).toBe(false);

    const owner = authService.register({
      email: 'owner@test.dev',
      name: 'Owner User',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;
    const proj = projectService.createProject(wsId, owner.user.id, { name: 'Core API' });
    const task = taskService.createTask(
      wsId,
      { userId: owner.user.id },
      {
        projectId: proj.id,
        title: 'Build endpoint',
        status: 'Backlog',
      }
    );

    expect(() =>
      taskService.transitionStatus(wsId, task.id, { userId: owner.user.id }, 'Completed')
    ).toThrowError(/Cannot transition task status from "Backlog" to "Completed"/);
  });

  it('enforces exclusive task assignment rules unless allowSharedAssignment is enabled', () => {
    const owner = authService.register({
      email: 'lead@test.dev',
      name: 'Lead Dev',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;
    const proj = projectService.createProject(wsId, owner.user.id, { name: 'Service' });

    const { agent: alpha } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Agent Alpha',
    });
    const { agent: beta } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Agent Beta',
    });

    const exclusiveTask = taskService.createTask(
      wsId,
      { userId: owner.user.id },
      {
        projectId: proj.id,
        title: 'Exclusive Task',
        allowSharedAssignment: false,
      }
    );

    const claimedByAlpha = taskService.claimTask(wsId, exclusiveTask.id, alpha.id);
    expect(claimedByAlpha.assignedAgentId).toBe(alpha.id);
    expect(claimedByAlpha.status).toBe('Claimed');

    // Beta cannot claim the exclusive task already claimed by Alpha
    expect(() => taskService.claimTask(wsId, exclusiveTask.id, beta.id)).toThrowError(
      /already exclusively assigned/
    );

    // Shared assignment task allows Beta to collaborate
    const sharedTask = taskService.createTask(
      wsId,
      { userId: owner.user.id },
      {
        projectId: proj.id,
        title: 'Shared Task',
        allowSharedAssignment: true,
      }
    );
    taskService.claimTask(wsId, sharedTask.id, alpha.id);
    const sharedClaimByBeta = taskService.claimTask(wsId, sharedTask.id, beta.id, {
      role: 'collaborator',
    });
    expect(sharedClaimByBeta.assignments.length).toBe(2);
  });

  it('detects stale agent heartbeats and marks agents Offline after workspace timeout', () => {
    const owner = authService.register({
      email: 'heartbeat@test.dev',
      name: 'Heartbeat Tester',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;

    // Set heartbeat timeout to 30 seconds
    workspaceService.updateWorkspace(wsId, owner.user.id, {
      heartbeatTimeoutSeconds: 30,
    });

    const { keyRow } = agentService.verifyApiKey(
      agentService.createApiKey(wsId, owner.user.id, { name: 'Runner Key' }).rawApiKey
    );

    const registered = agentService.registerExternalAgent(keyRow, {
      displayName: 'Heartbeat Agent',
      status: 'Working',
    });
    expect(registered.status).toBe('Working');

    // Simulate time 45 seconds in the future (> 30s timeout)
    const futureIso = new Date(Date.now() + 45_000).toISOString();
    const staleAgents = agentService.sweepStaleAgents(futureIso);

    expect(staleAgents.length).toBe(1);
    expect(staleAgents[0].id).toBe(registered.id);
    expect(staleAgents[0].status).toBe('Offline');
  });

  it('handles file claim creation, idempotent renewal, release, and conflict prevention', () => {
    const owner = authService.register({
      email: 'claims@test.dev',
      name: 'Claims Tester',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;
    const proj = projectService.createProject(wsId, owner.user.id, { name: 'Repo' });
    const { agent: alpha } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Alpha',
    });
    const { agent: beta } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Beta',
    });

    const first = fileClaimService.claimFile(wsId, alpha.id, {
      projectId: proj.id,
      path: './src\\api/users.ts',
      reason: 'Initial edit',
      leaseSeconds: 300,
    });
    expect(first.granted).toBe(true);
    expect(first.renewed).toBe(false);
    expect(first.claim.filePath).toBe('src/api/users.ts');

    // Duplicate claim by the same agent renews the lease idempotently
    const sameAgentRepeat = fileClaimService.claimFile(wsId, alpha.id, {
      projectId: proj.id,
      path: 'src/api/users.ts',
      leaseSeconds: 600,
    });
    expect(sameAgentRepeat.granted).toBe(true);
    expect(sameAgentRepeat.renewed).toBe(true);
    expect(sameAgentRepeat.claim.id).toBe(first.claim.id);

    // Conflicting claim by Beta is rejected with 409 FILE_CLAIM_CONFLICT
    expect(() =>
      fileClaimService.claimFile(wsId, beta.id, {
        projectId: proj.id,
        path: 'src/api/users.ts',
      })
    ).toThrowError(/already claimed by Alpha/);

    // Beta cannot release Alpha's claim
    expect(() =>
      fileClaimService.releaseClaim(wsId, first.claim.id, { agentId: beta.id })
    ).toThrowError(/Only the owning agent/);

    // Alpha releases the claim
    const released = fileClaimService.releaseClaim(wsId, first.claim.id, { agentId: alpha.id });
    expect(released.status).toBe('released');

    // Now Beta can claim the file
    const betaClaim = fileClaimService.claimFile(wsId, beta.id, {
      projectId: proj.id,
      path: 'src/api/users.ts',
    });
    expect(betaClaim.granted).toBe(true);
    expect(betaClaim.claim.agentId).toBe(beta.id);
  });

  it('preserves historical handoff versions when newer handoffs are submitted', () => {
    const owner = authService.register({
      email: 'handoff@test.dev',
      name: 'Handoff Dev',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;
    const proj = projectService.createProject(wsId, owner.user.id, { name: 'App' });
    const { agent: alpha } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Alpha',
    });
    const { agent: beta } = agentService.createAgentFromWorkspace(wsId, owner.user.id, {
      displayName: 'Beta',
    });
    const task = taskService.createTask(
      wsId,
      { userId: owner.user.id },
      { projectId: proj.id, title: 'Feature X', assignedAgentId: alpha.id }
    );

    const h1 = coordService.createHandoff(wsId, task.id, alpha.id, {
      toAgentId: beta.id,
      summary: 'First pass complete',
      workCompleted: 'Built schema',
      filesModified: ['src/schema.ts'],
    });
    expect(h1.version).toBe(1);
    expect(h1.status).toBe('pending');

    const h2 = coordService.createHandoff(wsId, task.id, beta.id, {
      toAgentId: alpha.id,
      summary: 'Second pass complete',
      workCompleted: 'Added endpoints',
      filesModified: ['src/routes.ts'],
    });
    expect(h2.version).toBe(2);
    expect(h2.status).toBe('pending');

    const allHandoffs = coordService.listHandoffs(wsId, { userId: owner.user.id }, { taskId: task.id });
    expect(allHandoffs.length).toBe(2);
    const v1Record = allHandoffs.find((h) => h.version === 1)!;
    expect(v1Record.status).toBe('superseded');
    expect(v1Record.summary).toBe('First pass complete');
  });

  it('enforces role-based authorization and strict workspace isolation', () => {
    const userA = authService.register({
      email: 'usera@test.dev',
      name: 'User A',
      password: 'Password123!',
    });
    const userB = authService.register({
      email: 'userb@test.dev',
      name: 'User B',
      password: 'Password123!',
    });

    const wsA = userA.workspaces[0].id;
    const projA = projectService.createProject(wsA, userA.user.id, { name: 'Secret Project A' });

    // User B is not a member of wsA -> 403 FORBIDDEN
    expect(() => projectService.listProjects(wsA, userB.user.id)).toThrowError(
      /do not have access to this workspace/
    );
    expect(() =>
      projectService.getProjectDetails(wsA, projA.id, userB.user.id)
    ).toThrowError(/do not have access/);

    // Add User B as a Viewer to wsA
    workspaceService.addMember(wsA, userA.user.id, {
      email: 'userb@test.dev',
      role: 'Viewer',
    });

    // Viewer can read projects
    const visibleProjects = projectService.listProjects(wsA, userB.user.id);
    expect(visibleProjects.length).toBe(1);

    // Viewer cannot create projects or tasks -> 403 FORBIDDEN
    expect(() =>
      projectService.createProject(wsA, userB.user.id, { name: 'Unauthorized Project' })
    ).toThrowError(/requires at least Member permissions/);
  });

  it('verifies API keys securely, enforces revocation, and redacts secrets from logs', () => {
    const owner = authService.register({
      email: 'sec@test.dev',
      name: 'Sec Admin',
      password: 'Password123!',
    });
    const wsId = owner.workspaces[0].id;

    const created = agentService.createApiKey(wsId, owner.user.id, { name: 'Prod Key' });
    expect(created.rawApiKey.startsWith('dvr_live_')).toBe(true);

    // Verify valid key
    const verified = agentService.verifyApiKey(created.rawApiKey);
    expect(verified.keyRow.id).toBe(created.apiKey.id);

    // Revoke key and verify rejection
    agentService.revokeApiKey(wsId, created.apiKey.id, owner.user.id);
    expect(() => agentService.verifyApiKey(created.rawApiKey)).toThrowError(
      /Invalid, expired, or revoked Agent API key/
    );

    // Verify secret redaction
    const redactedText = redactString(`Key=${created.rawApiKey} Bearer secretToken123`);
    expect(redactedText).not.toContain(created.rawApiKey);
    expect(redactedText).toContain('[REDACTED_SECRET]');

    const redactedObj = redactObject({
      apiKey: created.rawApiKey,
      password: 'Password123!',
      nested: { authorization: 'Bearer abcdef123456' },
      safeField: 'hello',
    }) as Record<string, unknown>;
    expect(redactedObj.apiKey).toBe('[REDACTED]');
    expect(redactedObj.password).toBe('[REDACTED]');
    expect(redactedObj.safeField).toBe('hello');

    // Verify provider/execution output redaction covers OpenAI, GitHub, Google, and DevRelay keys
    const sampleOutput =
      'OPENAI=sk-proj-1234567890abcdefghijkl GH=ghp_1234567890abcdefghijkl123456 SESSION=dvrs_abcdef1234567890';
    const redactedExecOutput = redactSensitiveText(sampleOutput);
    expect(redactedExecOutput).toContain('sk-[REDACTED]');
    expect(redactedExecOutput).toContain('ghp_[REDACTED]');
    expect(redactedExecOutput).toContain('dvrs_[REDACTED]');
  });

  it('validates workspace directories against root drives and system folders, and enforces MCP workspace/agent isolation', () => {
    expect(validateWorkspaceDirectory(process.cwd())).toBeTruthy();
    expect(() => validateWorkspaceDirectory('')).toThrowError(AppError);
    expect(() => validateWorkspaceDirectory('path/with\0null')).toThrowError(AppError);

    if (process.platform === 'win32') {
      expect(() => validateWorkspaceDirectory('C:\\')).toThrowError(AppError);
      expect(() => validateWorkspaceDirectory('C:\\Windows')).toThrowError(AppError);
      expect(() => validateWorkspaceDirectory('C:\\Windows\\System32')).toThrowError(AppError);
    } else {
      expect(() => validateWorkspaceDirectory('/')).toThrowError(AppError);
      expect(() => validateWorkspaceDirectory('/etc')).toThrowError(AppError);
    }

    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.50')).toBe(false);

    // MCP workspace & agent identity isolation
    const userA = authService.register({
      email: 'mcpA@test.dev',
      name: 'MCP Owner A',
      password: 'Password123!',
    });
    const userB = authService.register({
      email: 'mcpB@test.dev',
      name: 'MCP Owner B',
      password: 'Password123!',
    });
    const wsA = userA.workspaces[0].id;
    const wsB = userB.workspaces[0].id;

    const mcpServer = new DevRelayMcpServer(db);

    // Cross-workspace access must be blocked
    expect(() =>
      mcpServer.executeTool(
        'get_assigned_tasks',
        { workspaceId: wsB },
        { workspaceId: wsA, agentId: 'agt_bound_1' }
      )
    ).toThrowError(/Cross-workspace access is not permitted/);

    // Impersonating another agent in an agent-bound session must be blocked
    expect(() =>
      mcpServer.executeTool(
        'send_agent_message',
        { senderAgentId: 'agt_other_999', content: 'spoofed' },
        { workspaceId: wsA, agentId: 'agt_bound_1' }
      )
    ).toThrowError(/Cannot impersonate another agent/);
  });
});
