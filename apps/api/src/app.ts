import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { authRouter } from './routes/auth-routes';
import { workspaceRouter } from './routes/workspace-routes';
import { agentApiRouter } from './agent-api/agent-routes';
import { OrchestrationController } from './controllers/orchestration-controller';
import { requireUserAuth } from './auth/auth-middleware';
import { errorHandler } from './middleware/error-handler';
import { chunkedReplies, guardLocalApi, isAllowedOrigin, securityHeaders } from './middleware/security';
import { APP_VERSION, findProjectFile } from './config';
import { AppError } from './utils/errors';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use('/api/mcp', chunkedReplies);
  app.use(securityHeaders);
  app.use(guardLocalApi);
  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      callback(null, {
        origin: Boolean(origin && isAllowedOrigin(origin, req.headers.host)),
        credentials: true,
      });
    })
  );
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'devrelay-api',
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/openapi.json', (_req, res, next) => {
    const spec = findProjectFile('docs', 'openapi.json');
    if (!spec) {
      next(new AppError(404, 'NOT_FOUND', 'The API description is not included in this build.'));
      return;
    }
    res.type('application/json').send(fs.readFileSync(spec, 'utf-8'));
  });

  // Model Context Protocol (Streamable HTTP)
  app.get('/api/mcp', OrchestrationController.handleMcpHttpJsonRpc);
  app.post('/api/mcp', OrchestrationController.handleMcpHttpJsonRpc);

  // Things only the computer DevRelay runs on can do
  app.post('/api/desktop/shutdown', OrchestrationController.shutdownFromDesktop);
  app.get('/api/desktop/runtime', requireUserAuth, OrchestrationController.getDesktopRuntime);
  app.put('/api/desktop/preferences', requireUserAuth, OrchestrationController.updateDesktopPreferences);
  app.post('/api/desktop/select-folder', requireUserAuth, OrchestrationController.selectFolderDialog);
  app.post('/api/desktop/open-explorer', requireUserAuth, OrchestrationController.openInExplorer);

  app.use('/api/auth', authRouter);
  app.use('/api/workspaces', workspaceRouter);
  app.use('/api/agent', agentApiRouter);

  app.use('/api/*', (_req, _res, next) => {
    next(new AppError(404, 'NOT_FOUND', 'Requested API endpoint does not exist.'));
  });

  const webIndex = findProjectFile('apps', 'web', 'dist', 'index.html');
  if (webIndex) {
    const webDir = path.dirname(webIndex);
    app.use('/assets', express.static(path.join(webDir, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
    app.use(express.static(webDir, { index: false }));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(webIndex);
    });
  }

  app.use(errorHandler);
  return app;
}
