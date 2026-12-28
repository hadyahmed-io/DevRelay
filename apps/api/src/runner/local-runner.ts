import { ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { AppDatabase } from '../db/database';
import {
  buildChildEnv,
  findDesktopFolder,
  isReadOnlyRun,
  killProcessTree,
  ProviderRegistryService,
  redactSensitiveText,
} from '../providers/provider-registry';
import {
  ExecutionPermissions,
  ExecutionStatus,
  ProviderId,
  RunnerPolicy,
  TaskStatus,
} from '../validation/schemas';
import { TaskRepository } from '../repositories/task-repository';
import { ProjectRepository } from '../repositories/project-repository';
import { AgentRepository, RUN_KEY_SCOPE } from '../repositories/agent-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import {
  clampLimit,
  CoordinationRepository,
  mapHandoffRow,
  mapMessageRow,
} from '../repositories/coordination-repository';
import { FileClaimService } from '../services/file-claim-service';
import { TaskService } from '../services/task-service';
import { ActivityService } from '../services/activity-service';
import { eventBroker } from '../events/event-broker';
import { generateAgentApiKey, newId } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { validateWorkspaceDirectory } from '../utils/paths';
import { logger } from '../utils/logger';
import { APP_VERSION, getLocalBaseUrl } from '../config';

const MAX_CONCURRENT_EXECUTIONS = 4;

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
  resultSummary: string;
  filesModified: string[];
  stdoutLog: string;
  stderrLog: string;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  timeoutSeconds: number;
  createdByUserId: string | null;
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
  structured: Record<string, unknown> | null;
  createdAt: string;
}

export interface RunnerStatusDTO {
  id: string;
  name: string;
  host: string;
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
    sandbox: true,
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
    resultSummary: row.result_summary,
    filesModified,
    stdoutLog: row.stdout_log,
    stderrLog: row.stderr_log,
    startedAt: row.started_at,
    completedAt: row.completed_at,
    durationMs: row.duration_ms,
    timeoutSeconds: row.timeout_seconds,
    createdByUserId: row.created_by_user_id,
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
    structured,
    createdAt: row.created_at,
  };
}

const IGNORED_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', 'target', '.next', '.turbo', '.cache', 'coverage', '.venv', 'venv', '__pycache__',
]);
const MAX_SNAPSHOT_FILES = 20_000;

interface FolderSnapshot {
  files: Map<string, string>;
  complete: boolean;
}

/** Records size and time of every file, to work out afterwards which ones a run changed. */
export async function snapshotFolder(rootDir: string, maxFiles = MAX_SNAPSHOT_FILES): Promise<FolderSnapshot> {
  const files = new Map<string, string>();
  const folders = [rootDir];
  while (folders.length > 0) {
    const folder = folders.pop()!;
    const entries = await fs.promises.readdir(folder, { withFileTypes: true }).catch(() => []);
    const found: string[] = [];
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (!IGNORED_DIRS.has(entry.name)) folders.push(path.join(folder, entry.name));
      } else if (entry.isFile()) {
        found.push(path.join(folder, entry.name));
      }
    }
    if (files.size + found.length > maxFiles) return { files, complete: false };
    await Promise.all(
      found.map(async (file) => {
        const stat = await fs.promises.stat(file).catch(() => null);
        if (stat) files.set(path.relative(rootDir, file).replace(/\\/g, '/'), `${stat.mtimeMs}:${stat.size}`);
      })
    );
  }
  return { files, complete: true };
}

export function diffSnapshots(before: FolderSnapshot, after: FolderSnapshot): string[] {
  const changed: string[] = [];
  for (const [file, mark] of after.files) {
    const previous = before.files.get(file);
    if (previous === undefined) {
      // Past the limit, an unknown file may simply not have been seen before.
      if (before.complete) changed.push(`${file} (created)`);
    } else if (previous !== mark) {
      changed.push(file);
    }
  }
  if (after.complete) {
    for (const file of before.files.keys()) {
      if (!after.files.has(file)) changed.push(`${file} (deleted)`);
    }
  }
  return changed.sort();
}

interface ActiveRun {
  executionId: string;
  workspaceId: string;
  /** Null while the run is being prepared. */
  child: ChildProcess | null;
  stopReason: 'cancelled' | 'timed_out' | null;
  finished: Promise<void>;
  markFinished: () => void;
}

const activeRuns = new Map<string, ActiveRun>();
const RUNNER_ID = 'runner_local_windows';
const RUNNER_STARTED_AT = new Date().toISOString();
const MAX_RUN_EVENTS = 5000;
const MAX_LOG_CHARS = 50_000;
const ACTIVE_STATUSES = ['queued', 'starting', 'running'];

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

  private ensureRunnerRegistered(): void {
    const nowIso = new Date().toISOString();
    const activeCount = activeRuns.size;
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
      'This computer',
      os.hostname(),
      process.platform,
      process.arch,
      APP_VERSION,
      status,
      process.pid,
      activeCount,
      JSON.stringify(['google-antigravity-cli', 'openai-codex-cli', 'process-isolation', 'workspace-diff', 'mcp-bridge']),
      nowIso,
      RUNNER_STARTED_AT,
      nowIso
    );
  }

  /** On startup, closes runs that a crash or forced exit left marked as active. */
  public recoverOrphanedExecutions(): number {
    const stale = this.db
      .all<ExecutionRow>(`SELECT * FROM executions WHERE status IN ('queued', 'starting', 'running')`)
      .filter((row) => !activeRuns.has(row.id));
    for (const row of stale) {
      const nowIso = new Date().toISOString();
      this.db.run(
        `UPDATE executions SET status = 'interrupted', error_message = ?, completed_at = ?, updated_at = ? WHERE id = ?`,
        'DevRelay stopped while this run was in progress.',
        nowIso,
        nowIso,
        row.id
      );
      this.removeRunKeys(row.id);
      this.settleTask(row, 'interrupted');
      this.activityService.recordEvent({
        workspaceId: row.workspace_id,
        projectId: row.project_id,
        taskId: row.task_id,
        agentId: row.agent_id,
        eventType: 'execution.interrupted',
        title: 'A run was interrupted because DevRelay stopped',
        metadata: { executionId: row.id },
      });
    }
    return stale.length;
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
      platform: row.platform,
      arch: row.arch,
      version: row.version,
      status: activeRuns.size > 0 ? 'busy' : row.status,
      pid: process.pid,
      activeExecutionsCount: activeRuns.size,
      maxConcurrentExecutions: MAX_CONCURRENT_EXECUTIONS,
      activeExecutionIds: Array.from(activeRuns.keys()),
      shutdownPolicy: row.shutdown_policy,
      capabilities: caps,
      lastHeartbeatAt: row.last_heartbeat_at,
      startedAt: row.started_at,
    };
  }

  public updateShutdownPolicy(policy: RunnerPolicy): RunnerStatusDTO {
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
    filters?: {
      projectId?: string;
      taskId?: string;
      agentId?: string;
      status?: string;
      activeOnly?: boolean;
      limit?: number;
    }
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

    if (filters?.activeOnly) sql += ` AND e.status IN ('queued', 'starting', 'running')`;

    sql += ` ORDER BY e.created_at DESC, e.rowid DESC LIMIT ?`;
    params.push(clampLimit(filters?.limit, 50, 200));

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
    }, { transient: true });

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
    desktopFolder?: string | null;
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
      .listMessages(
        options.workspaceId,
        options.agentId ? { agentId: options.agentId } : {},
        { projectId: options.projectId, limit: 5 }
      )
      .map(mapMessageRow);

    const handoffs = options.taskId
      ? this.coordRepo.listHandoffs(options.workspaceId, { taskId: options.taskId }).map(mapHandoffRow)
      : this.coordRepo.listHandoffs(options.workspaceId, { projectId: options.projectId }).slice(0, 3).map(mapHandoffRow);

    const sections: string[] = [];

    sections.push(`# DevRelay Multi-Agent Task Execution Context`);
    sections.push(`Workspace Directory: ${options.workingDirectory}`);
    if (options.desktopFolder) sections.push(`The user's Desktop folder: ${options.desktopFolder}`);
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
      `\n## Execution Guidelines\nWork inside the workspace directory (${options.workingDirectory}) unless the task names another place. Nobody can answer questions during this run, so finish the task, or say plainly what you could not do. Respect all file claims held by other agents and provide a clear summary of completed changes and files modified when finished.`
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
    const executable = await this.providerRegistry.requireExecutable(input.providerId);
    const desktopFolder = await findDesktopFolder();

    // Nothing below awaits until the run is recorded, so two requests cannot both pass these checks.
    const { project, task, folder } = this.checkCanStart(workspaceId, input);
    const readOnly = isReadOnlyRun(input.permissions);
    const executionId = newId('exe');
    const startedAt = Date.now();
    const nowIso = new Date(startedAt).toISOString();
    const taskStatusBefore = task?.status ?? null;

    this.db.run(
      `INSERT INTO executions (
        id, workspace_id, project_id, task_id, agent_id, provider_id, runner_id,
        status, command, args_json, working_directory, permissions_json,
        started_at, timeout_seconds, created_by_user_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'starting', ?, '[]', ?, ?, ?, ?, ?, ?, ?)`,
      executionId,
      workspaceId,
      project.id,
      task?.id ?? null,
      input.agentId ?? null,
      input.providerId,
      RUNNER_ID,
      executable,
      folder,
      JSON.stringify(input.permissions),
      nowIso,
      input.permissions.timeoutSeconds,
      userId,
      nowIso,
      nowIso
    );
    let markFinished = (): void => undefined;
    const finished = new Promise<void>((resolve) => {
      markFinished = resolve;
    });
    const run: ActiveRun = { executionId, workspaceId, child: null, stopReason: null, finished, markFinished };
    activeRuns.set(executionId, run);

    let seq = 1;
    const log = (
      stream: ExecutionEventRow['stream'],
      eventType: string,
      line: string,
      structured?: Record<string, unknown> | null
    ): void => {
      if (seq > MAX_RUN_EVENTS && (stream === 'stdout' || stream === 'stderr' || stream === 'structured')) return;
      this.appendExecutionEvent({ executionId, workspaceId, seq: seq++, stream, eventType, line, structured });
      if (seq === MAX_RUN_EVENTS) {
        this.appendExecutionEvent({
          executionId,
          workspaceId,
          seq: seq++,
          stream: 'system',
          eventType: 'execution.output_truncated',
          line: `Only the first ${MAX_RUN_EVENTS} lines of output are kept.`,
        });
      }
    };

    let before: FolderSnapshot | null = null;
    let settled = false;
    const output = { stdout: '', stderr: '', reply: '', lastError: '', denied: new Set<string>(), worked: false };

    const finish = async (exitCode: number | null, launchError?: string): Promise<void> => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        const filesModified = before && !readOnly ? diffSnapshots(before, await snapshotFolder(folder)) : [];
        // These CLIs report success even when they were refused everything they tried.
        const refused = !readOnly && output.denied.size > 0 && !output.worked && filesModified.length === 0;
        // Codex reports each command it runs, so a task without any was only talked about.
        const idle =
          input.providerId === 'openai-codex-cli' && Boolean(task) && !readOnly && !refused && !output.worked && filesModified.length === 0;
        const status: ExecutionStatus =
          run.stopReason ?? (launchError || exitCode !== 0 || refused || idle ? 'failed' : 'completed');
        const errorMessage =
          status === 'completed'
            ? null
            : status === 'cancelled'
              ? 'Stopped before it finished.'
              : status === 'timed_out'
                ? `Stopped after the time limit of ${input.permissions.timeoutSeconds} seconds.`
                : launchError || (exitCode === 0 && refused ? refusedMessage(output.denied, input.permissions.mode) : '') || output.lastError || (exitCode === 0 && idle ? IDLE_MESSAGE : '') || lastLine(output.stderr) || `The CLI exited with code ${exitCode}.`;
        const summary =
          output.reply || (status === 'completed' ? lastLine(output.stdout) || 'Finished without a summary.' : errorMessage!);

        if (filesModified.length > 0) {
          log('coordination', 'workspace.files_modified', `Changed ${filesModified.length} file(s): ${filesModified.join(', ')}`);
        }
        const durationMs = Date.now() - startedAt;
        log('system', `execution.${status}`, errorMessage ?? `Finished in ${(durationMs / 1000).toFixed(1)} seconds.`);

        const completedIso = new Date().toISOString();
        this.db.run(
          `UPDATE executions SET status = ?, exit_code = ?, error_message = ?, result_summary = ?,
             files_modified_json = ?, stdout_log = ?, stderr_log = ?, completed_at = ?, duration_ms = ?, updated_at = ?
           WHERE id = ?`,
          status,
          exitCode,
          errorMessage && redactSensitiveText(errorMessage),
          redactSensitiveText(summary).slice(0, 4000),
          JSON.stringify(filesModified),
          redactSensitiveText(output.stdout),
          redactSensitiveText(output.stderr),
          completedIso,
          durationMs,
          completedIso,
          executionId
        );
        activeRuns.delete(executionId);
        this.ensureRunnerRegistered();
        this.removeRunKeys(executionId);
        const row = this.db.get<ExecutionRow>('SELECT * FROM executions WHERE id = ?', executionId);
        if (row) this.settleTask(row, status, readOnly ? taskStatusBefore : null);
        if (task) {
          const files = filesModified.length > 0 ? `\nChanged files: ${filesModified.slice(0, 50).join(', ')}` : '';
          this.taskService.addComment(
            workspaceId,
            task.id,
            input.agentId ? { agentId: input.agentId } : { userId },
            `Run ${RUN_OUTCOME[status] ?? status}. ${redactSensitiveText(summary).slice(0, 1500)}${files}`
          );
        }
        this.activityService.recordEvent({
          workspaceId,
          projectId: project.id,
          taskId: task?.id ?? null,
          agentId: input.agentId ?? null,
          userId,
          eventType: `execution.${status}`,
          title: `Run ${RUN_OUTCOME[status] ?? status}${task ? `: ${task.title}` : ''}`,
          description: redactSensitiveText(summary).slice(0, 180),
          metadata: { executionId, providerId: input.providerId, exitCode, durationMs, filesModified },
        });
      } catch (err) {
        logger.error('Could not record the end of a run', {
          executionId,
          error: err instanceof Error ? err.message : String(err),
        });
      } finally {
        activeRuns.delete(executionId);
        run.markFinished();
      }
    };

    const timer = setTimeout(() => {
      if (!run.stopReason) this.stopRun(run, 'timed_out');
    }, input.permissions.timeoutSeconds * 1000);

    try {
      if (task) {
        if (input.agentId) {
          this.taskService.claimTask(workspaceId, task.id, input.agentId, {
            startImmediately: true,
            actorUserId: userId,
          });
        } else {
          this.taskService.updateTask(workspaceId, task.id, { userId }, { status: 'In Progress' });
        }
      }
      if (input.agentId) {
        this.agentRepo.updateAgent(workspaceId, input.agentId, {
          status: 'Working',
          currentTaskId: task?.id ?? null,
          updatedAt: nowIso,
        });
      }
      if (!project.workspace_path) {
        this.projectRepo.updateProject(workspaceId, project.id, { workspacePath: folder, updatedAt: nowIso });
      }

      const claimed: string[] = [];
      const denied: Array<{ filePath: string; ownerAgentName: string }> = [];
      if (input.agentId && task && !readOnly && input.permissions.autoClaimFiles) {
        for (const file of this.taskRepo.hydrateTaskDTO(task).relevantFiles) {
          try {
            const { claim } = this.fileClaimService.claimFile(workspaceId, input.agentId, {
              projectId: project.id,
              path: file,
              taskId: task.id,
              reason: `Run for "${task.title}"`,
              leaseSeconds: input.permissions.timeoutSeconds + 120,
              actorUserId: userId,
            });
            claimed.push(claim.filePath);
            log('coordination', 'coordination.file_claimed', `Claimed ${claim.filePath}`);
          } catch (err) {
            if (!(err instanceof AppError)) throw err;
            if (err.code === 'FILE_CLAIM_CONFLICT') {
              const owner = (err.details?.currentOwner ?? {}) as { agentName?: string };
              denied.push({ filePath: file, ownerAgentName: owner.agentName || 'another agent' });
            }
            log('coordination', 'coordination.file_conflict', `Could not claim ${file}: ${err.message}`);
          }
        }
      }

      const prompt = this.assembleTaskContextPrompt({
        workspaceId,
        projectId: project.id,
        taskId: task?.id,
        agentId: input.agentId,
        workingDirectory: folder,
        desktopFolder,
        customPrompt: input.customPrompt,
        claimedFilesByAgent: claimed,
        deniedLockedFiles: denied,
      }) + (input.providerId === 'openai-codex-cli' && !readOnly ? CODEX_PERMISSIONS : '');
      const built = this.providerRegistry.buildExecutionCommand({
        providerId: input.providerId,
        executable,
        workingDirectory: folder,
        prompt,
        permissions: input.permissions,
      });
      this.db.run(
        'UPDATE executions SET prompt_context = ?, args_json = ? WHERE id = ?',
        redactSensitiveText(prompt),
        JSON.stringify(built.args.map((arg) => (arg === prompt ? `<task text, ${prompt.length} characters>` : arg))),
        executionId
      );

      if (!readOnly) {
        before = await snapshotFolder(folder);
        if (!before.complete) {
          log('system', 'execution.snapshot_limited', `This folder has more than ${MAX_SNAPSHOT_FILES} files, so the list of changed files may be incomplete.`);
        }
      }
      if (run.stopReason) {
        await finish(null);
        return this.getExecutionWithEvents(workspaceId, executionId).execution;
      }

      const env = input.agentId
        ? buildChildEnv({
            DEVRELAY_API_URL: getLocalBaseUrl(),
            DEVRELAY_AGENT_API_KEY: this.createRunKey(
              workspaceId,
              input.agentId,
              executionId,
              userId,
              input.permissions.timeoutSeconds
            ),
          })
        : buildChildEnv();
      const child = spawn(built.command, built.args, {
        cwd: folder,
        env,
        shell: false,
        windowsHide: true,
        stdio: [built.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      });
      run.child = child;
      child.on('error', (err) => void finish(null, `The CLI could not be started: ${err.message}`));
      child.stdin?.on('error', () => undefined);
      child.stdin?.end(built.stdin);

      const handleLine = (stream: 'stdout' | 'stderr', raw: string): void => {
        const parsed = this.providerRegistry.parseOutputLine(input.providerId, stream, raw);
        if (parsed.finalResultSummary) output.reply = parsed.finalResultSummary;
        parsed.denied?.forEach((action) => output.denied.add(action));
        if (parsed.worked) output.worked = true;
        if (!parsed.displayLine) return;
        if (parsed.isError) output.lastError = parsed.displayLine;
        output[stream] = `${output[stream]}${parsed.displayLine}\n`.slice(-MAX_LOG_CHARS);
        log(parsed.structured ? 'structured' : stream, parsed.eventType, parsed.displayLine, parsed.structured);
      };
      for (const stream of ['stdout', 'stderr'] as const) {
        const source = child[stream];
        if (!source) continue;
        // readline joins split lines, and the encoding keeps split characters intact.
        readline.createInterface({ input: source.setEncoding('utf8') }).on('line', (line) => handleLine(stream, line));
      }
      // Lines still queued in readline are delivered before this runs.
      child.on('close', (code) => setImmediate(() => void finish(code)));

      this.db.run(
        `UPDATE executions SET status = 'running', pid = ?, updated_at = ? WHERE id = ?`,
        child.pid ?? null,
        new Date().toISOString(),
        executionId
      );
      this.ensureRunnerRegistered();
      log('system', 'execution.starting', `Started in ${folder}`);
      this.activityService.recordEvent({
        workspaceId,
        projectId: project.id,
        taskId: task?.id ?? null,
        agentId: input.agentId ?? null,
        userId,
        eventType: 'execution.started',
        title: `Run started${task ? `: ${task.title}` : ''}`,
        description: folder,
        metadata: { executionId, providerId: input.providerId },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      await finish(null, message);
      throw err instanceof AppError
        ? err
        : new AppError(500, 'SPAWN_FAILED', `The CLI could not be started: ${redactSensitiveText(message)}`);
    }

    return this.getExecutionWithEvents(workspaceId, executionId).execution;
  }

  private checkCanStart(
    workspaceId: string,
    input: { projectId: string; taskId?: string | null; agentId?: string | null; workingDirectory?: string | null }
  ) {
    const project = this.projectRepo.findById(workspaceId, input.projectId);
    if (!project) throw new AppError(404, 'NOT_FOUND', 'Project not found in workspace.');
    if (input.agentId && !this.agentRepo.findById(workspaceId, input.agentId)) {
      throw new AppError(404, 'NOT_FOUND', 'Agent not found in workspace.');
    }
    const task = input.taskId ? this.taskRepo.findById(workspaceId, input.taskId) : undefined;
    if (input.taskId && (!task || task.project_id !== project.id)) {
      throw new AppError(404, 'NOT_FOUND', 'Task not found in this project.');
    }
    const rawFolder = input.workingDirectory || project.workspace_path;
    if (!rawFolder) {
      throw new AppError(400, 'INVALID_WORKSPACE_PATH', 'Choose the folder this project lives in first.');
    }
    const folder = validateWorkspaceDirectory(rawFolder);

    if (activeRuns.size >= MAX_CONCURRENT_EXECUTIONS) {
      throw new AppError(
        429,
        'TOO_MANY_EXECUTIONS',
        `${MAX_CONCURRENT_EXECUTIONS} runs are already in progress. Wait for one to finish or stop one.`
      );
    }
    const busy = (column: 'task_id' | 'agent_id', id: string): boolean =>
      Boolean(
        this.db.get(
          `SELECT id FROM executions WHERE workspace_id = ? AND ${column} = ? AND status IN ('queued', 'starting', 'running')`,
          workspaceId,
          id
        )
      );
    if (task && busy('task_id', task.id)) {
      throw new AppError(409, 'EXECUTION_ALREADY_RUNNING', 'A run is already in progress for this task.');
    }
    if (input.agentId && busy('agent_id', input.agentId)) {
      throw new AppError(409, 'AGENT_BUSY', 'This agent is already running.');
    }
    return { project, task, folder };
  }

  /**
   * After a run: frees the agent, releases its files, and moves the task on. A finished run goes to
   * review, because only a person (or the agent itself) can say the work is complete. A run that did
   * not finish leaves the task ready to be tried again.
   */
  private settleTask(row: ExecutionRow, status: ExecutionStatus, restore: TaskStatus | null = null): void {
    if (row.task_id) {
      if (row.agent_id) {
        this.fileClaimService.releaseWhere(row.workspace_id, { taskId: row.task_id, agentId: row.agent_id });
      }
      const task = this.taskRepo.findById(row.workspace_id, row.task_id);
      // Any other status means the agent already reported its own result.
      if (task?.status === 'In Progress') {
        const idle: TaskStatus = task.assigned_agent_id ? 'Claimed' : 'Ready';
        const next: TaskStatus =
          status === 'completed' && restore === null
            ? 'In Review'
            : restore === 'In Review' || restore === 'Blocked' || restore === 'In Progress'
              ? restore
              : idle;
        this.taskService.updateTask(row.workspace_id, row.task_id, {}, { status: next });
      }
    }
    if (row.agent_id) {
      this.agentRepo.updateAgent(row.workspace_id, row.agent_id, {
        status: 'Idle',
        currentTaskId: null,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  /** A key that lets the started CLI talk to DevRelay as its agent, for the length of this run. */
  private createRunKey(
    workspaceId: string,
    agentId: string,
    executionId: string,
    userId: string,
    timeoutSeconds: number
  ): string {
    const key = generateAgentApiKey();
    const now = Date.now();
    this.agentRepo.createApiKey({
      id: newId('key'),
      workspace_id: workspaceId,
      agent_id: agentId,
      name: executionId,
      key_prefix: key.keyPrefix,
      key_hash: key.keyHash,
      scopes: JSON.stringify([RUN_KEY_SCOPE]),
      last_used_at: null,
      expires_at: new Date(now + (timeoutSeconds + 60) * 1000).toISOString(),
      revoked_at: null,
      created_by: userId,
      created_at: new Date(now).toISOString(),
    });
    return key.rawKey;
  }

  private removeRunKeys(executionId: string): void {
    this.db.run('DELETE FROM agent_api_keys WHERE name = ? AND scopes = ?', executionId, JSON.stringify([RUN_KEY_SCOPE]));
  }

  private stopRun(run: ActiveRun, reason: 'cancelled' | 'timed_out'): void {
    run.stopReason ??= reason;
    if (run.child) killProcessTree(run.child);
  }

  /** Stops a run and waits for it to end. */
  public async cancelExecution(workspaceId: string, executionId: string): Promise<ExecutionDTO> {
    const { execution } = this.getExecutionWithEvents(workspaceId, executionId);
    if (!ACTIVE_STATUSES.includes(execution.status)) {
      throw new AppError(409, 'CONFLICT', 'This run has already ended.');
    }
    const run = activeRuns.get(executionId);
    if (run) {
      this.stopRun(run, 'cancelled');
      await settleWithin(run.finished, 8000);
    }
    return this.getExecutionWithEvents(workspaceId, executionId).execution;
  }

  /** Stops every run, or those of one workspace, and waits for them to end. */
  public async shutdownAllExecutions(workspaceId?: string): Promise<number> {
    const runs = [...activeRuns.values()].filter((run) => !workspaceId || run.workspaceId === workspaceId);
    for (const run of runs) this.stopRun(run, 'cancelled');
    await settleWithin(Promise.all(runs.map((run) => run.finished)), 8000);
    return runs.length;
  }

  public async waitForAllExecutions(): Promise<void> {
    while (activeRuns.size > 0) {
      await Promise.all([...activeRuns.values()].map((run) => run.finished));
    }
  }
}

const RUN_OUTCOME: Partial<Record<ExecutionStatus, string>> = {
  completed: 'finished',
  failed: 'failed',
  cancelled: 'stopped',
  timed_out: 'ran out of time',
};

// On Windows, Codex is told its sandbox is read-only and sometimes gives up without asking for more.
const CODEX_PERMISSIONS = `

## Permissions
You may change files and run commands. The sandbox may describe the filesystem as read-only. That is only the starting state: request escalated permissions for the command that writes, and an automatic reviewer answers at once. Do not give up before you have made that request.`;

const IDLE_MESSAGE =
  'Codex ended without running a command or changing a file, so the task was not done. Its reply is under Result. Run it again, or choose "Only read and answer" if you only want an answer.';

function refusedMessage(denied: Set<string>, mode: ExecutionPermissions['mode']): string {
  const what = [...denied].map((action) => (action === 'command' ? 'run a command' : `use "${action}"`)).join(' and ');
  const next =
    mode === 'auto'
      ? 'The tool decided this was not safe. Reword the task, or do that step yourself.'
      : 'Run it again and choose "Change files and run commands".';
  return `Nothing was done: the agent needed to ${what}, which this run did not allow. ${next}`;
}

function lastLine(text: string): string {
  return text.trim().split(/\r?\n/).pop() ?? '';
}

async function settleWithin(work: Promise<unknown>, limitMs: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([work, new Promise((resolve) => (timer = setTimeout(resolve, limitMs)))]);
  clearTimeout(timer);
}
