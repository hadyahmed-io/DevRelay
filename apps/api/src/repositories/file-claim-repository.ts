import { AppDatabase } from '../db/database';

export interface FileClaimRow {
  id: string;
  workspace_id: string;
  project_id: string;
  agent_id: string;
  task_id: string | null;
  file_path: string;
  raw_path: string;
  reason: string;
  status: 'active' | 'released' | 'expired' | 'revoked';
  claimed_at: string;
  renewed_at: string;
  expires_at: string;
  released_at: string | null;
  is_demo: number;
  project_name?: string | null;
  agent_name?: string | null;
  agent_status?: string | null;
  task_title?: string | null;
}

export interface FileClaimDTO {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  agentId: string;
  agentName: string | null;
  agentStatus: string | null;
  taskId: string | null;
  taskTitle: string | null;
  filePath: string;
  rawPath: string;
  reason: string;
  status: 'active' | 'released' | 'expired' | 'revoked';
  claimedAt: string;
  renewedAt: string;
  expiresAt: string;
  releasedAt: string | null;
  isDemo: boolean;
}

export function mapFileClaimRow(row: FileClaimRow): FileClaimDTO {
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    agentStatus: row.agent_status ?? null,
    taskId: row.task_id,
    taskTitle: row.task_title ?? null,
    filePath: row.file_path,
    rawPath: row.raw_path,
    reason: row.reason,
    status: row.status,
    claimedAt: row.claimed_at,
    renewedAt: row.renewed_at,
    expiresAt: row.expires_at,
    releasedAt: row.released_at,
    isDemo: Boolean(row.is_demo),
  };
}

/** On Windows and macOS, src/App.ts and src/app.ts are the same file. */
const SAME_FILE = process.platform === 'linux' ? '' : 'COLLATE NOCASE';

export class FileClaimRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(workspaceId: string, claimId: string): FileClaimRow | undefined {
    return this.db.get<FileClaimRow>(
      `SELECT fc.*,
        p.name AS project_name,
        a.display_name AS agent_name,
        a.status AS agent_status,
        t.title AS task_title
       FROM file_claims fc
       LEFT JOIN projects p ON p.id = fc.project_id
       LEFT JOIN agents a ON a.id = fc.agent_id
       LEFT JOIN tasks t ON t.id = fc.task_id
       WHERE fc.workspace_id = ? AND fc.id = ?`,
      workspaceId,
      claimId
    );
  }

  public findActiveByProjectAndPath(projectId: string, normalizedPath: string): FileClaimRow | undefined {
    return this.db.get<FileClaimRow>(
      `SELECT fc.*,
        p.name AS project_name,
        a.display_name AS agent_name,
        a.status AS agent_status,
        t.title AS task_title
       FROM file_claims fc
       LEFT JOIN projects p ON p.id = fc.project_id
       LEFT JOIN agents a ON a.id = fc.agent_id
       LEFT JOIN tasks t ON t.id = fc.task_id
       WHERE fc.project_id = ? AND fc.file_path = ? ${SAME_FILE} AND fc.status = 'active'`,
      projectId,
      normalizedPath
    );
  }

  public expireOverdueClaims(nowIso: string, workspaceId?: string): FileClaimRow[] {
    let selectSql = `
      SELECT fc.*,
        p.name AS project_name,
        a.display_name AS agent_name,
        a.status AS agent_status,
        t.title AS task_title
      FROM file_claims fc
      LEFT JOIN projects p ON p.id = fc.project_id
      LEFT JOIN agents a ON a.id = fc.agent_id
      LEFT JOIN tasks t ON t.id = fc.task_id
      WHERE fc.status = 'active' AND fc.expires_at <= ?
    `;
    const params: string[] = [nowIso];
    if (workspaceId) {
      selectSql += ` AND fc.workspace_id = ?`;
      params.push(workspaceId);
    }

    const overdue = this.db.all<FileClaimRow>(selectSql, ...params);
    if (overdue.length === 0) return [];

    for (const claim of overdue) {
      this.db.run(
        `UPDATE file_claims
         SET status = 'expired', released_at = ?
         WHERE id = ? AND status = 'active'`,
        nowIso,
        claim.id
      );
      claim.status = 'expired';
      claim.released_at = nowIso;
    }

    return overdue;
  }

  public listByWorkspace(
    workspaceId: string,
    filters?: { projectId?: string; agentId?: string; status?: string }
  ): FileClaimRow[] {
    let sql = `
      SELECT fc.*,
        p.name AS project_name,
        a.display_name AS agent_name,
        a.status AS agent_status,
        t.title AS task_title
      FROM file_claims fc
      LEFT JOIN projects p ON p.id = fc.project_id
      LEFT JOIN agents a ON a.id = fc.agent_id
      LEFT JOIN tasks t ON t.id = fc.task_id
      WHERE fc.workspace_id = ?
    `;
    const params: string[] = [workspaceId];

    if (filters?.projectId) {
      sql += ` AND fc.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.agentId) {
      sql += ` AND fc.agent_id = ?`;
      params.push(filters.agentId);
    }
    if (filters?.status === 'active') {
      sql += ` AND fc.status = 'active'`;
    } else if (filters?.status === 'history') {
      sql += ` AND fc.status != 'active'`;
    } else if (filters?.status && filters.status !== 'all') {
      sql += ` AND fc.status = ?`;
      params.push(filters.status);
    }

    sql += ` ORDER BY CASE WHEN fc.status = 'active' THEN 0 ELSE 1 END, fc.claimed_at DESC LIMIT 250`;
    return this.db.all<FileClaimRow>(sql, ...params);
  }

  public insertClaim(claim: FileClaimRow): FileClaimRow {
    this.db.run(
      `INSERT INTO file_claims (
        id, workspace_id, project_id, agent_id, task_id, file_path, raw_path,
        reason, status, claimed_at, renewed_at, expires_at, released_at, is_demo
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      claim.id,
      claim.workspace_id,
      claim.project_id,
      claim.agent_id,
      claim.task_id,
      claim.file_path,
      claim.raw_path,
      claim.reason,
      claim.status,
      claim.claimed_at,
      claim.renewed_at,
      claim.expires_at,
      claim.released_at,
      claim.is_demo
    );
    return this.findById(claim.workspace_id, claim.id)!;
  }

  public updateClaimRenewal(
    workspaceId: string,
    claimId: string,
    renewedAt: string,
    expiresAt: string,
    taskId?: string | null,
    reason?: string
  ): FileClaimRow | undefined {
    const existing = this.findById(workspaceId, claimId);
    if (!existing) return undefined;

    this.db.run(
      `UPDATE file_claims
       SET renewed_at = ?, expires_at = ?, task_id = ?, reason = ?
       WHERE workspace_id = ? AND id = ? AND status = 'active'`,
      renewedAt,
      expiresAt,
      taskId !== undefined ? taskId : existing.task_id,
      reason !== undefined ? reason : existing.reason,
      workspaceId,
      claimId
    );
    return this.findById(workspaceId, claimId);
  }

  public releaseClaim(
    workspaceId: string,
    claimId: string,
    newStatus: 'released' | 'revoked',
    nowIso: string
  ): FileClaimRow | undefined {
    this.db.run(
      `UPDATE file_claims
       SET status = ?, released_at = ?
       WHERE workspace_id = ? AND id = ? AND status = 'active'`,
      newStatus,
      nowIso,
      workspaceId,
      claimId
    );
    return this.findById(workspaceId, claimId);
  }
}
