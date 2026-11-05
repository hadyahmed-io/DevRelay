import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import fs from 'node:fs';
import path from 'node:path';
import { authRouter } from './routes/auth-routes';
import { workspaceRouter } from './routes/workspace-routes';
import { agentApiRouter } from './agent-api/agent-routes';
import { OrchestrationController } from './controllers/orchestration-controller';
import { requireUserAuth } from './auth/auth-middleware';
import { errorHandler } from './middleware/error-handler';
import { AppError } from './utils/errors';

export function createApp() {
  const app = express();

  const allowedOrigins = [
    process.env.CORS_ORIGIN || 'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:5173',
    'http://localhost:3001',
    'http://127.0.0.1:3001',
    'http://tauri.localhost',
    'https://tauri.localhost',
    'tauri://localhost',
  ];

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || allowedOrigins.includes(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.status(200).json({
      status: 'ok',
      service: 'devrelay-api',
      version: '2.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/openapi.json', (_req, res) => {
    const candidates = [
      path.resolve(process.cwd(), 'docs/openapi.json'),
      path.resolve(process.cwd(), '../../docs/openapi.json'),
      path.resolve(__dirname, '../../../docs/openapi.json'),
    ];
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        res.setHeader('Content-Type', 'application/json');
        res.status(200).send(fs.readFileSync(candidate, 'utf-8'));
        return;
      }
    }
    res.status(404).json({ error: { code: 'NOT_FOUND', message: 'OpenAPI spec not found.' } });
  });

  // Streamable HTTP Model Context Protocol (MCP) Server endpoint
  app.get('/api/mcp', OrchestrationController.handleMcpHttpJsonRpc);
  app.post('/api/mcp', OrchestrationController.handleMcpHttpJsonRpc);

  // Desktop Native Runtime & Folder Dialog endpoints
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

  // Serve production frontend bundle (apps/web/dist) when available
  const webDistCandidates = [
    path.resolve(process.cwd(), 'apps/web/dist'),
    path.resolve(process.cwd(), '../web/dist'),
    path.resolve(__dirname, '../../web/dist'),
  ];
  const webDistDir = webDistCandidates.find((dir) =>
    fs.existsSync(path.join(dir, 'index.html'))
  );
  if (webDistDir) {
    app.use(express.static(webDistDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(webDistDir, 'index.html'));
    });
  }

  app.use(errorHandler);

  return app;
}
