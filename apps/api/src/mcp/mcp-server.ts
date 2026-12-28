import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { AppDatabase } from '../db/database';
import { APP_VERSION } from '../config';
import { TaskService } from '../services/task-service';
import { FileClaimService } from '../services/file-claim-service';
import { CoordinationService } from '../services/coordination-service';
import { AgentService } from '../services/agent-service';
import { ProjectRepository, mapProjectRow } from '../repositories/project-repository';
import { TaskRepository } from '../repositories/task-repository';
import { ProviderRegistryService, redactSensitiveText, runProcessCapture } from '../providers/provider-registry';
import { isValidTaskStatusTransition, ProviderId, TaskStatusEnum } from '../validation/schemas';
import { newId } from '../utils/crypto';
import { AppError } from '../utils/errors';
import { redactObject } from '../utils/logger';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const DEVRELAY_MCP_TOOLS: McpToolDefinition[] = [
  {
    name: 'get_task_context',
    description: 'Retrieve full task details, acceptance criteria, instructions, dependencies, comments, active file claims, and handoffs.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string', description: 'Task ID to inspect' },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'get_project_context',
    description: 'Retrieve project metadata, resolved workspace path, tasks, agents, and active file claims.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string', description: 'Project ID to inspect' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'get_assigned_tasks',
    description: 'List the tasks assigned to you, and the unassigned tasks that are ready to start.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        status: { type: 'string' },
      },
    },
  },
  {
    name: 'update_task_status',
    description: 'Transition a task status (e.g., Claimed, In Progress, Blocked, In Review, Completed) with an optional note.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        status: { type: 'string', enum: ['Backlog', 'Ready', 'Claimed', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled'] },
        note: { type: 'string' },
      },
      required: ['taskId', 'status'],
    },
  },
  {
    name: 'claim_file',
    description: 'Atomically request an exclusive file claim before modifying a project file.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        taskId: { type: 'string' },
        path: { type: 'string', description: 'Relative repository file path (e.g. src/api/users.ts)' },
        reason: { type: 'string' },
        leaseSeconds: { type: 'number' },
      },
      required: ['projectId', 'path'],
    },
  },
  {
    name: 'renew_file_claim',
    description: 'Extend the lease duration of an active file claim.',
    inputSchema: {
      type: 'object',
      properties: {
        claimId: { type: 'string' },
        leaseSeconds: { type: 'number' },
      },
      required: ['claimId'],
    },
  },
  {
    name: 'release_file_claim',
    description: 'Release an active file claim after completing edits.',
    inputSchema: {
      type: 'object',
      properties: {
        claimId: { type: 'string' },
      },
      required: ['claimId'],
    },
  },
  {
    name: 'get_active_file_claims',
    description: 'List all currently active exclusive file claims in a workspace or project.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
      },
    },
  },
  {
    name: 'send_agent_message',
    description: 'Send a direct, broadcast, or task-scoped coordination message to another agent or developer.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        taskId: { type: 'string' },
        recipientAgentId: { type: 'string' },
        messageType: { type: 'string', enum: ['direct', 'broadcast', 'task'] },
        content: { type: 'string' },
      },
      required: ['content'],
    },
  },
  {
    name: 'get_agent_messages',
    description: 'Read recent messages sent to you or to everyone, and mark them as read.',
    inputSchema: {
      type: 'object',
      properties: {
        projectId: { type: 'string' },
        taskId: { type: 'string' },
      },
    },
  },
  {
    name: 'create_handoff',
    description: 'Create a structured context handoff package for another agent or developer.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        toAgentId: { type: 'string' },
        summary: { type: 'string' },
        workCompleted: { type: 'string' },
        filesModified: { type: 'array', items: { type: 'string' } },
        remainingWork: { type: 'string' },
        implementationDecisions: { type: 'string' },
        knownIssues: { type: 'string' },
      },
      required: ['taskId', 'summary', 'workCompleted'],
    },
  },
  {
    name: 'submit_task_completion',
    description: 'Mark a task as Completed, record a completion summary comment, and release active file claims for the task.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        summary: { type: 'string' },
        filesModified: { type: 'array', items: { type: 'string' } },
      },
      required: ['taskId', 'summary'],
    },
  },
  {
    name: 'report_blocker',
    description: 'Transition a task to Blocked, broadcast a blocker alert message, and record the blocker reason.',
    inputSchema: {
      type: 'object',
      properties: {
        taskId: { type: 'string' },
        blockerDescription: { type: 'string' },
      },
      required: ['taskId', 'blockerDescription'],
    },
  },
];

export interface McpActorContext {
  workspaceId: string;
  agentId?: string | null;
  /** Set when a signed-in person tries a tool from the DevRelay window. */
  userId?: string | null;
}

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];

const id = z.string().trim().min(1).max(200);
const optionalId = id.nullish();
const text = (max: number) => z.string().trim().min(1).max(max);
const lease = z.number().int().min(10).max(86400).optional();
const files = z.array(z.string().trim().min(1).max(512)).max(200).optional();

const TOOL_ARGS = {
  get_task_context: z.object({ taskId: id }),
  get_project_context: z.object({ projectId: id }),
  get_assigned_tasks: z.object({ projectId: optionalId, agentId: optionalId, status: TaskStatusEnum.nullish() }),
  update_task_status: z.object({ taskId: id, status: TaskStatusEnum, note: text(4000).optional() }),
  claim_file: z.object({
    projectId: id,
    path: text(512),
    taskId: optionalId,
    reason: z.string().trim().max(500).optional(),
    leaseSeconds: lease,
  }),
  renew_file_claim: z.object({ claimId: id, leaseSeconds: lease }),
  release_file_claim: z.object({ claimId: id }),
  get_active_file_claims: z.object({ projectId: optionalId }),
  send_agent_message: z.object({
    projectId: optionalId,
    taskId: optionalId,
    recipientAgentId: optionalId,
    messageType: z.enum(['direct', 'broadcast', 'task']).optional(),
    content: text(8000),
  }),
  get_agent_messages: z.object({ projectId: optionalId, taskId: optionalId }),
  create_handoff: z.object({
    taskId: id,
    toAgentId: optionalId,
    summary: text(1000),
    workCompleted: text(8000),
    filesModified: files,
    remainingWork: z.string().max(8000).optional(),
    implementationDecisions: z.string().max(8000).optional(),
    knownIssues: z.string().max(8000).optional(),
  }),
  submit_task_completion: z.object({ taskId: id, summary: text(4000), filesModified: files }),
  report_blocker: z.object({ taskId: id, blockerDescription: text(4000) }),
};
type ToolName = keyof typeof TOOL_ARGS;
type ToolArgs<T extends ToolName> = z.infer<(typeof TOOL_ARGS)[T]>;

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export class DevRelayMcpServer {
  private readonly taskService: TaskService;
  private readonly fileClaimService: FileClaimService;
  private readonly coordService: CoordinationService;
  private readonly agentService: AgentService;
  private readonly projectRepo: ProjectRepository;
  private readonly taskRepo: TaskRepository;
  private readonly providerRegistry: ProviderRegistryService;

  constructor(private readonly db: AppDatabase) {
    this.taskService = new TaskService(db);
    this.fileClaimService = new FileClaimService(db);
    this.coordService = new CoordinationService(db);
    this.agentService = new AgentService(db);
    this.projectRepo = new ProjectRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.providerRegistry = new ProviderRegistryService(db);
  }

  /** Every MCP client identifies itself with an agent's API key, even on this computer. */
  public resolveActor(rawKey: string | undefined): McpActorContext {
    if (!rawKey) {
      throw new AppError(401, 'UNAUTHORIZED', "Send an agent's API key as \"Authorization: Bearer dvr_live_...\".");
    }
    const { keyRow, agentRow } = this.agentService.verifyApiKey(rawKey);
    if (!agentRow) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This key is not linked to an agent yet. Create a key for an agent, or register one with POST /api/agent/register.'
      );
    }
    this.agentService.requireActiveWorkspace(keyRow.workspace_id);
    // Agents that connect from outside are online as long as they keep calling.
    if (!agentRow.provider_id) this.agentService.recordHeartbeat(agentRow, {});
    return { workspaceId: keyRow.workspace_id, agentId: agentRow.id };
  }

  public executeTool(
    toolName: string,
    rawArgs: Record<string, unknown>,
    actor: McpActorContext
  ): Record<string, unknown> {
    if (rawArgs.workspaceId && String(rawArgs.workspaceId) !== actor.workspaceId) {
      throw new AppError(403, 'FORBIDDEN', 'Cross-workspace access is not permitted for this MCP session.');
    }
    const named = (['senderAgentId', 'fromAgentId', 'agentId'] as const)
      .map((field) => rawArgs[field])
      .filter((value): value is string => typeof value === 'string' && value !== '');
    if (!actor.userId && named.some((agentId) => agentId !== actor.agentId)) {
      throw new AppError(403, 'FORBIDDEN', 'Cannot impersonate another agent in an agent-bound MCP session.');
    }
    const agentId = actor.agentId ?? named[0] ?? null;

    try {
      if (!Object.hasOwn(TOOL_ARGS, toolName)) {
        throw new AppError(400, 'UNKNOWN_MCP_TOOL', `Unknown MCP tool: ${toolName}`);
      }
      const name = toolName as ToolName;
      const parsed = TOOL_ARGS[name].safeParse(rawArgs);
      if (!parsed.success) {
        const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`);
        throw new AppError(400, 'INVALID_INPUT', problems.join('; '));
      }
      const result = this.run(name, parsed.data, actor.workspaceId, agentId);
      this.recordAudit(actor.workspaceId, agentId, toolName, rawArgs, JSON.stringify(redactObject(result)), 'success');
      return result;
    } catch (err) {
      this.recordAudit(
        actor.workspaceId,
        agentId,
        toolName,
        rawArgs,
        err instanceof Error ? err.message : String(err),
        'error'
      );
      throw err;
    }
  }

  private run(name: ToolName, input: unknown, workspaceId: string, agentId: string | null): Record<string, unknown> {
    const args = <T extends ToolName>(_tool: T): ToolArgs<T> => input as ToolArgs<T>;
    const self = (): string => {
      if (!agentId) throw new AppError(400, 'INVALID_INPUT', 'Choose which agent is making this call.');
      return agentId;
    };

    switch (name) {
      case 'get_task_context':
        return this.taskService.getTaskWithContext(workspaceId, args(name).taskId, { agentId: self() });

      case 'get_project_context': {
        const { projectId } = args(name);
        const project = this.projectRepo.findById(workspaceId, projectId);
        if (!project) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
        return {
          project: mapProjectRow(project),
          tasks: this.taskService.listTasks(workspaceId, { agentId: self() }, { projectId }),
          activeClaims: this.fileClaimService.listClaims(workspaceId, { agentId: self() }, { projectId, status: 'active' }),
        };
      }

      case 'get_assigned_tasks': {
        const { projectId, status } = args(name);
        const filters = { projectId: projectId ?? undefined, status: status ?? undefined };
        const actor = { agentId: self() };
        return {
          tasks: this.taskService.listTasks(workspaceId, actor, { ...filters, assignedAgentId: self() }),
          available: this.taskService
            .listTasks(workspaceId, actor, { projectId: filters.projectId, status: 'Ready' })
            .filter((task) => !task.assignedAgentId && !task.isBlockedByDependencies),
        };
      }

      case 'update_task_status': {
        const { taskId, status, note } = args(name);
        return { task: this.taskService.transitionStatus(workspaceId, taskId, { agentId: self() }, status, note) };
      }

      case 'claim_file':
        return this.fileClaimService.claimFile(workspaceId, self(), args(name));

      case 'renew_file_claim': {
        const { claimId, leaseSeconds } = args(name);
        return { claim: this.fileClaimService.renewClaim(workspaceId, claimId, { agentId: self() }, leaseSeconds) };
      }

      case 'release_file_claim':
        return { claim: this.fileClaimService.releaseClaim(workspaceId, args(name).claimId, { agentId: self() }) };

      case 'get_active_file_claims':
        return {
          claims: this.fileClaimService.listClaims(
            workspaceId,
            { agentId: self() },
            { projectId: args(name).projectId ?? undefined, status: 'active' }
          ),
        };

      case 'send_agent_message':
        return { message: this.coordService.sendMessage(workspaceId, { agentId: self() }, args(name)) };

      case 'get_agent_messages': {
        const { projectId, taskId } = args(name);
        const reader = { agentId: self() };
        const messages = this.coordService.listMessages(workspaceId, reader, {
          projectId: projectId ?? undefined,
          taskId: taskId ?? undefined,
          limit: 30,
        });
        // Reading them through the tool is what marks an agent's messages as read.
        for (const message of messages) {
          if (!message.isRead) this.coordService.markMessageRead(workspaceId, message.id, reader);
        }
        return { messages };
      }

      case 'create_handoff': {
        const { taskId, ...handoff } = args(name);
        return { handoff: this.coordService.createHandoff(workspaceId, taskId, self(), handoff) };
      }

      case 'submit_task_completion': {
        const { taskId, summary, filesModified } = args(name);
        const actor = { agentId: self() };
        const current = this.taskRepo.findById(workspaceId, taskId);
        if (!current) throw new AppError(404, 'NOT_FOUND', 'Task not found in workspace.');
        if (!isValidTaskStatusTransition(current.status, 'Completed')) {
          this.taskService.transitionStatus(workspaceId, taskId, actor, 'In Progress');
        }
        const note = filesModified?.length ? `${summary}\nChanged files: ${filesModified.join(', ')}` : summary;
        return {
          task: this.taskService.transitionStatus(workspaceId, taskId, actor, 'Completed', note),
          completed: true,
        };
      }

      case 'report_blocker': {
        const { taskId, blockerDescription } = args(name);
        const actor = { agentId: self() };
        const task = this.taskService.transitionStatus(workspaceId, taskId, actor, 'Blocked', blockerDescription);
        this.coordService.sendMessage(workspaceId, actor, {
          projectId: task.projectId,
          taskId,
          content: `"${task.title}" is blocked: ${blockerDescription}`,
        });
        return { task, blocked: true };
      }
    }
  }

  /** Answers one JSON-RPC message. Notifications have no id and get no answer. */
  public handleJsonRpcRequest(body: JsonRpcRequest, actor: McpActorContext): Record<string, unknown> | null {
    if (!body || typeof body !== 'object' || typeof body.method !== 'string') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid request' } };
    }
    if (body.id === undefined || body.id === null) return null;
    const reply = (result: Record<string, unknown>) => ({ jsonrpc: '2.0', id: body.id, result });
    const params = body.params ?? {};

    switch (body.method) {
      case 'initialize': {
        const requested = String(params.protocolVersion ?? '');
        return reply({
          protocolVersion: PROTOCOL_VERSIONS.includes(requested) ? requested : PROTOCOL_VERSIONS[0],
          serverInfo: { name: 'devrelay-mcp-server', version: APP_VERSION },
          capabilities: { tools: { listChanged: false } },
          instructions:
            'Claim a file before you edit it, respect files other agents hold, and hand over or complete the task when you stop.',
        });
      }
      case 'ping':
        return reply({});
      case 'tools/list':
        return reply({ tools: DEVRELAY_MCP_TOOLS });
      case 'tools/call': {
        const toolArgs =
          params.arguments && typeof params.arguments === 'object' ? (params.arguments as Record<string, unknown>) : {};
        try {
          const output = this.executeTool(String(params.name ?? ''), toolArgs, actor);
          return reply({ content: [{ type: 'text', text: JSON.stringify(output, null, 2) }], isError: false });
        } catch (err) {
          const error =
            err instanceof AppError
              ? { error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) }
              : { error: 'DevRelay could not finish this call.' };
          return reply({ content: [{ type: 'text', text: JSON.stringify(error) }], isError: true });
        }
      }
      default:
        return { jsonrpc: '2.0', id: body.id, error: { code: -32601, message: `Method not found: ${body.method}` } };
    }
  }

  /** Adds DevRelay to a CLI's own MCP settings, so the CLI can act as the chosen agent. */
  public async registerWithProviderCli(
    workspaceId: string,
    userId: string,
    providerId: ProviderId,
    agentId: string,
    serverUrl: string
  ): Promise<{ registered: true; providerId: ProviderId; message: string; command: string; backupPath: string | null }> {
    const executable = await this.providerRegistry.requireExecutable(providerId);
    const configPath =
      providerId === 'google-antigravity-cli'
        ? path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json')
        : path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'config.toml');
    let backupPath: string | null = null;
    if (fs.existsSync(configPath)) {
      backupPath = `${configPath}.devrelay-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`;
      fs.copyFileSync(configPath, backupPath);
    }

    const { apiKey, rawApiKey } = this.agentService.createApiKey(workspaceId, userId, {
      name: providerId === 'google-antigravity-cli' ? 'Antigravity CLI' : 'Codex CLI',
      agentId,
    });
    // Codex reads the key from the environment, which DevRelay sets for each run it starts.
    const args =
      providerId === 'google-antigravity-cli'
        ? ['mcp', 'add', '--type', 'http', '--header', `Authorization: Bearer ${rawApiKey}`, 'devrelay', serverUrl]
        : ['mcp', 'add', 'devrelay', '--url', serverUrl, '--bearer-token-env-var', 'DEVRELAY_AGENT_API_KEY'];
    const result = await runProcessCapture(executable, args, { timeoutMs: 15_000 });
    if (result.exitCode !== 0 || providerId === 'openai-codex-cli') {
      this.agentService.revokeApiKey(workspaceId, apiKey.id, userId);
    }
    if (result.exitCode !== 0) {
      throw new AppError(
        502,
        'MCP_REGISTER_FAILED',
        `The CLI refused the change: ${(result.stderr || result.stdout || result.error || 'no reason given').trim().slice(0, 500)}`
      );
    }

    await this.providerRegistry.detectAndVerifyProvider(providerId);
    return {
      registered: true,
      providerId,
      message:
        providerId === 'google-antigravity-cli'
          ? `Antigravity can now use DevRelay as ${apiKey.agentDisplayName ?? 'this agent'}.`
          : 'Codex can now use DevRelay in the runs you start here.',
      command: `${path.basename(executable)} ${args.map((arg) => arg.replace(rawApiKey, '<key>')).join(' ')}`,
      backupPath,
    };
  }

  public listAuditLogs(workspaceId: string, limit = 40) {
    return this.db
      .all<{
        id: string;
        workspace_id: string;
        agent_id: string | null;
        agent_name: string | null;
        tool_name: string;
        arguments_json: string;
        result_summary: string;
        status: 'success' | 'error';
        created_at: string;
      }>(
        `SELECT l.*, a.display_name AS agent_name FROM mcp_audit_logs l
         LEFT JOIN agents a ON a.id = l.agent_id
         WHERE l.workspace_id = ? ORDER BY l.created_at DESC, l.rowid DESC LIMIT ?`,
        workspaceId,
        limit
      )
      .map((row) => ({
        id: row.id,
        workspaceId: row.workspace_id,
        agentId: row.agent_id,
        agentName: row.agent_name,
        toolName: row.tool_name,
        arguments: JSON.parse(row.arguments_json || '{}') as Record<string, unknown>,
        resultSummary: row.result_summary,
        status: row.status,
        createdAt: row.created_at,
      }));
  }

  private recordAudit(
    workspaceId: string,
    agentId: string | null,
    toolName: string,
    args: Record<string, unknown>,
    summary: string,
    status: 'success' | 'error'
  ): void {
    // An id that belongs to no agent must not stop the refusal itself from being logged.
    const known = agentId && this.db.get('SELECT 1 FROM agents WHERE id = ?', agentId) ? agentId : null;
    const argsJson = redactSensitiveText(JSON.stringify(redactObject(args)));
    this.db.run(
      `INSERT INTO mcp_audit_logs (id, workspace_id, agent_id, tool_name, arguments_json, result_summary, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      newId('mcp'),
      workspaceId,
      known,
      toolName.slice(0, 100),
      argsJson.length > 10_000 ? JSON.stringify({ note: 'Too long to keep.' }) : argsJson,
      redactSensitiveText(summary).slice(0, 500),
      status,
      new Date().toISOString()
    );
  }
}
