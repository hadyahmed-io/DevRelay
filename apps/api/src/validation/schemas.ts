import { z } from 'zod';
import './messages';

export const TaskStatusEnum = z.enum([
  'Backlog',
  'Ready',
  'Claimed',
  'In Progress',
  'Blocked',
  'In Review',
  'Completed',
  'Cancelled',
]);
export type TaskStatus = z.infer<typeof TaskStatusEnum>;

export const TaskPriorityEnum = z.enum(['Low', 'Medium', 'High', 'Critical']);
export type TaskPriority = z.infer<typeof TaskPriorityEnum>;

export const AgentStatusEnum = z.enum(['Online', 'Idle', 'Working', 'Blocked', 'Offline']);
export type AgentStatus = z.infer<typeof AgentStatusEnum>;

export const WorkspaceRoleEnum = z.enum(['Owner', 'Admin', 'Member', 'Viewer']);
export type WorkspaceRole = z.infer<typeof WorkspaceRoleEnum>;

export const ProjectStatusEnum = z.enum(['active', 'archived', 'paused', 'completed']);
export type ProjectStatus = z.infer<typeof ProjectStatusEnum>;

export const MessageTypeEnum = z.enum(['direct', 'broadcast', 'task', 'system', 'handoff']);
export type MessageType = z.infer<typeof MessageTypeEnum>;

export const VALID_TASK_STATUS_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  Backlog: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  Ready: ['Backlog', 'Claimed', 'In Progress', 'Blocked', 'Cancelled'],
  Claimed: ['Ready', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  'In Progress': ['Ready', 'Claimed', 'Blocked', 'In Review', 'Completed', 'Cancelled'],
  Blocked: ['Ready', 'Claimed', 'In Progress', 'Cancelled'],
  'In Review': ['In Progress', 'Blocked', 'Completed', 'Cancelled'],
  Completed: ['In Progress', 'In Review'],
  Cancelled: ['Backlog', 'Ready'],
};

export function isValidTaskStatusTransition(from: TaskStatus, to: TaskStatus): boolean {
  if (from === to) return true;
  const allowed = VALID_TASK_STATUS_TRANSITIONS[from];
  return allowed ? allowed.includes(to) : false;
}

// Auth Schemas
export const RegisterUserSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(255),
  name: z.string().trim().min(2, 'Name must be at least 2 characters.').max(120),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export const LoginUserSchema = z.object({
  email: z.string().trim().email('Please provide a valid email address.').max(255),
  password: z.string().min(1, 'Password is required.').max(128),
});

export const ChangePasswordSchema = z.object({
  currentPassword: z.string().max(128).optional(),
  newPassword: z
    .string()
    .min(8, 'Password must be at least 8 characters.')
    .max(128, 'Password cannot exceed 128 characters.'),
});

export const UpdateUserProfileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  avatarColor: z.string().trim().max(32).optional(),
  notificationPreferences: z
    .object({
      fileConflicts: z.boolean().optional(),
      handoffs: z.boolean().optional(),
      agentOffline: z.boolean().optional(),
      taskBlocked: z.boolean().optional(),
      mentions: z.boolean().optional(),
    })
    .optional(),
});

// Workspace Schemas
export const CreateWorkspaceSchema = z.object({
  name: z.string().trim().min(2, 'Workspace name must be at least 2 characters.').max(100),
  description: z.string().trim().max(500).optional().default(''),
  heartbeatTimeoutSeconds: z.number().int().min(5).max(86400).optional().default(60),
  defaultClaimLeaseSeconds: z.number().int().min(10).max(86400).optional().default(1800),
});

export const UpdateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  status: z.enum(['active', 'archived']).optional(),
  heartbeatTimeoutSeconds: z.number().int().min(5).max(86400).optional(),
  defaultClaimLeaseSeconds: z.number().int().min(10).max(86400).optional(),
});

export const AddWorkspaceMemberSchema = z.object({
  email: z.string().trim().email().max(255),
  role: WorkspaceRoleEnum.default('Member'),
});

export const UpdateWorkspaceMemberSchema = z.object({
  role: WorkspaceRoleEnum,
});

// Project Schemas
/** Shown as a link, so only real web or SSH repository addresses are accepted. */
const RepositoryUrlSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === '' || /^(https?:\/\/|ssh:\/\/|git@)\S+$/i.test(value), 'Enter a repository address that starts with https://, ssh:// or git@.')
  .transform((value) => value || null)
  .optional()
  .nullable();

export const CreateProjectSchema = z.object({
  name: z.string().trim().min(2, 'Project name must be at least 2 characters.').max(120),
  description: z.string().trim().max(2000).optional().default(''),
  workspacePath: z.string().trim().max(1024).optional().nullable(),
  repositoryUrl: RepositoryUrlSchema,
  defaultBranch: z.string().trim().max(100).optional().default('main'),
  techTags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
  status: ProjectStatusEnum.optional().default('active'),
});

export const UpdateProjectSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  description: z.string().trim().max(2000).optional(),
  workspacePath: z.string().trim().max(1024).optional().nullable(),
  repositoryUrl: RepositoryUrlSchema,
  defaultBranch: z.string().trim().max(100).optional(),
  techTags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  status: ProjectStatusEnum.optional(),
});

// Agent & API Key Schemas
export const CreateAgentSchema = z.object({
  displayName: z.string().trim().min(2, 'Agent display name is required.').max(100),
  agentType: z.string().trim().min(2).max(60).default('custom'),
  providerId: z.string().trim().max(80).optional().nullable(),
  roleDescription: z.string().trim().max(500).optional().default(''),
  projectId: z.string().trim().optional().nullable(),
  capabilities: z.array(z.string().trim().min(1).max(50)).max(30).optional().default([]),
  connectionInfo: z.record(z.string(), z.unknown()).optional().default({}),
});

export const UpdateAgentSchema = z.object({
  displayName: z.string().trim().min(2).max(100).optional(),
  agentType: z.string().trim().min(2).max(60).optional(),
  providerId: z.string().trim().max(80).optional().nullable(),
  roleDescription: z.string().trim().max(500).optional(),
  projectId: z.string().trim().optional().nullable(),
  capabilities: z.array(z.string().trim().min(1).max(50)).max(30).optional(),
  status: AgentStatusEnum.optional(),
  currentTaskId: z.string().trim().optional().nullable(),
});

export const CreateAgentApiKeySchema = z.object({
  name: z.string().trim().min(2).max(100),
  agentId: z.string().trim().optional().nullable(),
  expiresInDays: z.number().int().min(1).max(3650).optional().nullable(),
});

// External Agent API Schemas
export const AgentSelfRegisterSchema = z.object({
  displayName: z.string().trim().min(2).max(100),
  agentType: z.string().trim().min(2).max(60).default('custom'),
  projectId: z.string().trim().optional().nullable(),
  capabilities: z.array(z.string().trim().min(1).max(50)).max(30).optional().default([]),
  status: z.enum(['Online', 'Idle', 'Working', 'Blocked']).optional().default('Online'),
  connectionInfo: z.record(z.string(), z.unknown()).optional().default({}),
});

export const AgentHeartbeatSchema = z.object({
  status: z.enum(['Online', 'Idle', 'Working', 'Blocked']).optional(),
  currentTaskId: z.string().trim().optional().nullable(),
  connectionInfo: z.record(z.string(), z.unknown()).optional(),
});

// Task Schemas
const DueDateSchema = z
  .string()
  .trim()
  .refine((value) => !Number.isNaN(Date.parse(value)), 'Due date is not a valid date.')
  .optional()
  .nullable();

export const CreateTaskSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
  title: z.string().trim().min(2, 'Task title must be at least 2 characters.').max(200),
  description: z.string().trim().max(5000).optional().default(''),
  priority: TaskPriorityEnum.optional().default('Medium'),
  status: TaskStatusEnum.optional(),
  assignedAgentId: z.string().trim().optional().nullable(),
  allowSharedAssignment: z.boolean().optional().default(false),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).max(30).optional().default([]),
  relevantFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional().default([]),
  instructions: z.string().trim().max(5000).optional().default(''),
  labels: z.array(z.string().trim().min(1).max(50)).max(20).optional().default([]),
  dependencyTaskIds: z.array(z.string().trim().min(1)).max(25).optional().default([]),
  dueDate: DueDateSchema,
});

export const UpdateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  priority: TaskPriorityEnum.optional(),
  status: TaskStatusEnum.optional(),
  assignedAgentId: z.string().trim().optional().nullable(),
  allowSharedAssignment: z.boolean().optional(),
  acceptanceCriteria: z.array(z.string().trim().min(1).max(500)).max(30).optional(),
  relevantFiles: z.array(z.string().trim().min(1).max(512)).max(50).optional(),
  instructions: z.string().trim().max(5000).optional(),
  labels: z.array(z.string().trim().min(1).max(50)).max(20).optional(),
  dependencyTaskIds: z.array(z.string().trim().min(1)).max(25).optional(),
  dueDate: DueDateSchema,
  archived: z.boolean().optional(),
});

export const TaskStatusTransitionSchema = z.object({
  status: TaskStatusEnum,
  note: z.string().trim().max(1000).optional(),
});

export const TaskClaimSchema = z.object({
  agentId: z.string().trim().optional(),
  role: z.enum(['primary', 'collaborator', 'reviewer']).optional().default('primary'),
  startImmediately: z.boolean().optional().default(false),
});

export const CreateTaskCommentSchema = z.object({
  content: z.string().trim().min(1, 'Comment cannot be empty.').max(4000),
});

// File Claim Schemas
export const CreateFileClaimSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
  path: z.string().min(1, 'File path is required.').max(512),
  taskId: z.string().trim().optional().nullable(),
  reason: z.string().trim().max(500).optional().default(''),
  leaseSeconds: z.number().int().min(5).max(86400).optional(),
  agentId: z.string().trim().optional(),
});

export const RenewFileClaimSchema = z.object({
  leaseSeconds: z.number().int().min(5).max(86400).optional(),
});

// Message Schemas
export const CreateMessageSchema = z.object({
  projectId: z.string().trim().optional().nullable(),
  taskId: z.string().trim().optional().nullable(),
  threadId: z.string().trim().optional().nullable(),
  recipientAgentId: z.string().trim().optional().nullable(),
  recipientUserId: z.string().trim().optional().nullable(),
  messageType: MessageTypeEnum.default('direct'),
  content: z.string().trim().min(1, 'Message content cannot be empty.').max(8000),
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});

// Handoff Schemas
export const CreateHandoffSchema = z.object({
  toAgentId: z.string().trim().optional().nullable(),
  summary: z.string().trim().min(2, 'Handoff summary is required.').max(1000),
  workCompleted: z.string().trim().min(2, 'Completed work description is required.').max(8000),
  filesModified: z.array(z.string().trim().min(1).max(512)).max(100).optional().default([]),
  implementationDecisions: z.string().trim().max(5000).optional().default(''),
  technicalAssumptions: z.string().trim().max(5000).optional().default(''),
  testsExecuted: z.string().trim().max(4000).optional().default(''),
  testResults: z.string().trim().max(4000).optional().default(''),
  remainingWork: z.string().trim().max(5000).optional().default(''),
  knownIssues: z.string().trim().max(4000).optional().default(''),
  blockers: z.string().trim().max(4000).optional().default(''),
  recommendedNextSteps: z.string().trim().max(5000).optional().default(''),
  transferTaskOwnership: z.boolean().optional().default(true),
  nextTaskStatus: TaskStatusEnum.optional(),
});

// Provider & Execution Schemas
export const ProviderIdEnum = z.enum(['google-antigravity-cli', 'openai-codex-cli']);
export type ProviderId = z.infer<typeof ProviderIdEnum>;

export const ExecutionStatusEnum = z.enum([
  'queued',
  'starting',
  'running',
  'completed',
  'failed',
  'cancelled',
  'timed_out',
  'interrupted',
]);
export type ExecutionStatus = z.infer<typeof ExecutionStatusEnum>;

export const ExecutionPermissionsSchema = z.object({
  mode: z.enum(['accept-edits', 'auto', 'plan', 'workspace-write', 'read-only']).optional().default('accept-edits'),
  sandbox: z.boolean().optional().default(true),
  allowFileEdits: z.boolean().optional().default(true),
  autoClaimFiles: z.boolean().optional().default(true),
  timeoutSeconds: z.number().int().min(10).max(3600).optional().default(300),
  model: z.string().trim().max(100).optional(),
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']).optional(),
});
export type ExecutionPermissions = z.infer<typeof ExecutionPermissionsSchema>;

export const StartExecutionSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
  taskId: z.string().trim().optional().nullable(),
  agentId: z.string().trim().optional().nullable(),
  providerId: ProviderIdEnum,
  workingDirectory: z.string().trim().max(1024).optional().nullable(),
  customPrompt: z.string().trim().max(20000).optional().default(''),
  // prefault, not default: the empty object still goes through the schema, so the sandbox stays on.
  permissions: ExecutionPermissionsSchema.prefault({}),
});

export const RegisterMcpProviderSchema = z.object({
  providerId: ProviderIdEnum,
  agentId: z.string().trim().min(1, 'Choose the agent this CLI will act as.'),
});

export const RunnerPolicyEnum = z.enum(['prompt', 'cancel_running', 'wait_for_completion']);
export type RunnerPolicy = z.infer<typeof RunnerPolicyEnum>;

export const UpdateRunnerPolicySchema = z.object({ shutdownPolicy: RunnerPolicyEnum });

export const DesktopShutdownSchema = z.object({
  mode: z.enum(['auto', 'cancel', 'wait']).optional().default('auto'),
});

export const UpdateDesktopPreferencesSchema = z
  .object({
    theme: z.enum(['light', 'dark', 'system']).optional(),
    defaultExecutionTimeoutSeconds: z.number().int().min(10).max(3600).optional(),
  })
  .strict();

