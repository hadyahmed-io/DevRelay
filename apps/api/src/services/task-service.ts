import { AppDatabase } from '../db/database';
import { TaskDTO, TaskRepository } from '../repositories/task-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository } from '../repositories/agent-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import {
  CoordinationRepository,
  mapActivityEventRow,
  mapHandoffRow,
} from '../repositories/coordination-repository';
import { WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import {
  isValidTaskStatusTransition,
  TaskPriority,
  TaskStatus,
  VALID_TASK_STATUS_TRANSITIONS,
} from '../validation/schemas';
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

  constructor(private readonly db: AppDatabase) {
    this.taskRepo = new TaskRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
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

      if (input.dependencyTaskIds && input.dependencyTaskIds.length > 0) {
        const validDeps = input.dependencyTaskIds
          .filter((depId) => depId !== taskId && Boolean(this.taskRepo.findById(workspaceId, depId)))
          .map((depId) => ({
            id: newId('dep'),
            dependsOnTaskId: depId,
            createdAt: nowIso,
          }));
        this.taskRepo.setDependencies(workspaceId, taskId, validDeps);
      }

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
      title: `Created task "${dto.title}" (${dto.priority})`,
      description: dto.assignedAgentName
        ? `Assigned to ${dto.assignedAgentName}`
        : `Status: ${dto.status}`,
      metadata: { task: dto },
    });

    return dto;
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

    if (updates.status && updates.status !== existing.status) {
      if (!isValidTaskStatusTransition(existing.status, updates.status)) {
        const allowed = VALID_TASK_STATUS_TRANSITIONS[existing.status] || [];
        throw new AppError(
          400,
          'INVALID_STATUS_TRANSITION',
          `Cannot transition task status from "${existing.status}" to "${updates.status}". Allowed transitions: ${allowed.join(', ')}.`,
          {
            currentStatus: existing.status,
            requestedStatus: updates.status,
            allowedTransitions: allowed,
          }
        );
      }
    }

    if (updates.assignedAgentId) {
      const agent = this.agentRepo.findById(workspaceId, updates.assignedAgentId);
      if (!agent) {
        throw new AppError(404, 'NOT_FOUND', 'Assigned agent not found in workspace.');
      }
    }

    const nowIso = new Date().toISOString();

    const updatedRow = this.db.transaction(() => {
      if (
        updates.assignedAgentId !== undefined &&
        updates.assignedAgentId !== existing.assigned_agent_id
      ) {
        this.taskRepo.releaseActivePrimaryAssignments(workspaceId, taskId, 'released', nowIso);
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

      if (updates.dependencyTaskIds !== undefined) {
        const validDeps = updates.dependencyTaskIds
          .filter((depId) => depId !== taskId && Boolean(this.taskRepo.findById(workspaceId, depId)))
          .map((depId) => ({
            id: newId('dep'),
            dependsOnTaskId: depId,
            createdAt: nowIso,
          }));
        this.taskRepo.setDependencies(workspaceId, taskId, validDeps);
      }

      return this.taskRepo.updateTask(workspaceId, taskId, {
        title: updates.title,
        description: updates.description,
        priority: updates.priority,
        status: updates.status,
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

    if (updates.status && updates.status !== existing.status) {
      this.activityService.recordEvent({
        workspaceId,
        projectId: dto.projectId,
        taskId: dto.id,
        userId: actor.userId ?? null,
        agentId: actor.agentId ?? dto.assignedAgentId ?? null,
        eventType: 'task.status_changed',
        title: `Task "${dto.title}" moved from ${existing.status} to ${dto.status}`,
        metadata: {
          previousStatus: existing.status,
          currentStatus: dto.status,
          task: dto,
        },
      });
    } else if (
      updates.assignedAgentId !== undefined &&
      updates.assignedAgentId !== existing.assigned_agent_id
    ) {
      this.activityService.recordEvent({
        workspaceId,
        projectId: dto.projectId,
        taskId: dto.id,
        userId: actor.userId ?? null,
        agentId: dto.assignedAgentId ?? null,
        eventType: 'task.assigned',
        title: dto.assignedAgentName
          ? `Assigned task "${dto.title}" to ${dto.assignedAgentName}`
          : `Unassigned task "${dto.title}"`,
        metadata: { task: dto },
      });
    } else {
      this.activityService.recordEvent({
        workspaceId,
        projectId: dto.projectId,
        taskId: dto.id,
        userId: actor.userId ?? null,
        agentId: actor.agentId ?? null,
        eventType: 'task.updated',
        title: `Updated task "${dto.title}"`,
        metadata: { task: dto },
      });
    }

    return dto;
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
      this.addComment(workspaceId, taskId, actor, `[Status -> ${newStatus}] ${note}`);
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

      const role = options?.role ?? (task.assigned_agent_id && task.assigned_agent_id !== agentId ? 'collaborator' : 'primary');
      const nextPrimaryAgentId =
        role === 'primary' || !task.assigned_agent_id ? agentId : task.assigned_agent_id;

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
      title: `Agent "${agent.display_name}" claimed task "${dto.title}"`,
      description: `Status: ${dto.status}`,
      metadata: { task: dto, agentId, agentName: agent.display_name },
    });

    return dto;
  }

  public deleteTask(workspaceId: string, taskId: string, userId: string): void {
    this.workspaceService.requireMembership(workspaceId, userId, 'Member');
    const existing = this.taskRepo.findById(workspaceId, taskId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    this.taskRepo.deleteTask(workspaceId, taskId);

    this.activityService.recordEvent({
      workspaceId,
      projectId: existing.project_id,
      userId,
      eventType: 'task.deleted',
      title: `Deleted task "${existing.title}"`,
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
      title: `New comment on task "${task.title}"`,
      description: content.slice(0, 140),
      metadata: { comment: dto },
    });

    return dto;
  }
}
