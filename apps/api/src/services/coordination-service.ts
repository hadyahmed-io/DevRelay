import { AppDatabase } from '../db/database';
import {
  ActivityEventDTO,
  CoordinationRepository,
  HandoffDTO,
  mapActivityEventRow,
  mapHandoffRow,
  mapMessageRow,
  mapNotificationRow,
  MessageDTO,
  NotificationDTO,
} from '../repositories/coordination-repository';
import { TaskRepository } from '../repositories/task-repository';
import { AgentRepository } from '../repositories/agent-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import { TaskService } from './task-service';
import { MessageType, TaskStatus } from '../validation/schemas';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

export class CoordinationService {
  private readonly coordRepo: CoordinationRepository;
  private readonly taskRepo: TaskRepository;
  private readonly agentRepo: AgentRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly workspaceService: WorkspaceService;
  private readonly activityService: ActivityService;
  private readonly tasks: TaskService;

  constructor(private readonly db: AppDatabase) {
    this.coordRepo = new CoordinationRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
    this.tasks = new TaskService(db);
  }

  private isMember(workspaceId: string, userId: string): boolean {
    return Boolean(
      this.db.get('SELECT 1 FROM workspace_members WHERE workspace_id = ? AND user_id = ?', workspaceId, userId)
    );
  }

  // Messaging
  public listMessages(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      messageType?: string;
      search?: string;
      unreadOnly?: boolean;
      limit?: number;
    }
  ): MessageDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    return this.coordRepo.listMessages(workspaceId, actor, filters).map(mapMessageRow);
  }

  public sendMessage(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    input: {
      projectId?: string | null;
      taskId?: string | null;
      threadId?: string | null;
      recipientAgentId?: string | null;
      recipientUserId?: string | null;
      messageType?: MessageType;
      content: string;
      metadata?: Record<string, unknown>;
    }
  ): MessageDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    let projectId = input.projectId ?? null;
    if (input.taskId) {
      const task = this.taskRepo.findById(workspaceId, input.taskId);
      if (!task) {
        throw new AppError(404, 'NOT_FOUND', 'Associated task not found in workspace.');
      }
      if (!projectId) {
        projectId = task.project_id;
      }
    }

    if (projectId) {
      const proj = this.projectRepo.findById(workspaceId, projectId);
      if (!proj) {
        throw new AppError(404, 'NOT_FOUND', 'Associated project not found in workspace.');
      }
    }

    if (input.recipientAgentId) {
      const targetAgent = this.agentRepo.findById(workspaceId, input.recipientAgentId);
      if (!targetAgent) {
        throw new AppError(404, 'NOT_FOUND', 'Recipient agent not found in workspace.');
      }
    }

    if (input.recipientUserId && !this.isMember(workspaceId, input.recipientUserId)) {
      throw new AppError(404, 'NOT_FOUND', 'That person is not a member of this workspace.');
    }
    if (input.recipientUserId && input.recipientAgentId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Send the message to a person or an agent, not both.');
    }

    const nowIso = new Date().toISOString();
    const toOne = Boolean(input.recipientAgentId || input.recipientUserId);
    // The type follows from who receives it, so a private message can never be labelled a broadcast.
    const messageType: MessageType =
      input.taskId && input.messageType !== 'direct' ? 'task' : toOne ? 'direct' : 'broadcast';

    const row = this.coordRepo.createMessage({
      id: newId('msg'),
      workspace_id: workspaceId,
      project_id: projectId,
      task_id: input.taskId ?? null,
      thread_id: input.threadId ?? input.taskId ?? null,
      sender_user_id: actor.userId ?? null,
      sender_agent_id: actor.agentId ?? null,
      recipient_agent_id: input.recipientAgentId ?? null,
      recipient_user_id: input.recipientUserId ?? null,
      message_type: messageType,
      content: input.content,
      metadata: JSON.stringify(input.metadata ?? {}),
      is_read: 0,
      read_at: null,
      is_demo: 0,
      created_at: nowIso,
    });

    const dto = mapMessageRow(row);
    const senderLabel = dto.senderAgentName || dto.senderUserName || 'System';
    const recipientLabel = dto.recipientAgentName || dto.recipientUserName || 'everyone';

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.senderAgentId ?? dto.recipientAgentId,
      userId: dto.senderUserId,
      eventType: 'message.created',
      title: `${senderLabel} sent a message to ${recipientLabel}`,
      // Text sent to one person stays between the two of them.
      description: dto.recipientUserId ? '' : dto.content.slice(0, 140),
      metadata: { messageId: dto.id },
    });

    if (dto.recipientAgentId) {
      this.activityService.notify({
        workspaceId,
        recipientAgentId: dto.recipientAgentId,
        type: 'message.received',
        title: `New message from ${senderLabel}`,
        message: dto.content.slice(0, 140),
        link: '/messages',
        metadata: { messageId: dto.id, taskId: dto.taskId },
      });
    }
    if (dto.recipientUserId) {
      this.activityService.notifyPeople(
        'mentions',
        {
          workspaceId,
          type: 'message.received',
          title: `New message from ${senderLabel}`,
          message: dto.content.slice(0, 140),
          link: '/messages',
          metadata: { messageId: dto.id },
        },
        { onlyUserId: dto.recipientUserId }
      );
    }

    return dto;
  }

  public markMessageRead(
    workspaceId: string,
    messageId: string,
    actor: { userId?: string; agentId?: string }
  ): MessageDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    const updated = this.coordRepo.markMessageRead(workspaceId, messageId, actor, new Date().toISOString());
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Message not found in workspace.');
    }
    return mapMessageRow(updated);
  }

  public markAllMessagesRead(workspaceId: string, actor: { userId?: string; agentId?: string }): number {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    return this.coordRepo.markAllMessagesRead(workspaceId, actor, new Date().toISOString());
  }

  // Handoffs
  public listHandoffs(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    filters?: { projectId?: string; taskId?: string; agentId?: string; status?: string }
  ): HandoffDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    return this.coordRepo.listHandoffs(workspaceId, filters).map(mapHandoffRow);
  }

  public getHandoffById(
    workspaceId: string,
    handoffId: string,
    actor: { userId?: string; agentId?: string }
  ): HandoffDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    const row = this.coordRepo.findHandoffById(workspaceId, handoffId);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Handoff report not found in workspace.');
    }
    return mapHandoffRow(row);
  }

  public createHandoff(
    workspaceId: string,
    taskId: string,
    fromAgentId: string,
    input: {
      toAgentId?: string | null;
      summary: string;
      workCompleted: string;
      filesModified?: string[];
      implementationDecisions?: string;
      technicalAssumptions?: string;
      testsExecuted?: string;
      testResults?: string;
      remainingWork?: string;
      knownIssues?: string;
      blockers?: string;
      recommendedNextSteps?: string;
      transferTaskOwnership?: boolean;
      nextTaskStatus?: TaskStatus;
      actorUserId?: string;
    }
  ): HandoffDTO {
    if (input.actorUserId) {
      this.workspaceService.requireMembership(workspaceId, input.actorUserId, 'Member');
    }

    const task = this.taskRepo.findById(workspaceId, taskId);
    if (!task) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }

    const fromAgent = this.agentRepo.findById(workspaceId, fromAgentId);
    if (!fromAgent) {
      throw new AppError(404, 'NOT_FOUND', 'Submitting agent not found in workspace.');
    }

    if (task.status === 'Completed' || task.status === 'Cancelled') {
      throw new AppError(
        409,
        'INVALID_STATUS_TRANSITION',
        `"${task.title}" is ${task.status.toLowerCase()}. Reopen it before handing it over.`
      );
    }
    if (task.assigned_agent_id && !this.tasks.isActiveAssignee(workspaceId, taskId, fromAgentId)) {
      throw new AppError(403, 'FORBIDDEN', `${fromAgent.display_name} is not working on this task.`);
    }
    if (input.toAgentId === fromAgentId) {
      throw new AppError(400, 'VALIDATION_ERROR', 'Hand the task to a different agent.');
    }
    if (input.nextTaskStatus === 'Completed' || input.nextTaskStatus === 'Cancelled') {
      throw new AppError(400, 'VALIDATION_ERROR', 'A handoff passes work on, so the task has to stay open.');
    }

    if (input.toAgentId) {
      const toAgent = this.agentRepo.findById(workspaceId, input.toAgentId);
      if (!toAgent) {
        throw new AppError(404, 'NOT_FOUND', 'Receiving agent not found in workspace.');
      }
    }

    const nowIso = new Date().toISOString();

    const createdRow = this.db.transaction(() => {
      const version = this.coordRepo.getNextHandoffVersionForTask(workspaceId, taskId);
      this.coordRepo.supersedePreviousPendingHandoffs(workspaceId, taskId);

      const handoff = this.coordRepo.createHandoff({
        id: newId('hnd'),
        workspace_id: workspaceId,
        project_id: task.project_id,
        task_id: taskId,
        version,
        from_agent_id: fromAgentId,
        to_agent_id: input.toAgentId ?? null,
        summary: input.summary,
        work_completed: input.workCompleted,
        files_modified: JSON.stringify(input.filesModified ?? []),
        implementation_decisions: input.implementationDecisions ?? '',
        technical_assumptions: input.technicalAssumptions ?? '',
        tests_executed: input.testsExecuted ?? '',
        test_results: input.testResults ?? '',
        remaining_work: input.remainingWork ?? '',
        known_issues: input.knownIssues ?? '',
        blockers: input.blockers ?? '',
        recommended_next_steps: input.recommendedNextSteps ?? '',
        status: 'pending',
        acknowledged_by_agent_id: null,
        acknowledged_by_user_id: null,
        acknowledged_at: null,
        is_demo: 0,
        created_at: nowIso,
      });

      const shouldTransfer = input.transferTaskOwnership ?? true;
      if (shouldTransfer) {
        // The previous owner lets go of its files so the next one can claim them.
        this.tasks.transferFrom(workspaceId, taskId, [fromAgentId, task.assigned_agent_id ?? fromAgentId], {
          userId: input.actorUserId,
        });

        if (input.toAgentId) {
          this.taskRepo.createAssignment({
            id: newId('asn'),
            task_id: taskId,
            agent_id: input.toAgentId,
            workspace_id: workspaceId,
            role: 'primary',
            status: 'active',
            assigned_by_user_id: input.actorUserId ?? null,
            assigned_at: nowIso,
            released_at: null,
          });
        }

        const nextStatus: TaskStatus =
          input.nextTaskStatus ?? (input.toAgentId ? 'Claimed' : 'Ready');

        this.taskRepo.updateTask(workspaceId, taskId, {
          assignedAgentId: input.toAgentId ?? null,
          status: nextStatus,
          updatedAt: nowIso,
        });
      }

      // Also create a persistent handoff message in the conversation log
      this.coordRepo.createMessage({
        id: newId('msg'),
        workspace_id: workspaceId,
        project_id: task.project_id,
        task_id: taskId,
        thread_id: taskId,
        sender_user_id: input.actorUserId ?? null,
        sender_agent_id: fromAgentId,
        recipient_agent_id: input.toAgentId ?? null,
        recipient_user_id: null,
        message_type: 'handoff',
        content: [`Handoff ${version}: ${input.summary}`, input.recommendedNextSteps || input.remainingWork]
          .filter(Boolean)
          .join('\n'),
        metadata: JSON.stringify({ handoffId: handoff.id, version }),
        is_read: 0,
        read_at: null,
        is_demo: 0,
        created_at: nowIso,
      });

      return handoff;
    });

    const dto = mapHandoffRow(createdRow);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.fromAgentId,
      userId: input.actorUserId ?? null,
      eventType: 'handoff.created',
      title: `${dto.fromAgentName} handed over "${dto.taskTitle}"`,
      description: dto.toAgentName
        ? `To ${dto.toAgentName}: ${dto.summary}`
        : dto.summary,
      metadata: { handoffId: dto.id },
    });

    if (dto.toAgentId) {
      this.activityService.notify({
        workspaceId,
        recipientAgentId: dto.toAgentId,
        type: 'handoff.received',
        title: `Task handoff received: ${dto.taskTitle}`,
        message: `${dto.fromAgentName} submitted Handoff v${dto.version}: ${dto.summary}`,
        link: '/handoffs',
        metadata: { handoffId: dto.id, taskId: dto.taskId, version: dto.version },
      });
    }
    this.activityService.notifyPeople(
      'handoffs',
      {
        workspaceId,
        type: 'handoff.created',
        title: `${dto.fromAgentName} handed over "${dto.taskTitle}"`,
        message: dto.toAgentName ? `Next: ${dto.toAgentName}. ${dto.summary}` : dto.summary,
        link: `/handoffs/${dto.id}`,
      },
      { exceptUserId: input.actorUserId }
    );

    return dto;
  }

  public acknowledgeHandoff(
    workspaceId: string,
    handoffId: string,
    actor: { userId?: string; agentId?: string }
  ): HandoffDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const existing = this.coordRepo.findHandoffById(workspaceId, handoffId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Handoff report not found in workspace.');
    }
    if (existing.status === 'acknowledged') {
      return mapHandoffRow(existing);
    }
    if (existing.status !== 'pending') {
      throw new AppError(409, 'CONFLICT', 'A newer handoff has replaced this one.');
    }
    if (actor.agentId && existing.to_agent_id && existing.to_agent_id !== actor.agentId) {
      throw new AppError(403, 'FORBIDDEN', 'This handoff is addressed to another agent.');
    }
    if (actor.agentId && actor.agentId === existing.from_agent_id) {
      throw new AppError(403, 'FORBIDDEN', 'The agent that wrote a handoff cannot acknowledge it.');
    }

    const nowIso = new Date().toISOString();
    const updated = this.coordRepo.acknowledgeHandoff(
      workspaceId,
      handoffId,
      { agentId: actor.agentId, userId: actor.userId },
      nowIso
    )!;

    const dto = mapHandoffRow(updated);
    const ackLabel = dto.acknowledgedByAgentName || dto.acknowledgedByUserName || 'Recipient';

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: actor.agentId ?? dto.toAgentId,
      userId: actor.userId ?? null,
      eventType: 'handoff.acknowledged',
      title: `${ackLabel} accepted the handoff of "${dto.taskTitle}"`,
      description: dto.summary,
      metadata: { handoffId: dto.id },
    });

    return dto;
  }

  // Activity Timeline
  public listActivityEvents(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      eventType?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    }
  ): ActivityEventDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    return this.coordRepo.listActivityEvents(workspaceId, filters).map(mapActivityEventRow);
  }

  // Notifications
  public listNotifications(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    unreadOnly?: boolean
  ): NotificationDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    return this.coordRepo.listNotifications(workspaceId, actor, unreadOnly).map(mapNotificationRow);
  }

  public markNotificationRead(
    workspaceId: string,
    notificationId: string,
    actor: { userId?: string; agentId?: string }
  ): void {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    if (!this.coordRepo.markNotificationRead(workspaceId, notificationId, actor, new Date().toISOString())) {
      throw new AppError(404, 'NOT_FOUND', 'Notification not found.');
    }
  }

  public markAllNotificationsRead(
    workspaceId: string,
    actor: { userId?: string; agentId?: string }
  ): void {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    this.coordRepo.markAllNotificationsRead(workspaceId, actor, new Date().toISOString());
  }
}
