import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppDatabase } from '../db/database';
import {
  ProviderRegistryService,
  redactSensitiveText,
} from '../providers/provider-registry';
import { ExecutionPermissions, ExecutionStatus, ProviderId } from '../validation/schemas';
import { TaskRepository } from '../repositories/task-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository } from '../repositories/agent-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import { CoordinationRepository, mapHandoffRow, mapMessageRow } from '../repositories/coordination-repository';
import { FileClaimService } from '../services/file-claim-service';
import { TaskService } from '../services/task-service';
import { ActivityService } from '../services/activity-service';
import { eventBroker } from '../events/event-broker';
import { newId } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { validateWorkspaceDirectory } from '../utils/paths';

const MAX_CONCURRENT_EXECUTIONS = 4;

function buildSanitizedChildEnv(): NodeJS.ProcessEnv {
  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  delete childEnv.SESSION_SECRET;
  return childEnv;
}

export interface ExecutionRow {
  id: string;
  workspace_id: string;
  project_id: string;
  task_id: string | null;
  agent_id: string | null;
  provider_id: ProviderId;
  runner_id: string | null;
  status: ExecutionStatus;
  command: string;
  args_json: string;
  working_directory: string;
  permissions_json: string;
  pid: number | null;
  exit_code: number | null;
  error_message: string | null;
  prompt_context: string;
  result_summary: string;
  files_modified_json: string;
  stdout_log: string;
  stderr_log: string;
  started_at: string;
  completed_at: string | null;
  duration_ms: number | null;
  timeout_seconds: number;
  created_by_user_id: string | null;
  created_at: string;
  updated_at: string;
  project_name?: string | null;
  task_title?: string | null;
  agent_name?: string | null;
}

export interface ExecutionEventRow {
  id: string;
  execution_id: string;
  workspace_id: string;
  seq: number;
  stream: 'stdout' | 'stderr' | 'system' | 'structured' | 'coordination';
  event_type: string;
  line: string;
  structured_json: string | null;
  created_at: string;
}

export interface ExecutionDTO {
  id: string;
  workspaceId: string;
  projectId: string;
  projectName: string | null;
  taskId: string | null;
  taskTitle: string | null;
  agentId: string | null;
  agentName: string | null;
  providerId: ProviderId;
  runnerId: string | null;
  status: ExecutionStatus;
  command: string;
  args: string[];
  workingDirectory: string;
  permissions: ExecutionPermissions;
  pid: number | null;
  exitCode: number | null;
  errorMessage: string | null;
  promptContext: string;
  promptSnapshot: string;
  resultSummary: string;
  outputSummary: string;
  filesModified: string[];
  stdoutLog: string;
  stderrLog: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  timeoutSeconds: number;
  createdByUserId: string | null;
  startedByUserId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExecutionEventDTO {
  id: string;
  executionId: string;
  workspaceId: string;
  seq: number;
  stream: 'stdout' | 'stderr' | 'system' | 'structured' | 'coordination';
  source: 'process' | 'system';
  eventType: string;
  line: string;
  content: string;
  structured: Record<string, unknown> | null;
  createdAt: string;
}

export interface RunnerStatusDTO {
  id: string;
  name: string;
  host: string;
  hostname: string;
  platform: string;
  arch: string;
  version: string;
  status: 'online' | 'busy' | 'offline' | 'shutting_down';
  pid: number;
  activeExecutionsCount: number;
  maxConcurrentExecutions: number;
  activeExecutionIds: string[];
  shutdownPolicy: string;
  capabilities: string[];
  lastHeartbeatAt: string;
  startedAt: string;
}

function mapExecutionRow(row: ExecutionRow): ExecutionDTO {
  let args: string[] = [];
  let permissions: ExecutionPermissions = {
    mode: 'accept-edits',
    sandbox: false,
    allowFileEdits: true,
    autoClaimFiles: true,
    timeoutSeconds: 300,
  };
  let filesModified: string[] = [];

  try {
    args = JSON.parse(row.args_json);
  } catch {
    args = [];
  }
  try {
    permissions = { ...permissions, ...JSON.parse(row.permissions_json) };
  } catch {
    // keep defaults
  }
  try {
    filesModified = JSON.parse(row.files_modified_json);
  } catch {
    filesModified = [];
  }

  return {
    id: row.id,
    workspaceId: row.workspace_id,
    projectId: row.project_id,
    projectName: row.project_name ?? null,
    taskId: row.task_id,
    taskTitle: row.task_title ?? null,
    agentId: row.agent_id,
    agentName: row.agent_name ?? null,
    providerId: row.provider_id,
    runnerId: row.runner_id,
    status: row.status,
    command: row.command,
    args,
    workingDirectory: row.working_directory,
    permissions,
    pid: row.pid,
    exitCode: row.exit_code,
    errorMessage: row.error_message,
    promptContext: row.prompt_context,
    promptSnapshot: row.prompt_context,
    resultSummary: row.result_summary,
    outputSummary: row.result_summary,
    filesModified,
    stdoutLog: row.stdout_log,
    stderrLog: row.stderr_log,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    durationMs: row.duration_ms,
    timeoutSeconds: row.timeout_seconds,
    createdByUserId: row.created_by_user_id,
    startedByUserId: row.created_by_user_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapExecutionEventRow(row: ExecutionEventRow): ExecutionEventDTO {
  let structured: Record<string, unknown> | null = null;
  if (row.structured_json) {
    try {
      structured = JSON.parse(row.structured_json);
    } catch {
      structured = null;
    }
  }
  const source: 'process' | 'system' =
    row.stream === 'stdout' || row.stream === 'stderr' || row.stream === 'structured'
      ? 'process'
      : 'system';
  return {
    id: row.id,
    executionId: row.execution_id,
    workspaceId: row.workspace_id,
    seq: row.seq,
    stream: row.stream,
    source,
    eventType: row.event_type,
    line: row.line,
    content: row.line,
    structured,
    createdAt: row.created_at,
  };
}

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'target',
  '.next',
  '.turbo',
  '.cache',
  'coverage',
]);

function snapshotDirectoryFiles(rootDir: string, maxFiles = 2500): Map<string, { mtimeMs: number; size: number }> {
  const map = new Map<string, { mtimeMs: number; size: number }>();

  function walk(currentDir: string, depth: number) {
    if (depth > 6 || map.size >= maxFiles) return;
    let entries: fs.Dirent[] = [];
    try {
      entries = fs.readdirSync(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (map.size >= maxFiles) break;
      if (IGNORED_DIRS.has(entry.name)) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath, depth + 1);
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(fullPath);
          const relPath = path.relative(rootDir, fullPath).replace(/\\/g, '/');
          map.set(relPath, { mtimeMs: Math.round(stat.mtimeMs), size: stat.size });
        } catch {
          // ignore transient files
        }
      }
    }
  }

  walk(rootDir, 0);
  return map;
}

function diffSnapshots(
  before: Map<string, { mtimeMs: number; size: number }>,
  after: Map<string, { mtimeMs: number; size: number }>
): string[] {
  const modified: string[] = [];
  for (const [relPath, statAfter] of after.entries()) {
    const statBefore = before.get(relPath);
    if (!statBefore) {
      modified.push(`${relPath} (created)`);
    } else if (statBefore.mtimeMs !== statAfter.mtimeMs || statBefore.size !== statAfter.size) {
      modified.push(relPath);
    }
  }
  for (const relPath of before.keys()) {
    if (!after.has(relPath)) {
      modified.push(`${relPath} (deleted)`);
    }
  }
  return modified.sort();
}

interface ActiveProcessEntry {
  executionId: string;
  workspaceId: string;
  agentId: string | null;
  taskId: string | null;
  child: ChildProcess;
  timeoutHandle: NodeJS.Timeout;
  cancelled: boolean;
  timedOut: boolean;
}

const activeProcesses = new Map<string, ActiveProcessEntry>();
const RUNNER_ID = 'runner_local_windows';
const RUNNER_STARTED_AT = new Date().toISOString();

export class LocalAgentRunner {
  private readonly providerRegistry: ProviderRegistryService;
  private readonly taskRepo: TaskRepository;
  private readonly projectRepo: ProjectRepository;
  private readonly agentRepo: AgentRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly fileClaimService: FileClaimService;
  private readonly taskService: TaskService;
  private readonly activityService: ActivityService;

  constructor(private readonly db: AppDatabase) {
    this.providerRegistry = new ProviderRegistryService(db);
    this.taskRepo = new TaskRepository(db);
    this.projectRepo = new ProjectRepository(db);
    this.agentRepo = new AgentRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.fileClaimService = new FileClaimService(db);
    this.taskService = new TaskService(db);
    this.activityService = new ActivityService(db);
    this.ensureRunnerRegistered();
  }

  public ensureRunnerRegistered(): void {
    const nowIso = new Date().toISOString();
    const activeCount = activeProcesses.size;
    const status = activeCount > 0 ? 'busy' : 'online';

    this.db.run(
      `INSERT INTO runners (
        id, workspace_id, name, host, platform, arch, version,
        status, pid, active_executions_count, shutdown_policy,
        capabilities_json, last_heartbeat_at, started_at, updated_at
      ) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, 'prompt', ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        host = excluded.host,
        platform = excluded.platform,
        arch = excluded.arch,
        version = excluded.version,
        status = excluded.status,
        pid = excluded.pid,
        active_executions_count = excluded.active_executions_count,
        last_heartbeat_at = excluded.last_heartbeat_at,
        updated_at = excluded.updated_at`,
      RUNNER_ID,
      'DevRelay Local Windows Runner',
      os.hostname(),
      process.platform,
      process.arch,
      '2.0.0',
      status,
      process.pid,
      activeCount,
      JSON.stringify(['google-antigravity-cli', 'openai-codex-cli', 'process-isolation', 'workspace-diff', 'mcp-bridge']),
      nowIso,
      RUNNER_STARTED_AT,
      nowIso
    );
  }

  /**
   * Called on server startup to recover any executions that were left in
   * queued/starting/running state if the previous server process terminated unexpectedly.
   */
  public recoverOrphanedExecutions(): number {
    const nowIso = new Date().toISOString();
    const stale = this.db.all<ExecutionRow>(
      `SELECT * FROM executions WHERE status IN ('queued', 'starting', 'running')`
    );
    let recovered = 0;
    for (const exec of stale) {
      if (!activeProcesses.has(exec.id)) {
        this.db.run(
          `UPDATE executions
           SET status = 'interrupted',
               error_message = 'Execution was interrupted when the runner process restarted.',
               completed_at = ?,
               updated_at = ?
           WHERE id = ?`,
          nowIso,
          nowIso,
          exec.id
        );
        if (exec.agent_id) {
          this.db.run(
            `UPDATE agents SET status = 'Offline', updated_at = ? WHERE id = ?`,
            nowIso,
            exec.agent_id
          );
        }
        recovered++;
      }
    }
    return recovered;
  }

  public getRunnerStatus(): RunnerStatusDTO {
    this.ensureRunnerRegistered();
    const row = this.db.get<{
      id: string;
      name: string;
      host: string;
      platform: string;
      arch: string;
      version: string;
      status: 'online' | 'busy' | 'offline' | 'shutting_down';
      pid: number;
      active_executions_count: number;
      shutdown_policy: 'prompt' | 'cancel_running' | 'wait_for_completion';
      capabilities_json: string;
      last_heartbeat_at: string;
      started_at: string;
    }>(`SELECT * FROM runners WHERE id = ?`, RUNNER_ID)!;

    let caps: string[] = [];
    try {
      caps = JSON.parse(row.capabilities_json);
    } catch {
      caps = [];
    }

    return {
      id: row.id,
      name: row.name,
      host: row.host,
      hostname: row.host,
      platform: row.platform,
      arch: row.arch,
      version: row.version,
      status: activeProcesses.size > 0 ? 'busy' : row.status,
      pid: process.pid,
      activeExecutionsCount: activeProcesses.size,
      maxConcurrentExecutions: 4,
      activeExecutionIds: Array.from(activeProcesses.keys()),
      shutdownPolicy: row.shutdown_policy,
      capabilities: caps,
      lastHeartbeatAt: row.last_heartbeat_at,
      startedAt: row.started_at,
    };
  }

  public updateShutdownPolicy(policy: 'prompt' | 'cancel_running' | 'wait_for_completion'): RunnerStatusDTO {
    const nowIso = new Date().toISOString();
    this.db.run(
      `UPDATE runners SET shutdown_policy = ?, updated_at = ? WHERE id = ?`,
      policy,
      nowIso,
      RUNNER_ID
    );
    return this.getRunnerStatus();
  }

  public listExecutions(
    workspaceId: string,
    filters?: { projectId?: string; taskId?: string; agentId?: string; status?: string; limit?: number }
  ): ExecutionDTO[] {
    let sql = `
      SELECT e.*,
        p.name AS project_name,
        t.title AS task_title,
        a.display_name AS agent_name
      FROM executions e
      LEFT JOIN projects p ON p.id = e.project_id
      LEFT JOIN tasks t ON t.id = e.task_id
      LEFT JOIN agents a ON a.id = e.agent_id
      WHERE e.workspace_id = ?
    `;
    const params: Array<string | number> = [workspaceId];

    if (filters?.projectId) {
      sql += ` AND e.project_id = ?`;
      params.push(filters.projectId);
    }
    if (filters?.taskId) {
      sql += ` AND e.task_id = ?`;
      params.push(filters.taskId);
    }
    if (filters?.agentId) {
      sql += ` AND e.agent_id = ?`;
      params.push(filters.agentId);
    }
    if (filters?.status) {
      sql += ` AND e.status = ?`;
      params.push(filters.status);
    }

    sql += ` ORDER BY e.created_at DESC LIMIT ?`;
    params.push(filters?.limit ?? 50);

    return this.db.all<ExecutionRow>(sql, ...params).map(mapExecutionRow);
  }

  public getExecutionWithEvents(workspaceId: string, executionId: string): {
    execution: ExecutionDTO;
    events: ExecutionEventDTO[];
  } {
    const row = this.db.get<ExecutionRow>(
      `SELECT e.*,
        p.name AS project_name,
        t.title AS task_title,
        a.display_name AS agent_name
       FROM executions e
       LEFT JOIN projects p ON p.id = e.project_id
       LEFT JOIN tasks t ON t.id = e.task_id
       LEFT JOIN agents a ON a.id = e.agent_id
       WHERE e.workspace_id = ? AND e.id = ?`,
      workspaceId,
      executionId
    );
    if (!row) {
      throw new AppError(404, 'NOT_FOUND', 'Execution record not found.');
    }

    const events = this.db
      .all<ExecutionEventRow>(
        `SELECT * FROM execution_events WHERE execution_id = ? ORDER BY seq ASC`,
        executionId
      )
      .map(mapExecutionEventRow);

    return {
      execution: mapExecutionRow(row),
      events,
    };
  }

  private appendExecutionEvent(input: {
    executionId: string;
    workspaceId: string;
    seq: number;
    stream: 'stdout' | 'stderr' | 'system' | 'structured' | 'coordination';
    eventType: string;
    line: string;
    structured?: Record<string, unknown> | null;
  }): ExecutionEventDTO {
    const nowIso = new Date().toISOString();
    const id = newId('xev');
    const cleanLine = redactSensitiveText(input.line);
    const structuredJson = input.structured ? redactSensitiveText(JSON.stringify(input.structured)) : null;

    this.db.run(
      `INSERT INTO execution_events (
        id, execution_id, workspace_id, seq, stream, event_type, line, structured_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      input.executionId,
      input.workspaceId,
      input.seq,
      input.stream,
      input.eventType,
      cleanLine,
      structuredJson,
      nowIso
    );

    const source: 'process' | 'system' =
      input.stream === 'stdout' || input.stream === 'stderr' || input.stream === 'structured'
        ? 'process'
        : 'system';
    const dto: ExecutionEventDTO = {
      id,
      executionId: input.executionId,
      workspaceId: input.workspaceId,
      seq: input.seq,
      stream: input.stream,
      source,
      eventType: input.eventType,
      line: cleanLine,
      content: cleanLine,
      structured: input.structured ?? null,
      createdAt: nowIso,
    };

    eventBroker.publish({
      id: newId('evt'),
      workspaceId: input.workspaceId,
      type: 'execution.event',
      payload: {
        executionId: input.executionId,
        event: dto,
      },
    });

    return dto;
  }

  /**
   * Builds the full, structured DevRelay orchestration prompt for an agent execution,
   * incorporating project context, task requirements, active file locks, agent messages,
   * and handoff packages.
   */
  public assembleTaskContextPrompt(options: {
    workspaceId: string;
    projectId: string;
    taskId?: string | null;
    agentId?: string | null;
    workingDirectory: string;
    customPrompt?: string;
    claimedFilesByAgent: string[];
    deniedLockedFiles: Array<{ filePath: string; ownerAgentName: string }>;
  }): string {
    const project = this.projectRepo.findById(options.workspaceId, options.projectId);
    const agent = options.agentId
      ? this.agentRepo.findById(options.workspaceId, options.agentId)
      : undefined;
    const taskRow = options.taskId
      ? this.taskRepo.findById(options.workspaceId, options.taskId)
      : undefined;
    const task = taskRow ? this.taskRepo.hydrateTaskDTO(taskRow) : undefined;

    const activeClaims = this.fileClaimRepo
      .listByWorkspace(options.workspaceId, { projectId: options.projectId, status: 'active' })
      .map(mapFileClaimRow);

    const protectedByOthers = activeClaims.filter(
      (c) => !options.agentId || c.agentId !== options.agentId
    );

    const recentMessages = this.coordRepo
      .listMessages(options.workspaceId, { projectId: options.projectId, limit: 8 })
      .map(mapMessageRow);

    const handoffs = options.taskId
      ? this.coordRepo.listHandoffs(options.workspaceId, { taskId: options.taskId }).map(mapHandoffRow)
      : this.coordRepo.listHandoffs(options.workspaceId, { projectId: options.projectId }).slice(0, 3).map(mapHandoffRow);

    const sections: string[] = [];

    sections.push(`# DevRelay Multi-Agent Task Execution Context`);
    sections.push(`Workspace Directory: ${options.workingDirectory}`);
    if (project) {
      sections.push(`Project: ${project.name}${project.description ? ` — ${project.description}` : ''}`);
    }
    if (agent) {
      sections.push(`Assigned Agent Identity: ${agent.display_name} (${agent.agent_type})${agent.role_description ? ` — Role: ${agent.role_description}` : ''}`);
    }

    if (task) {
      sections.push(`\n## Assigned Task: ${task.title} [Priority: ${task.priority}]`);
      if (task.description) {
        sections.push(`Description:\n${task.description}`);
      }
      if (task.instructions) {
        sections.push(`Specific Instructions:\n${task.instructions}`);
      }
      if (task.acceptanceCriteria.length > 0) {
        sections.push(
          `Acceptance Criteria:\n${task.acceptanceCriteria.map((c, i) => `${i + 1}. ${c}`).join('\n')}`
        );
      }
      if (task.relevantFiles.length > 0) {
        sections.push(`Target / Relevant Files:\n${task.relevantFiles.map((f) => `- ${f}`).join('\n')}`);
      }
      if (task.dependencies.length > 0) {
        sections.push(
          `Task Dependencies:\n${task.dependencies.map((d) => `- ${d.dependsOnTitle} (Status: ${d.dependsOnStatus})`).join('\n')}`
        );
      }
    }

    if (options.claimedFilesByAgent.length > 0) {
      sections.push(
        `\n## Exclusive File Claims Granted to You\n${options.claimedFilesByAgent.map((f) => `- ${f} (LOCKED FOR YOUR EXCLUSIVE EDITING)`).join('\n')}`
      );
    }

    if (protectedByOthers.length > 0 || options.deniedLockedFiles.length > 0) {
      const lockedLines = [
        ...protectedByOthers.map(
          (c) => `- ${c.filePath} (Claimed by ${c.agentName || c.agentId}${c.taskTitle ? ` for "${c.taskTitle}"` : ''})`
        ),
        ...options.deniedLockedFiles.map(
          (d) => `- ${d.filePath} (CLAIM DENIED — Currently locked by ${d.ownerAgentName})`
        ),
      ];
      sections.push(
        `\n## PROTECTED FILES CLAIMED BY OTHER AGENTS (DO NOT MODIFY)\nThe following files are currently locked by other active agents in DevRelay. DO NOT edit or overwrite these files:\n${Array.from(new Set(lockedLines)).join('\n')}`
      );
    }

    if (handoffs.length > 0) {
      const latest = handoffs[0];
      sections.push(
        `\n## Incoming Context Handoff (v${latest.version} from ${latest.fromAgentName || latest.fromAgentId})\n- Summary: ${latest.summary}\n- Completed Work: ${latest.workCompleted}${latest.remainingWork ? `\n- Remaining Work: ${latest.remainingWork}` : ''}${latest.implementationDecisions ? `\n- Decisions: ${latest.implementationDecisions}` : ''}${latest.knownIssues ? `\n- Known Issues: ${latest.knownIssues}` : ''}`
      );
    }

    if (recentMessages.length > 0) {
      sections.push(
        `\n## Recent Agent & Developer Coordination Messages\n${recentMessages
          .slice(0, 5)
          .map(
            (m) =>
              `- [${m.messageType.toUpperCase()}] ${m.senderAgentName || m.senderUserName || 'System'}: ${m.content}`
          )
          .join('\n')}`
      );
    }

    if (options.customPrompt && options.customPrompt.trim()) {
      sections.push(`\n## Additional Execution Instructions\n${options.customPrompt.trim()}`);
    }

    sections.push(
      `\n## Execution Guidelines\nPerform the requested development work directly inside the workspace directory (${options.workingDirectory}). Respect all file claims held by other agents and provide a clear summary of completed changes and files modified when finished.`
    );

    return sections.join('\n');
  }

  public async startExecution(
    workspaceId: string,
    userId: string,
    input: {
      projectId: string;
      taskId?: string | null;
      agentId?: string | null;
      providerId: ProviderId;
      workingDirectory?: string | null;
      customPrompt?: string;
      permissions: ExecutionPermissions;
    }
  ): Promise<ExecutionDTO> {
    const project = this.projectRepo.findById(workspaceId, input.projectId);
    if (!project) {
      throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    }

    // Resolve and validate working directory (including symlink canonicalization & system directory protection)
    const rawDir = input.workingDirectory || project.workspace_path || process.cwd();
    const canonicalDir = validateWorkspaceDirectory(rawDir);

    if (activeProcesses.size >= MAX_CONCURRENT_EXECUTIONS) {
      throw new AppError(
        429,
        'TOO_MANY_EXECUTIONS',
        `Maximum concurrent executions (${MAX_CONCURRENT_EXECUTIONS}) reached. Wait for an active execution to complete or cancel one.`
      );
    }

    // Save workspace_path on the project if it wasn't set yet
    if (!project.workspace_path) {
      this.projectRepo.updateProject(workspaceId, project.id, {
        workspacePath: canonicalDir,
        updatedAt: new Date().toISOString(),
      });
    }

    // Prevent duplicate concurrent executions on the same task or same agent instance
    if (input.taskId) {
      const runningForTask = this.db.get<{ id: string }>(
        `SELECT id FROM executions WHERE workspace_id = ? AND task_id = ? AND status IN ('queued', 'starting', 'running')`,
        workspaceId,
        input.taskId
      );
      if (runningForTask) {
        throw new AppError(
          409,
          'EXECUTION_ALREADY_RUNNING',
          `An execution (${runningForTask.id}) is already running for this task.`
        );
      }
    }

    if (input.agentId) {
      const runningForAgent = this.db.get<{ id: string }>(
        `SELECT id FROM executions WHERE workspace_id = ? AND agent_id = ? AND status IN ('queued', 'starting', 'running')`,
        workspaceId,
        input.agentId
      );
      if (runningForAgent) {
        throw new AppError(
          409,
          'AGENT_BUSY',
          `This agent already has an active execution (${runningForAgent.id}) in progress.`
        );
      }
    }

    // Auto-claim relevant files if an agent and task are specified
    const claimedFilesByAgent: string[] = [];
    const deniedLockedFiles: Array<{ filePath: string; ownerAgentName: string }> = [];

    if (input.agentId && input.taskId && input.permissions.autoClaimFiles !== false) {
      const taskRow = this.taskRepo.findById(workspaceId, input.taskId);
      if (taskRow) {
        const taskDto = this.taskRepo.hydrateTaskDTO(taskRow);
        for (const relFile of taskDto.relevantFiles) {
          try {
            const claimRes = this.fileClaimService.claimFile(
              workspaceId,
              input.agentId,
              {
                projectId: input.projectId,
                path: relFile,
                taskId: input.taskId,
                reason: `Auto-claimed for execution of task "${taskDto.title}"`,
                leaseSeconds: Math.max(input.permissions.timeoutSeconds || 300, 600),
                actorUserId: userId,
              }
            );
            claimedFilesByAgent.push(claimRes.claim.filePath);
          } catch (err) {
            if (
              err instanceof AppError &&
              (err.code === 'FILE_CLAIM_CONFLICT' || err.code === 'FILE_ALREADY_CLAIMED')
            ) {
              const details = (err.details || {}) as Record<string, unknown>;
              const currentOwner = (details.currentOwner || details.currentClaim || {}) as Record<string, unknown>;
              deniedLockedFiles.push({
                filePath: relFile,
                ownerAgentName: String(currentOwner.agentName || currentOwner.agentId || 'another agent'),
              });
            }
          }
        }
      }
    }

    const promptContext = this.assembleTaskContextPrompt({
      workspaceId,
      projectId: input.projectId,
      taskId: input.taskId,
      agentId: input.agentId,
      workingDirectory: canonicalDir,
      customPrompt: input.customPrompt,
      claimedFilesByAgent,
      deniedLockedFiles,
    });

    let builtCmd;
    try {
      builtCmd = await this.providerRegistry.buildExecutionCommand({
        providerId: input.providerId,
        workingDirectory: canonicalDir,
        prompt: promptContext,
        permissions: input.permissions,
      });
    } catch (err) {
      throw new AppError(
        400,
        'PROVIDER_LAUNCH_ERROR',
        err instanceof Error ? err.message : String(err)
      );
    }

    const nowIso = new Date().toISOString();
    const executionId = newId('exe');
    const timeoutSeconds = input.permissions.timeoutSeconds || 300;

    // Display command args with prompt truncated for readability in header
    const displayArgs = builtCmd.args.map((a) =>
      a === promptContext ? `<Task Context Prompt (${promptContext.length} chars)>` : a
    );

    this.db.run(
      `INSERT INTO executions (
        id, workspace_id, project_id, task_id, agent_id, provider_id, runner_id,
        status, command, args_json, working_directory, permissions_json,
        pid, exit_code, error_message, prompt_context, result_summary,
        files_modified_json, stdout_log, stderr_log, started_at, completed_at,
        duration_ms, timeout_seconds, created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'starting', ?, ?, ?, ?, NULL, NULL, NULL, ?, '', '[]', '', '', ?, NULL, NULL, ?, ?, ?, ?)`,
      executionId,
      workspaceId,
      input.projectId,
      input.taskId ?? null,
      input.agentId ?? null,
      input.providerId,
      RUNNER_ID,
      builtCmd.executablePath,
      JSON.stringify(displayArgs),
      canonicalDir,
      JSON.stringify(input.permissions),
      promptContext,
      nowIso,
      timeoutSeconds,
      userId,
      nowIso,
      nowIso
    );

    // Update agent & task statuses to reflect real active execution
    if (input.agentId) {
      this.agentRepo.updateAgent(workspaceId, input.agentId, {
        status: 'Working',
        currentTaskId: input.taskId ?? null,
        lastHeartbeatAt: nowIso,
        updatedAt: nowIso,
      });
    }

    if (input.taskId) {
      const taskRow = this.taskRepo.findById(workspaceId, input.taskId);
      if (taskRow && ['Backlog', 'Ready', 'Claimed', 'Blocked'].includes(taskRow.status)) {
        this.taskRepo.updateTask(workspaceId, input.taskId, {
          status: 'In Progress',
          assignedAgentId: input.agentId ?? taskRow.assigned_agent_id,
          updatedAt: nowIso,
        });
      }
    }

    // Take pre-execution workspace file snapshot
    const beforeSnapshot = snapshotDirectoryFiles(canonicalDir);
    const startMs = Date.now();
    let seq = 1;

    this.appendExecutionEvent({
      executionId,
      workspaceId,
      seq: seq++,
      stream: 'system',
      eventType: 'execution.starting',
      line: `Launching ${input.providerId} (${builtCmd.executablePath}) in ${canonicalDir}`,
      structured: {
        providerId: input.providerId,
        executablePath: builtCmd.executablePath,
        workingDirectory: canonicalDir,
        permissions: input.permissions,
      },
    });

    for (const claimed of claimedFilesByAgent) {
      this.appendExecutionEvent({
        executionId,
        workspaceId,
        seq: seq++,
        stream: 'coordination',
        eventType: 'coordination.file_claimed',
        line: `[DevRelay Lock Granted] Exclusive file claim acquired on ${claimed}`,
      });
    }

    for (const denied of deniedLockedFiles) {
      this.appendExecutionEvent({
        executionId,
        workspaceId,
        seq: seq++,
        stream: 'coordination',
        eventType: 'coordination.file_conflict',
        line: `[DevRelay Lock Conflict] Claim denied on ${denied.filePath} (locked by ${denied.ownerAgentName}). Agent instructed not to modify this file.`,
      });
    }

    let child: ChildProcess;
    try {
      child = spawn(builtCmd.executablePath, builtCmd.args, {
        cwd: canonicalDir,
        env: buildSanitizedChildEnv(),
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.db.run(
        `UPDATE executions SET status = 'failed', error_message = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
        errMsg,
        nowIso,
        nowIso,
        executionId
      );
      throw new AppError(500, 'SPAWN_FAILED', `Failed to launch CLI process: ${errMsg}`);
    }

    const pid = child.pid ?? null;
    this.db.run(
      `UPDATE executions SET status = 'running', pid = ?, updated_at = ? WHERE id = ?`,
      pid,
      nowIso,
      executionId
    );

    const timeoutHandle = setTimeout(() => {
      const active = activeProcesses.get(executionId);
      if (active) {
        active.timedOut = true;
        this.appendExecutionEvent({
          executionId,
          workspaceId,
          seq: seq++,
          stream: 'system',
          eventType: 'execution.timeout',
          line: `Execution exceeded timeout of ${timeoutSeconds}s. Terminating process tree (PID ${pid ?? 'unknown'})...`,
        });
        this.killProcessTree(child);
      }
    }, timeoutSeconds * 1000);

    const activeEntry: ActiveProcessEntry = {
      executionId,
      workspaceId,
      agentId: input.agentId ?? null,
      taskId: input.taskId ?? null,
      child,
      timeoutHandle,
      cancelled: false,
      timedOut: false,
    };
    activeProcesses.set(executionId, activeEntry);
    this.ensureRunnerRegistered();

    let stdoutBuffer = '';
    let stderrBuffer = '';
    let fullStdout = '';
    let fullStderr = '';
    let finalResultSummary = '';
    let lastErrorLine = '';

    const handleLine = (stream: 'stdout' | 'stderr', rawLine: string) => {
      if (!rawLine.trim()) return;
      const parsed = this.providerRegistry.parseOutputLine(input.providerId, stream, rawLine);
      if (!parsed.displayLine) return;

      if (parsed.finalResultSummary) {
        finalResultSummary = parsed.finalResultSummary;
      }
      if (parsed.isError) {
        lastErrorLine = parsed.displayLine;
      }

      if (stream === 'stdout') {
        fullStdout += `${parsed.displayLine}\n`;
      } else {
        fullStderr += `${parsed.displayLine}\n`;
      }

      this.appendExecutionEvent({
        executionId,
        workspaceId,
        seq: seq++,
        stream: parsed.structured ? 'structured' : stream,
        eventType: parsed.eventType,
        line: parsed.displayLine,
        structured: parsed.structured,
      });
    };

    child.stdout?.on('data', (chunk: Buffer) => {
      stdoutBuffer += chunk.toString('utf8');
      const lines = stdoutBuffer.split(/\r?\n/);
      stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        handleLine('stdout', line);
      }
    });

    child.stderr?.on('data', (chunk: Buffer) => {
      stderrBuffer += chunk.toString('utf8');
      const lines = stderrBuffer.split(/\r?\n/);
      stderrBuffer = lines.pop() ?? '';
      for (const line of lines) {
        handleLine('stderr', line);
      }
    });

    child.on('error', (err) => {
      lastErrorLine = redactSensitiveText(err.message);
      this.appendExecutionEvent({
        executionId,
        workspaceId,
        seq: seq++,
        stream: 'stderr',
        eventType: 'process.error',
        line: `Process error: ${lastErrorLine}`,
      });
    });

    child.on('close', (code) => {
      if (stdoutBuffer.trim()) handleLine('stdout', stdoutBuffer);
      if (stderrBuffer.trim()) handleLine('stderr', stderrBuffer);

      clearTimeout(timeoutHandle);
      activeProcesses.delete(executionId);
      this.ensureRunnerRegistered();

      const completedIso = new Date().toISOString();
      const durationMs = Date.now() - startMs;

      // Compute actual workspace file modifications
      const afterSnapshot = snapshotDirectoryFiles(canonicalDir);
      const filesModified = diffSnapshots(beforeSnapshot, afterSnapshot);

      let finalStatus: ExecutionStatus = 'completed';
      let errorMessage: string | null = null;

      if (activeEntry.cancelled) {
        finalStatus = 'cancelled';
        errorMessage = 'Execution cancelled by user.';
      } else if (activeEntry.timedOut) {
        finalStatus = 'timed_out';
        errorMessage = `Execution timed out after ${timeoutSeconds} seconds.`;
      } else if (code !== 0) {
        finalStatus = 'failed';
        errorMessage =
          lastErrorLine ||
          fullStderr.trim().split(/\r?\n/).pop() ||
          `CLI process exited with non-zero code ${code}.`;
      }

      if (!finalResultSummary) {
        finalResultSummary =
          finalStatus === 'completed'
            ? fullStdout.trim().split(/\r?\n/).slice(-3).join(' ') || 'Execution completed successfully.'
            : errorMessage || 'Execution did not complete.';
      }

      if (filesModified.length > 0) {
        this.appendExecutionEvent({
          executionId,
          workspaceId,
          seq: seq++,
          stream: 'coordination',
          eventType: 'workspace.files_modified',
          line: `Verified ${filesModified.length} modified file(s) in workspace: ${filesModified.join(', ')}`,
          structured: { filesModified },
        });
      }

      this.appendExecutionEvent({
        executionId,
        workspaceId,
        seq: seq++,
        stream: 'system',
        eventType: `execution.${finalStatus}`,
        line: `Process exited with code ${code ?? 'null'} (${durationMs}ms) — Status: ${finalStatus.toUpperCase()}`,
        structured: {
          exitCode: code,
          durationMs,
          status: finalStatus,
          filesModifiedCount: filesModified.length,
        },
      });

      this.db.run(
        `UPDATE executions
         SET status = ?,
             exit_code = ?,
             error_message = ?,
             result_summary = ?,
             files_modified_json = ?,
             stdout_log = ?,
             stderr_log = ?,
             completed_at = ?,
             duration_ms = ?,
             updated_at = ?
         WHERE id = ?`,
        finalStatus,
        code,
        errorMessage,
        redactSensitiveText(finalResultSummary).slice(0, 4000),
        JSON.stringify(filesModified),
        redactSensitiveText(fullStdout).slice(-50000),
        redactSensitiveText(fullStderr).slice(-50000),
        completedIso,
        durationMs,
        completedIso,
        executionId
      );

      // Update agent status and release auto-claimed locks on completion
      if (input.agentId) {
        this.agentRepo.updateAgent(workspaceId, input.agentId, {
          status: finalStatus === 'failed' ? 'Idle' : 'Online',
          currentTaskId: null,
          lastHeartbeatAt: completedIso,
          updatedAt: completedIso,
        });

        // Release active file claims held by this agent for this task if execution completed
        if (finalStatus === 'completed' && input.taskId) {
          const agentClaims = this.fileClaimRepo.listByWorkspace(workspaceId, {
            agentId: input.agentId,
            status: 'active',
          });
          for (const claim of agentClaims) {
            if (claim.task_id === input.taskId) {
              try {
                this.fileClaimService.releaseClaim(workspaceId, claim.id, {
                  userId,
                  agentId: input.agentId,
                });
              } catch {
                // ignore release errors
              }
            }
          }
        }
      }

      // Update task status and post execution report comment
      if (input.taskId) {
        const taskRow = this.taskRepo.findById(workspaceId, input.taskId);
        if (taskRow) {
          if (finalStatus === 'completed' && taskRow.status !== 'Completed') {
            this.taskRepo.updateTask(workspaceId, input.taskId, {
              status: 'Completed',
              updatedAt: completedIso,
            });
          }
          const filesNote =
            filesModified.length > 0
              ? `\nModified files verified on disk: ${filesModified.join(', ')}`
              : '\nNo workspace files were modified during this run.';
          try {
            this.taskService.addComment(
              workspaceId,
              input.taskId,
              { userId: input.agentId ? undefined : userId, agentId: input.agentId ?? undefined },
              `[Execution ${finalStatus.toUpperCase()} | ${input.providerId} | Exit ${code ?? 'N/A'} | ${(durationMs / 1000).toFixed(1)}s]\n${finalResultSummary.slice(0, 800)}${filesNote}`
            );
          } catch {
            // ignore comment error
          }
        }
      }

      this.activityService.recordEvent({
        workspaceId,
        projectId: input.projectId,
        taskId: input.taskId ?? null,
        agentId: input.agentId ?? null,
        userId,
        eventType: `execution.${finalStatus}`,
        title: `Execution ${finalStatus} (${input.providerId})`,
        description: `${finalResultSummary.slice(0, 180)}${filesModified.length > 0 ? ` • ${filesModified.length} file(s) modified` : ''}`,
        metadata: {
          executionId,
          providerId: input.providerId,
          exitCode: code,
          durationMs,
          filesModified,
        },
      });
    });

    this.activityService.recordEvent({
      workspaceId,
      projectId: input.projectId,
      taskId: input.taskId ?? null,
      agentId: input.agentId ?? null,
      userId,
      eventType: 'execution.started',
      title: `Started ${input.providerId} execution${input.taskId ? ` for task` : ''}`,
      description: `Workspace: ${canonicalDir} | PID: ${pid ?? 'spawning'}`,
      metadata: {
        executionId,
        providerId: input.providerId,
        workingDirectory: canonicalDir,
        pid,
      },
    });

    return this.getExecutionWithEvents(workspaceId, executionId).execution;
  }

  public cancelExecution(workspaceId: string, executionId: string, userId: string): ExecutionDTO {
    const active = activeProcesses.get(executionId);
    if (active) {
      active.cancelled = true;
      this.killProcessTree(active.child);
    } else {
      const existing = this.db.get<ExecutionRow>(
        `SELECT * FROM executions WHERE workspace_id = ? AND id = ?`,
        workspaceId,
        executionId
      );
      if (!existing) {
        throw new AppError(404, 'NOT_FOUND', 'Execution not found.');
      }
      if (['queued', 'starting', 'running'].includes(existing.status)) {
        const nowIso = new Date().toISOString();
        this.db.run(
          `UPDATE executions
           SET status = 'cancelled',
               error_message = 'Execution cancelled by user.',
               completed_at = ?,
               updated_at = ?
           WHERE id = ?`,
          nowIso,
          nowIso,
          executionId
        );
      }
    }

    this.activityService.recordEvent({
      workspaceId,
      userId,
      eventType: 'execution.cancelled',
      title: `Cancelled execution ${executionId}`,
    });

    return this.getExecutionWithEvents(workspaceId, executionId).execution;
  }

  public shutdownAllExecutions(): number {
    let count = 0;
    for (const active of activeProcesses.values()) {
      active.cancelled = true;
      this.killProcessTree(active.child);
      count++;
    }
    return count;
  }

  private killProcessTree(child: ChildProcess): void {
    try {
      if (process.platform === 'win32' && child.pid) {
        spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {
          shell: false,
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        child.kill('SIGTERM');
      }
    } catch {
      // ignore kill error
    }
  }
}
