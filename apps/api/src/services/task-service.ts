import { AppDatabase } from '../db/database';
import { TaskDTO, TaskRepository, TaskRow } from '../repositories/task-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository } from '../repositories/agent-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import {
  CoordinationRepository,
  mapActivityEventRow,
  mapHandoffRow,
} from '../repositories/coordination-repository';
import { assertNoActiveRuns, WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import {
  isValidTaskStatusTransition,
  TaskPriority,
  TaskStatus,
  VALID_TASK_STATUS_TRANSITIONS,
} from '../validation/schemas';
import { FileClaimService } from './file-claim-service';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

export class TaskService {
  private readonly taskRepo: TaskRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly agentRepo: AgentRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly workspaceService: WorkspaceService;
  private readonly activityService: ActivityService;
  private readonly fileClaims: FileClaimService;

  constructor(private readonly db: AppDatabase) {
    this.taskRepo = new TaskRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
    this.fileClaims = new FileClaimService(db);
  }

  /** Checks that every dependency exists and that none of them waits, directly or not, on this task. */
  private resolveDependencies(workspaceId: string, taskId: string, ids: string[]) {
    const unique = [...new Set(ids)];
    for (const id of unique) {
      if (id === taskId) {
        throw new AppError(400, 'DEPENDENCY_CYCLE', 'A task cannot depend on itself.');
      }
      if (!this.taskRepo.findById(workspaceId, id)) {
        throw new AppError(404, 'NOT_FOUND', 'One of the tasks this depends on no longer exists.');
      }
    }
    const seen = new Set<string>();
    const queue = [...unique];
    while (queue.length > 0) {
      const id = queue.pop()!;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const dep of this.taskRepo.getDependenciesForTask(workspaceId, id)) {
        if (dep.depends_on_task_id === taskId) {
          throw new AppError(400, 'DEPENDENCY_CYCLE', 'These tasks would end up waiting on each other.');
        }
        queue.push(dep.depends_on_task_id);
      }
    }
    const createdAt = new Date().toISOString();
    return unique.map((id) => ({ id: newId('dep'), dependsOnTaskId: id, createdAt }));
  }

  private assertCanMove(task: TaskRow, next: TaskStatus): void {
    if (task.status === next) return;
    if (!isValidTaskStatusTransition(task.status, next)) {
      const allowed = VALID_TASK_STATUS_TRANSITIONS[task.status] || [];
      throw new AppError(
        400,
        'INVALID_STATUS_TRANSITION',
        `Cannot transition task status from "${task.status}" to "${next}". Allowed transitions: ${allowed.join(', ')}.`,
        { currentStatus: task.status, requestedStatus: next, allowedTransitions: allowed }
      );
    }
    this.assertDependenciesDone(task.workspace_id, task.id, next);
  }

  private assertDependenciesDone(workspaceId: string, taskId: string, next: TaskStatus): void {
    if (next !== 'In Progress' && next !== 'In Review' && next !== 'Completed') return;
    const waiting = this.taskRepo
      .getDependenciesForTask(workspaceId, taskId)
      .filter((dep) => dep.depends_on_status !== 'Completed');
    if (waiting.length > 0) {
      throw new AppError(
        409,
        'DEPENDENCIES_INCOMPLETE',
        `This task is waiting for ${waiting.map((dep) => `"${dep.depends_on_title}"`).join(', ')}.`,
        { waitingFor: waiting.map((dep) => dep.depends_on_task_id) }
      );
    }
  }

  /** Lets go of a task: ends assignments, frees the agents and releases the files held for it. */
  private releaseTask(
    workspaceId: string,
    taskId: string,
    outcome: 'completed' | 'released' | 'transferred',
    actor: { userId?: string },
    onlyAgentId?: string
  ): void {
    const nowIso = new Date().toISOString();
    this.taskRepo.releaseAssignments(workspaceId, taskId, outcome, nowIso, onlyAgentId);
    for (const agent of this.agentRepo.listByWorkspace(workspaceId)) {
      if (agent.current_task_id !== taskId || (onlyAgentId && agent.id !== onlyAgentId)) continue;
      this.agentRepo.updateAgent(workspaceId, agent.id, {
        currentTaskId: null,
        status: agent.status === 'Working' || agent.status === 'Blocked' ? 'Idle' : agent.status,
        updatedAt: nowIso,
      });
    }
    this.fileClaims.releaseWhere(workspaceId, { taskId, agentId: onlyAgentId }, actor);
  }

  public listTasks(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    filters?: {
      projectId?: string;
      assignedAgentId?: string;
      status?: string;
      priority?: string;
      includeArchived?: boolean;
      search?: string;
    }
  ): TaskDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    const rows = this.taskRepo.listByWorkspace(workspaceId, filters);
    return rows.map((r) => this.taskRepo.hydrateTaskDTO(r));
  }

  public getTaskWithContext(
    workspaceId: string,
    taskId: string,
    actor: { userId?: string; agentId?: string }
  ) {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    const row = this.taskRepo.findById(workspaceId, taskId);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    const task = this.taskRepo.hydrateTaskDTO(row);
    const comments = this.taskRepo.listComments(workspaceId, taskId).map((c) => ({
      id: c.id,
      workspaceId: c.workspace_id,
      taskId: c.task_id,
      authorUserId: c.author_user_id,
      authorUserName: c.author_user_name ?? null,
      authorAgentId: c.author_agent_id,
      authorAgentName: c.author_agent_name ?? null,
      content: c.content,
      createdAt: c.created_at,
      updatedAt: c.updated_at,
    }));
    const handoffs = this.coordRepo.listHandoffs(workspaceId, { taskId }).map(mapHandoffRow);
    const activeFileClaims = this.fileClaimRepo
      .listByWorkspace(workspaceId, { status: 'active' })
      .filter((fc) => fc.task_id === taskId)
      .map(mapFileClaimRow);
    const history = this.coordRepo
      .listActivityEvents(workspaceId, { taskId, limit: 50 })
      .map(mapActivityEventRow);

    return {
      task,
      comments,
      handoffs,
      latestHandoff: handoffs[0] ?? null,
      activeFileClaims,
      history,
    };
  }

  public createTask(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    input: {
      projectId: string;
      title: string;
      description?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
      assignedAgentId?: string | null;
      allowSharedAssignment?: boolean;
      acceptanceCriteria?: string[];
      relevantFiles?: string[];
      instructions?: string;
      labels?: string[];
      dependencyTaskIds?: string[];
      dueDate?: string | null;
    }
  ): TaskDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const project = this.projectRepo.findById(workspaceId, input.projectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    if (input.assignedAgentId) {
      const agent = this.agentRepo.findById(workspaceId, input.assignedAgentId);
      if (!agent) {
        throw new AppError(404, 'NOT_FOUND', 'Assigned agent not found in workspace.');
      }
    }

    const nowIso = new Date().toISOString();
    const taskId = newId('tsk');
    const initialStatus: TaskStatus =
      input.status ?? (input.assignedAgentId ? 'Claimed' : 'Ready');

    const dependencies = this.resolveDependencies(workspaceId, taskId, input.dependencyTaskIds ?? []);

    const createdRow = this.db.transaction(() => {
      const row = this.taskRepo.createTask({
        id: taskId,
        workspace_id: workspaceId,
        project_id: input.projectId,
        title: input.title,
        description: input.description ?? '',
        priority: input.priority ?? 'Medium',
        status: initialStatus,
        assigned_agent_id: input.assignedAgentId ?? null,
        allow_shared_assignment: input.allowSharedAssignment ? 1 : 0,
        acceptance_criteria: JSON.stringify(input.acceptanceCriteria ?? []),
        relevant_files: JSON.stringify(input.relevantFiles ?? []),
        instructions: input.instructions ?? '',
        labels: JSON.stringify(input.labels ?? []),
        due_date: input.dueDate ?? null,
        archived: 0,
        is_demo: 0,
        created_by_user_id: actor.userId ?? null,
        created_by_agent_id: actor.agentId ?? null,
        created_at: nowIso,
        updated_at: nowIso,
      });

      this.taskRepo.setDependencies(workspaceId, taskId, dependencies);
      this.assertDependenciesDone(workspaceId, taskId, initialStatus);

      if (input.assignedAgentId) {
        this.taskRepo.createAssignment({
          id: newId('asn'),
          task_id: taskId,
          agent_id: input.assignedAgentId,
          workspace_id: workspaceId,
          role: 'primary',
          status: 'active',
          assigned_by_user_id: actor.userId ?? null,
          assigned_at: nowIso,
          released_at: null,
        });
      }

      return row;
    });

    const dto = this.taskRepo.hydrateTaskDTO(createdRow);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.id,
      userId: actor.userId ?? null,
      agentId: actor.agentId ?? dto.assignedAgentId ?? null,
      eventType: 'task.created',
      title: `Created "${dto.title}"`,
      description: dto.assignedAgentName
        ? `Assigned to ${dto.assignedAgentName}`
        : `${dto.priority} priority`,
    });
    this.notifyAssignee(dto);

    return dto;
  }

  private notifyAssignee(task: TaskDTO): void {
    if (!task.assignedAgentId) return;
    this.activityService.notify({
      workspaceId: task.workspaceId,
      recipientAgentId: task.assignedAgentId,
      type: 'task.assigned',
      title: `Task assigned: ${task.title}`,
      message: task.description.slice(0, 140),
      link: `/tasks/${task.id}`,
      metadata: { taskId: task.id },
    });
  }

  public updateTask(
    workspaceId: string,
    taskId: string,
    actor: { userId?: string; agentId?: string },
    updates: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
      assignedAgentId?: string | null;
      allowSharedAssignment?: boolean;
      acceptanceCriteria?: string[];
      relevantFiles?: string[];
      instructions?: string;
      labels?: string[];
      dependencyTaskIds?: string[];
      dueDate?: string | null;
      archived?: boolean;
    }
  ): TaskDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const existing = this.taskRepo.findById(workspaceId, taskId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    if (actor.agentId && existing.assigned_agent_id && !this.isActiveAssignee(workspaceId, taskId, actor.agentId)) {
      throw new AppError(403, 'FORBIDDEN', 'This task belongs to another agent. Claim it first.');
    }

    const reassigning =
      updates.assignedAgentId !== undefined && updates.assignedAgentId !== existing.assigned_agent_id;
    // Assigning or unassigning also moves a task that has not been started, unless a status was given.
    const nextStatus: TaskStatus =
      updates.status ??
      (!reassigning
        ? existing.status
        : updates.assignedAgentId
          ? existing.status === 'Backlog' || existing.status === 'Ready'
            ? 'Claimed'
            : existing.status
          : existing.status === 'Claimed' || existing.status === 'In Progress'
            ? 'Ready'
            : existing.status);

    const dependencies =
      updates.dependencyTaskIds === undefined
        ? undefined
        : this.resolveDependencies(workspaceId, taskId, updates.dependencyTaskIds);

    if (updates.assignedAgentId) {
      const agent = this.agentRepo.findById(workspaceId, updates.assignedAgentId);
      if (!agent) {
        throw new AppError(404, 'NOT_FOUND', 'Assigned agent not found in workspace.');
      }
    }

    const nowIso = new Date().toISOString();

    const updatedRow = this.db.transaction(() => {
      if (dependencies) this.taskRepo.setDependencies(workspaceId, taskId, dependencies);
      this.assertCanMove(existing, nextStatus);

      if (reassigning) {
        if (existing.assigned_agent_id) {
          this.releaseTask(workspaceId, taskId, 'released', actor, existing.assigned_agent_id);
        }
        if (updates.assignedAgentId) {
          this.taskRepo.createAssignment({
            id: newId('asn'),
            task_id: taskId,
            agent_id: updates.assignedAgentId,
            workspace_id: workspaceId,
            role: 'primary',
            status: 'active',
            assigned_by_user_id: actor.userId ?? null,
            assigned_at: nowIso,
            released_at: null,
          });
        }
      }

      if (nextStatus !== existing.status && (nextStatus === 'Completed' || nextStatus === 'Cancelled')) {
        this.releaseTask(workspaceId, taskId, nextStatus === 'Completed' ? 'completed' : 'released', actor);
      }

      return this.taskRepo.updateTask(workspaceId, taskId, {
        title: updates.title,
        description: updates.description,
        priority: updates.priority,
        status: nextStatus,
        assignedAgentId: updates.assignedAgentId,
        allowSharedAssignment:
          updates.allowSharedAssignment !== undefined
            ? updates.allowSharedAssignment
              ? 1
              : 0
            : undefined,
        acceptanceCriteria: updates.acceptanceCriteria
          ? JSON.stringify(updates.acceptanceCriteria)
          : undefined,
        relevantFiles: updates.relevantFiles
          ? JSON.stringify(updates.relevantFiles)
          : undefined,
        instructions: updates.instructions,
        labels: updates.labels ? JSON.stringify(updates.labels) : undefined,
        dueDate: updates.dueDate,
        archived: updates.archived !== undefined ? (updates.archived ? 1 : 0) : undefined,
        updatedAt: nowIso,
      })!;
    });

    const dto = this.taskRepo.hydrateTaskDTO(updatedRow);

    const event = {
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.id,
      userId: actor.userId ?? null,
      agentId: actor.agentId ?? dto.assignedAgentId ?? null,
    };
    if (reassigning) {
      this.activityService.recordEvent({
        ...event,
        eventType: 'task.assigned',
        title: dto.assignedAgentName
          ? `Assigned task "${dto.title}" to ${dto.assignedAgentName}`
          : `Unassigned task "${dto.title}"`,
      });
      this.notifyAssignee(dto);
    }
    if (dto.status !== existing.status) {
      this.activityService.recordEvent({
        ...event,
        eventType: 'task.status_changed',
        title: `"${dto.title}" moved from ${existing.status} to ${dto.status}`,
        metadata: { previousStatus: existing.status, currentStatus: dto.status },
      });
      if (dto.status === 'Blocked') {
        this.activityService.notifyPeople(
          'taskBlocked',
          {
            workspaceId,
            type: 'task.blocked',
            title: `Task blocked: ${dto.title}`,
            message: dto.assignedAgentName ? `${dto.assignedAgentName} cannot continue.` : 'It cannot continue.',
            link: `/tasks/${dto.id}`,
          },
          { exceptUserId: actor.userId }
        );
      }
    }
    if (!reassigning && dto.status === existing.status) {
      this.activityService.recordEvent({
        ...event,
        agentId: actor.agentId ?? null,
        eventType: 'task.updated',
        title: `Edited "${dto.title}"`,
      });
    }

    return dto;
  }

  public isActiveAssignee(workspaceId: string, taskId: string, agentId: string): boolean {
    return this.taskRepo
      .getAssignmentsForTask(workspaceId, taskId)
      .some((assignment) => assignment.agent_id === agentId && assignment.status === 'active');
  }

  public transitionStatus(
    workspaceId: string,
    taskId: string,
    actor: { userId?: string; agentId?: string },
    newStatus: TaskStatus,
    note?: string
  ): TaskDTO {
    const dto = this.updateTask(workspaceId, taskId, actor, { status: newStatus });
    if (note) {
      this.addComment(workspaceId, taskId, actor, `Moved to ${newStatus}: ${note}`);
    }
    return dto;
  }

  /**
   * Atomically claims a task for an agent.
   * Rejects the claim if the task is already exclusively claimed/assigned to another agent
   * unless allow_shared_assignment = 1.
   */
  public claimTask(
    workspaceId: string,
    taskId: string,
    agentId: string,
    options?: {
      role?: 'primary' | 'collaborator' | 'reviewer';
      startImmediately?: boolean;
      actorUserId?: string;
    }
  ): TaskDTO {
    if (options?.actorUserId) {
      this.workspaceService.requireMembership(workspaceId, options.actorUserId, 'Member');
    }

    const agent = this.agentRepo.findById(workspaceId, agentId);
    if (!agent) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }

    const nowIso = new Date().toISOString();

    const updatedRow = this.db.transaction(() => {
      const task = this.taskRepo.findById(workspaceId, taskId);
      if (!task) {
        throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
      }

      if (task.status === 'Completed' || task.status === 'Cancelled') {
        throw new AppError(
          400,
          'INVALID_STATUS_TRANSITION',
          `Cannot claim a task that is already ${task.status}.`
        );
      }

      const isSharedAllowed = Boolean(task.allow_shared_assignment);
      if (
        task.assigned_agent_id &&
        task.assigned_agent_id !== agentId &&
        !isSharedAllowed
      ) {
        throw new AppError(
          409,
          'TASK_ALREADY_CLAIMED',
          `Task "${task.title}" is already exclusively assigned to ${task.assigned_agent_name || task.assigned_agent_id}.`,
          {
            taskId: task.id,
            currentOwnerAgentId: task.assigned_agent_id,
            currentOwnerAgentName: task.assigned_agent_name,
            allowSharedAssignment: false,
          }
        );
      }

      let targetStatus: TaskStatus = task.status;
      if (options?.startImmediately) {
        targetStatus = 'In Progress';
      } else if (task.status === 'Backlog' || task.status === 'Ready') {
        targetStatus = 'Claimed';
      }

      this.assertCanMove(task, targetStatus);

      // A shared task keeps the agent who took it first; later ones join as collaborators.
      const joining = Boolean(task.assigned_agent_id && task.assigned_agent_id !== agentId);
      const requestedRole = options?.role ?? (joining ? 'collaborator' : 'primary');
      const role = joining ? (requestedRole === 'primary' ? 'collaborator' : requestedRole) : 'primary';
      const nextPrimaryAgentId = task.assigned_agent_id ?? agentId;

      // Record assignment if not already actively assigned to this agent
      const existingAssignments = this.taskRepo.getAssignmentsForTask(workspaceId, taskId);
      const alreadyActive = existingAssignments.some(
        (a) => a.agent_id === agentId && a.status === 'active'
      );

      if (!alreadyActive) {
        this.taskRepo.createAssignment({
          id: newId('asn'),
          task_id: taskId,
          agent_id: agentId,
          workspace_id: workspaceId,
          role,
          status: 'active',
          assigned_by_user_id: options?.actorUserId ?? null,
          assigned_at: nowIso,
          released_at: null,
        });
      }

      this.agentRepo.updateAgent(workspaceId, agentId, {
        currentTaskId: taskId,
        status: targetStatus === 'In Progress' ? 'Working' : agent.status === 'Offline' ? 'Online' : agent.status,
        updatedAt: nowIso,
      });

      return this.taskRepo.updateTask(workspaceId, taskId, {
        assignedAgentId: nextPrimaryAgentId,
        status: targetStatus,
        updatedAt: nowIso,
      })!;
    });

    const dto = this.taskRepo.hydrateTaskDTO(updatedRow);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.id,
      agentId,
      userId: options?.actorUserId ?? null,
      eventType: 'task.claimed',
      title: `${agent.display_name} claimed "${dto.title}"`,
      description: `${dto.priority} priority`,
    });

    return dto;
  }

  /** An agent, or a person on its behalf, gives a task back. */
  public transferFrom(workspaceId: string, taskId: string, agentIds: Iterable<string>, actor: { userId?: string }): void {
    this.db.transaction(() => {
      for (const agentId of new Set(agentIds)) this.releaseTask(workspaceId, taskId, 'transferred', actor, agentId);
    });
  }

  public deleteTask(workspaceId: string, taskId: string, userId: string): void {
    this.workspaceService.requireMembership(workspaceId, userId, 'Member');
    const existing = this.taskRepo.findById(workspaceId, taskId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    assertNoActiveRuns(this.db, 'task_id', taskId, 'deleting this task');
    this.db.transaction(() => {
      this.releaseTask(workspaceId, taskId, 'released', { userId });
      this.taskRepo.deleteTask(workspaceId, taskId);
    });

    this.activityService.recordEvent({
      workspaceId,
      projectId: existing.project_id,
      userId,
      eventType: 'task.deleted',
      title: `Deleted "${existing.title}"`,
    });
  }

  public addComment(
    workspaceId: string,
    taskId: string,
    actor: { userId?: string; agentId?: string },
    content: string
  ) {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const task = this.taskRepo.findById(workspaceId, taskId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    const nowIso = new Date().toISOString();
    const row = this.taskRepo.addComment({
      id: newId('cmt'),
      workspace_id: workspaceId,
      task_id: taskId,
      author_user_id: actor.userId ?? null,
      author_agent_id: actor.agentId ?? null,
      content,
      created_at: nowIso,
      updated_at: nowIso,
    });

    const dto = {
      id: row.id,
      workspaceId: row.workspace_id,
      taskId: row.task_id,
      authorUserId: row.author_user_id,
      authorUserName: row.author_user_name ?? null,
      authorAgentId: row.author_agent_id,
      authorAgentName: row.author_agent_name ?? null,
      content: row.content,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };

    this.activityService.recordEvent({
      workspaceId,
      projectId: task.project_id,
      taskId: task.id,
      userId: actor.userId ?? null,
      agentId: actor.agentId ?? null,
      eventType: 'task.comment_added',
      title: `Comment on "${task.title}"`,
      description: content.slice(0, 140),
    });

    return dto;
  }
}
