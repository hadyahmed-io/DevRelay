import { AppDatabase } from '../db/database';
import {
  ActivityEventDTO,
  CoordinationRepository,
  mapActivityEventRow,
  mapNotificationRow,
  NotificationDTO,
} from '../repositories/coordination-repository';
import { eventBroker } from '../events/event-broker';
import { newId } from '../utils/crypto';

export interface RecordActivityInput {
  workspaceId: string;
  projectId?: string | null;
  taskId?: string | null;
  agentId?: string | null;
  userId?: string | null;
  eventType: string;
  title: string;
  description?: string;
  metadata?: Record<string, unknown>;
  isDemo?: boolean;
}

export interface CreateNotificationInput {
  workspaceId: string;
  recipientUserId?: string | null;
  recipientAgentId?: string | null;
  type: string;
  title: string;
  message: string;
  link?: string | null;
  metadata?: Record<string, unknown>;
}

export type NotificationPreference =
  | 'fileConflicts'
  | 'handoffs'
  | 'agentOffline'
  | 'taskBlocked'
  | 'mentions';

export class ActivityService {
  private readonly coordRepo: CoordinationRepository;

  constructor(private readonly db: AppDatabase) {
    this.coordRepo = new CoordinationRepository(db);
  }

  public recordEvent(input: RecordActivityInput): ActivityEventDTO {
    const nowIso = new Date().toISOString();
    const row = this.coordRepo.createActivityEvent({
      id: newId('evt'),
      workspace_id: input.workspaceId,
      project_id: input.projectId ?? null,
      task_id: input.taskId ?? null,
      agent_id: input.agentId ?? null,
      user_id: input.userId ?? null,
      event_type: input.eventType,
      title: input.title,
      description: input.description ?? '',
      metadata: JSON.stringify(input.metadata ?? {}),
      is_demo: input.isDemo ? 1 : 0,
      created_at: nowIso,
    });

    const dto = mapActivityEventRow(row);

    eventBroker.publish({
      id: dto.id,
      workspaceId: dto.workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.agentId,
      type: dto.eventType,
      payload: {
        activity: dto,
        ...(input.metadata ?? {}),
      },
    });

    return dto;
  }

  public notify(input: CreateNotificationInput): NotificationDTO {
    const nowIso = new Date().toISOString();
    const row = this.coordRepo.createNotification({
      id: newId('ntf'),
      workspace_id: input.workspaceId,
      recipient_user_id: input.recipientUserId ?? null,
      recipient_agent_id: input.recipientAgentId ?? null,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
      metadata: JSON.stringify(input.metadata ?? {}),
      is_read: 0,
      read_at: null,
      created_at: nowIso,
    });

    const dto = mapNotificationRow(row);

    eventBroker.publish({
      id: dto.id,
      workspaceId: dto.workspaceId,
      targetUserId: dto.recipientUserId,
      targetAgentId: dto.recipientAgentId,
      type: 'notification.created',
      payload: { notification: dto },
    });

    return dto;
  }

  /** Notifies the people in a workspace who left this kind of notification switched on. */
  public notifyPeople(
    preference: NotificationPreference,
    input: Omit<CreateNotificationInput, 'recipientUserId' | 'recipientAgentId'>,
    options: { exceptUserId?: string | null; onlyUserId?: string } = {}
  ): void {
    const members = this.db.all<{ id: string; notification_preferences: string }>(
      `SELECT u.id, u.notification_preferences FROM users u
       INNER JOIN workspace_members m ON m.user_id = u.id
       WHERE m.workspace_id = ?`,
      input.workspaceId
    );
    for (const member of members) {
      if (member.id === options.exceptUserId) continue;
      if (options.onlyUserId && member.id !== options.onlyUserId) continue;
      let wanted = true;
      try {
        wanted = JSON.parse(member.notification_preferences)[preference] !== false;
      } catch {
        // Unreadable preferences count as the default: on.
      }
      if (wanted) this.notify({ ...input, recipientUserId: member.id });
    }
  }
}
