import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AppDatabase } from '../db/database';
import { TaskService } from '../services/task-service';
import { ProjectService } from '../services/project-service';
import { FileClaimService } from '../services/file-claim-service';
import { CoordinationService } from '../services/coordination-service';
import { AgentService } from '../services/agent-service';
import { ActivityService } from '../services/activity-service';
import { ProjectRepository, mapProjectRow } from '../repositories/project-repository';
import { TaskRepository } from '../repositories/task-repository';
import { FileClaimRepository, mapFileClaimRow } from '../repositories/file-claim-repository';
import { CoordinationRepository, mapMessageRow } from '../repositories/coordination-repository';
import { ProviderRegistryService, redactSensitiveText, runProcessCapture } from '../providers/provider-registry';
import { ProviderId, TaskStatusEnum } from '../validation/schemas';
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
        workspaceId: { type: 'string', description: 'Workspace ID (optional if authenticated as agent)' },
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
        workspaceId: { type: 'string' },
        projectId: { type: 'string', description: 'Project ID to inspect' },
      },
      required: ['projectId'],
    },
  },
  {
    name: 'get_assigned_tasks',
    description: 'List tasks assigned to an agent or available in the workspace/project.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        projectId: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        taskId: { type: 'string' },
        status: { type: 'string', enum: ['Backlog', 'Ready', 'Claimed', 'In Progress', 'Blocked', 'In Review', 'Completed', 'Cancelled'] },
        note: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        projectId: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        claimId: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        claimId: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        projectId: { type: 'string' },
        taskId: { type: 'string' },
        senderAgentId: { type: 'string' },
        recipientAgentId: { type: 'string' },
        messageType: { type: 'string', enum: ['direct', 'broadcast', 'task'] },
        content: { type: 'string' },
      },
      required: ['content'],
    },
  },
  {
    name: 'get_agent_messages',
    description: 'Retrieve recent messages for the workspace, project, task, or recipient agent.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        projectId: { type: 'string' },
        taskId: { type: 'string' },
        agentId: { type: 'string' },
      },
    },
  },
  {
    name: 'create_handoff',
    description: 'Create a structured context handoff package for another agent or developer.',
    inputSchema: {
      type: 'object',
      properties: {
        workspaceId: { type: 'string' },
        taskId: { type: 'string' },
        fromAgentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        taskId: { type: 'string' },
        agentId: { type: 'string' },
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
        workspaceId: { type: 'string' },
        taskId: { type: 'string' },
        agentId: { type: 'string' },
        blockerDescription: { type: 'string' },
      },
      required: ['taskId', 'blockerDescription'],
    },
  },
];

export interface McpActorContext {
  workspaceId: string;
  agentId?: string | null;
  userId?: string | null;
}

export class DevRelayMcpServer {
  private readonly taskService: TaskService;
  private readonly projectService: ProjectService;
  private readonly fileClaimService: FileClaimService;
  private readonly coordService: CoordinationService;
  private readonly agentService: AgentService;
  private readonly activityService: ActivityService;
  private readonly projectRepo: ProjectRepository;
  private readonly taskRepo: TaskRepository;
  private readonly fileClaimRepo: FileClaimRepository;
  private readonly coordRepo: CoordinationRepository;
  private readonly providerRegistry: ProviderRegistryService;

  constructor(private readonly db: AppDatabase) {
    this.taskService = new TaskService(db);
    this.projectService = new ProjectService(db);
    this.fileClaimService = new FileClaimService(db);
    this.coordService = new CoordinationService(db);
    this.agentService = new AgentService(db);
    this.activityService = new ActivityService(db);
    this.projectRepo = new ProjectRepository(db);
    this.taskRepo = new TaskRepository(db);
    this.fileClaimRepo = new FileClaimRepository(db);
    this.coordRepo = new CoordinationRepository(db);
    this.providerRegistry = new ProviderRegistryService(db);
  }

  public resolveActorFromHeaders(headers: Record<string, string | string[] | undefined>, fallbackWorkspaceId?: string): McpActorContext {
    const rawAgentKey =
      (typeof headers['x-agent-api-key'] === 'string' ? headers['x-agent-api-key'] : undefined) ||
      (typeof headers.authorization === 'string' && headers.authorization.startsWith('Bearer dvr_')
        ? headers.authorization.slice('Bearer '.length).trim()
        : undefined);

    if (rawAgentKey) {
      const { keyRow, agentRow } = this.agentService.verifyApiKey(rawAgentKey);
      return {
        workspaceId: keyRow.workspace_id,
        agentId: agentRow?.id ?? keyRow.agent_id ?? null,
      };
    }

    if (fallbackWorkspaceId) {
      return { workspaceId: fallbackWorkspaceId };
    }

    // Default to first active workspace for local desktop MCP bridge
    const firstWs = this.db.get<{ id: string }>(
      `SELECT id FROM workspaces WHERE status = 'active' ORDER BY is_demo ASC, created_at ASC LIMIT 1`
    );
    if (!firstWs) {
      throw new AppError(401, 'MCP_NO_WORKSPACE', 'No active workspace found for MCP request.');
    }
    return { workspaceId: firstWs.id };
  }

  public executeTool(
    toolName: string,
    rawArgs: Record<string, unknown>,
    actorContext: McpActorContext
  ): Record<string, unknown> {
    if (
      rawArgs.workspaceId &&
      String(rawArgs.workspaceId) !== actorContext.workspaceId
    ) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Cross-workspace access is not permitted for this MCP session.'
      );
    }

    if (actorContext.agentId && !actorContext.userId) {
      for (const field of ['agentId', 'senderAgentId', 'fromAgentId'] as const) {
        if (rawArgs[field] && String(rawArgs[field]) !== actorContext.agentId) {
          throw new AppError(
            403,
            'FORBIDDEN',
            `Cannot impersonate another agent via ${field} in an agent-bound MCP session.`
          );
        }
      }
    }

    const workspaceId = actorContext.workspaceId;
    const agentId = (rawArgs.agentId ? String(rawArgs.agentId) : actorContext.agentId) ?? undefined;
    const nowIso = new Date().toISOString();

    try {
      let result: Record<string, unknown>;

      switch (toolName) {
        case 'get_task_context': {
          const taskId = String(rawArgs.taskId || '');
          if (!taskId) throw new AppError(400, 'INVALID_INPUT', 'taskId is required.');
          result = this.taskService.getTaskWithContext(workspaceId, taskId, { agentId });
          break;
        }

        case 'get_project_context': {
          const projectId = String(rawArgs.projectId || '');
          if (!projectId) throw new AppError(400, 'INVALID_INPUT', 'projectId is required.');
          const projRow = this.projectRepo.findById(workspaceId, projectId);
          if (!projRow) throw new AppError(404, 'NOT_FOUND', 'Project not found.');
          const project = mapProjectRow(projRow);
          const tasks = this.taskRepo
            .listByWorkspace(workspaceId, { projectId })
            .map((t) => this.taskRepo.hydrateTaskDTO(t));
          const activeClaims = this.fileClaimRepo
            .listByWorkspace(workspaceId, { projectId, status: 'active' })
            .map(mapFileClaimRow);
          result = { project, tasks, activeClaims };
          break;
        }

        case 'get_assigned_tasks': {
          const tasks = this.taskRepo
            .listByWorkspace(workspaceId, {
              projectId: rawArgs.projectId ? String(rawArgs.projectId) : undefined,
              assignedAgentId: agentId,
              status: rawArgs.status ? String(rawArgs.status) : undefined,
            })
            .map((t) => this.taskRepo.hydrateTaskDTO(t));
          result = { tasks };
          break;
        }

        case 'update_task_status': {
          const taskId = String(rawArgs.taskId || '');
          const status = TaskStatusEnum.parse(rawArgs.status);
          const note = rawArgs.note ? String(rawArgs.note) : undefined;
          const updated = this.taskService.transitionStatus(
            workspaceId,
            taskId,
            { agentId },
            status,
            note
          );
          result = { task: updated };
          break;
        }

        case 'claim_file': {
          const projectId = String(rawArgs.projectId || '');
          const filePath = String(rawArgs.path || rawArgs.filePath || '');
          const claimActorAgentId = agentId || this.getDefaultAgentId(workspaceId);
          const claimed = this.fileClaimService.claimFile(
            workspaceId,
            claimActorAgentId,
            {
              projectId,
              path: filePath,
              taskId: rawArgs.taskId ? String(rawArgs.taskId) : null,
              reason: rawArgs.reason
                ? String(rawArgs.reason)
                : rawArgs.intent
                  ? String(rawArgs.intent)
                  : 'Claimed via DevRelay MCP tool',
              leaseSeconds: typeof rawArgs.leaseSeconds === 'number' ? rawArgs.leaseSeconds : 1800,
              actorUserId: actorContext.userId ?? undefined,
            }
          );
          result = claimed;
          break;
        }

        case 'renew_file_claim': {
          const claimId = String(rawArgs.claimId || '');
          const claimActorAgentId = agentId || this.getDefaultAgentId(workspaceId);
          const renewed = this.fileClaimService.renewClaim(
            workspaceId,
            claimId,
            { agentId: claimActorAgentId },
            typeof rawArgs.leaseSeconds === 'number' ? rawArgs.leaseSeconds : undefined
          );
          result = { claim: renewed };
          break;
        }

        case 'release_file_claim': {
          const claimId = String(rawArgs.claimId || '');
          const claimActorAgentId = agentId || this.getDefaultAgentId(workspaceId);
          const released = this.fileClaimService.releaseClaim(workspaceId, claimId, {
            agentId: claimActorAgentId,
          });
          result = { claim: released };
          break;
        }

        case 'get_active_file_claims': {
          const claims = this.fileClaimRepo
            .listByWorkspace(workspaceId, {
              projectId: rawArgs.projectId ? String(rawArgs.projectId) : undefined,
              status: 'active',
            })
            .map(mapFileClaimRow);
          result = { claims };
          break;
        }

        case 'send_agent_message': {
          const senderAgentId =
            (rawArgs.senderAgentId ? String(rawArgs.senderAgentId) : agentId) ||
            this.getDefaultAgentId(workspaceId);
          const msg = this.coordService.sendMessage(
            workspaceId,
            { agentId: senderAgentId },
            {
              projectId: rawArgs.projectId ? String(rawArgs.projectId) : null,
              taskId: rawArgs.taskId ? String(rawArgs.taskId) : null,
              recipientAgentId: rawArgs.recipientAgentId ? String(rawArgs.recipientAgentId) : null,
              messageType:
                rawArgs.messageType === 'broadcast' || rawArgs.messageType === 'task'
                  ? rawArgs.messageType
                  : 'direct',
              content: String(rawArgs.content || rawArgs.body || ''),
            }
          );
          result = { message: msg };
          break;
        }

        case 'get_agent_messages': {
          const messages = this.coordRepo
            .listMessages(workspaceId, {
              projectId: rawArgs.projectId ? String(rawArgs.projectId) : undefined,
              taskId: rawArgs.taskId ? String(rawArgs.taskId) : undefined,
              agentId,
              limit: 30,
            })
            .map(mapMessageRow);
          result = { messages };
          break;
        }

        case 'create_handoff': {
          const taskId = String(rawArgs.taskId || '');
          const fromAgentId =
            (rawArgs.fromAgentId ? String(rawArgs.fromAgentId) : agentId) ||
            this.getDefaultAgentId(workspaceId);
          const handoff = this.coordService.createHandoff(
            workspaceId,
            taskId,
            fromAgentId,
            {
              toAgentId: rawArgs.toAgentId ? String(rawArgs.toAgentId) : null,
              summary: String(rawArgs.summary || ''),
              workCompleted: String(rawArgs.workCompleted || ''),
              filesModified: Array.isArray(rawArgs.filesModified)
                ? rawArgs.filesModified.map(String)
                : [],
              remainingWork: rawArgs.remainingWork ? String(rawArgs.remainingWork) : '',
              implementationDecisions: rawArgs.implementationDecisions
                ? String(rawArgs.implementationDecisions)
                : '',
              knownIssues: rawArgs.knownIssues ? String(rawArgs.knownIssues) : '',
            }
          );
          result = { handoff };
          break;
        }

        case 'submit_task_completion': {
          const taskId = String(rawArgs.taskId || '');
          const summary = String(
            rawArgs.summary || rawArgs.completionSummary || 'Task completed via MCP'
          );
          const filesModified = Array.isArray(rawArgs.filesModified)
            ? rawArgs.filesModified.map(String)
            : [];
          const currentTask = this.taskRepo.findById(workspaceId, taskId);
          if (currentTask && (currentTask.status === 'Backlog' || currentTask.status === 'Ready')) {
            this.taskService.transitionStatus(
              workspaceId,
              taskId,
              { agentId },
              'In Progress',
              'Started via MCP task completion flow'
            );
          }
          const updated = this.taskService.transitionStatus(
            workspaceId,
            taskId,
            { agentId },
            'Completed',
            `${summary}${filesModified.length > 0 ? ` (Files: ${filesModified.join(', ')})` : ''}`
          );
          if (agentId) {
            const claims = this.fileClaimRepo.listByWorkspace(workspaceId, {
              agentId,
              status: 'active',
            });
            for (const c of claims) {
              if (c.task_id === taskId) {
                try {
                  this.fileClaimService.releaseClaim(workspaceId, c.id, { agentId });
                } catch {
                  // ignore
                }
              }
            }
          }
          result = { task: updated, completed: true };
          break;
        }

        case 'report_blocker': {
          const taskId = String(rawArgs.taskId || '');
          const blockerDescription = String(rawArgs.blockerDescription || 'Blocker reported');
          const updated = this.taskService.transitionStatus(
            workspaceId,
            taskId,
            { agentId },
            'Blocked',
            `BLOCKER: ${blockerDescription}`
          );
          const senderAgentId = agentId || this.getDefaultAgentId(workspaceId);
          this.coordService.sendMessage(
            workspaceId,
            { agentId: senderAgentId },
            {
              projectId: updated.projectId,
              taskId,
              messageType: 'broadcast',
              content: `[BLOCKER REPORTED on "${updated.title}"] ${blockerDescription}`,
            }
          );
          result = { task: updated, blocked: true };
          break;
        }

        default:
          throw new AppError(400, 'UNKNOWN_MCP_TOOL', `Unknown MCP tool: ${toolName}`);
      }

      this.recordMcpAuditLog({
        workspaceId,
        agentId: agentId ?? null,
        toolName,
        argumentsJson: JSON.stringify(redactObject(rawArgs)),
        resultSummary: JSON.stringify(redactObject(result)).slice(0, 500),
        status: 'success',
        createdAt: nowIso,
      });

      return result;
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.recordMcpAuditLog({
        workspaceId,
        agentId: agentId ?? null,
        toolName,
        argumentsJson: JSON.stringify(redactObject(rawArgs)),
        resultSummary: errMsg,
        status: 'error',
        createdAt: nowIso,
      });
      throw err;
    }
  }

  public handleJsonRpcRequest(
    rpcBody: {
      jsonrpc?: string;
      id?: string | number | null;
      method?: string;
      params?: Record<string, unknown>;
    },
    actorContext: McpActorContext
  ): Record<string, unknown> {
    const id = rpcBody.id ?? null;
    const method = rpcBody.method || '';
    const params = rpcBody.params || {};

    try {
      if (method === 'initialize') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2025-03-26',
            serverInfo: {
              name: 'devrelay-mcp-server',
              version: '2.0.0',
            },
            capabilities: {
              tools: { listChanged: false },
            },
          },
        };
      }

      if (method === 'notifications/initialized' || method === 'ping') {
        return {
          jsonrpc: '2.0',
          id,
          result: {},
        };
      }

      if (method === 'tools/list') {
        return {
          jsonrpc: '2.0',
          id,
          result: {
            tools: DEVRELAY_MCP_TOOLS,
          },
        };
      }

      if (method === 'tools/call') {
        const toolName = String(params.name || '');
        const toolArgs =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, unknown>)
            : {};
        const output = this.executeTool(toolName, toolArgs, actorContext);
        return {
          jsonrpc: '2.0',
          id,
          result: {
            content: [
              {
                type: 'text',
                text: JSON.stringify(output, null, 2),
              },
            ],
            isError: false,
          },
        };
      }

      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32601,
          message: `Method not found: ${method}`,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({ error: msg }),
            },
          ],
          isError: true,
        },
      };
    }
  }

  public async registerWithProviderCli(
    workspaceId: string,
    providerId: ProviderId,
    serverUrl: string
  ): Promise<{
    registered: boolean;
    providerId: ProviderId;
    message: string;
    output: string;
    commandExecuted: string;
    configPath?: string;
    backupPath?: string;
  }> {
    const provider = await this.providerRegistry.detectAndVerifyProvider(providerId);
    if (!provider.installed || !provider.executablePath) {
      throw new AppError(400, 'PROVIDER_NOT_INSTALLED', `${provider.name} is not installed.`);
    }

    if (providerId === 'google-antigravity-cli') {
      // Backup existing ~/.gemini/config/mcp_config.json if present
      const mcpConfigPath = path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
      let backupPath: string | undefined;
      if (fs.existsSync(mcpConfigPath)) {
        backupPath = `${mcpConfigPath}.devrelay.bak`;
        fs.copyFileSync(mcpConfigPath, backupPath);
      }

      const cmdArgs = ['mcp', 'add', '--type', 'http', 'devrelay', serverUrl];
      const res = await runProcessCapture(provider.executablePath, cmdArgs, {
        timeoutMs: 8000,
      });
      if (res.exitCode !== 0) {
        throw new AppError(
          500,
          'MCP_REGISTER_FAILED',
          `agy mcp add failed: ${res.stderr || res.stdout}`
        );
      }

      await this.providerRegistry.detectAndVerifyProvider('google-antigravity-cli');
      const msg = `Registered 'devrelay' Streamable HTTP MCP server (${serverUrl}) with Google Antigravity CLI.`;
      return {
        registered: true,
        providerId,
        message: msg,
        output: (res.stdout || res.stderr || msg).trim(),
        commandExecuted: `${provider.executable} ${cmdArgs.join(' ')}`,
        configPath: mcpConfigPath,
        backupPath,
      };
    }

    // openai-codex-cli
    const codexConfigPath = path.join(os.homedir(), '.codex', 'config.toml');
    const cmdArgs = ['mcp', 'add', 'devrelay', '--url', serverUrl];
    const res = await runProcessCapture(provider.executablePath, cmdArgs, {
      timeoutMs: 8000,
    });
    if (res.exitCode !== 0) {
      throw new AppError(
        500,
        'MCP_REGISTER_FAILED',
        `codex mcp add failed: ${res.stderr || res.stdout}`
      );
    }

    await this.providerRegistry.detectAndVerifyProvider('openai-codex-cli');
    const msg = `Registered 'devrelay' MCP server (${serverUrl}) with OpenAI Codex CLI.`;
    return {
      registered: true,
      providerId,
      message: msg,
      output: (res.stdout || res.stderr || msg).trim(),
      commandExecuted: `${provider.executable} ${cmdArgs.join(' ')}`,
      configPath: codexConfigPath,
    };
  }

  public listAuditLogs(workspaceId: string, limit = 40) {
    return this.db.all<{
      id: string;
      workspace_id: string;
      agent_id: string | null;
      tool_name: string;
      arguments_json: string;
      result_summary: string;
      status: 'success' | 'error';
      created_at: string;
    }>(
      `SELECT * FROM mcp_audit_logs WHERE workspace_id = ? ORDER BY created_at DESC LIMIT ?`,
      workspaceId,
      limit
    ).map((r) => {
      let parsedArgs: Record<string, unknown> = {};
      try {
        parsedArgs = JSON.parse(r.arguments_json || '{}') as Record<string, unknown>;
      } catch {
        parsedArgs = {};
      }
      return {
        id: r.id,
        workspaceId: r.workspace_id,
        agentId: r.agent_id,
        toolName: r.tool_name,
        arguments: parsedArgs,
        requestPayload: parsedArgs,
        resultSummary: r.result_summary,
        responseSummary: r.result_summary,
        status: r.status,
        responseStatus: r.status,
        createdAt: r.created_at,
      };
    });
  }

  private getDefaultAgentId(workspaceId: string): string {
    const firstAgent = this.db.get<{ id: string }>(
      `SELECT id FROM agents WHERE workspace_id = ? ORDER BY registered_at ASC LIMIT 1`,
      workspaceId
    );
    if (firstAgent) return firstAgent.id;

    // Create a default MCP bridge agent in this workspace if none exists yet
    const nowIso = new Date().toISOString();
    const id = newId('agt');
    this.db.run(
      `INSERT INTO agents (
        id, workspace_id, project_id, display_name, agent_type, provider_id, role_description,
        capabilities, status, current_task_id, last_heartbeat_at, connection_info, is_demo,
        registered_at, updated_at
      ) VALUES (?, ?, NULL, 'DevRelay MCP Agent', 'mcp-client', 'google-antigravity-cli', 'MCP Tool Coordinator', '["mcp"]', 'Online', NULL, ?, '{}', 0, ?, ?)`,
      id,
      workspaceId,
      nowIso,
      nowIso,
      nowIso
    );
    return id;
  }

  private recordMcpAuditLog(entry: {
    workspaceId: string;
    agentId: string | null;
    toolName: string;
    argumentsJson: string;
    resultSummary: string;
    status: 'success' | 'error';
    createdAt: string;
  }): void {
    try {
      this.db.run(
        `INSERT INTO mcp_audit_logs (
          id, workspace_id, agent_id, tool_name, arguments_json, result_summary, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        newId('mcp'),
        entry.workspaceId,
        entry.agentId,
        entry.toolName,
        redactSensitiveText(entry.argumentsJson),
        redactSensitiveText(entry.resultSummary),
        entry.status,
        entry.createdAt
      );
    } catch {
      // ignore audit logging failure
    }
  }
}
