import { AppDatabase } from '../db/database';
import { TaskPriority, TaskStatus } from '../validation/schemas';

export interface TaskRow {
  id: string;
  workspace_id: string;
  project_id: string;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  assigned_agent_id: string | null;
  allow_shared_assignment: number;
  acceptance_criteria: string;
  relevant_files?: string;
  instructions?: string;
  labels: string;
  due_date: string | null;
  archived: number;
  is_demo: number;
  created_by_user_id: string | null;
  created_by_agent_id: string | null;
  created_at: string;
  updated_at: string;
  project_name?: string | null;
  assigned_agent_name?: string | null;
  assigned_agent_status?: string | null;
  created_by_user_name?: string | null;
  comment_count?: number;
  handoff_count?: number;
  latest_execution_id?: string | null;
  latest_execution_status?: string | null;
}

export interface TaskAssignmentRow {
  id: string;
  task_id: string;
  agent_id: string;
  workspace_id: string;
  role: 'primary' | 'collaborator' | 'reviewer';
  status: 'active' | 'transferred' | 'completed' | 'released';
  assigned_by_user_id: string | null;
  assigned_at: string;
  released_at: string | null;
  agent_name?: string;
}

export interface TaskDependencyRow {
  id: string;
  workspace_id: string;
  task_id: string;
  depends_on_task_id: string;
  created_at: string;
  depends_on_title?: string;
  depends_on_status?: TaskStatus;
}

export interface TaskCommentRow {
  id: string;
  workspace_id: string;
  task_id: string;
  author_user_id: string | null;
  author_agent_id: string | null;
  content: string;
  created_at: string;
  updated_at: string;
  author_user_name?: string | null;
  author_agent_name?: string | null;
}

export interface TaskDTO {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  assignedAgentId: string | null;
  assignedAgentName: string | null;
  assignedAgentStatus: string | null;
  allowSharedAssignment: boolean;
  acceptanceCriteria: string[];
  relevantFiles: string[];
  instructions: string;
  labels: string[];
  dueDate: string | null;
  archived: boolean;
  isDemo: boolean;
  createdByUserId: string | null;
  createdByUserName: string | null;
  createdByAgentId: string | null;
  createdAt: string;
  updatedAt: string;
  commentCount: number;
  handoffCount: number;
  latestExecutionId: string | null;
  latestExecutionStatus: string | null;
  dependencies: Array<{
    id: string;
    dependsOnTaskId: string;
    dependsOnTitle: string;
    dependsOnStatus: TaskStatus;
  }>;
  isBlockedByDependencies: boolean;
  assignments: Array<{
    id: string;
    agentId: string;
    agentName: string;
    role: string;
    status: string;
    assignedAt: string;
  }>;
}

export class TaskRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(workspaceId: string, taskId: string): TaskRow | undefined {
    return this.db.get<TaskRow>(
      `SELECT t.*,
        p.name AS project_name,
        a.display_name AS assigned_agent_name,
        a.status AS assigned_agent_status,
        u.name AS created_by_user_name,
        (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count,
        (SELECT COUNT(*) FROM handoffs h WHERE h.task_id = t.id) AS handoff_count,
        (SELECT e.id FROM executions e WHERE e.task_id = t.id ORDER BY e.created_at DESC LIMIT 1) AS latest_execution_id,
        (SELECT e.status FROM executions e WHERE e.task_id = t.id ORDER BY e.created_at DESC LIMIT 1) AS latest_execution_status
       FROM tasks t
       LEFT JOIN projects p ON p.id = t.project_id
       LEFT JOIN agents a ON a.id = t.assigned_agent_id
       LEFT JOIN users u ON u.id = t.created_by_user_id
       WHERE t.workspace_id = ? AND t.id = ?`,
      workspaceId,
      taskId
    );
  }

  public listByWorkspace(
    workspaceId: string,
    filters?: {
      projectId?: string;
      assignedAgentId?: string;
      status?: string;
      priority?: string;
      includeArchived?: boolean;
      search?: string;
    }
  ): TaskRow[] {
    let sql = `
      SELECT t.*,
        p.name AS project_name,
        a.display_name AS assigned_agent_name,
        a.status AS assigned_agent_status,
        u.name AS created_by_user_name,
        (SELECT COUNT(*) FROM task_comments tc WHERE tc.task_id = t.id) AS comment_count,
        (SELECT COUNT(*) FROM handoffs h WHERE h.task_id = t.id) AS handoff_count,
        (SELECT e.id FROM executions e WHERE e.task_id = t.id ORDER BY e.created_at DESC LIMIT 1) AS latest_execution_id,
        (SELECT e.status FROM executions e WHERE e.task_id = t.id ORDER BY e.created_at DESC LIMIT 1) AS latest_execution_status
      FROM tasks t
      LEFT JOIN projects p ON p.id = t.project_id
      LEFT JOIN agents a ON a.id = t.assigned_agent_id
      LEFT JOIN users u ON u.id = t.created_by_user_id
      WHERE t.workspace_id = ?
    `;
    const params: Array<string | number> = [workspaceId];

    if (!filters?.includeArchived) {
      sql += ` AND t.archived = 0`;
    }
    if (filters?.projectId) {
      sql += ` AND t.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.assignedAgentId) {
      sql += ` AND t.assigned_agent_id = ?`;
      params.push(filters.assignedAgentId);
    }
    if (filters?.status) {
      sql += ` AND t.status = ?`;
      params.push(filters.status);
    }
    if (filters?.priority) {
      sql += ` AND t.priority = ?`;
      params.push(filters.priority);
    }
    if (filters?.search) {
      sql += ` AND (LOWER(t.title) LIKE LOWER(?) OR LOWER(t.description) LIKE LOWER(?))`;
      params.push(`%${filters.search}%`, `%${filters.search}%`);
    }

    sql += ` ORDER BY
      CASE t.priority
        WHEN 'Critical' THEN 0
        WHEN 'High' THEN 1
        WHEN 'Medium' THEN 2
        WHEN 'Low' THEN 3
        ELSE 4
      END ASC,
      t.updated_at DESC`;

    return this.db.all<TaskRow>(sql, ...params);
  }

  public createTask(task: TaskRow): TaskRow {
    this.db.run(
      `INSERT INTO tasks (
        id, workspace_id, project_id, title, description, priority, status,
        assigned_agent_id, allow_shared_assignment, acceptance_criteria,
        relevant_files, instructions, labels,
        due_date, archived, is_demo, created_by_user_id, created_by_agent_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      task.id,
      task.workspace_id,
      task.project_id,
      task.title,
      task.description,
      task.priority,
      task.status,
      task.assigned_agent_id,
      task.allow_shared_assignment,
      task.acceptance_criteria,
      task.relevant_files ?? '[]',
      task.instructions ?? '',
      task.labels,
      task.due_date,
      task.archived,
      task.is_demo,
      task.created_by_user_id,
      task.created_by_agent_id,
      task.created_at,
      task.updated_at
    );

    return this.findById(task.workspace_id, task.id)!;
  }

  public updateTask(
    workspaceId: string,
    taskId: string,
    updates: {
      title?: string;
      description?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
      assignedAgentId?: string | null;
      allowSharedAssignment?: number;
      acceptanceCriteria?: string;
      relevantFiles?: string;
      instructions?: string;
      labels?: string;
      dueDate?: string | null;
      archived?: number;
      updatedAt: string;
    }
  ): TaskRow | undefined {
    const existing = this.findById(workspaceId, taskId);
    if (!existing) return undefined;

    this.db.run(
      `UPDATE tasks
       SET title = ?, description = ?, priority = ?, status = ?,
           assigned_agent_id = ?, allow_shared_assignment = ?,
           acceptance_criteria = ?, relevant_files = ?, instructions = ?,
           labels = ?, due_date = ?,
           archived = ?, updated_at = ?
       WHERE workspace_id = ? AND id = ?`,
      updates.title ?? existing.title,
      updates.description ?? existing.description,
      updates.priority ?? existing.priority,
      updates.status ?? existing.status,
      updates.assignedAgentId !== undefined ? updates.assignedAgentId : existing.assigned_agent_id,
      updates.allowSharedAssignment ?? existing.allow_shared_assignment,
      updates.acceptanceCriteria ?? existing.acceptance_criteria,
      updates.relevantFiles ?? (existing.relevant_files ?? '[]'),
      updates.instructions ?? (existing.instructions ?? ''),
      updates.labels ?? existing.labels,
      updates.dueDate !== undefined ? updates.dueDate : existing.due_date,
      updates.archived ?? existing.archived,
      updates.updatedAt,
      workspaceId,
      taskId
    );

    return this.findById(workspaceId, taskId);
  }

  public deleteTask(workspaceId: string, taskId: string): boolean {
    const res = this.db.run('DELETE FROM tasks WHERE workspace_id = ? AND id = ?', workspaceId, taskId);
    return res.changes > 0;
  }

  // Dependencies
  public setDependencies(
    workspaceId: string,
    taskId: string,
    dependencyIds: Array<{ id: string; dependsOnTaskId: string; createdAt: string }>
  ): void {
    this.db.run('DELETE FROM task_dependencies WHERE workspace_id = ? AND task_id = ?', workspaceId, taskId);
    for (const dep of dependencyIds) {
      if (dep.dependsOnTaskId === taskId) continue;
      this.db.run(
        `INSERT OR IGNORE INTO task_dependencies (id, workspace_id, task_id, depends_on_task_id, created_at)
         VALUES (?, ?, ?, ?, ?)`,
        dep.id,
        workspaceId,
        taskId,
        dep.dependsOnTaskId,
        dep.createdAt
      );
    }
  }

  public getDependenciesForTask(workspaceId: string, taskId: string): TaskDependencyRow[] {
    return this.db.all<TaskDependencyRow>(
      `SELECT td.*, t.title AS depends_on_title, t.status AS depends_on_status
       FROM task_dependencies td
       INNER JOIN tasks t ON t.id = td.depends_on_task_id
       WHERE td.workspace_id = ? AND td.task_id = ?`,
      workspaceId,
      taskId
    );
  }

  // Assignments
  public getAssignmentsForTask(workspaceId: string, taskId: string): TaskAssignmentRow[] {
    return this.db.all<TaskAssignmentRow>(
      `SELECT ta.*, a.display_name AS agent_name
       FROM task_assignments ta
       INNER JOIN agents a ON a.id = ta.agent_id
       WHERE ta.workspace_id = ? AND ta.task_id = ?
       ORDER BY ta.assigned_at DESC`,
      workspaceId,
      taskId
    );
  }

  public createAssignment(assignment: TaskAssignmentRow): void {
    this.db.run(
      `INSERT INTO task_assignments (
        id, task_id, agent_id, workspace_id, role, status, assigned_by_user_id, assigned_at, released_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      assignment.id,
      assignment.task_id,
      assignment.agent_id,
      assignment.workspace_id,
      assignment.role,
      assignment.status,
      assignment.assigned_by_user_id,
      assignment.assigned_at,
      assignment.released_at
    );
  }

  /** Ends every active assignment on a task, or one agent's. */
  public releaseAssignments(
    workspaceId: string,
    taskId: string,
    newStatus: 'transferred' | 'completed' | 'released',
    nowIso: string,
    agentId?: string
  ): void {
    this.db.run(
      `UPDATE task_assignments SET status = ?, released_at = ?
       WHERE workspace_id = ? AND task_id = ? AND status = 'active' AND (? IS NULL OR agent_id = ?)`,
      newStatus,
      nowIso,
      workspaceId,
      taskId,
      agentId ?? null,
      agentId ?? null
    );
  }

  // Comments
  public listComments(workspaceId: string, taskId: string): TaskCommentRow[] {
    return this.db.all<TaskCommentRow>(
      `SELECT tc.*, u.name AS author_user_name, a.display_name AS author_agent_name
       FROM task_comments tc
       LEFT JOIN users u ON u.id = tc.author_user_id
       LEFT JOIN agents a ON a.id = tc.author_agent_id
       WHERE tc.workspace_id = ? AND tc.task_id = ?
       ORDER BY tc.created_at ASC`,
      workspaceId,
      taskId
    );
  }

  public addComment(comment: TaskCommentRow): TaskCommentRow {
    this.db.run(
      `INSERT INTO task_comments (
        id, workspace_id, task_id, author_user_id, author_agent_id, content, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      comment.id,
      comment.workspace_id,
      comment.task_id,
      comment.author_user_id,
      comment.author_agent_id,
      comment.content,
      comment.created_at,
      comment.updated_at
    );
    return this.db.get<TaskCommentRow>(
      `SELECT tc.*, u.name AS author_user_name, a.display_name AS author_agent_name
       FROM task_comments tc
       LEFT JOIN users u ON u.id = tc.author_user_id
       LEFT JOIN agents a ON a.id = tc.author_agent_id
       WHERE tc.id = ?`,
      comment.id
    )!;
  }

  public hydrateTaskDTO(row: TaskRow): TaskDTO {
    let criteria: string[] = [];
    let relevantFiles: string[] = [];
    let labels: string[] = [];
    try {
      criteria = JSON.parse(row.acceptance_criteria);
    } catch {
      criteria = [];
    }
    try {
      relevantFiles = JSON.parse(row.relevant_files ?? '[]');
    } catch {
      relevantFiles = [];
    }
    try {
      labels = JSON.parse(row.labels);
    } catch {
      labels = [];
    }

    const deps = this.getDependenciesForTask(row.workspace_id, row.id);
    const assignments = this.getAssignmentsForTask(row.workspace_id, row.id);
    const isBlockedByDependencies = deps.some((d) => d.depends_on_status !== 'Completed');

    return {
      id: row.id,
      workspaceId: row.workspace_id,
      projectId: row.project_id,
      projectName: row.project_name ?? null,
      title: row.title,
      description: row.description,
      priority: row.priority,
      status: row.status,
      assignedAgentId: row.assigned_agent_id,
      assignedAgentName: row.assigned_agent_name ?? null,
      assignedAgentStatus: row.assigned_agent_status ?? null,
      allowSharedAssignment: Boolean(row.allow_shared_assignment),
      acceptanceCriteria: criteria,
      relevantFiles,
      instructions: row.instructions ?? '',
      labels,
      dueDate: row.due_date,
      archived: Boolean(row.archived),
      isDemo: Boolean(row.is_demo),
      createdByUserId: row.created_by_user_id,
      createdByUserName: row.created_by_user_name ?? null,
      createdByAgentId: row.created_by_agent_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      commentCount: Number(row.comment_count ?? 0),
      handoffCount: Number(row.handoff_count ?? 0),
      latestExecutionId: row.latest_execution_id ?? null,
      latestExecutionStatus: row.latest_execution_status ?? null,
      dependencies: deps.map((d) => ({
        id: d.id,
        dependsOnTaskId: d.depends_on_task_id,
        dependsOnTitle: d.depends_on_title ?? 'Unknown Task',
        dependsOnStatus: d.depends_on_status ?? 'Backlog',
      })),
      isBlockedByDependencies,
      assignments: assignments.map((a) => ({
        id: a.id,
        agentId: a.agent_id,
        agentName: a.agent_name ?? 'Unknown Agent',
        role: a.role,
        status: a.status,
        assignedAt: a.assigned_at,
      })),
    };
  }
}
