import { AppDatabase } from '../db/database';
import {
  FileClaimDTO,
  FileClaimRepository,
  FileClaimRow,
  mapFileClaimRow,
} from '../repositories/file-claim-repository';
import { WorkspaceRepository } from '../repositories/workspace-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository } from '../repositories/agent-repository';
import { TaskRepository } from '../repositories/task-repository';
import { WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import { normalizeProjectFilePath } from '../utils/paths';
import { AppError } from '../utils/errors';
import { newId } from '../utils/crypto';

export class FileClaimService {
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly workspaceRepo: WorkspaceRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly agentRepo: AgentRepository;
  private readonly taskRepo: TaskRepository;
  private readonly workspaceService: WorkspaceService;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.fileClaimRepo = new FileClaimRepository(db);
    this.workspaceRepo = new WorkspaceRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
  }

  public sweepExpiredClaims(nowIso = new Date().toISOString(), workspaceId?: string): FileClaimDTO[] {
    const expiredRows = this.db.transaction(() =>
      this.fileClaimRepo.expireOverdueClaims(nowIso, workspaceId)
    );

    const dtos: FileClaimDTO[] = [];
    for (const row of expiredRows) {
      const dto = mapFileClaimRow(row);
      dtos.push(dto);

      this.activityService.recordEvent({
        workspaceId: dto.workspaceId,
        projectId: dto.projectId,
        taskId: dto.taskId,
        agentId: dto.agentId,
        eventType: 'file.expired',
        title: `The claim on ${dto.filePath} ran out`,
        description: `Previously held by ${dto.agentName || dto.agentId} in ${dto.projectName || dto.projectId}`,
      });

      this.activityService.notify({
        workspaceId: dto.workspaceId,
        recipientAgentId: dto.agentId,
        type: 'file.expired',
        title: `File claim expired: ${dto.filePath}`,
        message: `Your lease on ${dto.filePath} expired at ${dto.expiresAt}. Renew or re-claim before editing.`,
        link: '/files',
        metadata: { claimId: dto.id, filePath: dto.filePath },
      });
    }

    return dtos;
  }

  public listClaims(
    workspaceId: string,
    actor: { userId?: string; agentId?: string },
    filters?: { projectId?: string; agentId?: string; status?: string }
  ): FileClaimDTO[] {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Viewer');
    }
    this.sweepExpiredClaims(new Date().toISOString(), workspaceId);
    return this.fileClaimRepo.listByWorkspace(workspaceId, filters).map(mapFileClaimRow);
  }

  public claimFile(
    workspaceId: string,
    agentId: string,
    input: {
      projectId: string;
      path: string;
      taskId?: string | null;
      reason?: string;
      leaseSeconds?: number;
      actorUserId?: string;
    }
  ): { granted: true; renewed: boolean; claim: FileClaimDTO } {
    if (input.actorUserId) {
      this.workspaceService.requireMembership(workspaceId, input.actorUserId, 'Member');
    }

    const normalizedPath = normalizeProjectFilePath(input.path);

    const workspace = this.workspaceRepo.findById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }

    const project = this.projectRepo.findById(workspaceId, input.projectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    const agent = this.agentRepo.findById(workspaceId, agentId);
    if (!agent) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }

    if (input.taskId) {
      const task = this.taskRepo.findById(workspaceId, input.taskId);
      if (!task || task.project_id !== input.projectId) {
        throw new AppError(404, 'NOT_FOUND', 'Specified task not found in project.');
      }
    }

    const leaseSec = input.leaseSeconds ?? workspace.default_claim_lease_seconds ?? 1800;
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresIso = new Date(nowMs + leaseSec * 1000).toISOString();

    this.sweepExpiredClaims(nowIso, workspaceId);

    let conflictClaim: FileClaimRow | undefined;
    let grantedRow: FileClaimRow | undefined;
    let wasRenewed = false;

    // Atomic transaction with BEGIN IMMEDIATE
    this.db.transaction(() => {
      // Check if an active claim exists on (projectId, normalizedPath)
      const existing = this.fileClaimRepo.findActiveByProjectAndPath(
        input.projectId,
        normalizedPath
      );

      if (existing) {
        if (existing.agent_id === agentId) {
          // Idempotent claim by the same owner -> renew existing lease
          wasRenewed = true;
          grantedRow = this.fileClaimRepo.updateClaimRenewal(
            workspaceId,
            existing.id,
            nowIso,
            expiresIso,
            input.taskId !== undefined ? input.taskId : existing.task_id,
            input.reason || existing.reason
          )!;
          return;
        } else {
          conflictClaim = existing;
          return;
        }
      }

      // Insert new exclusive claim (enforced by idx_file_claims_active_unique)
      grantedRow = this.fileClaimRepo.insertClaim({
        id: newId('clm'),
        workspace_id: workspaceId,
        project_id: input.projectId,
        agent_id: agentId,
        task_id: input.taskId ?? agent.current_task_id ?? null,
        file_path: normalizedPath,
        raw_path: input.path,
        reason: input.reason ?? '',
        status: 'active',
        claimed_at: nowIso,
        renewed_at: nowIso,
        expires_at: expiresIso,
        released_at: null,
        is_demo: 0,
      });
    });

    if (conflictClaim) {
      const conflictDto = mapFileClaimRow(conflictClaim);

      this.activityService.recordEvent({
        workspaceId,
        projectId: input.projectId,
        taskId: input.taskId ?? conflictDto.taskId,
        agentId,
        userId: input.actorUserId ?? null,
        eventType: 'file.conflict',
        title: `${agent.display_name} was refused ${normalizedPath}`,
        description: `${conflictDto.agentName || conflictDto.agentId} holds it${
          conflictDto.taskTitle ? ` for task "${conflictDto.taskTitle}"` : ''
        }.`,
        metadata: {
          requestedByAgentId: agentId,
          requestedByAgentName: agent.display_name,
          filePath: normalizedPath,
          conflict: conflictDto,
        },
      });

      this.activityService.notify({
        workspaceId,
        recipientAgentId: conflictDto.agentId,
        type: 'file.conflict',
        title: `File claim conflict prevented on ${normalizedPath}`,
        message: `${agent.display_name} attempted to claim ${normalizedPath} while you hold the active lock.`,
        link: '/files',
        metadata: {
          filePath: normalizedPath,
          requestingAgentId: agentId,
          requestingAgentName: agent.display_name,
        },
      });
      this.activityService.notifyPeople(
        'fileConflicts',
        {
          workspaceId,
          type: 'file.conflict',
          title: `${agent.display_name} was refused ${normalizedPath}`,
          message: `${conflictDto.agentName || 'Another agent'} already holds this file in ${project.name}.`,
          link: '/files',
        },
        { exceptUserId: input.actorUserId }
      );

      throw new AppError(
        409,
        'FILE_CLAIM_CONFLICT',
        `File "${normalizedPath}" is already claimed by ${conflictDto.agentName || conflictDto.agentId}.`,
        {
          granted: false,
          filePath: normalizedPath,
          projectId: input.projectId,
          projectName: project.name,
          currentOwner: {
            agentId: conflictDto.agentId,
            agentName: conflictDto.agentName,
            agentStatus: conflictDto.agentStatus,
          },
          associatedTask: conflictDto.taskId
            ? {
                taskId: conflictDto.taskId,
                taskTitle: conflictDto.taskTitle,
              }
            : null,
          claimId: conflictDto.id,
          claimedAt: conflictDto.claimedAt,
          expiresAt: conflictDto.expiresAt,
          reason: conflictDto.reason,
        }
      );
    }

    const dto = mapFileClaimRow(grantedRow!);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.agentId,
      userId: input.actorUserId ?? null,
      eventType: wasRenewed ? 'file.renewed' : 'file.claimed',
      title: wasRenewed
        ? `${agent.display_name} extended the claim on ${dto.filePath}`
        : `${agent.display_name} claimed ${dto.filePath}`,
      description: dto.taskTitle ? `For "${dto.taskTitle}"` : dto.reason,
    });

    if (!wasRenewed) {
      this.activityService.notify({
        workspaceId,
        recipientAgentId: dto.agentId,
        type: 'file.claimed',
        title: `File lock granted: ${dto.filePath}`,
        message: `Exclusive lock on ${dto.filePath} in ${project.name} granted until ${dto.expiresAt}.`,
        link: '/files',
        metadata: { claimId: dto.id, filePath: dto.filePath },
      });
    }

    return {
      granted: true,
      renewed: wasRenewed,
      claim: dto,
    };
  }

  public renewClaim(
    workspaceId: string,
    claimId: string,
    actor: { userId?: string; agentId?: string },
    leaseSeconds?: number
  ): FileClaimDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const workspace = this.workspaceRepo.findById(workspaceId);
    if (!workspace) {
      throw new AppError(404, 'NOT_FOUND', 'Workspace not found.');
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const leaseSec = leaseSeconds ?? workspace.default_claim_lease_seconds ?? 1800;
    const expiresIso = new Date(nowMs + leaseSec * 1000).toISOString();

    this.sweepExpiredClaims(nowIso, workspaceId);
    const updated = this.db.transaction(() => {
      const existing = this.fileClaimRepo.findById(workspaceId, claimId);
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', 'File claim not found in workspace.');
      }
      if (existing.status !== 'active') {
        throw new AppError(409, 'CONFLICT', `Cannot renew a file claim with status "${existing.status}".`);
      }
      if (actor.agentId && existing.agent_id !== actor.agentId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          `Only the owning agent (${existing.agent_name || existing.agent_id}) can renew this file claim.`
        );
      }

      return this.fileClaimRepo.updateClaimRenewal(workspaceId, claimId, nowIso, expiresIso)!;
    });

    const dto = mapFileClaimRow(updated);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.agentId,
      userId: actor.userId ?? null,
      eventType: 'file.renewed',
      title: `Extended the claim on ${dto.filePath}`,
    });

    return dto;
  }

  public releaseClaim(
    workspaceId: string,
    claimId: string,
    actor: { userId?: string; agentId?: string }
  ): FileClaimDTO {
    if (actor.userId) {
      this.workspaceService.requireMembership(workspaceId, actor.userId, 'Member');
    }

    const nowIso = new Date().toISOString();

    let alreadyClosed = false;
    const released = this.db.transaction(() => {
      const existing = this.fileClaimRepo.findById(workspaceId, claimId);
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', 'File claim not found in workspace.');
      }
      if (actor.agentId && existing.agent_id !== actor.agentId) {
        throw new AppError(
          403,
          'FORBIDDEN',
          `Only the owning agent (${existing.agent_name || existing.agent_id}) or a workspace member can release this file claim.`
        );
      }

      if (existing.status !== 'active') {
        alreadyClosed = true;
        return existing;
      }
      return this.fileClaimRepo.releaseClaim(workspaceId, claimId, 'released', nowIso)!;
    });

    const dto = mapFileClaimRow(released);
    if (alreadyClosed) return dto;

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      taskId: dto.taskId,
      agentId: dto.agentId,
      userId: actor.userId ?? null,
      eventType: 'file.released',
      title: `Released ${dto.filePath}`,
      description: `Previously locked by ${dto.agentName || dto.agentId} in ${dto.projectName || dto.projectId}`,
    });

    this.activityService.notify({
      workspaceId,
      recipientAgentId: dto.agentId,
      type: 'file.released',
      title: `File lock released: ${dto.filePath}`,
      message: `Lock on ${dto.filePath} has been released and is now available to other agents.`,
      link: '/files',
      metadata: { claimId: dto.id, filePath: dto.filePath },
    });

    return dto;
  }

  /** Releases what an agent (or everyone) still holds for a task, or everything an agent holds. */
  public releaseWhere(
    workspaceId: string,
    match: { taskId?: string; agentId?: string },
    actor: { userId?: string | null } = {}
  ): number {
    const claims = this.fileClaimRepo
      .listByWorkspace(workspaceId, { status: 'active', agentId: match.agentId })
      .filter((claim) => !match.taskId || claim.task_id === match.taskId);
    const nowIso = new Date().toISOString();
    for (const claim of claims) {
      this.fileClaimRepo.releaseClaim(workspaceId, claim.id, 'released', nowIso);
      this.activityService.recordEvent({
        workspaceId,
        projectId: claim.project_id,
        taskId: claim.task_id,
        agentId: claim.agent_id,
        userId: actor.userId ?? null,
        eventType: 'file.released',
        title: `Released ${claim.file_path}`,
      });
    }
    return claims.length;
  }
}
