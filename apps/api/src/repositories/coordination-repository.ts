import { AppDatabase } from '../db/database';
import { MessageType } from '../validation/schemas';

/** Whoever is looking: one of the two is set. */
export interface Reader {
  userId?: string;
  agentId?: string;
}

export function clampLimit(value: number | undefined, fallback: number, max: number): number {
  return value && Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

export interface MessageRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  task_id: string | null;
  thread_id: string | null;
  sender_user_id: string | null;
  sender_agent_id: string | null;
  recipient_agent_id: string | null;
  recipient_user_id: string | null;
  message_type: MessageType;
  content: string;
  metadata: string;
  is_read: number;
  read_at: string | null;
  is_demo: number;
  created_at: string;
  sender_user_name?: string | null;
  sender_agent_name?: string | null;
  recipient_agent_name?: string | null;
  recipient_user_name?: string | null;
  project_name?: string | null;
  task_title?: string | null;
  seen_by_reader?: number;
  seen_at?: string | null;
}

export interface MessageDTO {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  threadId: string | null;
  senderUserId: string | null;
  senderUserName: string | null;
  senderAgentId: string | null;
  senderAgentName: string | null;
  recipientAgentId: string | null;
  recipientAgentName: string | null;
  recipientUserId: string | null;
  recipientUserName: string | null;
  messageType: MessageType;
  content: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  isDemo: boolean;
  createdAt: string;
}

export function mapMessageRow(row: MessageRow): MessageDTO {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.metadata);
  } catch {
    meta = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    taskId: row.task_id,
    taskTitle: row.task_title ?? null,
    threadId: row.thread_id,
    senderUserId: row.sender_user_id,
    senderUserName: row.sender_user_name ?? null,
    senderAgentId: row.sender_agent_id,
    senderAgentName: row.sender_agent_name ?? null,
    recipientAgentId: row.recipient_agent_id,
    recipientAgentName: row.recipient_agent_name ?? null,
    recipientUserId: row.recipient_user_id,
    recipientUserName: row.recipient_user_name ?? null,
    messageType: row.message_type,
    content: row.content,
    metadata: meta,
    isRead: Boolean(row.seen_by_reader),
    readAt: row.seen_at ?? null,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

export interface HandoffRow {
  id: string;
  workspace_id: string;
  project_id: string;
  task_id: string;
  version: number;
  from_agent_id: string;
  to_agent_id: string | null;
  summary: string;
  work_completed: string;
  files_modified: string;
  implementation_decisions: string;
  technical_assumptions: string;
  tests_executed: string;
  test_results: string;
  remaining_work: string;
  known_issues: string;
  blockers: string;
  recommended_next_steps: string;
  status: 'pending' | 'acknowledged' | 'superseded';
  acknowledged_by_agent_id: string | null;
  acknowledged_by_user_id: string | null;
  acknowledged_at: string | null;
  is_demo: number;
  created_at: string;
  project_name?: string | null;
  task_title?: string | null;
  from_agent_name?: string | null;
  to_agent_name?: string | null;
  acknowledged_by_agent_name?: string | null;
  acknowledged_by_user_name?: string | null;
}

export interface HandoffDTO {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  taskId: string;
  taskTitle: string | null;
  version: number;
  fromAgentId: string;
  fromAgentName: string | null;
  toAgentId: string | null;
  toAgentName: string | null;
  summary: string;
  workCompleted: string;
  filesModified: string[];
  implementationDecisions: string;
  technicalAssumptions: string;
  testsExecuted: string;
  testResults: string;
  remainingWork: string;
  knownIssues: string;
  blockers: string;
  recommendedNextSteps: string;
  status: 'pending' | 'acknowledged' | 'superseded';
  acknowledgedByAgentId: string | null;
  acknowledgedByAgentName: string | null;
  acknowledgedByUserId: string | null;
  acknowledgedByUserName: string | null;
  acknowledgedAt: string | null;
  isDemo: boolean;
  createdAt: string;
}

export function mapHandoffRow(row: HandoffRow): HandoffDTO {
  let files: string[] = [];
  try {
    files = JSON.parse(row.files_modified);
  } catch {
    files = [];
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    taskId: row.task_id,
    taskTitle: row.task_title ?? null,
    version: row.version,
    fromAgentId: row.from_agent_id,
    fromAgentName: row.from_agent_name ?? null,
    toAgentId: row.to_agent_id,
    toAgentName: row.to_agent_name ?? null,
    summary: row.summary,
    workCompleted: row.work_completed,
    filesModified: files,
    implementationDecisions: row.implementation_decisions,
    technicalAssumptions: row.technical_assumptions,
    testsExecuted: row.tests_executed,
    testResults: row.test_results,
    remainingWork: row.remaining_work,
    knownIssues: row.known_issues,
    blockers: row.blockers,
    recommendedNextSteps: row.recommended_next_steps,
    status: row.status,
    acknowledgedByAgentId: row.acknowledged_by_agent_id,
    acknowledgedByAgentName: row.acknowledged_by_agent_name ?? null,
    acknowledgedByUserId: row.acknowledged_by_user_id,
    acknowledgedByUserName: row.acknowledged_by_user_name ?? null,
    acknowledgedAt: row.acknowledged_at,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

export interface ActivityEventRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  task_id: string | null;
  agent_id: string | null;
  user_id: string | null;
  event_type: string;
  title: string;
  description: string;
  metadata: string;
  is_demo: number;
  created_at: string;
  project_name?: string | null;
  task_title?: string | null;
  agent_name?: string | null;
  user_name?: string | null;
}

export interface ActivityEventDTO {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  userId: string | null;
  userName: string | null;
  eventType: string;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
  isDemo: boolean;
  createdAt: string;
}

export function mapActivityEventRow(row: ActivityEventRow): ActivityEventDTO {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.metadata);
  } catch {
    meta = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    taskId: row.task_id,
    taskTitle: row.task_title ?? null,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    userId: row.user_id,
    userName: row.user_name ?? null,
    eventType: row.event_type,
    title: row.title,
    description: row.description,
    metadata: meta,
    isDemo: Boolean(row.is_demo),
    createdAt: row.created_at,
  };
}

export interface NotificationRow {
  id: string;
  workspace_id: string;
  recipient_user_id: string | null;
  recipient_agent_id: string | null;
  type: string;
  title: string;
  message: string;
  link: string | null;
  metadata: string;
  is_read: number;
  read_at: string | null;
  created_at: string;
}

export interface NotificationDTO {
  id: string;
  workspaceId: string;
  recipientUserId: string | null;
  recipientAgentId: string | null;
  type: string;
  title: string;
  message: string;
  link: string | null;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export function mapNotificationRow(row: NotificationRow): NotificationDTO {
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(row.metadata);
  } catch {
    meta = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    recipientUserId: row.recipient_user_id,
    recipientAgentId: row.recipient_agent_id,
    type: row.type,
    title: row.title,
    message: row.message,
    link: row.link,
    metadata: meta,
    isRead: Boolean(row.is_read),
    readAt: row.read_at,
    createdAt: row.created_at,
  };
}

export class CoordinationRepository {
  constructor(private readonly db: AppDatabase) {}

  // Messages
  private static readonly MESSAGE_SELECT = `
    SELECT m.*,
      su.name AS sender_user_name,
      sa.display_name AS sender_agent_name,
      ra.display_name AS recipient_agent_name,
      ru.name AS recipient_user_name,
      p.name AS project_name,
      t.title AS task_title,
      (mr.read_at IS NOT NULL OR COALESCE(m.sender_user_id, m.sender_agent_id) = ?) AS seen_by_reader,
      mr.read_at AS seen_at
    FROM messages m
    LEFT JOIN message_reads mr ON mr.message_id = m.id AND mr.reader_id = ?
    LEFT JOIN users su ON su.id = m.sender_user_id
    LEFT JOIN agents sa ON sa.id = m.sender_agent_id
    LEFT JOIN agents ra ON ra.id = m.recipient_agent_id
    LEFT JOIN users ru ON ru.id = m.recipient_user_id
    LEFT JOIN projects p ON p.id = m.project_id
    LEFT JOIN tasks t ON t.id = m.task_id`;

  /**
   * People see everything except other people's private messages. Agents see what they sent,
   * what was sent to them, and what was sent to everyone.
   */
  private messageVisibility(reader: Reader): { sql: string; params: string[] } {
    if (reader.agentId) {
      return {
        sql: `(m.sender_agent_id = ? OR m.recipient_agent_id = ? OR (m.recipient_agent_id IS NULL AND m.recipient_user_id IS NULL))`,
        params: [reader.agentId, reader.agentId],
      };
    }
    const userId = reader.userId ?? '';
    return {
      sql: `(m.recipient_user_id IS NULL OR m.recipient_user_id = ? OR m.sender_user_id = ?)`,
      params: [userId, userId],
    };
  }

  public findMessageById(workspaceId: string, messageId: string, reader: Reader = {}): MessageRow | undefined {
    const readerId = reader.agentId ?? reader.userId ?? '';
    const visible = this.messageVisibility(reader);
    return this.db.get<MessageRow>(
      `${CoordinationRepository.MESSAGE_SELECT} WHERE m.workspace_id = ? AND m.id = ? AND ${visible.sql}`,
      readerId,
      readerId,
      workspaceId,
      messageId,
      ...visible.params
    );
  }

  /** The newest matching messages, oldest first. */
  public listMessages(
    workspaceId: string,
    reader: Reader,
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      messageType?: string;
      search?: string;
      unreadOnly?: boolean;
      limit?: number;
    }
  ): MessageRow[] {
    const readerId = reader.agentId ?? reader.userId ?? '';
    const visible = this.messageVisibility(reader);
    let sql = `${CoordinationRepository.MESSAGE_SELECT} WHERE m.workspace_id = ? AND ${visible.sql}`;
    const params: Array<string | number> = [readerId, readerId, workspaceId, ...visible.params];

    if (filters?.projectId) {
      sql += ` AND m.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.taskId) {
      sql += ` AND m.task_id = ?`;
      params.push(filters.taskId);
    }
    if (filters?.agentId) {
      sql += ` AND (m.sender_agent_id = ? OR m.recipient_agent_id = ? OR m.message_type = 'broadcast')`;
      params.push(filters.agentId, filters.agentId);
    }
    if (filters?.messageType) {
      sql += ` AND m.message_type = ?`;
      params.push(filters.messageType);
    }
    if (filters?.unreadOnly) {
      sql += ` AND mr.read_at IS NULL AND COALESCE(m.sender_user_id, m.sender_agent_id, '') != ?`;
      params.push(readerId);
    }
    if (filters?.search) {
      sql += ` AND LOWER(m.content) LIKE LOWER(?)`;
      params.push(`%${filters.search}%`);
    }

    sql += ` ORDER BY m.created_at DESC, m.rowid DESC LIMIT ?`;
    params.push(clampLimit(filters?.limit, 200, 500));
    return this.db.all<MessageRow>(sql, ...params).reverse();
  }

  public createMessage(msg: MessageRow): MessageRow {
    this.db.run(
      `INSERT INTO messages (
        id, workspace_id, project_id, task_id, thread_id,
        sender_user_id, sender_agent_id, recipient_agent_id, recipient_user_id,
        message_type, content, metadata, is_read, read_at, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      msg.id,
      msg.workspace_id,
      msg.project_id,
      msg.task_id,
      msg.thread_id,
      msg.sender_user_id,
      msg.sender_agent_id,
      msg.recipient_agent_id,
      msg.recipient_user_id,
      msg.message_type,
      msg.content,
      msg.metadata,
      msg.is_read,
      msg.read_at,
      msg.is_demo,
      msg.created_at
    );

    return this.findMessageById(msg.workspace_id, msg.id, {
      agentId: msg.sender_user_id ? undefined : (msg.sender_agent_id ?? undefined),
      userId: msg.sender_user_id ?? undefined,
    })!;
  }

  public markMessageRead(workspaceId: string, messageId: string, reader: Reader, nowIso: string): MessageRow | undefined {
    if (!this.findMessageById(workspaceId, messageId, reader)) return undefined;
    this.db.run(
      `INSERT OR IGNORE INTO message_reads (message_id, reader_id, read_at) VALUES (?, ?, ?)`,
      messageId,
      reader.agentId ?? reader.userId ?? '',
      nowIso
    );
    return this.findMessageById(workspaceId, messageId, reader);
  }

  public markAllMessagesRead(workspaceId: string, reader: Reader, nowIso: string): number {
    const visible = this.messageVisibility(reader);
    return this.db.run(
      `INSERT OR IGNORE INTO message_reads (message_id, reader_id, read_at)
       SELECT m.id, ?, ? FROM messages m WHERE m.workspace_id = ? AND ${visible.sql}`,
      reader.agentId ?? reader.userId ?? '',
      nowIso,
      workspaceId,
      ...visible.params
    ).changes;
  }

  // Handoffs
  public findHandoffById(workspaceId: string, handoffId: string): HandoffRow | undefined {
    return this.db.get<HandoffRow>(
      `SELECT h.*,
        p.name AS project_name,
        t.title AS task_title,
        fa.display_name AS from_agent_name,
        ta.display_name AS to_agent_name,
        aa.display_name AS acknowledged_by_agent_name,
        au.name AS acknowledged_by_user_name
       FROM handoffs h
       LEFT JOIN projects p ON p.id = h.project_id
       LEFT JOIN tasks t ON t.id = h.task_id
       LEFT JOIN agents fa ON fa.id = h.from_agent_id
       LEFT JOIN agents ta ON ta.id = h.to_agent_id
       LEFT JOIN agents aa ON aa.id = h.acknowledged_by_agent_id
       LEFT JOIN users au ON au.id = h.acknowledged_by_user_id
       WHERE h.workspace_id = ? AND h.id = ?`,
      workspaceId,
      handoffId
    );
  }

  public listHandoffs(
    workspaceId: string,
    filters?: { projectId?: string; taskId?: string; agentId?: string; status?: string }
  ): HandoffRow[] {
    let sql = `
      SELECT h.*,
        p.name AS project_name,
        t.title AS task_title,
        fa.display_name AS from_agent_name,
        ta.display_name AS to_agent_name,
        aa.display_name AS acknowledged_by_agent_name,
        au.name AS acknowledged_by_user_name
      FROM handoffs h
      LEFT JOIN projects p ON p.id = h.project_id
      LEFT JOIN tasks t ON t.id = h.task_id
      LEFT JOIN agents fa ON fa.id = h.from_agent_id
      LEFT JOIN agents ta ON ta.id = h.to_agent_id
      LEFT JOIN agents aa ON aa.id = h.acknowledged_by_agent_id
      LEFT JOIN users au ON au.id = h.acknowledged_by_user_id
      WHERE h.workspace_id = ?
    `;
    const params: string[] = [workspaceId];

    if (filters?.projectId) {
      sql += ` AND h.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.taskId) {
      sql += ` AND h.task_id = ?`;
      params.push(filters.taskId);
    }
    if (filters?.agentId) {
      sql += ` AND (h.from_agent_id = ? OR h.to_agent_id = ?)`;
      params.push(filters.agentId, filters.agentId);
    }
    if (filters?.status) {
      sql += ` AND h.status = ?`;
      params.push(filters.status);
    }

    sql += ` ORDER BY h.created_at DESC, h.version DESC`;
    return this.db.all<HandoffRow>(sql, ...params);
  }

  public getNextHandoffVersionForTask(workspaceId: string, taskId: string): number {
    const row = this.db.get<{ max_version: number | null }>(
      `SELECT MAX(version) AS max_version FROM handoffs WHERE workspace_id = ? AND task_id = ?`,
      workspaceId,
      taskId
    );
    return (row?.max_version ?? 0) + 1;
  }

  public supersedePreviousPendingHandoffs(workspaceId: string, taskId: string): void {
    this.db.run(
      `UPDATE handoffs SET status = 'superseded' WHERE workspace_id = ? AND task_id = ? AND status = 'pending'`,
      workspaceId,
      taskId
    );
  }

  public createHandoff(handoff: HandoffRow): HandoffRow {
    this.db.run(
      `INSERT INTO handoffs (
        id, workspace_id, project_id, task_id, version, from_agent_id, to_agent_id,
        summary, work_completed, files_modified, implementation_decisions,
        technical_assumptions, tests_executed, test_results, remaining_work,
        known_issues, blockers, recommended_next_steps, status,
        acknowledged_by_agent_id, acknowledged_by_user_id, acknowledged_at,
        is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      handoff.id,
      handoff.workspace_id,
      handoff.project_id,
      handoff.task_id,
      handoff.version,
      handoff.from_agent_id,
      handoff.to_agent_id,
      handoff.summary,
      handoff.work_completed,
      handoff.files_modified,
      handoff.implementation_decisions,
      handoff.technical_assumptions,
      handoff.tests_executed,
      handoff.test_results,
      handoff.remaining_work,
      handoff.known_issues,
      handoff.blockers,
      handoff.recommended_next_steps,
      handoff.status,
      handoff.acknowledged_by_agent_id,
      handoff.acknowledged_by_user_id,
      handoff.acknowledged_at,
      handoff.is_demo,
      handoff.created_at
    );

    return this.findHandoffById(handoff.workspace_id, handoff.id)!;
  }

  public acknowledgeHandoff(
    workspaceId: string,
    handoffId: string,
    actor: { agentId?: string | null; userId?: string | null },
    nowIso: string
  ): HandoffRow | undefined {
    this.db.run(
      `UPDATE handoffs
       SET status = 'acknowledged',
           acknowledged_by_agent_id = ?,
           acknowledged_by_user_id = ?,
           acknowledged_at = ?
       WHERE workspace_id = ? AND id = ?`,
      actor.agentId ?? null,
      actor.userId ?? null,
      nowIso,
      workspaceId,
      handoffId
    );
    return this.findHandoffById(workspaceId, handoffId);
  }

  // Activity Events
  public createActivityEvent(event: ActivityEventRow): ActivityEventRow {
    this.db.run(
      `INSERT INTO activity_events (
        id, workspace_id, project_id, task_id, agent_id, user_id,
        event_type, title, description, metadata, is_demo, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      event.id,
      event.workspace_id,
      event.project_id,
      event.task_id,
      event.agent_id,
      event.user_id,
      event.event_type,
      event.title,
      event.description,
      event.metadata,
      event.is_demo,
      event.created_at
    );
    return this.db.get<ActivityEventRow>(
      `SELECT ae.*,
        p.name AS project_name,
        t.title AS task_title,
        a.display_name AS agent_name,
        u.name AS user_name
       FROM activity_events ae
       LEFT JOIN projects p ON p.id = ae.project_id
       LEFT JOIN tasks t ON t.id = ae.task_id
       LEFT JOIN agents a ON a.id = ae.agent_id
       LEFT JOIN users u ON u.id = ae.user_id
       WHERE ae.id = ?`,
      event.id
    )!;
  }

  public listActivityEvents(
    workspaceId: string,
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      eventType?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    }
  ): ActivityEventRow[] {
    let sql = `
      SELECT ae.*,
        p.name AS project_name,
        t.title AS task_title,
        a.display_name AS agent_name,
        u.name AS user_name
      FROM activity_events ae
      LEFT JOIN projects p ON p.id = ae.project_id
      LEFT JOIN tasks t ON t.id = ae.task_id
      LEFT JOIN agents a ON a.id = ae.agent_id
      LEFT JOIN users u ON u.id = ae.user_id
      WHERE ae.workspace_id = ?
    `;
    const params: Array<string | number> = [workspaceId];

    if (filters?.projectId) {
      sql += ` AND ae.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.taskId) {
      sql += ` AND ae.task_id = ?`;
      params.push(filters.taskId);
    }
    if (filters?.agentId) {
      sql += ` AND ae.agent_id = ?`;
      params.push(filters.agentId);
    }
    if (filters?.eventType) {
      sql += ` AND ae.event_type LIKE ?`;
      params.push(`${filters.eventType}%`);
    }
    if (filters?.fromDate) {
      sql += ` AND ae.created_at >= ?`;
      params.push(filters.fromDate);
    }
    if (filters?.toDate) {
      sql += ` AND ae.created_at <= ?`;
      params.push(filters.toDate);
    }

    sql += ` ORDER BY ae.created_at DESC, ae.rowid DESC LIMIT ?`;
    params.push(clampLimit(filters?.limit, 150, 500));

    return this.db.all<ActivityEventRow>(sql, ...params);
  }

  // Notifications
  public createNotification(notif: NotificationRow): NotificationRow {
    this.db.run(
      `INSERT INTO notifications (
        id, workspace_id, recipient_user_id, recipient_agent_id,
        type, title, message, link, metadata, is_read, read_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      notif.id,
      notif.workspace_id,
      notif.recipient_user_id,
      notif.recipient_agent_id,
      notif.type,
      notif.title,
      notif.message,
      notif.link,
      notif.metadata,
      notif.is_read,
      notif.read_at,
      notif.created_at
    );
    return notif;
  }

  public listNotifications(
    workspaceId: string,
    target: { userId?: string; agentId?: string },
    unreadOnly?: boolean
  ): NotificationRow[] {
    let sql = `SELECT * FROM notifications WHERE workspace_id = ?`;
    const params: string[] = [workspaceId];

    if (target.userId) {
      sql += ` AND recipient_user_id = ?`;
      params.push(target.userId);
    } else if (target.agentId) {
      sql += ` AND recipient_agent_id = ?`;
      params.push(target.agentId);
    }

    if (unreadOnly) {
      sql += ` AND is_read = 0`;
    }

    sql += ` ORDER BY created_at DESC LIMIT 100`;
    return this.db.all<NotificationRow>(sql, ...params);
  }

  public markNotificationRead(
    workspaceId: string,
    notificationId: string,
    target: Reader,
    nowIso: string
  ): boolean {
    const column = target.agentId ? 'recipient_agent_id' : 'recipient_user_id';
    return (
      this.db.run(
        `UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?)
         WHERE workspace_id = ? AND id = ? AND ${column} = ?`,
        nowIso,
        workspaceId,
        notificationId,
        target.agentId ?? target.userId ?? ''
      ).changes > 0
    );
  }

  public markAllNotificationsRead(workspaceId: string, target: Reader, nowIso: string): void {
    const column = target.agentId ? 'recipient_agent_id' : 'recipient_user_id';
    this.db.run(
      `UPDATE notifications SET is_read = 1, read_at = ?
       WHERE workspace_id = ? AND ${column} = ? AND is_read = 0`,
      nowIso,
      workspaceId,
      target.agentId ?? target.userId ?? ''
    );
  }
}
