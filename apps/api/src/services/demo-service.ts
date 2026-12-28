import { AppDatabase } from '../db/database';
import { mapWorkspaceRow, WorkspaceDTO, WorkspaceRepository } from '../repositories/workspace-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository, mapAgentRow, AgentDTO } from '../repositories/agent-repository';
import { TaskRepository } from '../repositories/task-repository';
import { FileClaimRepository } from '../repositories/file-claim-repository';
import { CoordinationRepository } from '../repositories/coordination-repository';
import { WorkspaceService } from './workspace-service';
import { ProjectService } from './project-service';
import { TaskService } from './task-service';
import { FileClaimService } from './file-claim-service';
import { CoordinationService } from './coordination-service';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

/** Sample data, and a scripted walk-through that uses the same rules as real agents. */
export class DemoService {
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly agentRepo: AgentRepository;
  private readonly taskRepo: TaskRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;

  constructor(private readonly db: AppDatabase) {
    this.workspaceRepo = new WorkspaceRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
  }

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
          name: 'Sample workspace',
          slug,
          description:
            'Made-up projects and agents, so you can see how DevRelay looks in use.',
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
          'Core REST API and authentication service worked on by two sample agents.',
        workspace_path: null,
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
        workspace_path: null,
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
          'I have claimed src/api/users.ts for the next 25 minutes while refactoring the profile validation schema. I will release the lock as soon as the unit tests pass.',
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
          'Submitted Handoff v1 for "Add audit logging and rate limiting to authentication endpoints". Over to you, Demo Agent Beta.',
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
          title: 'Demo Agent Alpha connected',
          desc: 'Capabilities: backend-api, schema-migrations, unit-tests',
          offset: -3200,
        },
        {
          type: 'agent.registered',
          agentId: betaId,
          projectId: proj1Id,
          taskId: null,
          title: 'Demo Agent Beta connected',
          desc: 'Capabilities: api-integration, rbac-security, frontend-ui',
          offset: -3100,
        },
        {
          type: 'task.completed',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task1Id,
          title: 'Demo Agent Alpha completed "Design relational schema for user sessions and RBAC roles"',
          desc: 'Everything it had to do is checked.',
          offset: -1800,
        },
        {
          type: 'handoff.created',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task3Id,
          title: 'Demo Agent Alpha handed over "Add audit logging and rate limiting to authentication endpoints"',
          desc: 'To Demo Agent Beta',
          offset: -900,
        },
        {
          type: 'file.claimed',
          agentId: alphaId,
          projectId: proj1Id,
          taskId: task2Id,
          title: 'Demo Agent Alpha claimed src/api/users.ts',
          desc: 'For "Implement user profile & role management endpoints"',
          offset: -300,
        },
        {
          type: 'file.conflict',
          agentId: betaId,
          projectId: proj1Id,
          taskId: task4Id,
          title: 'Demo Agent Beta was refused src/api/users.ts',
          desc: 'Demo Agent Alpha holds it for "Implement user profile & role management endpoints".',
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
    const workspaces = new WorkspaceService(this.db).listWorkspacesForUser(userId);
    return { removedCount, workspaces };
  }

  /** Two agents share one task: one claims the file, the other is refused, the work is handed over. */
  public runScenario(workspaceId: string, userId: string) {
    new WorkspaceService(this.db).requireMembership(workspaceId, userId, 'Member');
    const projects = new ProjectService(this.db);
    const tasks = new TaskService(this.db);
    const claims = new FileClaimService(this.db);
    const coordination = new CoordinationService(this.db);
    const steps: string[] = [];

    const project =
      projects.listProjects(workspaceId, userId)[0] ??
      projects.createProject(workspaceId, userId, {
        name: 'Walk-through project',
        description: 'Created by the two-agent walk-through.',
      });
    const alpha = this.walkThroughAgent(workspaceId, project.id, 'Demo Agent Alpha');
    const beta = this.walkThroughAgent(workspaceId, project.id, 'Demo Agent Beta');
    steps.push(`${alpha.displayName} and ${beta.displayName} are ready in ${project.name}.`);

    const file = `src/walkthrough/${newId('run').slice(-6)}.ts`;
    const task = tasks.createTask(
      workspaceId,
      { userId },
      {
        projectId: project.id,
        title: `Walk-through: update ${file}`,
        description: 'Created by the two-agent walk-through.',
        priority: 'High',
        relevantFiles: [file],
        labels: ['walk-through'],
      }
    );
    tasks.claimTask(workspaceId, task.id, alpha.id, { startImmediately: true });
    steps.push(`${alpha.displayName} claimed the task and started.`);

    claims.claimFile(workspaceId, alpha.id, { projectId: project.id, path: file, taskId: task.id, reason: 'Editing' });
    steps.push(`${alpha.displayName} claimed ${file}.`);

    try {
      claims.claimFile(workspaceId, beta.id, { projectId: project.id, path: file, taskId: task.id });
    } catch (err) {
      if (!(err instanceof AppError) || err.code !== 'FILE_CLAIM_CONFLICT') throw err;
      steps.push(`${beta.displayName} asked for the same file and was refused.`);
    }

    const handoff = coordination.createHandoff(workspaceId, task.id, alpha.id, {
      toAgentId: beta.id,
      summary: `First pass on ${file} is done and ready to be checked.`,
      workCompleted: 'Made the change and released the file.',
      filesModified: [file],
      recommendedNextSteps: 'Claim the file, check it, then complete the task.',
      nextTaskStatus: 'In Review',
    });
    steps.push(`${alpha.displayName} released the file and handed the task over.`);

    coordination.acknowledgeHandoff(workspaceId, handoff.id, { agentId: beta.id });
    claims.claimFile(workspaceId, beta.id, { projectId: project.id, path: file, taskId: task.id, reason: 'Checking' });
    steps.push(`${beta.displayName} accepted the handoff and claimed the file.`);

    tasks.transitionStatus(workspaceId, task.id, { agentId: beta.id }, 'Completed', 'Checked and finished.');
    steps.push(`${beta.displayName} completed the task, which released the file.`);

    return { completed: true, steps, projectId: project.id, taskId: task.id, handoffId: handoff.id };
  }

  private walkThroughAgent(workspaceId: string, projectId: string, displayName: string): AgentDTO {
    const existing = this.agentRepo
      .listByWorkspace(workspaceId)
      .find((agent) => agent.display_name === displayName && agent.is_demo);
    if (existing) return mapAgentRow(existing);
    const nowIso = new Date().toISOString();
    return mapAgentRow(
      this.agentRepo.createAgent({
        id: newId('agt_demo'),
        workspace_id: workspaceId,
        project_id: projectId,
        display_name: displayName,
        agent_type: 'demo-agent',
        capabilities: JSON.stringify([]),
        status: 'Idle',
        current_task_id: null,
        last_heartbeat_at: nowIso,
        connection_info: '{}',
        is_demo: 1,
        registered_at: nowIso,
        updated_at: nowIso,
      })
    );
  }
}
