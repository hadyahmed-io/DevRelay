export type AgentStatus = 'Online' | 'Idle' | 'Working' | 'Blocked' | 'Offline';
export type TaskStatus =
  | 'Backlog'
  | 'Ready'
  | 'Claimed'
  | 'In Progress'
  | 'Blocked'
  | 'In Review'
  | 'Completed'
  | 'Cancelled';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';
export type MessageType = 'direct' | 'broadcast' | 'task' | 'system' | 'handoff';

export interface DevRelayClientOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
}

export interface AgentProfile {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  displayName: string;
  agentType: string;
  capabilities: string[];
  status: AgentStatus;
  currentTaskId: string | null;
  currentTaskTitle: string | null;
  activeClaimsCount: number;
  lastHeartbeatAt: string | null;
  connectionInfo: Record<string, unknown>;
  isDemo: boolean;
  registeredAt: string;
  updatedAt: string;
}

export interface AgentTask {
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
  allowSharedAssignment: boolean;
  acceptanceCriteria: string[];
  labels: string[];
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  isBlockedByDependencies: boolean;
}

export interface FileClaimRecord {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  agentId: string;
  agentName: string | null;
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
}

export interface FileClaimConflictDetails {
  granted: false;
  filePath: string;
  projectId: string;
  projectName: string;
  currentOwner: {
    agentId: string;
    agentName: string | null;
    agentStatus?: string | null;
  };
  associatedTask: {
    taskId: string;
    taskTitle: string | null;
  } | null;
  claimId: string;
  claimedAt: string;
  expiresAt: string;
  reason: string;
}

export type ClaimFileResult =
  | {
      granted: true;
      renewed: boolean;
      claim: FileClaimRecord;
    }
  | {
      granted: false;
      renewed: false;
      message: string;
      conflict: FileClaimConflictDetails;
    };

export interface HandoffReport {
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
  acknowledgedAt: string | null;
  createdAt: string;
}

export interface AgentMessage {
  id: string;
  workspaceId: string;
  projectId: string | null;
  taskId: string | null;
  senderUserId: string | null;
  senderUserName: string | null;
  senderAgentId: string | null;
  senderAgentName: string | null;
  recipientAgentId: string | null;
  recipientAgentName: string | null;
  messageType: MessageType;
  content: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}

export interface TaskContextResponse {
  task: AgentTask;
  comments: Array<{
    id: string;
    content: string;
    authorUserName: string | null;
    authorAgentName: string | null;
    createdAt: string;
  }>;
  handoffs: HandoffReport[];
  latestHandoff: HandoffReport | null;
  activeFileClaims: FileClaimRecord[];
}

export interface RegisterAgentInput {
  displayName: string;
  agentType?: string;
  projectId?: string | null;
  capabilities?: string[];
  status?: 'Online' | 'Idle' | 'Working' | 'Blocked';
  connectionInfo?: Record<string, unknown>;
}

export interface HeartbeatInput {
  status?: 'Online' | 'Idle' | 'Working' | 'Blocked';
  currentTaskId?: string | null;
  connectionInfo?: Record<string, unknown>;
}

export interface ClaimFileInput {
  projectId: string;
  path: string;
  taskId?: string | null;
  reason?: string;
  leaseSeconds?: number;
  throwOnConflict?: boolean;
}

export interface SubmitHandoffInput {
  toAgentId?: string | null;
  summary: string;
  workCompleted: string;
  filesModified?: string[];
  implementationDecisions?: string;
  technicalAssumptions?: string;
  testsExecuted?: string;
  testResults?: string;
  remainingWork?: string;
  knownIssues?: string;
  blockers?: string;
  recommendedNextSteps?: string;
  transferTaskOwnership?: boolean;
  nextTaskStatus?: TaskStatus;
}

export interface SendMessageInput {
  projectId?: string | null;
  taskId?: string | null;
  recipientAgentId?: string | null;
  recipientUserId?: string | null;
  messageType?: MessageType;
  content: string;
  metadata?: Record<string, unknown>;
}

export class DevRelayApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: string,
    message: string,
    details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'DevRelayApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class DevRelayAgentClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly fetchFn: typeof fetch;

  constructor(options: DevRelayClientOptions) {
    if (!options.baseUrl) {
      throw new Error('DevRelayAgentClient requires a valid baseUrl.');
    }
    if (!options.apiKey) {
      throw new Error('DevRelayAgentClient requires a valid apiKey.');
    }
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 10000;
    this.maxRetries = options.maxRetries ?? 2;
    this.retryDelayMs = options.retryDelayMs ?? 150;
    this.fetchFn = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    isIdempotent = false
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let attempt = 0;

    while (true) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchFn(url, {
          method,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
            'X-Agent-Api-Key': this.apiKey,
          },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });

        clearTimeout(timer);

        const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

        if (!res.ok) {
          const errObj = (data?.error ?? {}) as Record<string, unknown>;
          const apiErr = new DevRelayApiError(
            res.status,
            typeof errObj.code === 'string' ? errObj.code : 'API_ERROR',
            typeof errObj.message === 'string' ? errObj.message : `HTTP ${res.status}`,
            errObj.details as Record<string, unknown> | undefined
          );

          if (isIdempotent && res.status >= 500 && attempt < this.maxRetries) {
            attempt++;
            await new Promise((r) => setTimeout(r, this.retryDelayMs * attempt));
            continue;
          }

          throw apiErr;
        }

        return data as T;
      } catch (err) {
        clearTimeout(timer);
        if (err instanceof DevRelayApiError) {
          throw err;
        }
        if (isIdempotent && attempt < this.maxRetries) {
          attempt++;
          await new Promise((r) => setTimeout(r, this.retryDelayMs * attempt));
          continue;
        }
        throw err;
      }
    }
  }

  public async register(input: RegisterAgentInput): Promise<AgentProfile> {
    const res = await this.request<{ agent: AgentProfile }>(
      'POST',
      '/api/agent/register',
      input,
      true
    );
    return res.agent;
  }

  public async heartbeat(
    input?: HeartbeatInput
  ): Promise<{ agent: AgentProfile; serverTime: string }> {
    return this.request<{ agent: AgentProfile; serverTime: string }>(
      'POST',
      '/api/agent/heartbeat',
      input ?? {},
      true
    );
  }

  public async getMe(): Promise<AgentProfile> {
    const res = await this.request<{ agent: AgentProfile }>('GET', '/api/agent/me', undefined, true);
    return res.agent;
  }

  public async getTasks(filters?: {
    projectId?: string;
    status?: string;
    priority?: string;
    assignedToMe?: boolean;
  }): Promise<AgentTask[]> {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.assignedToMe) params.set('assignedToMe', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await this.request<{ tasks: AgentTask[] }>('GET', `/api/agent/tasks${qs}`, undefined, true);
    return res.tasks;
  }

  public async getAssignedTasks(): Promise<AgentTask[]> {
    return this.getTasks({ assignedToMe: true });
  }

  public async claimTask(
    taskId: string,
    options?: { role?: 'primary' | 'collaborator' | 'reviewer'; startImmediately?: boolean }
  ): Promise<AgentTask> {
    const res = await this.request<{ task: AgentTask }>(
      'POST',
      `/api/agent/tasks/${encodeURIComponent(taskId)}/claim`,
      options ?? {}
    );
    return res.task;
  }

  public async updateTaskStatus(
    taskId: string,
    status: TaskStatus,
    note?: string
  ): Promise<AgentTask> {
    const res = await this.request<{ task: AgentTask }>(
      'PATCH',
      `/api/agent/tasks/${encodeURIComponent(taskId)}/status`,
      { status, note }
    );
    return res.task;
  }

  public async getTaskContext(taskId: string): Promise<TaskContextResponse> {
    return this.request<TaskContextResponse>(
      'GET',
      `/api/agent/tasks/${encodeURIComponent(taskId)}/context`,
      undefined,
      true
    );
  }

  public async submitHandoff(
    taskId: string,
    input: SubmitHandoffInput
  ): Promise<HandoffReport> {
    const res = await this.request<{ handoff: HandoffReport }>(
      'POST',
      `/api/agent/tasks/${encodeURIComponent(taskId)}/handoffs`,
      input
    );
    return res.handoff;
  }

  public async acknowledgeHandoff(handoffId: string): Promise<HandoffReport> {
    const res = await this.request<{ handoff: HandoffReport }>(
      'POST',
      `/api/agent/handoffs/${encodeURIComponent(handoffId)}/acknowledge`,
      {}
    );
    return res.handoff;
  }

  public async getMessages(filters?: {
    projectId?: string;
    taskId?: string;
    unreadOnly?: boolean;
    allWorkspace?: boolean;
  }): Promise<AgentMessage[]> {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.taskId) params.set('taskId', filters.taskId);
    if (filters?.unreadOnly) params.set('unreadOnly', 'true');
    if (filters?.allWorkspace) params.set('allWorkspace', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await this.request<{ messages: AgentMessage[] }>(
      'GET',
      `/api/agent/messages${qs}`,
      undefined,
      true
    );
    return res.messages;
  }

  public async sendMessage(input: SendMessageInput): Promise<AgentMessage> {
    const res = await this.request<{ message: AgentMessage }>(
      'POST',
      '/api/agent/messages',
      input
    );
    return res.message;
  }

  public async claimFile(input: ClaimFileInput): Promise<ClaimFileResult> {
    const { throwOnConflict, ...payload } = input;
    try {
      const res = await this.request<{
        granted: true;
        renewed: boolean;
        claim: FileClaimRecord;
      }>('POST', '/api/agent/file-claims', payload);
      return res;
    } catch (err) {
      if (
        err instanceof DevRelayApiError &&
        err.statusCode === 409 &&
        err.code === 'FILE_CLAIM_CONFLICT' &&
        !throwOnConflict
      ) {
        return {
          granted: false,
          renewed: false,
          message: err.message,
          conflict: (err.details as unknown as FileClaimConflictDetails) ?? {
            granted: false,
            filePath: input.path,
            projectId: input.projectId,
            projectName: '',
            currentOwner: { agentId: 'unknown', agentName: null },
            associatedTask: null,
            claimId: '',
            claimedAt: '',
            expiresAt: '',
            reason: '',
          },
        };
      }
      throw err;
    }
  }

  public async getFileClaims(filters?: {
    projectId?: string;
    mine?: boolean;
    status?: string;
  }): Promise<FileClaimRecord[]> {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.mine) params.set('mine', 'true');
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const res = await this.request<{ claims: FileClaimRecord[] }>(
      'GET',
      `/api/agent/file-claims${qs}`,
      undefined,
      true
    );
    return res.claims;
  }

  public async releaseFileClaim(
    claimId: string
  ): Promise<{ released: boolean; claim: FileClaimRecord }> {
    return this.request<{ released: boolean; claim: FileClaimRecord }>(
      'DELETE',
      `/api/agent/file-claims/${encodeURIComponent(claimId)}`
    );
  }

  public async renewFileClaim(
    claimId: string,
    leaseSeconds?: number
  ): Promise<{ renewed: boolean; claim: FileClaimRecord }> {
    return this.request<{ renewed: boolean; claim: FileClaimRecord }>(
      'POST',
      `/api/agent/file-claims/${encodeURIComponent(claimId)}/renew`,
      { leaseSeconds },
      true
    );
  }
}
