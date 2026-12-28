export type WorkspaceRole = 'Owner' | 'Admin' | 'Member' | 'Viewer';
export type ProjectStatus = 'active' | 'paused' | 'completed' | 'archived';
export type AgentStatus = 'Online' | 'Idle' | 'Working' | 'Blocked' | 'Offline';
export type ProviderId = 'google-antigravity-cli' | 'openai-codex-cli';
export type RunStatus =
  | 'queued' | 'starting' | 'running' | 'completed' | 'failed' | 'cancelled' | 'timed_out' | 'interrupted';
export type TaskStatus =
  | 'Backlog' | 'Ready' | 'Claimed' | 'In Progress' | 'Blocked' | 'In Review' | 'Completed' | 'Cancelled';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Critical';
export type RunnerPolicy = 'prompt' | 'cancel_running' | 'wait_for_completion';

export interface User {
  id: string;
  email: string;
  name: string;
  notificationPreferences: Record<string, boolean>;
}
export interface Workspace {
  id: string;
  name: string;
  description: string;
  status: 'active' | 'archived';
  heartbeatTimeoutSeconds: number;
  defaultClaimLeaseSeconds: number;
  isDemo: boolean;
  role?: WorkspaceRole;
}
export interface Member {
  id: string;
  userId: string;
  role: WorkspaceRole;
  joinedAt: string;
  userName: string;
  userEmail: string;
}
export interface Project {
  id: string;
  name: string;
  description: string;
  workspacePath: string | null;
  workspacePathExists: boolean;
  repositoryUrl: string | null;
  defaultBranch: string | null;
  techTags: string[];
  status: ProjectStatus;
  taskCount: number;
  completedTaskCount: number;
  activeClaimCount: number;
  agentCount: number;
  activeExecutionCount: number;
  updatedAt: string;
}
export interface Agent {
  id: string;
  projectId: string | null;
  projectName: string | null;
  displayName: string;
  agentType: string;
  providerId: ProviderId | null;
  roleDescription: string;
  capabilities: string[];
  status: AgentStatus;
  currentTaskId: string | null;
  currentTaskTitle: string | null;
  activeExecutionId: string | null;
  activeClaimsCount: number;
  lastHeartbeatAt: string | null;
  isDemo: boolean;
  registeredAt: string;
}
export interface ApiKey {
  id: string;
  agentId: string | null;
  agentDisplayName: string | null;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}
export interface Task {
  id: string;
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
  relevantFiles: string[];
  instructions: string;
  labels: string[];
  dueDate: string | null;
  archived: boolean;
  createdByUserName: string | null;
  createdAt: string;
  updatedAt: string;
  commentCount: number;
  handoffCount: number;
  latestExecutionId: string | null;
  latestExecutionStatus: RunStatus | null;
  dependencies: Array<{ id: string; dependsOnTaskId: string; dependsOnTitle: string; dependsOnStatus: TaskStatus }>;
  isBlockedByDependencies: boolean;
  assignments: Array<{ id: string; agentId: string; agentName: string; role: string; status: string }>;
}
export interface TaskComment {
  id: string;
  authorUserName: string | null;
  authorAgentId: string | null;
  authorAgentName: string | null;
  content: string;
  createdAt: string;
}
export interface FileClaim {
  id: string;
  projectId: string;
  projectName: string | null;
  agentId: string;
  agentName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  filePath: string;
  reason: string;
  status: 'active' | 'released' | 'expired' | 'revoked';
  claimedAt: string;
  expiresAt: string;
  releasedAt: string | null;
}
export interface Message {
  id: string;
  projectId: string | null;
  taskId: string | null;
  taskTitle: string | null;
  senderUserId: string | null;
  senderUserName: string | null;
  senderAgentId: string | null;
  senderAgentName: string | null;
  recipientAgentId: string | null;
  recipientAgentName: string | null;
  recipientUserId: string | null;
  recipientUserName: string | null;
  messageType: 'direct' | 'broadcast' | 'task' | 'system' | 'handoff';
  content: string;
  metadata: Record<string, unknown>;
  isRead: boolean;
  createdAt: string;
}
export interface Handoff {
  id: string;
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
  acknowledgedByAgentName: string | null;
  acknowledgedByUserName: string | null;
  acknowledgedAt: string | null;
  createdAt: string;
}
export interface ActivityEvent {
  id: string;
  projectId: string | null;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  userName: string | null;
  eventType: string;
  title: string;
  description: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}
export interface Notice {
  id: string;
  type: string;
  title: string;
  message: string;
  link: string | null;
  isRead: boolean;
  createdAt: string;
}
export interface Provider {
  id: ProviderId;
  name: string;
  installed: boolean;
  executablePath: string | null;
  version: string | null;
  authenticated: boolean;
  authStatusMessage: string;
  supportsHeadless: boolean;
  availableModels: string[];
  mcpServers: Array<{ name: string }>;
  errorMessage?: string | null;
  remediationSteps?: string[];
  lastVerifiedAt: string | null;
}
export interface Runner {
  host: string;
  pid: number;
  activeExecutionsCount: number;
  maxConcurrentExecutions: number;
  shutdownPolicy: RunnerPolicy;
  startedAt: string;
}
export interface RunPermissions {
  mode: string;
  sandbox: boolean;
  allowFileEdits: boolean;
  autoClaimFiles: boolean;
  timeoutSeconds: number;
  model?: string;
}
export interface Run {
  id: string;
  projectId: string;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  providerId: ProviderId;
  status: RunStatus;
  command: string;
  args: string[];
  workingDirectory: string;
  promptContext: string;
  permissions: RunPermissions;
  pid: number | null;
  exitCode: number | null;
  errorMessage: string | null;
  resultSummary: string;
  filesModified: string[];
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}
export interface RunEvent {
  id: string;
  executionId: string;
  seq: number;
  stream: 'stdout' | 'stderr' | 'system' | 'structured' | 'coordination';
  eventType: string;
  line: string;
  createdAt: string;
}
export interface McpTool {
  name: string;
  description: string;
  inputSchema: { properties: Record<string, { type?: string; description?: string; enum?: string[] }>; required?: string[] };
}
export interface McpCall {
  id: string;
  agentId: string | null;
  agentName: string | null;
  toolName: string;
  resultSummary: string;
  status: 'success' | 'error';
  createdAt: string;
}
export interface McpInfo {
  httpEndpoint: string;
  stdioCommand: string | null;
  tools: McpTool[];
  auditLogs: McpCall[];
}
export interface Runtime {
  appVersion: string;
  isDesktopApp: boolean;
  platform: string;
  nodeVersion: string;
  databasePath: string;
  preferences: { theme?: string; defaultExecutionTimeoutSeconds?: number };
}
export interface Issue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  type: 'task_blocked' | 'offline_agent_task' | 'pending_handoff' | 'file_conflict' | 'run_needs_review' | 'run_failed';
  title: string;
  description: string;
  taskId: string | null;
  agentId: string | null;
  handoffId?: string;
}
export interface Dashboard {
  metrics: {
    totalProjects: number;
    activeAgentsCount: number;
    totalAgentsCount: number;
    activeExecutionsCount: number;
    tasksInProgressCount: number;
    blockedTasksCount: number;
    activeFileClaimsCount: number;
    completedTasksCount: number;
    totalTasksCount: number;
    pendingHandoffsCount: number;
    statusBreakdown: Record<TaskStatus, number>;
  };
  activeExecutions: Run[];
  recentExecutions: Run[];
  providers: Provider[];
  tasksInProgress: Task[];
  activeClaims: FileClaim[];
  recentActivity: ActivityEvent[];
  coordinationIssues: Issue[];
}

export const TASK_STATUSES: TaskStatus[] = [
  'Backlog', 'Ready', 'Claimed', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled',
];
export const TASK_PRIORITIES: TaskPriority[] = ['Critical', 'High', 'Medium', 'Low'];
/** The same rules the server applies, so the menus only offer moves that work. */
export const TASK_MOVES: Record<TaskStatus, TaskStatus[]> = {
  Backlog: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  Ready: ['Backlog', 'Claimed', 'In Progress', 'Blocked', 'Cancelled'],
  Claimed: ['Ready', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  'In Progress': ['Ready', 'Claimed', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  Blocked: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  'In Review': ['In Progress', 'Blocked', 'Completed', 'Cancelled'],
  Completed: ['In Progress', 'In Review'],
  Cancelled: ['Backlog', 'Ready'],
};
export const PROVIDER_NAMES: Record<ProviderId, string> = {
  'google-antigravity-cli': 'Antigravity',
  'openai-codex-cli': 'Codex',
};
export const isActiveRun = (status: RunStatus): boolean => ['queued', 'starting', 'running'].includes(status);
