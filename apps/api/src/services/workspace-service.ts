import { AppDatabase } from '../db/database';
import {
  mapWorkspaceRow,
  WorkspaceDTO,
  WorkspaceRepository,
} from '../repositories/workspace-repository';
import { UserRepository } from '../repositories/user-repository';
import { ProjectRepository, mapProjectRow } from '../repositories/project-repository';
import { AgentRepository, mapAgentRow } from '../repositories/agent-repository';
import { TaskRepository } from '../repositories/task-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import {
  CoordinationRepository,
  mapActivityEventRow,
  mapHandoffRow,
} from '../repositories/coordination-repository';
import { ActivityService } from './activity-service';
import { LocalAgentRunner } from '../runner/local-runner';
import { ProviderRegistryService } from '../providers/provider-registry';
import { WorkspaceRole } from '../validation/schemas';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  Viewer: 1,
  Member: 2,
  Admin: 3,
  Owner: 4,
};

export class WorkspaceService {
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly userRepo: UserRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly agentRepo: AgentRepository;
  private readonly taskRepo: TaskRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.workspaceRepo = new WorkspaceRepository(db);
    this.userRepo = new UserRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.activityService = new ActivityService(db);
  }

  public requireMembership(workspaceId: string, userId: string, minRole: WorkspaceRole = 'Viewer'): WorkspaceRole {
    const ws = this.workspaceRepo.findById(workspaceId);
    if (!ws) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }
    const member = this.workspaceRepo.getMember(workspaceId, userId);
    if (!member) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this workspace.');
    }
    if (ROLE_WEIGHT[member.role] < ROLE_WEIGHT[minRole]) {
      throw new AppError(
        403,
        'FORBIDDEN',
        `This action requires at least ${minRole} permissions in the workspace (your role: ${member.role}).`
      );
    }
    return member.role;
  }

  public listWorkspacesForUser(userId: string): WorkspaceDTO[] {
    return this.workspaceRepo.listForUser(userId).map(mapWorkspaceRow);
  }

  public getWorkspaceForUser(workspaceId: string, userId: string): WorkspaceDTO {
    const role = this.requireMembership(workspaceId, userId, 'Viewer');
    const ws = this.workspaceRepo.findById(workspaceId)!;
    return mapWorkspaceRow({ ...ws, role });
  }

  public createWorkspace(
    userId: string,
    input: {
      name: string;
      description?: string;
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
    }
  ): WorkspaceDTO {
    const nowIso = new Date().toISOString();
    const wsId = newId('ws');
    const slugBase =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'workspace';
    const slug = `${slugBase}-${wsId.slice(-6)}`;

    const created = this.workspaceRepo.createWorkspace(
      {
        id: wsId,
        name: input.name,
        slug,
        description: input.description ?? '',
        status: 'active',
        heartbeat_timeout_seconds: input.heartbeatTimeoutSeconds ?? 60,
        default_claim_lease_seconds: input.defaultClaimLeaseSeconds ?? 1800,
        is_demo: 0,
        created_by: userId,
        created_at: nowIso,
        updated_at: nowIso,
      },
      newId('wsm')
    );

    this.activityService.recordEvent({
      workspaceId: wsId,
      userId,
      eventType: 'workspace.created',
      title: `Created workspace "${input.name}"`,
      description: input.description || 'Workspace initialized.',
    });

    return mapWorkspaceRow({ ...created, role: 'Owner' });
  }

  public updateWorkspace(
    workspaceId: string,
    userId: string,
    updates: {
      name?: string;
      description?: string;
      status?: 'active' | 'archived';
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
    }
  ): WorkspaceDTO {
    const role = this.requireMembership(workspaceId, userId, 'Admin');
    const nowIso = new Date().toISOString();
    const updated = this.workspaceRepo.updateWorkspace(workspaceId, {
      ...updates,
      updatedAt: nowIso,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'workspace.updated',
      title: `Updated workspace settings for "${updated.name}"`,
      description: updates.status ? `Workspace status is now ${updates.status}` : 'Configuration updated.',
    });

    return mapWorkspaceRow({ ...updated, role });
  }

  public deleteWorkspace(workspaceId: string, userId: string): void {
    this.requireMembership(workspaceId, userId, 'Owner');
    this.workspaceRepo.deleteWorkspace(workspaceId);
  }

  public listMembers(workspaceId: string, userId: string) {
    this.requireMembership(workspaceId, userId, 'Viewer');
    return this.workspaceRepo.listMembers(workspaceId).map((m) => ({
      id: m.id,
      workspaceId: m.workspace_id,
      userId: m.user_id,
      role: m.role,
      joinedAt: m.joined_at,
      userName: m.user_name,
      userEmail: m.user_email,
      userAvatarColor: m.user_avatar_color,
    }));
  }

  public addMember(workspaceId: string, actorUserId: string, input: { email: string; role: WorkspaceRole }) {
    const actorRole = this.requireMembership(workspaceId, actorUserId, 'Admin');
    if (input.role === 'Owner' && actorRole !== 'Owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can grant the Owner role.');
    }

    const targetUser = this.userRepo.findByEmail(input.email);
    if (!targetUser) {
      throw new AppError(404, 'NOT_FOUND', `No registered user found with email "${input.email}".`);
    }

    const existing = this.workspaceRepo.getMember(workspaceId, targetUser.id);
    if (existing) {
      throw new AppError(409, 'CONFLICT', 'User is already a member of this workspace.');
    }

    const nowIso = new Date().toISOString();
    this.workspaceRepo.addMember({
      id: newId('wsm'),
      workspace_id: workspaceId,
      user_id: targetUser.id,
      role: input.role,
      joined_at: nowIso,
    });

    this.activityService.recordEvent({
      workspaceId,
      userId: actorUserId,
      eventType: 'workspace.member_added',
      title: `Added ${targetUser.name} (${input.role}) to workspace`,
    });

    return this.listMembers(workspaceId, actorUserId);
  }

  public updateMemberRole(
    workspaceId: string,
    actorUserId: string,
    targetUserId: string,
    newRole: WorkspaceRole
  ) {
    const actorRole = this.requireMembership(workspaceId, actorUserId, 'Admin');
    const existingMember = this.workspaceRepo.getMember(workspaceId, targetUserId);
    if (!existingMember) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace member not found.');
    }
    if ((existingMember.role === 'Owner' || newRole === 'Owner') && actorRole !== 'Owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can modify Owner roles.');
    }

    this.workspaceRepo.updateMemberRole(workspaceId, targetUserId, newRole);
    return this.listMembers(workspaceId, actorUserId);
  }

  public removeMember(workspaceId: string, actorUserId: string, targetUserId: string) {
    const actorRole = this.requireMembership(workspaceId, actorUserId, 'Admin');
    const existingMember = this.workspaceRepo.getMember(workspaceId, targetUserId);
    if (!existingMember) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace member not found.');
    }
    if (existingMember.role === 'Owner' && actorRole !== 'Owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can remove an Owner.');
    }

    const allMembers = this.workspaceRepo.listMembers(workspaceId);
    const owners = allMembers.filter((m) => m.role === 'Owner');
    if (existingMember.role === 'Owner' && owners.length <= 1) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Cannot remove the last Owner of a workspace.');
    }

    this.workspaceRepo.removeMember(workspaceId, targetUserId);
    return this.listMembers(workspaceId, actorUserId);
  }

  /**
   * Computes real-time dashboard metrics and coordination issues from actual database state.
   */
  public getDashboardSummary(workspaceId: string, userId: string) {
    this.requireMembership(workspaceId, userId, 'Viewer');
    const nowIso = new Date().toISOString();

    // Ensure stale claims and stale agents are up to date
    this.fileClaimRepo.expireOverdueClaims(nowIso, workspaceId);
    this.agentRepo.findAndMarkStaleAgentsOffline(nowIso);

    const workspace = mapWorkspaceRow(this.workspaceRepo.findById(workspaceId)!);
    const projects = this.projectRepo.listByWorkspace(workspaceId).map(mapProjectRow);
    const agents = this.agentRepo.listByWorkspace(workspaceId).map(mapAgentRow);
    const tasks = this.taskRepo
      .listByWorkspace(workspaceId)
      .map((r) => this.taskRepo.hydrateTaskDTO(r));
    const activeClaims = this.fileClaimRepo
      .listByWorkspace(workspaceId, { status: 'active' })
      .map(mapFileClaimRow);
    const recentActivity = this.coordRepo
      .listActivityEvents(workspaceId, { limit: 25 })
      .map(mapActivityEventRow);
    const recentHandoffs = this.coordRepo
      .listHandoffs(workspaceId)
      .slice(0, 10)
      .map(mapHandoffRow);

    const activeAgents = agents.filter((a) => a.status !== 'Offline');
    const tasksInProgress = tasks.filter((t) =>
      ['Claimed', 'In Progress', 'In Review'].includes(t.status)
    );
    const blockedTasks = tasks.filter(
      (t) => t.status === 'Blocked' || (t.isBlockedByDependencies && t.status !== 'Completed' && t.status !== 'Cancelled')
    );
    const recentlyCompletedTasks = tasks
      .filter((t) => t.status === 'Completed')
      .slice(0, 8);

    // Compute real coordination issues
    const coordinationIssues: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info';
      type: string;
      title: string;
      description: string;
      taskId?: string | null;
      agentId?: string | null;
    }> = [];

    for (const bt of blockedTasks) {
      coordinationIssues.push({
        id: `issue_blocked_${bt.id}`,
        severity: bt.priority === 'Critical' || bt.priority === 'High' ? 'critical' : 'warning',
        type: 'task_blocked',
        title: `Task blocked: ${bt.title}`,
        description: bt.isBlockedByDependencies
          ? `Waiting on ${bt.dependencies.filter((d) => d.dependsOnStatus !== 'Completed').length} incomplete dependency task(s).`
          : `Marked Blocked${bt.assignedAgentName ? ` by ${bt.assignedAgentName}` : ''}.`,
        taskId: bt.id,
        agentId: bt.assignedAgentId,
      });
    }

    for (const task of tasksInProgress) {
      if (task.assignedAgentId && task.assignedAgentStatus === 'Offline') {
        coordinationIssues.push({
          id: `issue_offline_owner_${task.id}`,
          severity: 'warning',
          type: 'offline_agent_task',
          title: `Offline agent holds active task: ${task.title}`,
          description: `${task.assignedAgentName || 'Assigned agent'} is currently Offline while task is ${task.status}.`,
          taskId: task.id,
          agentId: task.assignedAgentId,
        });
      }
    }

    const pendingHandoffs = recentHandoffs.filter((h) => h.status === 'pending');
    for (const ph of pendingHandoffs) {
      coordinationIssues.push({
        id: `issue_pending_handoff_${ph.id}`,
        severity: 'info',
        type: 'pending_handoff',
        title: `Unacknowledged handoff on "${ph.taskTitle || 'Task'}"`,
        description: `Submitted by ${ph.fromAgentName || 'Agent'}${ph.toAgentName ? ` for ${ph.toAgentName}` : ''}: ${ph.summary}`,
        taskId: ph.taskId,
        agentId: ph.toAgentId ?? ph.fromAgentId,
      });
    }

    const conflictEvents = recentActivity.filter((e) => e.eventType === 'file.conflict').slice(0, 3);
    for (const ce of conflictEvents) {
      coordinationIssues.push({
        id: `issue_conflict_${ce.id}`,
        severity: 'warning',
        type: 'file_conflict',
        title: ce.title,
        description: ce.description,
        taskId: ce.taskId,
        agentId: ce.agentId,
      });
    }

    const statusCounts: Record<string, number> = {
      Backlog: 0,
      Ready: 0,
      Claimed: 0,
      'In Progress': 0,
      Blocked: 0,
      'In Review': 0,
      Completed: 0,
      Cancelled: 0,
    };
    for (const t of tasks) {
      statusCounts[t.status] = (statusCounts[t.status] || 0) + 1;
    }

    const runner = new LocalAgentRunner(this.db);
    const providerRegistry = new ProviderRegistryService(this.db);
    const recentExecutions = runner.listExecutions(workspaceId, { limit: 12 });
    const activeExecutions = recentExecutions.filter((e) =>
      ['queued', 'starting', 'running'].includes(e.status)
    );
    const providers = providerRegistry.getCachedProviders();
    const runnerStatus = runner.getRunnerStatus();

    return {
      workspace,
      metrics: {
        totalProjects: projects.length,
        activeAgentsCount: activeAgents.length,
        totalAgentsCount: agents.length,
        activeExecutionsCount: activeExecutions.length,
        tasksInProgressCount: tasksInProgress.length,
        blockedTasksCount: blockedTasks.length,
        activeFileClaimsCount: activeClaims.length,
        completedTasksCount: statusCounts.Completed || 0,
        totalTasksCount: tasks.length,
        pendingHandoffsCount: pendingHandoffs.length,
        statusBreakdown: statusCounts,
      },
      projects,
      activeExecutions,
      recentExecutions,
      providers,
      runner: runnerStatus,
      activeAgents,
      tasksInProgress,
      blockedTasks,
      activeClaims,
      recentlyCompletedTasks,
      recentActivity,
      recentHandoffs,
      coordinationIssues,
    };
  }

  /**
   * Loads a clearly labeled Demo Workspace with sample projects, Demo Agent Alpha & Beta,
   * tasks, an active file claim, and handoff history.
   */
  public loadDemoWorkspace(userId: string): WorkspaceDTO {
    const now = Date.now();
    const iso = (offsetSec: number) => new Date(now + offsetSec * 1000).toISOString();

    const wsId = newId('ws_demo');
    const slug = `demo-showcase-${wsId.slice(-6)}`;
    const proj1Id = newId('prj_demo');
    const proj2Id = newId('prj_demo');
    const alphaId = newId('agt_demo');
    const betaId = newId('agt_demo');

    const task1Id = newId('tsk_demo');
    const task2Id = newId('tsk_demo');
    const task3Id = newId('tsk_demo');
    const task4Id = newId('tsk_demo');
    const task5Id = newId('tsk_demo');

    this.db.transaction(() => {
      // Remove any old demo workspaces for this user first so it stays clean
      this.workspaceRepo.deleteDemoWorkspacesForUser(userId);

      this.workspaceRepo.createWorkspace(
        {
          id: wsId,
          name: '[DEMO] DevRelay Showcase Workspace',
          slug,
          description:
            'Demonstration workspace showcasing multi-agent task coordination, exclusive file claims, and structured handoffs.',
          status: 'active',
          heartbeat_timeout_seconds: 300,
          default_claim_lease_seconds: 1800,
          is_demo: 1,
          created_by: userId,
          created_at: iso(-3600),
          updated_at: iso(0),
        },
        newId('wsm')
      );

      this.projectRepo.createProject({
        id: proj1Id,
        workspace_id: wsId,
        name: 'Portfolio & Identity Service',
        description:
          'Core REST API and authentication service coordinated across multiple deterministic Demo Agents.',
        workspace_path: process.cwd(),
        repository_url: 'https://github.com/example/portfolio-identity-service',
        default_branch: 'main',
        tech_tags: JSON.stringify(['TypeScript', 'Node.js', 'SQLite', 'REST API']),
        status: 'active',
        is_demo: 1,
        created_by: userId,
        created_at: iso(-3500),
        updated_at: iso(-100),
      });

      this.projectRepo.createProject({
        id: proj2Id,
        workspace_id: wsId,
        name: 'Realtime Telemetry SDK',
        description: 'Lightweight client package for streaming agent telemetry and lease heartbeats.',
        workspace_path: process.cwd(),
        repository_url: 'https://github.com/example/realtime-telemetry-sdk',
        default_branch: 'main',
        tech_tags: JSON.stringify(['TypeScript', 'SSE', 'SDK']),
        status: 'active',
        is_demo: 1,
        created_by: userId,
        created_at: iso(-3400),
        updated_at: iso(-200),
      });

      this.agentRepo.createAgent({
        id: alphaId,
        workspace_id: wsId,
        project_id: proj1Id,
        display_name: 'Demo Agent Alpha',
        agent_type: 'google-antigravity-cli',
        provider_id: 'google-antigravity-cli',
        role_description: 'Backend API & schema architecture specialist powered by Google Antigravity CLI',
        capabilities: JSON.stringify(['backend-api', 'schema-migrations', 'unit-tests']),
        status: 'Working',
        current_task_id: task2Id,
        last_heartbeat_at: iso(-5),
        connection_info: JSON.stringify({
          mode: 'deterministic-demo',
          client: 'DevRelay Demo Runner',
          version: '2.0.0',
        }),
        is_demo: 1,
        registered_at: iso(-3200),
        updated_at: iso(-5),
      });

      this.agentRepo.createAgent({
        id: betaId,
        workspace_id: wsId,
        project_id: proj1Id,
        display_name: 'Demo Agent Beta',
        agent_type: 'openai-codex-cli',
        provider_id: 'openai-codex-cli',
        role_description: 'Security audit & RBAC integration specialist powered by OpenAI Codex CLI',
        capabilities: JSON.stringify(['api-integration', 'rbac-security', 'frontend-ui']),
        status: 'Online',
        current_task_id: task3Id,
        last_heartbeat_at: iso(-8),
        connection_info: JSON.stringify({
          mode: 'deterministic-demo',
          client: 'DevRelay Demo Runner',
          version: '2.0.0',
        }),
        is_demo: 1,
        registered_at: iso(-3100),
        updated_at: iso(-8),
      });

      // Tasks
      this.taskRepo.createTask({
        id: task1Id,
        workspace_id: wsId,
        project_id: proj1Id,
        title: 'Design relational schema for user sessions and RBAC roles',
        description: 'Create versioned SQL migrations for users, sessions, and workspace memberships.',
        priority: 'High',
        status: 'Completed',
        assigned_agent_id: alphaId,
        allow_shared_assignment: 0,
        acceptance_criteria: JSON.stringify([
          'Foreign keys enforced in SQLite',
          'Session tokens stored as SHA-256 hashes',
        ]),
        labels: JSON.stringify(['database', 'security', 'demo']),
        due_date: null,
        archived: 0,
        is_demo: 1,
        created_by_user_id: userId,
        created_by_agent_id: null,
        created_at: iso(-3000),
        updated_at: iso(-1800),
      });

      this.taskRepo.createTask({
        id: task2Id,
        workspace_id: wsId,
        project_id: proj1Id,
        title: 'Implement user profile & role management endpoints in src/api/users.ts',
        description:
          'Build strict Zod validation and repository queries for user profile updates and role checks.',
        priority: 'Critical',
        status: 'In Progress',
        assigned_agent_id: alphaId,
        allow_shared_assignment: 0,
        acceptance_criteria: JSON.stringify([
          'Validate input payload with Zod',
          'Enforce workspace isolation on all user queries',
          'Add integration tests for 403 Forbidden cases',
        ]),
        labels: JSON.stringify(['api', 'users', 'demo']),
        due_date: iso(86400),
        archived: 0,
        is_demo: 1,
        created_by_user_id: userId,
        created_by_agent_id: null,
        created_at: iso(-2400),
        updated_at: iso(-120),
      });

      this.taskRepo.createTask({
        id: task3Id,
        workspace_id: wsId,
        project_id: proj1Id,
        title: 'Add audit logging and rate limiting to authentication endpoints',
        description: 'Continue from Agent Alpha handoff to wire structured audit events on login/register.',
        priority: 'High',
        status: 'Claimed',
        assigned_agent_id: betaId,
        allow_shared_assignment: 0,
        acceptance_criteria: JSON.stringify([
          'Redact sensitive tokens and passwords from logs',
          'Emit activity timeline events on login and role updates',
        ]),
        labels: JSON.stringify(['security', 'audit', 'demo']),
        due_date: iso(172800),
        archived: 0,
        is_demo: 1,
        created_by_user_id: userId,
        created_by_agent_id: null,
        created_at: iso(-2000),
        updated_at: iso(-90),
      });

      this.taskRepo.createTask({
        id: task4Id,
        workspace_id: wsId,
        project_id: proj1Id,
        title: 'Build end-to-end role permission verification suite',
        description: 'Verify Owner, Admin, Member, and Viewer permissions across all project routes.',
        priority: 'Medium',
        status: 'Blocked',
        assigned_agent_id: betaId,
        allow_shared_assignment: 0,
        acceptance_criteria: JSON.stringify([
          'Test cross-workspace isolation',
          'Verify Viewer cannot mutate tasks or claims',
        ]),
        labels: JSON.stringify(['testing', 'rbac', 'demo']),
        due_date: null,
        archived: 0,
        is_demo: 1,
        created_by_user_id: userId,
        created_by_agent_id: null,
        created_at: iso(-1500),
        updated_at: iso(-60),
      });

      this.taskRepo.setDependencies(wsId, task4Id, [
        { id: newId('dep'), dependsOnTaskId: task2Id, createdAt: iso(-1500) },
      ]);

      this.taskRepo.createTask({
        id: task5Id,
        workspace_id: wsId,
        project_id: proj2Id,
        title: 'Implement automatic SSE reconnection with Last-Event-ID replay',
        description: 'Ensure clients recover missed workspace events after temporary network drops.',
        priority: 'Medium',
        status: 'Ready',
        assigned_agent_id: null,
        allow_shared_assignment: 0,
        acceptance_criteria: JSON.stringify([
          'Track sequential event IDs',
          'Replay buffered events on reconnect',
        ]),
        labels: JSON.stringify(['sse', 'realtime', 'demo']),
        due_date: null,
        archived: 0,
        is_demo: 1,
        created_by_user_id: userId,
        created_by_agent_id: null,
        created_at: iso(-1200),
        updated_at: iso(-1200),
      });

      // Active File Claim by Demo Agent Alpha
      this.fileClaimRepo.insertClaim({
        id: newId('clm_demo'),
        workspace_id: wsId,
        project_id: proj1Id,
        agent_id: alphaId,
        task_id: task2Id,
        file_path: 'src/api/users.ts',
        raw_path: 'src/api/users.ts',
        reason: 'Implementing user profile update handler and RBAC validation',
        status: 'active',
        claimed_at: iso(-300),
        renewed_at: iso(-60),
        expires_at: iso(1500),
        released_at: null,
        is_demo: 1,
      });

      // Historical Released File Claim
      this.fileClaimRepo.insertClaim({
        id: newId('clm_demo'),
        workspace_id: wsId,
        project_id: proj1Id,
        agent_id: alphaId,
        task_id: task1Id,
        file_path: 'database/migrations/001_users.sql',
        raw_path: 'database/migrations/001_users.sql',
        reason: 'Initial user and session table migration',
        status: 'released',
        claimed_at: iso(-2900),
        renewed_at: iso(-2900),
        expires_at: iso(-1100),
        released_at: iso(-1850),
        is_demo: 1,
      });

      // Structured Handoff from Demo Agent Alpha to Demo Agent Beta
      this.coordRepo.createHandoff({
        id: newId('hnd_demo'),
        workspace_id: wsId,
        project_id: proj1Id,
        task_id: task3Id,
        version: 1,
        from_agent_id: alphaId,
        to_agent_id: betaId,
        summary: 'Completed core session schema and token hashing; ready for audit logging integration.',
        work_completed:
          'Implemented scrypt password hashing, SHA-256 session token digests, and base authentication controller.',
        files_modified: JSON.stringify([
          'src/auth/crypto.ts',
          'src/repositories/user-repository.ts',
          'database/migrations/001_users.sql',
        ]),
        implementation_decisions:
          'Chose SHA-256 hashed bearer/cookie tokens stored in the sessions table so individual sessions can be revoked immediately.',
        technical_assumptions:
          'All timestamps are persisted in ISO-8601 UTC format.',
        tests_executed: 'vitest run tests/auth-unit.test.ts',
        test_results: '12 passed, 0 failed',
        remaining_work:
          'Wire ActivityService audit events into login/logout and attach rate-limiting middleware to /api/auth/*.',
        known_issues: 'None in the core hashing layer.',
        blockers: 'None — database migrations are already applied.',
        recommended_next_steps:
          '1. Claim src/middleware/rate-limit.ts\n2. Add sliding-window limiter for /api/auth/login\n3. Verify secret redaction in error responses',
        status: 'pending',
        acknowledged_by_agent_id: null,
        acknowledged_by_user_id: null,
        acknowledged_at: null,
        is_demo: 1,
        created_at: iso(-900),
      });

      // Demo Messages
      this.coordRepo.createMessage({
        id: newId('msg_demo'),
        workspace_id: wsId,
        project_id: proj1Id,
        task_id: task2Id,
        thread_id: task2Id,
        sender_user_id: null,
        sender_agent_id: alphaId,
        recipient_agent_id: betaId,
        recipient_user_id: null,
        message_type: 'direct',
        content:
          '[DEMO] I have claimed src/api/users.ts for the next 25 minutes while refactoring the profile validation schema. I will release the lock as soon as the unit tests pass.',
        metadata: JSON.stringify({ file: 'src/api/users.ts' }),
        is_read: 1,
        read_at: iso(-240),
        is_demo: 1,
        created_at: iso(-290),
      });

      this.coordRepo.createMessage({
        id: newId('msg_demo'),
        workspace_id: wsId,
        project_id: proj1Id,
        task_id: task3Id,
        thread_id: task3Id,
        sender_user_id: null,
        sender_agent_id: alphaId,
        recipient_agent_id: betaId,
        recipient_user_id: null,
        message_type: 'handoff',
        content:
          '[DEMO] Submitted Handoff v1 for "Add audit logging and rate limiting to authentication endpoints". Over to you, Demo Agent Beta.',
        metadata: JSON.stringify({ handoffVersion: 1 }),
        is_read: 0,
        read_at: null,
        is_demo: 1,
        created_at: iso(-890),
      });

      // Demo Activity Events
      const demoEvents = [
        {
          type: 'agent.registered',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: null,
          title: '[DEMO] Demo Agent Alpha registered in workspace',
          desc: 'Capabilities: backend-api, schema-migrations, unit-tests',
          offset: -3200,
        },
        {
          type: 'agent.registered',
          agentId: betaId,
          projectId: proj1Id,
          taskId: null,
          title: '[DEMO] Demo Agent Beta registered in workspace',
          desc: 'Capabilities: api-integration, rbac-security, frontend-ui',
          offset: -3100,
        },
        {
          type: 'task.completed',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task1Id,
          title: '[DEMO] Demo Agent Alpha completed task "Design relational schema for user sessions and RBAC roles"',
          desc: 'All acceptance criteria verified.',
          offset: -1800,
        },
        {
          type: 'handoff.created',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task3Id,
          title: '[DEMO] Demo Agent Alpha submitted Handoff v1 to Demo Agent Beta',
          desc: 'Task: Add audit logging and rate limiting to authentication endpoints',
          offset: -900,
        },
        {
          type: 'file.claimed',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task2Id,
          title: '[DEMO] Demo Agent Alpha claimed exclusive lock on src/api/users.ts',
          desc: 'Project: Portfolio & Identity Service',
          offset: -300,
        },
        {
          type: 'file.conflict',
          agentId: betaId,
          projectId: proj1Id,
          taskId: task4Id,
          title: '[DEMO] Rejected conflicting file claim on src/api/users.ts by Demo Agent Beta',
          desc: 'File is currently locked by Demo Agent Alpha for task "Implement user profile & role management endpoints".',
          offset: -180,
        },
      ];

      for (const ev of demoEvents) {
        this.coordRepo.createActivityEvent({
          id: newId('evt_demo'),
          workspace_id: wsId,
          project_id: ev.projectId,
          task_id: ev.taskId,
          agent_id: ev.agentId,
          user_id: null,
          event_type: ev.type,
          title: ev.title,
          description: ev.desc,
          metadata: JSON.stringify({ isDemo: true }),
          is_demo: 1,
          created_at: iso(ev.offset),
        });
      }
    });

    const created = this.workspaceRepo.findById(wsId)!;
    return mapWorkspaceRow({ ...created, role: 'Owner' });
  }

  public resetDemoWorkspaces(userId: string): { removedCount: number; workspaces: WorkspaceDTO[] } {
    const removedCount = this.workspaceRepo.deleteDemoWorkspacesForUser(userId);
    const workspaces = this.listWorkspacesForUser(userId);
    return { removedCount, workspaces };
  }
}
