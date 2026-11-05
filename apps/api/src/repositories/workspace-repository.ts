import { AppDatabase } from '../db/database';
import { WorkspaceRole } from '../validation/schemas';

export interface WorkspaceRow {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: 'active' | 'archived';
  heartbeat_timeout_seconds: number;
  default_claim_lease_seconds: number;
  is_demo: number;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface WorkspaceMemberRow {
  id: string;
  workspace_id: string;
  user_id: string;
  role: WorkspaceRole;
  joined_at: string;
}

export interface WorkspaceMemberWithUserRow extends WorkspaceMemberRow {
  user_name: string;
  user_email: string;
  user_avatar_color: string;
}

export interface WorkspaceDTO {
  id: string;
  name: string;
  slug: string;
  description: string;
  status: 'active' | 'archived';
  heartbeatTimeoutSeconds: number;
  defaultClaimLeaseSeconds: number;
  isDemo: boolean;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  role?: WorkspaceRole;
}

export function mapWorkspaceRow(row: WorkspaceRow & { role?: WorkspaceRole }): WorkspaceDTO {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    status: row.status,
    heartbeatTimeoutSeconds: row.heartbeat_timeout_seconds,
    defaultClaimLeaseSeconds: row.default_claim_lease_seconds,
    isDemo: Boolean(row.is_demo),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    ...(row.role ? { role: row.role } : {}),
  };
}

export class WorkspaceRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(id: string): WorkspaceRow | undefined {
    return this.db.get<WorkspaceRow>('SELECT * FROM workspaces WHERE id = ?', id);
  }

  public findBySlug(slug: string): WorkspaceRow | undefined {
    return this.db.get<WorkspaceRow>('SELECT * FROM workspaces WHERE slug = ?', slug);
  }

  public listForUser(userId: string): Array<WorkspaceRow & { role: WorkspaceRole }> {
    return this.db.all<WorkspaceRow & { role: WorkspaceRole }>(
      `SELECT w.*, wm.role
       FROM workspaces w
       INNER JOIN workspace_members wm ON wm.workspace_id = w.id
       WHERE wm.user_id = ?
       ORDER BY w.is_demo ASC, w.created_at ASC`,
      userId
    );
  }

  public listAllActive(): WorkspaceRow[] {
    return this.db.all<WorkspaceRow>(`SELECT * FROM workspaces WHERE status = 'active'`);
  }

  public createWorkspace(ws: WorkspaceRow, ownerMemberId: string): WorkspaceRow {
    this.db.transaction(() => {
      this.db.run(
        `INSERT INTO workspaces (
          id, name, slug, description, status, heartbeat_timeout_seconds,
          default_claim_lease_seconds, is_demo, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ws.id,
        ws.name,
        ws.slug,
        ws.description,
        ws.status,
        ws.heartbeat_timeout_seconds,
        ws.default_claim_lease_seconds,
        ws.is_demo,
        ws.created_by,
        ws.created_at,
        ws.updated_at
      );

      this.db.run(
        `INSERT INTO workspace_members (id, workspace_id, user_id, role, joined_at)
         VALUES (?, ?, ?, 'Owner', ?)`,
        ownerMemberId,
        ws.id,
        ws.created_by,
        ws.created_at
      );
    });

    return ws;
  }

  public updateWorkspace(
    id: string,
    updates: {
      name?: string;
      description?: string;
      status?: 'active' | 'archived';
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
      updatedAt: string;
    }
  ): WorkspaceRow | undefined {
    const existing = this.findById(id);
    if (!existing) return undefined;

    this.db.run(
      `UPDATE workspaces
       SET name = ?, description = ?, status = ?,
           heartbeat_timeout_seconds = ?, default_claim_lease_seconds = ?, updated_at = ?
       WHERE id = ?`,
      updates.name ?? existing.name,
      updates.description ?? existing.description,
      updates.status ?? existing.status,
      updates.heartbeatTimeoutSeconds ?? existing.heartbeat_timeout_seconds,
      updates.defaultClaimLeaseSeconds ?? existing.default_claim_lease_seconds,
      updates.updatedAt,
      id
    );

    return this.findById(id);
  }

  public deleteWorkspace(id: string): void {
    this.db.run('DELETE FROM workspaces WHERE id = ?', id);
  }

  public deleteDemoWorkspacesForUser(userId: string): number {
    const res = this.db.run(
      `DELETE FROM workspaces WHERE is_demo = 1 AND id IN (
         SELECT workspace_id FROM workspace_members WHERE user_id = ?
       )`,
      userId
    );
    return res.changes;
  }

  public getMember(workspaceId: string, userId: string): WorkspaceMemberRow | undefined {
    return this.db.get<WorkspaceMemberRow>(
      'SELECT * FROM workspace_members WHERE workspace_id = ? AND user_id = ?',
      workspaceId,
      userId
    );
  }

  public listMembers(workspaceId: string): WorkspaceMemberWithUserRow[] {
    return this.db.all<WorkspaceMemberWithUserRow>(
      `SELECT wm.*, u.name AS user_name, u.email AS user_email, u.avatar_color AS user_avatar_color
       FROM workspace_members wm
       INNER JOIN users u ON u.id = wm.user_id
       WHERE wm.workspace_id = ?
       ORDER BY wm.joined_at ASC`,
      workspaceId
    );
  }

  public addMember(member: WorkspaceMemberRow): WorkspaceMemberRow {
    this.db.run(
      `INSERT INTO workspace_members (id, workspace_id, user_id, role, joined_at)
       VALUES (?, ?, ?, ?, ?)`,
      member.id,
      member.workspace_id,
      member.user_id,
      member.role,
      member.joined_at
    );
    return member;
  }

  public updateMemberRole(workspaceId: string, userId: string, role: WorkspaceRole): void {
    this.db.run(
      'UPDATE workspace_members SET role = ? WHERE workspace_id = ? AND user_id = ?',
      role,
      workspaceId,
      userId
    );
  }

  public removeMember(workspaceId: string, userId: string): void {
    this.db.run('DELETE FROM workspace_members WHERE workspace_id = ? AND user_id = ?', workspaceId, userId);
  }
}
