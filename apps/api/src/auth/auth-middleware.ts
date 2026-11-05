import { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database';
import { AuthService } from '../services/auth-service';
import { AgentService } from '../services/agent-service';
import { UserDTO } from '../repositories/user-repository';
import { AgentApiKeyRow, AgentRow } from '../repositories/agent-repository';
import { AppError } from '../utils/errors';

declare global {
  namespace Express {
    interface Request {
      user?: UserDTO;
      sessionToken?: string;
      agentKey?: AgentApiKeyRow;
      agent?: AgentRow;
    }
  }
}

export function extractUserSessionToken(req: Request): string | undefined {
  if (req.cookies && typeof req.cookies.devrelay_session === 'string') {
    return req.cookies.devrelay_session;
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith('dvrs_')) {
      return token;
    }
  }
  if (typeof req.query.token === 'string' && req.query.token.startsWith('dvrs_')) {
    return req.query.token;
  }
  return undefined;
}

export function extractAgentApiKey(req: Request): string | undefined {
  const headerKey = req.headers['x-agent-api-key'];
  if (typeof headerKey === 'string' && headerKey.trim()) {
    return headerKey.trim();
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token.startsWith('dvr_')) {
      return token;
    }
  }
  if (typeof req.query.apiKey === 'string' && req.query.apiKey.startsWith('dvr_')) {
    return req.query.apiKey;
  }
  return undefined;
}

export function requireUserAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    const token = extractUserSessionToken(req);
    if (!token) {
      throw new AppError(401, 'UNAUTHORIZED', 'Authentication session required.');
    }
    const authService = new AuthService(getDb());
    const { user } = authService.validateSession(token);
    req.user = user;
    req.sessionToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAgentKey(req: Request, _res: Response, next: NextFunction): void {
  try {
    const rawKey = extractAgentApiKey(req);
    if (!rawKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'Agent API key required in Authorization or X-Agent-Api-Key header.');
    }
    const agentService = new AgentService(getDb());
    const { keyRow, agentRow } = agentService.verifyApiKey(rawKey);
    req.agentKey = keyRow;
    req.agent = agentRow;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRegisteredAgent(req: Request, _res: Response, next: NextFunction): void {
  try {
    const rawKey = extractAgentApiKey(req);
    if (!rawKey) {
      throw new AppError(401, 'UNAUTHORIZED', 'Agent API key required.');
    }
    const agentService = new AgentService(getDb());
    const { keyRow, agentRow } = agentService.verifyApiKey(rawKey);
    if (!agentRow) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'This API key has not been bound to a registered agent yet. Call POST /api/agent/register first.'
      );
    }
    req.agentKey = keyRow;
    req.agent = agentRow;
    next();
  } catch (err) {
    next(err);
  }
}
