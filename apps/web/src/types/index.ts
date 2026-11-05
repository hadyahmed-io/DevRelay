export type WorkspaceRole = 'Owner' | 'Admin' | 'Member' | 'Viewer';
export type ProjectStatus = 'active' | 'archived' | 'paused' | 'completed';
export type AgentStatus = 'Online' | 'Idle' | 'Working' | 'Blocked' | 'Offline';
export type ProviderId = 'google-antigravity-cli' | 'openai-codex-cli';
export type ExecutionStatus =
  | 'queued'
  | 'starting'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'timed_out';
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

export const TASK_STATUSES: TaskStatus[] = [
  'Backlog',
  'Ready',
  'Claimed',
  'In Progress',
  'Blocked',
  'In Review',
  'Completed',
  'Cancelled',
];

export const TASK_PRIORITIES: TaskPriority[] = ['Low', 'Medium', 'High', 'Critical'];

export const VALID_TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  Backlog: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  Ready: ['Backlog', 'Claimed', 'In Progress', 'Blocked', 'Cancelled'],
  Claimed: ['Ready', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  'In Progress': ['Ready', 'Claimed', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  Blocked: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  'In Review': ['In Progress', 'Blocked', 'Completed', 'Cancelled'],
  Completed: ['In Progress', 'In Review'],
  Cancelled: ['Backlog', 'Ready'],
};

export interface User {
  id: string;
  email: string;
  name: string;
  avatarColor: string;
  notificationPreferences: {
    fileConflicts?: boolean;
    handoffs?: boolean;
    agentOffline?: boolean;
    taskBlocked?: boolean;
    mentions?: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface Workspace {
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

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
  userName: string;
  userEmail: string;
  userAvatarColor: string;
}

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  workspacePath: string | null;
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
}

export interface Agent {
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
  activeClaimsCount: number;
  lastHeartbeatAt: string | null;
  connectionInfo: Record<string, unknown>;
  isDemo: boolean;
  registeredAt: string;
  updatedAt: string;
}

export interface AgentApiKey {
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

export interface TaskDependency {
  id: string;
  dependsOnTaskId: string;
  dependsOnTitle: string;
  dependsOnStatus: TaskStatus;
}

export interface TaskAssignment {
  id: string;
  agentId: string;
  agentName: string;
  role: string;
  status: string;
  assignedAt: string;
}

export interface Task {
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
  dependencies: TaskDependency[];
  isBlockedByDependencies: boolean;
  assignments: TaskAssignment[];
}

export interface TaskComment {
  id: string;
  workspaceId: string;
  taskId: string;
  authorUserId: string | null;
  authorUserName: string | null;
  authorAgentId: string | null;
  authorAgentName: string | null;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface FileClaim {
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

export interface Message {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  threadId: string | null;
  senderUserId: string | null;
  senderUserName: string | null;
  senderAgentId: string | null;
  senderAgentName: string | null;
  recipientAgentId: string | null;
  recipientAgentName: string | null;
  recipientUserId: string | null;
  recipientUserName: string | null;
  messageType: MessageType;
  content: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  isDemo: boolean;
  createdAt: string;
}

export interface Handoff {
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
  acknowledgedByAgentName: string | null;
  acknowledgedByUserId: string | null;
  acknowledgedByUserName: string | null;
  acknowledgedAt: string | null;
  isDemo: boolean;
  createdAt: string;
}

export interface ActivityEvent {
  id: string;
  workspaceId: string;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  userId: string | null;
  userName: string | null;
  eventType: string;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
  isDemo: boolean;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  workspaceId: string;
  recipientUserId: string | null;
  recipientAgentId: string | null;
  type: string;
  title: string;
  message: string;
  link: string | null;
  metadata: Record<string, unknown>;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface CoordinationIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type: string;
  title: string;
  description: string;
  taskId?: string | null;
  agentId?: string | null;
}

export interface ProviderCapabilities {
  headlessExecution: boolean;
  structuredJsonOutput: boolean;
  mcpSupport: boolean;
  sandboxControl: boolean;
  cancellation: boolean;
  availableModels?: string[];
  mcpConfigured?: boolean;
  configWarning?: string | null;
}

export interface ProviderRecord {
  id: ProviderId;
  displayName: string;
  providerType: string;
  binaryName: string;
  binaryPath: string | null;
  version: string | null;
  installed: boolean;
  authStatus: 'authenticated' | 'unauthenticated' | 'error' | 'unknown';
  authDetails: string;
  capabilities: ProviderCapabilities;
  verificationCommand: string | null;
  verificationOutput: string | null;
  errorMessage: string | null;
  remediationSteps: string[];
  lastCheckedAt: string | null;
  updatedAt: string;
}

export interface RunnerStatus {
  id: string;
  name: string;
  status: 'online' | 'offline' | 'degraded';
  pid: number;
  hostname: string;
  platform: string;
  arch: string;
  version: string;
  activeExecutionsCount: number;
  maxConcurrentExecutions: number;
  shutdownPolicy: 'ask' | 'cancel_all' | 'keep_running';
  lastHeartbeatAt: string;
}

export interface ExecutionPermissions {
  mode?: 'auto' | 'accept-edits' | 'plan' | 'read-only';
  sandbox?: boolean;
  allowFileEdits?: boolean;
  autoClaimFiles?: boolean;
  model?: string | null;
  timeoutSeconds?: number;
}

export interface AgentExecution {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  providerId: ProviderId;
  runnerId: string;
  status: ExecutionStatus;
  command: string;
  args: string[];
  workingDirectory: string;
  promptSnapshot: string;
  contextSnapshot: Record<string, unknown>;
  permissions: ExecutionPermissions;
  pid: number | null;
  exitCode: number | null;
  errorMessage: string | null;
  outputSummary: string;
  filesModified: string[];
  startedByUserId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionEvent {
  id: string;
  executionId: string;
  workspaceId: string;
  seq: number;
  stream: 'stdout' | 'stderr' | 'system' | 'structured';
  eventType: string;
  content: string;
  structured: Record<string, unknown> | null;
  createdAt: string;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface McpAuditLog {
  id: string;
  workspaceId: string;
  agentId: string | null;
  toolName: string;
  requestPayload: Record<string, unknown>;
  responseStatus: 'success' | 'error';
  responseSummary: string;
  createdAt: string;
}

export interface McpServerStatus {
  status: 'online' | 'offline';
  protocolVersion: string;
  httpEndpoint: string;
  stdioCommand: string;
  tools: McpToolDefinition[];
  auditLogs: McpAuditLog[];
  providers: ProviderRecord[];
}

export interface DesktopRuntimeInfo {
  appVersion: string;
  platform: string;
  arch: string;
  hostname: string;
  nodeVersion: string;
  cwd: string;
  databasePath: string;
  runner: RunnerStatus;
  preferences: {
    theme?: 'dark' | 'light';
    shutdownPolicy?: 'ask' | 'cancel_all' | 'keep_running';
    shutdown_policy?: 'cancel_running' | 'keep_running_warn';
    defaultExecutionTimeoutSeconds?: number;
    defaultWorkingDirectory?: string | null;
    desktopNotificationsEnabled?: boolean;
  };
}

export interface DashboardSummary {
  workspace: Workspace;
  metrics: {
    totalProjects: number;
    activeAgentsCount: number;
    totalAgentsCount: number;
    activeExecutionsCount?: number;
    tasksInProgressCount: number;
    blockedTasksCount: number;
    activeFileClaimsCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    pendingHandoffsCount: number;
    statusBreakdown: Record<string, number>;
  };
  projects?: Project[];
  activeExecutions?: AgentExecution[];
  recentExecutions?: AgentExecution[];
  providers?: ProviderRecord[];
  runner?: RunnerStatus;
  activeAgents: Agent[];
  tasksInProgress: Task[];
  blockedTasks: Task[];
  activeClaims: FileClaim[];
  recentlyCompletedTasks: Task[];
  recentActivity: ActivityEvent[];
  recentHandoffs: Handoff[];
  coordinationIssues: CoordinationIssue[];
}
