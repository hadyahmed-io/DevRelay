import fs from 'node:fs';
import path from 'node:path';
import { AppDatabase } from '../db/database';
import { ProjectStatus } from '../validation/schemas';

export interface ProjectRow {
  id: string;
  workspace_id: string;
  name: string;
  description: string;
  workspace_path?: string | null;
  repository_url: string | null;
  default_branch: string | null;
  tech_tags: string;
  status: ProjectStatus;
  is_demo: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProjectWithStatsRow extends ProjectRow {
  task_count?: number;
  completed_task_count?: number;
  active_claim_count?: number;
  agent_count?: number;
  active_execution_count?: number;
}

export interface ProjectDTO {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  workspacePath: string | null;
  workspacePathExists: boolean;
  repositoryUrl: string | null;
  defaultBranch: string | null;
  techTags: string[];
  status: ProjectStatus;
  isDemo: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  taskCount: number;
  completedTaskCount: number;
  activeClaimCount: number;
  agentCount: number;
  activeExecutionCount: number;
}

export function mapProjectRow(row: ProjectWithStatsRow): ProjectDTO {
  let tags: string[] = [];
  try {
    tags = JSON.parse(row.tech_tags);
  } catch {
    tags = [];
  }
  const resolvedPath = row.workspace_path ? path.resolve(row.workspace_path) : null;
  let pathExists = false;
  if (resolvedPath) {
    try {
      pathExists = fs.existsSync(resolvedPath) && fs.statSync(resolvedPath).isDirectory();
    } catch {
      pathExists = false;
    }
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    name: row.name,
    description: row.description,
    workspacePath: resolvedPath,
    workspacePathExists: pathExists,
    repositoryUrl: row.repository_url,
    defaultBranch: row.default_branch,
    techTags: tags,
    status: row.status,
    isDemo: Boolean(row.is_demo),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    taskCount: Number(row.task_count ?? 0),
    completedTaskCount: Number(row.completed_task_count ?? 0),
    activeClaimCount: Number(row.active_claim_count ?? 0),
    agentCount: Number(row.agent_count ?? 0),
    activeExecutionCount: Number(row.active_execution_count ?? 0),
  };
}

export class ProjectRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(workspaceId: string, projectId: string): ProjectWithStatsRow | undefined {
    return this.db.get<ProjectWithStatsRow>(
      `SELECT p.*,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.archived = 0) AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'Completed' AND t.archived = 0) AS completed_task_count,
        (SELECT COUNT(*) FROM file_claims fc WHERE fc.project_id = p.id AND fc.status = 'active') AS active_claim_count,
        (SELECT COUNT(*) FROM agents a WHERE a.project_id = p.id) AS agent_count,
        (SELECT COUNT(*) FROM executions e WHERE e.project_id = p.id AND e.status IN ('queued', 'starting', 'running')) AS active_execution_count
       FROM projects p
       WHERE p.workspace_id = ? AND p.id = ?`,
      workspaceId,
      projectId
    );
  }

  public listByWorkspace(
    workspaceId: string,
    filters?: { status?: string; search?: string; tag?: string }
  ): ProjectWithStatsRow[] {
    let sql = `
      SELECT p.*,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.archived = 0) AS task_count,
        (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id AND t.status = 'Completed' AND t.archived = 0) AS completed_task_count,
        (SELECT COUNT(*) FROM file_claims fc WHERE fc.project_id = p.id AND fc.status = 'active') AS active_claim_count,
        (SELECT COUNT(*) FROM agents a WHERE a.project_id = p.id) AS agent_count,
        (SELECT COUNT(*) FROM executions e WHERE e.project_id = p.id AND e.status IN ('queued', 'starting', 'running')) AS active_execution_count
      FROM projects p
      WHERE p.workspace_id = ?
    `;
    const params: Array<string | number> = [workspaceId];

    if (filters?.status) {
      sql += ` AND p.status = ?`;
      params.push(filters.status);
    }

    if (filters?.search) {
      sql += ` AND (LOWER(p.name) LIKE LOWER(?) OR LOWER(p.description) LIKE LOWER(?))`;
      params.push(`%${filters.search}%`, `%${filters.search}%`);
    }

    sql += ` ORDER BY p.created_at DESC`;

    const rows = this.db.all<ProjectWithStatsRow>(sql, ...params);
    if (filters?.tag) {
      const targetTag = filters.tag.toLowerCase();
      return rows.filter((r) => {
        try {
          const parsed = JSON.parse(r.tech_tags) as string[];
          return parsed.some((t) => t.toLowerCase() === targetTag);
        } catch {
          return false;
        }
      });
    }
    return rows;
  }

  public createProject(project: ProjectRow): ProjectWithStatsRow {
    this.db.run(
      `INSERT INTO projects (
        id, workspace_id, name, description, workspace_path, repository_url, default_branch,
        tech_tags, status, is_demo, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      project.id,
      project.workspace_id,
      project.name,
      project.description,
      project.workspace_path ?? null,
      project.repository_url,
      project.default_branch,
      project.tech_tags,
      project.status,
      project.is_demo,
      project.created_by,
      project.created_at,
      project.updated_at
    );

    return this.findById(project.workspace_id, project.id)!;
  }

  public updateProject(
    workspaceId: string,
    projectId: string,
    updates: {
      name?: string;
      description?: string;
      workspacePath?: string | null;
      repositoryUrl?: string | null;
      defaultBranch?: string | null;
      techTags?: string;
      status?: ProjectStatus;
      updatedAt: string;
    }
  ): ProjectWithStatsRow | undefined {
    const existing = this.findById(workspaceId, projectId);
    if (!existing) return undefined;

    this.db.run(
      `UPDATE projects
       SET name = ?, description = ?, workspace_path = ?, repository_url = ?, default_branch = ?,
           tech_tags = ?, status = ?, updated_at = ?
       WHERE workspace_id = ? AND id = ?`,
      updates.name ?? existing.name,
      updates.description ?? existing.description,
      updates.workspacePath !== undefined ? updates.workspacePath : (existing.workspace_path ?? null),
      updates.repositoryUrl !== undefined ? updates.repositoryUrl : existing.repository_url,
      updates.defaultBranch !== undefined ? updates.defaultBranch : existing.default_branch,
      updates.techTags ?? existing.tech_tags,
      updates.status ?? existing.status,
      updates.updatedAt,
      workspaceId,
      projectId
    );

    return this.findById(workspaceId, projectId);
  }

  public deleteProject(workspaceId: string, projectId: string): boolean {
    const res = this.db.run('DELETE FROM projects WHERE workspace_id = ? AND id = ?', workspaceId, projectId);
    return res.changes > 0;
  }
}
