import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { ProviderRegistryService, runProcessCapture } from '../providers/provider-registry';
import { LocalAgentRunner } from '../runner/local-runner';
import { DEVRELAY_MCP_TOOLS, DevRelayMcpServer, JsonRpcRequest } from '../mcp/mcp-server';
import { WorkspaceService } from '../services/workspace-service';
import { extractAgentApiKey, requireUserAuth } from '../auth/auth-middleware';
import { APP_VERSION, findProjectFile, getDatabasePath, getLocalBaseUrl } from '../config';
import { isDesktopToken } from '../utils/desktop-token';
import { requestShutdown } from '../utils/lifecycle';
import {
  DesktopShutdownSchema,
  ProviderIdEnum,
  RegisterMcpProviderSchema,
  StartExecutionSchema,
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
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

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
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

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
      res.status(200).json(await new ProviderRegistryService(db).testReply(providerId));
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
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Admin');

      const input = UpdateRunnerPolicySchema.parse(req.body);
      const runner = new LocalAgentRunner(db);
      const status = runner.updateShutdownPolicy(input.shutdownPolicy);
      res.status(200).json({ runner: status });
    } catch (err) {
      next(err);
    }
  }

  public static async shutdownRunnerExecutions(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const runner = new LocalAgentRunner(db);
      const cancelledCount = await runner.shutdownAllExecutions(req.params.workspaceId);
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
        activeOnly: req.query.active === 'true',
        limit: Number(req.query.limit) || undefined,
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

  public static async cancelExecution(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const db = getDb();
      const wsService = new WorkspaceService(db);
      wsService.requireMembership(req.params.workspaceId, req.user!.id, 'Member');

      const runner = new LocalAgentRunner(db);
      const execution = await runner.cancelExecution(req.params.workspaceId, req.params.executionId);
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
      const bridge = findProjectFile('scripts', 'mcp-stdio-bridge.mjs');

      res.status(200).json({
        httpEndpoint: `${getLocalBaseUrl()}/api/mcp`,
        stdioCommand: bridge ? `node "${bridge}"` : null,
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
      const result = await new DevRelayMcpServer(db).registerWithProviderCli(
        req.params.workspaceId,
        req.user!.id,
        input.providerId,
        input.agentId,
        `${getLocalBaseUrl()}/api/mcp`
      );

      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }

  // MCP endpoint (Streamable HTTP, JSON answers)
  public static handleMcpHttpJsonRpc(req: Request, res: Response, next: NextFunction): void {
    try {
      const mcpServer = new DevRelayMcpServer(getDb());
      const actor = mcpServer.resolveActor(extractAgentApiKey(req));

      if (req.method === 'GET') {
        // This server never starts a message itself, so there is no stream to open.
        res.setHeader('Allow', 'POST');
        res.status(405).json({ error: { code: 'INVALID_INPUT', message: 'Send MCP messages with POST.' } });
        return;
      }

      const replies = (Array.isArray(req.body) ? req.body : [req.body])
        .map((message: JsonRpcRequest) => mcpServer.handleJsonRpcRequest(message, actor))
        .filter((reply) => reply !== null);
      if (replies.length === 0) {
        res.status(202).flushHeaders();
        res.end();
      } else res.status(200).json(Array.isArray(req.body) ? replies : replies[0]);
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
        appVersion: APP_VERSION,
        isDesktopApp: Boolean(process.env.DEVRELAY_DESKTOP_TOKEN),
        platform: process.platform,
        arch: process.arch,
        hostname: os.hostname(),
        nodeVersion: process.version,
        databasePath: getDatabasePath(),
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

  /** The desktop window asks for this before it closes. See docs/ARCHITECTURE.md, "Closing the app". */
  public static shutdownFromDesktop(req: Request, res: Response, next: NextFunction): void {
    const run = (): void => {
      try {
        const { mode } = DesktopShutdownSchema.parse(req.body || {});
        const { activeExecutionsCount, shutdownPolicy } = new LocalAgentRunner(getDb()).getRunnerStatus();
        if (mode === 'auto' && activeExecutionsCount > 0 && shutdownPolicy === 'prompt') {
          res.status(200).json({ state: 'ask', activeRuns: activeExecutionsCount });
          return;
        }
        const waitForRuns = mode === 'wait' || (mode === 'auto' && shutdownPolicy === 'wait_for_completion');
        if (!requestShutdown({ waitForRuns })) {
          throw new AppError(409, 'CONFLICT', 'This server is not managed by the desktop app.');
        }
        res.setHeader('Connection', 'close');
        res.status(202).json({ state: 'closing', activeRuns: activeExecutionsCount });
      } catch (err) {
        next(err);
      }
    };
    if (!process.env.DEVRELAY_DESKTOP_TOKEN) {
      next(new AppError(403, 'FORBIDDEN', 'Only the DevRelay desktop app can do this.'));
    } else if (isDesktopToken(req.headers['x-devrelay-desktop'])) {
      run();
    } else {
      requireUserAuth(req, res, (err) => (err ? next(err) : run()));
    }
  }

  public static async selectFolderDialog(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      requireThisComputer(req);
      if (process.platform !== 'win32') {
        throw new AppError(400, 'INVALID_INPUT', 'Folder picking is only available on Windows. Type the path instead.');
      }
      const requested = typeof req.body?.initialDir === 'string' ? req.body.initialDir : '';
      const startDir = requested && fs.existsSync(requested) ? path.resolve(requested) : os.homedir();
      // The path travels in an environment variable, so it can never be read as PowerShell code.
      const script = [
        '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;',
        'Add-Type -AssemblyName System.Windows.Forms;',
        '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog;',
        "$dlg.Description = 'Choose the project folder';",
        '$dlg.SelectedPath = $env:DEVRELAY_START_DIR;',
        '$top = New-Object System.Windows.Forms.Form; $top.TopMost = $true;',
        "if ($dlg.ShowDialog($top) -eq 'OK') { [Console]::Out.Write($dlg.SelectedPath) }",
      ].join(' ');
      const result = await runProcessCapture('powershell.exe', ['-NoProfile', '-STA', '-Command', script], {
        timeoutMs: 300_000,
        env: { ...process.env, DEVRELAY_START_DIR: startDir },
      });
      if (result.exitCode !== 0 && !result.timedOut) {
        throw new AppError(500, 'INTERNAL_ERROR', 'The folder window could not be opened. Type the path instead.');
      }
      const selected = result.stdout.trim();
      res.status(200).json(selected ? { cancelled: false, path: selected } : { cancelled: true, path: null });
    } catch (err) {
      next(err);
    }
  }

  public static openInExplorer(req: Request, res: Response, next: NextFunction): void {
    try {
      requireThisComputer(req);
      const target = validateWorkspaceDirectory(typeof req.body?.path === 'string' ? req.body.path : '');
      const opener = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
      const child = spawn(opener, [target], { detached: true, stdio: 'ignore' });
      child.once('error', () => next(new AppError(500, 'INTERNAL_ERROR', 'The folder could not be opened.')));
      child.once('spawn', () => {
        child.unref();
        res.status(200).json({ opened: true, path: target });
      });
    } catch (err) {
      next(err);
    }
  }
}

/** Folder windows open on the computer DevRelay runs on, so only someone sitting at it may ask. */
function requireThisComputer(req: Request): void {
  if (!isLoopbackAddress(req.socket?.remoteAddress)) {
    throw new AppError(403, 'FORBIDDEN', 'This only works on the computer DevRelay runs on.');
  }
}
