import { AppDatabase } from '../db/database';
import {
  mapWorkspaceRow,
  WorkspaceDTO,
  WorkspaceRepository,
} from '../repositories/workspace-repository';
import { UserRepository } from '../repositories/user-repository';
import { ActivityService } from './activity-service';
import { WorkspaceRole } from '../validation/schemas';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

/** Deleting a record under a running process would leave the process working for nobody. */
export function assertNoActiveRuns(
  db: AppDatabase,
  column: 'workspace_id' | 'project_id' | 'agent_id' | 'task_id',
  id: string,
  action: string
): void {
  const active = db.get<{ count: number }>(
    `SELECT COUNT(*) AS count FROM executions WHERE ${column} = ? AND status IN ('queued', 'starting', 'running')`,
    id
  );
  if (active && active.count > 0) {
    throw new AppError(409, 'CONFLICT', `Stop the run in progress before ${action}.`);
  }
}

const ROLE_WEIGHT: Record<WorkspaceRole, number> = {
  Viewer: 1,
  Member: 2,
  Admin: 3,
  Owner: 4,
};

export class WorkspaceService {
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly userRepo: UserRepository;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.workspaceRepo = new WorkspaceRepository(db);
    this.userRepo = new UserRepository(db);
    this.activityService = new ActivityService(db);
  }

  /** Archived workspaces are read-only until someone reopens them. */
  public requireActive(workspaceId: string): void {
    if (this.workspaceRepo.findById(workspaceId)?.status === 'archived') {
      throw new AppError(409, 'WORKSPACE_ARCHIVED', 'This workspace is archived. Reopen it in Settings to make changes.');
    }
  }

  /** Any role above Viewer means the caller is about to change something. */
  public requireMembership(
    workspaceId: string,
    userId: string,
    minRole: WorkspaceRole = 'Viewer',
    options: { allowArchived?: boolean } = {}
  ): WorkspaceRole {
    const ws = this.workspaceRepo.findById(workspaceId);
    if (!ws) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }
    const member = this.workspaceRepo.getMember(workspaceId, userId);
    if (!member) {
      throw new AppError(403, 'FORBIDDEN', 'You do not have access to this workspace.');
    }
    if (ROLE_WEIGHT[member.role] < ROLE_WEIGHT[minRole]) {
      throw new AppError(
        403,
        'FORBIDDEN',
        `This action requires at least ${minRole} permissions in the workspace (your role: ${member.role}).`
      );
    }
    if (minRole !== 'Viewer' && !options.allowArchived) this.requireActive(workspaceId);
    return member.role;
  }

  public listWorkspacesForUser(userId: string): WorkspaceDTO[] {
    return this.workspaceRepo.listForUser(userId).map(mapWorkspaceRow);
  }

  public getWorkspaceForUser(workspaceId: string, userId: string): WorkspaceDTO {
    const role = this.requireMembership(workspaceId, userId, 'Viewer');
    const ws = this.workspaceRepo.findById(workspaceId)!;
    return mapWorkspaceRow({ ...ws, role });
  }

  public createWorkspace(
    userId: string,
    input: {
      name: string;
      description?: string;
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
    }
  ): WorkspaceDTO {
    const nowIso = new Date().toISOString();
    const wsId = newId('ws');
    const slugBase =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'workspace';
    const slug = `${slugBase}-${wsId.slice(-6)}`;

    const created = this.workspaceRepo.createWorkspace(
      {
        id: wsId,
        name: input.name,
        slug,
        description: input.description ?? '',
        status: 'active',
        heartbeat_timeout_seconds: input.heartbeatTimeoutSeconds ?? 60,
        default_claim_lease_seconds: input.defaultClaimLeaseSeconds ?? 1800,
        is_demo: 0,
        created_by: userId,
        created_at: nowIso,
        updated_at: nowIso,
      },
      newId('wsm')
    );

    this.activityService.recordEvent({
      workspaceId: wsId,
      userId,
      eventType: 'workspace.created',
      title: `Created workspace "${input.name}"`,
      description: input.description,
    });

    return mapWorkspaceRow({ ...created, role: 'Owner' });
  }

  public updateWorkspace(
    workspaceId: string,
    userId: string,
    updates: {
      name?: string;
      description?: string;
      status?: 'active' | 'archived';
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
    }
  ): WorkspaceDTO {
    const role = this.requireMembership(workspaceId, userId, 'Admin', { allowArchived: true });
    if (updates.status === 'archived') {
      assertNoActiveRuns(this.db, 'workspace_id', workspaceId, 'archiving this workspace');
    }
    const nowIso = new Date().toISOString();
    const updated = this.workspaceRepo.updateWorkspace(workspaceId, {
      ...updates,
      updatedAt: nowIso,
    });
    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'workspace.updated',
      title: 'Changed the workspace settings',
      description: updates.status ? `The workspace is now ${updates.status}.` : '',
    });

    return mapWorkspaceRow({ ...updated, role });
  }

  public deleteWorkspace(workspaceId: string, userId: string): void {
    this.requireMembership(workspaceId, userId, 'Owner', { allowArchived: true });
    assertNoActiveRuns(this.db, 'workspace_id', workspaceId, 'deleting this workspace');
    this.workspaceRepo.deleteWorkspace(workspaceId);
  }

  public listMembers(workspaceId: string, userId: string) {
    this.requireMembership(workspaceId, userId, 'Viewer');
    return this.workspaceRepo.listMembers(workspaceId).map((m) => ({
      id: m.id,
      workspaceId: m.workspace_id,
      userId: m.user_id,
      role: m.role,
      joinedAt: m.joined_at,
      userName: m.user_name,
      userEmail: m.user_email,
      userAvatarColor: m.user_avatar_color,
    }));
  }

  public addMember(workspaceId: string, actorUserId: string, input: { email: string; role: WorkspaceRole }) {
    const actorRole = this.requireMembership(workspaceId, actorUserId, 'Admin');
    if (input.role === 'Owner' && actorRole !== 'Owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can grant the Owner role.');
    }

    const targetUser = this.userRepo.findByEmail(input.email);
    if (!targetUser) {
      throw new AppError(404, 'NOT_FOUND', `Nobody has registered with ${input.email} yet. They need an account on this DevRelay first.`);
    }

    const existing = this.workspaceRepo.getMember(workspaceId, targetUser.id);
    if (existing) {
      throw new AppError(409, 'CONFLICT', 'User is already a member of this workspace.');
    }

    const nowIso = new Date().toISOString();
    this.workspaceRepo.addMember({
      id: newId('wsm'),
      workspace_id: workspaceId,
      user_id: targetUser.id,
      role: input.role,
      joined_at: nowIso,
    });

    this.activityService.recordEvent({
      workspaceId,
      userId: actorUserId,
      eventType: 'workspace.member_added',
      title: `Added ${targetUser.name} as ${input.role}`,
    });

    return this.listMembers(workspaceId, actorUserId);
  }

  public updateMemberRole(
    workspaceId: string,
    actorUserId: string,
    targetUserId: string,
    newRole: WorkspaceRole
  ) {
    const actorRole = this.requireMembership(workspaceId, actorUserId, 'Admin');
    const existingMember = this.workspaceRepo.getMember(workspaceId, targetUserId);
    if (!existingMember) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace member not found.');
    }
    if ((existingMember.role === 'Owner' || newRole === 'Owner') && actorRole !== 'Owner') {
      throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can modify Owner roles.');
    }

    if (existingMember.role === 'Owner' && newRole !== 'Owner') this.requireAnotherOwner(workspaceId);
    if (existingMember.role === newRole) return this.listMembers(workspaceId, actorUserId);

    this.workspaceRepo.updateMemberRole(workspaceId, targetUserId, newRole);
    this.activityService.recordEvent({
      workspaceId,
      userId: actorUserId,
      eventType: 'workspace.member_updated',
      title: `Changed ${this.userRepo.findById(targetUserId)?.name ?? 'a member'} from ${existingMember.role} to ${newRole}`,
    });
    return this.listMembers(workspaceId, actorUserId);
  }

  /** Admins can remove people; anyone can leave. */
  public removeMember(workspaceId: string, actorUserId: string, targetUserId: string) {
    const leaving = actorUserId === targetUserId;
    const actorRole = this.requireMembership(workspaceId, actorUserId, leaving ? 'Viewer' : 'Admin');
    const existingMember = this.workspaceRepo.getMember(workspaceId, targetUserId);
    if (!existingMember) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace member not found.');
    }
    if (existingMember.role === 'Owner') {
      if (actorRole !== 'Owner') {
        throw new AppError(403, 'FORBIDDEN', 'Only Workspace Owners can remove an Owner.');
      }
      this.requireAnotherOwner(workspaceId);
    }

    const name = this.userRepo.findById(targetUserId)?.name ?? 'A member';
    this.workspaceRepo.removeMember(workspaceId, targetUserId);
    this.activityService.recordEvent({
      workspaceId,
      userId: actorUserId,
      eventType: 'workspace.member_removed',
      title: leaving ? `${name} left the workspace` : `Removed ${name} from the workspace`,
    });
    return leaving ? [] : this.listMembers(workspaceId, actorUserId);
  }

  private requireAnotherOwner(workspaceId: string): void {
    const owners = this.workspaceRepo.listMembers(workspaceId).filter((m) => m.role === 'Owner');
    if (owners.length <= 1) {
      throw new AppError(400, 'VALIDATION_ERROR', 'A workspace needs at least one Owner. Make someone else Owner first.');
    }
  }
}
