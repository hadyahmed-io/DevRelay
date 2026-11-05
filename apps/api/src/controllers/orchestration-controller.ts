import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { ProviderRegistryService, runProcessCapture } from '../providers/provider-registry';
import { LocalAgentRunner } from '../runner/local-runner';
import { DEVRELAY_MCP_TOOLS, DevRelayMcpServer } from '../mcp/mcp-server';
import { WorkspaceService } from '../services/workspace-service';
import { ProjectService } from '../services/project-service';
import {
  ProviderIdEnum,
  RegisterMcpProviderSchema,
  StartExecutionSchema,
  TestProviderExecutionSchema,
  UpdateDesktopPreferencesSchema,
  UpdateRunnerPolicySchema,
} from '../validation/schemas';
import { AppError } from '../utils/errors';
import { isLoopbackAddress, validateWorkspaceDirectory } from '../utils/paths';

export class OrchestrationController {
  // Providers
  public static async listProviders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const registry = new ProviderRegistryService(db);
      let providers = registry.getCachedProviders();
      if (providers.length === 0) {
        providers = await registry.detectAndVerifyAll();
      }
      res.status(200).json({ providers });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyAllProviders(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const registry = new ProviderRegistryService(db);
      const providers = await registry.detectAndVerifyAll();
      res.status(200).json({ providers });
    } catch (err) {
      next(err);
    }
  }

  public static async verifyProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const providerId = ProviderIdEnum.parse(req.params.providerId);
      const registry = new ProviderRegistryService(db);
      const provider = await registry.detectAndVerifyProvider(providerId);
      const history = registry.getVerificationHistory(providerId);
      res.status(200).json({ provider, history });
    } catch (err) {
      next(err);
    }
  }

  public static async testProviderExecution(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const providerId = ProviderIdEnum.parse(req.params.providerId);
      const input = TestProviderExecutionSchema.parse(req.body || {});

      // Ensure disposable test workspace directory exists and is validated
      const defaultSandboxDir = path.join(os.tmpdir(), 'devrelay-provider-sandbox');
      fs.mkdirSync(defaultSandboxDir, { recursive: true });
      const testWorkspaceDir = input.workingDirectory
        ? validateWorkspaceDirectory(input.workingDirectory)
        : validateWorkspaceDirectory(defaultSandboxDir);

      // Find or create a project in the workspace for diagnostic runs
      const projService = new ProjectService(db);
      const existingProjects = projService.listProjects(req.params.workspaceId, req.user!.id);
      let targetProject = existingProjects[0];
      if (!targetProject) {
        targetProject = projService.createProject(req.params.workspaceId, req.user!.id, {
          name: 'Provider Verification Sandbox',
          description: 'Disposable workspace project for verifying local CLI provider execution',
          workspacePath: testWorkspaceDir,
          techTags: ['TypeScript', 'CLI Verification'],
        });
      }

      const runner = new LocalAgentRunner(db);
      const execution = await runner.startExecution(req.params.workspaceId, req.user!.id, {
        projectId: targetProject.id,
        providerId,
        workingDirectory: testWorkspaceDir,
        customPrompt: input.prompt,
        permissions: {
          mode: 'accept-edits',
          sandbox: false,
          allowFileEdits: true,
          autoClaimFiles: false,
          timeoutSeconds: input.timeoutSeconds,
        },
      });

      res.status(201).json({ execution });
    } catch (err) {
      next(err);
    }
  }

  // Runner
  public static getRunnerStatus(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const runner = new LocalAgentRunner(db);
      res.status(200).json({ runner: runner.getRunnerStatus() });
    } catch (err) {
      next(err);
    }
  }

  public static updateRunnerPolicy(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const input = UpdateRunnerPolicySchema.parse(req.body);
      const runner = new LocalAgentRunner(db);
      const status = runner.updateShutdownPolicy(input.shutdownPolicy);
      res.status(200).json({ runner: status });
    } catch (err) {
      next(err);
    }
  }

  public static shutdownRunnerExecutions(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const runner = new LocalAgentRunner(db);
      const cancelledCount = runner.shutdownAllExecutions();
      res.status(200).json({
        cancelledCount,
        runner: runner.getRunnerStatus(),
      });
    } catch (err) {
      next(err);
    }
  }

  // Executions
  public static listExecutions(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const runner = new LocalAgentRunner(db);
      const executions = runner.listExecutions(req.params.workspaceId, {
        projectId: typeof req.query.projectId === 'string' ? req.query.projectId : undefined,
        taskId: typeof req.query.taskId === 'string' ? req.query.taskId : undefined,
        agentId: typeof req.query.agentId === 'string' ? req.query.agentId : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        limit: req.query.limit ? Number(req.query.limit) : 50,
      });

      res.status(200).json({ executions });
    } catch (err) {
      next(err);
    }
  }

  public static getExecution(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const runner = new LocalAgentRunner(db);
      const details = runner.getExecutionWithEvents(
        req.params.workspaceId,
        req.params.executionId
      );
      res.status(200).json(details);
    } catch (err) {
      next(err);
    }
  }

  public static async startExecution(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const input = StartExecutionSchema.parse(req.body);
      const runner = new LocalAgentRunner(db);
      const execution = await runner.startExecution(req.params.workspaceId, req.user!.id, input);
      res.status(201).json({ execution });
    } catch (err) {
      next(err);
    }
  }

  public static cancelExecution(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const runner = new LocalAgentRunner(db);
      const execution = runner.cancelExecution(
        req.params.workspaceId,
        req.params.executionId,
        req.user!.id
      );
      res.status(200).json({ execution });
    } catch (err) {
      next(err);
    }
  }

  // MCP Integration
  public static getMcpStatus(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Viewer');

      const mcpServer = new DevRelayMcpServer(db);
      const registry = new ProviderRegistryService(db);
      const port = Number(process.env.PORT || 3001);
      const host = process.env.HOST || '127.0.0.1';
      const stdioScriptPath = path.resolve(process.cwd(), 'scripts', 'mcp-stdio-server.ts');

      res.status(200).json({
        status: 'online',
        protocolVersion: '2025-03-26',
        httpEndpoint: `http://${host}:${port}/api/mcp`,
        stdioCommand: `npx tsx "${stdioScriptPath}"`,
        tools: DEVRELAY_MCP_TOOLS,
        auditLogs: mcpServer.listAuditLogs(req.params.workspaceId, 40),
        providers: registry.getCachedProviders(),
      });
    } catch (err) {
      next(err);
    }
  }

  public static callMcpTool(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const toolName = String(req.body?.toolName || '');
      const args =
        req.body?.arguments && typeof req.body.arguments === 'object'
          ? (req.body.arguments as Record<string, unknown>)
          : {};

      const mcpServer = new DevRelayMcpServer(db);
      const output = mcpServer.executeTool(toolName, args, {
        workspaceId: req.params.workspaceId,
        userId: req.user!.id,
        agentId: typeof req.body?.agentId === 'string' ? req.body.agentId : null,
      });

      res.status(200).json({
        toolName,
        result: output,
        auditLogs: mcpServer.listAuditLogs(req.params.workspaceId, 40),
      });
    } catch (err) {
      next(err);
    }
  }

  public static async registerMcpWithProvider(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Admin');

      const input = RegisterMcpProviderSchema.parse(req.body);
      const port = Number(process.env.PORT || 3001);
      const host = process.env.HOST || '127.0.0.1';
      const serverUrl = `http://${host}:${port}/api/mcp`;

      const mcpServer = new DevRelayMcpServer(db);
      const result = await mcpServer.registerWithProviderCli(
        req.params.workspaceId,
        input.providerId,
        serverUrl
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  // Streamable HTTP JSON-RPC 2.0 MCP Server Endpoint
  public static handleMcpHttpJsonRpc(req: Request, res: Response, next: NextFunction): void {
    try {
      const hasAgentKeyHeader =
        typeof req.headers['x-agent-api-key'] === 'string' ||
        (typeof req.headers.authorization === 'string' &&
          req.headers.authorization.startsWith('Bearer dvr_'));
      const remoteIp = req.socket?.remoteAddress || req.ip;
      if (!hasAgentKeyHeader && !isLoopbackAddress(remoteIp)) {
        throw new AppError(
          401,
          'UNAUTHORIZED',
          'Agent API key is required for non-loopback MCP requests.'
        );
      }

      const db = getDb();
      const mcpServer = new DevRelayMcpServer(db);
      const actor = mcpServer.resolveActorFromHeaders(
        req.headers as Record<string, string | string[] | undefined>,
        typeof req.query.workspaceId === 'string' ? req.query.workspaceId : undefined
      );

      if (req.method === 'GET') {
        res.status(200).json({
          name: 'devrelay-mcp-server',
          version: '2.0.0',
          protocolVersion: '2025-03-26',
          toolsCount: DEVRELAY_MCP_TOOLS.length,
          tools: DEVRELAY_MCP_TOOLS.map((t) => t.name),
        });
        return;
      }

      const rpcResponse = mcpServer.handleJsonRpcRequest(req.body || {}, actor);
      res.status(200).json(rpcResponse);
    } catch (err) {
      next(err);
    }
  }

  // Desktop Native Integration
  public static getDesktopRuntime(_req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const runner = new LocalAgentRunner(db);
      const prefRows = db.all<{ key: string; value_json: string }>(
        `SELECT key, value_json FROM desktop_preferences`
      );
      const preferences: Record<string, unknown> = {};
      for (const r of prefRows) {
        try {
          preferences[r.key] = JSON.parse(r.value_json);
        } catch {
          preferences[r.key] = r.value_json;
        }
      }

      res.status(200).json({
        appVersion: '2.0.0',
        platform: process.platform,
        arch: process.arch,
        hostname: os.hostname(),
        nodeVersion: process.version,
        cwd: process.cwd(),
        databasePath: path.resolve(process.env.DATABASE_PATH || './database/devrelay.db'),
        runner: runner.getRunnerStatus(),
        preferences,
      });
    } catch (err) {
      next(err);
    }
  }

  public static updateDesktopPreferences(req: Request, res: Response, next: NextFunction): void {
    try {
      const db = getDb();
      const input = UpdateDesktopPreferencesSchema.parse(req.body || {});
      const nowIso = new Date().toISOString();

      db.transaction(() => {
        for (const [key, value] of Object.entries(input)) {
          db.run(
            `INSERT INTO desktop_preferences (key, value_json, updated_at)
             VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET
               value_json = excluded.value_json,
               updated_at = excluded.updated_at`,
            key,
            JSON.stringify(value),
            nowIso
          );
        }
      });

      OrchestrationController.getDesktopRuntime(req, res, next);
    } catch (err) {
      next(err);
    }
  }

  public static async selectFolderDialog(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      if (process.platform !== 'win32') {
        res.status(200).json({ cancelled: false, path: process.cwd() });
        return;
      }

      const initialDir =
        typeof req.body?.initialDir === 'string' && fs.existsSync(req.body.initialDir)
          ? path.resolve(req.body.initialDir)
          : process.cwd();

      const psScript = [
        'Add-Type -AssemblyName System.Windows.Forms;',
        '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog;',
        '$dlg.Description = "Select Project Workspace Directory for DevRelay";',
        '$dlg.ShowNewFolderButton = $true;',
        `$dlg.SelectedPath = '${initialDir.replace(/'/g, "''")}';`,
        '$top = New-Object System.Windows.Forms.Form;',
        '$top.TopMost = $true;',
        'if ($dlg.ShowDialog($top) -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }',
      ].join(' ');

      const result = await runProcessCapture(
        'powershell.exe',
        ['-NoProfile', '-STA', '-Command', psScript],
        { timeoutMs: 120000 }
      );

      const selected = result.stdout.trim().split(/\r?\n/).pop()?.trim() || '';
      if (!selected) {
        res.status(200).json({ cancelled: true, path: null });
        return;
      }

      res.status(200).json({
        cancelled: false,
        path: path.resolve(selected),
      });
    } catch (err) {
      next(err);
    }
  }

  public static async openInExplorer(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const rawPath = typeof req.body?.path === 'string' ? req.body.path : process.cwd();
      const targetPath = validateWorkspaceDirectory(rawPath);
      if (process.platform === 'win32') {
        await runProcessCapture('explorer.exe', [targetPath], { timeoutMs: 4000 });
      }
      res.status(200).json({ opened: true, path: targetPath });
    } catch (err) {
      next(err);
    }
  }
}
