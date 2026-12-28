import { NextFunction, Request, Response } from 'express';
import { AppError } from '../utils/errors';

export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, number[]>();
  let lastPrune = 0;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.NODE_ENV === 'test' && req.headers['x-enforce-rate-limit'] !== 'true') {
      next();
      return;
    }

    const now = Date.now();
    const cutoff = now - options.windowMs;
    if (now - lastPrune > options.windowMs) {
      lastPrune = now;
      for (const [key, times] of buckets) {
        if (!times.some((time) => time > cutoff)) buckets.delete(key);
      }
    }

    const key = `${req.ip || 'unknown'}:${req.path}`;
    const recent = (buckets.get(key) ?? []).filter((time) => time > cutoff);
    if (recent.length >= options.maxRequests) {
      const waitSeconds = Math.max(1, Math.ceil((recent[0] + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(waitSeconds));
      next(new AppError(429, 'RATE_LIMITED', `Too many attempts. Try again in ${waitSeconds} seconds.`));
      return;
    }

    recent.push(now);
    buckets.set(key, recent);
    next();
  };
}
