import { useAppStore } from '../stores/app-store';
import {
  ActivityEvent,
  Agent,
  AgentApiKey,
  AgentExecution,
  DashboardSummary,
  DesktopRuntimeInfo,
  ExecutionEvent,
  ExecutionPermissions,
  FileClaim,
  Handoff,
  McpAuditLog,
  McpServerStatus,
  Message,
  NotificationItem,
  Project,
  ProviderId,
  ProviderRecord,
  RunnerStatus,
  Task,
  TaskComment,
  TaskPriority,
  TaskStatus,
  User,
  Workspace,
  WorkspaceMember,
  WorkspaceRole,
} from '../types';

export function resolveApiBaseUrl(): string {
  if (import.meta.env.VITE_API_BASE_URL) {
    return import.meta.env.VITE_API_BASE_URL;
  }
  if (
    typeof window !== 'undefined' &&
    (window.location.hostname === 'tauri.localhost' ||
      Boolean((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__))
  ) {
    return 'http://127.0.0.1:3001';
  }
  return '';
}

const API_BASE = resolveApiBaseUrl();

export class ApiClientError extends Error {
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
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = useAppStore.getState().sessionToken;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (networkErr) {
    const endpoint = API_BASE || window.location.origin;
    const msg = `Cannot connect to local DevRelay backend at ${endpoint}. Verify the local server is running or click Retry Connection.`;
    console.warn('[DevRelay Diagnostic] Backend network error:', {
      method,
      path,
      endpoint,
      reason: networkErr instanceof Error ? networkErr.message : String(networkErr),
    });
    useAppStore.getState().setBackendStatus('unreachable', msg);
    throw new ApiClientError(0, 'BACKEND_UNREACHABLE', msg);
  }

  useAppStore.getState().setBackendStatus('connected', null);

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    const errObj = (data?.error ?? {}) as Record<string, unknown>;
    throw new ApiClientError(
      res.status,
      typeof errObj.code === 'string' ? errObj.code : 'API_ERROR',
      typeof errObj.message === 'string' ? errObj.message : `Request failed (${res.status})`,
      errObj.details as Record<string, unknown> | undefined
    );
  }

  return data as T;
}

// Helper for invoking Tauri 2 native commands when running inside the Tauri desktop shell
async function tryTauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
  try {
    const w = window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: (command: string, payload?: Record<string, unknown>) => Promise<T>;
      };
    };
    if (w.__TAURI_INTERNALS__ && typeof w.__TAURI_INTERNALS__.invoke === 'function') {
      return await w.__TAURI_INTERNALS__.invoke(cmd, args || {});
    }
  } catch {
    // Fall back to local backend HTTP bridge
  }
  return null;
}

export const api = {
  // Auth & Local Desktop Session Bootstrap
  desktopBootstrap: () =>
    request<{ user: User; sessionToken: string; workspaces: Workspace[] }>(
      'POST',
      '/api/auth/desktop-bootstrap'
    ),

  register: (input: { email: string; name: string; password: string }) =>
    request<{ user: User; sessionToken: string; workspaces: Workspace[] }>(
      'POST',
      '/api/auth/register',
      input
    ),

  login: (input: { email: string; password: string }) =>
    request<{ user: User; sessionToken: string; workspaces: Workspace[] }>(
      'POST',
      '/api/auth/login',
      input
    ),

  logout: () => request<{ loggedOut: boolean }>('POST', '/api/auth/logout'),

  getMe: () =>
    request<{ user: User; sessionToken: string; workspaces: Workspace[] }>('GET', '/api/auth/me'),

  updateProfile: (input: {
    name?: string;
    avatarColor?: string;
    notificationPreferences?: Record<string, boolean>;
  }) => request<{ user: User }>('PATCH', '/api/auth/profile', input),

  // Desktop Native Runtime & Folder Dialogs
  getDesktopRuntime: () => request<DesktopRuntimeInfo>('GET', '/api/desktop/runtime'),

  updateDesktopPreferences: (input: {
    theme?: 'dark' | 'light';
    shutdownPolicy?: 'ask' | 'cancel_all' | 'keep_running';
    defaultExecutionTimeoutSeconds?: number;
    defaultWorkingDirectory?: string | null;
    desktopNotificationsEnabled?: boolean;
  }) => request<DesktopRuntimeInfo>('PUT', '/api/desktop/preferences', input),

  selectFolderDialog: async (initialDir?: string) => {
    const tauriRes = await tryTauriInvoke<{ cancelled: boolean; path: string | null }>(
      'select_folder_dialog',
      { initialDir }
    );
    if (tauriRes) return tauriRes;
    return request<{ cancelled: boolean; path: string | null }>(
      'POST',
      '/api/desktop/select-folder',
      { initialDir }
    );
  },

  openInExplorer: async (targetPath: string) => {
    const tauriRes = await tryTauriInvoke<boolean>('open_path_in_explorer', { path: targetPath });
    if (tauriRes !== null) return { opened: true, path: targetPath };
    return request<{ opened: boolean; path: string }>('POST', '/api/desktop/open-explorer', {
      path: targetPath,
    });
  },

  // Workspaces
  listWorkspaces: () => request<{ workspaces: Workspace[] }>('GET', '/api/workspaces'),

  createWorkspace: (input: {
    name: string;
    description?: string;
    heartbeatTimeoutSeconds?: number;
    defaultClaimLeaseSeconds?: number;
  }) => request<{ workspace: Workspace }>('POST', '/api/workspaces', input),

  updateWorkspace: (
    workspaceId: string,
    input: {
      name?: string;
      description?: string;
      status?: 'active' | 'archived';
      heartbeatTimeoutSeconds?: number;
      defaultClaimLeaseSeconds?: number;
    }
  ) => request<{ workspace: Workspace }>('PATCH', `/api/workspaces/${workspaceId}`, input),

  deleteWorkspace: (workspaceId: string) =>
    request<{ deleted: boolean }>('DELETE', `/api/workspaces/${workspaceId}`),

  loadDemoWorkspace: () =>
    request<{ workspace: Workspace; workspaces: Workspace[] }>('POST', '/api/workspaces/demo/load'),

  resetDemoWorkspaces: () =>
    request<{ removedCount: number; workspaces: Workspace[] }>(
      'DELETE',
      '/api/workspaces/demo/reset'
    ),

  runLiveDemoScenario: (workspaceId: string) =>
    request<{
      completed: boolean;
      steps: string[];
      projectId: string;
      taskId: string;
      handoffId: string;
    }>('POST', `/api/workspaces/${workspaceId}/demo/run-scenario`),

  getDashboard: (workspaceId: string) =>
    request<DashboardSummary>('GET', `/api/workspaces/${workspaceId}/dashboard`),

  // Members
  listMembers: (workspaceId: string) =>
    request<{ members: WorkspaceMember[] }>('GET', `/api/workspaces/${workspaceId}/members`),

  addMember: (workspaceId: string, input: { email: string; role: WorkspaceRole }) =>
    request<{ members: WorkspaceMember[] }>('POST', `/api/workspaces/${workspaceId}/members`, input),

  updateMemberRole: (workspaceId: string, userId: string, role: WorkspaceRole) =>
    request<{ members: WorkspaceMember[] }>(
      'PATCH',
      `/api/workspaces/${workspaceId}/members/${userId}`,
      { role }
    ),

  removeMember: (workspaceId: string, userId: string) =>
    request<{ members: WorkspaceMember[] }>(
      'DELETE',
      `/api/workspaces/${workspaceId}/members/${userId}`
    ),

  // Projects
  listProjects: (
    workspaceId: string,
    filters?: { status?: string; search?: string; tag?: string }
  ) => {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.tag) params.set('tag', filters.tag);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ projects: Project[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/projects${qs}`
    );
  },

  getProjectDetails: (workspaceId: string, projectId: string) =>
    request<{
      project: Project;
      tasks: Task[];
      agents: Agent[];
      fileClaims: FileClaim[];
      recentActivity: ActivityEvent[];
    }>('GET', `/api/workspaces/${workspaceId}/projects/${projectId}`),

  createProject: (
    workspaceId: string,
    input: {
      name: string;
      description?: string;
      workspacePath?: string | null;
      repositoryUrl?: string | null;
      defaultBranch?: string;
      techTags?: string[];
      status?: string;
    }
  ) => request<{ project: Project }>('POST', `/api/workspaces/${workspaceId}/projects`, input),

  updateProject: (
    workspaceId: string,
    projectId: string,
    input: {
      name?: string;
      description?: string;
      workspacePath?: string | null;
      repositoryUrl?: string | null;
      defaultBranch?: string;
      techTags?: string[];
      status?: string;
    }
  ) =>
    request<{ project: Project }>(
      'PATCH',
      `/api/workspaces/${workspaceId}/projects/${projectId}`,
      input
    ),

  deleteProject: (workspaceId: string, projectId: string) =>
    request<{ deleted: boolean }>('DELETE', `/api/workspaces/${workspaceId}/projects/${projectId}`),

  // Agents & API Keys
  listAgents: (workspaceId: string, filters?: { projectId?: string; status?: string }) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ agents: Agent[] }>('GET', `/api/workspaces/${workspaceId}/agents${qs}`);
  },

  getAgentDetails: (workspaceId: string, agentId: string) =>
    request<{
      agent: Agent;
      tasks: Task[];
      activeClaims: FileClaim[];
      recentActivity: ActivityEvent[];
    }>('GET', `/api/workspaces/${workspaceId}/agents/${agentId}`),

  createAgent: (
    workspaceId: string,
    input: {
      displayName: string;
      agentType: string;
      providerId?: string | null;
      roleDescription?: string;
      projectId?: string | null;
      capabilities?: string[];
    }
  ) =>
    request<{ agent: Agent; apiKey: AgentApiKey; rawApiKey: string }>(
      'POST',
      `/api/workspaces/${workspaceId}/agents`,
      input
    ),

  updateAgent: (
    workspaceId: string,
    agentId: string,
    input: Partial<{
      displayName: string;
      agentType: string;
      providerId: string | null;
      roleDescription: string;
      projectId: string | null;
      capabilities: string[];
      status: string;
    }>
  ) =>
    request<{ agent: Agent }>(
      'PATCH',
      `/api/workspaces/${workspaceId}/agents/${agentId}`,
      input
    ),

  deleteAgent: (workspaceId: string, agentId: string) =>
    request<{ deleted: boolean }>('DELETE', `/api/workspaces/${workspaceId}/agents/${agentId}`),

  listApiKeys: (workspaceId: string) =>
    request<{ apiKeys: AgentApiKey[] }>('GET', `/api/workspaces/${workspaceId}/api-keys`),

  createApiKey: (
    workspaceId: string,
    input: { name: string; agentId?: string | null; expiresInDays?: number | null }
  ) =>
    request<{ apiKey: AgentApiKey; rawApiKey: string }>(
      'POST',
      `/api/workspaces/${workspaceId}/api-keys`,
      input
    ),

  revokeApiKey: (workspaceId: string, keyId: string) =>
    request<{ revoked: boolean }>('DELETE', `/api/workspaces/${workspaceId}/api-keys/${keyId}`),

  // Tasks
  listTasks: (
    workspaceId: string,
    filters?: {
      projectId?: string;
      assignedAgentId?: string;
      status?: string;
      priority?: string;
      search?: string;
    }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.assignedAgentId) params.set('assignedAgentId', filters.assignedAgentId);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.priority) params.set('priority', filters.priority);
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ tasks: Task[] }>('GET', `/api/workspaces/${workspaceId}/tasks${qs}`);
  },

  getTaskDetails: (workspaceId: string, taskId: string) =>
    request<{
      task: Task;
      comments: TaskComment[];
      handoffs: Handoff[];
      latestHandoff: Handoff | null;
      activeFileClaims: FileClaim[];
      history: ActivityEvent[];
    }>('GET', `/api/workspaces/${workspaceId}/tasks/${taskId}`),

  createTask: (
    workspaceId: string,
    input: {
      projectId: string;
      title: string;
      description?: string;
      priority?: TaskPriority;
      status?: TaskStatus;
      assignedAgentId?: string | null;
      allowSharedAssignment?: boolean;
      acceptanceCriteria?: string[];
      relevantFiles?: string[];
      instructions?: string;
      labels?: string[];
      dependencyTaskIds?: string[];
      dueDate?: string | null;
    }
  ) => request<{ task: Task }>('POST', `/api/workspaces/${workspaceId}/tasks`, input),

  updateTask: (
    workspaceId: string,
    taskId: string,
    input: Partial<{
      title: string;
      description: string;
      priority: TaskPriority;
      status: TaskStatus;
      assignedAgentId: string | null;
      allowSharedAssignment: boolean;
      acceptanceCriteria: string[];
      relevantFiles: string[];
      instructions: string;
      labels: string[];
      dependencyTaskIds: string[];
      dueDate: string | null;
      archived: boolean;
    }>
  ) => request<{ task: Task }>('PATCH', `/api/workspaces/${workspaceId}/tasks/${taskId}`, input),

  transitionTaskStatus: (workspaceId: string, taskId: string, status: TaskStatus, note?: string) =>
    request<{ task: Task }>('PATCH', `/api/workspaces/${workspaceId}/tasks/${taskId}/status`, {
      status,
      note,
    }),

  claimTask: (
    workspaceId: string,
    taskId: string,
    input: { agentId: string; role?: 'primary' | 'collaborator' | 'reviewer'; startImmediately?: boolean }
  ) => request<{ task: Task }>('POST', `/api/workspaces/${workspaceId}/tasks/${taskId}/claim`, input),

  deleteTask: (workspaceId: string, taskId: string) =>
    request<{ deleted: boolean }>('DELETE', `/api/workspaces/${workspaceId}/tasks/${taskId}`),

  addTaskComment: (workspaceId: string, taskId: string, content: string) =>
    request<{ comment: TaskComment }>(
      'POST',
      `/api/workspaces/${workspaceId}/tasks/${taskId}/comments`,
      { content }
    ),

  // File Claims
  listFileClaims: (
    workspaceId: string,
    filters?: { projectId?: string; agentId?: string; status?: string }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.agentId) params.set('agentId', filters.agentId);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ claims: FileClaim[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/file-claims${qs}`
    );
  },

  createFileClaim: (
    workspaceId: string,
    input: {
      projectId: string;
      agentId: string;
      path: string;
      taskId?: string | null;
      reason?: string;
      leaseSeconds?: number;
    }
  ) =>
    request<{ granted: boolean; renewed: boolean; claim: FileClaim }>(
      'POST',
      `/api/workspaces/${workspaceId}/file-claims`,
      input
    ),

  renewFileClaim: (workspaceId: string, claimId: string, leaseSeconds?: number) =>
    request<{ renewed: boolean; claim: FileClaim }>(
      'POST',
      `/api/workspaces/${workspaceId}/file-claims/${claimId}/renew`,
      { leaseSeconds }
    ),

  releaseFileClaim: (workspaceId: string, claimId: string) =>
    request<{ released: boolean; claim: FileClaim }>(
      'DELETE',
      `/api/workspaces/${workspaceId}/file-claims/${claimId}`
    ),

  // Messages
  listMessages: (
    workspaceId: string,
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      messageType?: string;
      search?: string;
      unreadOnly?: boolean;
    }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.taskId) params.set('taskId', filters.taskId);
    if (filters?.agentId) params.set('agentId', filters.agentId);
    if (filters?.messageType) params.set('messageType', filters.messageType);
    if (filters?.search) params.set('search', filters.search);
    if (filters?.unreadOnly) params.set('unreadOnly', 'true');
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ messages: Message[] }>('GET', `/api/workspaces/${workspaceId}/messages${qs}`);
  },

  sendMessage: (
    workspaceId: string,
    input: {
      projectId?: string | null;
      taskId?: string | null;
      recipientAgentId?: string | null;
      messageType?: string;
      content: string;
    }
  ) => request<{ message: Message }>('POST', `/api/workspaces/${workspaceId}/messages`, input),

  markMessageRead: (workspaceId: string, messageId: string) =>
    request<{ message: Message }>(
      'PATCH',
      `/api/workspaces/${workspaceId}/messages/${messageId}/read`
    ),

  markAllMessagesRead: (workspaceId: string) =>
    request<{ updatedCount: number }>('POST', `/api/workspaces/${workspaceId}/messages/read-all`),

  // Handoffs
  listHandoffs: (
    workspaceId: string,
    filters?: { projectId?: string; taskId?: string; agentId?: string; status?: string }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.taskId) params.set('taskId', filters.taskId);
    if (filters?.agentId) params.set('agentId', filters.agentId);
    if (filters?.status) params.set('status', filters.status);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ handoffs: Handoff[] }>('GET', `/api/workspaces/${workspaceId}/handoffs${qs}`);
  },

  createHandoff: (
    workspaceId: string,
    taskId: string,
    input: {
      fromAgentId: string;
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
  ) =>
    request<{ handoff: Handoff }>(
      'POST',
      `/api/workspaces/${workspaceId}/tasks/${taskId}/handoffs`,
      input
    ),

  acknowledgeHandoff: (workspaceId: string, handoffId: string, agentId?: string) =>
    request<{ handoff: Handoff }>(
      'POST',
      `/api/workspaces/${workspaceId}/handoffs/${handoffId}/acknowledge`,
      { agentId }
    ),

  // Activity & Notifications
  listActivity: (
    workspaceId: string,
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      eventType?: string;
      fromDate?: string;
      toDate?: string;
    }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.taskId) params.set('taskId', filters.taskId);
    if (filters?.agentId) params.set('agentId', filters.agentId);
    if (filters?.eventType) params.set('eventType', filters.eventType);
    if (filters?.fromDate) params.set('fromDate', filters.fromDate);
    if (filters?.toDate) params.set('toDate', filters.toDate);
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ events: ActivityEvent[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/activity${qs}`
    );
  },

  listNotifications: (workspaceId: string, unreadOnly?: boolean) =>
    request<{ notifications: NotificationItem[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/notifications${unreadOnly ? '?unreadOnly=true' : ''}`
    ),

  markNotificationRead: (workspaceId: string, notificationId: string) =>
    request<{ read: boolean }>(
      'PATCH',
      `/api/workspaces/${workspaceId}/notifications/${notificationId}/read`
    ),

  markAllNotificationsRead: (workspaceId: string) =>
    request<{ readAll: boolean }>(
      'POST',
      `/api/workspaces/${workspaceId}/notifications/read-all`
    ),

  // Providers (Google Antigravity CLI & OpenAI Codex CLI)
  listProviders: (workspaceId: string) =>
    request<{ providers: ProviderRecord[] }>('GET', `/api/workspaces/${workspaceId}/providers`),

  verifyAllProviders: (workspaceId: string) =>
    request<{ providers: ProviderRecord[] }>(
      'POST',
      `/api/workspaces/${workspaceId}/providers/verify-all`
    ),

  verifyProvider: (workspaceId: string, providerId: ProviderId) =>
    request<{ provider: ProviderRecord }>(
      'POST',
      `/api/workspaces/${workspaceId}/providers/${providerId}/verify`
    ),

  testProviderExecution: (
    workspaceId: string,
    providerId: ProviderId,
    input?: { prompt?: string; workingDirectory?: string; timeoutSeconds?: number }
  ) =>
    request<{ execution: AgentExecution }>(
      'POST',
      `/api/workspaces/${workspaceId}/providers/${providerId}/test-execution`,
      input || {}
    ),

  // Local Agent Runner
  getRunnerStatus: (workspaceId: string) =>
    request<{ runner: RunnerStatus }>('GET', `/api/workspaces/${workspaceId}/runner`),

  updateRunnerPolicy: (
    workspaceId: string,
    shutdownPolicy: 'ask' | 'cancel_all' | 'keep_running'
  ) =>
    request<{ runner: RunnerStatus }>('PATCH', `/api/workspaces/${workspaceId}/runner/policy`, {
      shutdownPolicy,
    }),

  shutdownRunnerExecutions: (workspaceId: string) =>
    request<{ cancelledCount: number; runner: RunnerStatus }>(
      'POST',
      `/api/workspaces/${workspaceId}/runner/shutdown`
    ),

  // Real Agent Executions
  listExecutions: (
    workspaceId: string,
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      status?: string;
      limit?: number;
    }
  ) => {
    const params = new URLSearchParams();
    if (filters?.projectId) params.set('projectId', filters.projectId);
    if (filters?.taskId) params.set('taskId', filters.taskId);
    if (filters?.agentId) params.set('agentId', filters.agentId);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return request<{ executions: AgentExecution[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/executions${qs}`
    );
  },

  getExecution: (workspaceId: string, executionId: string) =>
    request<{ execution: AgentExecution; events: ExecutionEvent[] }>(
      'GET',
      `/api/workspaces/${workspaceId}/executions/${executionId}`
    ),

  startExecution: (
    workspaceId: string,
    input: {
      projectId: string;
      taskId?: string | null;
      agentId?: string | null;
      providerId: ProviderId;
      workingDirectory?: string | null;
      customPrompt?: string;
      permissions?: ExecutionPermissions;
    }
  ) =>
    request<{ execution: AgentExecution }>(
      'POST',
      `/api/workspaces/${workspaceId}/executions`,
      input
    ),

  cancelExecution: (workspaceId: string, executionId: string) =>
    request<{ execution: AgentExecution }>(
      'POST',
      `/api/workspaces/${workspaceId}/executions/${executionId}/cancel`
    ),

  // DevRelay MCP Server Management
  getMcpStatus: (workspaceId: string) =>
    request<McpServerStatus>('GET', `/api/workspaces/${workspaceId}/runner/mcp-info`),

  callMcpTool: (
    workspaceId: string,
    input: { toolName: string; arguments: Record<string, unknown>; agentId?: string | null }
  ) =>
    request<{
      toolName: string;
      result: Record<string, unknown>;
      auditLogs: McpAuditLog[];
    }>('POST', `/api/workspaces/${workspaceId}/runner/mcp-call`, input),

  registerMcpWithProvider: (
    workspaceId: string,
    input: { providerId: ProviderId; transport?: 'http' | 'stdio' }
  ) =>
    request<{
      registered: boolean;
      commandExecuted: string;
      output: string;
      configPath: string;
    }>('POST', `/api/workspaces/${workspaceId}/runner/mcp-register`, input),
};
