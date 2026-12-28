import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';
import { getHost } from '../config';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function configuredOrigins(): string[] {
  return (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function hostnameOf(hostHeader: string): string {
  return hostHeader.trim().toLowerCase().replace(/:\d+$/, '');
}

export function isAllowedOrigin(origin: string, hostHeader: string | undefined): boolean {
  if (configuredOrigins().includes(origin)) return true;
  try {
    return new URL(origin).host === (hostHeader || '').toLowerCase();
  } catch {
    return false;
  }
}

/**
 * The API runs on the user's own computer, so any page open in their browser can reach it.
 * The Host check stops DNS rebinding; the Origin check stops other sites from acting as the user.
 */
export function guardLocalApi(req: Request, _res: Response, next: NextFunction): void {
  const allowedHosts = (process.env.ALLOWED_HOSTS || '')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  const hostname = hostnameOf(req.headers.host || '');
  if (!LOOPBACK_HOSTS.has(hostname) && hostname !== getHost().toLowerCase() && !allowedHosts.includes(hostname)) {
    next(new AppError(403, 'FORBIDDEN', 'This address is not allowed to reach DevRelay. Add it to ALLOWED_HOSTS.'));
    return;
  }
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, req.headers.host)) {
    next(new AppError(403, 'FORBIDDEN', 'Requests from this website are not allowed.'));
    return;
  }
  next();
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  );
  next();
}

/**
 * Some Windows security tools rewrite local replies on paths that end in /mcp: they replace
 * Content-Length with "Transfer-Encoding: chunked" but leave the body as it was, which clients
 * reject. A reply that is chunked from the start gets through unharmed.
 */
export function chunkedReplies(_req: Request, res: Response, next: NextFunction): void {
  res.json = (body) => {
    res.type('application/json');
    res.flushHeaders();
    res.end(JSON.stringify(body));
    return res;
  };
  next();
}
