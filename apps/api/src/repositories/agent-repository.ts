import { AppDatabase } from '../db/database';
import { AgentStatus } from '../validation/schemas';

export interface AgentRow {
  id: string;
  workspace_id: string;
  project_id: string | null;
  display_name: string;
  agent_type: string;
  provider_id?: string | null;
  role_description?: string;
  capabilities: string;
  status: AgentStatus;
  current_task_id: string | null;
  last_heartbeat_at: string | null;
  connection_info: string;
  is_demo: number;
  registered_at: string;
  updated_at: string;
  project_name?: string | null;
  current_task_title?: string | null;
  active_claims_count?: number;
  active_execution_id?: string | null;
}

export interface AgentApiKeyRow {
  id: string;
  workspace_id: string;
  agent_id: string | null;
  name: string;
  key_prefix: string;
  key_hash: string;
  scopes: string;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  created_by: string | null;
  created_at: string;
  agent_display_name?: string | null;
}

export interface AgentDTO {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  displayName: string;
  agentType: string;
  providerId: string | null;
  roleDescription: string;
  capabilities: string[];
  status: AgentStatus;
  currentTaskId: string | null;
  currentTaskTitle: string | null;
  activeExecutionId: string | null;
  activeClaimsCount: number;
  lastHeartbeatAt: string | null;
  connectionInfo: Record<string, unknown>;
  isDemo: boolean;
  registeredAt: string;
  updatedAt: string;
}

export interface AgentApiKeyDTO {
  id: string;
  workspaceId: string;
  agentId: string | null;
  agentDisplayName: string | null;
  name: string;
  keyPrefix: string;
  scopes: string[];
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdBy: string | null;
  createdAt: string;
}

export function mapAgentRow(row: AgentRow): AgentDTO {
  let caps: string[] = [];
  let conn: Record<string, unknown> = {};
  try {
    caps = JSON.parse(row.capabilities);
  } catch {
    caps = [];
  }
  try {
    conn = JSON.parse(row.connection_info);
  } catch {
    conn = {};
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    displayName: row.display_name,
    agentType: row.agent_type,
    providerId: row.provider_id ?? null,
    roleDescription: row.role_description ?? '',
    capabilities: caps,
    status: row.status,
    currentTaskId: row.current_task_id,
    currentTaskTitle: row.current_task_title ?? null,
    activeExecutionId: row.active_execution_id ?? null,
    activeClaimsCount: Number(row.active_claims_count ?? 0),
    lastHeartbeatAt: row.last_heartbeat_at,
    connectionInfo: conn,
    isDemo: Boolean(row.is_demo),
    registeredAt: row.registered_at,
    updatedAt: row.updated_at,
  };
}

export function mapAgentApiKeyRow(row: AgentApiKeyRow): AgentApiKeyDTO {
  let scopes: string[] = ['agent:all'];
  try {
    scopes = JSON.parse(row.scopes);
  } catch {
    scopes = ['agent:all'];
  }
  return {
    id: row.id,
    workspaceId: row.workspace_id,
    agentId: row.agent_id,
    agentDisplayName: row.agent_display_name ?? null,
    name: row.name,
    keyPrefix: row.key_prefix,
    scopes,
    lastUsedAt: row.last_used_at,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

/** Marks the short-lived key a run gets; it is not a key anyone created or can manage. */
export const RUN_KEY_SCOPE = 'run';

export class AgentRepository {
  constructor(private readonly db: AppDatabase) {}

  public findById(workspaceId: string, agentId: string): AgentRow | undefined {
    return this.db.get<AgentRow>(
      `SELECT a.*,
        p.name AS project_name,
        t.title AS current_task_title,
        (SELECT COUNT(*) FROM file_claims fc WHERE fc.agent_id = a.id AND fc.status = 'active') AS active_claims_count,
        (SELECT e.id FROM executions e WHERE e.agent_id = a.id AND e.status IN ('queued', 'starting', 'running') ORDER BY e.created_at DESC LIMIT 1) AS active_execution_id
       FROM agents a
       LEFT JOIN projects p ON p.id = a.project_id
       LEFT JOIN tasks t ON t.id = a.current_task_id
       WHERE a.workspace_id = ? AND a.id = ?`,
      workspaceId,
      agentId
    );
  }

  public findByIdGlobal(agentId: string): AgentRow | undefined {
    return this.db.get<AgentRow>(
      `SELECT a.*,
        p.name AS project_name,
        t.title AS current_task_title,
        (SELECT COUNT(*) FROM file_claims fc WHERE fc.agent_id = a.id AND fc.status = 'active') AS active_claims_count,
        (SELECT e.id FROM executions e WHERE e.agent_id = a.id AND e.status IN ('queued', 'starting', 'running') ORDER BY e.created_at DESC LIMIT 1) AS active_execution_id
       FROM agents a
       LEFT JOIN projects p ON p.id = a.project_id
       LEFT JOIN tasks t ON t.id = a.current_task_id
       WHERE a.id = ?`,
      agentId
    );
  }

  public listByWorkspace(
    workspaceId: string,
    filters?: { projectId?: string; status?: string }
  ): AgentRow[] {
    let sql = `
      SELECT a.*,
        p.name AS project_name,
        t.title AS current_task_title,
        (SELECT COUNT(*) FROM file_claims fc WHERE fc.agent_id = a.id AND fc.status = 'active') AS active_claims_count,
        (SELECT e.id FROM executions e WHERE e.agent_id = a.id AND e.status IN ('queued', 'starting', 'running') ORDER BY e.created_at DESC LIMIT 1) AS active_execution_id
      FROM agents a
      LEFT JOIN projects p ON p.id = a.project_id
      LEFT JOIN tasks t ON t.id = a.current_task_id
      WHERE a.workspace_id = ?
    `;
    const params: Array<string> = [workspaceId];

    if (filters?.projectId) {
      sql += ` AND a.project_id = ?`;
      params.push(filters.projectId);
    }

    if (filters?.status) {
      sql += ` AND a.status = ?`;
      params.push(filters.status);
    }

    sql += ` ORDER BY CASE WHEN a.status != 'Offline' THEN 0 ELSE 1 END, a.registered_at DESC`;
    return this.db.all<AgentRow>(sql, ...params);
  }

  public createAgent(agent: AgentRow): AgentRow {
    this.db.run(
      `INSERT INTO agents (
        id, workspace_id, project_id, display_name, agent_type, provider_id, role_description,
        capabilities, status, current_task_id, last_heartbeat_at, connection_info, is_demo,
        registered_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      agent.id,
      agent.workspace_id,
      agent.project_id,
      agent.display_name,
      agent.agent_type,
      agent.provider_id ?? null,
      agent.role_description ?? '',
      agent.capabilities,
      agent.status,
      agent.current_task_id,
      agent.last_heartbeat_at,
      agent.connection_info,
      agent.is_demo,
      agent.registered_at,
      agent.updated_at
    );

    return this.findById(agent.workspace_id, agent.id)!;
  }

  public updateAgent(
    workspaceId: string,
    agentId: string,
    updates: {
      displayName?: string;
      agentType?: string;
      providerId?: string | null;
      roleDescription?: string;
      projectId?: string | null;
      capabilities?: string;
      status?: AgentStatus;
      currentTaskId?: string | null;
      lastHeartbeatAt?: string | null;
      connectionInfo?: string;
      updatedAt: string;
    }
  ): AgentRow | undefined {
    const existing = this.findById(workspaceId, agentId);
    if (!existing) return undefined;

    this.db.run(
      `UPDATE agents
       SET display_name = ?, agent_type = ?, provider_id = ?, role_description = ?,
           project_id = ?, capabilities = ?,
           status = ?, current_task_id = ?, last_heartbeat_at = ?, connection_info = ?,
           updated_at = ?
       WHERE workspace_id = ? AND id = ?`,
      updates.displayName ?? existing.display_name,
      updates.agentType ?? existing.agent_type,
      updates.providerId !== undefined ? updates.providerId : (existing.provider_id ?? null),
      updates.roleDescription !== undefined ? updates.roleDescription : (existing.role_description ?? ''),
      updates.projectId !== undefined ? updates.projectId : existing.project_id,
      updates.capabilities ?? existing.capabilities,
      updates.status ?? existing.status,
      updates.currentTaskId !== undefined ? updates.currentTaskId : existing.current_task_id,
      updates.lastHeartbeatAt !== undefined ? updates.lastHeartbeatAt : existing.last_heartbeat_at,
      updates.connectionInfo ?? existing.connection_info,
      updates.updatedAt,
      workspaceId,
      agentId
    );

    return this.findById(workspaceId, agentId);
  }

  public deleteAgent(workspaceId: string, agentId: string): boolean {
    const res = this.db.run('DELETE FROM agents WHERE workspace_id = ? AND id = ?', workspaceId, agentId);
    return res.changes > 0;
  }

  public findAndMarkStaleAgentsOffline(nowIso: string): AgentRow[] {
    const nowMs = new Date(nowIso).getTime();

    const activeAgents = this.db.all<AgentRow & { heartbeat_timeout_seconds: number }>(
      `SELECT a.*, w.heartbeat_timeout_seconds
       FROM agents a
       INNER JOIN workspaces w ON w.id = a.workspace_id
       WHERE a.status != 'Offline' AND a.is_demo = 0
         -- Agents DevRelay starts itself have no heartbeat; their process is watched directly.
         AND NOT (a.provider_id IS NOT NULL AND a.last_heartbeat_at IS NULL)
         AND NOT EXISTS (
           SELECT 1 FROM executions e
           WHERE e.agent_id = a.id AND e.status IN ('queued', 'starting', 'running')
         )`
    );

    const newlyOffline: AgentRow[] = [];

    for (const agent of activeAgents) {
      const timeoutMs = (agent.heartbeat_timeout_seconds || 60) * 1000;
      const lastBeatMs = agent.last_heartbeat_at
        ? new Date(agent.last_heartbeat_at).getTime()
        : new Date(agent.registered_at).getTime();

      if (nowMs - lastBeatMs > timeoutMs) {
        this.db.run(
          `UPDATE agents SET status = 'Offline', updated_at = ? WHERE id = ?`,
          nowIso,
          agent.id
        );
        const updated = this.findById(agent.workspace_id, agent.id);
        if (updated) {
          newlyOffline.push(updated);
        }
      }
    }

    return newlyOffline;
  }

  // API Key Methods
  public createApiKey(keyRow: AgentApiKeyRow): AgentApiKeyRow {
    this.db.run(
      `INSERT INTO agent_api_keys (
        id, workspace_id, agent_id, name, key_prefix, key_hash,
        scopes, last_used_at, expires_at, revoked_at, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      keyRow.id,
      keyRow.workspace_id,
      keyRow.agent_id,
      keyRow.name,
      keyRow.key_prefix,
      keyRow.key_hash,
      keyRow.scopes,
      keyRow.last_used_at,
      keyRow.expires_at,
      keyRow.revoked_at,
      keyRow.created_by,
      keyRow.created_at
    );
    return keyRow;
  }

  public findActiveApiKeyByHash(keyHash: string, nowIso: string): AgentApiKeyRow | undefined {
    return this.db.get<AgentApiKeyRow>(
      `SELECT k.*, a.display_name AS agent_display_name
       FROM agent_api_keys k
       LEFT JOIN agents a ON a.id = k.agent_id
       WHERE k.key_hash = ?
         AND k.revoked_at IS NULL
         AND (k.expires_at IS NULL OR k.expires_at > ?)`,
      keyHash,
      nowIso
    );
  }

  public bindApiKeyToAgent(keyId: string, agentId: string, nowIso: string): void {
    this.db.run(
      `UPDATE agent_api_keys SET agent_id = ?, last_used_at = ? WHERE id = ?`,
      agentId,
      nowIso,
      keyId
    );
  }

  public touchApiKeyLastUsed(keyId: string, nowIso: string): void {
    this.db.run(`UPDATE agent_api_keys SET last_used_at = ? WHERE id = ?`, nowIso, keyId);
  }

  public listApiKeysByWorkspace(workspaceId: string): AgentApiKeyRow[] {
    return this.db.all<AgentApiKeyRow>(
      `SELECT k.*, a.display_name AS agent_display_name
       FROM agent_api_keys k
       LEFT JOIN agents a ON a.id = k.agent_id
       WHERE k.workspace_id = ? AND k.scopes != ?
       ORDER BY k.created_at DESC`,
      workspaceId,
      JSON.stringify([RUN_KEY_SCOPE])
    );
  }

  public revokeApiKey(workspaceId: string, keyId: string, nowIso: string): boolean {
    const res = this.db.run(
      `UPDATE agent_api_keys SET revoked_at = ? WHERE workspace_id = ? AND id = ? AND revoked_at IS NULL`,
      nowIso,
      workspaceId,
      keyId
    );
    return res.changes > 0;
  }
}
