import { AppDatabase } from '../db/database';
import {
  AgentApiKeyDTO,
  AgentApiKeyRow,
  AgentDTO,
  AgentRepository,
  AgentRow,
  mapAgentApiKeyRow,
  mapAgentRow,
} from '../repositories/agent-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { TaskRepository } from '../repositories/task-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import { CoordinationRepository, mapActivityEventRow } from '../repositories/coordination-repository';
import { assertNoActiveRuns, WorkspaceService } from './workspace-service';
import { ActivityService } from './activity-service';
import { AgentStatus } from '../validation/schemas';
import { AppError } from '../utils/errors';
import { generateAgentApiKey, hashSha256, newId } from '../utils/crypto';
import { eventBroker } from '../events/event-broker';

export class AgentService {
  private readonly agentRepo: AgentRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly taskRepo: TaskRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly workspaceService: WorkspaceService;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.agentRepo = new AgentRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.workspaceService = new WorkspaceService(db);
    this.activityService = new ActivityService(db);
  }

  public requireActiveWorkspace(workspaceId: string): void {
    this.workspaceService.requireActive(workspaceId);
  }

  private requireProject(workspaceId: string, projectId?: string | null): void {
    if (projectId && !this.projectRepo.findById(workspaceId, projectId)) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }
  }

  private requireTask(workspaceId: string, taskId?: string | null): void {
    if (taskId && !this.taskRepo.findById(workspaceId, taskId)) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
    }
  }

  public sweepStaleAgents(nowIso = new Date().toISOString()): AgentDTO[] {
    const newlyOffline = this.agentRepo.findAndMarkStaleAgentsOffline(nowIso);
    const dtos: AgentDTO[] = [];

    for (const row of newlyOffline) {
      const dto = mapAgentRow(row);
      dtos.push(dto);

      this.activityService.recordEvent({
        workspaceId: dto.workspaceId,
        projectId: dto.projectId,
        agentId: dto.id,
        eventType: 'agent.offline',
        title: `${dto.displayName} went offline`,
        description: 'It stopped sending signs of life.',
      });
      this.activityService.notifyPeople('agentOffline', {
        workspaceId: dto.workspaceId,
        type: 'agent.offline',
        title: `${dto.displayName} went offline`,
        message: dto.currentTaskTitle
          ? `It was working on "${dto.currentTaskTitle}".`
          : 'It stopped sending signs of life.',
        link: `/agents/${dto.id}`,
      });
    }

    return dtos;
  }

  public listAgents(
    workspaceId: string,
    userId: string,
    filters?: { projectId?: string; status?: string }
  ): AgentDTO[] {
    this.workspaceService.requireMembership(workspaceId, userId, 'Viewer');
    this.sweepStaleAgents();
    return this.agentRepo.listByWorkspace(workspaceId, filters).map(mapAgentRow);
  }

  public getAgentDetails(workspaceId: string, agentId: string, userId: string) {
    this.workspaceService.requireMembership(workspaceId, userId, 'Viewer');
    this.sweepStaleAgents();
    const row = this.agentRepo.findById(workspaceId, agentId);
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }

    const agent = mapAgentRow(row);
    const tasks = this.taskRepo
      .listByWorkspace(workspaceId, { assignedAgentId: agentId })
      .map((t) => this.taskRepo.hydrateTaskDTO(t));
    const activeClaims = this.fileClaimRepo
      .listByWorkspace(workspaceId, { agentId, status: 'active' })
      .map(mapFileClaimRow);
    const recentActivity = this.coordRepo
      .listActivityEvents(workspaceId, { agentId, limit: 30 })
      .map(mapActivityEventRow);

    return {
      agent,
      tasks,
      activeClaims,
      recentActivity,
    };
  }

  public createAgentFromWorkspace(
    workspaceId: string,
    userId: string,
    input: {
      displayName: string;
      agentType?: string;
      providerId?: string | null;
      roleDescription?: string;
      projectId?: string | null;
      capabilities?: string[];
      connectionInfo?: Record<string, unknown>;
    }
  ): { agent: AgentDTO; apiKey: AgentApiKeyDTO; rawApiKey: string } {
    this.workspaceService.requireMembership(workspaceId, userId, 'Admin');

    this.requireProject(workspaceId, input.projectId);

    const nowIso = new Date().toISOString();
    const agentId = newId('agt');
    const generatedKey = generateAgentApiKey();
    const keyId = newId('key');

    const { createdAgent, createdKey } = this.db.transaction(() => {
      const a = this.agentRepo.createAgent({
        id: agentId,
        workspace_id: workspaceId,
        project_id: input.projectId ?? null,
        display_name: input.displayName,
        agent_type: input.agentType ?? 'custom',
        provider_id: input.providerId ?? null,
        role_description: input.roleDescription ?? '',
        capabilities: JSON.stringify(input.capabilities ?? []),
        // DevRelay can start a CLI-backed agent at any time; others are offline until they connect.
        status: input.providerId ? 'Idle' : 'Offline',
        current_task_id: null,
        last_heartbeat_at: null,
        connection_info: JSON.stringify(input.connectionInfo ?? {}),
        is_demo: 0,
        registered_at: nowIso,
        updated_at: nowIso,
      });

      const k = this.agentRepo.createApiKey({
        id: keyId,
        workspace_id: workspaceId,
        agent_id: agentId,
        name: `${input.displayName} Default Key`,
        key_prefix: generatedKey.keyPrefix,
        key_hash: generatedKey.keyHash,
        scopes: JSON.stringify(['agent:all']),
        last_used_at: null,
        expires_at: null,
        revoked_at: null,
        created_by: userId,
        created_at: nowIso,
        agent_display_name: input.displayName,
      });

      return { createdAgent: a, createdKey: k };
    });

    const agentDto = mapAgentRow(createdAgent);
    const keyDto = mapAgentApiKeyRow(createdKey);

    this.activityService.recordEvent({
      workspaceId,
      projectId: agentDto.projectId,
      agentId: agentDto.id,
      userId,
      eventType: 'agent.provisioned',
      title: `Added agent ${agentDto.displayName}`,
      description: 'It has its own key.',
    });

    return {
      agent: agentDto,
      apiKey: keyDto,
      rawApiKey: generatedKey.rawKey,
    };
  }

  public updateAgent(
    workspaceId: string,
    agentId: string,
    userId: string,
    updates: {
      displayName?: string;
      agentType?: string;
      providerId?: string | null;
      roleDescription?: string;
      projectId?: string | null;
      capabilities?: string[];
      status?: AgentStatus;
      currentTaskId?: string | null;
    }
  ): AgentDTO {
    this.workspaceService.requireMembership(workspaceId, userId, 'Member');
    this.requireProject(workspaceId, updates.projectId);
    this.requireTask(workspaceId, updates.currentTaskId);
    const nowIso = new Date().toISOString();

    const updated = this.agentRepo.updateAgent(workspaceId, agentId, {
      displayName: updates.displayName,
      agentType: updates.agentType,
      providerId: updates.providerId,
      roleDescription: updates.roleDescription,
      projectId: updates.projectId,
      capabilities: updates.capabilities ? JSON.stringify(updates.capabilities) : undefined,
      status: updates.status,
      currentTaskId: updates.currentTaskId,
      updatedAt: nowIso,
    });

    if (!updated) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }

    const dto = mapAgentRow(updated);
    eventBroker.publish({
      id: newId('evt'),
      workspaceId,
      projectId: dto.projectId,
      agentId: dto.id,
      type: 'agent.updated',
      payload: { agent: dto },
    });

    return dto;
  }

  public deleteAgent(workspaceId: string, agentId: string, userId: string): void {
    this.workspaceService.requireMembership(workspaceId, userId, 'Admin');
    const existing = this.agentRepo.findById(workspaceId, agentId);
    if (!existing) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }

    assertNoActiveRuns(this.db, 'agent_id', agentId, 'removing this agent');
    this.agentRepo.deleteAgent(workspaceId, agentId);

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'agent.deleted',
      title: `Removed agent ${existing.display_name}`,
    });
  }

  // API Key Management
  public listApiKeys(workspaceId: string, userId: string): AgentApiKeyDTO[] {
    this.workspaceService.requireMembership(workspaceId, userId, 'Viewer');
    return this.agentRepo.listApiKeysByWorkspace(workspaceId).map(mapAgentApiKeyRow);
  }

  public createApiKey(
    workspaceId: string,
    userId: string,
    input: { name: string; agentId?: string | null; expiresInDays?: number | null }
  ): { apiKey: AgentApiKeyDTO; rawApiKey: string } {
    this.workspaceService.requireMembership(workspaceId, userId, 'Admin');

    let agentDisplayName: string | null = null;
    if (input.agentId) {
      const agent = this.agentRepo.findById(workspaceId, input.agentId);
      if (!agent) {
        throw new AppError(404, 'NOT_FOUND', 'Target agent not found in workspace.');
      }
      agentDisplayName = agent.display_name;
    }

    const nowIso = new Date().toISOString();
    const generated = generateAgentApiKey();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * 86400 * 1000).toISOString()
      : null;

    const created = this.agentRepo.createApiKey({
      id: newId('key'),
      workspace_id: workspaceId,
      agent_id: input.agentId ?? null,
      name: input.name,
      key_prefix: generated.keyPrefix,
      key_hash: generated.keyHash,
      scopes: JSON.stringify(['agent:all']),
      last_used_at: null,
      expires_at: expiresAt,
      revoked_at: null,
      created_by: userId,
      created_at: nowIso,
      agent_display_name: agentDisplayName,
    });

    this.activityService.recordEvent({
      workspaceId,
      agentId: input.agentId ?? null,
      userId,
      eventType: 'apikey.created',
      title: `Created the key "${input.name}"`,
    });

    return {
      apiKey: mapAgentApiKeyRow(created),
      rawApiKey: generated.rawKey,
    };
  }

  public revokeApiKey(workspaceId: string, keyId: string, userId: string): void {
    this.workspaceService.requireMembership(workspaceId, userId, 'Admin');
    const nowIso = new Date().toISOString();
    const key = this.agentRepo.listApiKeysByWorkspace(workspaceId).find((k) => k.id === keyId);
    const ok = this.agentRepo.revokeApiKey(workspaceId, keyId, nowIso);
    if (!ok) {
      throw new AppError(404, 'NOT_FOUND', 'Active API key not found in workspace.');
    }

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'apikey.revoked',
      title: `Turned off the key "${key?.name ?? keyId}"`,
    });
  }

  // External Agent Machine API Methods
  public verifyApiKey(rawKey: string): { keyRow: AgentApiKeyRow; agentRow?: AgentRow } {
    if (!rawKey || !rawKey.startsWith('dvr_')) {
      throw new AppError(401, 'UNAUTHORIZED', 'Valid DevRelay Agent API key required.');
    }

    const keyHash = hashSha256(rawKey);
    const nowIso = new Date().toISOString();
    const keyRow = this.agentRepo.findActiveApiKeyByHash(keyHash, nowIso);

    if (!keyRow) {
      throw new AppError(401, 'UNAUTHORIZED', 'Invalid, expired, or revoked Agent API key.');
    }

    this.agentRepo.touchApiKeyLastUsed(keyRow.id, nowIso);

    let agentRow: AgentRow | undefined;
    if (keyRow.agent_id) {
      agentRow = this.agentRepo.findById(keyRow.workspace_id, keyRow.agent_id);
    }

    return { keyRow, agentRow };
  }

  public registerExternalAgent(
    keyRow: AgentApiKeyRow,
    input: {
      displayName: string;
      agentType?: string;
      projectId?: string | null;
      capabilities?: string[];
      status?: 'Online' | 'Idle' | 'Working' | 'Blocked';
      connectionInfo?: Record<string, unknown>;
    }
  ): AgentDTO {
    const workspaceId = keyRow.workspace_id;
    const nowIso = new Date().toISOString();

    this.requireProject(workspaceId, input.projectId);

    let agentRow: AgentRow;

    if (keyRow.agent_id) {
      const existing = this.agentRepo.findById(workspaceId, keyRow.agent_id);
      if (existing) {
        agentRow = this.agentRepo.updateAgent(workspaceId, existing.id, {
          displayName: input.displayName || existing.display_name,
          agentType: input.agentType || existing.agent_type,
          projectId: input.projectId !== undefined ? input.projectId : existing.project_id,
          capabilities: input.capabilities ? JSON.stringify(input.capabilities) : existing.capabilities,
          status: input.status ?? 'Online',
          lastHeartbeatAt: nowIso,
          connectionInfo: input.connectionInfo
            ? JSON.stringify(input.connectionInfo)
            : existing.connection_info,
          updatedAt: nowIso,
        })!;
      } else {
        const newAgentId = keyRow.agent_id;
        agentRow = this.agentRepo.createAgent({
          id: newAgentId,
          workspace_id: workspaceId,
          project_id: input.projectId ?? null,
          display_name: input.displayName,
          agent_type: input.agentType ?? 'custom',
          capabilities: JSON.stringify(input.capabilities ?? []),
          status: input.status ?? 'Online',
          current_task_id: null,
          last_heartbeat_at: nowIso,
          connection_info: JSON.stringify(input.connectionInfo ?? {}),
          is_demo: 0,
          registered_at: nowIso,
          updated_at: nowIso,
        });
      }
    } else {
      const newAgentId = newId('agt');
      agentRow = this.db.transaction(() => {
        const created = this.agentRepo.createAgent({
          id: newAgentId,
          workspace_id: workspaceId,
          project_id: input.projectId ?? null,
          display_name: input.displayName,
          agent_type: input.agentType ?? 'custom',
          capabilities: JSON.stringify(input.capabilities ?? []),
          status: input.status ?? 'Online',
          current_task_id: null,
          last_heartbeat_at: nowIso,
          connection_info: JSON.stringify(input.connectionInfo ?? {}),
          is_demo: 0,
          registered_at: nowIso,
          updated_at: nowIso,
        });
        this.agentRepo.bindApiKeyToAgent(keyRow.id, newAgentId, nowIso);
        return created;
      });
    }

    const dto = mapAgentRow(agentRow);

    this.activityService.recordEvent({
      workspaceId,
      projectId: dto.projectId,
      agentId: dto.id,
      eventType: 'agent.registered',
      title: `${dto.displayName} connected`,
      description: `It works through ${dto.agentType}.`,
    });

    return dto;
  }

  public recordHeartbeat(
    agentRow: AgentRow,
    input: {
      status?: 'Online' | 'Idle' | 'Working' | 'Blocked';
      currentTaskId?: string | null;
      connectionInfo?: Record<string, unknown>;
    }
  ): AgentDTO {
    this.requireTask(agentRow.workspace_id, input.currentTaskId);
    const nowIso = new Date().toISOString();
    const prevStatus = agentRow.status;
    const nextStatus: AgentStatus =
      input.status ?? (prevStatus === 'Offline' ? 'Online' : prevStatus);

    const updated = this.agentRepo.updateAgent(agentRow.workspace_id, agentRow.id, {
      status: nextStatus,
      currentTaskId: input.currentTaskId !== undefined ? input.currentTaskId : agentRow.current_task_id,
      lastHeartbeatAt: nowIso,
      connectionInfo: input.connectionInfo
        ? JSON.stringify(input.connectionInfo)
        : agentRow.connection_info,
      updatedAt: nowIso,
    })!;

    const dto = mapAgentRow(updated);

    if (prevStatus !== nextStatus) {
      this.activityService.recordEvent({
        workspaceId: dto.workspaceId,
        projectId: dto.projectId,
        agentId: dto.id,
        taskId: dto.currentTaskId,
        eventType: 'agent.status_changed',
        title: `${dto.displayName} went from ${prevStatus} to ${nextStatus}`,
        metadata: { previousStatus: prevStatus, currentStatus: nextStatus },
      });
    } else {
      eventBroker.publish({
        id: newId('evt'),
        workspaceId: dto.workspaceId,
        projectId: dto.projectId,
        agentId: dto.id,
        type: 'agent.heartbeat',
        payload: { agent: dto },
      }, { transient: true });
    }

    return dto;
  }
}
